// Normalized (0-1000) TFT HUD coordinates calibrated from real 2560x1440 captures.
// See docs/assets/ref/full-grid.jpg, board-bench-grid.jpg, left-items.jpg, augment-choice.jpg.
// Override any entry in data/layout.json.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";

export const DEFAULT_LAYOUT = Object.freeze({
  shopSlots: [
    { x: 307, y: 872 },
    { x: 413, y: 872 },
    { x: 516, y: 872 },
    { x: 621, y: 872 },
    { x: 720, y: 872 },
  ],
  buyXp: { x: 202, y: 840 },
  reroll: { x: 202, y: 907 },
  opponents: { x: 983, ys: [188, 257, 326, 395, 465, 535, 604, 674] },
  augmentCards: [
    { x: 293, y: 500 },
    { x: 512, y: 500 },
    { x: 730, y: 500 },
  ],
  // 9 bench tiles, left to right (y ~ 690) — re-measured from real 1280x700 captures (unit health-bar centers).
  benchSlots: [
    { x: 224, y: 690 }, { x: 284, y: 690 }, { x: 344, y: 690 },
    { x: 404, y: 690 }, { x: 464, y: 690 }, { x: 524, y: 690 },
    { x: 584, y: 690 }, { x: 644, y: 690 }, { x: 704, y: 690 },
  ],
  // Board hexes in placement order: middle columns bottom row first, then upper rows, then outer.
  boardSlots: [
    { x: 428, y: 555 }, { x: 489, y: 555 }, { x: 550, y: 555 },
    { x: 436, y: 475 }, { x: 494, y: 475 }, { x: 552, y: 475 },
    { x: 442, y: 395 }, { x: 497, y: 395 }, { x: 552, y: 395 },
    { x: 448, y: 315 }, { x: 500, y: 315 }, { x: 552, y: 315 },
    { x: 367, y: 555 }, { x: 611, y: 555 }, { x: 378, y: 475 }, { x: 610, y: 475 },
  ],
  // Item bench column on the left, top to bottom (10 slots, spacing ~49/1000) — re-measured from real captures.
  itemSlots: [
    { x: 15, y: 271 }, { x: 15, y: 320 }, { x: 15, y: 369 }, { x: 15, y: 418 }, { x: 15, y: 467 },
    { x: 15, y: 516 }, { x: 15, y: 565 }, { x: 15, y: 614 }, { x: 15, y: 663 }, { x: 15, y: 712 },
  ],
});

const validPoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 1000;
const validList = (list, len) => Array.isArray(list) && list.length === len && list.every(validPoint);

export function mergeLayout(base = DEFAULT_LAYOUT, override = null) {
  if (!override || typeof override !== "object") return base;
  const next = { ...base };
  for (const key of ["buyXp", "reroll"]) {
    if (override[key]) {
      if (!validPoint(override[key])) throw new Error(`toạ độ ${key} không hợp lệ`);
      next[key] = { x: override[key].x, y: override[key].y };
    }
  }
  if (override.shopSlots) {
    if (!validList(override.shopSlots, 5)) throw new Error("layout.shopSlots cần đúng 5 ô shop có toạ độ chuẩn hoá hợp lệ");
    next.shopSlots = override.shopSlots.map((p) => ({ x: p.x, y: p.y }));
  }
  if (override.augmentCards) {
    if (!validList(override.augmentCards, 3)) throw new Error("layout.augmentCards cần đúng 3 thẻ augment có toạ độ chuẩn hoá hợp lệ");
    next.augmentCards = override.augmentCards.map((p) => ({ x: p.x, y: p.y }));
  }
  if (override.benchSlots) {
    if (!validList(override.benchSlots, 9)) throw new Error("layout.benchSlots cần đúng 9 ô ghế dự bị hợp lệ");
    next.benchSlots = override.benchSlots.map((p) => ({ x: p.x, y: p.y }));
  }
  if (override.boardSlots) {
    if (!Array.isArray(override.boardSlots) || override.boardSlots.length < 9 || override.boardSlots.length > 28 || !override.boardSlots.every(validPoint))
      throw new Error("layout.boardSlots cần 9..28 ô hex hợp lệ");
    next.boardSlots = override.boardSlots.map((p) => ({ x: p.x, y: p.y }));
  }
  if (override.itemSlots) {
    if (!validList(override.itemSlots, 10)) throw new Error("layout.itemSlots cần đúng 10 ô đồ hợp lệ");
    next.itemSlots = override.itemSlots.map((p) => ({ x: p.x, y: p.y }));
  }
  if (override.opponents) {
    const x = override.opponents.x ?? base.opponents.x;
    const ys = override.opponents.ys ?? base.opponents.ys;
    if (!Number.isFinite(x) || x < 0 || x > 1000 || !Array.isArray(ys) || ys.length !== 8 || ys.some((y) => !Number.isFinite(y) || y < 0 || y > 1000))
      throw new Error("layout.opponents không hợp lệ");
    next.opponents = { x, ys: ys.slice() };
  }
  return next;
}

export function loadLayout(file = path.join(ROOT, "data", "layout.json")) {
  try {
    if (!fs.existsSync(file)) return DEFAULT_LAYOUT;
    return mergeLayout(DEFAULT_LAYOUT, JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function shopSlot(layout, index) {
  const slot = layout.shopSlots[index];
  if (!slot || !validPoint(slot)) throw new Error(`Không có ô shop #${index}`);
  return slot;
}
export function augmentSlot(layout, index) {
  const slot = layout.augmentCards[index];
  if (!slot || !validPoint(slot)) throw new Error(`Không có thẻ augment #${index}`);
  return slot;
}
export function opponentAvatar(layout, index) {
  const y = layout.opponents?.ys?.[index];
  if (!Number.isFinite(y)) throw new Error(`Không có hàng lobby #${index}`);
  return { x: layout.opponents.x, y };
}
export function benchSlot(layout, index) {
  const slot = layout.benchSlots?.[index];
  if (!slot || !validPoint(slot)) throw new Error(`Không có ô bench #${index}`);
  return slot;
}
export function boardSlot(layout, index) {
  const slot = layout.boardSlots?.[index];
  if (!slot || !validPoint(slot)) throw new Error(`Không có ô board #${index}`);
  return slot;
}
export function itemSlot(layout, index) {
  const slot = layout.itemSlots?.[index];
  if (!slot || !validPoint(slot)) throw new Error(`Không có ô đồ #${index}`);
  return slot;
}
