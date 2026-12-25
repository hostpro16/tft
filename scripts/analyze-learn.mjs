// CLI: phân tích dữ liệu Học chơi sau trận -> data/history/<id>/learn/analysis.md
// Usage: node scripts/analyze-learn.mjs <sessionId> [--placement N] [--lp N]
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { HISTORY_DIR } from "../src/history.mjs";
import { learnDirFor, writeLearnResult } from "../src/learn-store.mjs";
import { buildLearnSummary } from "../src/learn-recorder.mjs";
import { DEFAULT_LAYOUT } from "../src/game-layout.mjs";
import { renderLearnAnalysis } from "../src/learn-analysis.mjs";
import { loadKb } from "../src/kb.mjs";

const args = process.argv.slice(2);
const sessionId = args.find((a) => !a.startsWith("--") && Number.isNaN(Number(a)));
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
if (!sessionId) { console.error("Usage: node scripts/analyze-learn.mjs <sessionId> [--placement N] [--lp N]"); process.exit(1); }
const ldir = learnDirFor(sessionId, HISTORY_DIR);
const readJsonl = (file) => { try { return fs.readFileSync(file, "utf8").trim().split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
let summary = null;
try { summary = JSON.parse(fs.readFileSync(path.join(ldir, "summary.json"), "utf8")); } catch { console.error("Không có summary.json trong " + ldir); process.exit(1); }
const snapshots = readJsonl(path.join(ldir, "snapshots.jsonl"));
const inputs = readJsonl(path.join(ldir, "inputs.jsonl"));
let result = null;
try { result = JSON.parse(fs.readFileSync(path.join(ldir, "result.json"), "utf8")); } catch {}
const placementArg = flag("--placement");
if (placementArg != null && Number.isFinite(Number(placementArg))) {
  result = { ...(result || {}), placement: Number(placementArg), lp: flag("--lp") != null ? Number(flag("--lp")) : result?.lp ?? null };
  await writeLearnResult(sessionId, result, HISTORY_DIR).catch(() => {});
}
let kb = null;
try { kb = loadKb(); } catch {}
// Recompute metrics from raw inputs/snapshots so fixes to zone classification / layout conversion apply to old sessions too.
const recomputed = buildLearnSummary({
  sessionId: summary.sessionId || sessionId, matchNumber: summary.matchNumber ?? null,
  startedAt: summary.startedAt ?? null, endedAt: summary.endedAt ?? null,
  inputs, snapshots, shots: summary.shots ?? summary.metrics?.shots ?? 0, result, layout: DEFAULT_LAYOUT,
});
recomputed.reason = summary.reason || null;
recomputed.wheel = summary.wheel || "not-recorded-v1";
recomputed.placement = result?.placement ?? summary.placement ?? recomputed.placement;
recomputed.lp = result?.lp ?? summary.lp ?? recomputed.lp;
const md = renderLearnAnalysis({ summary: recomputed, snapshots, inputs, result, kb, layout: DEFAULT_LAYOUT });
const out = path.join(ldir, "analysis.md");
await fsp.writeFile(out, md, "utf8");
console.log("Đã ghi phân tích:", out);
console.log(md.split("\n").slice(0, 14).join("\n"));
