import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, mergeLayout, shopSlot, augmentSlot, opponentAvatar, benchSlot, boardSlot, itemSlot } from "../src/game-layout.mjs";

test("default layout has calibrated slots for shop, XP, reroll, augments, lobby, bench, board and items", () => {
  assert.equal(DEFAULT_LAYOUT.shopSlots.length, 5);
  assert.equal(DEFAULT_LAYOUT.augmentCards.length, 3);
  assert.equal(DEFAULT_LAYOUT.opponents.ys.length, 8);
  assert.equal(DEFAULT_LAYOUT.benchSlots.length, 9);
  assert.ok(DEFAULT_LAYOUT.boardSlots.length >= 12);
  assert.equal(DEFAULT_LAYOUT.itemSlots.length, 10);
  assert.deepEqual(shopSlot(DEFAULT_LAYOUT, 0), DEFAULT_LAYOUT.shopSlots[0]);
  assert.deepEqual(augmentSlot(DEFAULT_LAYOUT, 2), DEFAULT_LAYOUT.augmentCards[2]);
  assert.deepEqual(opponentAvatar(DEFAULT_LAYOUT, 1), { x: DEFAULT_LAYOUT.opponents.x, y: DEFAULT_LAYOUT.opponents.ys[1] });
  assert.deepEqual(benchSlot(DEFAULT_LAYOUT, 4), DEFAULT_LAYOUT.benchSlots[4]);
  assert.deepEqual(boardSlot(DEFAULT_LAYOUT, 3), DEFAULT_LAYOUT.boardSlots[3]);
  assert.deepEqual(itemSlot(DEFAULT_LAYOUT, 9), DEFAULT_LAYOUT.itemSlots[9]);
  assert.throws(() => shopSlot(DEFAULT_LAYOUT, 5), /ô shop/);
  assert.throws(() => augmentSlot(DEFAULT_LAYOUT, -1), /thẻ augment/);
  assert.throws(() => opponentAvatar(DEFAULT_LAYOUT, 9), /hàng lobby/);
  assert.throws(() => benchSlot(DEFAULT_LAYOUT, 9), /ô bench/);
  assert.throws(() => boardSlot(DEFAULT_LAYOUT, 999), /ô board/);
  assert.throws(() => itemSlot(DEFAULT_LAYOUT, 10), /ô đồ/);
});

test("mergeLayout lets data/layout.json override only some coordinates without losing the rest", () => {
  const merged = mergeLayout(DEFAULT_LAYOUT, { reroll: { x: 220, y: 915 }, opponents: { x: 960 } });
  assert.deepEqual(merged.reroll, { x: 220, y: 915 });
  assert.deepEqual(merged.buyXp, DEFAULT_LAYOUT.buyXp);
  assert.equal(merged.opponents.x, 960);
  assert.deepEqual(merged.opponents.ys, DEFAULT_LAYOUT.opponents.ys);
  assert.equal(mergeLayout(DEFAULT_LAYOUT, null), DEFAULT_LAYOUT);
});

test("mergeLayout rejects invalid override points instead of clicking nowhere", () => {
  assert.throws(() => mergeLayout(DEFAULT_LAYOUT, { buyXp: { x: 1200, y: 50 } }), /toạ độ/);
  assert.throws(() => mergeLayout(DEFAULT_LAYOUT, { shopSlots: [{ x: 1, y: 2 }] }), /5 ô shop/);
  assert.throws(() => mergeLayout(DEFAULT_LAYOUT, { benchSlots: [{ x: 1, y: 2 }] }), /9 ô ghế/);
  assert.throws(() => mergeLayout(DEFAULT_LAYOUT, { boardSlots: [{ x: 1, y: 2 }] }), /9..28 ô hex/);
  assert.throws(() => mergeLayout(DEFAULT_LAYOUT, { itemSlots: [{ x: 1, y: 2 }] }), /10 ô đồ/);
});
