// Calibration profile for the hand layer (brain_eye_hand hand/docs/ARCHITECTURE.md §4-5).
using System.Text;
using System.Text.Json.Nodes;

namespace TftAdvisor.Core.Hand;

public sealed class HandProfile
{
    public int Schema { get; set; } = HandProfileSchema.ProfileSchema;
    public string UpdatedAt { get; set; }
    public JsonObject Fingerprint { get; set; }
    public Dictionary<string, JsonObject> Gestures { get; set; } = new();
    public JsonObject Elements { get; set; } = new();

    public JsonObject GesturesToJson()
    {
        var o = new JsonObject();
        foreach (var kv in Gestures) o[kv.Key] = kv.Value?.DeepClone();
        return o;
    }

    public JsonObject ToJson() => new()
    {
        ["schema"] = Schema,
        ["updated_at"] = UpdatedAt,
        ["fingerprint"] = Fingerprint?.DeepClone() ?? new JsonObject(),
        ["gestures"] = GesturesToJson(),
        ["elements"] = Elements?.DeepClone() ?? new JsonObject(),
    };
}

public sealed class ProfileLoadResult
{
    public HandProfile Profile { get; set; }
    public bool Exists { get; set; }
    public string File { get; set; }
}

public sealed class DragSample
{
    public double T { get; set; }
    public double X { get; set; }
    public double Y { get; set; }

    public DragSample() { }
    public DragSample(double t, double x, double y) { T = t; X = x; Y = y; }
}

public static class HandProfileSchema
{
    public const int ProfileSchema = 1;

    public static string DefaultProfilePath => TftPaths.DefaultProfilePath;

    public static Dictionary<string, JsonObject> DefaultGestures()
    {
        return new Dictionary<string, JsonObject>
        {
            ["click"] = new JsonObject { ["hover_ms"] = 40, ["hold_ms"] = 35, ["settle_ms"] = 120 },
            ["right_click"] = new JsonObject { ["hover_ms"] = 40, ["hold_ms"] = 35, ["settle_ms"] = 120 },
            ["double_click"] = new JsonObject { ["hover_ms"] = 40, ["hold_ms"] = 35, ["double_delay_ms"] = 110, ["settle_ms"] = 200 },
            ["drag"] = new JsonObject
            {
                ["speed_px_per_ms"] = 1.8, ["min_ms"] = 120, ["max_ms"] = 900, ["steps"] = 8,
                ["hover_ms"] = 40, ["hold_before_move_ms"] = 20, ["step_pause_ms"] = 8, ["settle_ms"] = 180,
            },
            ["press_key"] = new JsonObject { ["key_hold_ms"] = 35, ["settle_ms"] = 60 },
        };
    }

    public static JsonObject DefaultDragTemplate() => (JsonObject)DefaultGestures()["drag"].DeepClone();

    public static JsonObject DefaultClickTemplate() => (JsonObject)DefaultGestures()["click"].DeepClone();

    public static JsonObject DefaultDoubleClickTemplate() => (JsonObject)DefaultGestures()["double_click"].DeepClone();

    public static JsonObject DefaultPressKeyTemplate() => (JsonObject)DefaultGestures()["press_key"].DeepClone();

    public static string IsoNow() => DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", System.Globalization.CultureInfo.InvariantCulture);

    public static HandProfile DefaultProfile(double width = 2560, double height = 1440, double? hudScale = 100)
    {
        return new HandProfile
        {
            Schema = ProfileSchema,
            UpdatedAt = IsoNow(),
            Fingerprint = HandGeometry.ProfileFingerprint("tft", width, height, hudScale ?? 100),
            Gestures = DefaultGestures(),
            Elements = new JsonObject(),
        };
    }

    private static double FinitePositive(double? v, double fallback)
        => v.HasValue && double.IsFinite(v.Value) && v.Value > 0 ? v.Value : fallback;

    private static JsonObject CloneObj(JsonObject o)
    {
        var copy = new JsonObject();
        if (o == null) return copy;
        foreach (var kv in o) copy[kv.Key] = kv.Value?.DeepClone();
        return copy;
    }

    /// <summary>Validate + fill defaults; never throws — returns normalized profile.</summary>
    public static HandProfile NormalizeProfile(JsonObject raw)
    {
        var baseline = DefaultProfile();
        if (raw == null) return baseline;

        var output = new HandProfile
        {
            Schema = ProfileSchema,
            UpdatedAt = Js.GetString(raw["updated_at"]) ?? baseline.UpdatedAt,
            Fingerprint = CloneObj(baseline.Fingerprint),
            Gestures = new Dictionary<string, JsonObject>(),
            Elements = raw["elements"] is JsonObject el ? CloneObj(el) : new JsonObject(),
        };
        if (raw["fingerprint"] is JsonObject fpRaw)
        {
            foreach (var kv in fpRaw) output.Fingerprint[kv.Key] = kv.Value?.DeepClone();
        }

        var defaults = DefaultGestures();
        foreach (var (name, def) in defaults)
        {
            var src = (raw["gestures"] as JsonObject)?[name] as JsonObject ?? new JsonObject();
            var g = CloneObj(def);
            foreach (var kv in src)
            {
                if (Js.TryNumber(kv.Value, out var num) && double.IsFinite(num) && num >= 0)
                    g[kv.Key] = Js.NumNode(num);
                else if (kv.Key == "calibrated" && Js.GetBool(kv.Value).HasValue)
                    g[kv.Key] = Js.GetBool(kv.Value).Value;
            }
            foreach (var k in new[] { "speed_px_per_ms", "steps", "min_ms", "max_ms" })
            {
                if (!def.ContainsKey(k)) continue;
                var defVal = Js.NumberOrNull(def[k]) ?? 0;
                var curVal = Js.NumberOrNull(g[k]);
                g[k] = Js.NumNode(FinitePositive(curVal, defVal));
            }
            output.Gestures[name] = g;
        }
        return output;
    }

