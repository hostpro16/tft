import test from "node:test";
import assert from "node:assert/strict";
import { loadKb } from "../src/kb.mjs";
import { runAutoplayLoop } from "../src/autoplay-runner.mjs";

const kb = loadKb();
const adviceFor = (units = []) => ({ frame: { candidates: [{ compId: null, name: "Test", units }] }, augment: null, header: { stage: 1, roundId: "1-2" } });
const planning = (over = {}) => ({ screenType: "planning", roundId: "1-2", stage: 1, level: 3, gold: 10, hp: 100, shop: [], bench: [], board: [], items: [], augmentsOffered: [], ...over });
const quietLog = { step() {}, ok() {}, info() {}, warn() {}, fail() {} };

function scripted(states) {
  let i = 0;
  const acts = [];
  return {
    acts,
    capture: async () => "shot.jpg",
    analyze: async () => {
      const s = states[Math.min(i++, states.length - 1)];
      return { state: s.state, advice: s.advice || adviceFor(s.units || []) };
    },
    act: async (action) => { acts.push(action); return { ok: true, delayMs: 0 }; },
    locateAugment: async () => [],
  };
}

test("loop plans a buy, executes one click, then stops when the game ends", async () => {
  const deps = scripted([
    { state: planning({ shop: [{ name: "Briar" }] }), units: ["Briar"] },
    { state: planning({ gameEnded: true }) },
  ]);
  const progress = [];
  const res = await runAutoplayLoop({ signal: new AbortController().signal, kb, ...deps, sleep: async () => {}, log: quietLog, onProgress: (t) => progress.push(t) });
  assert.equal(res.stopped, true);
  assert.equal(res.iterations, 2);
  assert.deepEqual(deps.acts.map((a) => [a.type, a.shopIndex, a.name]), [["buy", 0, "Briar"]]);
  assert.ok(progress.some((p) => /Briar/.test(p)));
});

test("loop waits for combat without acting and keeps going", async () => {
  const deps = scripted([
    { state: planning({ screenType: "combat", gold: 20 }) },
    { state: planning({ gameEnded: true }) },
  ]);
  const sleeps = [];
  const res = await runAutoplayLoop({ signal: new AbortController().signal, kb, ...deps, sleep: async (ms) => sleeps.push(ms), log: quietLog });
  assert.equal(deps.acts.length, 0);
  assert.equal(res.stopped, true);
  assert.ok(sleeps.includes(3000));
});

test("aborting during capture stops before analyze or any input", async () => {
  const controller = new AbortController();
  let analyzed = false;
  const acts = [];
  const res = await runAutoplayLoop({
    signal: controller.signal,
    kb,
    log: quietLog,
    sleep: async () => {},
    capture: async () => { controller.abort("user-stop"); return "shot.jpg"; },
    analyze: async () => { analyzed = true; return { state: planning({ gameEnded: true }), advice: adviceFor() }; },
    act: async (a) => { acts.push(a); return {}; },
    locateAugment: async () => [],
  });
  assert.equal(analyzed, false);
  assert.equal(acts.length, 0);
  assert.equal(res.stopped, false);
});

test("a capture error is logged and the loop keeps trying", async () => {
  let calls = 0;
  const failures = [];
  const res = await runAutoplayLoop({
    signal: new AbortController().signal,
    kb,
    log: { ...quietLog, fail: (...a) => failures.push(a) },
    sleep: async () => {},
    capture: async () => { calls++; if (calls === 1) throw new Error("capture boom"); return "shot.jpg"; },
    analyze: async () => ({ state: planning({ gameEnded: true }), advice: adviceFor() }),
    act: async () => ({}),
    locateAugment: async () => [],
  });
  assert.equal(failures.length, 1);
  assert.equal(res.stopped, true);
  assert.equal(calls, 2);
});

