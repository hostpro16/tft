// Jev Decisions API client (OpenRouter) — follows brain_eye_hand brain/docs/ARCHITECTURE.md §3.
// Jev is a DECISION model: input typed state + questions (Choice/Noul/Score/Box), output typed answers.
// Never logs API key or raw Authorization header.
import { createFlowLogger, DEFAULT_FLOW_LOG, makeTraceId } from "../hand/logger.mjs";

export const JEV_DEFAULT_MODEL = process.env.JEV_MODEL || process.env.OPENROUTER_DECISION_MODEL || "typesafe/jev-1.16";
export const JEV_DEFAULT_ENDPOINT = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, "") + "/decisions";
export const JEV_TIMEOUT_MS = Number(process.env.JEV_TIMEOUT_MS || 15000);

const VALID_QUESTION_TYPES = new Set(["choice", "noul", "score", "box"]);

function jevError(code, message, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.details = details;
  return err;
}

/** Validate questions shape before sending (pure). */
export function validateQuestions(questions) {
  const errors = [];
  if (!questions || typeof questions !== "object" || Array.isArray(questions)) return { ok: false, errors: ["questions must be an object map"] };
  const entries = Object.entries(questions);
  if (!entries.length) errors.push("at least one question required");
  for (const [key, q] of entries) {
    if (!q || typeof q !== "object") { errors.push(`${key}: must be object`); continue; }
    const type = String(q.type || "").toLowerCase();
    if (!VALID_QUESTION_TYPES.has(type)) { errors.push(`${key}: invalid type "${q.type}"`); continue; }
    if (typeof q.instructions !== "string" || !q.instructions.trim()) errors.push(`${key}: instructions required`);
    if (type === "choice") {
      if (!q.criteria || typeof q.criteria !== "object" || Array.isArray(q.criteria) || !Object.keys(q.criteria).length) errors.push(`${key}: choice requires criteria map with options`);
    } else if (type === "noul") {
      if (!q.criteria || typeof q.criteria !== "object" || !("true" in q.criteria) || !("false" in q.criteria)) errors.push(`${key}: noul requires criteria {true,false}`);
    } else if (type === "score") {
      if (!Array.isArray(q.criteria) || q.criteria.length < 2) errors.push(`${key}: score requires criteria array (>=2 levels)`);
    }
  }
  return { ok: errors.length === 0, errors };
}

const isNum01 = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/** Validate Jev typed answers against the questions that were asked (pure). */
export function validateJevAnswers(answers, questions) {
  const errors = [];
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return { ok: false, errors: ["answers must be an object"], answers: {} };
  if (!questions || typeof questions !== "object") return { ok: false, errors: ["questions missing"], answers: {} };
  for (const [key, q] of Object.entries(questions)) {
    const a = answers[key];
    const type = String(q?.type || "").toLowerCase();
    if (!a || typeof a !== "object") { errors.push(`${key}: missing answer`); continue; }
    const at = String(a.type || "").toLowerCase();
    if (at && at !== type) errors.push(`${key}: answer type "${at}" != question type "${type}"`);
    if (type === "choice") {
      const options = Object.keys(q.criteria || {});
      if (typeof a.choice !== "string" || !options.includes(a.choice)) errors.push(`${key}: choice "${a.choice}" not in options`);
      if (a.confidence != null && !isNum01(a.confidence)) errors.push(`${key}: confidence out of [0,1]`);
    } else if (type === "noul") {
      if (!isNum01(a.noul)) errors.push(`${key}: noul must be number in [0,1]`);
    } else if (type === "score") {
      if (typeof a.score !== "number" || !Number.isFinite(a.score)) errors.push(`${key}: score must be number`);
      if (a.confidence != null && !isNum01(a.confidence)) errors.push(`${key}: confidence out of [0,1]`);
    } else if (type === "box") {
      const b = a.box;
      const okBox = b && typeof b === "object" && ["top", "bottom", "left", "right"].every((k) => isNum01(b[k])) && b.top <= b.bottom && b.left <= b.right;
      if (!okBox) errors.push(`${key}: box invalid (need top<=bottom, left<=right in [0,1])`);
      if (a.confidence != null && !isNum01(a.confidence)) errors.push(`${key}: confidence out of [0,1]`);
    }
  }
  return { ok: errors.length === 0, errors, answers };
}

/** Answer is accepted only if confidence/noul meets threshold and schema valid. */
export function acceptAnswer(answer, { minConfidence = 0.6 } = {}) {
  if (!answer || typeof answer !== "object") return { accepted: false, reason: "missing_answer" };
  const type = String(answer.type || "").toLowerCase();
  if (type === "choice") {
    const c = answer.confidence != null ? answer.confidence : (answer.probabilities?.[answer.choice] ?? null);
    if (c != null && c < minConfidence) return { accepted: false, reason: "low_confidence", confidence: c };
    return { accepted: !!answer.choice, choice: answer.choice, confidence: c };
  }
  if (type === "noul") {
    const yes = answer.noul >= 0.5;
    const confidence = yes ? answer.noul : 1 - answer.noul;
    if (confidence < minConfidence) return { accepted: false, reason: "low_confidence", confidence };
    return { accepted: true, bool: yes, confidence };
  }
  if (type === "score") return { accepted: true, score: answer.score, confidence: answer.confidence ?? null };
  if (type === "box") return { accepted: true, box: answer.box, confidence: answer.confidence ?? null };
  return { accepted: false, reason: "unknown_type" };
}

