// Calibrate the drag gesture template from a real user drag inside the TFT window.
// Usage: node scripts/hand-calibrate.mjs [--seconds 15] [--profile path] [--log path]
// Instructions: run command → switch to TFT (borderless windowed) → drag a unit/item normally once → done.
import { gameGeometry, cursorPos, isLeftButtonDown, delay } from "../src/hand/win32.mjs";
import { TFT_WINDOW_RE } from "../src/capture-plan.mjs";
import { loadProfile, saveProfile, buildGestureTemplate, DEFAULT_PROFILE_PATH, DEFAULT_GESTURES } from "../src/hand/profile.mjs";
import { createFlowLogger, makeTraceId, DEFAULT_FLOW_LOG } from "../src/hand/logger.mjs";
import { aspectOf } from "../src/hand/geometry.mjs";

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : def;
};
const seconds = Math.max(3, Number(flag("--seconds", 15)) || 15);
const profileFile = flag("--profile", DEFAULT_PROFILE_PATH);
const logFile = flag("--log", DEFAULT_FLOW_LOG);
const traceId = makeTraceId("calib");
const logger = createFlowLogger({ file: logFile, traceId, module: "hand" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const t0 = Date.now();
  logger.start("hand.calibrate", { seconds, profile_file: profileFile, note: "drag a unit/item once inside TFT" });
  console.log(`🎯 Calibration bắt đầu — còn ${seconds}s.`);
  console.log("👉 Chuyển sang cửa sổ TFT (borderless windowed), kéo thả 1 thao tác thật (vd kéo 1 tướng/vật phẩm) rồi thả chuột.");
  let recording = false;
  let samples = [];
  let dragStart = 0;
  let dragGeo = null;
  let lastLog = Date.now();
  while (Date.now() - t0 < seconds * 1000) {
    const g = gameGeometry(TFT_WINDOW_RE);
    const fg = g.found && g.foreground?.isGame;
    const down = isLeftButtonDown();
    if (fg && !recording) {
      if (down) {
        const p = cursorPos();
        const inside = g.client && p.x >= g.client.left && p.x < g.client.left + g.client.width && p.y >= g.client.top && p.y < g.client.top + g.client.height;
        if (inside) {
          recording = true;
          dragStart = Date.now();
          dragGeo = g;
          samples = [{ t: 0, x: p.x, y: p.y }];
          logger.ok("hand.calibrate.record_start", { client: g.client, start_px: [p.x, p.y], title: g.title });
          console.log("● Đang ghi mẫu kéo… thả chuột để kết thúc.");
        }
      }
    } else if (recording) {
      const p = cursorPos();
      const t = Date.now() - dragStart;
      samples.push({ t, x: p.x, y: p.y });
      if (!down) {
        recording = false;
        break;
      }
      if (Date.now() - lastLog > 1000) {
        lastLog = Date.now();
        logger.ok("hand.calibrate.sampling", { samples: samples.length, elapsed_ms: t });
      }
    }
    await delay(8);
  }
  if (recording) {
    logger.warn("hand.calibrate.timeout_recording", { samples: samples.length });
    recording = false;
  }
  if (samples.length < 3) {
    const err = new Error("Không ghi được mẫu kéo nào trong game (cần giữ TFT foreground và kéo chuột trong vùng game)");
    err.code = "calibrate_no_samples";
    logger.error("hand.calibrate", err, { latency_ms: Date.now() - t0, data: { samples: samples.length, seconds } });
    console.error("❌ " + err.message);
    process.exitCode = 1;
    return;
  }
  const current = loadProfile({ file: profileFile });
  const baseDrag = current.profile.gestures?.drag || DEFAULT_GESTURES.drag;
  const template = buildGestureTemplate(samples, { fallback: baseDrag });
  template.calibrated = true;
  template.source = "calibration";
  template.recorded_at = new Date().toISOString();
  const next = {
    ...current.profile,
    fingerprint: { ...current.profile.fingerprint, aspect: dragGeo?.client ? aspectOf(dragGeo.client.width, dragGeo.client.height) : current.profile.fingerprint.aspect },
    gestures: { ...current.profile.gestures, drag: template },
  };
  const saved = saveProfile(next, { file: profileFile });
  const summary = {
    profile_file: profileFile,
    speed_px_per_ms: saved.gestures.drag.speed_px_per_ms,
    steps: saved.gestures.drag.steps,
    hold_before_move_ms: saved.gestures.drag.hold_before_move_ms,
    step_pause_ms: saved.gestures.drag.step_pause_ms,
    settle_ms: saved.gestures.drag.settle_ms,
    measured_distance_px: template.measured_distance_px,
    measured_move_ms: template.measured_move_ms,
    samples: samples.length,
  };
  logger.ok("hand.calibrate", { ...summary, duration_ms: Date.now() - t0 }, { latency_ms: Date.now() - t0 });
  console.log("✅ Đã lưu profile kéo-thả:");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((e) => {
  logger.error("hand.calibrate", e);
  console.error("❌ Calibration lỗi:", e?.message || e);
  process.exitCode = 1;
});