test("an augment action passes the offered names to locateAugment and clicks the returned card", async () => {
  const acts = [];
  const located = [];
  let n = 0;
  await runAutoplayLoop({
    signal: new AbortController().signal,
    kb,
    log: quietLog,
    sleep: async () => {},
    capture: async () => "aug.jpg",
    analyze: async () => {
      n++;
      if (n > 1) return { state: planning({ gameEnded: true }), advice: adviceFor() };
      return {
        state: planning({ screenType: "augment_choice", augmentsOffered: [{ name: "Cursed Crown" }, { name: "All That Shimmers" }, { name: "Calculated Loss" }] }),
        advice: { frame: { candidates: [] }, augment: { picks: [{ name: "All That Shimmers", verdict: "pick", why: "tier S" }] }, header: {} },
      };
    },
    locateAugment: async (_shot, names) => { located.push(names); return [{ index: 1, x: 512, y: 500 }]; },
    act: async (a) => { acts.push(a); return {}; },
  });
  assert.equal(acts.length, 1);
  assert.equal(located[0].length, 3);
  assert.equal(acts[0].type, "augment");
  assert.equal(acts[0].index, 1);
  assert.ok(acts[0].x === 512 && acts[0].y === 500);
});

test("runner remembers a placement so the next iteration equips an item onto that slot", async () => {
  const acts = [];
  let n = 0;
  const carry = "Briar";
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: [carry], carry: { name: carry } }] }, augment: null, header: { stage: 2, roundId: "2-3" } };
  await runAutoplayLoop({
    signal: new AbortController().signal,
    kb,
    log: quietLog,
    sleep: async () => {},
    capture: async () => "shot.jpg",
    analyze: async () => {
      n++;
      if (n === 1) return { state: planning({ roundId: "2-3", stage: 2, level: 4, gold: 0, shop: [], board: [], bench: [{ name: carry }], items: ["Giant's Belt"] }), advice };
      if (n === 2) return { state: planning({ roundId: "2-3", stage: 2, level: 4, gold: 0, shop: [], board: [{ name: carry }], bench: [], items: ["Giant's Belt"] }), advice };
      return { state: planning({ gameEnded: true }), advice };
    },
    act: async (a) => {
      acts.push(a);
      if (a.type === "place") return { ok: true, delayMs: 0, placement: { name: a.name, boardSlot: 5 } };
      return { ok: true, delayMs: 0 };
    },
    locateAugment: async () => [],
  });
  assert.deepEqual(acts.map((a) => a.type), ["place", "equip"]);
  assert.equal(acts[1].boardSlot, 5);
  assert.equal(acts[1].targetName, carry);
});

test("runner verifies a failed combine and skips that pair so buying continues (no stuck loop)", async () => {
  const acts = [];
  let n = 0;
  const state = planning({ stage: 1, roundId: "2-7", level: 4, gold: 44, shop: [{ name: "Briar", cost: 1 }], items: ["Recurve Bow", "B.F. Sword"] });
  await runAutoplayLoop({
    signal: new AbortController().signal,
    kb,
    log: quietLog,
    sleep: async () => {},
    capture: async () => "shot.jpg",
    analyze: async () => {
      n++;
      if (n <= 2) return { state, advice: adviceForForCombine() };
      return { state: planning({ gameEnded: true }), advice: adviceFor() };
    },
    act: async (a) => { acts.push(a); return { ok: true, delayMs: 0 }; },
    locateAugment: async () => [],
  });
  assert.deepEqual(acts.map((a) => a.type), ["combine", "buy"]);
});
const adviceForForCombine = () => ({ frame: { candidates: [{ compId: null, name: "Test", units: [] }] }, augment: null, header: { stage: 1, roundId: "2-7" } });

test("runner advances the scout opponent index and cooldown after scouting", async () => {
  const acts = [];
  let n = 0;
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: [] }] }, augment: null, scout: { need: true, reason: "test" }, header: { stage: 3, roundId: "3-2" } };
  await runAutoplayLoop({
    signal: new AbortController().signal,
    kb,
    log: quietLog,
    sleep: async () => {},
    capture: async () => "shot.jpg",
    analyze: async () => {
      n++;
      if (n <= 2) return { state: planning({ roundId: "3-2", stage: 3, level: 6, gold: 0, hp: 100, board: [{ name: "x" }], planningTimeLeftSec: 25 }), advice };
      return { state: planning({ gameEnded: true }), advice };
    },
    act: async (a) => { acts.push(a); return { ok: true, delayMs: 0 }; },
    locateAugment: async () => [],
  });
  assert.equal(acts.length, 1);
  assert.equal(acts[0].type, "scout");
  assert.equal(acts[0].opponentIndex, 0);
});

