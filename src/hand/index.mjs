// Hand layer for TFT — Windows input executor with client-area (u,v) contract, guards, calibrated gestures and JSONL logging.
// Follows brain_eye_hand hand/ARCHITECTURE.md + docs/LOGGING.md. No screen capture, no vision, no game decisions here.
import * as realDriver from "./win32.mjs";
import { TFT_WINDOW_RE } from "../capture-plan.mjs";
import { validateUV, validateClient, uvToScreen, assertFrameMatches, selfTestPoints, aspectOf } from "./geometry.mjs";
import { DEFAULT_PROFILE_PATH, loadProfile, normalizeProfile, defaultProfile } from "./profile.mjs";
import { planClick, planDrag, planKey } from "./gesture.mjs";
import { createFlowLogger, DEFAULT_FLOW_LOG, makeTraceId } from "./logger.mjs";

export const HAND_VERSION = "1.0.0";
export const GAME_RE = TFT_WINDOW_RE;

function handError(code, message, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.details = details;
  return err;
}

const nowMs = () => Date.now();

/**
 * Create a hand instance.
 * @param {object} opts
 * @param {RegExp} [opts.gameRe] window title regex for the game
 * @param {string} [opts.profileFile] profile JSON path
 * @param {boolean} [opts.dryRun] validate + log only, no real input
 * @param {string} [opts.logFile] flow JSONL path (default data/logs/hand-flow.jsonl)
 * @param {string} [opts.traceId]
 * @param {object} [opts.driver] injectable Win32 driver (for tests)
 * @param {number} [opts.now] clock function (for tests)
 */
