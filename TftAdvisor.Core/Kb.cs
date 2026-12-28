using System.Text.Json.Nodes;

namespace TftAdvisor.Core;

public sealed class Kb
{
    public string Dir { get; init; }
    public JsonObject Meta { get; init; }
    public JsonNode Tables { get; init; }
    public List<JsonObject> Comps { get; init; } = new();
    public List<JsonObject> ActiveComps { get; init; } = new();
    public List<JsonObject> Augments { get; init; } = new();
    public Dictionary<string, JsonObject> AugById { get; init; } = new();
    public Dictionary<string, JsonObject> CompAugments { get; init; } = new();
    public Dictionary<string, JsonObject> UnitsById { get; init; } = new();
    public Dictionary<string, JsonObject> TraitsById { get; init; } = new();
    public Dictionary<string, JsonObject> ItemsById { get; init; } = new();
    public JsonNode Percentiles { get; set; }
    private readonly Dictionary<string, List<JsonObject>> _unitsByName = new();
    private readonly Dictionary<string, List<JsonObject>> _traitsByName = new();
    private readonly Dictionary<string, List<JsonObject>> _itemsByName = new();
    private readonly Dictionary<string, List<JsonObject>> _augByName = new();
    private readonly Dictionary<string, JsonObject> _compIndex = new();
    public HashSet<string> UnitNamesEn { get; private set; } = new();
    public HashSet<string> AugmentNamesEn { get; private set; } = new();

    public static bool Exists(string dir = null)
    {
        dir ??= Config.KbDir;
        return File.Exists(Path.Combine(dir, "comps.json")) && File.Exists(Path.Combine(dir, "meta.json"));
    }

    private static void AddAlias(Dictionary<string, List<JsonObject>> map, string name, JsonObject value)
    {
        var k = JsonUtil.NormName(name);
        if (string.IsNullOrEmpty(k)) return;
        if (!map.TryGetValue(k, out var list)) map[k] = list = new List<JsonObject>();
        if (!list.Contains(value)) list.Add(value);
    }

