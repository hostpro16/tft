import test from "node:test";
import assert from "node:assert/strict";
import { loadKb } from "../src/kb.mjs";
import { planAutoplay, isChestName } from "../src/autoplay-plan.mjs";

const kb = loadKb();
const comp = kb.activeComps.find((c) => c.units.length >= 3) || kb.activeComps[0];
const names = comp.units.map((u) => u.name);
const adviceFor = (over = {}) => ({
  finalComp: null,
  frame: { candidates: [{ compId: String(comp.id), name: comp.name, units: names, carry: { name: names[0] } }] },
  augment: null,
  scout: { need: false },
  header: { stage: 2, roundId: "2-3" },
  ...over,
});
const stateOf = (over = {}) => ({
  screenType: "planning", roundId: "2-3", stage: 2, level: 4, gold: 20, hp: 90,
  shop: [], board: [], bench: [], items: [], augmentsOffered: [], augmentsOwned: [], traits: [], scoutedPlayer: null,
  ...over,
});

test("planning buys target-comp shop units (owned upgrade copy first), clamps to 3 actions and bench space", () => {
  const actions = planAutoplay({ state: stateOf({ board: [{ name: names[0] }], gold: 50, shop: [names[0], names[1], names[2], "UnknownUnit"].map((n) => ({ name: n })) }), advice: adviceFor(), kb });
  assert.equal(actions.length, 3);
  assert.deepEqual(actions.map((x) => x.type), ["buy", "buy", "buy"]);
  assert.equal(actions[0].name, names[0]);
  assert.match(actions[0].reason, /có sẵn 1 con cùng loại/);
});

test("planning skips non-upgrade buys when bench is full, but still spends gold on comp units (no 50-gold hoarding)", () => {
  const bench = Array.from({ length: 9 }, () => ({ name: "Fodder", star: 1, items: [] }));
  const full = planAutoplay({ state: stateOf({ bench, shop: [{ name: names[2] }] }), advice: adviceFor(), kb });
  assert.ok(full.every((x) => x.type !== "buy"));

  const poor = planAutoplay({ state: stateOf({ stage: 3, roundId: "3-1", gold: 9, shop: [{ name: names[2], cost: 1 }] }), advice: adviceFor(), kb });
  assert.equal(poor[0].type, "buy");
});

test("planning places a wanted bench unit onto the board when there is room", () => {
  const actions = planAutoplay({
    state: stateOf({ board: [], bench: [{ name: names[1] }, { name: names[0] }] }),
    advice: adviceFor(), kb,
  });
  assert.equal(actions[0].type, "place");
  assert.equal(actions[0].benchIndex, 0);
  assert.ok(Number.isInteger(actions[0].boardSlot) && actions[0].boardSlot >= 0 && actions[0].boardSlot <= 15);
  assert.equal(actions[0].name, names[1]);
});

test("planning does not place more units than the current level", () => {
  const board = Array.from({ length: 4 }, () => ({ name: names[0] }));
  const actions = planAutoplay({ state: stateOf({ level: 4, board, bench: [{ name: names[1] }] }), advice: adviceFor(), kb });
  assert.ok(actions.every((x) => x.type !== "place"));
});

test("planning equips an unassigned item onto the carry we already placed", () => {
  const actions = planAutoplay({
    state: stateOf({ level: 4, board: [{ name: names[0] }], items: ["Giant's Belt"] }),
    advice: adviceFor({ finalComp: { compId: comp.id, levelling: "Standard", rollLevel: 7, carry: { name: names[0] }, units: names.map((n) => ({ name: n })) } }),
    kb,
    memory: { placements: { [names[0].toLowerCase()]: 2 } },
  });
  assert.equal(actions[0].type, "equip");
  assert.equal(actions[0].itemSlot, 0);
  assert.equal(actions[0].boardSlot, 2);
  assert.equal(actions[0].targetName, names[0]);
});

test("planning buys XP when below the benchmark level with enough gold", () => {
  const actions = planAutoplay({ state: stateOf({ roundId: "2-5", stage: 2, level: 4, gold: 40, shop: [] }), advice: adviceFor({ frame: { candidates: [] } }), kb });
  assert.equal(actions[0].type, "buyXp");
  assert.match(actions[0].reason, /Lên cấp 5/);
});

test("augment choice picks the advised augment by name and waits if it cannot match", () => {
  const offered = [{ name: "Calculated Loss" }, { name: "Cursed Crown" }, { name: "All That Shimmers" }];
  const advice = adviceFor({ augment: { picks: [{ name: "Cursed Crown", verdict: "pick", reason: "ok", why: "tier S" }] } });
  const actions = planAutoplay({ state: stateOf({ screenType: "augment_choice", augmentsOffered: offered }), advice, kb });
  assert.deepEqual(actions.map((x) => [x.type, x.index, x.name]), [["augment", 1, "Cursed Crown"]]);

  const nomatch = planAutoplay({ state: stateOf({ screenType: "augment_choice", augmentsOffered: offered }), advice: adviceFor(), kb });
  // Fallback (Ván #2 fix): when names cannot be matched, pick card #1 so the augment screen is never missed.
  assert.equal(nomatch[0].type, "augment");
  assert.equal(nomatch[0].index, 0);
});

