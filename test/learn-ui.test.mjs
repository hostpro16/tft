import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "src", "renderer", "index.html"), "utf8");
const js = fs.readFileSync(path.join(root, "src", "renderer", "renderer.js"), "utf8");
const css = fs.readFileSync(path.join(root, "src", "renderer", "styles.css"), "utf8");

test("overlay has exactly 2 main mode buttons: Tu choi (F10) and Hoc choi (F4)", () => {
  const mains = [...html.matchAll(/<button[^>]*class="[^"]*btn-main[^"]*"[^>]*>/g)].map((m) => (m[0].match(/id="([^"]+)"/) || [])[1]);
  assert.deepEqual(mains.sort(), ["btnAuto", "btnLearn"]);
  assert.match(html, /▶ Tự chơi/);
  assert.match(html, /🎓 Học chơi/);
  assert.match(html, /F10/);
  assert.match(html, /F4/);
});

test("secondary buttons are not on the main panel (only in the manual details section)", () => {
  const secStart = html.indexOf('<section class="mode-box"');
  assert.ok(secStart >= 0, "mode-box section must exist");
  const secEnd = html.indexOf("</section>", secStart);
  const main = html.slice(secStart, secEnd);
  for (const id of ["btnSync", "btnAnalyze", "btnScout", "btnNew"]) assert.ok(!main.includes('id="' + id + '"'), id + " must not be on the main panel");
  assert.ok(html.includes('<details class="manual">'));
});

test("renderer wires learnStart/learnStop and renders mode labels", () => {
  assert.match(js, /btnLearn/);
  assert.match(js, /learnStart/);
  assert.match(js, /learnStop/);
  assert.match(js, /⏹ Dừng học/);
  assert.match(js, /⏹ Dừng tự chơi/);
  assert.match(js, /case "learn"/);
});

test("styles define the 2-button mode grid and learn button", () => {
  assert.match(css, /\.mode-grid/);
  assert.match(css, /\.btn-learn/);
});
