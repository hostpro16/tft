// Shared JSON / number / error helpers for the Hand + Brain layers.
using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace TftAdvisor.Core.Hand;

/// <summary>Structured hand/brain error carrying a stable code and JSON details.</summary>
public sealed class HandError : Exception
{
    public string Code { get; }
    public JsonNode Details { get; }
    public bool Retryable { get; }
    public string Stage { get; }

    public HandError(string code, string message, JsonNode details = null, string stage = null, bool retryable = false, Exception inner = null)
        : base(message, inner)
    {
        Code = code;
        Details = details;
        Stage = stage;
        Retryable = retryable;
    }
}

/// <summary>JS-compatible helpers (number formatting, Math.round semantics, JSON options).</summary>
public static class Js
{
    public static readonly JsonSerializerOptions Compact = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = false,
    };

    public static readonly JsonSerializerOptions Indented = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = true,
    };

    /// <summary>JS Math.round for finite doubles (half towards +Infinity).</summary>
    public static double Round(double x) => Math.Floor(x + 0.5);

    public static long RoundLong(double x) => (long)Math.Floor(x + 0.5);

    /// <summary>Format a number like JS String(number).</summary>
    public static string Num(double v)
    {
        if (double.IsNaN(v)) return "NaN";
        if (double.IsPositiveInfinity(v)) return "Infinity";
        if (double.IsNegativeInfinity(v)) return "-Infinity";
        if (v == 0) return "0";
        return v.ToString("R", CultureInfo.InvariantCulture);
    }

    public static string Str(JsonNode node)
    {
        if (node == null) return null;
        if (node is JsonValue v)
        {
            if (v.TryGetValue<string>(out var s)) return s;
            if (TryNumber(v, out var d)) return Num(d);
            if (v.TryGetValue<bool>(out var b)) return b ? "true" : "false";
        }
        return node.ToJsonString(Compact);
    }

    public static bool TryNumber(JsonNode node, out double value)
    {
        value = 0;
        if (node is not JsonValue v) return false;
        if (v.TryGetValue<double>(out var d)) { value = d; return double.IsFinite(d); }
        if (v.TryGetValue<float>(out var f)) { value = f; return double.IsFinite(f); }
        if (v.TryGetValue<long>(out var l)) { value = l; return true; }
        if (v.TryGetValue<int>(out var i)) { value = i; return true; }
        if (v.TryGetValue<decimal>(out var m)) { value = (double)m; return true; }
        if (v.TryGetValue<short>(out var sh)) { value = sh; return true; }
        if (v.TryGetValue<byte>(out var by)) { value = by; return true; }
        return false;
    }

    public static double? NumberOrNull(JsonNode node)
    {
        return TryNumber(node, out var d) ? d : null;
    }

    public static bool IsTruthy(JsonNode node)
    {
        if (node == null) return false;
        if (node is JsonObject || node is JsonArray) return true;
        if (node is JsonValue v)
        {
            if (v.TryGetValue<bool>(out var b)) return b;
            if (v.TryGetValue<string>(out var s)) return s.Length > 0;
            if (TryNumber(v, out var d)) return d != 0 && !double.IsNaN(d);
        }
        return false;
    }

    public static string GetString(JsonNode node)
    {
        if (node is JsonValue v && v.TryGetValue<string>(out var s)) return s;
        return null;
    }

    public static bool? GetBool(JsonNode node)
    {
        if (node is JsonValue v && v.TryGetValue<bool>(out var b)) return b;
        return null;
    }

    public static JsonNode NumNode(double v) => JsonValue.Create(v);
    public static JsonNode IntNode(long v) => JsonValue.Create(v);

    public static JsonArray Arr(params JsonNode[] items) => new(items);

    public static JsonArray Numbers(params double[] items)
    {
        var a = new JsonArray();
        foreach (var n in items) a.Add(JsonValue.Create(n));
        return a;
    }

    public static JsonObject Obj(params (string Key, JsonNode Value)[] items)
    {
        var o = new JsonObject();
        foreach (var (k, v) in items) o[k] = v;
        return o;
    }

    public static JsonNode Clone(JsonNode node) => node?.DeepClone();

    public static string ToJson(JsonNode node, bool indented = false)
    {
        return node == null ? "null" : node.ToJsonString(indented ? Indented : Compact);
    }
}
