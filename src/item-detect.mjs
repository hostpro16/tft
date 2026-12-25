// Deterministic item-bench occupancy detection from a captured TFT frame (1280x700 JPEG -> nativeImage bitmap BGRA).
// The item column lives at the far-left edge; empty slots are dark UI tiles, occupied slots are bright item icons.
// Counts occupied slots so the policy still knows items exist even when the vision model returns items: [].

export const ITEM_EMPTY_LUM = 40;

/** Mean luminance of the square region around (cx,cy) in pixels. `bitmap` is Electron nativeImage.getBitmap() (BGRA). */
export function slotLuminance(bitmap, width, height, cx, cy, halfW, halfH) {
  let sum = 0;
  let n = 0;
  const x0 = Math.max(0, Math.round(cx - halfW));
  const x1 = Math.min(width - 1, Math.round(cx + halfW));
  const y0 = Math.max(0, Math.round(cy - halfH));
  const y1 = Math.min(height - 1, Math.round(cy + halfH));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 4;
      const b = bitmap[i], g = bitmap[i + 1], r = bitmap[i + 2];
      sum += 0.114 * b + 0.587 * g + 0.299 * r;
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** Return one entry per item slot: {index, x, y, lum, occupied}. */
export function detectItemSlotsFromBitmap(bitmap, width, height, itemSlots = [], { threshold = ITEM_EMPTY_LUM } = {}) {
  const halfW = (width / 1280) * 11;
  const halfH = (height / 700) * 11;
  return itemSlots.map((s, index) => {
    const cx = (s.x / 1000) * width;
    const cy = (s.y / 1000) * height;
    const lum = slotLuminance(bitmap, width, height, cx, cy, halfW, halfH);
    return { index, x: s.x, y: s.y, lum: Math.round(lum * 10) / 10, occupied: lum > threshold };
  });
}

/** Build a dense items array aligned to item bench slot indices: occupied slots get the read name or "?". */
export function itemsFromSlotMap(slotMap = {}, occupiedIdx = []) {
  const occ = [...new Set(occupiedIdx)].filter((n) => Number.isInteger(n) && n >= 0 && n <= 9).sort((a, b) => a - b);
  if (!occ.length) return [];
  const occSet = new Set(occ);
  const maxIdx = Math.max(...occ);
  const out = [];
  for (let i = 0; i <= maxIdx; i++) {
    const v = slotMap[i] ?? slotMap[String(i)];
    if (typeof v === "string" && v.trim()) out.push(v.trim());
    else out.push(occSet.has(i) ? "?" : ""); // empty slot = "" (skip), occupied-but-unread = "?"
  }
  return out;
}

/** Pad vision-read item names with placeholders so the policy sees every occupied slot (top -> bottom). */
export function mergeItemsWithSlots(visionItems = [], occupiedCount = 0) {
  const names = Array.isArray(visionItems) ? visionItems.slice() : [];
  if (occupiedCount > names.length) {
    const missing = occupiedCount - names.length;
    for (let i = 0; i < missing; i++) names.push("?");
  }
  return names;
}
