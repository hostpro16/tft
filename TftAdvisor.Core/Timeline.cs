using System.Text.Json.Nodes;

namespace TftAdvisor.Core;

public sealed class RoundInfo
{
    public string RoundId { get; set; }
    public int Stage { get; set; }
    public int Round { get; set; }
    public int Index { get; set; }
    public string Type { get; set; }
    public string TypeLabel { get; set; }
    public bool IsPve { get; set; }
    public bool IsCombat { get; set; }
    public bool IsCarousel { get; set; }
    public bool IsAugment { get; set; }
    public bool IsBoss { get; set; }
    public int PlanningSec { get; set; }
    public int EstElapsedSec { get; set; }
    public string EstClock { get; set; }
    public string NextAugment { get; set; }
    public string NextCarousel { get; set; }
    public string NextPve { get; set; }
    public List<string> NextRounds { get; set; } = new();
}

public static class Timeline
{
    private static readonly HashSet<string> PveTypes = new() { "krugs", "wolves", "raptors", "boss_stage5", "boss_stage6+", "encounter", "intro1", "intro2", "intro3" };
    public static readonly Dictionary<string, string> RoundTypeLabel = new()
    {
        ["augment"] = "Chọn Augment ★",
        ["combat"] = "Đấu người chơi (PvP)",
        ["carousel"] = "Carousel chọn đồ",
        ["krugs"] = "Quái Krugs (PvE)",
        ["wolves"] = "Sói (PvE)",
        ["raptors"] = "Quái Raptors (PvE)",
        ["boss_stage5"] = "Boss stage 5 (PvE)",
        ["boss_stage6+"] = "Boss cuối (PvE)",
        ["encounter"] = "Vòng mở đầu (PvE)",
        ["intro1"] = "Quái nhỏ (PvE)",
        ["intro2"] = "Quái nhỏ (PvE)",
        ["intro3"] = "Quái nhỏ (PvE)",
    };

    public static string LabelForType(string type) => type != null && RoundTypeLabel.TryGetValue(type, out var l) ? l : (string.IsNullOrEmpty(type) ? "Không rõ" : type);

    public static string NormalizeRoundId(GameState state)
    {
        if (state == null) return null;
        if (!string.IsNullOrEmpty(state.RoundId) && System.Text.RegularExpressions.Regex.IsMatch(state.RoundId, @"^\d+-\d+$")) return state.RoundId;
        if (state.Stage != null && state.Round != null)
        {
            var id = $"{(int)state.Stage}-{(int)state.Round}";
            if (System.Text.RegularExpressions.Regex.IsMatch(id, @"^\d+-\d+$")) return id;
        }
        return null;
    }

    private static (List<string> order, Dictionary<string, (int stage, int round, string type, int index)> byId) BuildMap(JsonNode tables)
    {
        var order = new List<string>();
        var byId = new Dictionary<string, (int stage, int round, string type, int index)>();
        var stages = JsonUtil.Arr(tables, "stages");
        if (stages != null)
        {
            foreach (var st in stages.OfType<JsonObject>())
            {
                var stage = (int)(JsonUtil.Num(st, "stage") ?? 0);
                var rounds = JsonUtil.Arr(st, "rounds");
                if (rounds == null) continue;
                foreach (var r in rounds.OfType<JsonObject>())
                {
                    var id = JsonUtil.Str(r, "id");
                    if (id == null) continue;
                    order.Add(id);
                    byId[id] = (stage, (int)(JsonUtil.Num(r, "round") ?? 0), JsonUtil.Str(r, "type"), 0);
                }
            }
        }
        for (int i = 0; i < order.Count; i++)
        {
            var v = byId[order[i]];
            byId[order[i]] = (v.stage, v.round, v.type, i + 1);
        }
        return (order, byId);
    }

    public static RoundInfo RoundInfoFor(string roundId, JsonNode tables)
    {
        var id = roundId ?? "";
        if (!System.Text.RegularExpressions.Regex.IsMatch(id, @"^\d+-\d+$")) return null;
        var (order, byId) = BuildMap(tables ?? new JsonObject());
        byId.TryGetValue(id, out var known);
        var parts = id.Split('-');
        int st = int.Parse(parts[0]), rd = int.Parse(parts[1]);
        int stage = known.stage != 0 ? known.stage : st;
        int round = known.round != 0 ? known.round : rd;
        string type = !string.IsNullOrEmpty(known.type) ? known.type : (st == 1 ? "intro" : "combat");
        int index = known.index != 0 ? known.index : (stage == 1 ? round : 4 + (stage - 2) * 7 + round);
        bool isPve = PveTypes.Contains(type);
        int pos = order.IndexOf(id);
        var upcoming = pos >= 0 ? order.Skip(pos + 1).ToList() : new List<string>();
        string nextAug = upcoming.FirstOrDefault(rid => byId.TryGetValue(rid, out var x) && x.type == "augment");
        string nextCar = upcoming.FirstOrDefault(rid => byId.TryGetValue(rid, out var x) && x.type == "carousel");
        string nextPve = upcoming.FirstOrDefault(rid => byId.TryGetValue(rid, out var x) && PveTypes.Contains(x.type));
        int est = Math.Max(0, (index - 1) * 60);
        return new RoundInfo
        {
            RoundId = id,
            Stage = stage,
            Round = round,
            Index = index,
            Type = type,
            TypeLabel = LabelForType(type),
            IsPve = isPve,
            IsCombat = type == "combat",
            IsCarousel = type == "carousel",
            IsAugment = type == "augment",
            IsBoss = type.StartsWith("boss"),
            PlanningSec = type == "carousel" ? 30 : isPve ? 20 : 30,
            EstElapsedSec = est,
            EstClock = FormatClock(est),
            NextAugment = nextAug,
            NextCarousel = nextCar,
            NextPve = nextPve,
            NextRounds = upcoming.Take(3).ToList(),
        };
    }