export function createHand(opts = {}) {
  const gameRe = opts.gameRe || GAME_RE;
  const driver = opts.driver || realDriver;
  const dryRun = !!opts.dryRun;
  const now = opts.now || nowMs;
  const logFile = opts.logFile || DEFAULT_FLOW_LOG;
  const traceId = opts.traceId || makeTraceId("hand");
  const logger = createFlowLogger({ file: logFile, traceId, module: "hand" });
  const loaded = opts.profile ? { profile: normalizeProfile(opts.profile), exists: true, file: "(injected)" } : loadProfile({ file: opts.profileFile || DEFAULT_PROFILE_PATH });
  const profile = loaded.profile;
  const held = { buttons: new Set(), keys: new Set() };
  let stopped = false;
  let actionSeq = 0;
  let lastGeometry = null;

  try {
    driver.ensureDpiAware?.();
  } catch {}

  logger.ok("system.start", {
    hand_version: HAND_VERSION,
    dry_run: dryRun,
    trace_id: traceId,
    log_file: logFile,
    profile_file: loaded.file,
    profile_exists: loaded.exists,
    profile_fingerprint: profile.fingerprint,
    gestures: Object.fromEntries(Object.entries(profile.gestures).map(([k, v]) => [k, { speed_px_per_ms: v.speed_px_per_ms, steps: v.steps, hold_before_move_ms: v.hold_before_move_ms, settle_ms: v.settle_ms }])),
  });

  const nextActionId = () => `act-${String(++actionSeq).padStart(4, "0")}`;

  function releaseHeld(stage = "hand.stop") {
    const releasedButtons = [...held.buttons];
    const releasedKeys = [...held.keys];
    for (const b of releasedButtons) {
      try { driver.mouseUp(b); } catch {}
    }
    for (const k of releasedKeys) {
      try { driver.keyUp(k); } catch {}
    }
    held.buttons.clear();
    held.keys.clear();
    return { releasedButtons, releasedKeys, stage };
  }

  /** Guard all preconditions before emitting input. Logs hand.guard start/ok/error. */
  function guard({ actionId, action, uvs = [], frameClient = null, requireForeground = true }) {
    const t0 = now();
    const g = driver.gameGeometry(gameRe);
    lastGeometry = g;
    const checks = {
      found: !!g.found,
      foreground: !requireForeground || !!(g.found && g.foreground?.isGame),
      client_valid: false,
      in_bounds: true,
      frame_matches: false,
      not_stopped: !stopped,
      dry_run: dryRun,
    };
    logger.start("hand.guard", { action: action.tool, action_id: actionId, checks: { ...checks }, foreground_title: g.foreground?.title || "", require_foreground: requireForeground }, { action_id: actionId });
    try {
      if (stopped) throw handError("emergency_stop", "Hand đang dừng khẩn cấp — bỏ qua thao tác");
      if (!g.found) throw handError("window_not_found", "Không tìm thấy cửa sổ game TFT", { gameRe: String(gameRe) });
      if (requireForeground && !g.foreground?.isGame) {
        throw handError("window_not_foreground", "Cửa sổ game không ở foreground", { expected_hwnd: g.hwndStr, foreground: g.foreground });
      }
      validateClient(g.client);
      checks.client_valid = true;
      for (const [u, v] of uvs) validateUV(u, v);
      if (frameClient) {
        try { assertFrameMatches(frameClient, g.client); checks.frame_matches = true; } catch (e) { checks.frame_matches = false; throw e; }
      } else {
        checks.frame_matches = true; // no frame expectation supplied
      }
      logger.ok("hand.guard", {
        action: action.tool,
        checks,
        client: g.client,
        hwnd: g.hwndStr,
        title: g.title,
        foreground_title: g.foreground?.title || "",
        latency_ms: now() - t0,
      }, { action_id: actionId, latency_ms: now() - t0 });
      return g;
    } catch (e) {
      logger.error("hand.guard", { code: e.code || "guard_failed", message: e.message, stage: "hand.guard", retryable: false, details: { ...(e.details || {}), checks } }, { action_id: actionId, latency_ms: now() - t0 });
      throw e;
    }
  }

  function logProfileUse(actionId, tool, g) {
    const aspect = g.client ? aspectOf(g.client.width, g.client.height) : null;
    const aspectOk = !profile.fingerprint?.aspect || !aspect || profile.fingerprint.aspect === aspect;
    logger.ok("hand.profile", {
      action: tool,
      profile_file: loaded.file,
      profile_exists: loaded.exists,
      fingerprint: profile.fingerprint,
      current_aspect: aspect,
      aspect_ok: aspectOk,
      gestures: { click: profile.gestures.click, drag: profile.gestures.drag },
    }, { action_id: actionId });
    if (!aspectOk) logger.warn("hand.profile", { action: tool, reason: "aspect_mismatch", expected: profile.fingerprint.aspect, actual: aspect }, { action_id: actionId });
  }

  function finish(actionId, tool, ok, startedAt, data = {}) {
    const latency = now() - startedAt;
    if (ok) logger.ok("hand.result", { tool, ...data, duration_ms: latency, dry_run: dryRun }, { action_id: actionId, latency_ms: latency });
    return { ok: true, action_id: actionId, dry_run: dryRun, duration_ms: latency, ...data };
  }

  function fail(actionId, tool, startedAt, err) {
    const latency = now() - startedAt;
    const code = err?.code || "input_failed";
    logger.error("hand.result", { code, message: err?.message || String(err), stage: `hand.${tool}`, retryable: !!err?.retryable, details: err?.details || {} }, { action_id: actionId, latency_ms: latency });
    return { ok: false, action_id: actionId, error: { code, message: err?.message || String(err), stage: `hand.${tool}` }, duration_ms: latency, dry_run: dryRun };
  }

  async function moveTo(u, v, { frameClient = null } = {}) {
    const actionId = nextActionId();
    const tool = "move_to";
    const startedAt = now();
    try {
      validateUV(u, v);
      const g = guard({ actionId, action: { tool }, uvs: [[u, v]], frameClient });
      const p = uvToScreen(g.client, u, v);
      logger.ok("hand.gesture", { template: "move", from_norm: [u, v], to_screen: [p.x, p.y], settle_ms: profile.gestures.click.settle_ms }, { action_id: actionId });
      if (!dryRun) {
        driver.moveCursor(p.x, p.y);
        await driver.delay(profile.gestures.click.settle_ms);
      }
      logger.ok("hand.input", { action: "move", screen: [p.x, p.y], dry_run: dryRun }, { action_id: actionId });
      return finish(actionId, tool, true, startedAt, { normalized: [u, v], clicked_screen: [p.x, p.y], client: g.client, frame_checked: !!frameClient });
    } catch (e) {
      return fail(actionId, tool, startedAt, e);
    }
  }

  async function clickAt(u, v, { button = "left", count = 1, holdMs = null, frameClient = null } = {}) {
    const actionId = nextActionId();
    const tool = button === "right" ? "right_click_at" : "click_at";
    const startedAt = now();
    try {
      validateUV(u, v);
      const g = guard({ actionId, action: { tool }, uvs: [[u, v]], frameClient });
      logProfileUse(actionId, tool, g);
      const p = uvToScreen(g.client, u, v);
      const tpl = count >= 2 ? undefined : button === "right" ? profile.gestures.right_click : profile.gestures.click;
      const plan = planClick({ count, template: tpl, doubleTemplate: profile.gestures.double_click });
      const holdMsEff = holdMs != null ? Math.max(5, Number(holdMs) || 0) : plan.holdMs;
      logger.ok("hand.gesture", {
        template: count >= 2 ? "double_click" : button === "right" ? "right_click" : "click",
        from_norm: [u, v],
        to_screen: [p.x, p.y],
        button,
        count,
        hover_ms: plan.hoverMs,
        hold_ms: holdMsEff,
        gap_ms: plan.gapMs,
        settle_ms: plan.settleMs,
      }, { action_id: actionId });
      if (!dryRun) {
        driver.moveCursor(p.x, p.y);
        await driver.delay(plan.hoverMs);
        for (let i = 0; i < plan.count; i++) {
          held.buttons.add(button);
          driver.mouseDown(button);
          await driver.delay(holdMsEff);
          driver.mouseUp(button);
          held.buttons.delete(button);
          if (i + 1 < plan.count) await driver.delay(plan.gapMs);
        }
        logger.ok("hand.input", { action: count >= 2 ? "double_click" : button === "right" ? "right_down_up" : "left_down_up", screen: [p.x, p.y], count: plan.count, hold_ms: holdMsEff }, { action_id: actionId });
        await driver.delay(plan.settleMs);
      } else {
        logger.ok("hand.input", { action: "dry_run", screen: [p.x, p.y], count: plan.count }, { action_id: actionId });
      }
      return finish(actionId, tool, true, startedAt, { normalized: [u, v], clicked_screen: [p.x, p.y], client: g.client, frame_checked: !!frameClient, count: plan.count });
    } catch (e) {
      releaseHeld("hand.clickAt.error");
      return fail(actionId, tool, startedAt, e);
    }
  }

  async function drag({ from, to, button = "left", template = null, frameClient = null } = {}) {
    const u1 = from?.u, v1 = from?.v, u2 = to?.u, v2 = to?.v;
    const actionId = nextActionId();
    const tool = "drag";
    const startedAt = now();
    try {
      validateUV(u1, v1);
      validateUV(u2, v2);
      const g = guard({ actionId, action: { tool }, uvs: [[u1, v1], [u2, v2]], frameClient });
      logProfileUse(actionId, tool, g);
      const fromPx = uvToScreen(g.client, u1, v1);
      const toPx = uvToScreen(g.client, u2, v2);
      const tpl = { ...profile.gestures.drag, ...(template || {}) };
      const plan = planDrag({ fromPx, toPx, template: tpl });
      logger.ok("hand.gesture", {
        template: "drag",
        from_norm: [u1, v1],
        to_norm: [u2, v2],
        from_screen: [plan.fromPx.x, plan.fromPx.y],
        to_screen: [plan.toPx.x, plan.toPx.y],
        distance_px: plan.distancePx,
        speed_px_per_ms: plan.speed_px_per_ms,
        duration_ms: plan.durationMs,
        steps: plan.steps,
        hover_ms: plan.hoverMs,
        hold_before_move_ms: plan.holdBeforeMoveMs,
        step_pause_ms: plan.stepPauseMs,
        settle_ms: plan.settleMs,
        button,
      }, { action_id: actionId });
      if (!dryRun) {
        driver.moveCursor(plan.fromPx.x, plan.fromPx.y);
        await driver.delay(plan.hoverMs);
        held.buttons.add(button);
        driver.mouseDown(button);
        await driver.delay(plan.holdBeforeMoveMs);
        for (const pt of plan.points) {
          driver.moveCursor(pt.x, pt.y);
          await driver.delay(pt.waitMs);
        }
        driver.mouseUp(button);
        held.buttons.delete(button);
        logger.ok("hand.input", { action: "drag", button, from_screen: [plan.fromPx.x, plan.fromPx.y], to_screen: [plan.toPx.x, plan.toPx.y], steps: plan.steps, hold_before_move_ms: plan.holdBeforeMoveMs, step_pause_ms: plan.stepPauseMs }, { action_id: actionId });
        await driver.delay(plan.settleMs);
      } else {
        logger.ok("hand.input", { action: "dry_run_drag", from_screen: [plan.fromPx.x, plan.fromPx.y], to_screen: [plan.toPx.x, plan.toPx.y] }, { action_id: actionId });
      }
      return finish(actionId, tool, true, startedAt, {
        normalized: [u1, v1, u2, v2],
        from_screen: [plan.fromPx.x, plan.fromPx.y],
        to_screen: [plan.toPx.x, plan.toPx.y],
        clicked_screen: [plan.toPx.x, plan.toPx.y],
        client: g.client,
        frame_checked: !!frameClient,
        distance_px: plan.distancePx,
        steps: plan.steps,
      });
    } catch (e) {
      releaseHeld("hand.drag.error");
      return fail(actionId, tool, startedAt, e);
    }
  }

  async function pressKey(key, { holdMs = null, frameClient = null } = {}) {
    const actionId = nextActionId();
    const tool = "press_key";
    const startedAt = now();
    try {
      const vk = driver.keyToVK(key);
      const g = guard({ actionId, action: { tool }, uvs: [], frameClient });
      const plan = planKey({ template: profile.gestures.press_key, holdMs });
      logger.ok("hand.gesture", { template: "press_key", key, vk, hold_ms: plan.holdMs, settle_ms: plan.settleMs }, { action_id: actionId });
      if (!dryRun) {
        held.keys.add(vk);
        driver.keyDown(vk);
        await driver.delay(plan.holdMs);
        driver.keyUp(vk);
        held.keys.delete(vk);
        logger.ok("hand.input", { action: "key_down_up", key, vk, hold_ms: plan.holdMs }, { action_id: actionId });
        await driver.delay(plan.settleMs);
      } else {
        logger.ok("hand.input", { action: "dry_run_key", key, vk }, { action_id: actionId });
      }
      return finish(actionId, tool, true, startedAt, { key, vk, client: g.client, frame_checked: !!frameClient });
    } catch (e) {
      releaseHeld("hand.pressKey.error");
      return fail(actionId, tool, startedAt, e);
    }
  }

  async function scroll(delta, { at = null, frameClient = null } = {}) {
    const actionId = nextActionId();
    const tool = "scroll";
    const startedAt = now();
    try {
      const uvs = at ? [[at.u, at.v]] : [];
      if (at) validateUV(at.u, at.v);
      const g = guard({ actionId, action: { tool }, uvs, frameClient });
      let p = null;
      if (at) p = uvToScreen(g.client, at.u, at.v);
      logger.ok("hand.gesture", { template: "scroll", delta, at_norm: at ? [at.u, at.v] : null, to_screen: p ? [p.x, p.y] : null, settle_ms: 120 }, { action_id: actionId });
      if (!dryRun) {
        if (p) {
          driver.moveCursor(p.x, p.y);
          await driver.delay(profile.gestures.click.hover_ms);
        }
        driver.wheel(delta);
        logger.ok("hand.input", { action: "wheel", delta, screen: p ? [p.x, p.y] : null }, { action_id: actionId });
        await driver.delay(120);
      } else {
        logger.ok("hand.input", { action: "dry_run_wheel", delta }, { action_id: actionId });
      }
      return finish(actionId, tool, true, startedAt, { delta, normalized: at ? [at.u, at.v] : null, clicked_screen: p ? [p.x, p.y] : null, client: g.client, frame_checked: !!frameClient });
    } catch (e) {
      return fail(actionId, tool, startedAt, e);
    }
  }

  /** Emergency stop: release any held mouse buttons / keys and block further actions until reset(). */
  function stop(reason = "manual") {
    stopped = true;
    const released = releaseHeld("hand.stop");
    logger.ok("hand.stop", { reason, released_buttons: released.releasedButtons, released_keys: released.releasedKeys, dry_run: dryRun });
    return { ok: true, stopped, released_buttons: released.releasedButtons, released_keys: released.releasedKeys };
  }

  function reset() {
    stopped = false;
    logger.ok("hand.reset", {});
    return { ok: true };
  }

  /** Geometry snapshot + self-test of (u,v) <-> pixel contract for the current game client rect. */
  function selfTest() {
    const t0 = now();
    const actionId = nextActionId();
    const g = driver.gameGeometry(gameRe);
    lastGeometry = g;
    if (!g.found) {
      const err = handError("window_not_found", "Không tìm thấy cửa sổ game TFT để self-test");
      logger.error("hand.selftest", err, { action_id: actionId });
      throw err;
    }
    const points = selfTestPoints(g.client);
    const maxErrPx = Math.max(...points.map((p) => Math.max(...p.errorPx)));
    logger.ok("hand.selftest", {
      action_id: actionId,
      client: g.client,
      hwnd: g.hwndStr,
      title: g.title,
      foreground: !!g.foreground?.isGame,
      points: points.map((p) => ({ u: p.u, v: p.v, pixel: p.pixel })),
      max_roundtrip_error_px: Math.round(maxErrPx * 100) / 100,
      latency_ms: now() - t0,
    }, { action_id: actionId, latency_ms: now() - t0 });
    return { ok: true, client: g.client, title: g.title, hwnd: g.hwndStr, foreground: !!g.foreground?.isGame, points, max_roundtrip_error_px: maxErrPx, action_id: actionId };
  }

  return {
    version: HAND_VERSION,
    traceId,
    logFile,
    profile,
    dryRun,
    getGeometry: () => driver.gameGeometry(gameRe),
    getCursor: () => (driver.cursorPos ? driver.cursorPos() : null),
    getHeld: () => ({ buttons: [...held.buttons], keys: [...held.keys] }),
    isStopped: () => stopped,
    clickAt,
    rightClickAt: (u, v, o = {}) => clickAt(u, v, { ...o, button: "right" }),
    moveTo,
    drag,
    pressKey,
    scroll,
    stop,
    reset,
    selfTest,
    logger,
  };
}

export default createHand;
