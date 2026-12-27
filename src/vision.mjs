// Vision + thinking via the local OpenCode CLI (no API keys).
// Logs every function entry/result/error with step + function tags, and rotates free models on 429/quota errors.
import { runOpenCode, extractJson } from "./opencode.mjs";
import { OPENCODE, OPENROUTER, MODEL_COOLDOWN } from "./config.mjs";
import { log } from "./logger.mjs";
import { buildParsePrompt, buildScoutPrompt, buildNarrativePrompt } from "./prompts.mjs";
import { openRouterChat, openRouterAvailable } from "./openrouter.mjs";

let preferredModel = null; // last model that answered OK — tried first next time
const modelCooldownUntil = new Map(); // model -> timestamp (skip models that just failed with 429/timeout)

export function resetPreferredModel() {
  preferredModel = null;
  modelCooldownUntil.clear();
}

export function isQuotaError(err) {
  return /usage limit|429|rate.?limit|quota|too many requests/i.test(String(err || ""));
}

function candidateModels(explicit) {
  if (explicit) return [explicit];
  const all = OPENCODE.visionModels?.length ? OPENCODE.visionModels : [OPENCODE.visionModel];
  const now = Date.now();
  const ready = all.filter((m) => !(modelCooldownUntil.get(m) > now));
  if (preferredModel && ready.includes(preferredModel)) return [preferredModel, ...ready.filter((m) => m !== preferredModel)];
  // Tất cả model đang cooldown (vd deploy vừa timeout, free hết quota 429):
  // vẫn thử lại model chính thay vì bỏ cuộc ngay → tránh auto đứng yên 2–10 phút.
  if (!ready.length) return [all[0]];
  return ready;
}

/**
 * Get a model answer: OpenCode CLI models first (skip those on cooldown), then OpenRouter direct fallback.
 * On quota/timeout: cool down that model and try the next one.
 * When switching model mid-game, starts a fresh OpenCode session (session model is fixed per session).
 */
