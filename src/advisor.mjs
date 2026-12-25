// Advisor: state + knowledge base -> deterministic, testable Advice (Vietnamese for the overlay).
// Flow (docs/FLOW.md): TIMELINE -> TEMPO -> FRAME -> AUGMENT -> LOBBY -> FINAL COMP.
import { normName } from "./kb.mjs";
import { roundInfo, normalizeRoundId, benchmarkLevel, goldToLevel, decisionMoments } from "./timeline.mjs";
import { loadPlaybook, playbookFor } from "./playbook.mjs";
import { log } from "./logger.mjs";

const TIER_VAL = { S: 5, A: 4, B: 3, C: 2, D: 1 };

const WEIGHTS = {
  early: { meta: 0.14, unit: 0.52, trait: 0.1, item: 0.16, aug: 0.08 },
  mid: { meta: 0.3, unit: 0.28, trait: 0.1, item: 0.16, aug: 0.16 },
  late: { meta: 0.36, unit: 0.14, trait: 0.04, item: 0.2, aug: 0.26 },
};

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const r4 = (x) => Math.round(x * 10000) / 10000;

export function displayName(comp) {
  if (!comp) return "?";
  const lv = comp.levelling && comp.levelling !== "Standard" ? ` (${comp.levelling})` : "";
  return `${comp.name}${lv}`;
}

export function normalizeState(raw) {
  const s = raw || {};
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : v != null && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : null);
  const arr = (v) => (Array.isArray(v) ? v : []);
  const state = {
    screenType: s.screenType || "planning",
    stage: num(s.stage),
    round: num(s.round),
    roundId: s.roundId || null,
    planningTimeLeftSec: num(s.planningTimeLeftSec),
    level: num(s.level),
    xp: num(s.xp),
    gold: num(s.gold),
    hp: num(s.hp),
    streak: s.streak ?? null,
    shop: arr(s.shop).map((u) => (typeof u === "string" ? { name: u } : u)).filter((u) => u && u.name),
    board: arr(s.board).map((u) => (typeof u === "string" ? { name: u } : u)).filter((u) => u && u.name),
    bench: arr(s.bench).map((u) => (typeof u === "string" ? { name: u } : u)).filter((u) => u && u.name),
    items: arr(s.items).map((it) => (typeof it === "string" ? it : it?.name)).filter(Boolean),
    orbs: arr(s.orbs)
      .map((o) => ({ x: Number(o?.x), y: Number(o?.y) }))
      .filter((o) => Number.isFinite(o.x) && Number.isFinite(o.y)),
    augmentsOffered: arr(s.augmentsOffered).map((a) => (typeof a === "string" ? { name: a } : a)).filter((a) => a && a.name),
    augmentsOwned: arr(s.augmentsOwned).map((a) => (typeof a === "string" ? a : a?.name)).filter(Boolean),
    traits: arr(s.traits).map((t) => (typeof t === "string" ? { name: t, count: 1 } : t)).filter((t) => t && t.name),
    scoutedPlayer: s.scoutedPlayer && Array.isArray(s.scoutedPlayer.units) ? s.scoutedPlayer : null,
  };
  if (!state.roundId) state.roundId = normalizeRoundId(state);
  const m = String(state.roundId || "").match(/^(\d+)-(\d+)$/);
  if (m) {
    if (state.stage == null) state.stage = Number(m[1]);
    if (state.round == null) state.round = Number(m[2]);
  }
  return state;
}

function collectOwned(state, kb, warnings) {
  const units = new Map(); // normName -> {name, weight, star, cost}
  const add = (entry, sourceWeight) => {
    const raw = kb.findUnit(entry.name);
    const name = raw?.name || entry.name;
    const key = normName(name);
    if (!raw) warnings.push(`Không nhận ra tướng "${entry.name}" trong kho tri thức — bỏ qua khi chấm điểm.`);
    const cost = raw?.cost ?? Number(entry.cost) ?? 1;
    const star = Number(entry.star) || 1;
    const weight = sourceWeight * (star >= 2 ? 1.3 : 1) * (cost >= 4 ? 1.15 : 1);
    const prev = units.get(key);
    if (!prev || weight > prev.weight) units.set(key, { name, weight, star, cost, known: !!raw });
  };
  for (const u of state.board) add(u, 1.0);
  for (const u of state.bench) add(u, 0.8);
  for (const u of state.shop) add(u, 0.5);

  const ownedAugments = [];
  for (const name of state.augmentsOwned) {
    const a = kb.findAugment(name);
    if (a) ownedAugments.push(a);
    else warnings.push(`Không nhận ra augment "${name}".`);
  }
  const offeredAugments = state.augmentsOffered.map((o) => {
    const a = kb.findAugment(o.name);
    if (!a) warnings.push(`Không nhận ra augment "${o.name}" trong kho tri thức.`);
    return { raw: o, aug: a };
  });

  const completedItems = new Set();
  for (const u of state.board) for (const it of u.items || []) completedItems.add(normName(it));
  for (const it of state.items) completedItems.add(normName(it));

  return { units, ownedAugments, offeredAugments, completedItems };
}

