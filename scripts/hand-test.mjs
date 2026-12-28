// CLI for the new hand layer: inspect geometry, self-test, click/drag/key or read its flow log.
// Usage:
//   node scripts/hand-test.mjs info
//   node scripts/hand-test.mjs selftest
//   node scripts/hand-test.mjs click 0.5 0.5 [--dry]
//   node scripts/hand-test.mjs drag 0.30 0.85 0.42 0.72 [--dry]
//   node scripts/hand-test.mjs key space [--dry]
//   node scripts/hand-test.mjs log [--errors] [--lines 40]
import { createHand } from "../src/hand/index.mjs";
import { readFlowLog, DEFAULT_FLOW_LOG } from "../src/hand/logger.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const flag = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : def;
};
const pos = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--") && ["--lines", "--log", "--profile"].includes(args[i - 1])));
const cmd = pos[0] || "info";
const num = (s) => Number(s);

async function main() {
  if (cmd === "log") {
    const rows = readFlowLog({
      file: flag("--log", DEFAULT_FLOW_LOG),
      limit: Math.max(1, Math.min(500, Number(flag("--lines", 40)) || 40)),
      onlyErrors: flags.has("--errors"),
    });
    for (const r of rows) console.log(JSON.stringify(r));
    return;
  }
  const hand = createHand({
    dryRun: flags.has("--dry"),
    logFile: flag("--log", DEFAULT_FLOW_LOG),
    profileFile: flag("--profile", undefined),
  });
  if (cmd === "info") {
    const g = hand.getGeometry();
    const out = {
      trace_id: hand.traceId,
      log_file: hand.logFile,
      dry_run: hand.dryRun,
      profile: { fingerprint: hand.profile.fingerprint, drag: hand.profile.gestures.drag },
      geometry: g,
      cursor: hand.getCursor(),
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  if (cmd === "selftest") {
    console.log(JSON.stringify(hand.selfTest(), null, 2));
    return;
  }
  let res;
  if (cmd === "click" || cmd === "right") {
    const [u, v] = [num(pos[1]), num(pos[2])];
    res = cmd === "right" ? await hand.rightClickAt(u, v) : await hand.clickAt(u, v);
  } else if (cmd === "drag") {
    const [u1, v1, u2, v2] = [num(pos[1]), num(pos[2]), num(pos[3]), num(pos[4])];
    res = await hand.drag({ from: { u: u1, v: v1 }, to: { u: u2, v: v2 } });
  } else if (cmd === "key") {
    res = await hand.pressKey(pos[1]);
  } else {
    console.error("Lệnh không hỗ trợ:", cmd, "— dùng: info | selftest | click | right | drag | key | log");
    process.exitCode = 2;
    return;
  }
  console.log(JSON.stringify(res, null, 2));
  if (res?.ok === false) process.exitCode = 1;
}

main().catch((e) => {
  console.error("❌ hand-test lỗi:", e?.message || e);
  process.exitCode = 1;
});
