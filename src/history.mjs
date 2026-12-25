// Match history + accumulated lessons so each game is better than the previous one.
// Data lives in data/history/<sessionId>/{match.json,events.jsonl,actions.jsonl}
// plus data/history/{INDEX.md,LESSONS.md,lessons.jsonl}.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ROOT } from "./config.mjs";

export const HISTORY_DIR = process.env.TFT_HISTORY_DIR || path.join(ROOT, "data", "history");
const safeId = (s) => String(s || "unknown").replace(/[^a-zA-Z0-9._-]/g, "_");

export function matchDir(sessionId, dir = HISTORY_DIR) { return path.join(dir, safeId(sessionId)); }

export function maxRoundId(a, b) {
  const parse = (s) => { const m = /^(\d+)-(\d+)$/.exec(String(s || "")); return m ? [Number(m[1]), Number(m[2])] : null; };
  const pa = parse(a), pb = parse(b);
  if (!pa) return pb ? String(b) : a || null;
  if (!pb) return String(a);
  return pa[0] > pb[0] || (pa[0] === pb[0] && pa[1] >= pb[1]) ? String(a) : String(b);
}

export function listMatches(dir = HISTORY_DIR) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => { try { return { ...JSON.parse(fs.readFileSync(path.join(dir, d.name, "match.json"), "utf8")), dir: d.name }; } catch { return null; } })
      .filter(Boolean)
      .sort((a, b) => (a.matchNumber || 0) - (b.matchNumber || 0));
  } catch { return []; }
}

