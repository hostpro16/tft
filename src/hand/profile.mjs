// Calibration profile for the hand layer (brain_eye_hand hand/docs/ARCHITECTURE.md §4-5).
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../config.mjs";
import { profileFingerprint } from "./geometry.mjs";

export const PROFILE_SCHEMA = 1;
export const DEFAULT_PROFILE_PATH = process.env.TFT_HAND_PROFILE || path.join(ROOT, "data", "hand", "profile.json");

export const DEFAULT_GESTURES = Object.freeze({
  click: Object.freeze({ hover_ms: 40, hold_ms: 35, settle_ms: 120 }),
  right_click: Object.freeze({ hover_ms: 40, hold_ms: 35, settle_ms: 120 }),
  double_click: Object.freeze({ hover_ms: 40, hold_ms: 35, double_delay_ms: 110, settle_ms: 200 }),
  drag: Object.freeze({ speed_px_per_ms: 1.8, min_ms: 120, max_ms: 900, steps: 8, hover_ms: 40, hold_before_move_ms: 20, step_pause_ms: 8, settle_ms: 180 }),
  press_key: Object.freeze({ key_hold_ms: 35, settle_ms: 60 }),
});

export function defaultProfile({ width = 2560, height = 1440, hudScale = 100 } = {}) {
  return {
    schema: PROFILE_SCHEMA,
    updated_at: new Date().toISOString(),
    fingerprint: profileFingerprint({ game: "tft", width, height, hudScale }),
    gestures: JSON.parse(JSON.stringify(DEFAULT_GESTURES)),
    elements: {},
  };
}

function finitePositive(v, fallback) {
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Validate + fill defaults; never throws — returns normalized profile. */
export function normalizeProfile(raw) {
  const base = defaultProfile();
  if (!raw || typeof raw !== "object") return base;
  const out = {
    schema: PROFILE_SCHEMA,
    updated_at: raw.updated_at || base.updated_at,
    fingerprint: { ...base.fingerprint, ...(raw.fingerprint || {}) },
    gestures: {},
    elements: raw.elements && typeof raw.elements === "object" ? raw.elements : {},
  };
  for (const [name, def] of Object.entries(DEFAULT_GESTURES)) {
    const src = raw.gestures?.[name] || {};
    const g = { ...def };
    for (const [k, v] of Object.entries(src)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) g[k] = v;
      else if (k === "calibrated" && typeof v === "boolean") g[k] = v;
    }
    for (const k of ["speed_px_per_ms", "steps", "min_ms", "max_ms"]) {
      if (k in def) g[k] = finitePositive(g[k], def[k]);
    }
    out.gestures[name] = g;
  }
  return out;
}

export function loadProfile({ file = DEFAULT_PROFILE_PATH } = {}) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return { profile: normalizeProfile(raw), exists: true, file };
  } catch {
    return { profile: defaultProfile(), exists: false, file };
  }
}

export function saveProfile(profile, { file = DEFAULT_PROFILE_PATH } = {}) {
  const normalized = normalizeProfile(profile);
  normalized.updated_at = new Date().toISOString();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(normalized, null, 2) + "\n", "utf8");
  return normalized;
}

/**
 * Derive a drag gesture template from raw pointer samples captured during a real user drag.
 * samples: [{ t: ms, x: screenPx, y: screenPx }] (must include at least 2 points).
 */
export function buildGestureTemplate(samples = [], { fallback = DEFAULT_GESTURES.drag } = {}) {
  const pts = (samples || []).filter((s) => s && Number.isFinite(s.t) && Number.isFinite(s.x) && Number.isFinite(s.y));
  if (pts.length < 2) return { ...fallback, calibrated: false };
  const first = pts[0];
  const last = pts[pts.length - 1];
  let firstMoveIdx = -1;
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i].x - first.x, pts[i].y - first.y) >= 3) {
      firstMoveIdx = i;
      break;
    }
  }
  const holdBeforeMove = firstMoveIdx > 0 ? Math.max(5, Math.round(pts[firstMoveIdx].t - first.t)) : Math.round(fallback.hold_before_move_ms || 20);
  let dist = 0;
  let stepMoves = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    dist += d;
    if (d >= 2) stepMoves++;
  }
  const moveStart = firstMoveIdx > 0 ? pts[firstMoveIdx - 1].t : first.t;
  const moveMs = Math.max(16, last.t - moveStart);
  let speed = dist > 0 ? dist / moveMs : fallback.speed_px_per_ms;
  speed = Math.max(0.2, Math.min(20, speed));
  const stepPause = stepMoves > 0 ? Math.max(1, Math.min(50, Math.round(moveMs / Math.max(1, stepMoves)))) : fallback.step_pause_ms;
  return {
    ...fallback,
    speed_px_per_ms: Math.round(speed * 100) / 100,
    steps: Math.max(4, Math.min(30, stepMoves || fallback.steps)),
    hold_before_move_ms: holdBeforeMove,
    step_pause_ms: stepPause,
    calibrated: true,
    samples: pts.length,
    measured_distance_px: Math.round(dist),
    measured_move_ms: moveMs,
  };
}
