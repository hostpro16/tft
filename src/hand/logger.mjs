// Hand flow logger — JSON Lines, schema follows brain_eye_hand docs/LOGGING.md.
// - One shared file, max 500 last lines (trimmed atomically under a lock file).
// - Every line: ts, ts_ms, seq, trace_id, module, event, phase, frame_id/action_id, latency_ms, error, data.
// - Never logs secrets / base64 images / raw mouse pixel trails.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT } from "../config.mjs";

export const MAX_LOG_LINES = 500;
export const MAX_DATA_BYTES = 8192;
export const DEFAULT_FLOW_LOG = process.env.TFT_HAND_LOG || path.join(ROOT, "data", "logs", "hand-flow.jsonl");

const SECRET_KEY_RE = /authorization|api[_-]?key|token|secret|password|passwd|cookie/i;
const DATA_URL_RE = /data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/gi;

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {}
  }
}

/** Deep-copy value with secret fields redacted and base64 image data removed. */
export function redact(value, seen = new WeakSet()) {
  if (value == null || typeof value !== "object") {
    if (typeof value === "string") return value.replace(DATA_URL_RE, "data:image/<redacted>");
    return value;
  }
  if (seen.has(value)) return "<circular>";
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => redact(v, seen));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(k)) out[k] = v === "SET" || v === "EMPTY" ? v : v ? "SET" : "EMPTY";
    else out[k] = redact(v, seen);
  }
  return out;
}

function limitData(data) {
  const safe = redact(data ?? {});
  let json;
  try {
    json = JSON.stringify(safe);
  } catch {
    json = JSON.stringify({ error: "data_not_serializable" });
  }
  if (Buffer.byteLength(json, "utf8") <= MAX_DATA_BYTES) return safe;
  const hash = crypto.createHash("sha256").update(json).digest("hex").slice(0, 16);
  return { truncated: true, full_hash: hash, preview: json.slice(0, 2000) };
}

function lockPathFor(file) {
  return `${file}.lock`;
}

function acquireLock(file, timeoutMs = 2500) {
  const lock = lockPathFor(file);
  const start = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(lock, "wx");
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      return true;
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
      try {
        const st = fs.statSync(lock);
        if (Date.now() - st.mtimeMs > 10000) fs.unlinkSync(lock);
      } catch {}
      if (Date.now() - start > timeoutMs) return false;
      sleepSync(10);
    }
  }
}

function releaseLock(file) {
  try {
    fs.unlinkSync(lockPathFor(file));
  } catch {}
}

function readLines(file) {
  try {
    return fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim());
  } catch {
    return [];
  }
}

/** Append a flow log entry; trims file to MAX_LOG_LINES (last lines) atomically. Returns the written record. */
export function appendFlowLog(input = {}, { file = DEFAULT_FLOW_LOG, now = Date.now(), } = {}) {
  const {
    trace_id = "run-unknown",
    module = "hand",
    event = "hand.event",
    phase = "ok",
    frame_id = null,
    action_id = null,
    latency_ms = null,
    error = null,
    data = {},
  } = input;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const locked = acquireLock(file);
  try {
    const lines = readLines(file);
    let seq = 0;
    if (lines.length) {
      try {
        seq = Number(JSON.parse(lines[lines.length - 1]).seq) || 0;
      } catch {
        seq = lines.length;
      }
    }
    const rec = {
      ts: new Date(now).toISOString(),
      ts_ms: now,
      seq: seq + 1,
      trace_id,
      module,
      event,
      phase,
      frame_id,
      action_id,
      latency_ms,
      error: error
        ? redact({
            code: error.code || "unknown_error",
            message: String(error.message || error),
            stage: error.stage || event,
            retryable: !!error.retryable,
            details: error.details || {},
          })
        : null,
      data: limitData(data),
    };
    const one = JSON.stringify(rec);
    lines.push(one);
    const kept = lines.length > MAX_LOG_LINES ? lines.slice(-MAX_LOG_LINES) : lines;
    const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, kept.join("\n") + "\n", "utf8");
    fs.renameSync(tmp, file);
    return rec;
  } finally {
    if (locked) releaseLock(file);
  }
}

export function makeTraceId(prefix = "hand") {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${prefix}-${stamp}-${crypto.randomBytes(2).toString("hex")}`;
}

/** Create a logger bound to one trace + module; every call writes one JSONL line immediately. */
export function createFlowLogger({ file = DEFAULT_FLOW_LOG, traceId = makeTraceId(), module = "hand" } = {}) {
  const log = (event, phase, data = {}, extra = {}) => {
    try {
      return appendFlowLog({ trace_id: traceId, module, event, phase, data, ...extra }, { file });
    } catch {
      return null;
    }
  };
  return {
    file,
    traceId,
    event: log,
    ok: (event, data, extra) => log(event, "ok", data, extra),
    start: (event, data, extra) => log(event, "start", data, extra),
    warn: (event, data, extra) => log(event, "warn", data, extra),
    error: (event, err, extra = {}) => {
      const { data, ...rest } = extra;
      return log(event, "error", data || {}, {
        ...rest,
        error: {
          code: err?.code || "error",
          message: err?.message || String(err),
          stage: err?.stage || event,
          retryable: !!err?.retryable,
          details: err?.details || {},
        },
      });
    },
  };
}

/** Read last N lines of flow log as parsed objects (for debugging). */
export function readFlowLog({ file = DEFAULT_FLOW_LOG, limit = 500, traceId = null, onlyErrors = false } = {}) {
  let lines = readLines(file);
  if (lines.length > limit) lines = lines.slice(-limit);
  const out = [];
  for (const l of lines) {
    try {
      const o = JSON.parse(l);
      if (traceId && o.trace_id !== traceId) continue;
      if (onlyErrors && !(o.phase === "error" || o.error)) continue;
      out.push(o);
    } catch {}
  }
  return out;
}
