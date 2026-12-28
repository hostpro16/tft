// Minimal MCP (Model Context Protocol) server core — JSON-RPC 2.0 over stdio, exposes the hand tools
// so an LLM / agent can call click_at / drag / press_key / scroll / jev_decide as tools.
import { HAND_VERSION } from "./index.mjs";
import { createFlowLogger, makeTraceId, DEFAULT_FLOW_LOG } from "./logger.mjs";
import { createJevClient } from "../brain/jev.mjs";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const MCP_SERVER_INFO = { name: "tft-hand", version: HAND_VERSION };

const FRAME_CLIENT_SCHEMA = {
  type: "object",
  description: "Optional client size from the eye frame {width,height} for stale-frame check",
  properties: { width: { type: "number" }, height: { type: "number" } },
};

export const HAND_TOOLS = [
  {
    name: "get_geometry",
    description: "Lấy client rect hiện tại của cửa sổ game TFT (physical pixels), trạng thái foreground và profile fingerprint. Không gửi input.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "selftest",
    description: "Self-test hợp đồng toạ độ (u,v) <-> pixel trên client rect hiện tại của game. Không gửi input.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "click_at",
    description: "Di chuyển chuột tới toạ độ chuẩn hoá (u,v) trong [0,1] theo client area của game rồi click. Có guard foreground + log.",
    inputSchema: {
      type: "object",
      properties: {
        u: { type: "number", minimum: 0, maximum: 1 },
        v: { type: "number", minimum: 0, maximum: 1 },
        button: { type: "string", enum: ["left", "right"], default: "left" },
        count: { type: "integer", minimum: 1, maximum: 3, default: 1 },
        hold_ms: { type: "number", minimum: 5 },
        frame_client: FRAME_CLIENT_SCHEMA,
      },
      required: ["u", "v"],
      additionalProperties: false,
    },
  },
  {
    name: "right_click_at",
    description: "Chuột phải tại (u,v) — vd điều khiển linh thú tới orb/đồ rơi.",
    inputSchema: {
      type: "object",
      properties: {
        u: { type: "number", minimum: 0, maximum: 1 },
        v: { type: "number", minimum: 0, maximum: 1 },
        hold_ms: { type: "number", minimum: 5 },
        frame_client: FRAME_CLIENT_SCHEMA,
      },
      required: ["u", "v"],
      additionalProperties: false,
    },
  },
  {
    name: "drag",
    description: "Kéo-thả từ (from_u,from_v) tới (to_u,to_v) theo gesture template đã calibrate (hold trước khi di chuyển, nhiều bước, settle sau thả). Dùng cho kéo tướng bench→board, ghép/lắp đồ.",
    inputSchema: {
      type: "object",
      properties: {
        from_u: { type: "number", minimum: 0, maximum: 1 },
        from_v: { type: "number", minimum: 0, maximum: 1 },
        to_u: { type: "number", minimum: 0, maximum: 1 },
        to_v: { type: "number", minimum: 0, maximum: 1 },
        button: { type: "string", enum: ["left", "right"], default: "left" },
        frame_client: FRAME_CLIENT_SCHEMA,
      },
      required: ["from_u", "from_v", "to_u", "to_v"],
      additionalProperties: false,
    },
  },
  {
    name: "move_to",
    description: "Chỉ di chuyển con trỏ tới (u,v), không click.",
    inputSchema: {
      type: "object",
      properties: { u: { type: "number", minimum: 0, maximum: 1 }, v: { type: "number", minimum: 0, maximum: 1 } },
      required: ["u", "v"],
      additionalProperties: false,
    },
  },
  {
    name: "press_key",
    description: "Bấm một phím (vd space, escape, enter, d, f, 1..9, f1..f12) khi game foreground.",
    inputSchema: {
      type: "object",
      properties: { key: { type: "string" }, hold_ms: { type: "number", minimum: 5 } },
      required: ["key"],
      additionalProperties: false,
    },
  },
  {
    name: "scroll",
    description: "Cuộn chuột (delta: dương = lên, âm = xuống), tuỳ chọn di chuyển tới (at_u,at_v) trước.",
    inputSchema: {
      type: "object",
      properties: {
        delta: { type: "number" },
        at_u: { type: "number", minimum: 0, maximum: 1 },
        at_v: { type: "number", minimum: 0, maximum: 1 },
      },
      required: ["delta"],
      additionalProperties: false,
    },
  },
  {
    name: "stop",
    description: "Dừng khẩn cấp: nhả mọi nút chuột/phím đang giữ và chặn thao tác tiếp theo cho tới khi reset.",
    inputSchema: { type: "object", properties: { reason: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "reset",
    description: "Bỏ trạng thái stop để hand nhận thao tác lại.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "jev_decide",
    description: "Gọi Jev (decision model qua OpenRouter Decisions API) với state + câu hỏi typed Choice/Noul/Score/Box; trả answers typed + confidence + cost. Dùng khi cần model quyết định giữa các option đã liệt kê trong state.",
    inputSchema: {
      type: "object",
      properties: {
        state: { type: "object" },
        questions: { type: "object" },
        model: { type: "string" },
        min_confidence: { type: "number", minimum: 0, maximum: 1, default: 0.6 },
      },
      required: ["state", "questions"],
      additionalProperties: false,
    },
  },
];

function toolError(message, code = "invalid_arguments") {
  return { ok: false, error: { code, message } };
}

function frameClientFrom(a) {
  const fc = a?.frame_client;
  if (!fc) return null;
  if (!Number.isFinite(fc.width) || !Number.isFinite(fc.height)) return null;
  return { width: fc.width, height: fc.height };
}

function numArg(a, key) {
  const v = Number(a?.[key]);
  if (!Number.isFinite(v)) throw Object.assign(new Error(`Thiếu/sai tham số số "${key}"`), { code: "invalid_arguments" });
  return v;
}

/** Execute one MCP tool call. Returns { result, isError }. */
export async function callHandTool(name, args = {}, { hand, jev = null, logger = null } = {}) {
  const t0 = Date.now();
  const actionId = hand?.traceId ? `${hand.traceId}:${name}` : `${name}`;
  logger?.start("mcp.tool.call", { tool: name, arguments: args }, { action_id: actionId });
  let result;
  try {
    switch (name) {
      case "get_geometry":
        result = { ok: true, geometry: hand.getGeometry(), cursor: hand.getCursor?.() ?? null, trace_id: hand.traceId, log_file: hand.logFile };
        break;
      case "selftest":
        result = { ok: true, ...hand.selfTest() };
        break;
      case "click_at": {
        const button = args.button === "right" ? "right" : "left";
        const count = Number.isInteger(args.count) ? Math.max(1, Math.min(3, args.count)) : 1;
        result = await hand.clickAt(numArg(args, "u"), numArg(args, "v"), { button, count, holdMs: args.hold_ms ?? null, frameClient: frameClientFrom(args) });
        break;
      }
      case "right_click_at":
        result = await hand.rightClickAt(numArg(args, "u"), numArg(args, "v"), { holdMs: args.hold_ms ?? null, frameClient: frameClientFrom(args) });
        break;
      case "drag":
        result = await hand.drag({
          from: { u: numArg(args, "from_u"), v: numArg(args, "from_v") },
          to: { u: numArg(args, "to_u"), v: numArg(args, "to_v") },
          button: args.button === "right" ? "right" : "left",
          frameClient: frameClientFrom(args),
        });
        break;
      case "move_to":
        result = await hand.moveTo(numArg(args, "u"), numArg(args, "v"));
        break;
      case "press_key":
        result = await hand.pressKey(String(args.key || ""), { holdMs: args.hold_ms ?? null });
        break;
      case "scroll": {
        const delta = numArg(args, "delta");
        const at = Number.isFinite(args.at_u) && Number.isFinite(args.at_v) ? { u: args.at_u, v: args.at_v } : null;
        result = await hand.scroll(delta, { at });
        break;
      }
      case "stop":
        result = hand.stop(String(args.reason || "mcp stop"));
        break;
      case "reset":
        result = hand.reset();
        break;
      case "jev_decide": {
        if (!jev) {
          result = toolError("Jev client chưa cấu hình (thiếu OPENROUTER_API_KEY?)", "jev_unavailable");
          break;
        }
        const r = await jev.ask({
          state: args.state && typeof args.state === "object" ? args.state : {},
          questions: args.questions && typeof args.questions === "object" ? args.questions : {},
          model: typeof args.model === "string" && args.model.trim() ? args.model.trim() : null,
          minConfidence: Number.isFinite(args.min_confidence) ? args.min_confidence : 0.6,
        });
        result = r;
        break;
      }
      default:
        result = toolError(`Tool không tồn tại: ${name}`, "unknown_tool");
    }
  } catch (e) {
    result = { ok: false, error: { code: e?.code || "tool_error", message: e?.message || String(e), details: e?.details || {} } };
  }
  const ok = !!(result && result.ok !== false);
  const latency = Date.now() - t0;
  if (ok) logger?.ok("mcp.tool.result", { tool: name, ok: true, result_summary: summarizeResult(result) }, { action_id: actionId, latency_ms: latency });
  else logger?.error("mcp.tool.result", { code: result?.error?.code || "tool_error", message: result?.error?.message || "tool failed", stage: `mcp.${name}`, details: { tool: name } }, { action_id: actionId, latency_ms: latency, data: { tool: name } });
  return { result, isError: !ok };
}

function summarizeResult(r) {
  if (!r || typeof r !== "object") return r;
  const out = {};
  for (const k of ["ok", "action_id", "clicked_screen", "from_screen", "to_screen", "normalized", "duration_ms", "dry_run", "error", "ok", "usage", "model", "provider", "latency_ms"]) {
    if (k in r) out[k] = r[k];
  }
  return out;
}

/**
 * Handle one JSON-RPC message for MCP. Returns response object or null for notifications.
 * ctx: { hand, jev?, logger? }
 */
export async function handleMcpMessage(msg, ctx = {}) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  const { id, method, params } = msg;
  const isNotification = !("id" in msg) || id == null;
  const ok = (result) => (isNotification ? null : { jsonrpc: "2.0", id, result });
  const fail = (code, message) => (isNotification ? null : { jsonrpc: "2.0", id, error: { code, message } });
  try {
    switch (method) {
      case "initialize":
        return ok({
          protocolVersion: params?.protocolVersion || MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
          instructions: "Hand Windows cho TFT: toạ độ (u,v) ∈ [0,1] theo client area của cửa sổ game. Luôn để game TFT foreground (borderless windowed). Gọi selftest/get_geometry trước khi thao tác. Dùng stop để dừng khẩn cấp.",
        });
      case "notifications/initialized":
      case "initialized":
        return null;
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: HAND_TOOLS });
      case "tools/call": {
        const name = params?.name;
        const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
        if (!name || typeof name !== "string") return fail(-32602, "Missing tool name");
        const { result, isError } = await callHandTool(name, args, ctx);
        return ok({
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
          isError,
        });
      }
      default:
        return fail(-32601, `Method not found: ${method}`);
    }
  } catch (e) {
    ctx.logger?.error("mcp.error", e, { data: { method } });
    return fail(-32603, e?.message || String(e));
  }
}

/** Build default runtime context (hand + optional jev) for the stdio MCP server. */
export function createMcpContext({ hand, logFile = DEFAULT_FLOW_LOG, traceId = makeTraceId("mcp"), createHandFn, dryRun = false, handOptions = {} } = {}) {
  const logger = createFlowLogger({ file: logFile, traceId, module: "hand" });
  const h = hand || createHandFn({ ...handOptions, logFile, traceId, dryRun });
  const jev = createJevClient({ logFile, traceId: traceId.replace(/^mcp/, "brain"), logger: createFlowLogger({ file: logFile, traceId: traceId.replace(/^mcp/, "brain"), module: "brain" }) });
  logger.ok("mcp.server.start", { server: MCP_SERVER_INFO, dry_run: dryRun, log_file: logFile, jev_key: jev.keyStatus, jev_endpoint: jev.endpoint });
  return { hand: h, jev, logger, traceId, logFile };
}
