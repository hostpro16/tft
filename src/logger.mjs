// Structured file logger: every step & function logs its entry/result/error to data/logs/app.log
// Line format: `2026-12-25 15:02:11.234 | ERROR | [step 3/6 parseScreen()] message | {json context}`
// Disabled under node:test unless TFT_LOG=1 (tests stay quiet).
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";

export const LOG_DIR = process.env.TFT_LOG_DIR || path.join(ROOT, "data", "logs");
export const LOG_FILE = path.join(LOG_DIR, "app.log");
const QUIET = !!process.env.NODE_TEST_CONTEXT && process.env.TFT_LOG !== "1";

function ts() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function safeStringify(data) {
  const seen = new WeakSet();
  return JSON.stringify(data, (_k, v) => {
    if (typeof v === "bigint") return v.toString();
    if (typeof v === "object" && v !== null) {
      if (seen.has(v)) return "[Circular]";
      seen.add(v);
    }
    return v;
  });
}

function fmtData(data) {
  if (data === undefined || data === null) return "";
  try {
    const s = typeof data === "string" ? data : safeStringify(data);
    return " | " + (s.length > 1800 ? s.slice(0, 1800) + "…" : s);
  } catch {
    return " | " + String(data);
  }
}

function write(level, scope, msg, data) {
  const line = `${ts()} | ${level.padEnd(5)} | ${scope} | ${msg}${fmtData(data)}`;
  if (!QUIET) {
    try {
      fs.mkdirSync(LOG_DIR, { recursive: true });
      fs.appendFileSync(LOG_FILE, line + "\n");
    } catch {}
    if (level === "ERROR") console.error(line);
    else console.log(line);
  }
}

function stackOf(err, lines = 7) {
  const e = err instanceof Error ? err : new Error(String(err));
  return (e.stack || `${e.name}: ${e.message}`).split("\n").slice(0, lines).join(" ⏎ ").replace(/\s+/g, " ").trim();
}

function fixMsgData(msg, data) {
  // Allow log.ok(scope, fn, {data}) style too: non-string msg means it is the data object.
  if (typeof msg !== "string") return ["", msg];
  return [msg, data];
}

export const log = {
  file: LOG_FILE,
  /** Generic info with function name as scope, e.g. log.info("loadKb()", "loaded", {...}) */
  info(scope, msg, data) {
    const [m, d] = fixMsgData(msg, data);
    write("INFO", scope, m, d);
  },
  warn(scope, msg, data) {
    const [m, d] = fixMsgData(msg, data);
    write("WARN", scope, m, d);
  },
  /** Step entry/notice: step = "step 2/6 capture", fn = "captureToFile()" */
  step(step, fn, msg = "start", data) {
    const [m, d] = fixMsgData(msg, data);
    write("STEP", `[${step}] ${fn}`, m, d);
  },
  ok(step, fn, msg = "ok", data) {
    const [m, d] = fixMsgData(msg, data);
    write("OK", `[${step}] ${fn}`, m, d);
  },
  /** Failure with exact location (step + function) and stack */
  fail(step, fn, err, data) {
    const e = err instanceof Error ? err : new Error(String(err));
    write("ERROR", `[${step}] ${fn}`, `${e.name}: ${e.message}`, data);
    write("ERROR", `[${step}] ${fn}`, `at ${stackOf(e)}`);
  },
  startup(label) {
    write("INFO", "app", `=== ${label} ===`, { pid: process.pid, node: process.versions.node, electron: process.versions.electron || null });
  },
};

/** Wrap an async step: logs entry, result, and failure with exact step/function; rethrows. */
export async function traced(step, fn, data, fnToRun) {
  const t0 = Date.now();
  log.step(step, fn, "start", data);
  try {
    const res = await fnToRun();
    log.ok(step, fn, `done ${Date.now() - t0}ms`);
    return res;
  } catch (e) {
    log.fail(step, fn, e, { ...data, ms: Date.now() - t0 });
    throw e;
  }
}
