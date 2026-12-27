// Auto-play loop runner (coordination layer).
// Pure policy: autoplay-plan.mjs (planAutoplay). Input execution: main.mjs autoAct() -> input-win.mjs (koffi/user32).
// Each iteration: capture TFT window -> parse state -> advisor -> plan -> act -> delay.
// Stops when plan says stop (game ended / too many non-TFT screens), on abort signal (F10), or after too many consecutive errors.
import { planAutoplay, orbKey, isChestName } from "./autoplay-plan.mjs";
import { normName } from "./kb.mjs";
import fs from "node:fs";
import crypto from "node:crypto";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Adaptive wait per screen type — fewer vision calls = fewer tokens. Env-tunable. */
export function smartDelayMs(state, actionMs = 900, env = process.env) {
  const st = state?.screenType || "other";
  if (st === "combat") return Math.max(1200, Number(env.TFT_AUTO_COMBAT_WAIT_MS) || 3000);
  if (st === "carousel") return Math.max(800, Number(env.TFT_AUTO_CAROUSEL_WAIT_MS) || 1500);
  if (st === "other") return Math.max(800, Number(env.TFT_AUTO_OTHER_WAIT_MS) || 2000);
  if (st === "augment_choice") return 2500;
  if (st === "planning") {
    // Fast match tempo: keep planning loops snappy so buys/places/XP land before the timer runs out.
    const tl = state?.planningTimeLeftSec;
    if (Number.isFinite(tl)) return tl > 12 ? 1200 : tl > 6 ? 700 : 300;
    return Math.min(Math.max(Number(actionMs) || 900, 400), 1200);
  }
  return Math.min(Math.max(Number(actionMs) || 900, 900), 3000);
}

