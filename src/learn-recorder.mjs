// Learn-mode pure input recorder: click/drag/key events + window-rect normalization (no fs, no Electron).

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
