// Minimal MCP (Model Context Protocol) server core — JSON-RPC 2.0 over stdio, exposes the hand tools
// so an LLM / agent can call click_at / drag / press_key / scroll / jev_decide as tools.
using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using TftAdvisor.Core.Brain;

namespace TftAdvisor.Core.Hand;

public sealed class McpContext
{
    public HandController Hand { get; set; }
    public IJevClient Jev { get; set; }
    public FlowLogger Logger { get; set; }
    public string TraceId { get; set; }
    public string LogFile { get; set; }
}

public static class McpServer
{
    public const string ProtocolVersion = "2024-11-05";
    public const string ServerName = "tft-hand";
    public const string ServerVersion = HandController.HandVersion;

    public static JsonObject ServerInfo => new() { ["name"] = ServerName, ["version"] = ServerVersion };

    private const string ToolsJson = """
[
  {
    "name": "get_geometry",
    "description": "Lấy client rect hiện tại của cửa sổ game TFT (physical pixels), trạng thái foreground và profile fingerprint. Không gửi input.",
    "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
  },
  {
    "name": "selftest",
    "description": "Self-test hợp đồng toạ độ (u,v) <-> pixel trên client rect hiện tại của game. Không gửi input.",
    "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
  },
  {
    "name": "click_at",
    "description": "Di chuyển chuột tới toạ độ chuẩn hoá (u,v) trong [0,1] theo client area của game rồi click. Có guard foreground + log.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "u": { "type": "number", "minimum": 0, "maximum": 1 },
        "v": { "type": "number", "minimum": 0, "maximum": 1 },
        "button": { "type": "string", "enum": ["left", "right"], "default": "left" },
        "count": { "type": "integer", "minimum": 1, "maximum": 3, "default": 1 },
        "hold_ms": { "type": "number", "minimum": 5 },
        "frame_client": {
          "type": "object",
          "description": "Optional client size from the eye frame {width,height} for stale-frame check",
          "properties": { "width": { "type": "number" }, "height": { "type": "number" } }
        }
      },
      "required": ["u", "v"],
      "additionalProperties": false
    }
  },
  {
    "name": "right_click_at",
    "description": "Chuột phải tại (u,v) — vd điều khiển linh thú tới orb/đồ rơi.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "u": { "type": "number", "minimum": 0, "maximum": 1 },
        "v": { "type": "number", "minimum": 0, "maximum": 1 },
        "hold_ms": { "type": "number", "minimum": 5 },
        "frame_client": {
          "type": "object",
          "description": "Optional client size from the eye frame {width,height} for stale-frame check",
          "properties": { "width": { "type": "number" }, "height": { "type": "number" } }
        }
      },
      "required": ["u", "v"],
      "additionalProperties": false
    }
  },
  {
    "name": "drag",
    "description": "Kéo-thả từ (from_u,from_v) tới (to_u,to_v) theo gesture template đã calibrate (hold trước khi di chuyển, nhiều bước, settle sau thả). Dùng cho kéo tướng bench→board, ghép/lắp đồ.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "from_u": { "type": "number", "minimum": 0, "maximum": 1 },
        "from_v": { "type": "number", "minimum": 0, "maximum": 1 },
        "to_u": { "type": "number", "minimum": 0, "maximum": 1 },
        "to_v": { "type": "number", "minimum": 0, "maximum": 1 },
        "button": { "type": "string", "enum": ["left", "right"], "default": "left" },
        "frame_client": {
          "type": "object",
          "description": "Optional client size from the eye frame {width,height} for stale-frame check",
          "properties": { "width": { "type": "number" }, "height": { "type": "number" } }
        }
      },
      "required": ["from_u", "from_v", "to_u", "to_v"],
      "additionalProperties": false
    }
  },
  {
    "name": "move_to",
    "description": "Chỉ di chuyển con trỏ tới (u,v), không click.",
    "inputSchema": {
      "type": "object",
      "properties": { "u": { "type": "number", "minimum": 0, "maximum": 1 }, "v": { "type": "number", "minimum": 0, "maximum": 1 } },
      "required": ["u", "v"],
      "additionalProperties": false
    }
  },
  {
    "name": "press_key",
    "description": "Bấm một phím (vd space, escape, enter, d, f, 1..9, f1..f12) khi game foreground.",
    "inputSchema": {
      "type": "object",
      "properties": { "key": { "type": "string" }, "hold_ms": { "type": "number", "minimum": 5 } },
      "required": ["key"],
      "additionalProperties": false
    }
  },
  {
    "name": "scroll",
    "description": "Cuộn chuột (delta: dương = lên, âm = xuống), tuỳ chọn di chuyển tới (at_u,at_v) trước.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "delta": { "type": "number" },
        "at_u": { "type": "number", "minimum": 0, "maximum": 1 },
        "at_v": { "type": "number", "minimum": 0, "maximum": 1 }
      },
      "required": ["delta"],
      "additionalProperties": false
    }
  },
  {
    "name": "stop",
    "description": "Dừng khẩn cấp: nhả mọi nút chuột/phím đang giữ và chặn thao tác tiếp theo cho tới khi reset.",
    "inputSchema": { "type": "object", "properties": { "reason": { "type": "string" } }, "additionalProperties": false }
  },
  {
    "name": "reset",
    "description": "Bỏ trạng thái stop để hand nhận thao tác lại.",
    "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
  },
  {
    "name": "jev_decide",
    "description": "Gọi Jev (decision model qua OpenRouter Decisions API) với state + câu hỏi typed Choice/Noul/Score/Box; trả answers typed + confidence + cost. Dùng khi cần model quyết định giữa các option đã liệt kê trong state.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "state": { "type": "object" },
        "questions": { "type": "object" },
        "model": { "type": "string" },
        "min_confidence": { "type": "number", "minimum": 0, "maximum": 1, "default": 0.6 }
      },
      "required": ["state", "questions"],
      "additionalProperties": false
    }
  }
]
""";

