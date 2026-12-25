// Read-only probe: prints screen size, cursor, foreground title and visible TFT windows.
// Never clicks or moves the mouse. Usage: node scripts/probe-input.mjs
import { foreground, listWindows, cursorPos, screenMetrics, gameBounds, available } from "../src/input-win.mjs";
import { TFT_WINDOW_RE } from "../src/capture-plan.mjs";
if (!available()) {
  console.log("not windows");
  process.exit(0);
}
console.log(JSON.stringify({ screen: screenMetrics(), cursor: cursorPos(), foreground: { title: foreground().title, pid: foreground().pid } }, null, 2));
console.log("windows:", listWindows().filter((w) => /tft|teamfight|league/i.test(w.title)).map((w) => w.title));
console.log("tft bounds:", gameBounds(TFT_WINDOW_RE));