function buildsFor(comp, unitId) {
  const items = (comp.unitItems || {})[unitId];
  if (items && items.length) {
    return [
      {
        items: items.slice(0, 3).map((x) => x.item),
        count: items[0].count || 0,
        avg: items[0].avg ?? null,
        itemStats: items.slice(0, 4),
      },
    ];
  }
  const legacy = (comp.builds || {})[unitId];
  return legacy && legacy.length ? legacy.slice(0, 2) : null;
}

function compCarry(comp, kb) {
  const ids = comp.carryIds && comp.carryIds.length ? comp.carryIds : comp.units.map((u) => u.id);
  for (const id of [...ids, ...comp.units.map((u) => u.id)]) {
    const u = comp.units.find((x) => x.id === id);
    const builds = u ? buildsFor(comp, id) : null;
    if (u && builds && builds.length) {
      return { id, name: u.name, cost: u.cost, builds };
    }
  }
  return null;
}

export function earlyFrameFor(comp, level) {
  const keys = Object.keys(comp.earlyOptions || {})
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (keys.length) {
    const lv = Number(level) || 4;
    const k = keys.filter((x) => x <= lv).pop() ?? keys[0];
    const units = comp.earlyOptions[k]?.[0]?.units;
    if (units && units.length) return units;
  }
  return comp.units
    .slice()
    .sort((a, b) => (a.cost || 1) - (b.cost || 1))
    .slice(0, Math.max(3, Number(level) || 4))
    .map((u) => u.name);
}

export function rollLevelFor(comp, kb) {
  const rr = comp.levelPlan?.rerolls || {};
  let bestLevel = null;
  let bestRerolls = 0;
  for (const [lvl, row] of Object.entries(rr)) {
    const n = Number(lvl);
    if (!Number.isFinite(n) || n < 1 || n > 10) continue;
    const v = Number(row?.rerolls) || 0;
    if (v > bestRerolls) {
      bestRerolls = v;
      bestLevel = n;
    }
  }
  if (bestLevel != null) return bestLevel;
  const lv = String(comp.levelling || "");
  const m = lv.match(/(\d)/);
  if (m) return Number(m[1]);
  return lv.startsWith("Fast 8") ? 8 : lv.startsWith("Fast 9") ? 8 : 8;
}

export function mapPlayerToComp(units, kb) {
  const names = (units || []).map((u) => (typeof u === "string" ? u : u?.name)).filter(Boolean);
  const keys = new Set(names.map(normName).filter(Boolean));
  if (keys.size < 3) {
    log.info("mapPlayerToComp()", "bỏ qua (ít hơn 3 tướng)", { names });
    return null;
  }
  let best = null;
  for (const c of kb.activeComps) {
    let hit = 0;
    for (const u of c.units) if (keys.has(normName(u.name))) hit++;
    if (hit < 3) continue;
    const ratio = hit / Math.max(1, c.units.length);
    const score = ratio * 0.7 + Math.min(1, hit / 5) * 0.3;
    if (!best || score > best.score) best = { comp: c, score, hit, ratio };
  }
  if (best && best.ratio >= 0.33) return best;
  return null;
}

