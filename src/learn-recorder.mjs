// Learn-mode pure input recorder: click/drag/key events + window-rect normalization (no fs, no Electron).

// Convert a window-normalized point (inputs.jsonl nx/ny, relative to TFT window rect) into the
// layout coordinate space (0-1000 of the 2560x1440 reference screen used by game-layout.mjs).
export function toLayoutNorm(nx, ny, win) {
  const x = Number(nx), y = Number(ny);
  if (!win || !(win.width > 0) || !(win.height > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return { x, y };
  const px = win.x + (x / 1000) * win.width;
  const py = win.y + (y / 1000) * win.height;
  return { x: (px / 2560) * 1000, y: (py / 1440) * 1000 };
}

export function normPoint(x, y, win) {
  if (!win || !(win.width > 0) || !(win.height > 0)) return { nx: 0, ny: 0 };
  const clamp = (v) => Math.max(0, Math.min(1000, v));
  const nx = Math.round(((x - win.x) / win.width) * 1000);
  const ny = Math.round(((y - win.y) / win.height) * 1000);
  return { nx: clamp(Number.isFinite(nx) ? nx : 0), ny: clamp(Number.isFinite(ny) ? ny : 0) };
}

const VK_NAMES = {
  0x20: "SPACE", 0x0d: "ENTER", 0x09: "TAB", 0x1b: "ESC",
  0x25: "LEFT", 0x26: "UP", 0x27: "RIGHT", 0x28: "DOWN",
  0x10: "SHIFT", 0x11: "CTRL", 0x12: "ALT", 0xa0: "SHIFT", 0xa1: "SHIFT", 0xa2: "CTRL", 0xa3: "CTRL", 0xa4: "ALT", 0xa5: "ALT",
};

export function keyName(vk) {
  const v = Number(vk);
  if (VK_NAMES[v]) return VK_NAMES[v];
  if (v >= 0x30 && v <= 0x39) return String.fromCharCode(v);
  if (v >= 0x41 && v <= 0x5a) return String.fromCharCode(v);
  if (v >= 0x60 && v <= 0x69) return "NUM" + (v - 0x60);
  return "VK_" + v.toString(16).toUpperCase();
}

const MOD_SHIFT = [0x10, 0xa0, 0xa1];
const MOD_CTRL = [0x11, 0xa2, 0xa3];
const MOD_ALT = [0x12, 0xa4, 0xa5];
const BUTTONS = ["left", "right", "middle", "x1", "x2"];

/** Stateful sampler: feed it 25ms frames, it returns the input events completed at that frame. */
export class InputTracker {
  constructor({ dragThresholdPx = 12, dragMaxMs = 3000 } = {}) {
    this.dragThresholdPx = dragThresholdPx;
    this.dragMaxMs = dragMaxMs;
    this.prevKeys = new Set();
    this.pending = {};
  }

  sample(frame) {
    const out = [];
    if (!frame || !frame.foreground || !frame.win) {
      this.pending = {};
      this.prevKeys = new Set();
      return out;
    }
    const t = Number(frame.t) || 0;
    const x = Number(frame.x) || 0;
    const y = Number(frame.y) || 0;
    const win = frame.win;
    const buttons = frame.buttons || {};
    for (const b of BUTTONS) {
      const down = !!buttons[b];
      const p = this.pending[b];
      if (down && !p) {
        this.pending[b] = { downAt: t, downPos: { x, y }, lastPos: { x, y }, maxDist: 0 };
      } else if (down && p) {
        const d = Math.hypot(x - p.downPos.x, y - p.downPos.y);
        if (d > p.maxDist) p.maxDist = d;
        p.lastPos = { x, y };
      } else if (!down && p) {
        delete this.pending[b];
        const durationMs = Math.max(0, t - p.downAt);
        if (durationMs <= this.dragMaxMs && p.maxDist >= this.dragThresholdPx) {
          out.push({
            t, type: "drag", button: b,
            from: { x: p.downPos.x, y: p.downPos.y, ...normPoint(p.downPos.x, p.downPos.y, win) },
            to: { x, y, ...normPoint(x, y, win) },
            durationMs, win: { ...win },
          });
        } else {
          out.push({ t, type: "click", button: b, x: p.downPos.x, y: p.downPos.y, ...normPoint(p.downPos.x, p.downPos.y, win), win: { ...win } });
        }
      }
    }
    const keysDown = new Set((frame.keysDown || []).map(Number));
    const mods = {
      shift: MOD_SHIFT.some((k) => keysDown.has(k)),
      ctrl: MOD_CTRL.some((k) => keysDown.has(k)),
      alt: MOD_ALT.some((k) => keysDown.has(k)),
    };
    for (const vk of keysDown) {
      if (this.prevKeys.has(vk)) continue;
      out.push({ t, type: "key", key: keyName(vk), vk, mods, win: { ...win } });
    }
    this.prevKeys = keysDown;
    return out;
  }
}

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

/** Classify a normalized 0-1000 point into the game area it lands on (layout from game-layout.mjs). */
export function classifyZone(nx, ny, layout = {}) {
  const x = Number(nx), y = Number(ny);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return "arena";
  const near = (p, r) => p && dist(x, y, p.x, p.y) <= r;
  const nearest = (list, r) => {
    if (!Array.isArray(list)) return -1;
    let best = -1, bestD = r;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p) continue;
      const d = dist(x, y, p.x, p.y);
      if (d <= bestD) { bestD = d; best = i; }
    }
    return best;
  };
  if (near(layout.buyXp, 40)) return "buyXp";
  if (near(layout.reroll, 40)) return "reroll";
  let i = nearest(layout.augmentCards, 70);
  if (i >= 0) return "augment:" + i;
  i = nearest(layout.shopSlots, 45);
  if (i >= 0) return "shop:" + i;
  i = nearest(layout.itemSlots, 42);
  if (i >= 0) return "item:" + i;
  i = nearest(layout.benchSlots, 42);
  if (i >= 0) return "bench:" + i;
  i = nearest(layout.boardSlots, 55);
  if (i >= 0) return "board:" + i;
  if (layout.opponents && Math.abs(x - layout.opponents.x) <= 45) return "opponent";
  return "arena";
}