    public static string FormatClock(double sec)
    {
        int s = (int)Math.Max(0, Math.Round(sec));
        return $"{s / 60}:{s % 60:00}";
    }

    public static int? BenchmarkLevel(string roundId, string levelling = "Standard")
    {
        var m = System.Text.RegularExpressions.Regex.Match(roundId ?? "", @"^(\d+)-(\d+)$");
        if (!m.Success) return null;
        int stage = int.Parse(m.Groups[1].Value), round = int.Parse(m.Groups[2].Value);
        var lv = string.IsNullOrEmpty(levelling) ? "Standard" : levelling;
        if (stage <= 1) return 3;
        if (lv == "lvl 5") return Math.Min(stage >= 3 ? 5 : 4, BaseBenchmark(stage, round));
        if (lv == "lvl 6") return stage >= 3 ? 6 : BaseBenchmark(stage, round);
        if (lv == "lvl 7")
        {
            if (stage == 3 && round >= 2) return 7;
            if (stage >= 4) return 7;
            return BaseBenchmark(stage, round);
        }
        if (lv == "Fast 8")
        {
            if (stage == 4 && round >= 2) return 8;
            if (stage >= 5) return 8;
            return BaseBenchmark(stage, round);
        }
        if (lv == "Fast 9")
        {
            if (stage >= 5) return 9;
            if (stage == 4 && round >= 3) return 8;
            return BaseBenchmark(stage, round);
        }
        return BaseBenchmark(stage, round);
    }

    private static int BaseBenchmark(int stage, int round)
    {
        if (stage <= 1) return 3;
        if (stage == 2) return round <= 3 ? 4 : 5;
        if (stage == 3) return round == 1 ? 5 : 6;
        if (stage == 4) return 7;
        if (stage == 5) return 8;
        return 9;
    }

    public static double XpToNext(double level, JsonNode tables)
    {
        var bps = JsonUtil.Arr(JsonUtil.Obj(tables, "expPerLevel"), "ExpBreakpoints");
        double xp = 0;
        if (bps != null)
        {
            foreach (var row in bps)
            {
                if (row is JsonArray arr && arr.Count >= 2)
                {
                    var minLevel = arr[0]?.GetValue<double>() ?? 0;
                    var cost = arr[1]?.GetValue<double>() ?? 0;
                    if (level >= minLevel) xp = cost;
                }
            }
        }
        return xp > 0 ? xp : 0;
    }

    public static double GoldToLevel(double? level, double? targetLevel, JsonNode tables)
    {
        if (level == null || targetLevel == null || level >= targetLevel) return 0;
        double xp = 0;
        for (double l = level.Value; l < targetLevel.Value; l++) xp += XpToNext(l, tables);
        return Math.Ceiling(xp / 4) * 4;
    }

    public static List<string> DecisionMoments(RoundInfo info)
    {
        var outList = new List<string>();
        if (info == null) return outList;
        switch (info.RoundId)
        {
            case "2-1": outList.Add("★★★ AUGMENT #1 — quyết định cả trận: chọn 1 trong 3 augment để định hình hướng chơi (econ / tempo / trait / carry)."); break;
            case "3-2": outList.Add("★★★ AUGMENT #2 — chốt hướng đội hình; đây là cơ hội cuối để đổi hướng; mốc lvl 6."); break;
            case "4-1": outList.Add("★★★ 4-1 — stage quyết định: cân nhắc lên lvl 7/8 và roll tìm carry để ổn định máu."); break;
            case "4-2": outList.Add("★★★ AUGMENT #3 — power spike ngay lập tức: ưu tiên augment mạnh cho board hiện tại, bỏ qua augment kinh tế."); break;
            case "5-1": outList.Add("★★ Lvl 8 + roll tìm 4-cost (hoặc 2-sao 4-cost) để khoá top 4."); break;
        }
        if (outList.Count == 0)
        {
            if (info.IsCarousel) outList.Add("★★ Carousel: ưu tiên món đồ cho carry chính của comp đang nhắm.");
            else if (info.IsPve) outList.Add("★★ Vòng quái miễn phí (PvE): planning ngắn ~20s — ghép đồ, dọn bench, không roll.");
            else if (info.Stage == 1) outList.Add("★ Stage 1: lấy tướng, chơi board mạnh nhất, ghép đồ; chưa cần chốt comp.");
        }
        return outList;
    }
}