export function scoreComps(state, kb, session, info, owned) {
  const active = kb.activeComps;
  if (!active.length) return [];
  const top4s = active.map((c) => c.stats?.top4Rate ?? 0);
  const minT4 = Math.min(...top4s);
  const maxT4 = Math.max(...top4s);
  const span = maxT4 - minT4 || 1;
  const stage = info?.stage ?? state.stage ?? 1;
  const profile = stage <= 2 ? WEIGHTS.early : stage === 3 ? WEIGHTS.mid : WEIGHTS.late;
  const lobbyList = Object.values(session.lobby || {});

  const activeTraits = new Map();
  for (const t of state.traits || []) {
    const tr = kb.findTrait(t.name);
    const key = normName(tr?.name || t.name);
    const cnt = Number(t.count) || 1;
    activeTraits.set(key, Math.max(activeTraits.get(key) || 0, cnt));
  }

  const results = [];
  for (const c of active) {
    // 1) unit fit
    let got = 0;
    let total = 0;
    const matchedUnits = [];
    for (const u of c.units) {
      const cw = 1 + Math.max(0, (u.cost || 1) - 1) * 0.55;
      total += cw;
      const o = owned.units.get(normName(u.name));
      if (o) {
        got += cw * o.weight;
        matchedUnits.push(u.name);
      }
    }
    const unitFit = clamp(got / (total * 0.6), 0, 1);

    // 2) trait fit
    let traitFit = 0;
    const matchedTraits = [];
    if (activeTraits.size && c.traits?.length) {
      let sum = 0;
      for (const [k, need] of c._traitKeys.entries()) {
        const have = activeTraits.get(k) || 0;
        if (have > 0) {
          sum += Math.min(1, have / Math.max(1, need));
          matchedTraits.push(c.traits.find((t) => normName(t.name) === k)?.name || k);
        }
      }
      traitFit = clamp(sum / c.traits.length, 0, 1);
    }

    // 3) item fit (completed items that appear in the main carry's top builds)
    const carry = compCarry(c, kb);
    let itemFit = 0;
    const matchedItems = [];
    if (carry) {
      const buildItems = new Set();
      for (const b of carry.builds) for (const it of b.items) buildItems.add(normName(it));
      let hit = 0;
      for (const it of owned.completedItems) {
        if (buildItems.has(it)) {
          hit++;
          matchedItems.push(it);
        }
      }
      itemFit = buildItems.size ? clamp(hit / Math.min(3, buildItems.size), 0, 1) : 0;
    }

    // 4) augment fit
    let augFit = 0;
    const matchedAugs = [];
    if (owned.ownedAugments.length) {
      const map = kb.compAugments[c.id] || {};
      let sum = 0;
      for (const a of owned.ownedAugments) {
        const tier = map[a.id] || a.tiers;
        const val = TIER_VAL[tier];
        if (val) {
          sum += val / 5;
          matchedAugs.push(`${a.name} (${tier})`);
        }
      }
      augFit = clamp(sum / owned.ownedAugments.length, 0, 1);
    }

    // 5) meta strength
    const metaScore = clamp(((c.stats?.top4Rate ?? 0) - minT4) / span, 0, 1);

    // 6) contest penalty from scouted lobby
    const contest = lobbyList.filter((p) => String(p.compId) === String(c.id)).length;
    const contestPenalty = contest === 0 ? 0 : contest === 1 ? 0.07 : 0.09 + 0.15 + (contest - 2) * 0.05;

    const score = profile.meta * metaScore + profile.unit * unitFit + profile.trait * traitFit + profile.item * itemFit + profile.aug * augFit - contestPenalty;

    const reasons = [];
    if (matchedUnits.length) reasons.push(`có sẵn ${matchedUnits.slice(0, 4).join(", ")}`);
    if (matchedTraits.length) reasons.push(`khớp trait ${matchedTraits.slice(0, 3).join(", ")}`);
    if (matchedItems.length) reasons.push(`đồ khớp carry ${[...new Set(matchedItems)].slice(0, 3).join(", ")}`);
    if (matchedAugs.length) reasons.push(`augment hợp: ${matchedAugs.slice(0, 2).join(", ")}`);
    if (contest) reasons.push(`bị ${contest} người tranh`);

    results.push({
      comp: c,
      compId: String(c.id),
      name: displayName(c),
      score: r4(score),
      metaScore: r4(metaScore),
      fits: { unit: r4(unitFit), trait: r4(traitFit), item: r4(itemFit), aug: r4(augFit) },
      contest,
      matchedUnits,
      carry,
      reasons,
    });
  }
  results.sort((a, b) => b.score - a.score);
  return results;
}

function isEconAugment(a) {
  const tags = [...(a.tags || []), ...(a.manualTags || [])].join(" ").toLowerCase();
  return /economic|econ|gold|interest|income/.test(tags) || /gain \d+ gold|interest|gold/.test(String(a.desc || "").slice(0, 80).toLowerCase());
}

function isTraitAugment(a) {
  const tags = (a.tags || []).join(" ").toLowerCase();
  return (a.associatedTraits && a.associatedTraits.length > 0) || /trait|emblem/.test(tags) || /emblem|trait/.test(String(a.desc || "").slice(0, 120).toLowerCase());
}

