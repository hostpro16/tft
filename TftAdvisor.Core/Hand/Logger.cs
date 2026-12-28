// Flow logger — JSON Lines, schema follows brain_eye_hand docs/LOGGING.md.
// - One shared file, max 500 last lines (trimmed atomically under a lock file).
// - Every line: ts, ts_ms, seq, trace_id, module, event, phase, frame_id/action_id, latency_ms, error, data.
// - Never logs secrets / base64 images / raw mouse pixel trails.
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace TftAdvisor.Core.Hand;

public static class FlowLog
{
    public const int MaxLogLines = 500;
    public const int MaxDataBytes = 8192;

    private static readonly Regex SecretKeyRe = new(@"authorization|api[_-]?key|token|secret|password|passwd|cookie", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex DataUrlRe = new(@"data:image/[a-z]+;base64,[A-Za-z0-9+/=]+", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static string DefaultFlowLogPath => TftPaths.DefaultFlowLog;

    /// <summary>Deep-copy a JSON value with secret fields redacted and base64 image data removed.</summary>
    public static JsonNode Redact(JsonNode value) => Redact(value, new HashSet<JsonNode>(ReferenceEqualityComparer.Instance));

    private static JsonNode Redact(JsonNode value, HashSet<JsonNode> seen)
    {
        if (value == null) return null;
        if (value is JsonValue)
        {
            if (value is JsonValue v && v.TryGetValue<string>(out var s))
                return JsonValue.Create(DataUrlRe.Replace(s, "data:image/<redacted>"));
            return value.DeepClone();
        }
        if (seen.Contains(value)) return JsonValue.Create("<circular>");
        seen.Add(value);
        if (value is JsonArray arr)
        {
            var outArr = new JsonArray();
            foreach (var item in arr) outArr.Add(Redact(item, seen));
            return outArr;
        }
        if (value is JsonObject obj)
        {
            var outObj = new JsonObject();
            foreach (var kv in obj)
            {
                if (SecretKeyRe.IsMatch(kv.Key))
                {
                    var cur = Js.GetString(kv.Value);
                    if (cur == "SET" || cur == "EMPTY") outObj[kv.Key] = cur;
                    else outObj[kv.Key] = Js.IsTruthy(kv.Value) ? "SET" : "EMPTY";
                }
                else
                {
                    outObj[kv.Key] = Redact(kv.Value, seen);
                }
            }
            return outObj;
        }
        return value.DeepClone();
    }

    private static JsonNode LimitData(JsonNode data)
    {
        var safe = Redact(data ?? new JsonObject());
        string json;
        try
        {
            json = JsonSerializer.Serialize(safe, Js.Compact);
        }
        catch
        {
            safe = new JsonObject { ["error"] = "data_not_serializable" };
            json = JsonSerializer.Serialize(safe, Js.Compact);
        }
        if (Encoding.UTF8.GetByteCount(json) <= MaxDataBytes) return safe;
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json))).ToLowerInvariant()[..16];
        var preview = json[..Math.Min(2000, json.Length)];
        return new JsonObject
        {
            ["truncated"] = true,
            ["full_hash"] = hash,
            ["preview"] = preview,
        };
    }

    private static string LockPathFor(string file) => file + ".lock";

    private static bool AcquireLock(string file, int timeoutMs = 2500)
    {
        var lockFile = LockPathFor(file);
        var start = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        while (true)
        {
            try
            {
                using var fs = new FileStream(lockFile, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                var pid = Encoding.UTF8.GetBytes(Environment.ProcessId.ToString());
                fs.Write(pid, 0, pid.Length);
                return true;
            }
            catch (IOException)
            {
                try
                {
                    var st = new FileInfo(lockFile);
                    if (st.Exists && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - new DateTimeOffset(st.LastWriteTimeUtc).ToUnixTimeMilliseconds() > 10000)
                    {
                        st.Delete();
                    }
                }
                catch
                {
                    // ignore race on stale lock
                }
                if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - start > timeoutMs) return false;
                Thread.Sleep(10);
            }
            catch (UnauthorizedAccessException)
            {
                if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - start > timeoutMs) return false;
                Thread.Sleep(10);
            }
        }
    }

    private static void ReleaseLock(string file)
    {
        try { File.Delete(LockPathFor(file)); } catch { /* best-effort */ }
    }

    private static List<string> ReadLines(string file)
    {
        try
        {
            var text = File.ReadAllText(file, Encoding.UTF8);
            return text.Split('\n').Select(l => l.TrimEnd('\r')).Where(l => !string.IsNullOrWhiteSpace(l)).ToList();
        }
        catch
        {
            return new List<string>();
        }
    }

    /// <summary>Append a flow log entry; trims file to MaxLogLines (last lines) atomically. Returns the written record.</summary>
    public static JsonObject Append(JsonNode input = null, string file = null, long? now = null)
    {
        file ??= DefaultFlowLogPath;
        var nowMs = now ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var src = input as JsonObject ?? new JsonObject();

        string GetStr(string key, string def)
        {
            if (!src.TryGetPropertyValue(key, out var n)) return def;
            if (n == null) return null;
            return Js.Str(n);
        }

        var traceId = GetStr("trace_id", "run-unknown");
        var module = GetStr("module", "hand");
        var eventName = GetStr("event", "hand.event");
        var phase = GetStr("phase", "ok");
        string frameId = src.TryGetPropertyValue("frame_id", out var fid) && fid != null ? Js.Str(fid) : null;
        string actionId = src.TryGetPropertyValue("action_id", out var aid) && aid != null ? Js.Str(aid) : null;
        long? latencyMs = null;
        if (src.TryGetPropertyValue("latency_ms", out var lat) && Js.TryNumber(lat, out var latNum)) latencyMs = Js.RoundLong(latNum);
        JsonNode errorNode = null;
        if (src.TryGetPropertyValue("error", out var errRaw) && errRaw != null)
        {
            if (errRaw is JsonObject eo)
            {
                errorNode = Redact(new JsonObject
                {
                    ["code"] = Js.GetString(eo["code"]) ?? "unknown_error",
                    ["message"] = Js.GetString(eo["message"]) ?? (Js.IsTruthy(eo["message"]) ? Js.Str(eo["message"]) : "unknown_error"),
                    ["stage"] = Js.GetString(eo["stage"]) ?? eventName,
                    ["retryable"] = Js.GetBool(eo["retryable"]) ?? false,
                    ["details"] = eo["details"]?.DeepClone() ?? new JsonObject(),
                });
            }
            else
            {
                errorNode = Redact(new JsonObject
                {
                    ["code"] = "unknown_error",
                    ["message"] = Js.Str(errRaw),
                    ["stage"] = eventName,
                    ["retryable"] = false,
                    ["details"] = new JsonObject(),
                });
            }
        }
        var dataNode = src.TryGetPropertyValue("data", out var d) && d != null ? d : new JsonObject();

        var dir = Path.GetDirectoryName(Path.GetFullPath(file));
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

        var locked = AcquireLock(file);
        try
        {
            var lines = ReadLines(file);
            long seq = 0;
            if (lines.Count > 0)
            {
                try
                {
                    var last = JsonNode.Parse(lines[^1]);
                    if (Js.TryNumber(last?["seq"], out var seqNum)) seq = (long)seqNum;
                }
                catch
                {
                    seq = lines.Count;
                }
            }

            var rec = new JsonObject
            {
                ["ts"] = DateTimeOffset.FromUnixTimeMilliseconds(nowMs).UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", System.Globalization.CultureInfo.InvariantCulture),
                ["ts_ms"] = nowMs,
                ["seq"] = seq + 1,
                ["trace_id"] = traceId,
                ["module"] = module,
                ["event"] = eventName,
                ["phase"] = phase,
                ["frame_id"] = frameId,
                ["action_id"] = actionId,
                ["latency_ms"] = latencyMs.HasValue ? JsonValue.Create(latencyMs.Value) : null,
                ["error"] = errorNode,
                ["data"] = LimitData(dataNode),
            };
            var one = rec.ToJsonString(Js.Compact);
            lines.Add(one);
            var kept = lines.Count > MaxLogLines ? lines.Skip(lines.Count - MaxLogLines).ToList() : lines;
            var tmp = $"{file}.tmp-{Environment.ProcessId}-{Random.Shared.Next(0x1000000):x6}";
            File.WriteAllText(tmp, string.Join("\n", kept) + "\n", new UTF8Encoding(false));
            AtomicMove(tmp, file);
            return rec;
        }
        finally
        {
            if (locked) ReleaseLock(file);
        }
    }

    // Atomic replace; retry briefly when antivirus/indexer has the destination or temp file open.
    private static void AtomicMove(string tmp, string dest)
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                File.Move(tmp, dest, true);
                return;
            }
            catch (Exception e) when ((e is UnauthorizedAccessException || e is IOException) && attempt < 100)
            {
                Thread.Sleep(10);
            }
        }
    }

    public static string MakeTraceId(string prefix = "hand")
    {
        var d = DateTime.Now;
        var stamp = $"{d:yyyyMMdd}-{d:HHmmss}";
        var bytes = RandomNumberGenerator.GetBytes(2);
        return $"{prefix}-{stamp}-{Convert.ToHexString(bytes).ToLowerInvariant()}";
    }

    /// <summary>Read last N lines of flow log as parsed objects (for debugging).</summary>
    public static List<JsonObject> Read(string file = null, int limit = 500, string traceId = null, bool onlyErrors = false)
    {
        file ??= DefaultFlowLogPath;
        var lines = ReadLines(file);
        if (lines.Count > limit) lines = lines.Skip(lines.Count - limit).ToList();
        var output = new List<JsonObject>();
        foreach (var l in lines)
        {
            try
            {
                if (JsonNode.Parse(l) is not JsonObject o) continue;
                if (traceId != null && Js.GetString(o["trace_id"]) != traceId) continue;
                if (onlyErrors)
                {
                    var phase = Js.GetString(o["phase"]);
                    var hasError = o.TryGetPropertyValue("error", out var e) && e != null;
                    if (phase != "error" && !hasError) continue;
                }
                output.Add(o);
            }
            catch
            {
                // skip malformed line
            }
        }
        return output;
    }
}