test("rerolls for 2-star units without waiting for 50 gold; carousel asks the runner to pick and scout asks to leave", () => {
  const low = planAutoplay({ state: stateOf({ roundId: "4-1", stage: 4, level: 7, hp: 20, gold: 30 }), advice: adviceFor({ header: { stage: 4, roundId: "4-1" } }), kb });
  assert.equal(low[0].type, "reroll");
  assert.match(low[0].reason, /Xoay bài/);

  const rich = planAutoplay({ state: stateOf({ roundId: "4-2", stage: 4, level: 8, hp: 80, gold: 55 }), advice: adviceFor(), kb });
  assert.equal(rich[0].type, "reroll");

  const poor = planAutoplay({ state: stateOf({ roundId: "2-2", stage: 2, level: 4, hp: 90, gold: 10 }), advice: adviceFor(), kb });
  assert.notEqual(poor[0].type, "reroll");

  assert.equal(planAutoplay({ state: stateOf({ screenType: "carousel" }), advice: adviceFor(), kb })[0].type, "carousel");
  assert.equal(planAutoplay({ state: stateOf({ screenType: "scout" }), advice: adviceFor(), kb })[0].type, "leaveScout");
  assert.equal(planAutoplay({ state: stateOf({ screenType: "combat" }), advice: adviceFor(), kb })[0].type, "wait");
});

test("planning scouts the lobby when advisor asks, has time and cooldown passed", () => {
  const s = stateOf({ stage: 3, roundId: "3-2", board: [{ name: names[0] }], bench: [], shop: [], gold: 12, level: 6, planningTimeLeftSec: 20 });
  const actions = planAutoplay({ state: s, advice: adviceFor({ scout: { need: true, reason: "chưa soi" } }), kb, memory: { lastScoutAt: 0, nextOpponent: 2 }, now: 100000 });
  assert.equal(actions[0].type, "scout");
  assert.equal(actions[0].opponentIndex, 2);

  const recent = planAutoplay({ state: s, advice: adviceFor({ scout: { need: true, reason: "chưa soi" } }), kb, memory: { lastScoutAt: 90000, nextOpponent: 2 }, now: 100000 });
  assert.notEqual(recent[0].type, "scout");

  const urgent = planAutoplay({ state: { ...s, planningTimeLeftSec: 6 }, advice: adviceFor({ scout: { need: true } }), kb, memory: {}, now: 100000 });
  assert.notEqual(urgent[0].type, "scout");
});

test("game end or too many non-TFT screens stops auto-play instead of clicking blindly", () => {
  assert.equal(planAutoplay({ state: stateOf({ gameEnded: true }), advice: adviceFor(), kb })[0].type, "stop");
  assert.equal(planAutoplay({ state: stateOf({ screenType: "other" }), advice: adviceFor(), kb, memory: { otherStreak: 5 } })[0].type, "stop");
  assert.equal(planAutoplay({ state: stateOf({ screenType: "other" }), advice: adviceFor(), kb, memory: { otherStreak: 2 } })[0].type, "wait");
});

test("isChestName detects VN/EN loot chest names", () => {
  assert.equal(isChestName("Rương"), true);
  assert.equal(isChestName("Rương đồ"), true);
  assert.equal(isChestName("Chest"), true);
  assert.equal(isChestName("Jhin"), false);
  assert.equal(isChestName(null), false);
});

test("planning drag-sells a loot chest on the bench (sellBench) only after a second confirmation frame", () => {
  const memory = {};
  const s = stateOf({ bench: [{ name: "Rương" }, { name: names[0] }], gold: 20, items: [], shop: [] });
  const first = planAutoplay({ state: s, advice: adviceFor(), kb, memory, now: 100000 });
  assert.equal(first[0].type, "wait");
  const second = planAutoplay({ state: s, advice: adviceFor(), kb, memory, now: 100600 });
  assert.equal(second[0].type, "sellBench");
  assert.equal(second[0].benchIndex, 0);
  assert.match(second[0].reason, /rương/);
});

test("stale placement for a sold/absent unit is ignored; equip targets a unit actually on the board", () => {
  const memory = { placements: { ghostunit: 13 } };
  const actions = planAutoplay({
    state: stateOf({ level: 4, board: [{ name: names[0] }], items: ["Giant's Belt"] }),
    advice: adviceFor({ finalComp: { compId: comp.id, levelling: "Standard", rollLevel: 7, carry: { name: names[0] }, units: names.map((n) => ({ name: n })) } }),
    kb,
    memory,
  });
  assert.equal(actions[0].type, "equipLocated");
  assert.equal(actions[0].targetName, names[0]);
  assert.equal(memory.placements.ghostunit, undefined);
});

test("unknown placeholder item '?' does not block buying champions", () => {
  const actions = planAutoplay({
    state: stateOf({
      stage: 1, roundId: "1-3", level: 2, gold: 4, board: [], bench: [], items: ["?"],
      shop: [{ name: "Gnar", cost: 1 }, { name: "Kaitlyn", cost: 1 }],
    }),
    advice: adviceFor({ header: { stage: 1, roundId: "1-3" } }),
    kb,
    memory: {},
  });
  assert.equal(actions[0].type, "buy");
});

test("loot orbs are picked up before a chest on the bench", () => {
  const actions = planAutoplay({ state: stateOf({ bench: [{ name: "Rương" }], orbs: [{ x: 400, y: 500 }] }), advice: adviceFor(), kb, memory: {} });
  assert.equal(actions[0].type, "move");
});