    public static JsonArray HandTools => (JsonArray)JsonNode.Parse(ToolsJson);

    private static JsonObject ToolError(string message, string code = "invalid_arguments")
        => new() { ["ok"] = false, ["error"] = new JsonObject { ["code"] = code, ["message"] = message } };

    private static FrameClient FrameClientFrom(JsonObject args)
    {
        if (args?["frame_client"] is not JsonObject fc) return null;
        if (!TryFiniteNumber(fc["width"], out var width) || !TryFiniteNumber(fc["height"], out var height)) return null;
        return new FrameClient(width, height);
    }

    private static bool TryFiniteNumber(JsonNode node, out double value)
    {
        if (Js.TryNumber(node, out value) && double.IsFinite(value)) return true;
        value = 0;
        return false;
    }

    private static double NumArg(JsonObject args, string key)
    {
        if (args != null && args.TryGetPropertyValue(key, out var node) && node != null)
        {
            if (TryFiniteNumber(node, out var num)) return num;
            if (node is JsonValue v && v.TryGetValue<string>(out var s)
                && double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed) && double.IsFinite(parsed))
                return parsed;
        }
        throw new HandError("invalid_arguments", $"Thiếu/sai tham số số \"{key}\"");
    }

    private static double? HoldMsArg(JsonObject args)
    {
        if (args == null || !args.TryGetPropertyValue("hold_ms", out var node) || node == null) return null;
        if (TryFiniteNumber(node, out var num)) return num;
        if (node is JsonValue v && v.TryGetValue<string>(out var s)
            && double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed) && double.IsFinite(parsed))
            return parsed;
        return 0.0;
    }

    private static string KeyArg(JsonObject args)
    {
        if (args == null || !args.TryGetPropertyValue("key", out var node) || node == null) return "";
        if (!Js.IsTruthy(node)) return "";
        return Js.Str(node) ?? "";
    }

    private static JsonObject SummarizeResult(JsonObject r)
    {
        if (r == null) return null;
        var output = new JsonObject();
        foreach (var k in new[] { "ok", "action_id", "clicked_screen", "from_screen", "to_screen", "normalized", "duration_ms", "dry_run", "error", "usage", "model", "provider", "latency_ms" })
        {
            if (r.TryGetPropertyValue(k, out var val)) output[k] = val?.DeepClone();
        }
        return output;
    }

    private static long NowMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    /// <summary>Execute one MCP tool call. Returns { result, isError }.</summary>
    public static async Task<(JsonObject result, bool isError)> CallHandToolAsync(string name, JsonObject args = null, McpContext ctx = null)
    {
        args ??= new JsonObject();
        var t0 = NowMs();
        var hand = ctx?.Hand;
        var jev = ctx?.Jev;
        var logger = ctx?.Logger;
        var actionId = hand?.TraceId != null ? $"{hand.TraceId}:{name}" : $"{name}";
        logger?.Start("mcp.tool.call", new JsonObject { ["tool"] = name, ["arguments"] = args.DeepClone() }, actionId);

        JsonObject result;
        try
        {
            switch (name)
            {
                case "get_geometry":
                    {
                        var cursor = hand.GetCursor();
                        result = new JsonObject
                        {
                            ["ok"] = true,
                            ["geometry"] = hand.GetGeometry().ToJson(),
                            ["cursor"] = cursor.HasValue ? cursor.Value.ToJson() : null,
                            ["trace_id"] = hand.TraceId,
                            ["log_file"] = hand.LogFile,
                        };
                        break;
                    }
                case "selftest":
                    {
                        var st = hand.SelfTest();
                        result = new JsonObject { ["ok"] = true };
                        foreach (var kv in st) result[kv.Key] = kv.Value?.DeepClone();
                        break;
                    }
                case "click_at":
                    {
                        var button = Js.GetString(args["button"]) == "right" ? "right" : "left";
                        int count = 1;
                        if (TryFiniteNumber(args["count"], out var c) && Math.Floor(c) == c)
                            count = (int)Math.Max(1, Math.Min(3, c));
                        result = await hand.ClickAtAsync(NumArg(args, "u"), NumArg(args, "v"), button, count, HoldMsArg(args), FrameClientFrom(args)).ConfigureAwait(false);
                        break;
                    }
                case "right_click_at":
                    result = await hand.RightClickAtAsync(NumArg(args, "u"), NumArg(args, "v"), HoldMsArg(args), FrameClientFrom(args)).ConfigureAwait(false);
                    break;
                case "drag":
                    result = await hand.DragAsync(
                        NumArg(args, "from_u"), NumArg(args, "from_v"), NumArg(args, "to_u"), NumArg(args, "to_v"),
                        Js.GetString(args["button"]) == "right" ? "right" : "left",
                        null, FrameClientFrom(args)).ConfigureAwait(false);
                    break;
                case "move_to":
                    result = await hand.MoveToAsync(NumArg(args, "u"), NumArg(args, "v")).ConfigureAwait(false);
                    break;
                case "press_key":
                    result = await hand.PressKeyAsync(KeyArg(args), HoldMsArg(args)).ConfigureAwait(false);
                    break;
                case "scroll":
                    {
                        var delta = NumArg(args, "delta");
                        double? atU = null, atV = null;
                        if (TryFiniteNumber(args["at_u"], out var au) && TryFiniteNumber(args["at_v"], out var av))
                        {
                            atU = au;
                            atV = av;
                        }
                        result = await hand.ScrollAsync(delta, atU, atV).ConfigureAwait(false);
                        break;
                    }
                case "stop":
                    result = hand.Stop(Js.IsTruthy(args["reason"]) ? Js.Str(args["reason"]) : "mcp stop");
                    break;
                case "reset":
                    result = hand.Reset();
                    break;
                case "jev_decide":
                    {
                        if (jev == null)
                        {
                            result = ToolError("Jev client chưa cấu hình (thiếu OPENROUTER_API_KEY?)", "jev_unavailable");
                            break;
                        }
                        JsonNode stateNode = args["state"] is JsonObject or JsonArray ? args["state"] : new JsonObject();
                        JsonNode questionsNode = args["questions"] is JsonObject or JsonArray ? args["questions"] : new JsonObject();
                        var model = Js.GetString(args["model"])?.Trim();
                        if (string.IsNullOrEmpty(model)) model = null;
                        var minConfidence = TryFiniteNumber(args["min_confidence"], out var mc) ? mc : 0.6;
                        result = await jev.AskAsync(stateNode, questionsNode, model, minConfidence).ConfigureAwait(false);
                        break;
                    }
                default:
                    result = ToolError($"Tool không tồn tại: {name}", "unknown_tool");
                    break;
            }
        }
        catch (Exception e)
        {
            var he = e as HandError;
            var details = he?.Details?.DeepClone() ?? new JsonObject();
            result = new JsonObject
            {
                ["ok"] = false,
                ["error"] = new JsonObject
                {
                    ["code"] = !string.IsNullOrEmpty(he?.Code) ? he.Code : "tool_error",
                    ["message"] = string.IsNullOrEmpty(e.Message) ? e.ToString() : e.Message,
                    ["details"] = details,
                },
            };
        }

        var ok = result != null && !(result.TryGetPropertyValue("ok", out var okNode) && Js.GetBool(okNode) == false);
        var latency = NowMs() - t0;
        if (ok)
        {
            logger?.Ok("mcp.tool.result", new JsonObject
            {
                ["tool"] = name,
                ["ok"] = true,
                ["result_summary"] = SummarizeResult(result),
            }, actionId, latency);
        }
        else
        {
            var errObj = result?["error"] as JsonObject;
            var code = Js.GetString(errObj?["code"]);
            if (string.IsNullOrEmpty(code)) code = "tool_error";
            var message = Js.GetString(errObj?["message"]);
            if (string.IsNullOrEmpty(message)) message = "tool failed";
            var err = new HandError(code, message, new JsonObject { ["tool"] = name }, $"mcp.{name}", false);
            logger?.Error("mcp.tool.result", err, new JsonObject { ["tool"] = name }, actionId, latency);
        }
        return (result, !ok);
    }

    /// <summary>Handle one JSON-RPC message for MCP. Returns response object or null for notifications.</summary>
    public static async Task<JsonObject> HandleMcpMessageAsync(JsonNode msg, McpContext ctx = null)
    {
        if (msg is not JsonObject obj || Js.GetString(obj["jsonrpc"]) != "2.0")
        {
            var badObj = msg as JsonObject;
            return new JsonObject
            {
                ["jsonrpc"] = "2.0",
                ["id"] = badObj?["id"]?.DeepClone(),
                ["error"] = new JsonObject { ["code"] = -32600, ["message"] = "Invalid Request" },
            };
        }

        var hasId = obj.ContainsKey("id");
        var idNode = obj["id"];
        var isNotification = !hasId || idNode == null;
        var method = Js.GetString(obj["method"]);
        var methodDisplay = obj.ContainsKey("method") ? (method ?? Js.Str(obj["method"])) : "undefined";
        var parameters = obj["params"] as JsonObject;

        JsonObject Ok(JsonObject result)
        {
            if (isNotification) return null;
            return new JsonObject { ["jsonrpc"] = "2.0", ["id"] = idNode?.DeepClone(), ["result"] = result };
        }

        JsonObject Fail(int code, string message)
        {
            if (isNotification) return null;
            return new JsonObject
            {
                ["jsonrpc"] = "2.0",
                ["id"] = idNode?.DeepClone(),
                ["error"] = new JsonObject { ["code"] = code, ["message"] = message },
            };
        }

        try
        {
            switch (method)
            {
                case "initialize":
                    {
                        var proto = parameters != null && Js.IsTruthy(parameters["protocolVersion"])
                            ? Js.Str(parameters["protocolVersion"])
                            : ProtocolVersion;
                        return Ok(new JsonObject
                        {
                            ["protocolVersion"] = proto,
                            ["capabilities"] = new JsonObject { ["tools"] = new JsonObject { ["listChanged"] = false } },
                            ["serverInfo"] = ServerInfo,
                            ["instructions"] = "Hand Windows cho TFT: toạ độ (u,v) ∈ [0,1] theo client area của cửa sổ game. Luôn để game TFT foreground (borderless windowed). Gọi selftest/get_geometry trước khi thao tác. Dùng stop để dừng khẩn cấp.",
                        });
                    }
                case "notifications/initialized":
                case "initialized":
                    return null;
                case "ping":
                    return Ok(new JsonObject());
                case "tools/list":
                    return Ok(new JsonObject { ["tools"] = HandTools });
                case "tools/call":
                    {
                        var nameNode = parameters?["name"];
                        var name = Js.GetString(nameNode);
                        if (string.IsNullOrEmpty(name)) return Fail(-32602, "Missing tool name");
                        var args = parameters?["arguments"] as JsonObject ?? new JsonObject();
                        var (result, isError) = await CallHandToolAsync(name, args, ctx).ConfigureAwait(false);
                        return Ok(new JsonObject
                        {
                            ["content"] = new JsonArray
                            {
                                new JsonObject { ["type"] = "text", ["text"] = Js.ToJson(result, indented: true) },
                            },
                            ["structuredContent"] = result?.DeepClone(),
                            ["isError"] = isError,
                        });
                    }
                default:
                    return Fail(-32601, $"Method not found: {methodDisplay}");
            }
        }
        catch (Exception e)
        {
            if (ctx?.Logger != null)
            {
                if (e is HandError he) ctx.Logger.Error("mcp.error", he, new JsonObject { ["method"] = method });
                else ctx.Logger.Error("mcp.error", new HandError("error", string.IsNullOrEmpty(e.Message) ? e.ToString() : e.Message), new JsonObject { ["method"] = method });
            }
            return Fail(-32603, string.IsNullOrEmpty(e.Message) ? e.ToString() : e.Message);
        }
    }

    /// <summary>Build default runtime context (hand + optional jev) for the stdio MCP server.</summary>
    public static McpContext CreateMcpContext(HandController hand = null, string logFile = null, string traceId = null, bool dryRun = false, string profileFile = null, Func<HandOptions, HandController> createHandFn = null)
    {
        logFile ??= TftPaths.DefaultFlowLog;
        traceId ??= FlowLog.MakeTraceId("mcp");
        var logger = new FlowLogger(logFile, traceId, "hand");
        if (hand == null)
        {
            var options = new HandOptions { LogFile = logFile, TraceId = traceId, DryRun = dryRun, ProfileFile = profileFile };
            hand = createHandFn != null ? createHandFn(options) : new HandController(options);
        }
        var brainTrace = Regex.Replace(traceId, "^mcp", "brain");
        var brainLogger = new FlowLogger(logFile, brainTrace, "brain");
        var jev = new JevClient(new JevOptions { LogFile = logFile, TraceId = brainTrace, Logger = brainLogger });
        logger.Ok("mcp.server.start", new JsonObject
        {
            ["server"] = ServerInfo,
            ["dry_run"] = dryRun,
            ["log_file"] = logFile,
            ["jev_key"] = jev.KeyStatus,
            ["jev_endpoint"] = jev.Endpoint,
        });
        return new McpContext { Hand = hand, Jev = jev, Logger = logger, TraceId = traceId, LogFile = logFile };
    }
}