export function scoreAugments(state, kb, candidates, info, playbook = null) {
  const offered = state.augmentsOffered || [];
  if (!offered.length) return null;
  const roundId = info?.roundId || state.roundId;
  const top = candidates.slice(0, 3);
  const totalW = top.reduce((a, c) => a + Math.max(0.05, c.score), 0) || 1;
  const pbComp = playbook && playbook.enabled ? playbookFor(playbook, top[0]?.compId ?? top[0]?.comp?.id) : null;

  const picks = offered.map((o) => {
    const a = kb.findAugment(o.name);
    const rarity = o.rarity || a?.rarity || null;
    if (!a) {
      return { name: o.name, known: false, rarity, tier: null, score: 0, verdict: "avoid", why: "Không có trong kho tri thức — không dám đoán, tránh chọn nếu có lựa chọn khác." };
    }
    const tier = a.tiers || null;
    const tierScore = TIER_VAL[tier] != null ? TIER_VAL[tier] / 5 : 0.45;

    // comp fit from per-comp augment tiers (comp-augment_tiers)
    let compFitRaw = 0;
    let compHits = [];
    for (const c of top) {
      const w = Math.max(0.05, c.score);
      const t = kb.compAugments[c.comp.id]?.[a.id];
      const v = TIER_VAL[t] || 0;
      compFitRaw += w * (v / 5);
      if (t && (t === "S" || t === "A")) compHits.push({ name: c.name, tier: t });
    }
    const compFit = totalW ? clamp(compFitRaw / totalW, 0, 1) : 0;

    // synergy: augment mentions a trait/unit of top candidate comps
    const hay = normName(`${a.name} ${a.desc} ${(a.tags || []).join(" ")} ${(a.associatedTraits || []).join(" ")}`);
    let syn = 0;
    const synHits = [];
    for (const c of top) {
      if (a.associatedTraits?.some((t) => c.comp.traits?.some((ct) => ct.id === t))) syn += 0.6;
      for (const t of c.comp.traits || []) {
        const nt = normName(t.name);
        if (nt && hay.includes(nt)) {
          syn += 0.4;
          synHits.push(t.name);
          break;
        }
      }
      for (const u of c.comp.units || []) {
        const nu = normName(u.name);
        if (nu && hay.includes(nu)) {
          syn += 0.3;
          synHits.push(u.name);
          break;
        }
      }
    }
    const synergy = clamp(syn, 0, 1);

    // phase rules (docs/FLOW.md step 4)
    const econ = isEconAugment(a);
    const traitish = isTraitAugment(a);
    let phaseAdj = 0;
    let phaseNote = "";
    if (roundId === "2-1") {
      if (econ) {
        phaseAdj += 0.12;
        phaseNote = "augment kinh tế rất hợp ở 2-1 (còn cả trận để sinh lời)";
      }
      if (traitish && rarity !== "Prismatic") {
        phaseAdj -= 0.08;
        phaseNote = phaseNote || "augment trait/unit ở 2-1 chỉ đáng chọn nếu Prismatic hoặc đã có tướng của trait";
      }
    } else if (roundId === "3-2") {
      if (traitish) {
        phaseAdj += 0.08;
        phaseNote = "augment trait/unit/emblem hợp ở 3-2 để chốt hướng";
      }
      if (econ) {
        phaseAdj -= 0.06;
        phaseNote = phaseNote || "kinh tế bắt đầu hết đất diễn ở 3-2";
      }
    } else if (roundId === "4-2") {
      if (econ) {
        phaseAdj -= 0.25;
        phaseNote = "augment kinh tế gần như vô dụng ở 4-2 — tránh";
      } else {
        phaseAdj += 0.05;
      }
    }

    let pbAdj = 0;
    let pbNote = "";
    if (pbComp && Array.isArray(pbComp.augments)) {
      const hit = pbComp.augments.some((n) => normName(n) === normName(a.name) || normName(n) === normName(a.nameVi));
      if (hit) { pbAdj = 0.08; pbNote = "playbook comp ưa chọn"; }
    }
    const score = 0.42 * tierScore + 0.33 * compFit + 0.15 * synergy + phaseAdj + pbAdj;

    const why = [];
    if (tier) why.push(`tier toàn cục ${tier}`);
    else why.push("chưa có tier toàn cục");
    if (compHits.length) why.push(`rất tốt cho ${compHits.slice(0, 2).map((x) => `${x.name} (${x.tier})`).join(", ")}`);
    else if (compFit >= 0.5) why.push("khớp tốt với comp đang nhắm");
    if (synHits.length) why.push(`hợp trait/tướng: ${[...new Set(synHits)].slice(0, 3).join(", ")}`);
    if (phaseNote) why.push(phaseNote);
    if (pbNote) why.push(pbNote);
    if (rarity) why.push(`độ hiếm ${rarity}`);

    return {
      id: a.id,
      name: a.name,
      known: true,
      rarity,
      tier,
      score: r4(score),
      compFit: r4(compFit),
      synergy: r4(synergy),
      verdict: "avoid",
      why: why.join(" · "),
      econ,
      tags: a.tags || [],
    };
  });

  picks.sort((a, b) => b.score - a.score);
  if (picks[0]?.known) picks[0].verdict = "pick";
  if (picks[1]?.known) picks[1].verdict = "alt";

  const critical = roundId === "2-1" || roundId === "3-2" || roundId === "4-2";
  let note = null;
  if (roundId === "2-1") note = "★★★ AUGMENT #1 — quyết định CẢ TRẬN: chọn cái định hình hướng chơi (econ / tempo / trait / carry). Silver → linh hoạt chưa chốt; Prismatic/Vàng mạnh → chốt hướng ngay.";
  else if (roundId === "3-2") note = "★★★ AUGMENT #2 — chốt hướng đội hình (cơ hội cuối để đổi hướng).";
  else if (roundId === "4-2") note = "★★★ AUGMENT #3 — power spike ngay lập tức, bỏ qua augment kinh tế.";
  return { roundId, critical, note, picks };
}