/// <summary>Logger bound to one trace + module; every call writes one JSONL line immediately.</summary>
public sealed class FlowLogger
{
    public string File { get; }
    public string TraceId { get; }
    public string Module { get; }

    public FlowLogger(string file = null, string traceId = null, string module = "hand")
    {
        File = file ?? TftPaths.DefaultFlowLog;
        TraceId = traceId ?? FlowLog.MakeTraceId();
        Module = module ?? "hand";
    }

    public JsonObject Event(string eventName, string phase, JsonNode data = null, string actionId = null, long? latencyMs = null, JsonNode errorNode = null)
    {
        try
        {
            var input = new JsonObject
            {
                ["trace_id"] = TraceId,
                ["module"] = Module,
                ["event"] = eventName,
                ["phase"] = phase,
                ["data"] = data ?? new JsonObject(),
                ["action_id"] = actionId,
                ["latency_ms"] = latencyMs.HasValue ? JsonValue.Create(latencyMs.Value) : null,
                ["error"] = errorNode,
            };
            return FlowLog.Append(input, File);
        }
        catch
        {
            return null;
        }
    }

    public JsonObject Ok(string eventName, JsonNode data = null, string actionId = null, long? latencyMs = null)
        => Event(eventName, "ok", data, actionId, latencyMs);

