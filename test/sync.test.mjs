import test from "node:test";
import assert from "node:assert/strict";
import {
  statsFromPlaces,
  parseUnitsString,
  parseTraitsString,
  parseAmpUnits,
  isSituational,
  detectLatestPatch,
  buildDisplayName,
} from "../scripts/sync-meta.mjs";

test("statsFromPlaces ignores the 9th total slot", () => {
  const s = statsFromPlaces([10, 10, 10, 10, 10, 10, 10, 10, 80], 80);
  assert.equal(s.count, 80);
  assert.equal(s.top4Rate, 0.5);
  assert.equal(s.winRate, 0.125);
  assert.equal(s.avgPlace, 4.5);
});

test("statsFromPlaces without count sums the first 8 slots only", () => {
  const s = statsFromPlaces([40, 30, 20, 10, 0, 0, 0, 0, 200]);
  assert.equal(s.count, 100);
  assert.equal(s.top4Rate, 1);
  assert.equal(s.winRate, 0.4);
});

test("statsFromPlaces handles empty/zero", () => {
  assert.equal(statsFromPlaces([], 0).count, 0);
  assert.equal(statsFromPlaces(null, null).avgPlace, 8);
});

test("parseUnitsString parses comma separated unit ids", () => {
  assert.deepEqual(parseUnitsString("DA_Annie19, DA_Ashe19"), ["DA_Annie19", "DA_Ashe19"]);
});

test("parseAmpUnits parses '&' joined early board lists", () => {
  assert.deepEqual(parseAmpUnits("DA_Annie19&DA_Ashe19&DA_Lulu19"), ["DA_Annie19", "DA_Ashe19", "DA_Lulu19"]);
  assert.deepEqual(parseAmpUnits(""), []);
});

test("parseTraitsString extracts breakpoint counts", () => {
  assert.deepEqual(parseTraitsString("DA_Juggernaut19_2, DA_Arcanist19_1"), [
    { id: "DA_Juggernaut19", count: 2 },
    { id: "DA_Arcanist19", count: 1 },
  ]);
});

test("isSituational flags Augment comps and Emblem-requiring comps", () => {
  const items = { DA_Renegade19_Emblem: { tags: ["Emblem"] }, DA_InfinityEdge: { tags: ["Damage"] } };
  assert.equal(isSituational({ name_string: "DA_Elise19_HeroAugment", top_itemNames: [] }, items), true);
  assert.equal(
    isSituational({ name_string: "DA_Foo", top_itemNames: [{ itemNames: "DA_Renegade19_Emblem", pcnt: 0.8 }] }, items),
    true
  );
  // emblem under the 0.5 pick threshold does NOT hide the comp
  assert.equal(
    isSituational({ name_string: "DA_Foo", top_itemNames: [{ itemNames: "DA_Renegade19_Emblem", pcnt: 0.2 }] }, items),
    false
  );
  assert.equal(
    isSituational({ name_string: "DA_Ashe19", top_itemNames: [{ itemNames: "DA_InfinityEdge", pcnt: 2 }] }, items),
    false
  );
});

test("detectLatestPatch picks the busiest patch on the most recent day for ranked queue", () => {
  const games = {
    games: [
      { day: 0, srq: ["VN2", "DIAMOND", "1100"], patch: ["19.2", "b"], count: 100 },
      { day: 1, srq: ["VN2", "DIAMOND", "1100"], patch: ["19.2", "a"], count: 9999 },
      { day: 0, srq: ["VN2", "DIAMOND", "1100"], patch: ["19.1", "b"], count: 50 },
      { day: 0, srq: ["VN2", "DIAMOND", "1160"], patch: ["19.1", "b"], count: 5000 },
    ],
  };
  assert.equal(detectLatestPatch(games), "19.2b");
});

test("buildDisplayName joins trait + unit names", () => {
  const units = { DA_Ashe19: { name: "Ashe" } };
  const traits = { DA_Juggernaut19: { name: "Juggernaut" } };
  const name = buildDisplayName(
    { name: [{ name: "DA_Juggernaut19", type: "trait" }, { name: "DA_Ashe19", type: "unit" }], name_string: "" },
    units,
    traits
  );
  assert.equal(name, "Juggernaut · Ashe");
});