// Contextual classification: augment cards exist only on augment_choice screens; on planning/combat
// the card positions overlap the center board hexes, so ignore augmentCards there.
export function classifyInputPoint(nx, ny, win, screenType, layout = {}) {
  const p = toLayoutNorm(nx, ny, win);
  const lay = screenType === "augment_choice" ? layout : { ...layout, augmentCards: [] };
  return classifyZone(p.x, p.y, lay);
}

const unitStars = (u) => {
  const s = Number(u?.star);
  if (Number.isFinite(s) && s >= 1) return s;
  return 1;
};
const bump = (obj, key) => { if (key) obj[key] = (obj[key] || 0) + 1; };

/** Build the big-picture summary (rounds + tempo/form/HP/input metrics) from raw learn data. */
export function buildLearnSummary({ sessionId = null, matchNumber = null, startedAt = null, endedAt = null, inputs = [], snapshots = [], shots = 0, result = null, layout = null } = {}) {
  const snaps = (snapshots || []).slice().sort((a, b) => (a.t || 0) - (b.t || 0));
  const rounds = [];
  const byRound = new Map();
  for (const s of snaps) {
    const rid = s.roundId || "(unknown)";
    let r = byRound.get(rid);
    if (!r) {
      r = {
        roundId: rid, firstTs: s.t ?? null, lastTs: s.t ?? null,
        stage: s.stage ?? null,
        hpStart: s.hp ?? null, hpEnd: s.hp ?? null,
        goldStart: s.gold ?? null, goldEnd: s.gold ?? null,
        levelStart: s.level ?? null, levelEnd: s.level ?? null,
        boardMax: 0, twoStarMax: 0, threeStarMax: 0,
        compName: null, carryName: null,
        snapshots: 0,
      };
      byRound.set(rid, r);
      rounds.push(r);
    }
    r.lastTs = s.t ?? r.lastTs;
    r.snapshots += 1;
    if (s.hp != null) r.hpEnd = s.hp;
    if (s.gold != null) r.goldEnd = s.gold;
    if (s.level != null) r.levelEnd = s.level;
    const board = Array.isArray(s.board) ? s.board : [];
    r.boardMax = Math.max(r.boardMax, board.length);
    r.twoStarMax = Math.max(r.twoStarMax, board.filter((u) => unitStars(u) >= 2).length);
    r.threeStarMax = Math.max(r.threeStarMax, board.filter((u) => unitStars(u) >= 3).length);
    if (s.advice?.compName) r.compName = s.advice.compName;
    if (s.advice?.carryName) r.carryName = s.advice.carryName;
  }

  const metrics = {
    clicks: 0, drags: 0, keys: 0, wheel: 0,
    inputByZone: {}, keyPresses: {},
    xpClicks: 0, rerollClicks: 0, goldSpentXpEst: 0, goldSpentRerollEst: 0,
    places: 0, combines: 0, equips: 0,
    levelUps: [], firstTwoStarRound: null, firstThreeStarRound: null, compLockRound: null,
    hpDrops: [],
    shots: Number(shots) || 0, snapshots: snaps.length, visionCostUsd: 0,
  };
  for (const ev of inputs || []) {
    if (!ev) continue;
    if (ev.type === "key") { metrics.keys += 1; bump(metrics.keyPresses, ev.key); continue; }
    if (ev.type === "wheel") { metrics.wheel += 1; continue; }
    if (ev.type === "click") {
      metrics.clicks += 1;
      const z = classifyInputPoint(ev.nx, ev.ny, ev.win, ev.screenType, layout || {});
      bump(metrics.inputByZone, z);
      if (z === "buyXp") { metrics.xpClicks += 1; metrics.goldSpentXpEst += 4; }
      if (z === "reroll") { metrics.rerollClicks += 1; metrics.goldSpentRerollEst += 2; }
      continue;
    }
    if (ev.type === "drag") {
      metrics.drags += 1;
      const zf = classifyInputPoint(ev.from?.nx, ev.from?.ny, ev.win, ev.screenType, layout || {});
      const zt = classifyInputPoint(ev.to?.nx, ev.to?.ny, ev.win, ev.screenType, layout || {});
      bump(metrics.inputByZone, zf);
      if (zf.startsWith("bench:") && zt.startsWith("board:")) metrics.places += 1;
      if (zf.startsWith("item:") && zt.startsWith("item:")) { metrics.combines += 1; }
      if (zf.startsWith("item:") && (zt.startsWith("board:") || zt.startsWith("bench:"))) metrics.equips += 1;
    }
  }

  let prevLevel = null;
  let prevHp = null;
  let prevSnapT = null;
  for (const s of snaps) {
    if (s.level != null) {
      if (prevLevel != null && s.level > prevLevel) metrics.levelUps.push({ level: s.level, round: s.roundId || null, ts: s.t ?? null });
      prevLevel = s.level;
    }
    if (s.hp != null) {
      if (prevHp != null && s.hp < prevHp) metrics.hpDrops.push({ round: s.roundId || null, from: prevHp, to: s.hp });
      prevHp = s.hp;
    }
    const board = Array.isArray(s.board) ? s.board : [];
    if (!metrics.firstTwoStarRound && board.some((u) => unitStars(u) >= 2)) metrics.firstTwoStarRound = s.roundId || null;
    if (!metrics.firstThreeStarRound && board.some((u) => unitStars(u) >= 3)) metrics.firstThreeStarRound = s.roundId || null;
    if (!metrics.compLockRound && s.advice?.compName) metrics.compLockRound = s.roundId || null;
    if (s.costUsd != null) metrics.visionCostUsd += Number(s.costUsd) || 0;
    prevSnapT = s.t ?? prevSnapT;
  }
  metrics.visionCostUsd = Math.round(metrics.visionCostUsd * 1e6) / 1e6;

  return {
    sessionId, matchNumber, startedAt, endedAt,
    durationMs: startedAt != null && endedAt != null ? Math.max(0, endedAt - startedAt) : null,
    placement: result?.placement ?? null,
    lp: result?.lp ?? null,
    wheel: "not-recorded-v1",
    rounds, metrics,
  };
}
