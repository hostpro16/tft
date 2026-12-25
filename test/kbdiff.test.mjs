import test from "node:test";
import assert from "node:assert/strict";
import { diffKb } from "../src/kbdiff.mjs";
import { extractJson } from "../src/opencode.mjs";

function fakeKb({ patch = "19.2b", comps = [], augments = [] }) {
  return {
    meta: { patch, set: "TFTSet19", syncedAt: 1 },
    comps,
    activeComps: comps.filter((c) => !c.situational),
    augments,
    unitsById: { u1: {}, u2: {} },
  };
}

test("diffKb reports first sync", () => {
  const n = fakeKb({ comps: [{ id: "1", name: "A", situational: false, stats: { top4Rate: 0.5 } }], augments: [{ id: "a1", name: "Aug1", tiers: "S" }] });
  const d = diffKb(null, n);
  assert.equal(d.firstSync, true);
  assert.match(d.lines[0], /Lần đầu nạp/);
  assert.equal(d.counts.comps, 1);
  assert.equal(d.top5.length, 1);
});

test("diffKb detects patch bump, new comps, dropped comps, augment tier change", () => {
  const oldKb = fakeKb({
    patch: "19.2a",
    comps: [
      { id: "1", name: "Old A", situational: false, stats: { top4Rate: 0.5 } },
      { id: "2", name: "Old B", situational: false, stats: { top4Rate: 0.45 } },
    ],
    augments: [{ id: "a1", name: "Aug1", tiers: "B" }],
  });
  const newKb = fakeKb({
    patch: "19.2b",
    comps: [
      { id: "1", name: "Old A", situational: false, stats: { top4Rate: 0.55 } },
      { id: "3", name: "New C", situational: false, stats: { top4Rate: 0.6 } },
    ],
    augments: [{ id: "a1", name: "Aug1", tiers: "S" }],
  });
  const d = diffKb(oldKb, newKb);
  assert.equal(d.patchChanged, true);
  assert.deepEqual(d.addedComps, ["New C"]);
  assert.deepEqual(d.removedComps, ["Old B"]);
  assert.equal(d.augmentTierChanges.length, 1);
  assert.equal(d.augmentTierChanges[0].from, "B");
  assert.equal(d.augmentTierChanges[0].to, "S");
  assert.ok(d.lines.some((l) => /Patch mới: 19\.2a → 19\.2b/.test(l)));
});

test("diffKb says nothing new when identical", () => {
  const kb = fakeKb({ comps: [{ id: "1", name: "A", situational: false, stats: { top4Rate: 0.5 } }] });
  const d = diffKb(kb, kb);
  assert.ok(d.lines.some((l) => /Không có gì mới/.test(l)));
});

test("extractJson handles fences, prose and nested braces in strings", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Dạ đây ạ: {"roundId":"3-2","note":"có } trong chuỗi"} xong'), { roundId: "3-2", note: "có } trong chuỗi" });
  assert.deepEqual(extractJson("không có json"), null);
  assert.deepEqual(extractJson('[1,2,3]'), [1, 2, 3]);
});
