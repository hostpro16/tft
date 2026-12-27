// Chuẩn bị data cho ván mới. Trigger: user nói "setup ván mới đi, tôi chuẩn bị vào trận này".
// Usage: node scripts/setup-match.mjs ["ghi chú"]
// Việc làm: dọn ảnh cũ (media GC), dọn lịch sử quá hạn, tạo session + marker data/next-match.json,
// nạp bài học các ván trước, in tóm tắt. App đang chạy tự nhận marker khi bấm F10/F8/F6 (không cần restart).
import fs from "node:fs";
import path from "node:path";
import { prepareNewMatch } from "../src/match-setup.mjs";
import { listMatches, readLessons, HISTORY_DIR } from "../src/history.mjs";
import { KB_DIR } from "../src/config.mjs";
import { log } from "../src/logger.mjs";
import { pruneLearnShots } from "../src/learn-store.mjs";

const note = process.argv.slice(2).join(" ").trim() || null;
let kbPatch = null, kbSet = null, kbSyncedAt = null;
try {
  const meta = JSON.parse(fs.readFileSync(path.join(KB_DIR, "meta.json"), "utf8"));
  kbPatch = meta.patch || null; kbSet = meta.set || null; kbSyncedAt = meta.syncedAt || null;
} catch {}
const r = await prepareNewMatch({ note, kbPatch });
const learnPruned = await pruneLearnShots();
const before = listMatches();
const prev = before.at(-1) || null;
const lessons = readLessons();
log.step("setup", "prepareNewMatch()", "SETUP VÁN MỚI", { matchNumber: r.matchNumber, sessionId: r.sessionId, note, kbPatch, lessonsCount: r.lessonsCount, media: r.mediaGc, historyPruned: r.historyPruned });
console.log(`🆕 Đã setup Ván #${r.matchNumber} — session ${r.sessionId}`);
console.log(`   KB: ${kbSet || "?"} · patch ${kbPatch || "?"} · nạp lúc ${kbSyncedAt ? new Date(kbSyncedAt).toLocaleString("vi-VN") : "?"}${kbSyncedAt && Date.now() - kbSyncedAt > 3600000 ? "  ⚠️ KB cũ hơn 1 giờ — cân nhắc F5 Nạp tri thức" : ""}`);
console.log(`   Ảnh cũ đã dọn: ${r.mediaGc?.deleted || 0} · còn ${r.mediaGc?.keptFiles ?? "?"} ảnh / ${Math.round((r.mediaGc?.keptBytes || 0) / 1024 / 1024 * 10) / 10}MB`);
if (learnPruned.deleted) console.log(`   Ảnh học cũ đã dọn: ${learnPruned.deleted} (còn ${learnPruned.keptMatches} ván học có ảnh / ${learnPruned.keptShots} ảnh)`);
console.log(`   Lịch sử: tổng ${before.length} ván trước · giữ tối đa 100 ván · ${lessons.length} bài học`);
if (prev) {
  const f = prev.final || {};
  console.log(`   Ván trước #${prev.matchNumber}: ${prev.status} · ${prev.stopReason || "-"} · cuối ván ${f.roundId || "-"} lv${f.level ?? "?"} ${f.gold ?? "?"}v ${f.hp ?? "?"}hp`);
}
if (lessons.length) {
  console.log("   Bài học cần nhớ (mới nhất):");
  for (const l of lessons.slice(-8)) console.log(`   - ${l.matchNumber ? `[Ván #${l.matchNumber}] ` : ""}${l.text}`);
} else {
  console.log("   Chưa có bài học nào — sau ván này nhớ ghi: node scripts/history.mjs note \"lỗi/cách sửa\"");
}
if (note) console.log(`   Ghi chú setup: ${note}`);
console.log(`\n✅ Sẵn sàng. File: ${path.join(HISTORY_DIR, "INDEX.md")} · ${HISTORY_DIR}\\LESSONS.md`);
console.log("👉 Anh vào trận, tới thời điểm quan trọng (planning có shop + vàng, augment, carousel…) rồi bấm 🎯 Phân tích / F8. App đang mở tự nhận ván mới, không cần restart.");
