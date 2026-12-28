// TASK-02..05 playbooks (TASK-02-ONLY / TASK-05-ONLY): TFT in-game shop/XP/reroll/little-legend orb pickup.
// Timeline-aware: buy/reroll/XP only run in planning phase (never combat/carousel/augment waiting).
// Coordinates are normalized (u,v) in the TFT client area; vision returns fresh coords with fixed 16:9 fallback.
using System.Text.Json.Nodes;

namespace TftAdvisor.Core.Tasks;

public sealed class UvPoint
{
    public double U { get; set; }
    public double V { get; set; }
}

public sealed class InGameState
{
    public string Phase { get; set; } = "other"; // planning | combat | carousel | augment | loading | other
    public string Round { get; set; } = "";
    public double? Gold { get; set; }
    public double Confidence { get; set; }
    public string Note { get; set; } = "";
    public List<UvPoint> ShopSlots { get; set; } = new();
    public UvPoint Reroll { get; set; }
    public UvPoint BuyXp { get; set; }
    public List<UvPoint> Orbs { get; set; } = new();
}

public static class InGamePlaybook
{
    public const double MinConfidence = 0.4;

    /// <summary>Fallback TFT 16:9 client-area coordinates (calibrated 2560x1369, HUD scale 100) — TASK-02..04-ONLY.</summary>
    public static readonly UvPoint[] Tft9ShopSlots =
    {
        new() { U = 0.306, V = 0.911 },
        new() { U = 0.399, V = 0.911 },
        new() { U = 0.493, V = 0.911 },
        new() { U = 0.589, V = 0.911 },
        new() { U = 0.689, V = 0.911 },
    };
    public static readonly UvPoint Tft9Reroll = new() { U = 0.201, V = 0.949 };
    public static readonly UvPoint Tft9BuyXp = new() { U = 0.201, V = 0.874 };

    public const string VisionPrompt = """
Bạn đang xem ảnh chụp cửa sổ game Teamfight Tactics (TFT) trong trận.
Hãy nhận diện pha hiện tại của ván đấu và trả về DUY NHẤT một JSON (không markdown, không giải thích):
{"phase":"...","round":"...","gold":0,"confidence":0.0,"note":"...","shop_slots":[{"u":0.0,"v":0.0}],"reroll":{"u":0.0,"v":0.0},"buy_xp":{"u":0.0,"v":0.0},"orbs":[{"u":0.0,"v":0.0}]}

phase chọn một trong:
- "planning": đang chuẩn bị (bàn cờ yên, shop 5 ô hiện ở dưới, có đồng hồ đếm ngược).
- "combat": đang giao chiến (có đơn vị đánh nhau / thanh máu chiến đấu).
- "carousel": vòng luân chuyển (carousel vòng tròn ở giữa).
- "augment": màn chọn lõi/augment (3 thẻ lõi hiện giữa màn hình).
- "loading": màn tải/chuẩn bị vào trận.
- "other": khác.

round: chuỗi vòng hiện tại nếu thấy (vd "2-1", "3-2"), không thấy thì "".
gold: số vàng hiện tại nếu thấy, không thấy thì null.
shop_slots: 5 tâm ô tướng trong shop (từ trái sang phải), tọa độ chuẩn hóa 0..1 theo ảnh; nếu shop không hiện thì [].
reroll: tâm nút "Đổi lại" (reroll) nếu thấy; buy_xp: tâm nút "Mua XP" nếu thấy; không thấy thì null.
orbs: tâm các quả cầu/vật phẩm rơi trên sân (orb xoáy xanh/tím/vàng có dấu ? hoặc rương vật phẩm) để linh thú tới nhặt; không có thì [].
Chỉ trả JSON.
""";

    public static UvPoint ParseUv(JsonNode n)
    {
        if (n is not JsonObject o) return null;
        var u = JsonUtil.Num(o, "u");
        var v = JsonUtil.Num(o, "v");
        if (!u.HasValue || !v.HasValue || double.IsNaN(u.Value) || double.IsNaN(v.Value)) return null;
        if (u.Value < 0 || u.Value > 1 || v.Value < 0 || v.Value > 1) return null;
        return new UvPoint { U = u.Value, V = v.Value };
    }

    public static InGameState Parse(string text)
    {
        var node = JsonUtil.ExtractJson(text);
        if (node is not JsonObject o)
            return new InGameState { Phase = "other", Note = "vision_not_json", Confidence = 0 };
        var s = new InGameState
        {
            Phase = (JsonUtil.Str(o, "phase") ?? "other").Trim().ToLowerInvariant(),
            Round = JsonUtil.Str(o, "round") ?? "",
            Gold = JsonUtil.Num(o, "gold"),
            Confidence = JsonUtil.Num(o, "confidence") ?? 0,
            Note = JsonUtil.Str(o, "note") ?? "",
        };
        if (o["shop_slots"] is JsonArray slots)
        {
            foreach (var x in slots)
            {
                var p = ParseUv(x);
                if (p != null) s.ShopSlots.Add(p);
            }
        }
        s.Reroll = ParseUv(o["reroll"]);
        s.BuyXp = ParseUv(o["buy_xp"]);
        if (o["orbs"] is JsonArray orbs)
        {
            foreach (var x in orbs)
            {
                var p = ParseUv(x);
                if (p != null) s.Orbs.Add(p);
            }
            if (s.Orbs.Count > 12) s.Orbs = s.Orbs.Take(12).ToList();
        }
        if (s.ShopSlots.Count != 5) s.ShopSlots = Tft9ShopSlots.Select(p => new UvPoint { U = p.U, V = p.V }).ToList();
        return s;
    }

    /// <summary>Timeline gate: shop/XP/reroll actions are only valid in TFT planning phase.</summary>
    public static bool IsPlanning(InGameState s) => s != null && s.Phase == "planning";

    /// <summary>Calibrated TFT 16:9 button targets (reliable; vision json coords can drift a few %).</summary>
    public static UvPoint TargetFor(InGameState s, string action)
    {
        return action switch
        {
            "task-03" => Tft9Reroll,
            "task-04" => Tft9BuyXp,
            _ => null,
        };
    }

    public static UvPoint[] SlotsFor(InGameState s) => Tft9ShopSlots;
}