    public static HandProfile NormalizeProfile(HandProfile raw) => raw == null ? DefaultProfile() : NormalizeProfile(raw.ToJson());

    public static ProfileLoadResult LoadProfile(string file = null)
    {
        file ??= DefaultProfilePath;
        try
        {
            var text = File.ReadAllText(file, Encoding.UTF8);
            var raw = JsonNode.Parse(text) as JsonObject;
            return new ProfileLoadResult { Profile = raw != null ? NormalizeProfile(raw) : DefaultProfile(), Exists = true, File = file };
        }
        catch
        {
            return new ProfileLoadResult { Profile = DefaultProfile(), Exists = false, File = file };
        }
    }

    public static HandProfile SaveProfile(HandProfile profile, string file = null)
    {
        file ??= DefaultProfilePath;
        var normalized = NormalizeProfile(profile);
        normalized.UpdatedAt = IsoNow();
        var dir = Path.GetDirectoryName(Path.GetFullPath(file));
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        File.WriteAllText(file, normalized.ToJson().ToJsonString(Js.Indented) + "\n", new UTF8Encoding(false));
        return normalized;
    }

    public static HandProfile SaveProfile(JsonObject profile, string file = null)
        => SaveProfile(NormalizeProfile(profile), file);

    /// <summary>Derive a drag gesture template from raw pointer samples captured during a real user drag.</summary>
    public static JsonObject BuildGestureTemplate(List<DragSample> samples, JsonObject fallback = null)
    {
        fallback ??= DefaultDragTemplate();
        var result = CloneObj(fallback);
        var pts = (samples ?? new List<DragSample>())
            .Where(s => s != null && double.IsFinite(s.T) && double.IsFinite(s.X) && double.IsFinite(s.Y))
            .ToList();
        if (pts.Count < 2)
        {
            result["calibrated"] = false;
            return result;
        }
        var first = pts[0];
        var last = pts[^1];
        int firstMoveIdx = -1;
        for (int i = 1; i < pts.Count; i++)
        {
            if (Math.Sqrt(Math.Pow(pts[i].X - first.X, 2) + Math.Pow(pts[i].Y - first.Y, 2)) >= 3)
            {
                firstMoveIdx = i;
                break;
            }
        }
        var fallbackHold = Js.NumberOrNull(fallback["hold_before_move_ms"]) ?? 0;
        var holdBeforeMove = firstMoveIdx > 0
            ? Math.Max(5, Js.Round(pts[firstMoveIdx].T - first.T))
            : Js.Round(fallbackHold != 0 ? fallbackHold : 20);
        double dist = 0;
        int stepMoves = 0;
        for (int i = 1; i < pts.Count; i++)
        {
            var d = Math.Sqrt(Math.Pow(pts[i].X - pts[i - 1].X, 2) + Math.Pow(pts[i].Y - pts[i - 1].Y, 2));
            dist += d;
            if (d >= 2) stepMoves++;
        }
        var moveStart = firstMoveIdx > 0 ? pts[firstMoveIdx - 1].T : first.T;
        var moveMs = Math.Max(16, last.T - moveStart);
        var fallbackSpeed = Js.NumberOrNull(fallback["speed_px_per_ms"]) ?? 1.8;
        var speed = dist > 0 ? dist / moveMs : fallbackSpeed;
        speed = Math.Max(0.2, Math.Min(20, speed));
        var fallbackPause = Js.NumberOrNull(fallback["step_pause_ms"]) ?? 8;
        var fallbackSteps = Js.NumberOrNull(fallback["steps"]) ?? 8;
        var stepPause = stepMoves > 0
            ? Math.Max(1, Math.Min(50, Js.Round(moveMs / Math.Max(1, stepMoves))))
            : fallbackPause;
        result["speed_px_per_ms"] = Js.NumNode(Js.Round(speed * 100) / 100);
        result["steps"] = Js.NumNode(Math.Max(4, Math.Min(30, stepMoves > 0 ? stepMoves : fallbackSteps)));
        result["hold_before_move_ms"] = Js.NumNode(holdBeforeMove);
        result["step_pause_ms"] = Js.NumNode(stepPause);
        result["calibrated"] = true;
        result["samples"] = pts.Count;
        result["measured_distance_px"] = Js.NumNode(Js.Round(dist));
        result["measured_move_ms"] = Js.NumNode(moveMs);
        return result;
    }
}