/**
 * Create a Jev client bound to a logger.
 * Key is read from env OPENROUTER_API_KEY unless passed explicitly; only SET/EMPTY is ever logged.
 */
export function createJevClient(opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const endpoint = opts.endpoint || JEV_DEFAULT_ENDPOINT;
  const apiKey = opts.apiKey !== undefined ? opts.apiKey : process.env.OPENROUTER_API_KEY || "";
  const model = opts.model || JEV_DEFAULT_MODEL;
  const timeoutMs = opts.timeoutMs ?? JEV_TIMEOUT_MS;
  const logFile = opts.logFile || DEFAULT_FLOW_LOG;
  const traceId = opts.traceId || makeTraceId("brain");
  const logger = opts.logger || createFlowLogger({ file: logFile, traceId, module: "brain" });

  async function ask({ state = {}, questions, model: modelOverride = null, minConfidence = 0.6, signal = null } = {}) {
    const t0 = Date.now();
    const usedModel = modelOverride || model;
    const qCheck = validateQuestions(questions);
    if (!qCheck.ok) {
      const err = jevError("jev_invalid_questions", "Questions không hợp lệ: " + qCheck.errors.join("; "), { errors: qCheck.errors });
      logger.error("brain.jev.error", err, { latency_ms: nowMinus(t0, Date.now()), data: { endpoint, model: usedModel } });
      return { ok: false, error: { code: err.code, message: err.message, details: err.details }, latency_ms: nowMinus(t0, Date.now()) };
    }
    if (!apiKey) {
      const err = jevError("missing_api_key", "OPENROUTER_API_KEY = EMPTY — không gọi được Jev Decisions API");
      logger.error("brain.jev.error", err, { latency_ms: nowMinus(t0, Date.now()), data: { endpoint, model: usedModel, OPENROUTER_API_KEY: "EMPTY" } });
      return { ok: false, error: { code: err.code, message: err.message }, latency_ms: nowMinus(t0, Date.now()) };
    }
    logger.start("brain.jev.request", {
      endpoint,
      model: usedModel,
      OPENROUTER_API_KEY: "SET",
      question_keys: Object.keys(questions || {}),
      question_types: Object.fromEntries(Object.entries(questions || {}).map(([k, q]) => [k, q.type])),
      timeout_ms: timeoutMs,
      state_keys: Object.keys(state || {}),
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error("timeout")), timeoutMs);
    const onAbort = () => ctrl.abort(signal?.reason);
    if (signal) {
      if (signal.aborted) ctrl.abort(signal.reason);
      else signal.addEventListener?.("abort", onAbort, { once: true });
    }
    let status = null;
    let body = null;
    try {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: usedModel, state, questions }),
        signal: ctrl.signal,
      });
      status = res.status;
      const text = await res.text();
      try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
      const latency = Date.now() - t0;
      if (!res.ok) {
        const err = jevError(status === 401 || status === 403 ? "jev_auth_error" : status === 429 ? "jev_rate_limited" : "jev_http_error", `Jev HTTP ${status}`, { http_status: status, body_preview: String(text).slice(0, 300) });
        logger.error("brain.jev.response", err, { latency_ms: latency, data: { endpoint, model: usedModel, http_status: status, usage: body?.usage || null } });
        return { ok: false, error: { code: err.code, message: err.message, details: err.details }, http_status: status, latency_ms: latency };
      }
      const answers = body?.answers || null;
      const validation = validateJevAnswers(answers, questions);
      const accepted = {};
      const rejected = {};
      for (const k of Object.keys(questions || {})) {
        if (!validation.answers?.[k]) continue;
        const a = acceptAnswer(validation.answers[k], { minConfidence });
        if (a.accepted) accepted[k] = a;
        else rejected[k] = a;
      }
      logger.ok("brain.jev.response", {
        endpoint,
        model: body?.model || usedModel,
        provider: body?.provider || null,
        http_status: status,
        id: body?.id || null,
        answers,
        validation: { ok: validation.ok, errors: validation.errors },
        accepted,
        rejected,
        usage: body?.usage || null,
        test: opts.__testMarker || undefined,
      }, { latency_ms: latency });
      return {
        ok: validation.ok && !!answers,
        answers: validation.answers,
        accepted,
        rejected,
        validation,
        model: body?.model || usedModel,
        provider: body?.provider || null,
        usage: body?.usage || null,
        id: body?.id || null,
        http_status: status,
        latency_ms: latency,
        error: validation.ok ? null : { code: "jev_invalid_answers", message: "Answers failed validation", details: { errors: validation.errors } },
      };
    } catch (e) {
      const latency = Date.now() - t0;
      const aborted = ctrl.signal.aborted;
      const timedOut = aborted && !(signal?.aborted);
      const code = signal?.aborted ? "cancelled" : timedOut ? "timeout" : "jev_network_error";
      const err = jevError(code, e?.message || String(e));
      logger.error("brain.jev.response", err, { latency_ms: latency, data: { endpoint, model: usedModel, phrase: aborted ? "aborted" : "failure" } });
      return { ok: false, error: { code, message: err.message }, latency_ms: latency };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
    }
  }

  return { ask, endpoint, model, traceId, logger, keyStatus: apiKey ? "SET" : "EMPTY" };
}

function nowMinus(a, b) {
  return Math.max(0, b - a);
}
