import test from "node:test";
import assert from "node:assert/strict";
import { loadKb } from "../src/kb.mjs";
import { analyze, normalizeState, recordScoutPlayer, mapPlayerToComp, shouldScout, earlyFrameFor, rollLevelFor, scoreAugments, displayName } from "../src/advisor.mjs";
import { roundInfo } from "../src/timeline.mjs";

const kb = loadKb();
const RENEGADE = ["Ekko", "Evelynn", "Gragas", "Graves", "K'Sante", "Kennen", "Qiyana"];

function freshSession() {
  return { lobby: {}, ownedAugments: [], chosenCompId: null, lastScoutAt: 0, history: [] };
}

function stateOf(over = {}) {
  return {
    screenType: "planning",
    roundId: "1-2",
    level: 3,
    gold: 6,
    hp: 100,
    shop: [],
    board: [],
    bench: [],
    items: [],
    augmentsOffered: [],
    augmentsOwned: [],
    traits: [],
    scoutedPlayer: null,
    ...over,
  };
}

test("normalizeState derives stage/round/roundId from roundId string", () => {
  const s = normalizeState({ roundId: "3-2", gold: "42", level: 6.0 });
  assert.equal(s.stage, 3);
  assert.equal(s.round, 2);
  assert.equal(s.roundId, "3-2");
  assert.equal(s.gold, 42);
});

test("stage 1 planning: early-game advice, provisional frame, no final comp, no auto-scout", () => {
  const a = analyze({
    state: stateOf({ roundId: "1-2", board: [{ name: "Ashe", star: 1, items: [] }], shop: [{ name: "Annie", cost: 1 }] }),
    kb,
    session: freshSession(),
    now: 1000,
  });
  assert.equal(a.header.roundId, "1-2");
  assert.ok(a.actions.some((x) => /stage 1/i.test(x.text)));
  assert.equal(a.finalComp, null);
  assert.equal(a.frame.provisional, true);
  assert.equal(a.frame.candidates.length, 3);
  assert.equal(a.scout.need, false);
  assert.equal(a.augment, null);
});

