import test from "node:test";
import assert from "node:assert/strict";
import { clampToWorkArea } from "../src/window-bounds.mjs";

const area = { x: 0, y: 0, width: 1920, height: 1040 };

test("keeps a window that is already inside the work area unchanged", () => {
  assert.deepEqual(clampToWorkArea({ x: 100, y: 80, width: 468, height: 700 }, area), {
    x: 100,
    y: 80,
    width: 468,
    height: 700,
  });
});

test("pulls a window back from every edge of the work area", () => {
  assert.equal(clampToWorkArea({ x: 1800, y: -50, width: 468, height: 700 }, area).x, 1452);
  assert.equal(clampToWorkArea({ x: 1800, y: -50, width: 468, height: 700 }, area).y, 0);
  assert.equal(clampToWorkArea({ x: -400, y: 900, width: 468, height: 700 }, area).x, 0);
  assert.equal(clampToWorkArea({ x: -400, y: 900, width: 468, height: 700 }, area).y, 340);
});

test("shrinks a window larger than the work area and respects a secondary display offset", () => {
  const right = { x: 1920, y: 0, width: 1280, height: 720 };
  const clamped = clampToWorkArea({ x: 1500, y: 600, width: 900, height: 900 }, right);
  assert.deepEqual(clamped, { x: 1920, y: 0, width: 900, height: 720 });
});