import { smartDelayMs } from "../src/autoplay-runner.mjs";
test("smartDelayMs waits longer on passive screens and respects planning time left", () => {
  assert.equal(smartDelayMs({ screenType: "combat" }, 900, {}), 3000);
  assert.equal(smartDelayMs({ screenType: "carousel" }, 900, {}), 1500);
  assert.equal(smartDelayMs({ screenType: "other" }, 900, {}), 2000);
  assert.equal(smartDelayMs({ screenType: "planning", planningTimeLeftSec: 25 }, 900, {}), 1200);
  assert.equal(smartDelayMs({ screenType: "planning", planningTimeLeftSec: 10 }, 900, {}), 700);
  assert.equal(smartDelayMs({ screenType: "planning", planningTimeLeftSec: 5 }, 900, {}), 300);
  assert.equal(smartDelayMs({ screenType: "combat" }, 900, { TFT_AUTO_COMBAT_WAIT_MS: "9000" }), 9000);
});

import { verifyAction } from "../src/autoplay-runner.mjs";
test("verifyAction checks whether a click changed the next state", () => {
  const before = planning({ gold: 20, bench: [], board: [], items: ["Belt"], shop: [{ name: "A" }] });
  assert.equal(verifyAction({ type: "buy", name: "Briar" }, before, planning({ gold: 17, bench: [{ name: "Briar" }], shop: [{ name: "B" }] })).ok, true);
  assert.equal(verifyAction({ type: "buy", name: "Briar" }, before, before).ok, false);
  assert.equal(verifyAction({ type: "buyXp" }, before, planning({ gold: 16 })).ok, true);
  assert.equal(verifyAction({ type: "place", name: "Briar" }, before, planning({ board: [{ name: "Briar" }] })).ok, true);
  assert.equal(verifyAction({ type: "equip" }, before, planning({ items: [] })).ok, true);
  assert.equal(verifyAction({ type: "augment" }, planning({ screenType: "augment_choice", augmentsOffered: [{ name: "A" }, { name: "B" }, { name: "C" }] }), planning({ screenType: "planning", augmentsOffered: [] })).ok, true);
});

import { planAutoplay } from "../src/autoplay-plan.mjs";

