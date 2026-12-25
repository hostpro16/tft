import test from "node:test";
import assert from "node:assert/strict";
import { pickCaptureSource, hideOverlayDelay, TFT_WINDOW_RE, OUR_WINDOW_RE } from "../src/capture-plan.mjs";

const thumb = (empty = false) => ({ isEmpty: () => empty });
const src = (id, name = id, empty = false, display_id = "") => ({ id, name, thumbnail: thumb(empty), display_id });

test("prefers the TFT game window over any screen, even if its thumbnail exists", () => {
  const sources = [
    src("window:100", "TFT Quân Sư"),
    src("window:200", "TFT "),
    src("screen:1:0", "Screen 1", false, "1"),
  ];
  const plan = pickCaptureSource(sources, { displayId: "1" });
  assert.equal(plan.grabbedFrom, "tft-window");
  assert.equal(plan.source.id, "window:200");
});

test("never treats our own overlay window as the game", () => {
  const sources = [
    src("window:100", "TFT Quân Sư"),
    src("window:200", "League of Legends"),
    src("screen:1:0", "Screen 1", false, "1"),
  ];
  const plan = pickCaptureSource(sources, { displayId: "1" });
  assert.equal(plan.source.id, "window:200");
  assert.equal(OUR_WINDOW_RE.test("TFT Quân Sư"), true);
  assert.equal(TFT_WINDOW_RE.test("TFT "), true);
});

test("a window source with an empty thumbnail falls back to the matching screen", () => {
  const sources = [
    src("window:200", "TFT ", true),
    src("screen:2:0", "Screen 2", false, "2"),
    src("screen:1:0", "Screen 1", false, "1"),
  ];
  const plan = pickCaptureSource(sources, { displayId: "1" });
  assert.equal(plan.grabbedFrom, "screen");
  assert.equal(plan.source.id, "screen:1:0");
});

test("screens without display_id use the single/first screen; ambiguous multi-screen refuses", () => {
  const noIds = [src("screen:0:0", "S0", false, ""), src("screen:1:0", "S1", false, "")];
  assert.equal(pickCaptureSource(noIds, { displayId: "1" }).source.id, "screen:0:0");

  const ambiguous = [src("screen:2:0", "S2", false, "2"), src("screen:1:0", "S1", false, "1")];
  assert.equal(pickCaptureSource(ambiguous, { displayId: "3" }).source, null);

  const single = [src("screen:2:0", "S2", false, "2")];
  assert.equal(pickCaptureSource(single, { displayId: "3" }).source.id, "screen:2:0");
});

test("overlay is hidden only for screen captures, with a 24fps-safe delay", () => {
  assert.equal(hideOverlayDelay("tft-window"), 0);
  assert.equal(hideOverlayDelay("screen"), 120);
});
