// Pure gesture planning (no Win32): turns a calibrated gesture template + pixel points into a timed path.
using System.Text.Json.Nodes;

namespace TftAdvisor.Core.Hand;

public sealed class DragPoint
{
    public int X { get; set; }
    public int Y { get; set; }
    public double WaitMs { get; set; }

    public JsonObject ToJson() => new() { ["x"] = X, ["y"] = Y, ["waitMs"] = WaitMs };
}

public sealed class DragPlan
{
    public ScreenPoint FromPx { get; set; }
    public ScreenPoint ToPx { get; set; }
    public double DistancePx { get; set; }
    public double SpeedPxPerMs { get; set; }
    public double DurationMs { get; set; }
    public int Steps { get; set; }
    public List<DragPoint> Points { get; set; } = new();
    public double HoverMs { get; set; }
    public double HoldBeforeMoveMs { get; set; }
    public double StepPauseMs { get; set; }
    public double SettleMs { get; set; }
}

public sealed class ClickPlan
{
    public int Count { get; set; }
    public double HoverMs { get; set; }
    public double HoldMs { get; set; }
    public double GapMs { get; set; }
    public double SettleMs { get; set; }
}

public sealed class KeyPlan
{
    public double HoldMs { get; set; }
    public double SettleMs { get; set; }
}

public static class GesturePlanner
{
    private static JsonObject MergeTemplate(JsonObject defaults, JsonObject template)
    {
        var merged = new JsonObject();
        foreach (var kv in defaults) merged[kv.Key] = kv.Value?.DeepClone();
        if (template != null)
        {
            foreach (var kv in template) merged[kv.Key] = kv.Value?.DeepClone();
        }
        return merged;
    }

    // JS Number(v) || fallback: non-finite/zero falls back.
    private static double NumOr(JsonObject obj, string key, double fallback)
    {
        if (obj != null && Js.TryNumber(obj[key], out var d) && !double.IsNaN(d) && d != 0) return d;
        return fallback;
    }

    private static double NumOrZero(JsonObject obj, string key)
    {
        if (obj != null && Js.TryNumber(obj[key], out var d) && !double.IsNaN(d)) return d;
        return 0;
    }

    /// <summary>Plan a drag path between two screen pixels.</summary>
    public static DragPlan PlanDrag(ScreenPoint fromPx, ScreenPoint toPx, JsonObject template = null)
    {
        var defaults = HandProfileSchema.DefaultDragTemplate();
        var tpl = MergeTemplate(defaults, template);
        double dx = toPx.X - fromPx.X;
        double dy = toPx.Y - fromPx.Y;
        var distancePx = Js.Round(Math.Sqrt(dx * dx + dy * dy) * 100) / 100;
        var defaultSpeed = Js.NumberOrNull(defaults["speed_px_per_ms"]) ?? 1.8;
        var speed = Math.Max(0.1, NumOr(tpl, "speed_px_per_ms", defaultSpeed));
        var minMs = Math.Max(16, NumOr(tpl, "min_ms", 120));
        var maxMs = Math.Max(minMs, NumOr(tpl, "max_ms", 900));
        var durationMs = Js.Round(Math.Max(minMs, Math.Min(maxMs, distancePx / speed)));
        var steps = (int)Math.Max(1, Js.Round(NumOr(tpl, "steps", 8)));
        var stepPauseMs = Math.Max(1, Js.Round(NumOr(tpl, "step_pause_ms", 8)));
        var points = new List<DragPoint>();
        for (int i = 1; i <= steps; i++)
        {
            var x = (int)Js.Round(fromPx.X + (dx * i) / steps);
            var y = (int)Js.Round(fromPx.Y + (dy * i) / steps);
            points.Add(new DragPoint { X = x, Y = y, WaitMs = stepPauseMs });
        }
        if (points.Count > 0)
        {
            points[^1].X = (int)Js.Round(toPx.X);
            points[^1].Y = (int)Js.Round(toPx.Y);
        }
        return new DragPlan
        {
            FromPx = new ScreenPoint((int)Js.Round(fromPx.X), (int)Js.Round(fromPx.Y)),
            ToPx = new ScreenPoint((int)Js.Round(toPx.X), (int)Js.Round(toPx.Y)),
            DistancePx = distancePx,
            SpeedPxPerMs = speed,
            DurationMs = durationMs,
            Steps = steps,
            Points = points,
            HoverMs = Math.Max(0, NumOrZero(tpl, "hover_ms")),
            HoldBeforeMoveMs = Math.Max(0, NumOrZero(tpl, "hold_before_move_ms")),
            StepPauseMs = stepPauseMs,
            SettleMs = Math.Max(0, NumOrZero(tpl, "settle_ms")),
        };
    }

    /// <summary>Plan a click (count=1 or 2) with calibrated hover/hold/settle timings.</summary>
    public static ClickPlan PlanClick(int count = 1, JsonObject template = null, JsonObject doubleTemplate = null)
    {
        if (count >= 2)
        {
            var t = MergeTemplate(HandProfileSchema.DefaultDoubleClickTemplate(), doubleTemplate);
            return new ClickPlan
            {
                Count = 2,
                HoverMs = NumOrZero(t, "hover_ms"),
                HoldMs = NumOrZero(t, "hold_ms"),
                GapMs = NumOrZero(t, "double_delay_ms"),
                SettleMs = NumOrZero(t, "settle_ms"),
            };
        }
        var t1 = MergeTemplate(HandProfileSchema.DefaultClickTemplate(), template);
        return new ClickPlan
        {
            Count = 1,
            HoverMs = NumOrZero(t1, "hover_ms"),
            HoldMs = NumOrZero(t1, "hold_ms"),
            GapMs = 0,
            SettleMs = NumOrZero(t1, "settle_ms"),
        };
    }

    /// <summary>Plan a key tap (key_hold_ms + settle_ms).</summary>
    public static KeyPlan PlanKey(JsonObject template = null, double? holdMs = null)
    {
        var t = MergeTemplate(HandProfileSchema.DefaultPressKeyTemplate(), template);
        var defaultHold = NumOrZero(t, "key_hold_ms");
        return new KeyPlan
        {
            HoldMs = holdMs.HasValue ? Math.Max(5, holdMs.Value) : defaultHold,
            SettleMs = NumOrZero(t, "settle_ms"),
        };
    }
}
