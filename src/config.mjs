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

// OpenCode CLI là nguồn vision duy nhất (đã bỏ hẳn OpenRouter). Mặc định chỉ dùng model chính
// deploy/deepseek-v4.1-flash-1214 (model của phiên OpenCode này); có thể override qua env nếu cần.
const MODEL_LIST = (process.env.TFT_VISION_MODELS || process.env.TFT_VISION_MODEL || "deploy/deepseek-v4.1-flash-1214")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export const OPENCODE = Object.freeze({
  bin: process.env.TFT_OPENCODE_BIN || null,
  visionModel: MODEL_LIST[0],
  visionModels: MODEL_LIST,
  parseTimeoutMs: Number(process.env.TFT_PARSE_TIMEOUT_MS || 45000),
  narrativeTimeoutMs: Number(process.env.TFT_NARRATIVE_TIMEOUT_MS || 25000),
  // Auto scouting: capture the screen a few times while the user clicks through opponents.
  scoutWatchMs: Number(process.env.TFT_SCOUT_WATCH_MS || 24000),
  scoutIntervalMs: Number(process.env.TFT_SCOUT_INTERVAL_MS || 2600),
  scoutMaxParses: Number(process.env.TFT_SCOUT_MAX_PARSES || 5),
  useNarrative: process.env.TFT_USE_NARRATIVE === "1", // tắt mặc định để tiết kiệm token (engine advice đã đủ)
});

// OpenRouter direct (ưu tiên khi có credit): nhanh + đọc ảnh TFT/tiếng Việt tốt, dùng reasoning off.
// Model 1: deepseek/deepseek-v4.1-flash-1214 (~1.5s, rẻ, chính xác); Model 2 dự phòng: google/gemini-3.1-flash-lite.
export const OPENROUTER = Object.freeze({
  models: (process.env.TFT_OPENROUTER_MODELS || "deepseek/deepseek-v4.1-flash-1214,google/gemini-3.1-flash-lite")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  parseTimeoutMs: Number(process.env.TFT_OPENROUTER_TIMEOUT_MS || 25000),
  maxTokens: Number(process.env.TFT_OPENROUTER_MAX_TOKENS || 800),
});

// How long to skip a failed OpenCode model before trying it again (ms).
export const MODEL_COOLDOWN = Object.freeze({
  quotaMs: Number(process.env.TFT_MODEL_QUOTA_COOLDOWN_MS || 10 * 60 * 1000),
  timeoutMs: Number(process.env.TFT_MODEL_TIMEOUT_COOLDOWN_MS || 20 * 1000),
  errorMs: Number(process.env.TFT_MODEL_ERROR_COOLDOWN_MS || 60 * 1000),
});

export const HOTKEYS = Object.freeze({
  sync: "F5",      // Nạp tri thức
  analyze: "F8",   // Phân tích màn hình hiện tại (chủ động: tự soi lobby nếu cần)
  scout: "F9",     // Soi bàn đối thủ đang xem (thủ công)
  newGame: "F6",   // Trận mới
  toggle: "F7",    // Ẩn/hiện overlay
});

// Tiết kiệm token: chỉ gọi vision khi anh bấm F8/F9 (không polling nền).
// Tắt narrative LLM mặc định (engine advice đã đủ); bật lại bằng TFT_USE_NARRATIVE=1.
export const TOKEN_SAVING = Object.freeze({
  cacheSameShot: process.env.TFT_TOKEN_CACHE !== "0",
});

export const KB_FRESH_MS = 60 * 60 * 1000; // 1 hour