async function callWithFallback({ step, fnName, explicitModel, sessionId, files, prompt, timeoutMs, archived = false, signal = null }) {
  let last = null;
  const tried = [];
  const cancelled = () => ({ ok: false, text: "", sessionId: sessionId || null, ms: 0, model: "?", provider: "none", error: "cancelled", cancelled: true, failedOver: tried.length > 0 });
  if (signal?.aborted) return cancelled();

  // ---- 1) OpenRouter direct (reliable ~1.5s, ~$0.0007/call) when OPENROUTER_API_KEY is in env.
  //         Tried first because OpenCode free models currently hit 429 "Free usage limit reached" and
  //         deploy/deepseek sometimes stalls >25s on real game screenshots (see docs/GOTCHA.md).
  if (!explicitModel && openRouterAvailable()) {
    for (const orModel of OPENROUTER.models) {
      if (signal?.aborted) return cancelled();
      if (!openRouterAvailable()) break; // 402/401 ở model đầu → nghỉ cả OpenRouter, khỏi thử model sau
      log.step(step, fnName, "call OpenRouter", { model: orModel, image: files?.[0] ? "yes" : "no", promptChars: prompt.length });
      const r = await openRouterChat({
        model: orModel,
        prompt,
        imagePath: files?.[0] || null,
        maxTokens: OPENROUTER.maxTokens,
        timeoutMs: OPENROUTER.parseTimeoutMs,
        signal,
      });
      if (r.cancelled || signal?.aborted) return { ...r, sessionId: sessionId || null, provider: "openrouter", cancelled: true, error: "cancelled", failedOver: tried.length > 0 };
      if (r.ok && r.text) {
        log.ok(step, fnName, `OpenRouter answered in ${r.ms}ms`, { model: r.model, provider: "openrouter", chars: r.text.length, cost: r.usage?.cost });
        return { ...r, sessionId: sessionId || null, provider: "openrouter", failedOver: tried.length > 0 };
      }
      log.warn(fnName, `OpenRouter lỗi với ${orModel}: ${r.error}`);
      tried.push(r.model);
    }
  }

  // ---- 2) OpenCode CLI models (models that failed recently are skipped via cooldown)
  const models = candidateModels(explicitModel);
  for (let i = 0; i < models.length; i++) {
    if (signal?.aborted) return cancelled();
    const model = models[i];
    const useSession = i === 0 ? sessionId : null; // new model -> new session
    tried.push(model);
    log.step(step, fnName, "call OpenCode", { model, attempt: i + 1, of: models.length, sessionId: useSession, files: files?.length || 0, promptChars: prompt.length });
    const res = await runOpenCode({ model, sessionId: useSession, files, prompt, timeoutMs, archived, title: useSession ? null : "TFT quân sư", signal });
    last = res;
    if (res.cancelled || signal?.aborted) return { ...res, model, provider: "opencode", cancelled: true, error: "cancelled", failedOver: tried.length > 0 };
    if (res.ok || res.text) {
      preferredModel = model;
      modelCooldownUntil.delete(model);
      log.ok(step, fnName, `OpenCode answered in ${res.ms}ms`, { model, provider: "opencode", sessionId: res.sessionId, chars: res.text.length });
      return { ...res, model, provider: "opencode", failedOver: tried.length > 1 };
    }
    const quota = isQuotaError(res.error);
    const timeout = /timeout/i.test(String(res.error || ""));
    const coolMs = quota ? MODEL_COOLDOWN.quotaMs : timeout ? MODEL_COOLDOWN.timeoutMs : MODEL_COOLDOWN.errorMs;
    modelCooldownUntil.set(model, Date.now() + coolMs);
    log.warn(fnName, `OpenCode lỗi với model ${model}${quota ? " (hết quota free)" : timeout ? " (timeout)" : ""}: ${res.error} → nghỉ model này ${Math.round(coolMs / 1000)}s`);
  }

  const err = last?.error || "Không model nào trả lời (OpenRouter + OpenCode đều lỗi)";
  log.fail(step, fnName, new Error(err), { modelsTried: tried, openrouterAvailable: openRouterAvailable(), openrouterModels: OPENROUTER.models });
  return { ok: false, text: "", sessionId: sessionId || null, ms: 0, model: tried[0] || "?", provider: "none", failedOver: true, error: err };
}

function asStringArray(v) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => (typeof x === "string" ? x.trim() : String(x?.name || x || "").trim())).filter(Boolean);
}

