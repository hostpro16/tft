// Debug: reproduce the analyze parse step on a screenshot file (default: latest shot, resized if needed).
// Usage: node scripts/debug-parse.mjs [imagePath]
import fs from "node:fs";
import path from "node:path";
import { loadKb } from "../src/kb.mjs";
import { buildParsePrompt } from "../src/prompts.mjs";
import { parseScreen } from "../src/vision.mjs";

let target = process.argv[2];
if (!target) {
  const sessionsDir = path.resolve(import.meta.dirname, "..", "data", "sessions");
  let latest = null;
  for (const d of fs.readdirSync(sessionsDir)) {
    const dir = path.join(sessionsDir, d);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.match(/\.(png|jpg)$/)) continue;
      const p = path.join(dir, f);
      const t = fs.statSync(p).mtimeMs;
      if (!latest || t > latest.t) latest = { p, t };
    }
  }
  target = latest?.p;
}
console.log("image:", target, fs.statSync(target).size, "bytes");
const kb = loadKb();
const prompt = buildParsePrompt(kb);
console.log("prompt length:", prompt.length, "chars");

const started = Date.now();
const res = await parseScreen({ imagePath: target, kb, opencodeSessionId: null });
console.log("parse result:", JSON.stringify({ ms: Date.now() - started, error: res.error, sessionId: res.sessionId, model: res.model, state: res.state, raw: res.raw }, null, 1));