test("2-1 first augment: marked as game-deciding, 3 scored picks, top pick gets verdict 'pick'", () => {
  const a = analyze({
    state: stateOf({
      roundId: "2-1",
      level: 4,
      gold: 10,
      board: RENEGADE.slice(0, 4).map((name) => ({ name, star: 1, items: [] })),
      augmentsOffered: [
        { name: "Calculated Loss", rarity: "Gold" },
        { name: "Cursed Crown", rarity: "Gold" },
        { name: "All That Shimmers", rarity: "Gold" },
      ],
    }),
    kb,
    session: freshSession(),
    now: 2000,
  });
  assert.ok(a.augment);
  assert.equal(a.augment.critical, true);
  assert.match(a.augment.note, /AUGMENT #1/);
  assert.equal(a.augment.picks.length, 3);
  const scores = a.augment.picks.map((p) => p.score);
  assert.deepEqual(scores, [...scores].sort((x, y) => y - x));
  assert.equal(a.augment.picks[0].verdict, "pick");
  assert.equal(a.augment.picks[1].verdict, "alt");
  assert.equal(a.augment.picks[2].verdict, "avoid");
  assert.equal(a.finalComp, null, "cannot lock comp at 2-1");
  assert.equal(a.scout.need, false, "no scouting needed at 2-1");
  assert.ok(a.frame.candidates[0].compId, "has a suggested frame");
});

test("frame favors the comp matching owned units (Renegade Qiyana board)", () => {
  const a = analyze({
    state: stateOf({ roundId: "2-2", level: 4, gold: 20, board: RENEGADE.map((name) => ({ name, star: 1, items: [] })) }),
    kb,
    session: freshSession(),
    now: 3000,
  });
  // 7 units of the comp are owned at 2-2 -> should be a top candidate
  assert.ok(a.frame.candidates.some((c) => c.compId === kb.activeComps[0].id || /Qiyana/.test(c.name)));
  const top = a.frame.candidates[0];
  assert.ok(top.reasons.length > 0);
});

test("3-2 commits final comp with carry items (from unitItems), early frame and roll level", () => {
  const a = analyze({
    state: stateOf({
      roundId: "3-2",
      level: 6,
      gold: 48,
      hp: 82,
      board: RENEGADE.map((name) => ({ name, star: 2, items: [] })),
      augmentsOwned: ["Cloning"],
    }),
    kb,
    session: freshSession(),
    now: 4000,
  });
  assert.ok(a.finalComp, "final comp locked from 3-2");
  assert.equal(a.finalComp.locked, true);
  assert.match(a.finalComp.name, /Qiyana/);
  assert.ok(a.finalComp.units.length >= 7);
  assert.equal(a.finalComp.carry.name, "Qiyana");
  assert.ok(a.finalComp.carry.builds[0].items.length >= 1, "carry has item recommendations");
  assert.ok(a.finalComp.earlyFrame.length > 0);
  assert.equal(a.finalComp.rollLevel, 6);
  assert.equal(a.scout.need, true, "3-2 is a critical scouting moment");
});

test("scouting maps units to a comp and flags contest; heavy contest pivots the final comp", () => {
  const session = freshSession();
  const e1 = recordScoutPlayer(session, { name: "P1", units: RENEGADE }, kb, 5000, "3-2");
  recordScoutPlayer(session, { name: "P2", units: RENEGADE }, kb, 5001, "3-2");
  assert.equal(e1.compId, "431010");
  assert.equal(e1.compName, kb.getComp("431010") ? displayName(kb.getComp("431010")) : "");
  const match = mapPlayerToComp(["Ashe", "Annie", "Lulu", "Ziggs", "Taric"], kb);
  assert.ok(match && match.comp.id === "431000", "maps Juggernaut Ashe board");

  const a = analyze({
    state: stateOf({ roundId: "3-2", level: 6, gold: 48, hp: 82, board: RENEGADE.map((name) => ({ name, star: 2, items: [] })) }),
    kb,
    session,
    now: 5002,
  });
  const c = a.lobby.contested.find((x) => x.compId === "431010");
  assert.ok(c && c.players === 2);
  assert.ok(a.lobby.notes.some((n) => /tranh|pivot|chuyển/i.test(n)));
  // Heavy contest (2 players) -> pivot away from Renegade Qiyana at 3-2
  assert.ok(a.finalComp);
  assert.notEqual(a.finalComp.compId, "431010");
});

test("shouldScout follows the timeline rules and respects recent scouting", () => {
  const now = 1_000_000;
  const s = freshSession();
  assert.equal(shouldScout(roundInfo("1-3", kb.tables), s, now).need, false);
  assert.equal(shouldScout(roundInfo("2-1", kb.tables), s, now).need, false);
  assert.equal(shouldScout(roundInfo("2-2", kb.tables), s, now).need, true, "empty lobby at 2-2 -> scout");
  s.lastScoutAt = now - 1000;
  assert.equal(shouldScout(roundInfo("2-2", kb.tables), s, now).need, false, "just scouted");
  assert.equal(shouldScout(roundInfo("3-2", kb.tables), s, now).need, false, "just scouted at critical round too");
  s.lastScoutAt = now - 60000;
  assert.equal(shouldScout(roundInfo("3-2", kb.tables), s, now).need, true, "critical round after 45s -> scout again");
});

test("unknown names are ignored safely and produce warnings", () => {
  const a = analyze({
    state: stateOf({
      roundId: "2-1",
      board: [{ name: "NotAChampion", star: 1, items: [] }],
      augmentsOffered: [{ name: "Totally Fake Augment", rarity: "Gold" }],
    }),
    kb,
    session: freshSession(),
    now: 6000,
  });
  assert.ok(a.warnings.some((w) => /NotAChampion/.test(w)));
  assert.ok(a.warnings.some((w) => /Totally Fake Augment/.test(w)));
  assert.equal(a.augment.picks[0].known, false);
  assert.equal(a.augment.picks[0].verdict, "avoid");
});

test("augment scoring punishes economy augments at 4-2 and rewards them at 2-1", () => {
  const econAug = kb.augments.find((x) => x.id === "DA_CalculatedLoss" || x.name === "Calculated Loss");
  assert.ok(econAug);
  const cands = [
    { comp: kb.getComp("431010"), compId: "431010", name: "Renegade Qiyana", score: 0.6 },
    { comp: kb.getComp("431007"), compId: "431007", name: "Swiftstriker Kayle", score: 0.55 },
    { comp: kb.getComp("431013"), compId: "431013", name: "Juggernaut Vayne", score: 0.5 },
  ];
  const st21 = stateOf({ roundId: "2-1", augmentsOffered: [{ name: econAug.name }] });
  const st42 = stateOf({ roundId: "4-2", augmentsOffered: [{ name: econAug.name }] });
  const p21 = scoreAugments(st21, kb, cands, roundInfo("2-1", kb.tables)).picks[0];
  const p42 = scoreAugments(st42, kb, cands, roundInfo("4-2", kb.tables)).picks[0];
  assert.ok(p21.score > p42.score, `econ augment should score higher at 2-1 (${p21.score}) than 4-2 (${p42.score})`);
  assert.match(p42.why, /kinh tế/i);
});

test("earlyFrameFor uses comp earlyOptions and rollLevelFor uses rerolls data", () => {
  const comp = kb.getComp("431010");
  const frame = earlyFrameFor(comp, 6);
  assert.ok(frame.length >= 5);
  assert.ok(frame.includes("Qiyana"));
  assert.equal(rollLevelFor(comp, kb), 6);
});

test("analyze records history and merges owned augments into session memory", () => {
  const session = freshSession();
  analyze({ state: stateOf({ roundId: "2-1", augmentsOwned: ["Cloning"] }), kb, session, now: 7000 });
  assert.ok(session.ownedAugments.includes("Cloning"));
  assert.equal(session.history.length, 1);
  assert.equal(session.history[0].roundId, "2-1");
});

test("locks the final comp early at 2-2 so the team can be deployed early", () => {
  const a = analyze({
    state: stateOf({ roundId: "2-2", level: 4, gold: 20, hp: 96, board: RENEGADE.map((name) => ({ name, star: 1, items: [] })) }),
    kb,
    session: freshSession(),
    now: 3500,
  });
  assert.ok(a.finalComp, "final comp locked from 2-2");
  assert.match(a.finalComp.name, /Qiyana/);
  assert.ok(a.finalComp.carry && a.finalComp.carry.name === "Qiyana");
});
