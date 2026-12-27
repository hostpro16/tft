// Debug: raw OpenRouter reply for the parse prompt on a screenshot.
// Usage: node scripts/debug-raw.mjs <model> <imagePath>
import { loadKb } from "../src/kb.mjs";
import { buildParsePrompt } from "../src/prompts.mjs";
import { openRouterChat } from "../src/openrouter.mjs";

const kb = loadKb();
const model = process.argv[2] || "google/gemini-3.1-flash-lite";
const imagePath = process.argv[3] || "data/sessions/g1798208325280/smoke-1798208329351.jpg";
const r = await openRouterChat({ model, prompt: buildParsePrompt(kb), imagePath, maxTokens: 1200, timeoutMs: 25000 });
console.log("ok=", r.ok, "ms=", r.ms, "err=", r.error);
console.log(r.text);