function fileHash(file) {
  try { return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex"); } catch { return null; }
}

/**
 * @param {object} ctx
 * @param {AbortSignal} ctx.signal
 * @param {() => boolean} [ctx.isCurrent]
 * @param {object} ctx.kb
 * @param {(o:{signal:AbortSignal}) => Promise<string>} ctx.capture -> imagePath
 * @param {(shot:string, o:{signal:AbortSignal, step:string}) => Promise<{state:object, advice:object}>} ctx.analyze
 * @param {(shot:string, names:string[], o:{signal:AbortSignal}) => Promise<Array<{index:number,name?:string,x:number,y:number}>>} ctx.locateAugment
 * @param {(action:object, o:object) => Promise<{ok?:boolean, detail?:string, delayMs?:number, placement?:{name:string,boardSlot:number}}>} ctx.act
 * @param {(text:string)=>void} [ctx.onProgress]
 * @param {(ev:object)=>void} [ctx.onEvent]
 * @param {(ms:number)=>Promise<void>} [ctx.sleep]
 * @param {object} ctx.log
 */
export async function runAutoplayLoop(ctx) {
  const { signal, isCurrent, kb, capture, analyze, locateAugment, act, onProgress, onEvent, log } = ctx;
  const sleep = ctx.sleep || defaultSleep;
  const memory = { otherStreak: 0, placements: {}, lastScoutAt: 0, nextOpponent: 0, pending: null, prevState: null, failedStreak: 0 };
  const startedAt = Date.now();
  const MAX_MS = Number(process.env.TFT_AUTOPLAY_MAX_MS || 45 * 60 * 1000);
  let iterations = 0;
  let consecutiveErrors = 0;
  let fgWaits = 0;
  let lastShotHash = null;
  let lastState = null;
  let skippedAi = 0;
  let aiCalls = 0;
  const aborted = () => !!signal?.aborted || (isCurrent && !isCurrent());
  const alive = () => !aborted();

  log.step("auto", "runAutoplayLoop()", "vào vòng lặp auto-play", { maxMs: MAX_MS, kbPatch: kb?.meta?.patch || null, tokenSaving: { combatWaitMs: smartDelayMs({ screenType: "combat" }), otherWaitMs: smartDelayMs({ screenType: "other" }), skipUnchanged: true } });

  try {
  while (alive()) {
    if (Date.now() - startedAt > MAX_MS) return { stopped: true, reason: "quá thời gian tối đa", iterations };
    // Game not in foreground (user alt-tabbed to chat/VS Code): wait quietly — no capture, no AI call, no error.
    if (ctx.canAct && !ctx.canAct()) {
      fgWaits++;
      if (fgWaits === 1 || fgWaits % 10 === 0) {
        log.info("auto", "runAutoplayLoop()", "game chưa ở foreground — tạm chờ (chưa chụp, không gọi AI, không tính lỗi)", { fgWaits });
        onProgress?.("▶ Auto-play đang chờ anh quay lại cửa sổ game…");
      }
      await sleep(1200);
      continue;
    }
    fgWaits = 0;
    iterations++;
    const tag = `auto #${iterations}`;
    try {
      onProgress?.(`▶ Auto-play · lượt ${iterations} — đang chụp màn hình game…`);
      const shot = await capture({ signal });
      if (aborted()) {
        log.info(tag, "runAutoplayLoop()", "đã dừng ngay sau capture (không analyze/không input)", { iterations });
        return { stopped: false, reason: "aborted", iterations };
      }

      // ---- Token saving: if the screenshot is byte-identical and we were on a passive screen
      // (combat/carousel/other/scout), skip the vision call completely and just wait.
      const shotHash = fileHash(shot);
      const prevScreen = lastState?.screenType || null;
      const passive = ["combat", "carousel", "other", "scout", "augment_choice"].includes(prevScreen);
      if (shotHash && shotHash === lastShotHash && passive) {
        skippedAi++;
        const ms = smartDelayMs(lastState);
        log.step(tag, "tokenSaving()", `ảnh không đổi (${prevScreen}) — bỏ qua gọi AI, chờ ${ms}ms (tiết kiệm token)`, { skippedAi, aiCalls });
        onProgress?.(`▶ Lượt ${iterations} · ${prevScreen} không đổi — bỏ qua đọc ảnh, chờ ${(ms / 1000).toFixed(1)}s (tiết kiệm token)…`);
        await sleep(ms);
        continue;
      }
      lastShotHash = shotHash;

      onProgress?.(`▶ Auto-play · lượt ${iterations} — em đang đọc trận & quyết định…`);
      const { state, advice } = await analyze(shot, { signal, step: `${tag} analyze` });
      aiCalls++;
      lastState = state;
      if (aborted()) {
        log.info(tag, "runAutoplayLoop()", "đã dừng sau analyze (không input)", { iterations });
        return { stopped: false, reason: "aborted", iterations };
      }

      if (memory.pending && memory.prevState) {
        const check = verifyAction(memory.pending, memory.prevState, state);
        if (check.ok) {
          memory.failedStreak = 0;
          log.ok(tag, "verifyAction()", `${memory.pending.type} ${memory.pending.name || ""} có hiệu lực: ${check.detail}`, { action: memory.pending, detail: check.detail });
        } else if (memory.pending.type === "carousel") {
          log.info(tag, "verifyAction()", `carousel chưa chọn được (${check.detail}) — sẽ click lại vòng sau`, { detail: check.detail });
        } else {
          memory.failedStreak++;
          if (memory.pending.type === "combine" && Number.isInteger(memory.pending.itemSlotA) && Number.isInteger(memory.pending.itemSlotB)) {
            // Item names/crops can be misread (icon mismatch) → don't retry the same drag forever; skip this pair for 60s and move on.
            const key = `${memory.pending.itemSlotA}-${memory.pending.itemSlotB}`;
            memory.combineSkip = { ...(memory.combineSkip || {}), [key]: Date.now() + 60000 };
            log.warn(tag, "verifyAction()", `ghép đồ ${key} không hiệu lực — bỏ qua cặp ô này 60s để mua tướng/lên cấp tiếp`, { key });
          }
          log.warn(tag, "verifyAction()", `${memory.pending.type} ${memory.pending.name || ""} KHÔNG thấy hiệu lực (${memory.failedStreak}/4): ${check.detail}`, { action: memory.pending, before: memory.prevState, after: state });
          if (memory.failedStreak >= 4) {
            const reason = `${memory.failedStreak} hành động liên tiếp không có hiệu lực — dừng để anh kiểm tra toạ độ/log`;
            log.warn(tag, "verifyAction()", "DỪNG auto: " + reason);
            onEvent?.({ type: "autoplay-end", reason });
            return { stopped: true, reason, iterations };
          }
        }
        memory.pending = null;
      }
      if ((memory.prevState?.orbs?.length || 0) > (state.orbs?.length || 0)) memory.orbTries = {};
      memory.prevState = state;
      memory.otherStreak = state.screenType === "other" ? (memory.otherStreak || 0) + 1 : 0;
      if (state.scoutedPlayer) memory.lastScoutAt = Date.now();

      const actions = planAutoplay({ state, advice, kb, memory, now: Date.now() });
      const first = actions[0];
      log.step(`${tag} plan`, "planAutoplay()", `kế hoạch: ${actions.map((a) => a.type + (a.name ? ":" + a.name : "")).join(" → ") || "(rỗng)"}`, {
        roundId: state.roundId, screenType: state.screenType, level: state.level, gold: state.gold, hp: state.hp,
        reason: first?.reason || null,
      });
      if (first?.reason) onProgress?.(`▶ Lượt ${iterations} · ${state.roundId || "?"} · lv${state.level ?? "?"} · ${state.gold ?? "?"} vàng · ${state.hp ?? "?"} máu — ${first.reason}`);
      onEvent?.({
        type: "autoplay-step",
        iteration: iterations,
        text: `▶ Lượt ${iterations} · ${state.roundId || "?"} · lv${state.level ?? "?"} · ${state.gold ?? "?"} vàng · ${state.hp ?? "?"} máu — ${first?.reason || first?.type || ""}`,
      });

      for (const rawAction of actions) {
        if (aborted()) return { stopped: false, reason: "aborted", iterations };
        const action = { ...rawAction };
        if (action.type === "stop") {
          log.info(`${tag} plan`, "planAutoplay()", "STOP: " + action.reason);
          return { stopped: true, reason: action.reason, iterations };
        }
        if (action.type === "wait") {
          const ms = smartDelayMs(state, action.ms);
          log.info(`${tag} plan`, "tokenSaving()", `chờ thông minh ${ms}ms (${state.screenType}${Number.isFinite(state.planningTimeLeftSec) ? `, còn ${state.planningTimeLeftSec}s` : ""}) — giảm số lần gọi vision`, { ms, screenType: state.screenType, timeLeftSec: state.planningTimeLeftSec ?? null });
          onProgress?.(`▶ Lượt ${iterations} · chờ ${(ms / 1000).toFixed(1)}s (${state.screenType}) — tiết kiệm token…`);
          await sleep(ms);
          break;
        }
        if (action.type === "augment") {
          const names = (state.augmentsOffered || []).map((a) => a.name);
          try {
            const cards = await locateAugment(shot, names, { signal });
            if (aborted()) return { stopped: false, reason: "aborted", iterations };
            const card = (cards || []).find((c) => c.index === action.index || (c.name && normName(c.name) === normName(action.name)));
            if (card && Number.isFinite(card.x) && Number.isFinite(card.y)) {
              action.x = card.x;
              action.y = card.y;
              log.ok(`${tag} locateAugment`, "locateAugment()", `thẻ "${action.name}" tại (${Math.round(card.x)},${Math.round(card.y)})/1000`, { cards });
            } else {
              log.warn(`${tag} locateAugment`, "locateAugment()", "không định vị được thẻ — dùng layout đã canh", { cards });
            }
          } catch (e) {
            if (e?.cancelled || aborted()) return { stopped: false, reason: "aborted", iterations };
            log.warn(`${tag} locateAugment`, "locateAugment()", "lỗi — dùng layout đã canh: " + (e?.message || e));
          }
        }
        const res = await act(action, { signal, step: `${tag} act(${action.type})`, shot, state, advice });
        if (aborted()) {
          log.info(tag, "runAutoplayLoop()", "đã dừng ngay sau act", { iterations, type: action.type });
          return { stopped: false, reason: "aborted", iterations };
        }
        if (res?.placement?.name != null) memory.placements[normName(res.placement.name)] = res.placement.boardSlot;
        if (res?.ok !== false && ["buy", "buyXp", "reroll", "augment", "place", "equip", "equipLocated", "combine", "carousel", "sellBench"].includes(action.type) && !memory.pending) memory.pending = { ...action };
        if (action.type === "scout") {
          memory.lastScoutAt = Date.now();
          memory.nextOpponent = ((action.opponentIndex ?? 0) + 1) % 8;
        }
        if (action.type === "move") {
          const k = orbKey(action);
          memory.orbTries = memory.orbTries || {};
          memory.orbTries[k] = (memory.orbTries[k] || 0) + 1;
          if (memory.orbTries[k] >= 3) {
            memory.orbBlacklist = { ...(memory.orbBlacklist || {}), [k]: Date.now() + 60000 };
            memory.orbTries[k] = 0;
            log.warn(tag, "orbGuard()", `orb tại (${action.x},${action.y}) không nhặt được sau 3 lần — bỏ qua vị trí này 60s`, { key: k });
          }
        }
        log.ok(`${tag} act`, `autoAct(${action.type})`, `${res?.ok === false ? "✗" : "✓"} ${res?.detail || action.type}`, { delayMs: res?.delayMs });
        if (res?.detail) onProgress?.(`▶ Lượt ${iterations} · ${res.detail}`);
        onEvent?.({ type: "autoplay-step", iteration: iterations, text: `▶ Lượt ${iterations} · ${res?.detail || action.type}` });
        await sleep(res?.delayMs ?? 350);
      }
      consecutiveErrors = 0;
      await sleep(120);
    } catch (e) {
      if (e?.cancelled || aborted()) {
        log.info(tag, "runAutoplayLoop()", "đã dừng theo yêu cầu", { iterations });
        return { stopped: false, reason: "aborted", iterations };
      }
      if (/foreground/i.test(String(e?.message || ""))) {
        consecutiveErrors = 0;
        log.info(tag, "runAutoplayLoop()", "game không ở foreground khi gửi input — chờ anh quay lại game (không tính là lỗi)", { iterations });
        await sleep(1500);
        continue;
      }
      consecutiveErrors++;
      log.fail(tag, "runAutoplayLoop()", e, { iterations, consecutiveErrors });
      if (consecutiveErrors >= 6) return { stopped: true, reason: `quá nhiều lỗi liên tiếp (${consecutiveErrors}): ${e?.message || e}`, iterations };
      await sleep(Math.min(smartDelayMs({ screenType: "other" }), 3500));
    }
  }
  return { stopped: false, reason: "aborted", iterations };
  } finally {
    log.info("auto", "tokenSaving()", `tổng kết token: gọi AI ${aiCalls} lần, bỏ qua ${skippedAi} lần nhờ ảnh không đổi`, { aiCalls, skippedAi, iterations });
  }
}


/** Did the action we just tried actually change the next parsed state? */
export function verifyAction(action, before, after) {
  if (!action || !before || !after) return { ok: true, detail: "không đủ dữ liệu để so" };
  const shopNames = (s) => (s?.shop || []).map((u) => u.name).join("|");
  const len = (s, k) => (s?.[k] || []).length;
  if (action.type === "buy")
    return len(after, "bench") > len(before, "bench") || (Number.isFinite(after.gold) && Number.isFinite(before.gold) && after.gold < before.gold) || shopNames(after) !== shopNames(before)
      ? { ok: true, detail: "gold/bench/shop đã đổi" } : { ok: false, detail: "gold, bench và shop không đổi" };
  if (action.type === "buyXp")
    return (Number.isFinite(after.gold) && Number.isFinite(before.gold) && after.gold <= before.gold - 3) || (after.level ?? 0) > (before.level ?? 0)
      ? { ok: true, detail: "gold giảm hoặc level tăng" } : { ok: false, detail: "gold/level không đổi" };
  if (action.type === "reroll")
    return (Number.isFinite(after.gold) && Number.isFinite(before.gold) && after.gold <= before.gold - 1) || shopNames(after) !== shopNames(before)
      ? { ok: true, detail: "gold giảm hoặc shop đổi" } : { ok: false, detail: "gold và shop không đổi" };
  if (action.type === "augment")
    return len(after, "augmentsOffered") < len(before, "augmentsOffered") || (after.screenType && after.screenType !== "augment_choice")
      ? { ok: true, detail: "đã rời màn chọn augment" } : { ok: false, detail: "vẫn còn 3 augment" };
  if (action.type === "sellBench")
    return len(after, "bench") < len(before, "bench") || len(after, "items") > len(before, "items") || !(after.bench || []).some((u) => isChestName(u?.name ?? u))
      ? { ok: true, detail: "rương đã bán/bench giảm hoặc items tăng" } : { ok: false, detail: "rương vẫn còn trên bench" };
  if (action.type === "place")
    return len(after, "board") > len(before, "board") || len(after, "bench") < len(before, "bench")
      ? { ok: true, detail: "board tăng hoặc bench giảm" } : { ok: false, detail: "board và bench không đổi" };
  if (action.type === "combine")
    return len(after, "items") < len(before, "items") ? { ok: true, detail: "đã ghép đồ (items giảm)" } : { ok: false, detail: "items không giảm" };
  if (action.type === "equip" || action.type === "equipLocated")
    return len(after, "items") < len(before, "items") || (after.board || []).some((u) => (u.items || []).length > 0)
      ? { ok: true, detail: "đồ đã gắn" } : { ok: false, detail: "items không giảm" };
  if (action.type === "carousel")
    return after.screenType !== "carousel" || len(after, "board") > len(before, "board") || len(after, "bench") > len(before, "bench")
      ? { ok: true, detail: "đã chọn/rời carousel" } : { ok: false, detail: "vẫn ở carousel" };
  return { ok: true, detail: "không cần kiểm tra" };
}
