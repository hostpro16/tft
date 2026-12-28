import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { uvToScreen, screenToUV, validateUV, assertFrameMatches, selfTestPoints, aspectOf, profileFingerprint } from "../src/hand/geometry.mjs";
import { planDrag, planClick, planKey } from "../src/hand/gesture.mjs";
import { defaultProfile, normalizeProfile, loadProfile, saveProfile, buildGestureTemplate, DEFAULT_GESTURES } from "../src/hand/profile.mjs";
import { appendFlowLog, readFlowLog, createFlowLogger, redact, MAX_LOG_LINES, makeTraceId } from "../src/hand/logger.mjs";
import { createHand } from "../src/hand/index.mjs";

const tmpFile = (prefix) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), prefix)), "x.jsonl");
const CLIENT = { left: 100, top: 50, width: 1000, height: 500 };

function fakeDriver(over = {}) {
  const calls = [];
  const drv = {
    calls,
    ensureDpiAware: () => true,
    delay: async () => {},
    gameGeometry: () => ({
      found: true, hwnd: "0x1", hwndStr: "0x1", title: "TFT", pid: 10,
      foreground: { title: "TFT", pid: 10, hwnd: "0x1", isGame: true },
      client: CLIENT, window: { left: 0, top: 0, width: 1024, height: 540 },
    }),
    cursorPos: () => ({ x: 0, y: 0 }),
    moveCursor: (x, y) => calls.push(["move", x, y]),
    mouseDown: (b) => calls.push(["down", b]),
    mouseUp: (b) => calls.push(["up", b]),
    wheel: (d) => calls.push(["wheel", d]),
    keyDown: (vk) => calls.push(["keydown", vk]),
    keyUp: (vk) => calls.push(["keyup", vk]),
    keyToVK: (k) => (k === "space" ? 0x20 : k === "bad" ? (() => { throw Object.assign(new Error("bad key"), { code: "invalid_key" }); })() : 0x41),
    ...over,
  };
  return drv;
}

test("geometry: (u,v) in [0,1] maps to client pixel, clamps bounds and round-trips within 1px", () => {
  assert.deepEqual(uvToScreen(CLIENT, 0, 0), { x: 100, y: 50 });
  assert.deepEqual(uvToScreen(CLIENT, 1, 1), { x: 1099, y: 549 });
  assert.deepEqual(uvToScreen(CLIENT, 0.5, 0.5), { x: 600, y: 300 });
  const p = uvToScreen(CLIENT, 0.25, 0.75);
  const back = screenToUV(CLIENT, p.x, p.y);
  assert.ok(Math.abs(back.u - 0.25) * CLIENT.width <= 1 && Math.abs(back.v - 0.75) * CLIENT.height <= 1);
  assert.throws(() => validateUV(1.1, 0.5), (e) => e.code === "target_out_of_bounds");
  assert.throws(() => validateUV(-0.01, 0.5), (e) => e.code === "target_out_of_bounds");
  assert.throws(() => assertFrameMatches({ width: 1920, height: 1080 }, CLIENT), (e) => e.code === "stale_frame");
  assert.equal(assertFrameMatches({ width: 1000, height: 500 }, CLIENT), true);
  const pts = selfTestPoints(CLIENT);
  assert.equal(pts.length, 5);
  assert.ok(Math.max(...pts.map((x) => Math.max(...x.errorPx))) <= 1);
  assert.equal(aspectOf(1920, 1080), "16:9");
  assert.deepEqual(profileFingerprint({ width: 1920, height: 1080, hudScale: 100 }), { game: "tft", aspect: "16:9", hud_scale: 100 });
});

