import test from "node:test";
import assert from "node:assert/strict";
import { normalizeParsed } from "../src/vision.mjs";

test("normalizeParsed accepts timeLeftSec from the vision prompt alias", () => {
  const s = normalizeParsed({ screenType: "planning", roundId: "2-3", timeLeftSec: 17, shop: ["Briar"], board: ["Nasus"], bench: ["Zoe"], traits: ["3 Rock"] });
  assert.equal(s.planningTimeLeftSec, 17);
  assert.equal(s.roundId, "2-3");
  assert.deepEqual(s.shop, [{ name: "Briar" }]);
  assert.deepEqual(s.traits, [{ name: "Rock", count: 3 }]);
});

test("normalizeParsed keeps planningTimeLeftSec when given directly and handles null time", () => {
  assert.equal(normalizeParsed({ planningTimeLeftSec: 9 }).planningTimeLeftSec, 9);
  assert.equal(normalizeParsed({ timeLeftSec: null }).planningTimeLeftSec, null);
});

