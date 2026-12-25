import test from "node:test";
import assert from "node:assert/strict";
import { loadKb } from "../src/kb.mjs";
import { roundInfo, benchmarkLevel, goldToLevel, xpToNext, decisionMoments, normalizeRoundId, buildRoundMap } from "../src/timeline.mjs";

const kb = loadKb();
const T = kb.tables;

test("Set 19 tables define 2-1 / 3-2 / 4-2 as the only augment rounds", () => {
  assert.deepEqual(T.augmentRounds, ["2-1", "3-2", "4-2"]);
  const ids = buildRoundMap(T).order;
  const aug = ids.filter((id) => roundInfo(id, T).isAugment);
  assert.deepEqual(aug, ["2-1", "3-2", "4-2"]);
});

test("Set 19 carousels start at 2-4 and repeat on x-4 (no stage-1 carousel)", () => {
  const ids = buildRoundMap(T).order;
  const car = ids.filter((id) => roundInfo(id, T).isCarousel);
  assert.deepEqual(car, ["2-4", "3-4", "4-4", "5-4", "6-4", "7-4", "8-4"]);
  assert.equal(roundInfo("1-1", T).isPve, true);
  assert.equal(roundInfo("1-4", T).isPve, true);
});

test("2-1 is round index 5, estimated 4:00 into the match, and marked as the game-deciding augment", () => {
  const r = roundInfo("2-1", T);
  assert.equal(r.index, 5);
  assert.equal(r.isAugment, true);
  assert.equal(r.isCombat, false);
  assert.equal(r.estClock, "4:00");
  assert.equal(r.nextAugment, "3-2");
  assert.equal(r.nextCarousel, "2-4");
  const m = decisionMoments(r).join(" ");
  assert.match(m, /AUGMENT #1/);
  assert.match(m, /cả trận/);
});

test("3-2 and 4-2 round clocks & types", () => {
  const r32 = roundInfo("3-2", T);
  assert.equal(r32.isAugment, true);
  assert.equal(r32.index, 13);
  assert.equal(r32.estClock, "12:00");
  assert.match(decisionMoments(r32).join(" "), /AUGMENT #2/);

  const r42 = roundInfo("4-2", T);
  assert.equal(r42.isAugment, true);
  assert.equal(r42.index, 20);
  assert.equal(r42.estClock, "19:00");
  assert.match(decisionMoments(r42).join(" "), /AUGMENT #3/);

  const r41 = roundInfo("4-1", T);
  assert.equal(r41.isCombat, true);
  assert.match(decisionMoments(r41).join(" "), /4-1/);
});

test("PvE rounds are detected (2-7, 3-7, 5-7, 1-x) and get 20s planning", () => {
  for (const id of ["1-2", "2-7", "3-7", "4-7", "5-7", "6-7"]) {
    const r = roundInfo(id, T);
    assert.equal(r.isPve, true, id);
    assert.equal(r.planningSec, 20, id);
  }
  assert.equal(roundInfo("2-4", T).planningSec, 30);
  assert.equal(roundInfo("2-2", T).planningSec, 30);
});

test("normalizeRoundId builds roundId from stage/round", () => {
  assert.equal(normalizeRoundId({ stage: 3, round: 2 }), "3-2");
  assert.equal(normalizeRoundId({ roundId: "4-1", stage: 4, round: 1 }), "4-1");
  assert.equal(normalizeRoundId({}), null);
});

test("benchmarkLevel standard curve + comp levelling styles", () => {
  assert.equal(benchmarkLevel("2-1", "Standard"), 4);
  assert.equal(benchmarkLevel("2-5", "Standard"), 5);
  assert.equal(benchmarkLevel("3-2", "Standard"), 6);
  assert.equal(benchmarkLevel("4-1", "Standard"), 7);
  assert.equal(benchmarkLevel("5-1", "Standard"), 8);
  assert.equal(benchmarkLevel("6-1", "Standard"), 9);
  assert.equal(benchmarkLevel("4-1", "Fast 8"), 7);
  assert.equal(benchmarkLevel("4-2", "Fast 8"), 8);
  assert.equal(benchmarkLevel("5-1", "Fast 9"), 9);
  assert.equal(benchmarkLevel("4-2", "lvl 6"), 6);
  assert.equal(benchmarkLevel("3-2", "lvl 7"), 7);
});

test("xp / gold to level helpers are sane", () => {
  assert.ok(xpToNext(6, T) > 0);
  assert.equal(goldToLevel(6, 6, T), 0);
  const g = goldToLevel(6, 7, T);
  assert.ok(g > 0 && g % 4 === 0);
});
