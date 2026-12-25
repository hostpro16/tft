// "Setup ván mới": agent runs scripts/setup-match.mjs when the user says
// "setup ván mới đi, tôi chuẩn bị vào trận này".
// It prepares data for the next game and drops a marker; the running app consumes
// the marker on the next F10/auto/analyze/F6 (no restart needed).
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ROOT, SESSIONS_DIR } from "./config.mjs";
import { HISTORY_DIR, nextMatchNumber, readLessons, pruneHistory, writeIndex } from "./history.mjs";
import { runMediaGc } from "./media-gc.mjs";

export const NEXT_MATCH_FILE = path.join(ROOT, "data", "next-match.json");

export async function prepareNewMatch({ sessionsDir = SESSIONS_DIR, historyDir = HISTORY_DIR, nextFile = NEXT_MATCH_FILE, requestedAt = Date.now(), note = null, kbPatch = null } = {}) {
  const sessionId = `g${requestedAt}`;
  const matchNumber = nextMatchNumber(historyDir);
  const media = await runMediaGc(sessionsDir);
  const pruned = await pruneHistory({ dir: historyDir });
  const lessons = readLessons(historyDir);
  const session = { id: sessionId, startedAt: requestedAt, opencodeSessionId: null, lobby: {}, ownedAugments: [], chosenCompId: null, lastScoutAt: 0, history: [], lastAdvice: null };
  await fsp.mkdir(sessionsDir, { recursive: true });
  await fsp.writeFile(path.join(sessionsDir, `${sessionId}.json`), JSON.stringify(session, null, 1), "utf8");
  const marker = {
    sessionId, matchNumber, requestedAt, note: note || null, kbPatch,
    createdAt: new Date().toISOString(),
    mediaGc: media ? { deleted: media.deleted, keptFiles: media.keptFiles, keptBytes: media.keptBytes } : null,
    historyPruned: pruned, lessonsCount: lessons.length,
  };
  await fsp.mkdir(path.dirname(nextFile), { recursive: true });
  await fsp.writeFile(nextFile, JSON.stringify(marker, null, 2), "utf8");
  await writeIndex(historyDir).catch(() => {});
  return { ...marker, lessons };
}

export function readPreparedMatch(nextFile = NEXT_MATCH_FILE) {
  try {
    if (!fs.existsSync(nextFile)) return null;
    const p = JSON.parse(fs.readFileSync(nextFile, "utf8"));
    return p && p.sessionId ? p : null;
  } catch { return null; }
}

/** Read + delete the marker (the app consumes it exactly once). */
export function consumePreparedMatch(nextFile = NEXT_MATCH_FILE) {
  const p = readPreparedMatch(nextFile);
  if (!p) return null;
  try { fs.unlinkSync(nextFile); } catch {}
  return p;
}
