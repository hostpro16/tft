// Windows synthetic input driver using koffi FFI (user32.dll). No shell/helper process.
// Callers MUST check action-safety.inputAllowed() and validate coordinates first.
import { setTimeout as delay } from "node:timers/promises";
import koffi from "koffi";

const IS_WIN = process.platform === "win32";
const LEFTDOWN = 0x0002, LEFTUP = 0x0004, RIGHTDOWN = 0x0008, RIGHTUP = 0x0010, KEYUP = 0x0002;

let lib = null;
function api() {
  if (!IS_WIN) throw new Error("Gửi chuột/phím chỉ hỗ trợ Windows");
  if (lib) return lib;
  const user32 = koffi.load("user32.dll");
  const EnumWindowsProc = koffi.proto("bool __stdcall EnumWindowsProc(void *hwnd, intptr_t lParam)");
  lib = {
    SetCursorPos: user32.func("int __stdcall SetCursorPos(int x, int y)"),
    GetCursorPos: user32.func("int __stdcall GetCursorPos(void *p)"),
    mouse_event: user32.func("void __stdcall mouse_event(uint32_t flags, uint32_t dx, uint32_t dy, uint32_t data, uintptr_t extra)"),
    keybd_event: user32.func("void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)"),
    GetForegroundWindow: user32.func("void * __stdcall GetForegroundWindow()"),
    GetWindowTextW: user32.func("int __stdcall GetWindowTextW(void *hwnd, void *text, int max)"),
    GetWindowThreadProcessId: user32.func("uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, void *pid)"),
    IsWindowVisible: user32.func("int __stdcall IsWindowVisible(void *hwnd)"),
    ShowWindow: user32.func("int __stdcall ShowWindow(void *hwnd, int cmd)"),
    SetForegroundWindow: user32.func("int __stdcall SetForegroundWindow(void *hwnd)"),
    GetSystemMetrics: user32.func("int __stdcall GetSystemMetrics(int index)"),
    GetWindowRect: user32.func("int __stdcall GetWindowRect(void *hwnd, void *rect)"),
    GetAsyncKeyState: user32.func("int16 __stdcall GetAsyncKeyState(int vKey)"),
    EnumWindows: user32.func("bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)"),
  };
  return lib;
}

function titleOf(hWnd) {
  if (!hWnd) return "";
  const buf = Buffer.alloc(512 * 2);
  const len = api().GetWindowTextW(hWnd, buf, 512);
  return buf.toString("utf16le", 0, Math.max(0, len) * 2).trim();
}

export function foreground() {
  if (!IS_WIN) return { hWnd: null, title: "" };
  const hWnd = api().GetForegroundWindow();
  const pid = Buffer.alloc(4);
  api().GetWindowThreadProcessId(hWnd, pid);
  return { hWnd, title: titleOf(hWnd), pid: pid.readUInt32LE(0) };
}

export function listWindows() {
  if (!IS_WIN) return [];
  const out = [];
  api().EnumWindows((hwnd) => {
    if (api().IsWindowVisible(hwnd)) {
      const title = titleOf(hwnd);
      if (title) out.push({ hWnd: hwnd, title, pid: 0 });
    }
    return true;
  }, 0);
  return out;
}

const OWN_TITLE_RE = /quân sư|quan su/i;
export function findGameWindow(re) {
  for (const w of listWindows()) if (re.test(w.title) && !OWN_TITLE_RE.test(w.title)) return w;
  return null;
}

/** Bring the TFT window to the foreground (used right after the user clicks Auto-play on the overlay). */
export function focusGame(re) {
  if (!IS_WIN) return { ok: false, title: "", error: "not-windows" };
  const found = findGameWindow(re);
  if (!found) return { ok: false, title: "", error: "game-window-not-found" };
  api().ShowWindow(found.hWnd, 9); // SW_RESTORE
  api().SetForegroundWindow(found.hWnd);
  return { ok: true, title: found.title, hWnd: found.hWnd };
}

/** Screen-pixel rectangle of the first visible window whose title matches re. */
export function gameBounds(re) {
  if (!IS_WIN) return null;
  const found = findGameWindow(re);
  if (!found) return null;
  const buf = Buffer.alloc(16);
  if (!api().GetWindowRect(found.hWnd, buf)) return null;
  const left = buf.readInt32LE(0), top = buf.readInt32LE(4), right = buf.readInt32LE(8), bottom = buf.readInt32LE(12);
  if (right <= left || bottom <= top || left <= -30000 || top <= -30000) return null;
  return { x: left, y: top, width: right - left, height: bottom - top, title: found.title };
}

export function cursorPos() {
  if (!IS_WIN) return { x: 0, y: 0 };
  const p = Buffer.alloc(8);
  if (!api().GetCursorPos(p)) throw new Error("Không đọc được vị trí con trỏ");
  return { x: p.readInt32LE(0), y: p.readInt32LE(4) };
}

export function screenMetrics() {
  if (!IS_WIN) return { width: 0, height: 0 };
  return { width: api().GetSystemMetrics(0), height: api().GetSystemMetrics(1) };
}

export function move(x, y) {
  if (!api().SetCursorPos(x, y)) throw new Error("Không di chuyển được con trỏ");
}

export async function click(x, y, { button = "left", count = 1 } = {}) {
  move(x, y);
  await delay(18);
  const down = button === "right" ? RIGHTDOWN : LEFTDOWN;
  const up = button === "right" ? RIGHTUP : LEFTUP;
  for (let i = 0; i < count; i++) {
    api().mouse_event(down, 0, 0, 0, 0);
    await delay(22);
    api().mouse_event(up, 0, 0, 0, 0);
    if (i + 1 < count) await delay(70);
  }
}

export async function drag(from, to, { durationMs = 360 } = {}) {
  move(from.x, from.y);
  await delay(35);
  api().mouse_event(LEFTDOWN, 0, 0, 0, 0);
  const steps = Math.max(4, Math.round(durationMs / 25));
  for (let i = 1; i <= steps; i++) {
    await delay(Math.round(durationMs / steps));
    const x = Math.round(from.x + ((to.x - from.x) * i) / steps);
    const y = Math.round(from.y + ((to.y - from.y) * i) / steps);
    move(x, y);
  }
  await delay(45);
  api().mouse_event(LEFTUP, 0, 0, 0, 0);
}

export async function key(vk) {
  api().keybd_event(vk, 0, 0, 0);
  await delay(35);
  api().keybd_event(vk, 0, KEYUP, 0);
}

/** True while the virtual key `vk` is held down (GetAsyncKeyState high bit). */
export function keyDown(vk) {
  if (!IS_WIN) return false;
  return (api().GetAsyncKeyState(vk) & 0x8000) !== 0;
}

/** Current pressed state of the 5 mouse buttons (polled by the learn-mode recorder). */
export function mouseState() {
  return { left: keyDown(0x01), right: keyDown(0x02), middle: keyDown(0x04), x1: keyDown(0x05), x2: keyDown(0x06) };
}

export const available = () => IS_WIN;
