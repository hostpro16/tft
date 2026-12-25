// CLI xem lịch sử ván + ghi bài học cho agent phiên sau.
// Usage:
//   node scripts/history.mjs list
//   node scripts/history.mjs lessons
//   node scripts/history.mjs note "mô tả lỗi / cách sửa" [--match <id>] [--kind <kind>] [--number <n>]
//   node scripts/history.mjs show [latest|<id>]
import fs from "node:fs";
import path from "node:path";
import { HISTORY_DIR, listMatches, readLessons, recordLesson, writeIndex, writeLessonsMd, matchDir, finalizeMatch } from "../src/history.mjs";
import { writeLearnResult } from "../src/learn-store.mjs";

const args = process.argv.slice(2);
const cmd = args[0] || "list";
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

async function main() {
  if (cmd === "list") {
    await writeIndex();
    const matches = listMatches();
    console.log(`Lịch sử ván (${matches.length}) — ${path.join(HISTORY_DIR, "INDEX.md")}`);
    for (const m of matches) {
      const f = m.final || {};
      console.log(`#${m.matchNumber} ${m.id} [${m.status}] ${m.stopReason || "-"} | ${f.roundId || "-"} lv${f.level ?? "?"} ${f.gold ?? "?"}v ${f.hp ?? "?"}hp | lượt=${m.stats?.iterations ?? 0}`);
    }
    return;
  }
  if (cmd === "lessons") {
    const lessons = readLessons();
    console.log(`Bài học (${lessons.length}) — ${path.join(HISTORY_DIR, "LESSONS.md")}`);
    for (const l of lessons) console.log(`[${String(l.ts || "").slice(0, 10)}]${l.matchNumber ? ` Ván #${l.matchNumber}` : ""} ${l.text}${l.evidence ? ` (${typeof l.evidence === "string" ? l.evidence : JSON.stringify(l.evidence)})` : ""}`);
    return;
  }
  if (cmd === "note" || cmd === "lesson") {
    let text = "";
    const parts = [];
    for (let i = 1; i < args.length; i++) {
      if (args[i].startsWith("--")) { i++; continue; }
      parts.push(args[i]);
    }
    text = parts.join(" ").trim();
    if (!text) { console.error('Thiếu nội dung. Ví dụ: node scripts/history.mjs note "Toạ độ shop bị lệch, đã sửa y=872"'); process.exit(1); }
    const matches = listMatches();
    const latest = matches.at(-1) || null;
    const entry = await recordLesson({
      text,
      kind: flag("--kind") || "user-fix",
      matchId: flag("--match") || latest?.id || null,
      matchNumber: flag("--number") != null ? Number(flag("--number")) : latest?.matchNumber ?? null,
      evidence: flag("--evidence") || null,
    });
    console.log(`Đã ghi bài học${entry.matchNumber ? ` cho Ván #${entry.matchNumber}` : ""}: ${entry.text}`);
    return;
  }
  if (cmd === "result") {
    const sessionId = args[1];
    const placement = Number(args[2]);
    if (!sessionId || !Number.isFinite(placement)) { console.error("Usage: history.mjs result <sessionId> <placement> [--lp N]"); process.exit(1); }
    const p = await writeLearnResult(sessionId, { placement, lp: flag("--lp") != null ? Number(flag("--lp")) : null });
    console.log("Đã ghi kết quả học:", p);
    // Also finalize the match record (status finished + index) using the last learn snapshot as final state.
    let finalState = null;
    try {
      const snaps = fs.readFileSync(path.join(matchDir(sessionId, HISTORY_DIR), "learn", "snapshots.jsonl"), "utf8").trim().split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
      const last = [...snaps].reverse().find((s) => s.roundId);
      if (last) finalState = { roundId: last.roundId, stage: last.stage ?? null, level: last.level ?? null, gold: last.gold ?? null, hp: last.hp ?? null, screenType: "learn-end" };
    } catch {}
    const fin = await finalizeMatch({ sessionId, reason: "kết quả học chơi", state: finalState, stats: { placement, lp: flag("--lp") != null ? Number(flag("--lp")) : null, source: "learn" } });
    if (fin) console.log("Đã chốt ván:", fin.id, "hạng", placement, fin.alreadyFinal ? "(đã chốt trước đó)" : "");
    return;
  }
  if (cmd === "show") {
    const which = args[1] || "latest";
    const matches = listMatches();
    const m = which === "latest" ? matches.at(-1) : matches.find((x) => x.id === which || x.dir === which || String(x.matchNumber) === String(which));
    if (!m) { console.error("Không tìm thấy ván:", which); process.exit(1); }
    console.log(JSON.stringify(m, null, 2));
    const ev = path.join(matchDir(m.id, HISTORY_DIR), "events.jsonl");
    if (fs.existsSync(ev)) {
      const lines = fs.readFileSync(ev, "utf8").trim().split(/\r?\n/).filter(Boolean);
      console.log(`\n--- events (last 15 of ${lines.length}) ---`);
      console.log(lines.slice(-15).join("\n"));
    }
    return;
  }
  await writeLessonsMd();
  console.log("Lệnh: list | lessons | note \"...\" | result <sessionId> <placement> [--lp N] | show [latest|<id>]");
}
main().catch((e) => { console.error(e?.message || e); process.exit(1); });
