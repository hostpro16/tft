// Pure safety checks for synthetic input. Nothing here touches Windows APIs.
export const ALLOWED_KEYS = Object.freeze({
  d: 0x44, f: 0x46, e: 0x45, w: 0x57, r: 0x52, space: 0x20, esc: 0x1b, enter: 0x0d,
  "1": 0x31, "2": 0x32, "3": 0x33, "4": 0x34, "5": 0x35,
});
const GAME_TITLE_RE = /^(?:TFT|Teamfight Tactics|League of Legends)\b/;
const OWN_TITLE_RE = /quân sư|quan su/i;

export function gameTitleOk(title) {
  return typeof title === "string" && GAME_TITLE_RE.test(title.trim()) && !OWN_TITLE_RE.test(title);
}

export function scaleGrid(nx, ny, width, height) {
  if (![nx, ny, width, height].every(Number.isFinite) || nx < 0 || nx > 1000 || ny < 0 || ny > 1000 || width <= 0 || height <= 0)
    throw new Error("Toạ độ chuẩn hoá không hợp lệ");
  return {
    x: Math.min(width - 1, Math.max(0, Math.round((nx * width) / 1000))),
    y: Math.min(height - 1, Math.max(0, Math.round((ny * height) / 1000))),
  };
}

export function validateClick(point, { width, height, button = "left", count = 1 } = {}) {
  if (!point || !Number.isInteger(point.x) || !Number.isInteger(point.y)) throw new Error("Toạ độ click không phải số nguyên");
  if (!(point.x >= 0 && point.x < width && point.y >= 0 && point.y < height)) throw new Error("Click ngoài màn hình");
  if (!["left", "right"].includes(button)) throw new Error("Chuột không hỗ trợ");
  if (![1, 2].includes(count)) throw new Error("Số click không hỗ trợ");
  return { x: point.x, y: point.y, button, count };
}

export function validateDrag(from, to, { width, height } = {}) {
  for (const p of [from, to]) {
    if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y)) throw new Error("Toạ độ kéo không phải số nguyên");
    if (!(p.x >= 0 && p.x < width && p.y >= 0 && p.y < height)) throw new Error("Kéo ngoài màn hình");
  }
  return { from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } };
}

export function validateKey(name) {
  const key = String(name || "").toLowerCase();
  const vk = ALLOWED_KEYS[key];
  if (vk == null) throw new Error(`Phím không nằm trong whitelist: ${name}`);
  return { name: key, vk };
}

export function inputAllowed({ active, gameTitle, overlayFocused }) {
  if (active !== true) return { ok: false, reason: "auto-play chưa bật" };
  if (overlayFocused) return { ok: false, reason: "overlay đang có focus" };
  if (!gameTitleOk(gameTitle)) return { ok: false, reason: "game không ở foreground" };
  return { ok: true, reason: null };
}