test("planAutoplay buys pairs first (two identical in shop) before other shop cards and XP", () => {
  const state = planning({ level: 2, gold: 6, roundId: "1-3", stage: 1, shop: [{ name: "Zoe", cost: 1 }, { name: "Elise", cost: 1 }, { name: "Gnar", cost: 1 }, { name: "Zoe", cost: 1 }, { name: "Olaf", cost: 1 }], board: [{ name: "Kennen" }, { name: "Yasuo" }], bench: [] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Senna"] }] }, augment: null, header: { stage: 1, roundId: "1-3" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.ok(actions.length >= 2);
  assert.equal(actions[0].type, "buy");
  assert.equal(actions[0].name, "Zoe");
  assert.equal(actions[1].name, "Zoe");
  assert.ok(actions.every((a) => a.type === "buy"));
});

test("planAutoplay buys early flexible units in stage 1 even when a comp candidate exists", () => {
  const state = planning({ level: 3, gold: 5, roundId: "1-4", stage: 1, shop: [{ name: "Ziggs", cost: 1 }, { name: "Lux", cost: 1 }], board: [{ name: "Kennen" }], bench: [] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Senna"] }] }, augment: null, header: { stage: 1, roundId: "1-4" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.ok(actions.length >= 1 && actions[0].type === "buy");
});

test("planAutoplay prefers an owned copy (upgrade) over other shop cards", () => {
  const state = planning({ level: 2, gold: 5, roundId: "2-1", stage: 2, shop: [{ name: "Lux", cost: 2 }, { name: "Zoe", cost: 1 }], board: [{ name: "Kennen" }, { name: "Yasuo" }], bench: [{ name: "Zoe" }] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Senna"] }] }, augment: null, header: { stage: 2, roundId: "2-1" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].name, "Zoe");
});

test("planAutoplay asks vision to locate item + board unit when no placement memory exists", () => {
  const state = planning({ level: 3, gold: 0, items: ["Belt"], board: [{ name: "Kennen" }, { name: "Yasuo" }], bench: [] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Kennen"], carry: { name: "Kennen" } }] }, augment: null, header: { stage: 2, roundId: "2-1" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "equipLocated");
  assert.equal(actions[0].targetName, "Kennen");
  assert.deepEqual(actions[0].items, ["Belt"]);
});

test("planAutoplay matches localized (Vietnamese) augment names to advised pick", () => {
  const state = planning({ screenType: "augment_choice", augmentsOffered: [{ name: "Kho Báu Chôn Giấu III" }, { name: "Vương Miện Beach Pop" }, { name: "Quà Sinh Nhật" }] });
  const advice = { frame: { candidates: [] }, augment: { picks: [{ name: "Beach Pop Crown", verdict: "pick", why: "S" }, { name: "Buried Treasures III", verdict: "alt" }] }, header: {} };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "augment");
  assert.equal(actions[0].index, 1);
});

test("planAutoplay walks the Little Legend to a loot orb on the arena", () => {
  const state = planning({ orbs: [{ x: 590, y: 547 }], shop: [{ name: "Zoe", cost: 1 }], gold: 10 });
  const advice = { frame: { candidates: [] }, augment: null, header: { stage: 1, roundId: "1-3" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "move");
  assert.equal(actions[0].x, 590);
  assert.equal(actions[0].y, 547);
});

test("planAutoplay moves the Little Legend to a loot orb even during combat", () => {
  const state = planning({ screenType: "combat", orbs: [{ x: 480, y: 520 }] });
  const actions = planAutoplay({ state, advice: { frame: { candidates: [] }, augment: null, header: {} }, kb, memory: {} });
  assert.equal(actions[0].type, "move");
  assert.equal(actions[0].x, 480);
});

test("planAutoplay combines two components into a completed item first", () => {
  const state = planning({ level: 3, gold: 0, items: ["B.F. Sword", "Recurve Bow"], board: [{ name: "Kennen" }], bench: [] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Kennen"], carry: { name: "Kennen" } }] }, augment: null, header: { stage: 2, roundId: "2-1" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "combine");
  assert.equal(actions[0].itemSlotA, 0);
  assert.equal(actions[0].itemSlotB, 1);
});

test("planAutoplay equips a completed item instead of combining it", () => {
  const state = planning({ level: 3, gold: 0, items: ["Guinsoo's Rageblade", "B.F. Sword"], board: [{ name: "Kennen" }], bench: [] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Kennen"], carry: { name: "Kennen" } }] }, augment: null, header: { stage: 2, roundId: "2-1" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "equipLocated");
  assert.equal(actions[0].itemName, "Guinsoo's Rageblade");
});

test("planAutoplay matches Vietnamese augment names via KB nameVi (Birthday Present ↔ Quà Sinh Nhật)", () => {
  const state = planning({ screenType: "augment_choice", augmentsOffered: [{ name: "Quà Sinh Nhật" }, { name: "Hành Trình Bất Tử" }] });
  const advice = { frame: { candidates: [] }, augment: { picks: [{ name: "Birthday Present", verdict: "pick", why: "econ" }] }, header: {} };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "augment");
  assert.equal(actions[0].index, 0);
});

import { detectItemSlotsFromBitmap, mergeItemsWithSlots } from "../src/item-detect.mjs";
import { liveOrbs, orbKey } from "../src/autoplay-plan.mjs";

function fakeBitmap(width, height, brightBoxes) {
  const buf = Buffer.alloc(width * height * 4, 20);
  for (const [x0, y0, x1, y1] of brightBoxes) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      buf[i] = 120; buf[i + 1] = 150; buf[i + 2] = 200; buf[i + 3] = 255;
    }
  }
  return buf;
}

test("detectItemSlotsFromBitmap counts bright item icons in the left column", () => {
  const slots = [{ x: 15, y: 271 }, { x: 15, y: 320 }, { x: 15, y: 370 }];
  const w = 1280, h = 700;
  const c0 = Math.round(0.271 * h), c1 = Math.round(0.32 * h);
  const cx = Math.round(0.015 * w);
  const bmp = fakeBitmap(w, h, [[cx - 8, c0 - 8, cx + 8, c0 + 8], [cx - 8, c1 - 8, cx + 8, c1 + 8]]);
  const res = detectItemSlotsFromBitmap(bmp, w, h, slots);
  assert.deepEqual(res.map((r) => r.occupied), [true, true, false]);
});

test("mergeItemsWithSlots pads vision items with placeholders up to occupied slots", () => {
  assert.deepEqual(mergeItemsWithSlots([], 3), ["?", "?", "?"]);
  assert.deepEqual(mergeItemsWithSlots(["Kiếm B.F."], 3), ["Kiếm B.F.", "?", "?"]);
  assert.deepEqual(mergeItemsWithSlots(["A", "B"], 1), ["A", "B"]);
});

test("liveOrbs skips an orb blacklisted after repeated failed pickups", () => {
  const state = planning({ orbs: [{ x: 245, y: 285 }, { x: 600, y: 400 }] });
  const memory = { orbBlacklist: { [orbKey({ x: 245, y: 285 })]: Date.now() + 60000 } };
  const orbs = liveOrbs(state, memory);
  assert.equal(orbs.length, 1);
  assert.equal(orbs[0].x, 600);
  assert.equal(liveOrbs(state, { orbBlacklist: { [orbKey({ x: 245, y: 285 })]: Date.now() - 1 } }).length, 2);
});

test("planAutoplay falls back to the first augment card when names cannot be matched", () => {
  const state = planning({ screenType: "augment_choice", augmentsOffered: [{ name: "Thẻ Bí Ẩn" }, { name: "Thẻ Khác" }] });
  const advice = { frame: { candidates: [] }, augment: { picks: [{ name: "Birthday Present", verdict: "pick" }] }, header: {} };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "augment");
  assert.equal(actions[0].index, 0);
});

test("smartDelayMs waits 2.5s on augment choice screens", () => {
  assert.equal(smartDelayMs({ screenType: "augment_choice" }, 900, {}), 2500);
});

import { unitRole, usedBoardSlots } from "../src/autoplay-plan.mjs";
import { itemsFromSlotMap } from "../src/item-detect.mjs";

const trickshotComp = kb.activeComps.find((c) => /Trickshot/.test(c.name));
const trickshotAdvice = trickshotComp
  ? { finalComp: { compId: trickshotComp.id, name: trickshotComp.name, units: trickshotComp.units, levelling: trickshotComp.levelling, carry: { name: "Draven" } }, frame: { candidates: [] }, augment: null, header: {} }
  : null;

test("planAutoplay places a tank on the front row (recommended slot) and a carry on the back row", () => {
  assert.ok(trickshotComp, "Trickshot comp must exist in KB");
  assert.equal(unitRole("Braum", { comp: trickshotComp, kb, carryName: "Draven" }), "tank");
  assert.equal(unitRole("Draven", { comp: trickshotComp, kb, carryName: "Draven" }), "carry");
  const tankState = planning({ level: 5, gold: 0, stage: 2, roundId: "2-1", board: [], bench: [{ name: "Braum" }] });
  const tankActions = planAutoplay({ state: tankState, advice: trickshotAdvice, kb, memory: {} });
  assert.equal(tankActions[0].type, "place");
  assert.equal(tankActions[0].boardSlot, 10);
  assert.equal(tankActions[0].role, "tank");
  const carryState = planning({ level: 5, gold: 0, stage: 2, roundId: "2-1", board: [], bench: [{ name: "Draven" }] });
  const carryActions = planAutoplay({ state: carryState, advice: trickshotAdvice, kb, memory: {} });
  assert.equal(carryActions[0].type, "place");
  assert.equal(carryActions[0].boardSlot, 12); // back-left corner
  assert.equal(carryActions[0].role, "carry");
});

test("planAutoplay repositions a tank stuck in the back row to the front row", () => {
  const state = planning({ level: 5, gold: 0, stage: 2, roundId: "2-1", board: [{ name: "Braum" }], bench: [] });
  const actions = planAutoplay({ state, advice: trickshotAdvice, kb, memory: { placements: { braum: 1 } } });
  assert.equal(actions[0].type, "moveUnit");
  assert.equal(actions[0].fromSlot, 1);
  assert.equal(actions[0].toSlot, 10);
});

test("planAutoplay buys shop pairs before placing bench units (short PvE planning)", () => {
  const state = planning({ level: 3, gold: 10, stage: 1, roundId: "1-3", board: [], bench: [{ name: "Kobuko" }], shop: [{ name: "Zoe", cost: 1 }, { name: "Elise", cost: 1 }, { name: "Gnar", cost: 1 }, { name: "Zoe", cost: 1 }] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Draven"] }] }, augment: null, header: { stage: 1, roundId: "1-3" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "buy");
  assert.equal(actions[0].name, "Zoe");
  assert.ok(actions.some((a) => a.type === "buy" && a.name === "Zoe" && a.shopIndex === 3));
});

test("itemsFromSlotMap maps crop-read names to their real item column slot indices", () => {
  const items = itemsFromSlotMap({ 1: "Nước Mắt Nữ Thần", 2: "Áo Choàng Bạc" }, [0, 1, 2]);
  assert.deepEqual(items, ["?", "Nước Mắt Nữ Thần", "Áo Choàng Bạc"]);
  const state = planning({ level: 3, gold: 0, stage: 2, roundId: "2-1", items, board: [{ name: "Draven" }], bench: [] });
  const actions = planAutoplay({ state, advice: trickshotAdvice, kb, memory: { placements: { draven: 1 } } });
  assert.equal(actions[0].type, "combine");
  assert.equal(actions[0].itemSlotA, 1);
  assert.equal(actions[0].itemSlotB, 2);
});

test("usedBoardSlots only counts remembered units still on the board", () => {
  const used = usedBoardSlots({ placements: { braum: 10, draven: 1 } }, [{ name: "Braum" }]);
  assert.ok(used.has(10));
  assert.ok(!used.has(1));
});

test("planAutoplay fills an under-sized board early (HP protection) even with off-comp units", () => {
  const state = planning({ level: 4, gold: 10, stage: 2, roundId: "2-1", board: [], bench: [], shop: [{ name: "Taric", cost: 3 }] });
  const advice = { frame: { candidates: [{ compId: null, name: "Test", units: ["Draven"] }] }, augment: null, header: { stage: 2, roundId: "2-1" } };
  const actions = planAutoplay({ state, advice, kb, memory: {} });
  assert.equal(actions[0].type, "buy");
  assert.equal(actions[0].name, "Taric");
  assert.match(actions[0].reason, /lấp đầy sân giữ máu/);
});

test("itemsFromSlotMap marks gaps as empty strings and unknown occupied slots as '?'", () => {
  const items = itemsFromSlotMap({ 1: "Nước Mắt Nữ Thần" }, [0, 1, 3]);
  assert.deepEqual(items, ["?", "Nước Mắt Nữ Thần", "", "?"]);
});

test("planAutoplay combines items before buying shop pairs", () => {
  const state = planning({ level: 4, gold: 20, stage: 2, roundId: "2-3", items: ["", "B.F. Sword", "Recurve Bow"], board: [{ name: "Draven" }], bench: [], shop: [{ name: "Zoe", cost: 1 }, { name: "Zoe", cost: 1 }] });
  const actions = planAutoplay({ state, advice: trickshotAdvice, kb, memory: { placements: { draven: 12 } } });
  assert.equal(actions[0].type, "combine");
  assert.equal(actions[0].itemSlotA, 1);
  assert.equal(actions[0].itemSlotB, 2);
});

test("combine picks the component pair matching the carry guide build (Infinity Edge = B.F. Sword + Sparring Gloves)", () => {
  const state = planning({ level: 4, gold: 0, stage: 2, roundId: "2-3", items: ["B.F. Sword", "Recurve Bow", "Sparring Gloves"], board: [{ name: "Draven" }], bench: [] });
  const actions = planAutoplay({ state, advice: trickshotAdvice, kb, memory: { placements: { draven: 12 } } });
  assert.equal(actions[0].type, "combine");
  assert.equal(actions[0].itemSlotA, 0);
  assert.equal(actions[0].itemSlotB, 2);
  assert.match(actions[0].reason, /theo hướng dẫn comp/);
});

test("equip sends a tank guide item to the tank (Gargoyle → Braum) instead of the carry", () => {
  const state = planning({ level: 5, gold: 0, stage: 2, roundId: "2-5", items: ["Gargoyle Stoneplate"], board: [{ name: "Braum" }, { name: "Draven" }], bench: [] });
  const actions = planAutoplay({ state, advice: trickshotAdvice, kb, memory: { placements: { braum: 10, draven: 12 } } });
  assert.equal(actions[0].type, "equip");
  assert.equal(actions[0].targetName, "Braum");
  assert.equal(actions[0].boardSlot, 10);
});
