// Win32 FFI driver for the new hand layer (koffi + user32.dll). NO decision logic, NO capture.
// Rules from brain_eye_hand GOTCHA:
// - SetCursorPos for positioning; mouse_event only for button down/up/wheel (never MOVE|ABSOLUTE).
// - PerMonitorV2 DPI awareness; client coordinates are physical pixels.
// - Never logs raw pixel trails; caller logs summarized gesture events.
import { setTimeout as delay } from "node:timers/promises";
import koffi from "koffi";

const IS_WIN = process.platform === "win32";
const LEFTDOWN = 0x0002, LEFTUP = 0x0004, RIGHTDOWN = 0x0008, RIGHTUP = 0x0010, WHEEL = 0x0800, KEYUP = 0x0002;
const OWN_TITLE_RE = /quân sư|quan su/i;

let lib = null;
let dpiSet = false;

function api() {
  if (!IS_WIN) throw Object.assign(new Error("Hand chỉ hỗ trợ Windows"), { code: "not_windows" });
  if (lib) return lib;
  const user32 = koffi.load("user32.dll");
  const EnumWindowsProc = koffi.proto("bool __stdcall EnumWindowsProc(void *hwnd, intptr_t lParam)");
  const tryFn = (name, proto) => {
    try {
      return user32.func(proto);
    } catch {
      return null;
    }
  };
  lib = {
    SetProcessDpiAwarenessContext: tryFn("SetProcessDpiAwarenessContext", "bool __stdcall SetProcessDpiAwarenessContext(intptr_t value)"),
    SetProcessDPIAware: tryFn("SetProcessDPIAware", "bool __stdcall SetProcessDPIAware()"),
    SetCursorPos: user32.func("int __stdcall SetCursorPos(int x, int y)"),
    GetCursorPos: user32.func("int __stdcall GetCursorPos(void *p)"),
    mouse_event: user32.func("void __stdcall mouse_event(uint32_t flags, uint32_t dx, uint32_t dy, uint32_t data, uintptr_t extra)"),
    keybd_event: user32.func("void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)"),
    MapVirtualKeyW: tryFn("MapVirtualKeyW", "uint32_t __stdcall MapVirtualKeyW(uint32_t uCode, uint32_t uMapType)"),
    GetForegroundWindow: user32.func("void * __stdcall GetForegroundWindow()"),
    GetWindowTextW: user32.func("int __stdcall GetWindowTextW(void *hwnd, void *text, int max)"),
    GetWindowThreadProcessId: user32.func("uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, void *pid)"),
    IsWindowVisible: user32.func("int __stdcall IsWindowVisible(void *hwnd)"),
    IsWindow: user32.func("int __stdcall IsWindow(void *hwnd)"),
    GetClientRect: user32.func("int __stdcall GetClientRect(void *hwnd, void *rect)"),
    ClientToScreen: user32.func("int __stdcall ClientToScreen(void *hwnd, void *pt)"),
    GetWindowRect: user32.func("int __stdcall GetWindowRect(void *hwnd, void *rect)"),
    GetSystemMetrics: user32.func("int __stdcall GetSystemMetrics(int index)"),
    GetAsyncKeyState: user32.func("int16 __stdcall GetAsyncKeyState(int vKey)"),
    EnumWindows: user32.func("bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)"),
  };
  return lib;
}

/** Enable PerMonitorV2 DPI awareness for this process (best-effort; Electron may already have set it). */
export function ensureDpiAware() {
  if (!IS_WIN || dpiSet) return dpiSet;
  dpiSet = true;
  try {
    const L = api();
    // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
    const ok = L.SetProcessDpiAwarenessContext ? L.SetProcessDpiAwarenessContext(-4) : false;
    if (!ok && L.SetProcessDPIAware) L.SetProcessDPIAware();
  } catch {}
  return dpiSet;
}

export function available() {
  return IS_WIN;
}

function readTitle(hWnd) {
  if (!hWnd) return "";
  const buf = Buffer.alloc(512 * 2);
  const len = api().GetWindowTextW(hWnd, buf, 512);
  return buf.toString("utf16le", 0, Math.max(0, len) * 2).trim();
}

function pidOf(hWnd) {
  if (!hWnd) return 0;
  const buf = Buffer.alloc(4);
  api().GetWindowThreadProcessId(hWnd, buf);
  return buf.readUInt32LE(0);
}

export function foreground() {
  if (!IS_WIN) return { hWnd: null, title: "", pid: 0 };
  const hWnd = api().GetForegroundWindow();
  return { hWnd, title: readTitle(hWnd), pid: pidOf(hWnd) };
}

export function listWindows() {
  if (!IS_WIN) return [];
  ensureDpiAware();
  const out = [];
  api().EnumWindows((hwnd) => {
    if (api().IsWindowVisible(hwnd)) {
      const title = readTitle(hwnd);
      if (title) out.push({ hWnd: hwnd, title, pid: pidOf(hwnd) });
    }
    return true;
  }, 0);
  return out;
}

