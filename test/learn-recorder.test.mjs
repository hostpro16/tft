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

import { classifyZone, buildLearnSummary, toLayoutNorm, classifyInputPoint } from "../src/learn-recorder.mjs";
import { DEFAULT_LAYOUT } from "../src/game-layout.mjs";

test("classifyZone maps normalized points to game areas using the layout", () => {
  const L = DEFAULT_LAYOUT;
  assert.equal(classifyZone(L.shopSlots[2].x, L.shopSlots[2].y, L), "shop:2");
  assert.equal(classifyZone(L.shopSlots[0].x, L.shopSlots[0].y, L), "shop:0");
  assert.equal(classifyZone(L.buyXp.x, L.buyXp.y, L), "buyXp");
  assert.equal(classifyZone(L.reroll.x, L.reroll.y, L), "reroll");
  assert.equal(classifyZone(L.augmentCards[1].x, L.augmentCards[1].y, L), "augment:1");
  assert.equal(classifyZone(L.boardSlots[10].x, L.boardSlots[10].y, L), "board:10");
  assert.equal(classifyZone(L.benchSlots[0].x, L.benchSlots[0].y, L), "bench:0");
  assert.equal(classifyZone(L.itemSlots[1].x, L.itemSlots[1].y, L), "item:1");
  assert.equal(classifyZone(500, 250, L), "arena");
  assert.equal(classifyZone(L.opponents.x, 300, L), "opponent");
});

test("buildLearnSummary aggregates rounds, tempo, form timing, hp drops and input zones", () => {
  const snap = (over) => ({ t: 1000, roundId: "2-1", stage: 2, screenType: "planning", level: 3, gold: 10, hp: 100, board: [], bench: [], items: [], augmentsOffered: [], augmentsOwned: [], traits: [], ...over });
  const snapshots = [
    snap({ t: 1000, board: [{ name: "Kennen", star: 1 }], advice: { compName: "Renegade · Qiyana", carryName: "Qiyana" } }),
    snap({ t: 30000, screenType: "combat", level: 4, gold: 6, board: [{ name: "Kennen", star: 2 }], advice: { compName: "Renegade · Qiyana", carryName: "Qiyana" } }),
    snap({ t: 60000, roundId: "2-2", hp: 92, gold: 12, level: 4, board: [{ name: "Kennen", star: 2 }, { name: "Yasuo", star: 3 }], advice: { compName: "Renegade · Qiyana", carryName: "Qiyana" } }),
  ];
  const win = { x: -8, y: -20, width: 2576, height: 1408 };
  // inputs carry window-normalized nx/ny; convert layout-normalized (2560x1440) test points into that space
  const p = (lx, ly) => {
    const px = (lx / 1000) * 2560, py = (ly / 1000) * 1440;
    const nx = Math.round(((px - win.x) / win.width) * 1000);
    const ny = Math.round(((py - win.y) / win.height) * 1000);
    return { x: px, y: py, nx, ny };
  };
  const inputs = [
    { t: 5000, type: "click", button: "left", ...p(202, 840), win },
    { t: 6000, type: "click", button: "left", ...p(202, 907), win },
    { t: 7000, type: "click", button: "left", ...p(202, 907), win },
    { t: 8000, type: "drag", button: "left", from: p(224, 690), to: p(500, 315), win },
    { t: 9000, type: "drag", button: "left", from: p(15, 271), to: p(15, 320), win },
    { t: 9500, type: "drag", button: "left", from: p(15, 271), to: p(428, 555), win },
    { t: 10000, type: "key", key: "D", vk: 0x44, mods: { shift: false, ctrl: false, alt: false }, win },
  ];
  const s = buildLearnSummary({ sessionId: "s1", matchNumber: 4, startedAt: 0, endedAt: 120000, inputs, snapshots, shots: 3, result: { placement: 2, lp: 21 }, layout: DEFAULT_LAYOUT });
  assert.equal(s.placement, 2);
  assert.equal(s.rounds.length, 2);
  assert.equal(s.rounds[0].roundId, "2-1");
  assert.equal(s.rounds[0].goldStart, 10);
  assert.equal(s.rounds[0].goldEnd, 6);
  assert.equal(s.rounds[0].levelStart, 3);
  assert.equal(s.rounds[0].levelEnd, 4);
  assert.equal(s.rounds[0].twoStarMax, 1);
  assert.equal(s.rounds[0].hpEnd, 100);
  assert.equal(s.rounds[1].roundId, "2-2");
  assert.equal(s.rounds[1].hpStart, 92);
  assert.equal(s.rounds[1].threeStarMax, 1);
  assert.equal(s.rounds[1].compName, "Renegade · Qiyana");
  assert.equal(s.metrics.xpClicks, 1);
  assert.equal(s.metrics.rerollClicks, 2);
  assert.equal(s.metrics.goldSpentXpEst, 4);
  assert.equal(s.metrics.goldSpentRerollEst, 4);
  assert.deepEqual(s.metrics.levelUps, [{ level: 4, round: "2-1", ts: 30000 }]);
  assert.equal(s.metrics.firstTwoStarRound, "2-1");
  assert.equal(s.metrics.firstThreeStarRound, "2-2");
  assert.equal(s.metrics.compLockRound, "2-1");
  assert.deepEqual(s.metrics.hpDrops, [{ round: "2-2", from: 100, to: 92 }]);
  assert.equal(s.metrics.inputByZone.buyXp, 1);
  assert.equal(s.metrics.inputByZone.reroll, 2);
  assert.equal(s.metrics.inputByZone["bench:0"], 1);
  assert.equal(s.metrics.keyPresses.D, 1);
  assert.equal(s.metrics.combines, 1);
  assert.equal(s.metrics.equips, 1);
  assert.equal(s.metrics.places, 1);
  assert.equal(s.metrics.shots, 3);
  assert.equal(s.metrics.snapshots, 3);
});

test("toLayoutNorm converts window-normalized coords to layout-normalized coords", () => {
  const win = { x: -8, y: -20, width: 2576, height: 1408 };
  const p = toLayoutNorm(Math.round(((202 / 1000 * 2560 - win.x) / win.width) * 1000), Math.round(((840 / 1000 * 1440 - win.y) / win.height) * 1000), win);
  assert.ok(Math.abs(p.x - 202) < 1.5 && Math.abs(p.y - 840) < 1.5, JSON.stringify(p));
  assert.deepEqual(toLayoutNorm(202, 840, null), { x: 202, y: 840 });
});

test("classifyInputPoint ignores augment cards outside augment_choice screens", () => {
  const win = { x: -8, y: -20, width: 2576, height: 1408 };
  const toWin = (lx, ly) => {
    const px = (lx / 1000) * 2560, py = (ly / 1000) * 1440;
    return { nx: Math.round(((px - win.x) / win.width) * 1000), ny: Math.round(((py - win.y) / win.height) * 1000) };
  };
  const center = toWin(512, 500);
  assert.equal(classifyInputPoint(center.nx, center.ny, win, "augment_choice", DEFAULT_LAYOUT), "augment:1");
  const plan = classifyInputPoint(center.nx, center.ny, win, "planning", DEFAULT_LAYOUT);
  assert.ok(plan.startsWith("board:") || plan === "arena", plan);
});
