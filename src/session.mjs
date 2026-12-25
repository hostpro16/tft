// Per-game session memory (in-memory object + persisted JSON in data/sessions).
import fs from "node:fs/promises";
import path from "node:path";
import { SESSIONS_DIR } from "./config.mjs";

export function newSession(now = Date.now()) {
  return {
    id: `g${now}`,
    startedAt: now,
    opencodeSessionId: null,
    lobby: {},
    ownedAugments: [],
    chosenCompId: null,
    lastScoutAt: 0,
    history: [],
    lastAdvice: null,
  };
}

export async function saveSession(session, dir = SESSIONS_DIR) {
  if (!session?.id) return null;
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${session.id}.json`);
  await fs.writeFile(file, JSON.stringify(session, null, 1));
  return file;
}

/** Remove session folders/files older than maxAgeDays (keeps disk tidy). */
export async function pruneOldSessions(dir = SESSIONS_DIR, maxAgeDays = 5) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const cutoff = Date.now() - maxAgeDays * 24 * 3600 * 1000;
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      const st = await fs.stat(p);
      if (st.mtimeMs < cutoff) await fs.rm(p, { recursive: true, force: true });
    } catch {}
  }
}
