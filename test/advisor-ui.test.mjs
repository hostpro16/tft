import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "src", "renderer", "index.html"), "utf8");
const js = fs.readFileSync(path.join(root, "src", "renderer", "renderer.js"), "utf8");
const preload = fs.readFileSync(path.join(root, "src", "preload.cjs"), "utf8");

test("overlay is advisor-only: 2 main buttons Phan tich (F8) and Soi lobby (F9), no auto/learn", () => {
  const mains = [...html.matchAll(/<button[^>]*class="[^"]*btn-main[^"]*"[^>]*>/g)].map((m) => (m[0].match(/id="([^"]+)"/) || [])[1]);
  assert.deepEqual(mains.sort(), ["btnAnalyze", "btnScout"]);
  assert.match(html, /Phân tích/);
  assert.match(html, /Soi lobby/);
  assert.match(html, /F8/);
  assert.match(html, /F9/);
  for (const bad of ["btnAuto", "btnLearn", "Tự chơi", "Học chơi", "F10", "F4"]) {
    assert.equal(html.includes(bad), false, `index.html must not mention ${bad}`);
  }
});

test("renderer/preload no longer expose auto-play or learn actions", () => {
  for (const bad of ["autoplayStart", "autoplayStop", "learnStart", "learnStop", "btnAuto", "btnLearn"]) {
    assert.equal(js.includes(bad), false, `renderer.js must not mention ${bad}`);
    assert.equal(preload.includes(bad), false, `preload.cjs must not mention ${bad}`);
  }
  assert.match(js, /window\.tft\.analyze/);
  assert.match(js, /window\.tft\.scout/);
});
