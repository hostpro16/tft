// Pure gesture planning (no Win32): turns a calibrated gesture template + pixel points into a timed path.
import { DEFAULT_GESTURES } from "./profile.mjs";

/**
 * Plan a drag path between two screen pixels.
 * Duration is derived from distance / speed_px_per_ms (clamped), then split over `steps` intermediate moves.
 */
export function planDrag({ fromPx, toPx, template = DEFAULT_GESTURES.drag }) {
  const tpl = { ...DEFAULT_GESTURES.drag, ...(template || {}) };
  const dx = toPx.x - fromPx.x;
  const dy = toPx.y - fromPx.y;
  const distancePx = Math.round(Math.hypot(dx, dy) * 100) / 100;
  const speed = Math.max(0.1, Number(tpl.speed_px_per_ms) || DEFAULT_GESTURES.drag.speed_px_per_ms);
  const minMs = Math.max(16, Number(tpl.min_ms) || 120);
  const maxMs = Math.max(minMs, Number(tpl.max_ms) || 900);
  const durationMs = Math.round(Math.max(minMs, Math.min(maxMs, distancePx / speed)));
  const steps = Math.max(1, Math.round(Number(tpl.steps) || 8));
  const stepPauseMs = Math.max(1, Math.round(Number(tpl.step_pause_ms) || 8));
  const points = [];
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(fromPx.x + (dx * i) / steps);
    const y = Math.round(fromPx.y + (dy * i) / steps);
    points.push({ x, y, waitMs: stepPauseMs });
  }
  // Ensure exact target pixel at the end.
  if (points.length) points[points.length - 1] = { ...points[points.length - 1], x: Math.round(toPx.x), y: Math.round(toPx.y) };
  return {
    fromPx: { x: Math.round(fromPx.x), y: Math.round(fromPx.y) },
    toPx: { x: Math.round(toPx.x), y: Math.round(toPx.y) },
    distancePx,
    speed_px_per_ms: speed,
    durationMs,
    steps,
    points,
    hoverMs: Math.max(0, Number(tpl.hover_ms) || 0),
    holdBeforeMoveMs: Math.max(0, Number(tpl.hold_before_move_ms) || 0),
    stepPauseMs,
    settleMs: Math.max(0, Number(tpl.settle_ms) || 0),
  };
}

/** Plan a click (count=1 or 2) with calibrated hover/hold/settle timings. */
export function planClick({ count = 1, template = DEFAULT_GESTURES.click, doubleTemplate = DEFAULT_GESTURES.double_click } = {}) {
  if (count >= 2) {
    const t = { ...DEFAULT_GESTURES.double_click, ...doubleTemplate };
    return { count: 2, hoverMs: t.hover_ms, holdMs: t.hold_ms, gapMs: t.double_delay_ms, settleMs: t.settle_ms };
  }
  const t = { ...DEFAULT_GESTURES.click, ...template };
  return { count: 1, hoverMs: t.hover_ms, holdMs: t.hold_ms, gapMs: 0, settleMs: t.settle_ms };
}

/** Plan a key tap (key_hold_ms + settle_ms). */
export function planKey({ template = DEFAULT_GESTURES.press_key, holdMs = null } = {}) {
  const t = { ...DEFAULT_GESTURES.press_key, ...template };
  return { holdMs: holdMs != null ? Math.max(5, holdMs) : t.key_hold_ms, settleMs: t.settle_ms };
}