export function normalizeParsed(raw) {
  const j = raw && typeof raw === "object" ? raw : {};
  // Model replies mix strings and objects: shop: ["Elise"] or [{name, cost}], traits: ["3 Rock"] or [{name, count}].
  const toShop = (u) => {
    if (typeof u === "string" && u.trim()) return { name: u.trim() };
    if (u && u.name) return { name: String(u.name), cost: u.cost != null ? Number(u.cost) : undefined };
    return null;
  };
  const toUnit = (u) => {
    if (typeof u === "string" && u.trim()) return { name: u.trim(), star: 1, items: [] };
    if (u && u.name) return { name: String(u.name), star: Number(u.star) || 1, items: asStringArray(u.items) };
    return null;
  };
  const toTrait = (t) => {
    if (typeof t === "string" && t.trim()) {
      const m = t.trim().match(/^(\d+)\s*[x×:]?\s+(.+)$/);
      return m ? { name: m[2].trim(), count: Number(m[1]) } : { name: t.trim(), count: 1 };
    }
    if (t && t.name) return { name: String(t.name), count: Number(t.count) || 1 };
    return null;
  };
  const toAug = (a) => {
    if (typeof a === "string" && a.trim()) return { name: a.trim(), rarity: null };
    if (a && a.name) return { name: String(a.name), rarity: a.rarity || null };
    return null;
  };
  // Shop is aligned to the 5 visual slots (left->right) so auto-play can click the right card.
  const rawShop = Array.isArray(j.shop) ? j.shop.slice(0, 5) : [];
  const shopSlots = [0, 1, 2, 3, 4].map((i) => toShop(rawShop[i]));
  const out = {
    screenType: j.screenType || "other",
    stage: j.stage != null ? Number(j.stage) : null,
    round: j.round != null ? Number(j.round) : null,
    roundId: j.roundId || null,
    planningTimeLeftSec: (() => {
      const v = j.planningTimeLeftSec ?? j.timeLeftSec;
      return v != null && !Number.isNaN(Number(v)) ? Number(v) : null;
    })(),
    level: j.level != null ? Number(j.level) : null,
    gold: j.gold != null ? Number(j.gold) : null,
    hp: j.hp != null ? Number(j.hp) : null,
    streak: j.streak ?? null,
    shopSlots,
    shop: shopSlots.filter(Boolean),
    board: Array.isArray(j.board) ? j.board.map(toUnit).filter(Boolean) : [],
    bench: Array.isArray(j.bench) ? j.bench.map(toUnit).filter(Boolean) : [],
    items: asStringArray(j.items),
    orbs: (() => {
      if (!Array.isArray(j.orbs)) return [];
      const out = [];
      for (const o of j.orbs) {
        const x = Array.isArray(o) ? Number(o[0]) : Number(o?.x);
        const y = Array.isArray(o) ? Number(o[1]) : Number(o?.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (x < 50 || x > 950 || y < 90 || y > 660) continue; // arena floor only — never HUD/shop/bench
        out.push({ x: Math.round(x), y: Math.round(y) });
      }
      return out.slice(0, 8);
    })(),
    augmentsOffered: Array.isArray(j.augmentsOffered) ? j.augmentsOffered.map(toAug).filter(Boolean) : [],
    augmentsOwned: asStringArray(j.augmentsOwned),
    traits: Array.isArray(j.traits) ? j.traits.map(toTrait).filter(Boolean) : [],
    scoutedPlayer: null,
  };
  if (!out.roundId && out.stage != null && out.round != null) out.roundId = `${out.stage}-${out.round}`;
  if (j.scoutedPlayer && Array.isArray(j.scoutedPlayer.units) && j.scoutedPlayer.units.length) {
    out.scoutedPlayer = {
      name: j.scoutedPlayer.name || null,
      units: j.scoutedPlayer.units.map((u) => (typeof u === "string" ? u : u?.name)).filter(Boolean),
      traits: asStringArray(j.scoutedPlayer.traits),
    };
    if (out.screenType === "planning" || out.screenType === "other") out.screenType = "scout";
  }
  return out;
}

/** Parse a full game screenshot -> GameState. Uses OpenCode session for continuity. */
export async function parseScreen({ imagePath, kb, opencodeSessionId = null, model = null, timeoutMs = OPENCODE.parseTimeoutMs, signal = null }) {
  const res = await callWithFallback({
    step: "parseScreen",
    fnName: "parseScreen()",
    explicitModel: model,
    sessionId: opencodeSessionId,
    files: [imagePath],
    prompt: buildParsePrompt(kb),
    timeoutMs,
    signal,
  });
  const sessionId = res.sessionId || opencodeSessionId;
  if (!res.ok && !res.text) {
    return { state: null, sessionId, error: res.error || "OpenCode lỗi", ms: res.ms, model: res.model, provider: res.provider, cancelled: !!res.cancelled };
  }
  const parsed = extractJson(res.text);
  if (!parsed || typeof parsed !== "object") {
    log.fail("parseScreen", "parseScreen()", new Error("OpenCode trả về không phải JSON hợp lệ"), { rawPreview: res.text?.slice(0, 300) });
    return { state: null, sessionId, error: "OpenCode trả về không phải JSON hợp lệ", raw: res.text?.slice(0, 500), ms: res.ms, model: res.model, provider: res.provider };
  }
  const state = normalizeParsed(parsed);
  log.info("parseScreen()", "state đã đọc", {
    screenType: state.screenType,
    roundId: state.roundId,
    level: state.level,
    gold: state.gold,
    hp: state.hp,
    shop: state.shop.map((u) => u.name),
    board: state.board.map((u) => u.name),
    augmentsOffered: state.augmentsOffered.map((a) => a.name),
    scouts: state.scoutedPlayer ? state.scoutedPlayer.units : null,
    orbs: state.orbs ? state.orbs.length : 0,
    timeLeft: state.planningTimeLeftSec,
    model: res.model,
  });
  return { state, sessionId, error: null, ms: res.ms, model: res.model, provider: res.provider, sessionError: res.ok ? null : res.error };
}

/** Parse a scouting screenshot (another player's board). */
export async function parseScout({ imagePath, kb, opencodeSessionId = null, model = null, timeoutMs = 30000, archived = true, signal = null }) {
  const res = await callWithFallback({
    step: "parseScout",
    fnName: "parseScout()",
    explicitModel: model,
    sessionId: opencodeSessionId,
    files: [imagePath],
    prompt: buildScoutPrompt(kb),
    timeoutMs,
    archived,
    signal,
  });
  const sessionId = res.sessionId || opencodeSessionId;
  if (!res.ok && !res.text) return { scout: null, sessionId, error: res.error || "OpenCode lỗi", ms: res.ms, model: res.model, provider: res.provider, cancelled: !!res.cancelled };
  const parsed = extractJson(res.text);
  if (!parsed || typeof parsed !== "object") {
    log.fail("parseScout", "parseScout()", new Error("Không đọc được JSON scout"), { rawPreview: res.text?.slice(0, 300) });
    return { scout: null, sessionId, error: "Không đọc được JSON scout", ms: res.ms, model: res.model, provider: res.provider };
  }
  const scout = {
    isScout: !!parsed.isScout,
    playerName: parsed.playerName || null,
    units: asStringArray(parsed.units),
    traits: asStringArray(parsed.traits),
  };
  log.info("parseScout()", "scout đã đọc", { ...scout, model: res.model });
  return { scout, sessionId, error: null, ms: res.ms, model: res.model, provider: res.provider };
}

/** Ask OpenCode to turn engine facts into a short, warm Vietnamese advice narrative. */
export async function narrate({ state, advice, opencodeSessionId = null, model = null, timeoutMs = OPENCODE.narrativeTimeoutMs, signal = null }) {
  const res = await callWithFallback({
    step: "narrate",
    fnName: "narrate()",
    explicitModel: model,
    sessionId: opencodeSessionId,
    prompt: buildNarrativePrompt({ state, advice }),
    timeoutMs,
    signal,
  });
  const sessionId = res.sessionId || opencodeSessionId;
  if (!res.ok && !res.text) return { narrative: null, sessionId, error: res.error || "OpenCode lỗi", ms: res.ms, model: res.model, provider: res.provider, cancelled: !!res.cancelled };
  const parsed = extractJson(res.text);
  if (!parsed || typeof parsed !== "object" || (!parsed.headline && !parsed.actions)) {
    log.fail("narrate", "narrate()", new Error("OpenCode không trả JSON lời khuyên"), { rawPreview: res.text?.slice(0, 300) });
    return { narrative: null, sessionId, error: "OpenCode không trả JSON lời khuyên", ms: res.ms, model: res.model, provider: res.provider };
  }
  const narrative = {
    headline: typeof parsed.headline === "string" ? parsed.headline.trim() : "",
    actions: Array.isArray(parsed.actions) ? parsed.actions.map((x) => String(x).trim()).filter(Boolean).slice(0, 6) : [],
    augment: typeof parsed.augment === "string" && parsed.augment.trim() && parsed.augment.trim().toLowerCase() !== "null" ? parsed.augment.trim() : null,
    comp: typeof parsed.comp === "string" && parsed.comp.trim() && parsed.comp.trim().toLowerCase() !== "null" ? parsed.comp.trim() : null,
    lobby: typeof parsed.lobby === "string" && parsed.lobby.trim() && parsed.lobby.trim().toLowerCase() !== "null" ? parsed.lobby.trim() : null,
  };
  log.info("narrate()", "narrative xong", { headline: narrative.headline, nActions: narrative.actions.length, model: res.model });
  return { narrative, sessionId, error: null, ms: res.ms, model: res.model, provider: res.provider };
}


/** Which route the next call will likely take (for the overlay "data goes where" line). */
export function routeInfo() {
  return {
    available: openRouterAvailable() ? "openrouter" : "opencode",
    openrouterModels: OPENROUTER.models,
    opencodeModels: OPENCODE.visionModels,
  };
}

/** Ask the vision model where the 3 augment cards are on screen (0-1000 grid). */
export async function locateAugments({ imagePath, names = [], signal = null, timeoutMs = 15000 }) {
  const prompt = `Trong ảnh màn hình TFT đang chọn augment, có các thẻ từ trái sang phải: ${names.map((n, i) => `${i + 1}. ${n}`).join("; ")}. Trả về CHỈ JSON hợp lệ: {"cards":[{"x":number,"y":number}]} gồm đúng ${names.length} tâm thẻ theo lưới 0-1000 (gốc trên-trái), đúng thứ tự trái sang phải. Không giải thích.`;
  const res = await callWithFallback({ step: "locateAugments", fnName: "locateAugments()", explicitModel: null, sessionId: null, files: [imagePath], prompt, timeoutMs, archived: true, signal });
  if (res.cancelled || signal?.aborted) return { cards: [], error: "cancelled", cancelled: true, provider: res.provider, model: res.model };
  if (!res.ok || !res.text) return { cards: [], error: res.error || "Không định vị được thẻ augment", provider: res.provider, model: res.model };
  const parsed = extractJson(res.text);
  const raw = Array.isArray(parsed?.cards) ? parsed.cards : Array.isArray(parsed) ? parsed : [];
  const cards = [];
  for (let i = 0; i < names.length; i++) {
    const c = raw[i];
    if (!c || !Number.isFinite(Number(c.x)) || !Number.isFinite(Number(c.y))) continue;
    const x = Math.max(0, Math.min(1000, Number(c.x)));
    const y = Math.max(0, Math.min(1000, Number(c.y)));
    cards.push({ index: i, name: names[i], x, y });
  }
  return { cards, error: cards.length === names.length ? null : "Model trả thiếu toạ độ thẻ augment", provider: res.provider, model: res.model };
}


/** Find a good pick on the carousel ring (0-1000 grid). */
export async function locateCarouselPick({ imagePath, priorityUnits = [], signal = null, timeoutMs = 15000 }) {
  const prompt = `Trong ảnh màn hình TFT đang ở vòng carousel (vòng tròn tướng xoay), tìm tướng phù hợp nhất để chọn, ưu tiên theo thứ tự: ${priorityUnits.join(", ") || "bất kỳ"}. Nếu không thấy tên nào thì chọn tướng bất kỳ đang xoay trên vòng tròn. Trả về CHỈ JSON hợp lệ: {"x":number,"y":number,"name":"..."} với x,y là tâm tướng theo lưới 0-1000 (gốc trên-trái). Nếu không thấy vòng carousel: {"x":null,"y":null}. Không giải thích.`;
  const res = await callWithFallback({ step: "locateCarouselPick", fnName: "locateCarouselPick()", explicitModel: null, sessionId: null, files: [imagePath], prompt, timeoutMs, archived: true, signal });
  if (res.cancelled || signal?.aborted) return { pick: null, error: "cancelled", cancelled: true, provider: res.provider, model: res.model };
  if (!res.ok || !res.text) return { pick: null, error: res.error || "Không định vị được carousel", provider: res.provider, model: res.model };
  const parsed = extractJson(res.text);
  const x = Number(parsed?.x), y = Number(parsed?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { pick: null, error: "Model không thấy điểm chọn carousel", provider: res.provider, model: res.model };
  return { pick: { x: Math.max(0, Math.min(1000, x)), y: Math.max(0, Math.min(1000, y)), name: typeof parsed.name === "string" ? parsed.name.trim() : null }, error: null, provider: res.provider, model: res.model };
}

/** Find an unassigned item on the left item bench and a target unit on the board (0-1000 grid). */
export async function locateEquip({ imagePath, items = [], targetName = null, signal = null, timeoutMs = 15000 }) {
  const prompt = `Trong ảnh màn hình TFT, tìm 1 món đồ chưa gắn trên cột đồ bên trái (ưu tiên "${items[0] || "món đầu tiên"}") và tướng "${targetName || "bất kỳ"}" đang đứng trên sân. Trả về CHỈ JSON hợp lệ: {"item":{"x":number,"y":number},"unit":{"x":number,"y":number}} theo lưới 0-1000 (gốc trên-trái). Không thấy thì để null. Không giải thích.`;
  const res = await callWithFallback({ step: "locateEquip", fnName: "locateEquip()", explicitModel: null, sessionId: null, files: [imagePath], prompt, timeoutMs, archived: true, signal });
  if (res.cancelled || signal?.aborted) return { drag: null, error: "cancelled", cancelled: true, provider: res.provider, model: res.model };
  if (!res.ok || !res.text) return { drag: null, error: res.error || "Không định vị được đồ/tướng", provider: res.provider, model: res.model };
  const parsed = extractJson(res.text);
  const it = parsed?.item, un = parsed?.unit;
  if (!it || !un || !Number.isFinite(Number(it.x)) || !Number.isFinite(Number(it.y)) || !Number.isFinite(Number(un.x)) || !Number.isFinite(Number(un.y)))
    return { drag: null, error: "Model không thấy đồ hoặc tướng", provider: res.provider, model: res.model };
  const clamp = (v) => Math.max(0, Math.min(1000, Number(v)));
  return { drag: { from: { x: clamp(it.x), y: clamp(it.y) }, to: { x: clamp(un.x), y: clamp(un.y) } }, error: null, provider: res.provider, model: res.model };
}


/** Read item names from a zoomed crop of the left item bench column: returns { slots: { [slotIndex]: name } }. */
export async function readItemColumn({ imagePath, occupied = [], signal = null, timeoutMs = 15000 }) {
  const occ = [...new Set(occupied)].filter((n) => Number.isInteger(n) && n >= 0 && n <= 9).sort((a, b) => a - b);
  if (!occ.length) return { slots: {}, error: null, provider: "none", model: null };
  const example = occ.map((i) => `"${i}":"tên hoặc null"`).join(",");
  const prompt = `Đây là ảnh crop CỘT ĐỒ (item bench) bên trái màn hình TFT Set 19, phóng to. Cột có 10 ô xếp dọc từ trên xuống, đánh số ô 0..9. Ô trống thì tối đen; ô có đồ thì có icon.
Theo pixel: các ô ĐANG CÓ ĐỒ là ô ${occ.join(", ")}. Các ô còn lại trống.
Hãy đọc tên trang bị trong từng ô có đồ (tên tiếng Việt như trong game, vd Kiếm B.F., Cung Gỗ, Giáp Lưới, Đai Khổng Lồ, Gậy Quá Khổ, Nước Mắt Nữ Thần, Áo Choàng Bạc, Găng Đấu Tập, Xẻng Vàng, Chảo Vàng...). Nếu icon không phải trang bị thường (vd có số đếm / vật phẩm sự kiện) hoặc không chắc thì để null.
Trả lời CHỈ một JSON đúng dạng: {"slots":{${example}}}`;
  const res = await callWithFallback({ step: "readItemColumn", fnName: "readItemColumn()", explicitModel: null, sessionId: null, files: [imagePath], prompt, timeoutMs, archived: true, signal });
  if (res.cancelled || signal?.aborted) return { slots: {}, error: "cancelled", cancelled: true, provider: res.provider, model: res.model };
  if (!res.ok || !res.text) return { slots: {}, error: res.error || "Không đọc được cột đồ", provider: res.provider, model: res.model };
  const parsed = extractJson(res.text);
  const slots = {};
  if (parsed && typeof parsed === "object") {
    const src = parsed.slots && typeof parsed.slots === "object" ? parsed.slots : parsed;
    for (const k of Object.keys(src)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || idx > 9 || !occ.includes(idx)) continue;
      const v = src[k];
      if (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null") slots[idx] = v.trim();
    }
  }
  log.ok("readItemColumn()", "đọc crop cột đồ", { occupied: occ, slots, ms: res.ms, model: res.model, cost: res.usage?.cost });
  return { slots, error: null, provider: res.provider, model: res.model, ms: res.ms, cost: res.usage?.cost };
}
