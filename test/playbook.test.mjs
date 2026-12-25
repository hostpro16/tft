import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadPlaybook, playbookFor, playbookBenchmarkLevel, playbookRollRule } from "../src/playbook.mjs";
import { planAutoplay } from "../src/autoplay-plan.mjs";
import { scoreAugments } from "../src/advisor.mjs";
import { loadKb } from "../src/kb.mjs";

const kb = loadKb();
async function writePb(obj) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "tft-pb-"));
  await fsp.writeFile(path.join(dir, "index.json"), JSON.stringify(obj), "utf8");
  return dir;
}

test("loadPlaybook tolerates missing / invalid JSON / wrong patch and validates comps", async () => {
  const missing = loadPlaybook({ dir: path.join(os.tmpdir(), "does-not-exist-" + Date.now()) });
  assert.equal(missing.enabled, false);
  const badDir = await fsp.mkdtemp(path.join(os.tmpdir(), "tft-pb-"));
  await fsp.writeFile(path.join(badDir, "index.json"), "{not json", "utf8");
  assert.equal(loadPlaybook({ dir: badDir }).enabled, false);
  const wrongPatch = await writePb({ patch: "19.1", comps: { "431022": { levelRounds: { "7": "4-1" } } } });
  assert.equal(loadPlaybook({ dir: wrongPatch, kbPatch: "19.2b" }).enabled, false);
  const good = await writePb({ patch: "19.2b", comps: { "431022": { levelRounds: { "7": "4-1" }, roll: { level: 7, fromRound: "4-1", floorGold: 10 } }, bad: { levelRounds: { "7": "nope" } } } });
  const pb = loadPlaybook({ dir: good, kbPatch: "19.2b" });
  assert.equal(pb.enabled, true);
  assert.ok(playbookFor(pb, "431022"));
  assert.equal(playbookFor(pb, "bad"), null);
  assert.equal(playbookFor(pb, "431010"), null);
});

test("playbookBenchmarkLevel picks the latest reached levelRound and roll rule parses", async () => {
  const dir = await writePb({ patch: "19.2b", comps: { "431022": { levelRounds: { "4": "2-1", "5": "3-1", "6": "3-2", "7": "4-1", "8": "5-1" }, roll: { level: 7, fromRound: "4-1", floorGold: 10 } } } });
  const pb = loadPlaybook({ dir, kbPatch: "19.2b" });
  assert.equal(playbookBenchmarkLevel(pb, "431022", "2-1"), 4);
  assert.equal(playbookBenchmarkLevel(pb, "431022", "3-1"), 5);
  assert.equal(playbookBenchmarkLevel(pb, "431022", "3-2"), 6);
  assert.equal(playbookBenchmarkLevel(pb, "431022", "4-5"), 7);
  assert.equal(playbookBenchmarkLevel(pb, "431022", "5-1"), 8);
  assert.equal(playbookBenchmarkLevel(pb, "431010", "4-1"), null);
  assert.deepEqual(playbookRollRule(pb, "431022"), { level: 7, fromRound: "4-1", floorGold: 10 });
});

const adv = (compId, carry = "Draven") => ({ finalComp: { compId, levelling: "lvl 7", carry: { name: carry }, units: ["Braum", "Draven"] }, frame: { candidates: [] }, augment: null, header: { stage: 4, roundId: "4-1" } });
const stateOf = (over = {}) => ({ screenType: "planning", roundId: "4-1", stage: 4, level: 7, gold: 20, hp: 80, shop: [], board: [{ name: "Braum" }, { name: "Draven" }, { name: "Kai'Sa" }], bench: [], items: [], augmentsOffered: [], ...over });
const rollPb = async () => {
  const dir = await writePb({ patch: "19.2b", comps: { "431022": { roll: { level: 7, fromRound: "4-1", floorGold: 10 }, itemOrder: {}, levelRounds: { "7": "4-1" } } } });
  return loadPlaybook({ dir, kbPatch: "19.2b" });
};

test("planAutoplay uses playbook roll rule (fromRound 4-1, level 7, floorGold 10) without waiting for 50 gold", async () => {
  const pb = await rollPb();
  const roll = planAutoplay({ state: stateOf({ gold: 20 }), advice: adv("431022"), kb, memory: {}, playbook: pb });
  assert.equal(roll[0].type, "reroll");
  assert.match(roll[0].reason, /theo playbook/);
  const noRoll = planAutoplay({ state: stateOf({ gold: 8 }), advice: adv("431022"), kb, memory: {}, playbook: pb });
  assert.notEqual(noRoll[0].type, "reroll");
  const early = planAutoplay({ state: stateOf({ roundId: "3-2", stage: 3, gold: 20, level: 7 }), advice: adv("431022"), kb, memory: {}, playbook: pb });
  assert.notEqual(early[0]?.type, "reroll");
});

test("planAutoplay combines and equips by playbook itemOrder (carry build first, owner by guide)", async () => {
  const dir = await writePb({ patch: "19.2b", comps: { "431022": { itemOrder: { Draven: ["Infinity Edge"], Braum: ["Gargoyle Stoneplate"] } } } });
  const pb = loadPlaybook({ dir, kbPatch: "19.2b" });
  const combine = planAutoplay({ state: stateOf({ items: ["Recurve Bow", "B.F. Sword", "Sparring Gloves"], board: [{ name: "Draven" }], gold: 0 }), advice: adv("431022"), kb, memory: { placements: { draven: 12 } }, playbook: pb });
  assert.equal(combine[0].type, "combine");
  assert.equal(combine[0].itemSlotA, 1);
  assert.equal(combine[0].itemSlotB, 2);
  assert.match(combine[0].reason, /theo hướng dẫn comp/);
  const equip = planAutoplay({ state: stateOf({ items: ["Gargoyle Stoneplate"], board: [{ name: "Braum" }, { name: "Draven" }], gold: 0 }), advice: adv("431022"), kb, memory: { placements: { braum: 10, draven: 12 } }, playbook: pb });
  assert.equal(equip[0].type, "equip");
  assert.equal(equip[0].targetName, "Braum");
});

test("scoreAugments gives a small bonus to augments preferred by the comp playbook", () => {
  const offered = [{ name: "Birthday Present" }, { name: "Calculated Loss" }, { name: "All That Shimmers" }];
  const state = { augmentsOffered: offered, roundId: "2-1", board: [], bench: [], augmentsOwned: [] };
  const info = { roundId: "2-1", stage: 2, round: 1 };
  const comp = kb.getComp("431022");
  const cands = [{ comp, compId: "431022", name: comp.name, score: 1 }];
  const base = scoreAugments(state, kb, cands, info);
  const pb = { enabled: true, comps: { "431022": { augments: ["All That Shimmers"] } } };
  const boosted = scoreAugments(state, kb, cands, info, pb);
  const find = (r, n) => r.picks.find((p) => p.name === n);
  assert.ok(find(boosted, "All That Shimmers").score > find(base, "All That Shimmers").score, "playbook-preferred augment gets a higher score");
  assert.match(find(boosted, "All That Shimmers").why, /playbook comp/);
  assert.equal(find(boosted, "All That Shimmers").verdict, "pick");
  assert.equal(find(base, "All That Shimmers").why.includes("playbook comp"), false);
});
