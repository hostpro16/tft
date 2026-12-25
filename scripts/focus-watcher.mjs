// Realtime focus keeper: keeps the TFT window in foreground while auto-play runs,
// so synthetic clicks/drags are delivered to the game. Exits when auto-play ends.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire("file:///C:/Dev/tft/package.json");
const koffi = require("koffi");
const inp = await import("file:///C:/Dev/tft/src/input-win.mjs");
const user32 = koffi.load("user32.dll");
const keybd_event = user32.func("void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)");
const SetForegroundWindow = user32.func("int __stdcall SetForegroundWindow(void *hwnd)");
const RE = /^(?:TFT|Teamfight Tactics|League of Legends)\b/;
const OWN_RE = /quân sư|quan su/i;
const LOG = "C:/Dev/tft/data/logs/app.log";
const OUT = "C:/Dev/tft/data/logs/focus-watcher.log";
const STOP_RE = /DỪNG auto-play|kết thúc auto-play|SETUP VÁN MỚI/;
const START_RE = /BẮT ĐẦU AUTO-PLAY/;

const say = (msg) => { try { fs.appendFileSync(OUT, new Date().toISOString() + " " + msg + "\n"); } catch {} };
let offset = 0;
try { offset = fs.statSync(LOG).size; } catch {}
let lastRefocus = 0;
let stopSignalAt = 0;
const startedAt = Date.now();
say("watcher started");

setInterval(() => {
  try {
    const size = fs.statSync(LOG).size;
    if (size < offset) offset = 0;
    if (size > offset) {
      const fd = fs.openSync(LOG, "r");
      const buf = Buffer.alloc(Math.min(size - offset, 256 * 1024));
      fs.readSync(fd, buf, 0, buf.length, offset);
      fs.closeSync(fd);
      offset = size;
      const chunk = buf.toString("utf8");
      if (START_RE.test(chunk)) stopSignalAt = 0;
      if (STOP_RE.test(chunk) && !START_RE.test(chunk)) stopSignalAt = Date.now();
    }
  } catch {}
  if (stopSignalAt && Date.now() - stopSignalAt > 2500) { say("auto-play ended — watcher exit"); process.exit(0); }
  if (Date.now() - startedAt > 60 * 60 * 1000) { say("max time — exit"); process.exit(0); }
  const fg = inp.foreground();
  if (!RE.test(fg.title || "") || OWN_RE.test(fg.title || "")) {
    const found = inp.findGameWindow(RE);
    if (found && found.hWnd) {
      keybd_event(0x12, 0, 0, 0);
      const ok = SetForegroundWindow(found.hWnd);
      keybd_event(0x12, 0, 2, 0);
      if (Date.now() - lastRefocus > 4000) {
        lastRefocus = Date.now();
        say("refocus TFT ok=" + ok + " was=" + JSON.stringify(fg.title || "").slice(0, 50));
      }
    }
  }
}, 700);
