// Smoke test the OpenCode bridge + advisor + narrative on the reference filter screenshot.
// Usage: node scripts/smoke-pipeline.mjs
import path from "node:path";
import { loadKb } from "../src/kb.mjs";
import { analyze, normalizeState } from "../src/advisor.mjs";
import { parseScreen, parseScout, narrate } from "../src/vision.mjs";
import { PROJECT_ROOT } from "../src/opencode.mjs";

const kb = loadKb();
const img = path.join(PROJECT_ROOT, "docs", "assets", "filter-1.png");

console.log("--- parseScreen (filter screenshot -> expect screenType other)");
const p = await parseScreen({ imagePath: img, kb });
console.log({ ok: !p.error, error: p.error, ms: p.ms, screenType: p.state?.screenType, sessionId: p.sessionId });

console.log("--- parseScout (filter screenshot -> expect isScout false)");
const s = await parseScout({ imagePath: img, kb });
console.log({ error: s.error, ms: s.ms, scout: s.scout });

console.log("--- analyze synthetic 2-1 state");
const session = { lobby: {}, ownedAugments: [], chosenCompId: null, lastScoutAt: 0, history: [] };
const state = normalizeState({
  screenType: "augment_choice",
  roundId: "2-1",
  level: 4,
  gold: 10,
  hp: 100,
  board: ["Ekko", "Evelynn", "Gragas", "Kennen"].map((name) => ({ name, star: 1, items: [] })),
  bench: [{ name: "Qiyana", star: 1, items: [] }],
  augmentsOffered: [
    { name: "Calculated Loss", rarity: "Gold" },
    { name: "All That Shimmers", rarity: "Gold" },
    { name: "Cursed Crown", rarity: "Gold" },
  ],
  traits: [{ name: "Renegade", count: 2 }],
});
const advice = analyze({ state, kb, session, now: Date.now() });
console.log("header:", advice.header.roundId, advice.header.roundLabel, advice.header.estClock, "| actions:", advice.actions.map((a) => a.text));
console.log("augment pick:", advice.augment?.picks.map((x) => `${x.verdict}:${x.name}:${x.score}`));
console.log("frame top:", advice.frame.candidates.map((c) => `${c.name}:${c.score}`));
console.log("scout:", advice.scout);

console.log("--- narrate (same OpenCode session)");
const n = await narrate({ state, advice, opencodeSessionId: p.sessionId, kb });
console.log({ error: n.error, ms: n.ms, narrative: n.narrative });