export function readLessons(dir = HISTORY_DIR) {
  try {
    return fs.readFileSync(path.join(dir, "lessons.jsonl"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
export function countLessons(dir = HISTORY_DIR) { return readLessons(dir).length; }

export function nextMatchNumber(dir = HISTORY_DIR) {
  const matches = listMatches(dir);
  return matches.reduce((m, x) => Math.max(m, Number(x.matchNumber) || 0), 0) + 1;
}

export async function appendEvent(sessionId, event, dir = HISTORY_DIR) {
  const d = matchDir(sessionId, dir);
  await fsp.mkdir(d, { recursive: true });
  await fsp.appendFile(path.join(d, "events.jsonl"), JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n", "utf8");
}
export async function recordEvent(sessionId, event, dir = HISTORY_DIR) {
  try { await appendEvent(sessionId, event, dir); } catch {}
}

export async function writeLessonsMd(dir = HISTORY_DIR) {
  const lessons = readLessons(dir);
  const lines = ["# Bài học tích luỹ qua các ván", "", `Cập nhật: ${new Date().toISOString()} · Tổng: ${lessons.length} bài học`, "",
    ...(lessons.length ? lessons.map((l) => `- [${String(l.ts || "").slice(0, 10)}]${l.matchNumber ? ` Ván #${l.matchNumber} ·` : ""} ${l.text}${l.evidence ? ` _(${typeof l.evidence === "string" ? l.evidence : JSON.stringify(l.evidence)})_` : ""}`) : ["_(chưa có bài học nào — dùng: node scripts/history.mjs note \"mô tả lỗi/cách sửa\"_)"])];
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, "LESSONS.md"), lines.join("\n") + "\n", "utf8");
}

export async function writeIndex(dir = HISTORY_DIR) {
  const matches = listMatches(dir);
  const lessons = readLessons(dir);
  const rows = matches.map((m) => {
    const f = m.final || {};
    const st = m.stats || {};
    const actions = Object.entries(st.actions || {}).map(([k, v]) => `${k}:${v}`).join(", ") || "-";
    return `| #${m.matchNumber ?? "?"} | ${String(m.startedAt ? new Date(m.startedAt).toLocaleString("vi-VN") : "?")} | ${m.status || "?"} | ${Math.round((m.durationMs || 0) / 1000)}s | ${f.roundId || "-"} · lv${f.level ?? "?"} · ${f.gold ?? "?"}v · ${f.hp ?? "?"}hp | ${st.iterations ?? 0} | ${actions} | ${m.stopReason || "-"} |`;
  });
  const lines = ["# Lịch sử các ván TFT Quân Sư", "", `Cập nhật: ${new Date().toISOString()} · Tổng ván: ${matches.length} · Tổng bài học: ${lessons.length}`, "",
    "| Ván | Bắt đầu | Trạng thái | Thời lượng | Cuối ván | Lượt auto | Hành động | Lý do dừng |", "|---|---|---|---|---|---|---|---|", ...rows, "",
    "## Bài học gần nhất", "", ...(lessons.slice(-10).map((l) => `- ${l.matchNumber ? `[Ván #${l.matchNumber}] ` : ""}${l.text}`)), "",
    "Chi tiết từng ván: `data/history/<matchId>/match.json`, `events.jsonl`, `actions.jsonl`. Bài học đầy đủ: `data/history/LESSONS.md` / `lessons.jsonl`."];
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, "INDEX.md"), lines.join("\n") + "\n", "utf8");
}

export async function startMatch({ sessionId, startedAt = Date.now(), matchNumber = null, kbPatch = null, dir = HISTORY_DIR } = {}) {
  const n = matchNumber ?? nextMatchNumber(dir);
  const d = matchDir(sessionId, dir);
  await fsp.mkdir(d, { recursive: true });
  const match = { id: sessionId, matchNumber: n, status: "playing", startedAt, endedAt: null, durationMs: null, kbPatch, stopReason: null, final: null, stats: null };
  await fsp.writeFile(path.join(d, "match.json"), JSON.stringify(match, null, 2), "utf8");
  await appendEvent(sessionId, { type: "match-start", matchNumber: n, startedAt, kbPatch }, dir);
  await writeIndex(dir);
  return { ...match, dir: d, previousMatches: Math.max(0, n - 1), lessonsCount: countLessons(dir), indexFile: path.join(dir, "INDEX.md") };
}

export async function finalizeMatch({ sessionId, reason = "dừng", state = null, stats = {}, actionsFile = null, dir = HISTORY_DIR } = {}) {
  const d = matchDir(sessionId, dir);
  let match;
  try { match = JSON.parse(await fsp.readFile(path.join(d, "match.json"), "utf8")); } catch { return null; }
  if (match.status === "finished") return { ...match, dir: d, indexFile: path.join(dir, "INDEX.md"), alreadyFinal: true };
  const endedAt = Date.now();
  match.status = "finished";
  match.endedAt = endedAt;
  match.durationMs = Math.max(0, endedAt - (match.startedAt || endedAt));
  match.stopReason = reason;
  match.final = state ? { roundId: state.roundId || null, stage: state.stage ?? null, level: state.level ?? null, gold: state.gold ?? null, hp: state.hp ?? null, screenType: state.screenType || null } : null;
  match.stats = stats || {};
  if (actionsFile) { try { await fsp.copyFile(actionsFile, path.join(d, "actions.jsonl")); } catch {} }
  await fsp.writeFile(path.join(d, "match.json"), JSON.stringify(match, null, 2), "utf8");
  await appendEvent(sessionId, { type: "match-end", reason, final: match.final, stats: match.stats }, dir);
  await writeIndex(dir);
  return { ...match, dir: d, indexFile: path.join(dir, "INDEX.md") };
}

export async function recordLesson({ text, kind = "lesson", matchId = null, matchNumber = null, evidence = null, dir = HISTORY_DIR } = {}) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("Lesson text rỗng");
  const entry = { ts: new Date().toISOString(), kind, matchId: matchId || null, matchNumber: matchNumber ?? null, text: trimmed, evidence: evidence ?? null };
  await fsp.mkdir(dir, { recursive: true });
  await fsp.appendFile(path.join(dir, "lessons.jsonl"), JSON.stringify(entry) + "\n", "utf8");
  await writeLessonsMd(dir);
  await writeIndex(dir);
  return entry;
}

export async function pruneHistory({ keep = Number(process.env.TFT_HISTORY_KEEP) || 100, dir = HISTORY_DIR } = {}) {
  const all = listMatches(dir);
  const remove = all.slice(0, Math.max(0, all.length - keep));
  for (const m of remove) { try { await fsp.rm(path.join(dir, m.dir), { recursive: true, force: true }); } catch {} }
  if (remove.length) await writeIndex(dir);
  return { kept: Math.min(all.length, keep), removed: remove.length };
}
