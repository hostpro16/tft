import test from "node:test";
import assert from "node:assert/strict";
import { keyDown, mouseState } from "../src/input-win.mjs";
import { normPoint, keyName, InputTracker } from "../src/learn-recorder.mjs";

const win = { x: 0, y: 0, width: 2560, height: 1440 };
const buttons = (over = {}) => ({ left: false, right: false, middle: false, x1: false, x2: false, ...over });
const frame = (over = {}) => ({ t: 1000, x: 1280, y: 720, buttons: buttons(), keysDown: [], win, foreground: true, ...over });

test("input-win exposes keyDown/mouseState on Windows", () => {
  assert.equal(typeof keyDown(0x01), "boolean");
  const m = mouseState();
  for (const k of ["left", "right", "middle", "x1", "x2"]) assert.equal(typeof m[k], "boolean");
});

test("normPoint maps screen pixels into 0-1000 relative to the TFT window rect", () => {
  assert.deepEqual(normPoint(1280, 720, win), { nx: 500, ny: 500 });
  const moved = normPoint(1100, 745, { x: -8, y: -20, width: 2576, height: 1408 });
  assert.ok(moved.nx >= 0 && moved.nx <= 1000 && moved.ny >= 0 && moved.ny <= 1000);
});

test("keyName maps common VKs", () => {
  assert.equal(keyName(0x44), "D");
  assert.equal(keyName(0x20), "SPACE");
  assert.equal(keyName(0x1b), "ESC");
  assert.equal(keyName(0x25), "LEFT");
  assert.equal(keyName(0x5a), "Z");
  assert.match(keyName(0xfe), /^VK_/);
});

test("InputTracker emits a click with normalized coords and window rect", () => {
  const tr = new InputTracker();
  assert.deepEqual(tr.sample(frame()), []);
  assert.deepEqual(tr.sample(frame({ t: 1010, buttons: buttons({ left: true }) })), []);
  const ev = tr.sample(frame({ t: 1080 }));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, "click");
  assert.equal(ev[0].button, "left");
  assert.equal(ev[0].x, 1280);
  assert.equal(ev[0].nx, 500);
  assert.deepEqual(ev[0].win, win);
});

test("InputTracker emits a drag when the pointer moves past the threshold", () => {
  const tr = new InputTracker();
  tr.sample(frame({ t: 1000 }));
  tr.sample(frame({ t: 1010, x: 1000, y: 500, buttons: buttons({ left: true }) }));
  tr.sample(frame({ t: 1050, x: 1100, y: 520, buttons: buttons({ left: true }) }));
  const ev = tr.sample(frame({ t: 1100, x: 1200, y: 540 }));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, "drag");
  assert.equal(ev[0].button, "left");
  assert.equal(ev[0].from.x, 1000);
  assert.equal(ev[0].to.x, 1200);
  assert.ok(ev[0].durationMs >= 90);
});

test("InputTracker ignores input while TFT is not foreground", () => {
  const tr = new InputTracker();
  tr.sample(frame({ t: 1000, foreground: false }));
  assert.deepEqual(tr.sample(frame({ t: 1010, foreground: false, buttons: buttons({ left: true }) })), []);
  assert.deepEqual(tr.sample(frame({ t: 1080, foreground: false })), []);
  assert.deepEqual(tr.sample(frame({ t: 1200, foreground: true })), []);
});

test("InputTracker emits key only on up->down transition with modifier flags", () => {
  const tr = new InputTracker();
  assert.deepEqual(tr.sample(frame({ t: 1000, keysDown: [] })), []);
  const ev1 = tr.sample(frame({ t: 1010, keysDown: [0x44, 0x10] }));
  const keyD = ev1.find((e) => e.type === "key" && e.vk === 0x44);
  assert.ok(keyD);
  assert.equal(keyD.key, "D");
  assert.equal(keyD.mods.shift, true);
  assert.deepEqual(tr.sample(frame({ t: 1020, keysDown: [0x44, 0x10] })), []);
  assert.deepEqual(tr.sample(frame({ t: 1050, keysDown: [0x10] })), []);
});
