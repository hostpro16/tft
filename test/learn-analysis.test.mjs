import test from "node:test";
import assert from "node:assert/strict";
import { renderLearnAnalysis } from "../src/learn-analysis.mjs";

const summary = {
  sessionId: "g123",
  matchNumber: 4,
  durationMs: 900000,
  placement: 1,
  lp: 42,
  rounds: [
    { roundId: "2-1", hpStart: 100, hpEnd: 100, goldStart: 10, goldEnd: 6, levelStart: 3, levelEnd: 4, boardMax: 3, twoStarMax: 1, threeStarMax: 0, compName: "Trickshot · Draven · Kai'Sa", carryName: "Draven" },
    { roundId: "4-1", hpStart: 72, hpEnd: 60, goldStart: 40, goldEnd: 8, levelStart: 6, levelEnd: 7, boardMax: 7, twoStarMax: 4, threeStarMax: 1, compName: "Trickshot · Draven · Kai'Sa", carryName: "Draven" },
  ],
  metrics: {
    clicks: 120, drags: 25, keys: 8, wheel: 0,
    inputByZone: { buyXp: 12, reroll: 9 }, keyPresses: { D: 6, F: 2 },
    xpClicks: 12, rerollClicks: 9, goldSpentXpEst: 48, goldSpentRerollEst: 18,
    places: 7, combines: 2, equips: 4,
    levelUps: [{ level: 4, round: "2-1", ts: 30000 }, { level: 7, round: "4-1", ts: 600000 }],
    firstTwoStarRound: "2-1", firstThreeStarRound: "4-1", compLockRound: "2-1",
    hpDrops: [{ round: "4-1", from: 72, to: 60 }],
    shots: 33, snapshots: 40, visionCostUsd: 0.01,
  },
};
const snapshots = [
  { roundId: "2-1", items: ["Cung Gỗ", "Gậy Quá Khổ"], augmentsOwned: ["Tăng Vốn"], augmentsOffered: ["Hộp Mù", "Tăng Vốn"], board: [{ name: "Braum", star: 1 }] },
  { roundId: "4-1", items: ["Cuồng Đao Guinsoo"], augmentsOwned: ["Tăng Vốn", "Quà Sinh Nhật"], augmentsOffered: [], board: [{ name: "Braum", star: 2 }] },
];
const win = { x: -8, y: -20, width: 2576, height: 1408 };
// layout-normalized (2560x1440) test points -> window-normalized nx/ny used by real inputs
const p = (lx, ly) => {
  const px = (lx / 1000) * 2560, py = (ly / 1000) * 1440;
  const nx = Math.round(((px - win.x) / win.width) * 1000);
  const ny = Math.round(((py - win.y) / win.height) * 1000);
  return { x: px, y: py, nx, ny };
};
const inputs = [
  { t: 1, type: "click", ...p(202, 840), win },
  { t: 2, type: "drag", from: p(224, 690), to: p(500, 315), win },
  { t: 3, type: "drag", from: p(224, 690), to: p(367, 555), win },
  { t: 4, type: "key", key: "D", vk: 0x44, win },
];

test("renderLearnAnalysis renders win analysis with timeline, tempo, form, hp, items, augments, positioning", () => {
  const md = renderLearnAnalysis({ summary, snapshots, inputs, result: { placement: 1, lp: 42 }, kb: null });
  assert.match(md, /Ván #4/);
  assert.match(md, /Hạng: 1/);
  assert.match(md, /\| 2-1 \|/);
  assert.match(md, /\| 4-1 \|/);
  assert.match(md, /100.*6.*4/);
  assert.match(md, /2★ đầu tiên: 2-1/);
  assert.match(md, /3★ đầu tiên: 4-1/);
  assert.match(md, /lv 4 @ 2-1/);
  assert.match(md, /lv 7 @ 4-1/);
  assert.match(md, /12 lần mua XP/);
  assert.match(md, /9 lần xoay bài/);
  assert.match(md, /72 → 60/);
  assert.match(md, /Cuồng Đao Guinsoo/);
  assert.match(md, /Tăng Vốn/);
  assert.match(md, /front: 1/);
  assert.match(md, /WIN PATTERN/);
});

test("renderLearnAnalysis switches to mistake pattern for low placement and handles missing result", () => {
  const bad = renderLearnAnalysis({ summary: { ...summary, placement: 7 }, snapshots, inputs, result: { placement: 7 }, kb: null });
  assert.match(bad, /MISTAKE PATTERN/);
  assert.doesNotMatch(bad, /WIN PATTERN/);
  const none = renderLearnAnalysis({ summary: { ...summary, placement: null }, snapshots, inputs, result: null, kb: null });
  assert.match(none, /Chưa có kết quả trận/);
});