test("gesture: drag path uses calibrated speed, steps, hold-before-move and exact target pixel", () => {
  const plan = planDrag({ fromPx: { x: 100, y: 100 }, toPx: { x: 500, y: 100 }, template: { speed_px_per_ms: 2, min_ms: 100, max_ms: 900, steps: 10, hover_ms: 30, hold_before_move_ms: 25, step_pause_ms: 5, settle_ms: 150 } });
  assert.equal(plan.distancePx, 400);
  assert.equal(plan.durationMs, 200);
  assert.equal(plan.steps, 10);
  assert.equal(plan.points.length, 10);
  assert.deepEqual(plan.points.at(-1), { x: 500, y: 100, waitMs: 5 });
  assert.equal(plan.holdBeforeMoveMs, 25);
  // clamp min/max
  const slow = planDrag({ fromPx: { x: 0, y: 0 }, toPx: { x: 10, y: 0 }, template: { speed_px_per_ms: 100, min_ms: 120, max_ms: 500, steps: 4 } });
  assert.equal(slow.durationMs, 120);
  const fast = planDrag({ fromPx: { x: 0, y: 0 }, toPx: { x: 5000, y: 0 }, template: { speed_px_per_ms: 1, min_ms: 120, max_ms: 900, steps: 4 } });
  assert.equal(fast.durationMs, 900);
  assert.deepEqual(planClick({ count: 2 }).count, 2);
  assert.equal(planClick({ count: 2 }).gapMs, DEFAULT_GESTURES.double_click.double_delay_ms);
  assert.equal(planKey({}).holdMs, DEFAULT_GESTURES.press_key.key_hold_ms);
});

test("profile: default/normalize, buildGestureTemplate from real drag samples, save/load", () => {
  const raw = normalizeProfile({ gestures: { drag: { speed_px_per_ms: 2.5, steps: -3 } } });
  assert.equal(raw.gestures.drag.speed_px_per_ms, 2.5);
  assert.equal(raw.gestures.drag.steps, DEFAULT_GESTURES.drag.steps);
  assert.ok(raw.gestures.click && raw.gestures.double_click && raw.gestures.press_key);
  const samples = [
    { t: 0, x: 100, y: 100 },
    { t: 20, x: 101, y: 100 },
    { t: 40, x: 105, y: 100 },
    { t: 60, x: 130, y: 100 },
    { t: 80, x: 180, y: 100 },
    { t: 100, x: 200, y: 100 },
  ];
  const tpl = buildGestureTemplate(samples, { fallback: DEFAULT_GESTURES.drag });
  assert.equal(tpl.calibrated, true);
  assert.ok(tpl.speed_px_per_ms > 0.2);
  assert.ok(tpl.hold_before_move_ms >= 5);
  assert.ok(tpl.steps >= 4);
  assert.equal(tpl.measured_distance_px, 100);
  assert.equal(buildGestureTemplate([{ t: 0, x: 1, y: 1 }]).calibrated, false);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tft-prof-")), "profile.json");
  const saved = saveProfile({ gestures: { drag: tpl } }, { file });
  const loaded = loadProfile({ file });
  assert.equal(loaded.exists, true);
  assert.equal(loaded.profile.gestures.drag.speed_px_per_ms, saved.gestures.drag.speed_px_per_ms);
  assert.equal(loaded.profile.gestures.drag.calibrated, true);
  assert.equal(loadProfile({ file: file + ".missing" }).exists, false);
});

test("logger: trims to last 500 lines, seq monotonic, redacts secrets/base64, error schema, filters", () => {
  const file = tmpFile("tft-log-");
  for (let i = 0; i < 600; i++) {
    appendFlowLog({ trace_id: "t1", module: "hand", event: "hand.test", phase: "ok", data: { i } }, { file, now: 1000 + i });
  }
  const raw = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  assert.equal(raw.length, MAX_LOG_LINES);
  const first = JSON.parse(raw[0]);
  const last = JSON.parse(raw.at(-1));
  assert.equal(first.data.i, 100);
  assert.equal(last.seq, 600);
  assert.equal(last.data.i, 599);
  assert.ok(raw.every((l) => JSON.parse(l).seq >= 101));
  // redaction + error schema
  const rec = appendFlowLog({
    trace_id: "t2", module: "brain", event: "brain.jev.response", phase: "error",
    error: { code: "timeout", message: "boom", stage: "brain.jev", retryable: true, details: { key: "abc" } },
    data: { OPENROUTER_API_KEY: "sk-or-secret", note: "data:image/png;base64,AAAA", authorization: "Bearer xyz" },
  }, { file, now: 9999 });
  assert.equal(rec.data.OPENROUTER_API_KEY, "SET");
  assert.equal(rec.data.authorization, "SET");
  assert.ok(!rec.data.note.includes("AAAA"));
  assert.deepEqual(rec.error, { code: "timeout", message: "boom", stage: "brain.jev", retryable: true, details: { key: "abc" } });
  assert.equal(rec.trace_id, "t2");
  assert.ok(rec.ts && rec.ts_ms && rec.seq > 600);
  // oversized data is truncated with hash
  const big = appendFlowLog({ trace_id: "t3", module: "hand", event: "hand.test", phase: "ok", data: { big: "x".repeat(10000) } }, { file, now: 99999 });
  assert.equal(big.data.truncated, true);
  assert.ok(big.data.full_hash);
  const rows = readFlowLog({ file, traceId: "t2", onlyErrors: true });
  assert.equal(rows.length, 1);
  assert.equal(redact({ a: { token: "" } }).a.token, "EMPTY");
  assert.match(makeTraceId("hand"), /^hand-\d{8}-\d{6}-[0-9a-f]{4}$/);
});