export function recordScoutPlayer(session, sp, kb, now = Date.now(), roundId = null) {
  session.lobby ||= {};
  const units = (sp?.units || []).map((u) => (typeof u === "string" ? u : u?.name)).filter(Boolean);
  if (!units.length) return null;
  const match = mapPlayerToComp(units, kb);
  const playerName = sp.name || `Đối thủ ${Object.keys(session.lobby).length + 1}`;
  const entry = {
    player: playerName,
    units,
    compId: match ? String(match.comp.id) : null,
    compName: match ? displayName(match.comp) : null,
    hit: match?.hit || 0,
    seenAt: now,
    roundId,
  };
  session.lobby[playerName] = entry;
  session.lastScoutAt = now;
  log.ok("advisor", "recordScoutPlayer()", `${playerName} → ${entry.compName || "?"}`, { units, hit: entry.hit, lobbyCount: Object.keys(session.lobby).length });
  return entry;
}

export function shouldScout(info, session, now = Date.now()) {
  if (!info) return { need: false, reason: "" };
  const lobbyCount = Object.keys(session.lobby || {}).length;
  const sinceScout = session.lastScoutAt ? now - session.lastScoutAt : Infinity;
  if (info.stage <= 1) return { need: false, reason: "Stage 1 chưa cần soi — mọi người chưa chốt đội." };
  if (info.roundId === "2-1") return { need: false, reason: "2-1 vừa chọn augment, chưa cần soi lobby." };
  if (sinceScout < 45000) return { need: false, reason: "Vừa soi lobby xong, chưa cần soi lại." };
  const critical = ["3-2", "4-1", "4-2", "5-1"].includes(info.roundId);
  if (critical) {
    return { need: true, reason: `${info.roundId} là mốc chốt hướng/dùng vàng — cần biết lobby đang chơi gì để tránh trùng.` };
  }
  if (info.stage >= 2 && (lobbyCount < 2 || sinceScout > 90000)) {
    return {
      need: true,
      reason: lobbyCount < 2 ? `Mới biết ${lobbyCount}/7 đối thủ — nên soi để tránh trùng comp.` : "Thông tin lobby đã cũ — soi lại cho chắc.",
    };
  }
  return { need: false, reason: "Lobby còn mới, chưa cần soi lại." };
}

function carouselPriority(finalComp, top) {
  const carry = finalComp?.carry || top?.carry;
  if (carry?.builds?.length) {
    const items = carry.builds[0].items || [];
    if (items.length) return `${items.slice(0, 2).join(" / ")} cho ${carry.name}`;
  }
  return "món đồ cho carry chính của comp đang nhắm (xem mục Chốt đội)";
}

