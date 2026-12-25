// Central configuration for the TFT advisor.
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const KB_DIR = process.env.TFT_KB_DIR || path.join(ROOT, "data", "kb");
export const SESSIONS_DIR = path.join(ROOT, "data", "sessions");

// MetaTFT filter — matches anh ViAn's screenshot (Ranked · latest patch · Last 3 Days · Diamond+ · Top 4 Rate · hide Situational)
export const META_FILTER = Object.freeze({
  queue: "1100",
  days: 3,
  ranks: ["CHALLENGER", "DIAMOND", "GRANDMASTER", "MASTER"],
  sort: "Top 4 Rate",
  hideSituational: true,
});

// OpenCode is the thinking source (no API keys). Free multimodal models via the local opencode CLI.
// Free models have usage limits (429 "Free usage limit reached") -> we rotate through the fallback list.
const MODEL_LIST = (
  process.env.TFT_VISION_MODELS ||
  process.env.TFT_VISION_MODEL ||
  // Order matters (tested on the real 1280x720 TFT screenshot, compact prompt):
  // - deploy/deepseek-v4.1-flash-1214 = chính "em" (model của phiên OpenCode này) — nhanh ~6s, không bị quota free
  // - opencode/*-free = dự phòng khi hết quota free (có thể 429 "Free usage limit reached", chờ reset)
  "deploy/deepseek-v4.1-flash-1214,opencode/muse-ember-1.1-free,opencode/deepseek-v4.1-flash-free,opencode/hy4-flash-free,opencode/mimo-v2.6-flash-free"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const OPENCODE = Object.freeze({
  bin: process.env.TFT_OPENCODE_BIN || null,
  visionModel: MODEL_LIST[0],
  visionModels: MODEL_LIST,
  parseTimeoutMs: Number(process.env.TFT_PARSE_TIMEOUT_MS || 25000),
  narrativeTimeoutMs: Number(process.env.TFT_NARRATIVE_TIMEOUT_MS || 20000),
  // Auto scouting: capture the screen a few times while the user clicks through opponents.
  scoutWatchMs: Number(process.env.TFT_SCOUT_WATCH_MS || 24000),
  scoutIntervalMs: Number(process.env.TFT_SCOUT_INTERVAL_MS || 2600),
  scoutMaxParses: Number(process.env.TFT_SCOUT_MAX_PARSES || 5),
  useNarrative: process.env.TFT_USE_NARRATIVE !== "0",
});

// OpenRouter fallback models (used only if OpenCode CLI models fail: 429 free limit / timeout).
// The key comes from the environment (OPENROUTER_API_KEY); no key needed from the user.
// Default changed 2026-12-25: deepseek/deepseek-v4.1-flash-1214 via OpenRouter (~1.5s, ~$0.0003/parse, reads VN items well);
// reasoning is disabled in openrouter.mjs unless TFT_OPENROUTER_REASONING=1. Fallback: gemini-3.1-flash-lite.
export const OPENROUTER = Object.freeze({
  models: (process.env.TFT_OPENROUTER_MODELS || "deepseek/deepseek-v4.1-flash-1214,google/gemini-3.1-flash-lite")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  parseTimeoutMs: Number(process.env.TFT_OPENROUTER_TIMEOUT_MS || 25000),
  maxTokens: Number(process.env.TFT_OPENROUTER_MAX_TOKENS || 1200),
});

// How long to skip a failed OpenCode model before trying it again (ms).
export const MODEL_COOLDOWN = Object.freeze({
  quotaMs: Number(process.env.TFT_MODEL_QUOTA_COOLDOWN_MS || 10 * 60 * 1000),
  timeoutMs: Number(process.env.TFT_MODEL_TIMEOUT_COOLDOWN_MS || 2 * 60 * 1000),
  errorMs: Number(process.env.TFT_MODEL_ERROR_COOLDOWN_MS || 60 * 1000),
});

export const HOTKEYS = Object.freeze({
  sync: "F5",      // Nạp tri thức
  analyze: "F8",   // Phân tích màn hình hiện tại (chủ động: tự soi lobby nếu cần)
  scout: "F9",     // Soi bàn đối thủ đang xem (thủ công)
  newGame: "F6",   // Trận mới
  toggle: "F7",    // Ẩn/hiện overlay
  autoPlay: "F10", // Bật/tắt auto-play (tự click, tự chơi)
  learn: "F4",     // Bật/tắt chế độ Học anh chơi (chỉ ghi, không gửi input)
});

export const KB_FRESH_MS = 60 * 60 * 1000; // 1 hour
