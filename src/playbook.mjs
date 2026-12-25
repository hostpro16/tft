// Playbook: structured lessons learned from top-placed manual matches, consumed by auto-play & advisor.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";
import { log } from "./logger.mjs";

export const PLAYBOOK_DIR = process.env.TFT_PLAYBOOK_DIR || path.join(ROOT, "data", "playbook");
let cache = { key: null, value: null };

const roundKey = (rid) => {
  const m = String(rid || "").match(/^(\d+)-(\d+)$/);
  return m ? Number(m[1]) * 10 + Number(m[2]) : null;
};
const validRound = (v) => /^\d+-\d+$/.test(String(v || ""));

function validComp(c) {
  if (!c || typeof c !== "object") return false;
  if (c.levelRounds != null) {
    if (typeof c.levelRounds !== "object" || Array.isArray(c.levelRounds)) return false;
    for (const [lv, rid] of Object.entries(c.levelRounds)) {
      if (!(Number(lv) >= 1 && Number(lv) <= 10) || !validRound(rid)) return false;
    }
  }
  if (c.roll != null) {
    if (!c.roll || !(Number(c.roll.level) >= 1 && Number(c.roll.level) <= 10)) return false;
    if (c.roll.fromRound && !validRound(c.roll.fromRound)) return false;
    if (c.roll.floorGold != null && !Number.isFinite(Number(c.roll.floorGold))) return false;
  }
  if (c.itemOrder != null) {
    if (typeof c.itemOrder !== "object" || Array.isArray(c.itemOrder)) return false;
    for (const arr of Object.values(c.itemOrder)) {
      if (!Array.isArray(arr) || !arr.every((x) => typeof x === "string")) return false;
    }
  }
  if (c.augments != null && (!Array.isArray(c.augments) || !c.augments.every((x) => typeof x === "string"))) return false;
  return true;
}

/** Load data/playbook/index.json (cached by mtime). Never throws; invalid/disabled/wrong patch -> {enabled:false}. */
export function loadPlaybook({ dir = PLAYBOOK_DIR, kbPatch = null } = {}) {
  if (process.env.TFT_PLAYBOOK === "0") return { enabled: false, comps: {}, patch: null, reason: "TFT_PLAYBOOK=0" };
  const file = path.join(dir, "index.json");
  let mtime = 0;
  try { mtime = fs.statSync(file).mtimeMs; } catch { return { enabled: false, comps: {}, patch: null, reason: "missing" }; }
  const key = file + ":" + mtime + ":" + (kbPatch || "");
  if (cache.key === key) return cache.value;
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {
    log.warn("playbook()", "index.json lỗi JSON — bỏ qua playbook: " + (e?.message || e));
    return { enabled: false, comps: {}, patch: null, reason: "invalid-json" };
  }
  if (!raw || typeof raw !== "object" || !raw.comps || typeof raw.comps !== "object") {
    return { enabled: false, comps: {}, patch: null, reason: "invalid-shape" };
  }
  const patch = raw.patch || null;
  if (kbPatch && patch && patch !== kbPatch) {
    log.warn("playbook()", "playbook patch " + patch + " khác KB " + kbPatch + " — bỏ qua (không áp dụng)", { file });
    return { enabled: false, comps: {}, patch, reason: "patch-mismatch" };
  }
  const comps = {};
  for (const [id, c] of Object.entries(raw.comps)) {
    if (validComp(c)) comps[id] = c;
    else log.warn("playbook()", "bỏ qua comp playbook không hợp lệ: " + id);
  }
  const value = { enabled: Object.keys(comps).length > 0, comps, patch, updatedAt: raw.updatedAt || null, file };
  cache = { key, value };
  return value;
}

export function playbookFor(playbook, compId) {
  if (!playbook || !playbook.enabled || compId == null) return null;
  return playbook.comps?.[String(compId)] || null;
}

/** Target level for this round from the comp's levelRounds (latest entry whose round <= current round), or null. */
export function playbookBenchmarkLevel(playbook, compId, roundId) {
  const pb = playbookFor(playbook, compId);
  const lr = pb?.levelRounds;
  if (!lr || !Object.keys(lr).length) return null;
  const cur = roundKey(roundId);
  if (cur == null) return null;
  let best = null;
  for (const [lv, rid] of Object.entries(lr)) {
    const rk = roundKey(rid);
    if (rk == null || rk > cur) continue;
    if (!best || rk > best.rk || (rk === best.rk && Number(lv) > best.level)) best = { rk, level: Number(lv) };
  }
  return best ? best.level : null;
}

export function playbookRollRule(playbook, compId) {
  const pb = playbookFor(playbook, compId);
  const r = pb?.roll;
  if (!r) return null;
  return { level: Number(r.level), fromRound: r.fromRound || "1-1", floorGold: r.floorGold != null ? Number(r.floorGold) : 10 };
}