function buildActions({ state, info, top, finalComp, kb, scout }) {
  const actions = [];
  if (!info) {
    actions.push({ text: "Chưa đọc được vòng hiện tại từ ảnh — anh bấm phân tích lại khi đang ở màn hình chuẩn bị (planning)." });
    return actions;
  }
  const stage = info.stage;
  const level = state.level;
  const gold = state.gold;
  const hp = state.hp;
  const levelling = finalComp?.levelling || top?.levelling || top?.comp?.levelling || "Standard";

  if (info.isAugment) {
    if (state.augmentsOffered.length) actions.push({ text: "Chọn augment ngay (em đã chấm điểm ở mục Augment bên dưới).", urgent: true });
    else actions.push({ text: "Vòng augment: mở 3 lựa chọn augment rồi bấm Phân tích (F8) để em chấm điểm.", urgent: true });
  }
  if (stage === 1) {
    actions.push({ text: "Đầu trận (stage 1): mua tướng, xếp board mạnh nhất, ghép đồ components; chưa cần chốt comp." });
    if (state.shop.length) actions.push({ text: "Giữ tướng đôi/cặp đôi trong shop để lên 2-sao; tướng lẻ thì cân nhắc bán lấy vàng." });
    if (!state.board.length) actions.push({ text: "Kéo tướng từ shop/bench lên board ngay để không mất máu oan." });
    return actions;
  }
  if (info.isCarousel) actions.push({ text: `Carousel: ưu tiên lấy ${carouselPriority(finalComp, top)}.` });
  if (info.isPve && !info.isAugment) actions.push({ text: "Vòng quái (PvE): planning ngắn (~20s) — ghép đồ, dọn bench, xếp lại board; không roll." });

  if (level != null) {
    const bm = benchmarkLevel(info.roundId, levelling);
    if (bm && level < bm) {
      const need = goldToLevel(level, bm, kb.tables);
      actions.push({
        text: `Lên cấp ${bm} (đang lv ${level}): còn thiếu ~${need} vàng${gold != null ? ` — đang có ${gold}` : ""}.`,
        urgent: gold != null && gold >= need,
      });
    }
  }

  const lowHp = hp != null && (hp < 35 || (stage >= 4 && hp < 45));
  if (lowHp) {
    actions.push({ text: `Máu thấp (${hp}): ưu tiên giữ máu — roll/lên cấp để ổn định board, đừng giữ 50 vàng.`, urgent: true });
  } else if (stage <= 3 && gold != null) {
    if (gold < 50) actions.push({ text: `Kinh tế: giữ lãi tới mốc 50 vàng (đang ${gold} → còn ${50 - gold} vàng), chỉ tiêu đúng mốc lên cấp.` });
    else actions.push({ text: `Đã ${gold} vàng: dùng vàng dư trên 50 để lên cấp đúng mốc hoặc roll giữ chuỗi.` });
  }

  if (info.roundId === "4-1" || info.roundId === "4-2") {
    if (gold != null && gold >= 30) actions.push({ text: `${info.roundId} — mốc quyết định: lên lvl 7 rồi roll xuống tìm carry (giữ ~10–20 vàng nếu máu > 50).`, urgent: true });
    else actions.push({ text: `${info.roundId} — mốc quyết định: board yếu/máu thấp thì roll ổn định ngay; khoẻ thì lên lvl 8 sớm.`, urgent: true });
  }
  if (info.roundId === "5-1" || info.roundId === "5-2") {
    actions.push({ text: "Lvl 8 + roll tìm 4-cost / 2-sao 4-cost để khoá top 4 (chưa lv 8 thì lên 8 trước).", urgent: true });
  }
  if (stage >= 6) actions.push({ text: "Late game: lvl 9 hoặc roll 2-sao 4/5-cost; chỉnh positioning theo đối thủ từng vòng." });
  if (scout?.need) actions.push({ text: `Soi lobby: ${scout.reason}` });
  return actions;
}

function buildFinalComp(comp, kb, state, reasons = []) {
  const carry = compCarry(comp, kb);
  const stars = new Set((comp.stars || []).map(normName));
  return {
    compId: String(comp.id),
    name: displayName(comp),
    compName: comp.name,
    levelling: comp.levelling,
    locked: true,
    stats: { top4Rate: comp.stats.top4Rate, winRate: comp.stats.winRate, avgPlace: comp.stats.avgPlace, count: comp.stats.count },
    units: comp.units.map((u) => ({
      name: u.name,
      cost: u.cost,
      target: stars.has(normName(u.name)) ? "3★" : "2★",
    })),
    carry: carry
      ? {
          name: carry.name,
          cost: carry.cost,
          builds: carry.builds.map((b) => ({ items: b.items, count: b.count, avg: b.avg })),
        }
      : null,
    earlyFrame: earlyFrameFor(comp, state.level || 4),
    rollLevel: rollLevelFor(comp, kb),
    reasons,
  };
}

