// Learn-mode storage: bundle under data/history/<id>/learn (kept with match history, not GC'd with sessions).
import fs from "node:fs/promises";
import path from "node:path";
import { HISTORY_DIR, matchDir } from "./history.mjs";
import { IMAGE_RE } from "./media-gc.mjs";

export function learnDirFor(sessionId, dir = HISTORY_DIR) {
  return path.join(matchDir(sessionId, dir), "learn");
}

export async function ensureLearnDir(sessionId, meta = {}, dir = HISTORY_DIR) {
  const ldir = learnDirFor(sessionId, dir);
  await fs.mkdir(path.join(ldir, "shots"), { recursive: true });
  const file = path.join(ldir, "meta.json");
  let prev = {};
  try { prev = JSON.parse(await fs.readFile(file, "utf8")); } catch {}
  const next = { ...prev, sessionId, ...meta };
  await fs.writeFile(file, JSON.stringify(next, null, 2), "utf8");
  return ldir;
}

/** Chained async writer for learn JSONL files (never throws to the recorder loop). */
export function createLearnWriter(sessionId, dir = HISTORY_DIR) {
  const ldir = learnDirFor(sessionId, dir);
  const shotsDir = path.join(ldir, "shots");
  let chain = Promise.resolve();
  const queue = (fn) => {
    chain = chain.then(fn).catch(() => {});
    return chain;
  };
  return {
    dir: ldir,
    shotsDir,
    appendInput(ev) {
      return queue(() => fs.mkdir(ldir, { recursive: true }).then(() => fs.appendFile(path.join(ldir, "inputs.jsonl"), JSON.stringify(ev) + "\n", "utf8")));
    },
    appendSnapshot(s) {
      return queue(() => fs.mkdir(ldir, { recursive: true }).then(() => fs.appendFile(path.join(ldir, "snapshots.jsonl"), JSON.stringify(s) + "\n", "utf8")));
    },
    appendShot(meta) {
      return queue(() => fs.mkdir(shotsDir, { recursive: true }).then(() => fs.appendFile(path.join(shotsDir, "index.jsonl"), JSON.stringify(meta) + "\n", "utf8")));
    },
    writeSummary(obj) {
      return queue(() => fs.mkdir(ldir, { recursive: true }).then(() => fs.writeFile(path.join(ldir, "summary.json"), JSON.stringify(obj, null, 2), "utf8")));
    },
    flush() {
      return chain;
    },
  };
}

/** Keep shots only for the newest N learned matches; cap shots per match (oldest deleted). */
export async function pruneLearnShots({ historyDir = HISTORY_DIR, keepMatches = Number(process.env.TFT_LEARN_KEEP_SHOT_MATCHES) || 10, maxShotsPerMatch = Number(process.env.TFT_LEARN_MAX_SHOTS) || 300 } = {}) {
  let entries = [];
  try { entries = await fs.readdir(historyDir, { withFileTypes: true }); } catch { return { deleted: 0, keptMatches: 0, keptShots: 0 }; }
  const learned = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const ldir = path.join(historyDir, e.name, "learn");
    const shotsDir = path.join(ldir, "shots");
    try {
      const st = await fs.stat(shotsDir);
      let startedAt = st.mtimeMs;
      try {
        const meta = JSON.parse(await fs.readFile(path.join(ldir, "meta.json"), "utf8"));
        if (meta.startedAt) startedAt = Number(meta.startedAt) || startedAt;
      } catch {}
      learned.push({ id: e.name, shotsDir, startedAt });
    } catch {}
  }
  learned.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)); // newest first
  let deleted = 0;
  let keptShots = 0;
  let keptMatches = 0;
  for (let mi = 0; mi < learned.length; mi++) {
    const m = learned[mi];
    let files = [];
    try { files = (await fs.readdir(m.shotsDir)).filter((f) => IMAGE_RE.test(f)); } catch {}
    const withTime = await Promise.all(files.map(async (f) => {
      const p = path.join(m.shotsDir, f);
      try { const st = await fs.stat(p); return { p, mtimeMs: st.mtimeMs }; } catch { return null; }
    }));
    const list = withTime.filter(Boolean).sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
    const keep = mi < keepMatches ? Math.max(0, maxShotsPerMatch) : 0;
    const drop = Math.max(0, list.length - keep);
    for (let i = 0; i < drop; i++) {
      try { await fs.unlink(list[i].p); deleted += 1; } catch {}
    }
    keptShots += list.length - drop;
    if (mi < keepMatches) keptMatches += 1;
  }
  return { deleted, keptMatches, keptShots };
}

export async function writeLearnResult(sessionId, result = {}, dir = HISTORY_DIR) {
  const ldir = learnDirFor(sessionId, dir);
  await fs.mkdir(ldir, { recursive: true });
  const p = path.join(ldir, "result.json");
  await fs.writeFile(p, JSON.stringify({ ...result, recordedAt: result.recordedAt || new Date().toISOString() }, null, 2), "utf8");
  return p;
}
