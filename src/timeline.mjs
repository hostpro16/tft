// Timeline: round schedule & tempo helpers — the foundation of every advisor decision.
// Data source: data/kb/tables.json (Riot Set 19 tables via MetaTFT lookups).

const PVE_TYPES = new Set(["krugs", "wolves", "raptors", "boss_stage5", "boss_stage6+", "encounter", "intro1", "intro2", "intro3"]);

export const ROUND_TYPE_LABEL = {
  augment: "Chọn Augment ★",
  combat: "Đấu người chơi (PvP)",
  carousel: "Carousel chọn đồ",
  krugs: "Quái Krugs (PvE)",
  wolves: "Sói (PvE)",
  raptors: "Quái Raptors (PvE)",
  boss_stage5: "Boss stage 5 (PvE)",
  "boss_stage6+": "Boss cuối (PvE)",
  encounter: "Vòng mở đầu (PvE)",
  intro1: "Quái nhỏ (PvE)",
  intro2: "Quái nhỏ (PvE)",
  intro3: "Quái nhỏ (PvE)",
};

export function labelForType(type) {
  return ROUND_TYPE_LABEL[type] || type || "Không rõ";
}

const mapCache = new WeakMap();

export function buildRoundMap(tables) {
  if (tables && mapCache.has(tables)) return mapCache.get(tables);
  const order = [];
  const byId = {};
  for (const st of tables?.stages || []) {
    for (const r of st.rounds || []) {
      order.push(r.id);
      byId[r.id] = { stage: st.stage, round: r.round, type: r.type, roundId: r.id };
    }
  }
  order.forEach((id, i) => {
    byId[id].index = i + 1;
  });
  const map = { order, byId };
  if (tables) mapCache.set(tables, map);
  return map;
}

export function normalizeRoundId(state) {
  if (!state) return null;
  if (state.roundId && /^\d+-\d+$/.test(String(state.roundId))) return String(state.roundId);
  if (state.stage != null && state.round != null) {
    const id = `${state.stage}-${state.round}`;
    if (/^\d+-\d+$/.test(id)) return id;
  }
  return null;
}

/**
 * Round info from tables: type, Riot round index, estimated match clock, upcoming special rounds.
 * estElapsedSec uses 60s per round (post patch 18.4 median-ish; see docs/TIMELINE.md).
 */
export function roundInfo(roundId, tables) {
  const id = String(roundId || "");
  if (!/^\d+-\d+$/.test(id)) return null;
  const map = buildRoundMap(tables || {});
  const known = map.byId[id];
  const [st, rd] = id.split("-").map(Number);
  const stage = known?.stage ?? st;
  const round = known?.round ?? rd;
  const type = known?.type || (st === 1 ? "intro" : "combat");
  const index = known?.index ?? (stage === 1 ? round : 4 + (stage - 2) * 7 + round);
  const isPve = PVE_TYPES.has(type);
  const pos = map.order.indexOf(id);
  const upcoming = pos >= 0 ? map.order.slice(pos + 1) : [];
  const nextAugment = upcoming.find((rid) => map.byId[rid].type === "augment") || null;
  const nextCarousel = upcoming.find((rid) => map.byId[rid].type === "carousel") || null;
  const nextPve = upcoming.find((rid) => PVE_TYPES.has(map.byId[rid].type)) || null;
  const estElapsedSec = Math.max(0, (index - 1) * 60);

  return {
    roundId: id,
    stage,
    round,
    index,
    type,
    typeLabel: labelForType(type),
    isPve,
    isCombat: type === "combat",
    isCarousel: type === "carousel",
    isAugment: type === "augment",
    isBoss: String(type).startsWith("boss"),
    planningSec: type === "carousel" ? 30 : isPve ? 20 : 30,
    estElapsedSec,
    estClock: formatClock(estElapsedSec),
    nextAugment,
    nextCarousel,
    nextPve,
    nextRounds: upcoming.slice(0, 3).map((rid) => ({ roundId: rid, ...map.byId[rid], typeLabel: labelForType(map.byId[rid].type) })),
  };
}

