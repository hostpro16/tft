// OpenRouter direct fallback (OpenAI-compatible chat completions, vision supported).
// Used only when the OpenCode CLI models fail (free quota 429 / timeout). Reads OPENROUTER_API_KEY from env.
import fs from "node:fs";
import path from "node:path";
import { log } from "./logger.mjs";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

// Reasoning models (e.g. deepseek/deepseek-v4.1-flash-1214) burn the whole max_tokens on hidden reasoning
// and return empty content -> ask OpenRouter to turn reasoning off for fast JSON vision answers.
// Set TFT_OPENROUTER_REASONING=1 to keep model reasoning.
const reasoningOff = () => process.env.TFT_OPENROUTER_REASONING !== "1";

// Circuit breaker: khi OpenRouter hết credit (402) hoặc lỗi xác thực thì tạm bỏ qua vài phút
// để mỗi lượt vision không phải gọi 2 model OpenRouter rồi mới fallback (chậm + spam WARN).
const OPENROUTER_BLOCK_MS = 10 * 60 * 1000;
let blockedUntil = 0;
let blockedReason = null;

export function openRouterBlocked() {
  return Date.now() < blockedUntil;
}

export function openRouterKey() {
  return process.env.OPENROUTER_API_KEY || null;
}

export function openRouterAvailable() {
  return !!openRouterKey() && !openRouterBlocked();
}

function mimeFor(file) {
  return /\.png$/i.test(file) ? "image/png" : "image/jpeg";
}

/**
 * @param {{model: string, prompt: string, imagePath?: string|null, maxTokens?: number, timeoutMs?: number, temperature?: number}} opts
 */
export async function openRouterChat({ model, prompt, imagePath = null, maxTokens = 1200, timeoutMs = 30000, temperature = 0, signal = null }) {
  const key = openRouterKey();
  const started = Date.now();
  if (!key) return { ok: false, text: "", error: "OPENROUTER_API_KEY EMPTY", ms: 0, model: `openrouter/${model}` };
  if (openRouterBlocked()) return { ok: false, text: "", error: `OpenRouter tạm nghỉ (${blockedReason})`, ms: 0, model: `openrouter/${model}`, skipped: true };
  if (signal?.aborted) return { ok: false, text: "", error: "cancelled", cancelled: true, ms: 0, model: `openrouter/${model}` };

  const content = [{ type: "text", text: prompt }];
  if (imagePath) {
    const b64 = fs.readFileSync(imagePath).toString("base64");
    content.push({ type: "image_url", image_url: { url: `data:${mimeFor(imagePath)};base64,${b64}` } });
  }

  log.step("openrouter", "openRouterChat()", "call", { model, chars: prompt.length, image: imagePath ? path.basename(imagePath) : null, maxTokens });
  try {
    const r = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "http://localhost",
        "X-Title": "tft-advisor",
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        ...(reasoningOff() ? { reasoning: { enabled: false } } : {}),
        messages: [{ role: "user", content }],
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
    const j = await r.json().catch(() => ({}));
    const ms = Date.now() - started;
    if (!r.ok || j.error) {
      const error = `${j.error?.message || `HTTP ${r.status}`} (${j.error?.code || r.status})`;
      const code = Number(j.error?.code ?? r.status);
      if (code === 402 || r.status === 401 || r.status === 403) {
        blockedUntil = Date.now() + OPENROUTER_BLOCK_MS;
        blockedReason = code === 402 ? "hết credit 402" : `lỗi xác thực ${code}`;
        log.warn("openRouterChat()", `OpenRouter tạm nghỉ ${Math.round(OPENROUTER_BLOCK_MS / 60000)} phút (${blockedReason})`, { model, status: r.status, error: error.slice(0, 160) });
      } else {
        log.warn("openRouterChat()", "lỗi", { model, status: r.status, error: error.slice(0, 200) });
      }
      return { ok: false, text: "", error, ms, model: `openrouter/${model}` };
    }
    const text = j.choices?.[0]?.message?.content || "";
    log.ok("openRouterChat()", `answered in ${ms}ms`, { model, usage: j.usage, cost: j.usage?.cost });
    return { ok: true, text: String(text).trim(), error: null, ms, model: `openrouter/${model}`, usage: j.usage };
  } catch (e) {
    const ms = Date.now() - started;
    if (signal?.aborted) {
      log.info("openRouterChat()", "cancelled by user", { model });
      return { ok: false, text: "", error: "cancelled", cancelled: true, ms, model: `openrouter/${model}` };
    }
    const error = e?.name === "TimeoutError" || /abort/i.test(String(e?.message)) ? `timeout ${timeoutMs}ms` : String(e?.message || e);
    log.fail("openrouter", "openRouterChat()", new Error(error), { model });
    return { ok: false, text: "", error, ms, model: `openrouter/${model}` };
  }
}
