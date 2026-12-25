import test from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_KEYS, gameTitleOk, scaleGrid, validateClick, validateDrag, validateKey, inputAllowed } from "../src/action-safety.mjs";

test("scaleGrid maps 0-1000 grid to screen pixels and clamps the edge", () => {
  assert.deepEqual(scaleGrid(500, 500, 2560, 1440), { x: 1280, y: 720 });
  assert.deepEqual(scaleGrid(1000, 1000, 2560, 1440), { x: 2559, y: 1439 });
  assert.throws(() => scaleGrid(-1, 500, 2560, 1440), /chuẩn hoá/);
  assert.throws(() => scaleGrid(500, 1001, 2560, 1440), /chuẩn hoá/);
});

test("validateClick rejects out-of-screen and non-integer coordinates", () => {
  assert.deepEqual(validateClick({ x: 100, y: 200 }, { width: 2560, height: 1440 }), { x: 100, y: 200, button: "left", count: 1 });
  assert.equal(validateClick({ x: 100, y: 200 }, { width: 2560, height: 1440, button: "right", count: 2 }).count, 2);
  assert.throws(() => validateClick({ x: 2560, y: 10 }, { width: 2560, height: 1440 }), /ngoài màn hình/);
  assert.throws(() => validateClick({ x: 10.5, y: 10 }, { width: 2560, height: 1440 }), /số nguyên/);
  assert.throws(() => validateClick({ x: 10, y: 10 }, { width: 2560, height: 1440, button: "middle" }), /Chuột/);
});

test("validateDrag checks both ends and validateKey only allows whitelisted TFT keys", () => {
  assert.ok(validateDrag({ x: 10, y: 10 }, { x: 20, y: 30 }, { width: 2560, height: 1440 }));
  assert.throws(() => validateDrag({ x: 10, y: 10 }, { x: -1, y: 30 }, { width: 2560, height: 1440 }), /ngoài màn hình/);
  assert.equal(validateKey("D").vk, ALLOWED_KEYS.d);
  assert.equal(validateKey("f").vk, 0x46);
  assert.throws(() => validateKey("alt+f4"), /whitelist/);
});

test("inputAllowed requires active auto-play, TFT foreground and no overlay focus", () => {
  const base = { active: true, gameTitle: "TFT ", overlayFocused: false };
  assert.equal(inputAllowed(base).ok, true);
  assert.equal(inputAllowed({ ...base, active: false }).ok, false);
  assert.equal(inputAllowed({ ...base, overlayFocused: true }).ok, false);
  assert.equal(inputAllowed({ ...base, gameTitle: "Notepad" }).ok, false);
  assert.equal(gameTitleOk("Teamfight Tactics"), true);
  assert.equal(gameTitleOk("TFT Quân Sư"), false);
});