export function formatClock(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

/** Standard level benchmark by round (adjusted by comp levelling style: lvl 6 / lvl 7 / Fast 8 / Fast 9…). */
export function benchmarkLevel(roundId, levelling = "Standard") {
  const m = String(roundId || "").match(/^(\d+)-(\d+)$/);
  if (!m) return null;
  const stage = Number(m[1]);
  const round = Number(m[2]);
  const lv = String(levelling || "Standard");

  if (stage <= 1) return 3;
  if (lv === "lvl 5") return Math.min(stage >= 3 ? 5 : 4, baseBenchmark(stage, round));
  if (lv === "lvl 6") return stage >= 3 ? 6 : baseBenchmark(stage, round);
  if (lv === "lvl 7") {
    if (stage === 3 && round >= 2) return 7;
    if (stage >= 4) return 7;
    return baseBenchmark(stage, round);
  }
  if (lv === "Fast 8") {
    if (stage === 4 && round >= 2) return 8;
    if (stage >= 5) return 8;
    return baseBenchmark(stage, round);
  }
  if (lv === "Fast 9") {
    if (stage >= 5) return 9;
    if (stage === 4 && round >= 3) return 8;
    return baseBenchmark(stage, round);
  }
  return baseBenchmark(stage, round);
}

function baseBenchmark(stage, round) {
  if (stage <= 1) return 3;
  if (stage === 2) return round <= 3 ? 4 : 5;
  if (stage === 3) return round === 1 ? 5 : 6;
  if (stage === 4) return 7;
  if (stage === 5) return 8;
  return 9;
}

/** XP needed to go from `level` to `level + 1`, from tables.expPerLevel. */
export function xpToNext(level, tables) {
  const bps = tables?.expPerLevel?.ExpBreakpoints || [];
  let xp = null;
  for (const [minLevel, cost] of bps) {
    if (level >= minLevel) xp = cost;
  }
  return xp && xp > 0 ? xp : 0;
}

/** Total gold needed to buy enough XP to reach `targetLevel` (4 gold = 4 XP → 1 gold per XP, rounded to 4). */
export function goldToLevel(level, targetLevel, tables) {
  if (!level || !targetLevel || level >= targetLevel) return 0;
  let xp = 0;
  for (let l = level; l < targetLevel; l++) xp += xpToNext(l, tables);
  return Math.ceil(xp / 4) * 4;
}

/** Key decision markers for each special round — the "★★★" moments from docs/TIMELINE.md. */
export function decisionMoments(roundInfoObj) {
  if (!roundInfoObj) return [];
  const id = roundInfoObj.roundId;
  if (id === "2-1") return ["★★★ AUGMENT #1 — quyết định cả trận: chọn 1 trong 3 augment để định hình hướng chơi (econ / tempo / trait / carry)."];
  if (id === "3-2") return ["★★★ AUGMENT #2 — chốt hướng đội hình; đây là cơ hội cuối để đổi hướng; mốc lvl 6."];
  if (id === "4-1") return ["★★★ 4-1 — stage quyết định: cân nhắc lên lvl 7/8 và roll tìm carry để ổn định máu."];
  if (id === "4-2") return ["★★★ AUGMENT #3 — power spike ngay lập tức: ưu tiên augment mạnh cho board hiện tại, bỏ qua augment kinh tế."];
  if (id === "5-1") return ["★★ Lvl 8 + roll tìm 4-cost (hoặc 2-sao 4-cost) để khoá top 4."];
  if (roundInfoObj.isCarousel) return ["★★ Carousel: ưu tiên món đồ cho carry chính của comp đang nhắm."];
  if (roundInfoObj.isPve) return ["★★ Vòng quái miễn phí (PvE): planning ngắn ~20s — ghép đồ, dọn bench, không roll."];
  if (roundInfoObj.stage === 1) return ["★ Stage 1: lấy tướng, chơi board mạnh nhất, ghép đồ; chưa cần chốt comp."];
  return [];
}
