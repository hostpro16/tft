// OpenCode bridge: the advisor's "thinking source" is the local OpenCode CLI (no API key needed).
// Runs `opencode run --format json ...` and collects text parts / sessionID / errors.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "./logger.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, "..");

export function resolveOpenCodeBin() {
  const candidates = [
    process.env.TFT_OPENCODE_BIN,
    process.env.APPDATA ? path.join(process.env.APPDATA, "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe") : null,
    "opencode",
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === "opencode" || fs.existsSync(c)) return c;
  }
  return "opencode";
}

/**
 * @param {{model?: string, sessionId?: string|null, files?: string[], prompt: string, cwd?: string, timeoutMs?: number, title?: string}} opts
 * @returns {Promise<{ok: boolean, text: string, sessionId: string|null, error: string|null, ms: number}>}
 */
export function runOpenCode(opts) {
  const {
    model = "opencode/deepseek-v4.1-flash-free",
    sessionId = null,
    files = [],
    prompt,
    cwd = PROJECT_ROOT,
    timeoutMs = 120000,
    title = null,
    archived = false,
    signal = null,
  } = opts || {};
  return new Promise((resolve) => {
    const started = Date.now();
    if (signal?.aborted) {
      resolve({ ok: false, text: "", sessionId, error: "cancelled", cancelled: true, ms: 0 });
      return;
    }
    const args = ["run", "--format", "json", "--model", model];
    if (sessionId) args.push("--session", sessionId);
    else {
      if (title) args.push("--title", title);
      if (archived) args.push("--archived");
    }
    for (const f of files) args.push("--file", f);
    args.push(prompt);

    log.info("runOpenCode()", "spawn", { model, sessionId, files: files.length, promptChars: prompt.length, timeoutMs });
    let child;
    try {
      // stdin MUST be ignored: the opencode CLI blocks forever if stdin is an open pipe.
      child = spawn(resolveOpenCodeBin(), args, { cwd, windowsHide: true, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      log.fail("runOpenCode", "runOpenCode()", e, { model });
      resolve({ ok: false, text: "", sessionId: null, error: String(e?.message || e), ms: Date.now() - started });
      return;
    }

    let out = "";
    let err = "";
    let done = false;
    let onAbort = null;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      resolve(res);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      log.fail("runOpenCode", "runOpenCode()", new Error(`timeout ${timeoutMs}ms`), { model, sessionId: collected.sessionId });
      finish({ ok: false, text: collected.text, sessionId: collected.sessionId, error: `timeout ${timeoutMs}ms`, ms: Date.now() - started });
    }, timeoutMs);

    const collected = { text: "", sessionId: sessionId || null, error: null };

    onAbort = () => {
      try {
        child.kill();
      } catch {}
      log.warn("runOpenCode()", "cancelled by user", { model, sessionId: collected.sessionId });
      finish({ ok: false, text: collected.text, sessionId: collected.sessionId, error: "cancelled", cancelled: true, ms: Date.now() - started });
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    const handleLine = (line) => {
      const s = line.trim();
      if (!s || s[0] !== "{") return;
      let j;
      try {
        j = JSON.parse(s);
      } catch {
        return;
      }
      if (j.sessionID && !collected.sessionId) collected.sessionId = j.sessionID;
      if (j.type === "text" && j.part?.text) collected.text += (collected.text ? "\n" : "") + j.part.text;
      else if (j.type === "error") {
        const e = j.error || {};
        collected.error = [e.message || e.type || "opencode error", e.status ? `(${e.status})` : ""].filter(Boolean).join(" ");
        log.warn("runOpenCode()", "openCode event error", { model, error: collected.error });
      }
    };

    child.stdout?.on("data", (buf) => {
      out += buf.toString("utf8");
      let idx;
      while ((idx = out.indexOf("\n")) !== -1) {
        const line = out.slice(0, idx);
        out = out.slice(idx + 1);
        handleLine(line);
      }
    });
    child.stderr?.on("data", (buf) => {
      err += buf.toString("utf8");
    });
    child.on("error", (e) => {
      finish({ ok: false, text: collected.text, sessionId: collected.sessionId, error: String(e?.message || e), ms: Date.now() - started });
    });
    child.on("close", (code) => {
      if (out.trim()) handleLine(out);
      const ok = code === 0 && !collected.error;
      const error = ok ? null : collected.error || err.trim().slice(-300) || `exit ${code}`;
      const res = { ok, text: collected.text.trim(), sessionId: collected.sessionId, error, ms: Date.now() - started };
      if (ok) log.info("runOpenCode()", `closed ok in ${res.ms}ms`, { model, sessionId: res.sessionId, chars: res.text.length, tokens: collected.tokens || undefined });
      else log.warn("runOpenCode()", "closed with error", { model, code, error });
      finish(res);
    });
  });
}

/** Extract the first JSON object/array from a model reply (handles ```json fences and prose around it). */
export function extractJson(text) {
  if (!text) return null;
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {}
  for (let start = 0; start < t.length; start++) {
    const ch = t[start];
    if (ch !== "{" && ch !== "[") continue;
    const end = findMatching(t, start);
    if (end === -1) continue;
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {}
  }
  return null;
}

function findMatching(s, start) {
  const open = s[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
