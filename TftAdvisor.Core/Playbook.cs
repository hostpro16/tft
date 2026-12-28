using System.Text.Json.Nodes;

namespace TftAdvisor.Core;

public sealed class PlaybookData
{
    public bool Enabled { get; set; }
    public Dictionary<string, JsonObject> Comps { get; set; } = new();
    public string Patch { get; set; }
    public string Reason { get; set; }
    public string File { get; set; }
}

public static class Playbook
{
    private static string _cacheKey;
    private static PlaybookData _cacheValue;
    private static readonly object Gate = new();

    private static int? RoundKey(string rid)
    {
        var m = System.Text.RegularExpressions.Regex.Match(rid ?? "", @"^(\d+)-(\d+)$");
        return m.Success ? int.Parse(m.Groups[1].Value) * 10 + int.Parse(m.Groups[2].Value) : null;
    }
    private static bool ValidRound(string v) => System.Text.RegularExpressions.Regex.IsMatch(v ?? "", @"^\d+-\d+$");

    private static bool ValidComp(JsonNode c)
    {
        if (c is not JsonObject o) return false;
        if (o.TryGetPropertyValue("levelRounds", out var lr) && lr is not null)
        {
            if (lr is not JsonObject lro) return false;
            foreach (var kv in lro)
            {
                if (!(double.TryParse(kv.Key, out var lv) && lv >= 1 && lv <= 10) || !ValidRound(kv.Value?.ToString())) return false;
            }
        }
        if (o.TryGetPropertyValue("roll", out var roll) && roll is not null)
        {
            if (roll is not JsonObject ro) return false;
            var lvl = JsonUtil.Num(ro, "level") ?? 0;
            if (lvl < 1 || lvl > 10) return false;
            var from = JsonUtil.Str(ro, "fromRound");
            if (!string.IsNullOrEmpty(from) && !ValidRound(from)) return false;
            var fg = JsonUtil.Num(ro, "floorGold");
            if (fg == null && ro.ContainsKey("floorGold") && ro["floorGold"] != null) return false;
        }
        if (o.TryGetPropertyValue("itemOrder", out var io) && io is not null)
        {
            if (io is not JsonObject ioObj) return false;
            foreach (var kv in ioObj)
            {
                if (kv.Value is not JsonArray arr || arr.Any(x => x is not JsonValue)) return false;
            }
        }
        if (o.TryGetPropertyValue("augments", out var aug) && aug is not null)
        {
            if (aug is not JsonArray arr || arr.Any(x => x is not JsonValue)) return false;
        }
        return true;
    }

    public static PlaybookData Load(string dir = null, string kbPatch = null)
    {
        dir ??= Config.PlaybookDir;
        if (Environment.GetEnvironmentVariable("TFT_PLAYBOOK") == "0") return new PlaybookData { Reason = "TFT_PLAYBOOK=0" };
        var file = Path.Combine(dir, "index.json");
        if (!File.Exists(file)) return new PlaybookData { Reason = "missing" };
        var mtime = File.GetLastWriteTimeUtc(file).Ticks;
        var key = $"{file}:{mtime}:{kbPatch}";
        lock (Gate)
        {
            if (_cacheKey == key && _cacheValue != null) return _cacheValue;
        }
        JsonNode raw;
        try { raw = JsonUtil.ParseFile(file); }
        catch (Exception e)
        {
            Log.Warn("playbook()", "index.json lỗi JSON — bỏ qua playbook: " + e.Message);
            return new PlaybookData { Reason = "invalid-json" };
        }
        if (raw is not JsonObject o || JsonUtil.Obj(o, "comps") == null)
            return new PlaybookData { Reason = "invalid-shape" };
        var patch = JsonUtil.Str(o, "patch");
        if (!string.IsNullOrEmpty(kbPatch) && !string.IsNullOrEmpty(patch) && patch != kbPatch)
        {
            Log.Warn("playbook()", $"playbook patch {patch} khác KB {kbPatch} — bỏ qua", new { file });
            return new PlaybookData { Reason = "patch-mismatch", Patch = patch };
        }
        var comps = new Dictionary<string, JsonObject>();
        foreach (var kv in JsonUtil.Obj(o, "comps"))
        {
            if (kv.Value is JsonObject comp && ValidComp(comp)) comps[kv.Key] = comp;
            else Log.Warn("playbook()", "bỏ qua comp playbook không hợp lệ: " + kv.Key);
        }
        var value = new PlaybookData { Enabled = comps.Count > 0, Comps = comps, Patch = patch, File = file };
        lock (Gate) { _cacheKey = key; _cacheValue = value; }
        return value;
    }

    public static JsonObject For(PlaybookData pb, string compId)
    {
        if (pb == null || !pb.Enabled || compId == null) return null;
        return pb.Comps.TryGetValue(compId.ToString(), out var c) ? c : null;
    }

    public static int? BenchmarkLevel(PlaybookData pb, string compId, string roundId)
    {
        var pbc = For(pb, compId);
        var lr = JsonUtil.Obj(pbc, "levelRounds");
        if (lr == null || lr.Count == 0) return null;
        var cur = RoundKey(roundId);
        if (cur == null) return null;
        (int rk, int level)? best = null;
        foreach (var kv in lr)
        {
            var rk = RoundKey(kv.Value?.ToString());
            if (rk == null || rk > cur) continue;
            if (!int.TryParse(kv.Key, out var lvl)) continue;
            if (best == null || rk > best.Value.rk || (rk == best.Value.rk && lvl > best.Value.level)) best = (rk.Value, lvl);
        }
        return best?.level;
    }

    public static JsonObject RollRule(PlaybookData pb, string compId)
    {
        var pbc = For(pb, compId);
        var r = JsonUtil.Obj(pbc, "roll");
        if (r == null) return null;
        return new JsonObject
        {
            ["level"] = JsonUtil.Num(r, "level") ?? 7,
            ["fromRound"] = JsonUtil.Str(r, "fromRound") ?? "1-1",
            ["floorGold"] = JsonUtil.Num(r, "floorGold") ?? 10,
        };
    }
}