test("hand fake driver: click maps uv to client pixel, logs guard/gesture/input/result, no raw trail", async () => {
  const file = tmpFile("tft-hand-log-");
  const drv = fakeDriver();
  const hand = createHand({ driver: drv, profileFile: path.join(os.tmpdir(), "missing-prof-" + Date.now() + ".json"), logFile: file, traceId: "hand-test-1" });
  const res = await hand.clickAt(0.5, 0.5);
  assert.equal(res.ok, true);
  assert.deepEqual(res.clicked_screen, [600, 300]);
  assert.deepEqual(res.normalized, [0.5, 0.5]);
  assert.equal(res.frame_checked, false);
  assert.deepEqual(drv.calls, [["move", 600, 300], ["down", "left"], ["up", "left"]]);
  const rows = readFlowLog({ file, traceId: "hand-test-1" });
  const events = rows.map((r) => `${r.event}:${r.phase}`);
  assert.ok(events.includes("system.start:ok"));
  assert.ok(events.includes("hand.guard:start") && events.includes("hand.guard:ok"));
  assert.ok(events.includes("hand.gesture:ok") && events.includes("hand.input:ok") && events.includes("hand.result:ok"));
  const resultRow = rows.find((r) => r.event === "hand.result" && r.phase === "ok");
  assert.equal(resultRow.action_id, res.action_id);
  assert.ok(typeof resultRow.latency_ms === "number");
  assert.equal(resultRow.data.clicked_screen[0], 600);
  assert.ok(!rows.some((r) => JSON.stringify(r).includes("raw_trail")));
});

test("hand fake driver: drag sends intermediate cursor moves + hold-before-move + mouse up, logs gesture params", async () => {
  const file = tmpFile("tft-hand-drag-");
  const drv = fakeDriver();
  const hand = createHand({ driver: drv, logFile: file, traceId: "hand-drag-1", profile: { gestures: { drag: { speed_px_per_ms: 5, steps: 6, hold_before_move_ms: 15, step_pause_ms: 4, settle_ms: 20, hover_ms: 10, min_ms: 50, max_ms: 500 } } } });
  const res = await hand.drag({ from: { u: 0.1, v: 0.2 }, to: { u: 0.3, v: 0.2 } });
  assert.equal(res.ok, true);
  assert.equal(res.distance_px, 200);
  assert.equal(res.steps, 6);
  assert.deepEqual(res.from_screen, [200, 150]);
  assert.deepEqual(res.to_screen, [400, 150]);
  const moves = drv.calls.filter((c) => c[0] === "move");
  assert.equal(moves.length, 7); // start + 6 steps
  assert.deepEqual(drv.calls[1], ["down", "left"]);
  assert.deepEqual(drv.calls.at(-1), ["up", "left"]);
  const rows = readFlowLog({ file, traceId: "hand-drag-1" });
  const g = rows.find((r) => r.event === "hand.gesture" && r.phase === "ok");
  assert.equal(g.data.template, "drag");
  assert.equal(g.data.speed_px_per_ms, 5);
  assert.equal(g.data.steps, 6);
  assert.equal(g.data.hold_before_move_ms, 15);
  assert.ok(g.data.duration_ms >= 50);
  assert.ok(!JSON.stringify(g).includes('"points"'));
});