    public static Kb Load(string dir = null)
    {
        dir ??= Config.KbDir;
        var meta = JsonUtil.TryParseFile(Path.Combine(dir, "meta.json")) as JsonObject;
        var compsFile = JsonUtil.TryParseFile(Path.Combine(dir, "comps.json")) as JsonObject;
        if (meta == null || compsFile == null) throw new InvalidOperationException($"KB chưa có trong {dir}. Chạy sync trước (npm run sync hoặc CLI sync).");
        var augFile = JsonUtil.TryParseFile(Path.Combine(dir, "augments.json")) as JsonObject;
        var compAugFile = JsonUtil.TryParseFile(Path.Combine(dir, "comp-augments.json")) as JsonObject;
        var unitsFile = JsonUtil.TryParseFile(Path.Combine(dir, "units.json")) as JsonObject;
        var traitsFile = JsonUtil.TryParseFile(Path.Combine(dir, "traits.json")) as JsonObject;
        var itemsFile = JsonUtil.TryParseFile(Path.Combine(dir, "items.json")) as JsonObject;
        var tables = JsonUtil.TryParseFile(Path.Combine(dir, "tables.json"));
        var percentilesFile = JsonUtil.TryParseFile(Path.Combine(dir, "percentiles.json")) as JsonObject;

        var kb = new Kb
        {
            Dir = dir,
            Meta = meta,
            Tables = tables,
            Comps = JsonUtil.Arr(compsFile, "comps")?.OfType<JsonObject>().ToList() ?? new(),
        };
        kb.ActiveComps.AddRange(kb.Comps.Where(c => !JsonUtil.Bool(c, "situational")));

        var unitsObj = JsonUtil.Obj(unitsFile, "units");
        if (unitsObj != null)
        {
            foreach (var kv in unitsObj)
            {
                if (kv.Value is not JsonObject u) continue;
                kb.UnitsById[kv.Key] = u;
                AddAlias(kb._unitsByName, JsonUtil.Str(u, "name"), u);
                AddAlias(kb._unitsByName, JsonUtil.Str(u, "nameVi"), u);
                var en = JsonUtil.Str(u, "name");
                if (!string.IsNullOrEmpty(en)) kb.UnitNamesEn.Add(en);
            }
        }
        var traitsObj = JsonUtil.Obj(traitsFile, "traits");
        if (traitsObj != null)
        {
            foreach (var kv in traitsObj)
            {
                if (kv.Value is not JsonObject t) continue;
                kb.TraitsById[kv.Key] = t;
                AddAlias(kb._traitsByName, JsonUtil.Str(t, "name"), t);
                AddAlias(kb._traitsByName, JsonUtil.Str(t, "nameVi"), t);
            }
        }
        var itemsObj = JsonUtil.Obj(itemsFile, "items");
        if (itemsObj != null)
        {
            foreach (var kv in itemsObj)
            {
                if (kv.Value is not JsonObject it) continue;
                kb.ItemsById[kv.Key] = it;
                AddAlias(kb._itemsByName, JsonUtil.Str(it, "name"), it);
                AddAlias(kb._itemsByName, JsonUtil.Str(it, "nameVi"), it);
            }
        }
        foreach (var a in JsonUtil.Arr(augFile, "augments")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>())
        {
            kb.Augments.Add(a);
            var id = JsonUtil.Str(a, "id");
            if (!string.IsNullOrEmpty(id)) kb.AugById[id] = a;
            AddAlias(kb._augByName, JsonUtil.Str(a, "name"), a);
            AddAlias(kb._augByName, JsonUtil.Str(a, "nameVi"), a);
            var en = JsonUtil.Str(a, "name");
            if (!string.IsNullOrEmpty(en)) kb.AugmentNamesEn.Add(en);
        }
        var compAugObj = JsonUtil.Obj(compAugFile, "compAugments");
        if (compAugObj != null)
        {
            foreach (var kv in compAugObj)
            {
                if (kv.Value is JsonObject m) kb.CompAugments[kv.Key] = m;
            }
        }
        foreach (var c in kb.Comps)
        {
            var id = JsonUtil.Str(c, "id");
            if (!string.IsNullOrEmpty(id)) kb._compIndex[id] = c;
        }
        kb.Percentiles = JsonUtil.Obj(percentilesFile, "percentiles");
        Log.Ok("loadKb()", "KB đã nạp", new
        {
            dir,
            set = JsonUtil.Str(meta, "set"),
            patch = JsonUtil.Str(meta, "patch"),
            comps = kb.Comps.Count,
            active = kb.ActiveComps.Count,
            augments = kb.Augments.Count,
            units = kb.UnitsById.Count,
        });
        return kb;
    }

    public long? SyncedAt => (long?)JsonUtil.Num(Meta, "syncedAt");
    public string Patch => JsonUtil.Str(Meta, "patch");
    public string SetName => JsonUtil.Str(Meta, "set");

    public JsonObject GetComp(string id) => id != null && _compIndex.TryGetValue(id, out var c) ? c : null;

    public JsonObject FindUnit(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var k = JsonUtil.NormName(name);
        if (_unitsByName.TryGetValue(k, out var arr)) return arr[0];
        foreach (var (uk, list) in _unitsByName)
        {
            if (!string.IsNullOrEmpty(uk) && (k == uk || k.StartsWith(uk + " ") || uk.StartsWith(k + " "))) return list[0];
        }
        return null;
    }

    public JsonObject FindAugment(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var k = JsonUtil.NormName(name);
        if (_augByName.TryGetValue(k, out var arr)) return arr[0];
        static string StripRoman(string s) => System.Text.RegularExpressions.Regex.Replace(s, " (i|ii|iii|iv)$", "");
        foreach (var (ak, list) in _augByName)
        {
            if (string.IsNullOrEmpty(ak)) continue;
            if (k == ak || k == StripRoman(ak) || ak == StripRoman(k)) return list[0];
        }
        return null;
    }

    public JsonObject FindTrait(string name) => _traitsByName.TryGetValue(JsonUtil.NormName(name), out var arr) ? arr[0] : null;

    public JsonObject FindItem(string name)
    {
        var k = JsonUtil.NormName(name);
        if (_itemsByName.TryGetValue(k, out var arr)) return arr[0];
        foreach (var (ik, list) in _itemsByName)
        {
            if (!string.IsNullOrEmpty(ik) && (k == ik || k.StartsWith(ik + " ") || ik.StartsWith(k + " "))) return list[0];
        }
        return null;
    }
}