/** Find the first visible game window matching re, excluding our own overlay. */
export function findGameWindow(re) {
  for (const w of listWindows()) {
    if (re.test(w.title) && !OWN_TITLE_RE.test(w.title)) return w;
  }
  return null;
}

/** Physical client rect of a window: {left, top, width, height} in virtual-screen pixels (may be negative). */
export function clientRect(hWnd) {
  if (!IS_WIN || !hWnd) return null;
  const L = api();
  ensureDpiAware();
  const cr = Buffer.alloc(16);
  if (!L.GetClientRect(hWnd, cr)) return null;
  const width = cr.readInt32LE(8) - cr.readInt32LE(0);
  const height = cr.readInt32LE(12) - cr.readInt32LE(4);
  if (width <= 0 || height <= 0) return null;
  const pt = Buffer.alloc(8);
  if (!L.ClientToScreen(hWnd, pt)) return null;
  return { left: pt.readInt32LE(0), top: pt.readInt32LE(4), width, height };
}

export function windowRect(hWnd) {
  if (!IS_WIN || !hWnd) return null;
  const buf = Buffer.alloc(16);
  if (!api().GetWindowRect(hWnd, buf)) return null;
  const left = buf.readInt32LE(0), top = buf.readInt32LE(4), right = buf.readInt32LE(8), bottom = buf.readInt32LE(12);
  return { left, top, width: right - left, height: bottom - top };
}

/** Snapshot of the game window + foreground state for hand guards/logging. */
export function gameGeometry(re) {
  ensureDpiAware();
  const fg = foreground();
  const w = findGameWindow(re);
  if (!w) return { found: false, foreground: { title: fg.title, pid: fg.pid }, client: null, window: null };
  return {
    found: true,
    hwnd: w.hWnd,
    hwndStr: String(w.hWnd),
    title: w.title,
    pid: w.pid,
    foreground: { title: fg.title, pid: fg.pid, hwnd: fg.hWnd, isGame: fg.hWnd === w.hWnd },
    client: clientRect(w.hWnd),
    window: windowRect(w.hWnd),
  };
}

export function cursorPos() {
  if (!IS_WIN) return { x: 0, y: 0 };
  const p = Buffer.alloc(8);
  if (!api().GetCursorPos(p)) throw Object.assign(new Error("Không đọc được vị trí con trỏ"), { code: "input_failed" });
  return { x: p.readInt32LE(0), y: p.readInt32LE(4) };
}

export function screenMetrics() {
  if (!IS_WIN) return { width: 0, height: 0 };
  ensureDpiAware();
  return { width: api().GetSystemMetrics(0), height: api().GetSystemMetrics(1) };
}

export function moveCursor(x, y) {
  if (!api().SetCursorPos(Math.round(x), Math.round(y))) {
    throw Object.assign(new Error(`SetCursorPos(${x},${y}) thất bại`), { code: "input_failed" });
  }
}

export function mouseDown(button = "left") {
  api().mouse_event(button === "right" ? RIGHTDOWN : LEFTDOWN, 0, 0, 0, 0);
}
export function mouseUp(button = "left") {
  api().mouse_event(button === "right" ? RIGHTUP : LEFTUP, 0, 0, 0, 0);
}
export function wheel(delta) {
  api().mouse_event(WHEEL, 0, 0, Math.round(delta) & 0xffffffff, 0);
}

const KEY_VK = {
  space: 0x20, escape: 0x1b, esc: 0x1b, enter: 0x0d, return: 0x0d, tab: 0x09, backspace: 0x08, delete: 0x2e,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  shift: 0x10, ctrl: 0x11, alt: 0x12,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, 0x70 + i])),
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i}`, 0x30 + i])),
  ...Object.fromEntries(Array.from({ length: 26 }, (_, i) => [String.fromCharCode(97 + i), 0x41 + i])),
};

/** Resolve a key name ("space", "f", "1", "enter"...) to a Windows virtual-key code. */
export function keyToVK(key) {
  const k = String(key || "").trim().toLowerCase();
  if (KEY_VK[k] != null) return KEY_VK[k];
  if (k.length === 1) {
    const up = k.toUpperCase().charCodeAt(0);
    if (up >= 0x30 && up <= 0x5a) return up;
  }
  const err = new Error(`Không hỗ trợ phím "${key}"`);
  err.code = "invalid_key";
  throw err;
}

export function keyDown(vk) {
  const scan = IS_WIN && api().MapVirtualKeyW ? Number(api().MapVirtualKeyW(vk, 0)) || 0 : 0;
  api().keybd_event(vk, scan, 0, 0);
}
export function keyUp(vk) {
  const scan = IS_WIN && api().MapVirtualKeyW ? Number(api().MapVirtualKeyW(vk, 0)) || 0 : 0;
  api().keybd_event(vk, scan, KEYUP, 0);
}

export function isLeftButtonDown() {
  if (!IS_WIN) return false;
  return (api().GetAsyncKeyState(0x01) & 0x8000) !== 0;
}
export function isRightButtonDown() {
  if (!IS_WIN) return false;
  return (api().GetAsyncKeyState(0x02) & 0x8000) !== 0;
}

export { delay };
