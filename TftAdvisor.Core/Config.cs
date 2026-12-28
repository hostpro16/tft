using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace TftAdvisor.Core;

public static class Config
{
    public static readonly string Root = FindRoot();
    public static readonly string KbDir = Env("TFT_KB_DIR") ?? Path.Combine(Root, "data", "kb");
    public static readonly string SessionsDir = Path.Combine(Root, "data", "sessions");
    public static readonly string HistoryDir = Env("TFT_HISTORY_DIR") ?? Path.Combine(Root, "data", "history");
    public static readonly string PlaybookDir = Env("TFT_PLAYBOOK_DIR") ?? Path.Combine(Root, "data", "playbook");
    public static readonly string LogsDir = Path.Combine(Root, "data", "logs");
    public static readonly string LogFile = Path.Combine(LogsDir, "app.log");
    public static readonly string HandFlowLog = Env("TFT_HAND_LOG") ?? Path.Combine(LogsDir, "hand-flow.jsonl");
    public static readonly string HandProfile = Env("TFT_HAND_PROFILE") ?? Path.Combine(Root, "data", "hand", "profile.json");

    public static readonly string OpenRouterUrl = "https://openrouter.ai/api/v1/chat/completions";
    public static readonly string OpenRouterDecisionsUrl =
        ((Env("OPENROUTER_BASE_URL") ?? "https://openrouter.ai/api/v1").TrimEnd('/')) + "/decisions";
    public static readonly string[] OpenRouterModels =
        (Env("TFT_OPENROUTER_MODELS") ?? "deepseek/deepseek-v4.1-flash-1214,google/gemini-3.1-flash-lite")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    public static readonly string[] OpenCodeModels =
        (Env("TFT_VISION_MODELS") ?? Env("TFT_VISION_MODEL") ?? "deploy/deepseek-v4.1-flash-1214")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    public static readonly string OpenCodeBin = Env("TFT_OPENCODE_BIN") ?? "";
    public static readonly int OpenRouterMaxTokens = IntEnv("TFT_OPENROUTER_MAX_TOKENS", 800);
    public static readonly int OpenRouterTimeoutMs = IntEnv("TFT_OPENROUTER_TIMEOUT_MS", 25000);
    public static readonly int OpenCodeParseTimeoutMs = IntEnv("TFT_PARSE_TIMEOUT_MS", 45000);
    public static readonly int OpenCodeNarrativeTimeoutMs = IntEnv("TFT_NARRATIVE_TIMEOUT_MS", 25000);
    public static readonly bool CacheSameShot = Env("TFT_TOKEN_CACHE") != "0";
    public static readonly bool DryRun = Env("TFT_HAND_DRY") == "1";

    public static readonly Dictionary<string, string> Hotkeys = new()
    {
        ["sync"] = "F5",
        ["analyze"] = "F8",
        ["scout"] = "F9",
        ["newGame"] = "F6",
        ["toggle"] = "F7",
    };

    public static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = false,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static readonly JsonSerializerOptions JsonPretty = new(JsonOpts) { WriteIndented = true };

    private static string FindRoot()
    {
        var env = Env("TFT_ROOT");
        if (!string.IsNullOrWhiteSpace(env)) return Path.GetFullPath(env);
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            if (Directory.Exists(Path.Combine(dir.FullName, "data", "kb")) || File.Exists(Path.Combine(dir.FullName, "AGENTS.md")))
                return dir.FullName;
            dir = dir.Parent;
        }
        return Directory.GetCurrentDirectory();
    }

    private static string Env(string name)
    {
        var v = Environment.GetEnvironmentVariable(name);
        return string.IsNullOrWhiteSpace(v) ? null : v;
    }

    private static int IntEnv(string name, int def)
    {
        var v = Env(name);
        return int.TryParse(v, out var n) && n > 0 ? n : def;
    }
}

