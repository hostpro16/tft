// Prevent screenshots from filling the disk forever ("chống đầy ảnh vô hạn").
// Keeps the newest images under both a total file-count cap and a total byte cap; also deletes old images.
import fs from "node:fs/promises";
import path from "node:path";

export const IMAGE_RE = /\.(?:jpe?g|png|webp)$/i;
export const DEFAULT_LIMITS = Object.freeze({ maxFiles: 300, maxBytes: 200 * 1024 * 1024, maxAgeMs: 7 * 24 * 3600 * 1000 });

export function limitsFromEnv(env = process.env) {
  const maxFiles = Math.max(10, Number(env.TFT_MEDIA_MAX_FILES) || DEFAULT_LIMITS.maxFiles);
  const maxMb = Math.max(1, Number(env.TFT_MEDIA_MAX_MB) || DEFAULT_LIMITS.maxBytes / (1024 * 1024));
  const ageDays = Math.max(1, Number(env.TFT_MEDIA_MAX_AGE_DAYS) || DEFAULT_LIMITS.maxAgeMs / (24 * 3600 * 1000));
  return { maxFiles, maxBytes: Math.round(maxMb * 1024 * 1024), maxAgeMs: Math.round(ageDays * 24 * 3600 * 1000) };
}

/** Pure: given image file entries, return paths that should be deleted (oldest first policy). */
export function selectExpiredImages(entries, { maxFiles = DEFAULT_LIMITS.maxFiles, maxBytes = DEFAULT_LIMITS.maxBytes, maxAgeMs = DEFAULT_LIMITS.maxAgeMs, now = Date.now(), keep = new Set() } = {}) {
  const list = (entries || []).filter((e) => e && e.path && !keep.has(e.path)).slice().sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0)); // newest first
  const expired = new Set();
  const tooOld = (e) => maxAgeMs > 0 && now - (e.mtimeMs || 0) > maxAgeMs;
  let count = 0;
  let bytes = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (tooOld(e)) { expired.add(e.path); continue; }
    count += 1;
    bytes += e.size || 0;
    if (count > maxFiles) expired.add(e.path);
  }
  // bytes cap: walk oldest → newest among survivors and drop until within budget
  let keptBytes = list.reduce((s, e) => s + (expired.has(e.path) ? 0 : e.size || 0), 0);
  for (let i = list.length - 1; i >= 0 && keptBytes > maxBytes; i--) {
    const e = list[i];
    if (expired.has(e.path)) continue;
    expired.add(e.path);
    keptBytes -= e.size || 0;
  }
  return [...expired];
}

export async function listImages(rootDir) {
  const out = [];
  async function walk(dir) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) await walk(full);
      else if (ent.isFile() && IMAGE_RE.test(ent.name)) {
        try { const st = await fs.stat(full); out.push({ path: full, size: st.size, mtimeMs: st.mtimeMs }); } catch {}
      }
    }
  }
  await walk(rootDir);
  return out;
}

/** Scan rootDir (data/sessions) and delete oldest images until under limits. Never throws. */
export async function runMediaGc(rootDir, limits = limitsFromEnv(), { now = Date.now(), keep = new Set(), log = null } = {}) {
  const empty = { scanned: 0, deleted: 0, freedBytes: 0, keptFiles: 0, keptBytes: 0, limits };
  try {
    if (!rootDir) return empty;
    const entries = await listImages(rootDir);
    if (!entries.length) return empty;
    const del = selectExpiredImages(entries, { ...limits, now, keep });
    const delSet = new Set(del);
    let freedBytes = 0;
    let deleted = 0;
    for (const e of entries) {
      if (!delSet.has(e.path)) continue;
      try { await fs.unlink(e.path); freedBytes += e.size || 0; deleted += 1; } catch {}
    }
    const kept = entries.filter((e) => !delSet.has(e.path));
    const res = { scanned: entries.length, deleted, freedBytes, keptFiles: kept.length, keptBytes: kept.reduce((s, e) => s + (e.size || 0), 0), limits };
    if (deleted && log) log.info("runMediaGc()", `đã dọn ${deleted} ảnh cũ (${Math.round(freedBytes / 1024)}KB) — còn ${res.keptFiles} ảnh / ${Math.round(res.keptBytes / 1024 / 1024 * 10) / 10}MB`, { rootDir, ...res });
    return res;
  } catch (e) {
    return { ...empty, error: String(e?.message || e) };
  }
}