    public JsonObject Start(string eventName, JsonNode data = null, string actionId = null, long? latencyMs = null)
        => Event(eventName, "start", data, actionId, latencyMs);

    public JsonObject Warn(string eventName, JsonNode data = null, string actionId = null, long? latencyMs = null)
        => Event(eventName, "warn", data, actionId, latencyMs);

    public JsonObject Error(string eventName, HandError err, JsonNode data = null, string actionId = null, long? latencyMs = null, string stageOverride = null)
    {
        var code = !string.IsNullOrEmpty(err?.Code) ? err.Code : "error";
        var message = !string.IsNullOrEmpty(err?.Message) ? err.Message : (err?.ToString() ?? "error");
        var stage = !string.IsNullOrEmpty(err?.Stage) ? err.Stage : (stageOverride ?? eventName);
        var errorNode = new JsonObject
        {
            ["code"] = code,
            ["message"] = message,
            ["stage"] = stage,
            ["retryable"] = err?.Retryable ?? false,
            ["details"] = err?.Details?.DeepClone() ?? new JsonObject(),
        };
        return Event(eventName, "error", data ?? new JsonObject(), actionId, latencyMs, errorNode);
    }

    public JsonObject Error(string eventName, Exception ex, JsonNode data = null, string actionId = null, long? latencyMs = null, string stageOverride = null)
    {
        var he = ex as HandError;
        if (he != null) return Error(eventName, he, data, actionId, latencyMs, stageOverride);
        return Error(eventName, new HandError("error", ex?.Message ?? "error", stage: stageOverride ?? eventName), data, actionId, latencyMs, stageOverride);
    }
}