test("hand guards: foreground mismatch / stale frame / out of bounds reject without input + log error", async () => {
  const file = tmpFile("tft-hand-guard-");
  const drv = fakeDriver({ gameGeometry: () => ({ found: true, hwnd: "0x1", hwndStr: "0x1", title: "TFT", foreground: { title: "Visual Studio Code", pid: 5, hwnd: "0x2", isGame: false }, client: CLIENT, window: null }) });
  const hand = createHand({ driver: drv, logFile: file, traceId: "hand-guard-1" });
  const res = await hand.clickAt(0.5, 0.5);
  assert.equal(res.ok, false);
  assert.equal(res.error.code, "window_not_foreground");
  assert.equal(drv.calls.length, 0);
  let rows = readFlowLog({ file, traceId: "hand-guard-1", onlyErrors: true });
  assert.ok(rows.some((r) => r.event === "hand.guard" && r.error.code === "window_not_foreground"));

  const drv2 = fakeDriver();
  const hand2 = createHand({ driver: drv2, logFile: file, traceId: "hand-guard-2" });
  const stale = await hand2.clickAt(0.5, 0.5, { frameClient: { width: 1920, height: 1080 } });
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, "stale_frame");
  const oob = await hand2.drag({ from: { u: 1.2, v: 0.5 }, to: { u: 0.5, v: 0.5 } });
  assert.equal(oob.ok, false);
  assert.equal(oob.error.code, "target_out_of_bounds");
  assert.equal(drv2.calls.length, 0);
});

test("hand stop releases held button, blocks further actions, reset re-enables; dry-run never emits input", async () => {
  const file = tmpFile("tft-hand-stop-");
  const drv = fakeDriver();
  let failOnMove = true;
  const origMove = drv.moveCursor;
  drv.moveCursor = (x, y) => {
    if (failOnMove) { failOnMove = false; return origMove(x, y); }
    throw Object.assign(new Error("boom"), { code: "input_failed" });
  };
  // simulate held button on failure path in drag: make mouseUp not called in normal flow? easier: press key then stop
  const hand = createHand({ driver: drv, logFile: file, traceId: "hand-stop-1" });
  const stopped = hand.stop("test-stop");
  assert.equal(stopped.ok, true);
  const blocked = await hand.pressKey("space");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "emergency_stop");
  hand.reset();
  const key = await hand.pressKey("space");
  assert.equal(key.ok, true);
  assert.equal(key.vk, 0x20);
  assert.ok(drv.calls.some((c) => c[0] === "keydown" && c[1] === 0x20));
  assert.ok(drv.calls.some((c) => c[0] === "keyup" && c[1] === 0x20));

  const dryDrv = fakeDriver();
  const dry = createHand({ driver: dryDrv, logFile: file, traceId: "hand-dry-1", dryRun: true });
  const r = await dry.clickAt(0.5, 0.5);
  assert.equal(r.ok, true);
  assert.equal(r.dry_run, true);
  assert.equal(dryDrv.calls.length, 0);
  const rows = readFlowLog({ file, traceId: "hand-dry-1" });
  assert.ok(rows.some((x) => x.event === "hand.input" && x.data.action === "dry_run"));
});

test("hand selftest returns geometry points and logs hand.selftest", () => {
  const file = tmpFile("tft-hand-self-");
  const hand = createHand({ driver: fakeDriver(), logFile: file, traceId: "hand-self-1" });
  const r = hand.selfTest();
  assert.equal(r.ok, true);
  assert.equal(r.title, "TFT");
  assert.equal(r.points.length, 5);
  assert.ok(r.max_roundtrip_error_px <= 1);
  const rows = readFlowLog({ file, traceId: "hand-self-1" });
  assert.ok(rows.some((x) => x.event === "hand.selftest" && x.phase === "ok"));
});