public static class JsonUtil
{
    public static JsonNode ParseFile(string path)
    {
        if (!File.Exists(path)) throw new FileNotFoundException(path);
        return JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8));
    }

    public static JsonNode TryParseFile(string path, JsonNode fallback = null)
    {
        try { return File.Exists(path) ? JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8)) : fallback; }
        catch { return fallback; }
    }

    public static JsonNode TryParse(string text)
    {
        try { return string.IsNullOrWhiteSpace(text) ? null : JsonNode.Parse(text); }
        catch { return null; }
    }

    /// <summary>Extract first valid JSON object/array from model text (strips markdown fences/prose).</summary>
    public static JsonNode ExtractJson(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var s = text.Trim();
        if (s.StartsWith("```"))
        {
            var start = s.IndexOf('\n');
            if (start >= 0) s = s[(start + 1)..];
            var end = s.LastIndexOf("```", StringComparison.Ordinal);
            if (end >= 0) s = s[..end];
            s = s.Trim();
        }
        var direct = TryParse(s);
        if (direct != null) return direct;
        for (int i = 0; i < s.Length; i++)
        {
            if (s[i] != '{' && s[i] != '[') continue;
            char open = s[i], close = open == '{' ? '}' : ']';
            int depth = 0; bool inStr = false; bool esc = false;
            for (int j = i; j < s.Length; j++)
            {
                char c = s[j];
                if (inStr)
                {
                    if (esc) esc = false;
                    else if (c == '\\') esc = true;
                    else if (c == '"') inStr = false;
                    continue;
                }
                if (c == '"') { inStr = true; continue; }
                if (c == open) depth++;
                else if (c == close)
                {
                    depth--;
                    if (depth == 0)
                    {
                        var candidate = TryParse(s.Substring(i, j - i + 1));
                        if (candidate != null) return candidate;
                        break;
                    }
                }
            }
        }
        return null;
    }

    public static string NormName(string s)
    {
        if (string.IsNullOrEmpty(s)) return "";
        string formD = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var ch in formD)
        {
            var cat = System.Globalization.CharUnicodeInfo.GetUnicodeCategory(ch);
            if (cat != System.Globalization.UnicodeCategory.NonSpacingMark) sb.Append(ch);
        }
        var t = sb.ToString().Normalize(NormalizationForm.FormC).ToLowerInvariant();
        t = t.Replace("đ", "d").Replace("’", "").Replace("'", "").Replace("`", "");
        var sb2 = new StringBuilder();
        bool lastSpace = false;
        foreach (var c in t)
        {
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) { sb2.Append(c); lastSpace = false; }
            else if (!lastSpace) { sb2.Append(' '); lastSpace = true; }
        }
        return sb2.ToString().Trim();
    }

    public static string Str(JsonNode n, string key, string def = null) => n is JsonObject o && o.TryGetPropertyValue(key, out var v) && v != null ? (v is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : v.ToString()) : def;
    public static double? Num(JsonNode n, string key)
    {
        if (n is not JsonObject o || !o.TryGetPropertyValue(key, out var v) || v == null) return null;
        if (v is JsonValue jv)
        {
            if (jv.TryGetValue<double>(out var d)) return d;
            if (jv.TryGetValue<int>(out var i)) return i;
            if (jv.TryGetValue<long>(out var l)) return l;
            if (jv.TryGetValue<string>(out var s) && double.TryParse(s, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var parsed)) return parsed;
        }
        return null;
    }
    public static bool Bool(JsonNode n, string key, bool def = false)
    {
        if (n is not JsonObject o || !o.TryGetPropertyValue(key, out var v) || v == null) return def;
        if (v is JsonValue jv)
        {
            if (jv.TryGetValue<bool>(out var b)) return b;
            if (jv.TryGetValue<string>(out var s)) return s.Equals("true", StringComparison.OrdinalIgnoreCase);
        }
        return def;
    }
    public static JsonArray Arr(JsonNode n, string key) => n is JsonObject o && o.TryGetPropertyValue(key, out var v) ? v as JsonArray : null;
    public static JsonObject Obj(JsonNode n, string key) => n is JsonObject o && o.TryGetPropertyValue(key, out var v) ? v as JsonObject : null;
    public static JsonObject Obj(JsonNode n) => n as JsonObject;
    public static List<string> StrList(JsonNode n, string key) => Arr(n, key)?.Select(x => x?.ToString()).Where(x => !string.IsNullOrWhiteSpace(x)).ToList() ?? new();
    public static double Round4(double x) => Math.Round(x * 10000) / 10000;
}

public sealed class SimpleFileLogger
{
    private static readonly object Gate = new();
    private readonly string _file;
    public SimpleFileLogger(string file = null) { _file = file ?? Config.LogFile; }

    public void Log(string level, string fn, string msg, object data = null)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
            var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} | {level,-5} | {fn} | {msg}";
            if (data != null) line += " | " + JsonSerializer.Serialize(data, Config.JsonOpts);
            lock (Gate) File.AppendAllText(_file, line + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }
    public void Step(string fn, string msg, object data = null) => Log("STEP", fn, msg, data);
    public void Ok(string fn, string msg, object data = null) => Log("OK", fn, msg, data);
    public void Info(string fn, string msg, object data = null) => Log("INFO", fn, msg, data);
    public void Warn(string fn, string msg, object data = null) => Log("WARN", fn, msg, data);
    public void Error(string fn, string msg, Exception ex = null, object data = null) => Log("ERROR", fn, msg + (ex != null ? ": " + ex.Message : ""), data);
}

public static class Log
{
    public static SimpleFileLogger Default { get; } = new();
    public static void Step(string fn, string msg, object data = null) => Default.Step(fn, msg, data);
    public static void Ok(string fn, string msg, object data = null) => Default.Ok(fn, msg, data);
    public static void Info(string fn, string msg, object data = null) => Default.Info(fn, msg, data);
    public static void Warn(string fn, string msg, object data = null) => Default.Warn(fn, msg, data);
    public static void Error(string fn, string msg, Exception ex = null, object data = null) => Default.Error(fn, msg, ex, data);
}