export function analyze({ state: rawState, kb, session = {}, now = Date.now() }) {
  session.lobby ||= {};
  session.ownedAugments ||= [];
  session.history ||= [];

  log.step("advisor", "analyze()", "start", { screenType: rawState?.screenType, roundId: rawState?.roundId, stage: rawState?.stage, round: rawState?.round, level: rawState?.level, gold: rawState?.gold, hp: rawState?.hp });
  const state = normalizeState(rawState);
  const warnings = [];
  const info = roundInfo(state.roundId, kb.tables);
  log.ok("advisor", "normalizeState()+roundInfo()", `round ${state.roundId || "?"} (${info?.typeLabel || "không rõ"})`, { index: info?.index, estClock: info?.estClock, shop: state.shop.length, board: state.board.length, offered: state.augmentsOffered.length });

  // --- merge owned augments into session memory
  for (const a of state.augmentsOwned) {
    if (!session.ownedAugments.some((x) => normName(x) === normName(a))) session.ownedAugments.push(a);
  }
  const mergedState = { ...state, augmentsOwned: session.ownedAugments.slice() };

  // --- lobby: scouted player (from scout mode / scouting screen)
  let scoutEntry = null;
  if (state.scoutedPlayer && state.scoutedPlayer.units?.length) {
    scoutEntry = recordScoutPlayer(session, state.scoutedPlayer, kb, now, state.roundId);
  }

  const owned = collectOwned(mergedState, kb, warnings);
  log.ok("advisor", "collectOwned()", `owned units=${owned.units.size}, augments=${owned.ownedAugments.length}, items=${owned.completedItems.size}`, { warnings });
  const scored = scoreComps(mergedState, kb, session, info, owned);
  log.ok("advisor", "scoreComps()", `top3: ${scored.slice(0, 3).map((c) => `${c.name}=${c.score}${c.contest ? `(tranh ${c.contest})` : ""}`).join(" | ")}`);
  const stage = info?.stage ?? state.stage ?? 1;
  const round = info?.round ?? state.round ?? 1;

  // --- commit logic
  // Lock the comp EARLY (from 2-2) so the team can be deployed early: buy comp units, combine/equip guide items, place by role.
  // Before stage 4 the lock can still pivot when another comp clearly fits the current units/items/augments better.
  const commit = !!info && (stage >= 3 || (stage === 2 && round >= 2));
  let chosenId = session.chosenCompId ? String(session.chosenCompId) : null;
  let chosen = null;
  let pivotNote = null;
  if (commit && scored.length) {
    if (chosenId) {
      chosen = scored.find((c) => c.compId === chosenId) || null;
      if (chosen) {
        const alt = scored.find((c) => c.compId !== chosen.compId && c.contest === 0 && c.score > chosen.score + (stage < 4 ? 0.15 : 0.12));
        if (chosen.contest >= 2 && stage < 5 && alt) {
          pivotNote = `Comp đang chốt (${chosen.name}) bị ${chosen.contest} người tranh — cân nhắc pivot sang ${alt.name}.`;
          chosen = alt;
        } else if (stage <= 3 && alt && alt.score > chosen.score + 0.15) {
          pivotNote = `Đổi hướng sớm (${chosen.name} → ${alt.name}) vì ${alt.name} khớp tướng/đồ/augment hiện có hơn.`;
          chosen = alt;
        }
      }
    }
    if (!chosen) {
      chosen = scored[0];
      if (chosen.contest >= 2) {
        const alt = scored.find((c) => c.contest === 0 && c.score >= chosen.score - 0.12) || scored.find((c) => c.contest === 0);
        if (alt) {
          pivotNote = `${chosen.name} đang bị ${chosen.contest} người tranh — chọn ${alt.name} (cửa mở hơn).`;
          chosen = alt;
        }
      }
    }
    session.chosenCompId = chosen.compId;
  } else if (chosenId) {
    // keep provisional direction if still in early game
    chosen = scored.find((c) => c.compId === chosenId) || null;
  }

  const top3 = scored.slice(0, 3);
  const frame = {
    provisional: !commit,
    candidates: top3.map((c) => ({
      compId: c.compId,
      name: c.name,
      score: c.score,
      contest: c.contest,
      reasons: c.reasons,
      top4Rate: c.comp.stats.top4Rate,
      avgPlace: c.comp.stats.avgPlace,
      levelling: c.comp.levelling,
      units: c.comp.units.map((u) => u.name),
      carry: c.carry ? { name: c.carry.name, items: c.carry.builds[0]?.items || [] } : null,
      earlyFrame: earlyFrameFor(c.comp, state.level || 4),
    })),
  };

  const finalComp = commit && chosen ? buildFinalComp(chosen.comp, kb, mergedState, chosen.reasons) : null;
  log.ok("advisor", "buildFinalComp()/commit", finalComp ? `CHỐT ${finalComp.name} (carry ${finalComp.carry?.name || "?"}, roll lv ${finalComp.rollLevel})` : `chưa chốt (stage ${stage}-${round})`, { pivotNote });

  // --- augment advice
  const augment = scoreAugments(mergedState, kb, scored, info, loadPlaybook({ kbPatch: kb?.meta?.patch || null }));
  if (augment) log.ok("advisor", "scoreAugments()", augment.picks.map((p) => `${p.verdict}:${p.name}=${p.score}`).join(" | "), { critical: augment.critical, roundId: augment.roundId });

  // --- lobby section
  const lobbyList = Object.values(session.lobby);
  const contestedCounts = new Map();
  for (const p of lobbyList) {
    if (!p.compId) continue;
    contestedCounts.set(p.compId, (contestedCounts.get(p.compId) || 0) + 1);
  }
  const contested = [...contestedCounts.entries()]
    .map(([cid, n]) => ({ compId: cid, name: displayName(kb.getComp(cid)), players: n }))
    .sort((a, b) => b.players - a.players);
  const lobbyNotes = [];
  if (!lobbyList.length) lobbyNotes.push("Chưa có thông tin lobby — soi bàn đối thủ để tránh trùng comp.");
  if (top3[0]) {
    const t = top3[0];
    if (t.contest === 1) lobbyNotes.push(`${t.name} đang có 1 người chơi — theo dõi, có thể tranh carry.`);
    else if (t.contest >= 2) lobbyNotes.push(`${t.name} đang bị ${t.contest} người tranh — nên chuyển hướng.`);
    else if (lobbyList.length) lobbyNotes.push(`${t.name} chưa bị ai tranh — cửa mở.`);
  }
  if (pivotNote) lobbyNotes.push(pivotNote);
  const openComps = scored
    .filter((c) => c.contest === 0)
    .slice(0, 3)
    .map((c) => ({ compId: c.compId, name: c.name, score: c.score }));
  const lobby = {
    scouted: lobbyList.map((p) => ({ player: p.player, compId: p.compId, compName: p.compName, units: p.units, roundId: p.roundId })),
    contested,
    openComps,
    notes: lobbyNotes,
  };

  // --- scouting need
  const scout = shouldScout(info, session, now);
  log.ok("advisor", "shouldScout()", scout.need ? "CẦN soi lobby" : "không cần soi", { reason: scout.reason, lobbyCount: lobbyList.length });

  // --- tempo actions
  const actions = buildActions({ state: mergedState, info, top: scored[0], finalComp, kb, scout });
  log.ok("advisor", "buildActions()", `${actions.length} việc nên làm`, { actions: actions.map((a) => a.text) });

  // --- time left / urgency
  if (state.planningTimeLeftSec != null) {
    if (state.planningTimeLeftSec <= 8) actions.unshift({ text: `Nhanh lên anh — còn ${state.planningTimeLeftSec}s trong planning!`, urgent: true });
  }

  // --- warnings
  if (kb.meta?.syncedAt && now - kb.meta.syncedAt > 24 * 3600 * 1000) warnings.push("Kho tri thức đã cũ hơn 24 giờ — bấm Nạp tri thức (F5) trước khi vào trận.");
  if (state.screenType === "combat") warnings.push("Ảnh đang ở màn hình combat — phân tích này có thể thiếu thông tin shop/vàng.");
  if (kb.meta?.patch && state.patch && kb.meta.patch !== state.patch) warnings.push(`Patch trên ảnh (${state.patch}) khác kho tri thức (${kb.meta.patch}).`);

  // --- save history (trim)
  session.history.push({
    at: now,
    roundId: state.roundId,
    screenType: state.screenType,
    level: state.level,
    gold: state.gold,
    hp: state.hp,
    topCompId: top3[0]?.compId || null,
    offeredAugments: state.augmentsOffered.map((a) => a.name),
  });
  if (session.history.length > 60) session.history.splice(0, session.history.length - 60);

  const header = {
    roundId: state.roundId,
    roundLabel: info?.typeLabel || null,
    stage: state.stage,
    round: state.round,
    estClock: info?.estClock || null,
    estElapsedSec: info?.estElapsedSec ?? null,
    timeLeftSec: state.planningTimeLeftSec,
    level: state.level,
    gold: state.gold,
    hp: state.hp,
    streak: state.streak,
    screenType: state.screenType,
    decisionMoments: decisionMoments(info),
  };

  log.ok("advisor", "analyze()", "xong", { roundId: state.roundId, topComp: top3[0]?.name, finalComp: finalComp?.name || null, augmentPick: augment?.picks?.[0]?.name || null, scoutNeed: scout.need, warnings: warnings.length });
  return {
    header,
    warnings,
    actions,
    tempo: {
      roundId: state.roundId,
      type: info?.type || null,
      isPve: info?.isPve ?? false,
      nextAugment: info?.nextAugment || null,
      nextCarousel: info?.nextCarousel || null,
      nextPve: info?.nextPve || null,
      benchmarkLevel: benchmarkLevel(state.roundId, chosen?.comp?.levelling || "Standard"),
    },
    frame,
    augment,
    lobby,
    scout,
    scoutEntry,
    finalComp,
    pivotNote,
    meta: { patch: kb.meta?.patch || null, set: kb.meta?.set || null, syncedAt: kb.meta?.syncedAt || null },
  };
}
