using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace TftAdvisor.Core;

public static class MetaSync
{
    private const string ApiBase = "https://api-hc.metatft.com";
    private const string DataBase = "https://data.metatft.com";
    private const long FreshMs = 60 * 60 * 1000;
    private static readonly string[] FilterRanks = { "CHALLENGER", "DIAMOND", "GRANDMASTER", "MASTER" };
    private const string FilterQueue = "1100";
    private const int FilterDays = 3;
    private static readonly HttpClient Http = CreateClient();

    private static HttpClient CreateClient()
    {
        var c = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        c.DefaultRequestHeaders.TryAddWithoutValidation("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36");
        c.DefaultRequestHeaders.TryAddWithoutValidation("origin", "https://www.metatft.com");
        c.DefaultRequestHeaders.TryAddWithoutValidation("referer", "https://www.metatft.com/");
        return c;
    }

    private static async Task<JsonNode> GetJsonAsync(string url, Action<string> log = null)
    {
        Exception last = null;
        for (int attempt = 0; attempt < 3; attempt++)
        {
            try
            {
                var r = await Http.GetAsync(url);
                var text = await r.Content.ReadAsStringAsync();
                if (!r.IsSuccessStatusCode) throw new Exception($"HTTP {(int)r.StatusCode} for {url}");
                return JsonNode.Parse(text);
            }
            catch (Exception e)
            {
                last = e;
                await Task.Delay(400 * (attempt + 1));
            }
        }
        throw last ?? new Exception("unknown error");
    }

    private static async Task<JsonNode> TryGetJsonAsync(string url)
    {
        try { return await GetJsonAsync(url); } catch { return null; }
    }

    public static (double count, double top4Rate, double winRate, double avgPlace) StatsFromPlaces(JsonArray places, double? count = null)
    {
        var p = new double[8];
        double NumOf(JsonNode n)
        {
            if (n is JsonValue v)
            {
                if (v.TryGetValue<double>(out var d)) return d;
                if (v.TryGetValue<int>(out var i)) return i;
                if (v.TryGetValue<long>(out var l)) return l;
                if (v.TryGetValue<string>(out var s) && double.TryParse(s, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var parsed)) return parsed;
            }
            return 0;
        }
        if (places != null)
        {
            for (int i = 0; i < 8 && i < places.Count; i++) p[i] = NumOf(places[i]);
        }
        double sum = p.Sum();
        double n = count != null && count > 0 ? count.Value : sum;
        if (n == 0) return (0, 0, 0, 8);
        double top4 = (p[0] + p[1] + p[2] + p[3]) / n;
        double win = p[0] / n;
        double avg = 0;
        for (int i = 0; i < 8; i++) avg += p[i] * (i + 1);
        avg /= n;
        return (n, Math.Round(top4 * 10000) / 10000, Math.Round(win * 10000) / 10000, Math.Round(avg * 10000) / 10000);
    }

    public static List<string> ParseUnitsString(string s) => (s ?? "").Split(',').Select(x => x.Trim()).Where(x => x.Length > 0).ToList();
    public static List<string> ParseAmpUnits(string s) => (s ?? "").Split(new[] { '&', ',' }, StringSplitOptions.RemoveEmptyEntries).Select(x => x.Trim()).Where(x => x.Length > 0).ToList();
    public static List<(string id, int count)> ParseTraitsString(string s)
    {
        var res = new List<(string, int)>();
        foreach (var raw in ParseUnitsString(s))
        {
            var m = System.Text.RegularExpressions.Regex.Match(raw, @"^(.*)_(\d+)$");
            if (m.Success) res.Add((m.Groups[1].Value, int.Parse(m.Groups[2].Value)));
            else res.Add((raw, 1));
        }
        return res;
    }
    public static bool IsSituational(JsonObject cluster, Dictionary<string, JsonObject> itemsById)
    {
        if ((JsonUtil.Str(cluster, "name_string") ?? "").Contains("Augment")) return true;
        if (JsonUtil.Arr(cluster, "top_itemNames") is JsonArray topItems)
        {
            foreach (var t in topItems.OfType<JsonObject>())
            {
                if ((JsonUtil.Num(t, "pcnt") ?? 0) < 0.5) continue;
                var id = JsonUtil.Str(t, "itemNames");
                if (id != null && itemsById.TryGetValue(id, out var it) && JsonUtil.StrList(it, "tags").Contains("Emblem")) return true;
            }
        }
        return false;
    }

    public static string DetectLatestPatch(JsonNode gamesJson)
    {
        var rows = JsonUtil.Arr(gamesJson, "games")?.OfType<JsonObject>().ToList() ?? new();
        var ranked = rows.Where(r =>
        {
            var srq = JsonUtil.Arr(r, "srq");
            return srq != null && srq.Count > 2 && srq[2]?.ToString() == FilterQueue;
        }).ToList();
        if (ranked.Count == 0) return null;
        int minDay = ranked.Min(r => (int)(JsonUtil.Num(r, "day") ?? int.MaxValue));
        var totals = new Dictionary<string, double>();
        foreach (var r in ranked)
        {
            if ((int)(JsonUtil.Num(r, "day") ?? 0) != minDay) continue;
            var p = string.Concat(JsonUtil.StrList(r, "patch"));
            totals[p] = (totals.TryGetValue(p, out var v) ? v : 0) + (JsonUtil.Num(r, "count") ?? 0);
        }
        return totals.OrderByDescending(kv => kv.Value).Select(kv => kv.Key).FirstOrDefault();
    }

    public static string BuildDisplayName(JsonNode cluster, Dictionary<string, JsonObject> unitById, Dictionary<string, JsonObject> traitById)
    {
        var scored = JsonUtil.Arr(cluster, "name")?.OfType<JsonObject>().ToList() ?? new();
        var traits = scored.Where(n => JsonUtil.Str(n, "type") == "trait").Take(2).Select(n =>
        {
            var id = JsonUtil.Str(n, "name");
            return id != null && traitById.TryGetValue(id, out var t) ? JsonUtil.Str(t, "name") ?? id : id;
        });
        var units = scored.Where(n => JsonUtil.Str(n, "type") == "unit").Take(2).Select(n =>
        {
            var id = JsonUtil.Str(n, "name");
            return id != null && unitById.TryGetValue(id, out var u) ? JsonUtil.Str(u, "name") ?? id : id;
        });
        var parts = traits.Concat(units).Where(x => !string.IsNullOrEmpty(x)).ToList();
        if (parts.Count > 0) return string.Join(" · ", parts);
        return string.Join(" · ", ParseUnitsString(JsonUtil.Str(cluster, "name_string")).Select(id => unitById.TryGetValue(id, out var u) ? JsonUtil.Str(u, "name") ?? id : id).Take(3));
    }

    private static Dictionary<string, JsonObject> ByApiName(JsonNode list)
    {
        var map = new Dictionary<string, JsonObject>();
        if (list is JsonArray arr)
            foreach (var o in arr.OfType<JsonObject>())
            {
                var id = JsonUtil.Str(o, "apiName");
                if (id != null) map[id] = o;
            }
        return map;
    }
    private static Dictionary<string, string> ViNames(JsonNode list)
    {
        var map = new Dictionary<string, string>();
        if (list is JsonArray arr)
            foreach (var o in arr.OfType<JsonObject>())
            {
                var id = JsonUtil.Str(o, "apiName");
                if (id != null) map[id] = JsonUtil.Str(o, "name");
            }
        return map;
    }

    public static async Task<JsonObject> RunSyncAsync(bool force = false, Action<string> log = null, string kbDir = null)
    {
        kbDir ??= Config.KbDir;
        log ??= m => Console.WriteLine(m);
        var metaPath = Path.Combine(kbDir, "meta.json");
        JsonObject oldMeta = null;
        try { if (File.Exists(metaPath)) oldMeta = JsonUtil.ParseFile(metaPath) as JsonObject; } catch { }
        if (!force && oldMeta != null)
        {
            var synced = (long?)(JsonUtil.Num(oldMeta, "syncedAt") ?? 0);
            if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - synced < FreshMs && File.Exists(Path.Combine(kbDir, "comps.json")))
            {
                log("[sync] KB còn mới — bỏ qua. Dùng --force để sync lại.");
                return oldMeta;
            }
        }
        log("[sync] 1/8 latest cluster…");
        var clusterInfo = await GetJsonAsync($"{ApiBase}/tft-comps-api/latest_cluster_id");
        var set = JsonUtil.Str(clusterInfo, "tft_set");
        var clusterId = JsonUtil.Str(clusterInfo, "cluster_id");
        string q = $"queue={FilterQueue}";
        string ranksParam = string.Join(",", FilterRanks);

        log("[sync] 2/8 lookups + game tables + patch…");
        var lookupsTask = GetJsonAsync($"{DataBase}/lookups/{set}_latest_en_us.json");
        var lookupsViTask = TryGetJsonAsync($"{DataBase}/lookups/{set}_latest_vi_vn.json");
        var tablesTask = GetJsonAsync($"{DataBase}/lookups/latest_{set}_tables.json");
        var gamesTask = GetJsonAsync($"{ApiBase}/tft-stat-api/games?days={FilterDays}");
        var compsDataTask = GetJsonAsync($"{ApiBase}/tft-comps-api/comps_data?{q}");
        var compsStatsTask = GetJsonAsync($"{ApiBase}/tft-comps-api/comps_stats?days={FilterDays}&{q}&rank={ranksParam}&cluster_id={clusterId}");
        await Task.WhenAll(lookupsTask, lookupsViTask, tablesTask, gamesTask, compsDataTask, compsStatsTask);
        var lookups = lookupsTask.Result;
        var lookupsVi = lookupsViTask.Result;
        var tablesRaw = tablesTask.Result;
        var games = gamesTask.Result;
        var compsData = compsDataTask.Result;
        var compsStats = compsStatsTask.Result;
        var patch = DetectLatestPatch(games);
        var vi = new
        {
            units = ViNames(JsonUtil.Arr(lookupsVi, "units")),
            traits = ViNames(JsonUtil.Arr(lookupsVi, "traits")),
            items = ViNames(JsonUtil.Arr(lookupsVi, "items")),
            augments = ViNames(JsonUtil.Arr(lookupsVi, "augments")),
        };
        string Vi(Dictionary<string, string> m, string k) => k != null && m.TryGetValue(k, out var v) ? v : null;
        var unitById = ByApiName(JsonUtil.Arr(lookups, "units"));
        var traitById = ByApiName(JsonUtil.Arr(lookups, "traits"));
        var itemById = ByApiName(JsonUtil.Arr(lookups, "items"));
        var augmentById = ByApiName(JsonUtil.Arr(lookups, "augments"));

        var detail = JsonUtil.Obj(JsonUtil.Obj(JsonUtil.Obj(compsData, "results"), "data"), "cluster_details");
        var statsByCluster = new Dictionary<string, JsonObject>();
        if (JsonUtil.Arr(compsStats, "results") is JsonArray statsArr)
            foreach (var row in statsArr.OfType<JsonObject>())
            {
                var cid = JsonUtil.Str(row, "cluster");
                if (cid != null) statsByCluster[cid] = row;
            }
        var allClusterIds = detail?.Select(kv => kv.Key).ToList() ?? new();
        double totalCount = statsByCluster.Values.Sum(r => JsonUtil.Num(r, "count") ?? 0);
        double gamesCount = totalCount / 8;
        if (gamesCount == 0) gamesCount = 1;

        log($"[sync] 3/8 chi tiết {allClusterIds.Count} comp…");
        var sem = new SemaphoreSlim(5);
        var detailTasks = allClusterIds.Select(async id =>
        {
            await sem.WaitAsync();
            try
            {
                var j = await GetJsonAsync($"{ApiBase}/tft-comps-api/comp_details?comp={id}&cluster_id={clusterId}");
                return (id, JsonUtil.Obj(j, "results") ?? new JsonObject());
            }
            catch (Exception e)
            {
                log($"[sync]   ! comp_details {id} lỗi: {e.Message}");
                return (id, new JsonObject());
            }
            finally { sem.Release(); }
        }).ToList();
        var compAugTask = TryGetJsonAsync($"{ApiBase}/tft-comps-api/comp_augment_tiers?cluster_id={clusterId}");
        var augTiersTask = TryGetJsonAsync($"{ApiBase}/tft-stat-api/augments_tiers");
        var unitStatsTask = TryGetJsonAsync($"{ApiBase}/tft-stat-api/units?days={FilterDays}&{q}&rank={ranksParam}");
        var percentilesTask = TryGetJsonAsync($"{ApiBase}/tft-stat-api/percentiles");
        await Task.WhenAll(detailTasks.Cast<Task>().Append(compAugTask).Append(augTiersTask).Append(unitStatsTask).Append(percentilesTask));
        var detailsById = detailTasks.ToDictionary(t => t.Result.id, t => t.Result.Item2);
        var compAugMap = JsonUtil.Obj(compAugTask.Result, "results") ?? new JsonObject();
        if (compAugMap.Count == 0 && allClusterIds.Count > 0)
        {
            log("[sync]   comp_augment_tiers trả rỗng — thử gọi từng comp…");
            try
            {
                var j = await GetJsonAsync($"{ApiBase}/tft-comps-api/comp_augment_tiers?cluster_id={clusterId}&comp={allClusterIds[0]}");
                compAugMap = JsonUtil.Obj(j, "results") ?? new JsonObject();
            }
            catch { }
        }

        log("[sync] 4/8 ghép comps…");
        var comps = new JsonArray();
        foreach (var id in allClusterIds)
        {
            if (detail?[id] is not JsonObject c) continue;
            if (!statsByCluster.TryGetValue(id, out var statsRow) || (JsonUtil.Num(statsRow, "count") ?? 0) == 0) continue;
            detailsById.TryGetValue(id, out var d);
            d ??= new JsonObject();
            var units = new JsonArray();
            foreach (var uid in ParseUnitsString(JsonUtil.Str(c, "units_string")))
            {
                unitById.TryGetValue(uid, out var u);
                units.Add(new JsonObject { ["id"] = uid, ["name"] = JsonUtil.Str(u, "name") ?? uid, ["nameVi"] = Vi(vi.units, uid), ["cost"] = JsonUtil.Num(u, "cost") ?? 0 });
            }
            var traits = new JsonArray();
            foreach (var (tid, cnt) in ParseTraitsString(JsonUtil.Str(c, "traits_string")))
            {
                traitById.TryGetValue(tid, out var t);
                traits.Add(new JsonObject { ["id"] = tid, ["name"] = JsonUtil.Str(t, "name") ?? tid, ["nameVi"] = Vi(vi.traits, tid), ["count"] = cnt });
            }
            var buildsByUnit = new JsonObject();
            if (JsonUtil.Arr(c, "builds") is JsonArray builds)
            {
                foreach (var b in builds.OfType<JsonObject>())
                {
                    var unitId = JsonUtil.Str(b, "unit");
                    if (unitId == null) continue;
                    if (buildsByUnit[unitId] is not JsonArray arr) buildsByUnit[unitId] = arr = new JsonArray();
                    var itemIds = JsonUtil.StrList(b, "buildName");
                    var items = new JsonArray();
                    foreach (var iid in itemIds) items.Add(itemById.TryGetValue(iid, out var it) ? JsonUtil.Str(it, "name") ?? iid : iid);
                    arr.Add(new JsonObject
                    {
                        ["items"] = items, ["itemIds"] = JsonArrayFrom(itemIds), ["count"] = JsonUtil.Num(b, "count") ?? 0,
                        ["avg"] = JsonUtil.Num(b, "avg"), ["score"] = JsonUtil.Num(b, "score"), ["placeChange"] = JsonUtil.Num(b, "place_change"),
                    });
                }
                foreach (var key in buildsByUnit.Select(kv => kv.Key).ToList())
                {
                    var sorted = ((JsonArray)buildsByUnit[key]).OfType<JsonObject>().OrderByDescending(x => JsonUtil.Num(x, "count") ?? 0).Take(3).Select(x => x.DeepClone()).ToArray();
                    buildsByUnit[key] = new JsonArray(sorted);
                }
            }
            var unitItems = new JsonObject();
            if (JsonUtil.Arr(d, "itemNames") is JsonArray itemNames)
            {
                foreach (var it in itemNames.OfType<JsonObject>())
                {
                    var iid = JsonUtil.Str(it, "itemNames");
                    foreach (var urow in (JsonUtil.Arr(it, "units")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
                    {
                        var uid = JsonUtil.Str(urow, "units");
                        if (uid == null) continue;
                        if (unitItems[uid] is not JsonArray arr) unitItems[uid] = arr = new JsonArray();
                        arr.Add(new JsonObject
                        {
                            ["item"] = itemById.TryGetValue(iid, out var it2) ? JsonUtil.Str(it2, "name") ?? iid : iid,
                            ["itemId"] = iid, ["count"] = JsonUtil.Num(urow, "count") ?? 0, ["avg"] = JsonUtil.Num(urow, "avg"), ["pick"] = JsonUtil.Num(urow, "unit_pick"),
                        });
                    }
                }
                foreach (var key in unitItems.Select(kv => kv.Key).ToList())
                {
                    var sorted = ((JsonArray)unitItems[key]).OfType<JsonObject>().OrderByDescending(x => JsonUtil.Num(x, "count") ?? 0).Take(4).Select(x => x.DeepClone()).ToArray();
                    unitItems[key] = new JsonArray(sorted);
                }
            }
            var earlyOptions = new JsonObject();
            if (JsonUtil.Obj(d, "early_options") is JsonObject eo)
            {
                foreach (var kv in eo)
                {
                    var arrOut = new JsonArray();
                    if (kv.Value is JsonArray arr)
                    {
                        foreach (var e in arr.OfType<JsonObject>().OrderByDescending(x => JsonUtil.Num(x, "count") ?? 0).Take(4))
                        {
                            var ids = ParseAmpUnits(JsonUtil.Str(e, "unit_list"));
                            arrOut.Add(new JsonObject
                            {
                                ["units"] = JsonArrayFrom(ids.Select(uid => unitById.TryGetValue(uid, out var uu) ? JsonUtil.Str(uu, "name") ?? uid : uid)),
                                ["unitIds"] = JsonArrayFrom(ids), ["count"] = JsonUtil.Num(e, "count") ?? 0, ["avg"] = JsonUtil.Num(e, "avg"), ["win"] = JsonUtil.Num(e, "win"),
                            });
                        }
                    }
                    earlyOptions[kv.Key] = arrOut;
                }
            }
            string title = null;
            if (JsonUtil.Arr(d, "proComps") is JsonArray pro && pro.Count > 0)
                title = JsonUtil.Str(JsonUtil.Obj(JsonUtil.Obj(pro[0], "content"), "metadata"), "title");
            var scoredNames = JsonUtil.Arr(c, "name")?.OfType<JsonObject>().ToList() ?? new();
            var carryIds = scoredNames.Where(n => JsonUtil.Str(n, "type") == "unit").Select(n => JsonUtil.Str(n, "name")).Where(uid => uid != null && unitById.ContainsKey(uid)).ToList();
            var stats = StatsFromPlaces(JsonUtil.Arr(statsRow, "places"), JsonUtil.Num(statsRow, "count"));
            var comp = new JsonObject
            {
                ["id"] = id, ["name"] = BuildDisplayName(c, unitById, traitById), ["title"] = title, ["carryIds"] = JsonArrayFrom(carryIds),
                ["mainTraitIds"] = JsonArrayFrom(scoredNames.Where(n => JsonUtil.Str(n, "type") == "trait").Select(n => JsonUtil.Str(n, "name"))),
                ["levelling"] = JsonUtil.Str(c, "levelling") ?? "Standard", ["difficulty"] = JsonUtil.Num(c, "difficulty"),
                ["situational"] = IsSituational(c, itemById),
                ["stats"] = new JsonObject { ["count"] = stats.count, ["top4Rate"] = stats.top4Rate, ["winRate"] = stats.winRate, ["avgPlace"] = stats.avgPlace, ["pickRate"] = Math.Round((JsonUtil.Num(statsRow, "count") ?? 0) / gamesCount * 10000) / 10000 },
                ["units"] = units, ["traits"] = traits, ["builds"] = buildsByUnit, ["unitItems"] = unitItems,
                ["topItems"] = TopItems(c, itemById),
                ["stars"] = JsonArrayFrom(JsonUtil.StrList(c, "stars").Select(uid => unitById.TryGetValue(uid, out var u) ? JsonUtil.Str(u, "name") ?? uid : uid)),
                ["stars4"] = JsonArrayFrom(JsonUtil.StrList(c, "stars_4").Select(uid => unitById.TryGetValue(uid, out var u) ? JsonUtil.Str(u, "name") ?? uid : uid)),
                ["earlyOptions"] = earlyOptions,
                ["levelPlan"] = new JsonObject { ["levels"] = JsonUtil.Arr(d, "levels")?.DeepClone() ?? new JsonArray(), ["rerolls"] = JsonUtil.Obj(d, "rerolls")?.DeepClone() ?? new JsonObject(), ["finalLevels"] = JsonUtil.Arr(d, "final_levels")?.DeepClone() ?? new JsonArray(), ["positioning"] = JsonUtil.Obj(d, "positioning")?.DeepClone() },
                ["topAugments"] = TopAugments(c, augmentById),
            };
            comps.Add(comp);
        }
        var sortedComps = comps.OfType<JsonObject>().OrderByDescending(c => JsonUtil.Num(JsonUtil.Obj(c, "stats"), "top4Rate") ?? 0).Select(c => c.DeepClone()).ToArray();

        log("[sync] 5/8 augments + tier…");
        var globalTiers = new Dictionary<string, (string tier, List<string> tags)>();
        var tierContent = JsonUtil.Obj(JsonUtil.Obj(JsonUtil.Obj(augTiersTask.Result, "content"), "content")) ?? new JsonObject();
        if (JsonUtil.Arr(tierContent, "tierList") is JsonArray tierList)
        {
            foreach (var row in tierList.OfType<JsonObject>())
            {
                var label = JsonUtil.Str(row, "label");
                var tagsMap = JsonUtil.Obj(tierContent, "tags");
                foreach (var item in (JsonUtil.Arr(row, "content")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
                {
                    var type = JsonUtil.Str(item, "type");
                    if (!string.IsNullOrEmpty(type) && type != "augment") continue;
                    var id = JsonUtil.Str(item, "id");
                    if (id == null) continue;
                    var tagStr = JsonUtil.Str(tagsMap, id) ?? "";
                    globalTiers[id] = (label, tagStr.Split(',').Where(x => x.Length > 0).ToList());
                }
            }
        }
        var augmentOverrides = JsonUtil.Obj(JsonUtil.Obj(tablesRaw, "augmentTierDistribution"), "byRound") ?? new JsonObject();
        var augments = new JsonArray();
        if (JsonUtil.Arr(lookups, "augments") is JsonArray lookupAugs)
        {
            foreach (var a in lookupAugs.OfType<JsonObject>())
            {
                var id = JsonUtil.Str(a, "apiName");
                globalTiers.TryGetValue(id ?? "", out var gt);
                var ao = new JsonObject
                {
                    ["id"] = id, ["name"] = JsonUtil.Str(a, "name"), ["nameVi"] = Vi(vi.augments, id), ["desc"] = JsonUtil.Str(a, "desc") ?? "",
                    ["rarity"] = JsonUtil.Str(a, "rarity"), ["tags"] = JsonUtil.Arr(a, "tags")?.DeepClone() ?? new JsonArray(),
                    ["manualTags"] = JsonUtil.Arr(a, "manual_tags")?.DeepClone() ?? new JsonArray(),
                    ["associatedTraits"] = JsonUtil.Arr(a, "associatedTraits")?.DeepClone() ?? new JsonArray(),
                    ["tiers"] = gt.tier, ["tierTags"] = JsonArrayFrom(gt.tags ?? new()),
                };
                if (id != null && augmentOverrides.TryGetPropertyValue(id, out var ov) && ov != null) ao["roundTiers"] = ov.DeepClone();
                augments.Add(ao);
            }
        }
        var compAugments = new JsonObject();
        foreach (var kv in compAugMap)
        {
            if (kv.Value is not JsonObject row) continue;
            var map = new JsonObject();
            foreach (var a in (JsonUtil.Arr(row, "augments")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
            {
                var aid = JsonUtil.Str(a, "id");
                if (aid != null) map[aid] = JsonUtil.Str(a, "tier");
            }
            compAugments[kv.Key] = map;
        }

        log("[sync] 6/8 units + traits + items…");
        var unitStatsByUnit = new Dictionary<string, JsonObject>();
        if (JsonUtil.Arr(unitStatsTask.Result, "results") is JsonArray usr)
        {
            foreach (var r in usr.OfType<JsonObject>())
            {
                var uid = JsonUtil.Str(r, "unit");
                if (uid == null) continue;
                var s = StatsFromPlaces(JsonUtil.Arr(r, "places"));
                unitStatsByUnit[uid] = new JsonObject { ["count"] = s.count, ["top4Rate"] = s.top4Rate, ["winRate"] = s.winRate, ["avgPlace"] = s.avgPlace };
            }
        }
        var unitsObj = new JsonObject();
        foreach (var u in (JsonUtil.Arr(lookups, "units")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
        {
            var id = JsonUtil.Str(u, "apiName");
            unitStatsByUnit.TryGetValue(id ?? "", out var stats);
            unitsObj[id] = new JsonObject
            {
                ["id"] = id, ["name"] = JsonUtil.Str(u, "name"), ["nameVi"] = Vi(vi.units, id), ["cost"] = JsonUtil.Num(u, "cost") ?? 0,
                ["traits"] = JsonUtil.Arr(u, "traitApiNames")?.DeepClone() ?? JsonUtil.Arr(u, "traits")?.DeepClone() ?? new JsonArray(),
                ["stats"] = stats?.DeepClone(),
            };
        }
        var traitsObj = new JsonObject();
        foreach (var t in (JsonUtil.Arr(lookups, "traits")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
        {
            var id = JsonUtil.Str(t, "apiName");
            var desc = JsonUtil.Str(t, "desc") ?? "";
            if (desc.Length > 400) desc = desc[..400];
            traitsObj[id] = new JsonObject
            {
                ["id"] = id, ["name"] = JsonUtil.Str(t, "name"), ["nameVi"] = Vi(vi.traits, id), ["desc"] = desc,
                ["type"] = JsonUtil.Str(t, "type"), ["effects"] = JsonUtil.Arr(t, "effects")?.DeepClone() ?? new JsonArray(),
            };
        }
        var itemsObj = new JsonObject();
        foreach (var it in (JsonUtil.Arr(lookups, "items")?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
        {
            var id = JsonUtil.Str(it, "apiName");
            var desc = JsonUtil.Str(it, "desc") ?? "";
            if (desc.Length > 600) desc = desc[..600];
            var tags = JsonUtil.StrList(it, "tags");
            itemsObj[id] = new JsonObject
            {
                ["id"] = id, ["name"] = JsonUtil.Str(it, "name"), ["nameVi"] = Vi(vi.items, id), ["desc"] = desc,
                ["tags"] = JsonUtil.Arr(it, "tags")?.DeepClone() ?? new JsonArray(),
                ["composition"] = JsonUtil.Arr(it, "composition")?.DeepClone() ?? new JsonArray(),
                ["isEmblem"] = tags.Contains("Emblem"),
            };
        }
        var tables = new JsonObject
        {
            ["set"] = set, ["patch"] = patch,
            ["stages"] = JsonUtil.Arr(tablesRaw, "stages")?.DeepClone() ?? new JsonArray(),
            ["augmentRounds"] = JsonUtil.Arr(tablesRaw, "augmentRounds")?.DeepClone() ?? new JsonArray(),
            ["carouselRounds"] = JsonUtil.Arr(tablesRaw, "carouselRounds")?.DeepClone() ?? new JsonArray(),
            ["augmentTierDistribution"] = JsonUtil.Obj(tablesRaw, "augmentTierDistribution")?.DeepClone(),
            ["shopOdds"] = JsonUtil.Obj(tablesRaw, "shopOdds")?.DeepClone(),
            ["expPerLevel"] = JsonUtil.Obj(tablesRaw, "expPerLevel")?.DeepClone(),
            ["passiveIncome"] = JsonUtil.Obj(tablesRaw, "passiveIncome")?.DeepClone(),
            ["winStreakIncome"] = JsonUtil.Obj(tablesRaw, "winStreakIncome")?.DeepClone(),
            ["lossStreakIncome"] = JsonUtil.Obj(tablesRaw, "lossStreakIncome")?.DeepClone(),
            ["unitCost"] = JsonUtil.Obj(tablesRaw, "unitCost")?.DeepClone(),
        };
        var percentiles = new JsonObject();
        if (JsonUtil.Arr(percentilesTask.Result, "percentiles") is JsonArray pArr)
        {
            foreach (var p in pArr.OfType<JsonObject>())
            {
                if (JsonUtil.Str(p, "queue") != FilterQueue) continue;
                var lr = JsonUtil.Str(p, "last_round");
                if (lr == null) continue;
                JsonNode Safe(JsonNode v)
                {
                    if (v is JsonValue jv && jv.TryGetValue<string>(out var s)) { try { return JsonNode.Parse(s); } catch { return null; } }
                    return v?.DeepClone();
                }
                percentiles[lr] = new JsonObject { ["boardStrength"] = Safe(p["board_strength"]), ["damage"] = Safe(p["damage"]) };
            }
        }

        log("[sync] 7/8 ghi file…");
        Directory.CreateDirectory(kbDir);
        long syncedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var meta = new JsonObject
        {
            ["syncedAt"] = syncedAt, ["set"] = set, ["clusterId"] = clusterId, ["patch"] = patch,
            ["filter"] = new JsonObject { ["queue"] = "1100", ["queueLabel"] = "Ranked", ["days"] = FilterDays, ["daysLabel"] = "Last 3 Days", ["ranks"] = JsonArrayFrom(FilterRanks), ["rankLabel"] = "Diamond+", ["sort"] = "Top 4 Rate", ["hideSituational"] = true },
            ["counts"] = new JsonObject
            {
                ["comps"] = sortedComps.Length, ["situational"] = sortedComps.Count(c => JsonUtil.Bool(c, "situational")),
                ["augments"] = augments.Count, ["units"] = unitsObj.Count,
            },
        };
        void Write(string name, JsonNode data) => File.WriteAllText(Path.Combine(kbDir, name), data.ToJsonString(), new UTF8Encoding(false));
        Write("meta.json", meta);
        Write("comps.json", new JsonObject { ["generatedAt"] = syncedAt, ["set"] = set, ["patch"] = patch, ["comps"] = new JsonArray(sortedComps) });
        Write("augments.json", new JsonObject { ["generatedAt"] = syncedAt, ["augments"] = augments });
        Write("comp-augments.json", new JsonObject { ["generatedAt"] = syncedAt, ["compAugments"] = compAugments });
        Write("units.json", new JsonObject { ["generatedAt"] = syncedAt, ["units"] = unitsObj });
        Write("traits.json", new JsonObject { ["generatedAt"] = syncedAt, ["traits"] = traitsObj });
        Write("items.json", new JsonObject { ["generatedAt"] = syncedAt, ["items"] = itemsObj });
        Write("tables.json", tables);
        Write("percentiles.json", new JsonObject { ["generatedAt"] = syncedAt, ["percentiles"] = percentiles });
        log($"[sync] 8/8 xong: set {set}, patch {patch}, {sortedComps.Length} comp, {augments.Count} augment, {unitsObj.Count} unit → {kbDir}");
        return meta;
    }

    private static JsonArray JsonArrayFrom(IEnumerable<string> items)
    {
        var arr = new JsonArray();
        foreach (var s in items) arr.Add(s);
        return arr;
    }

    private static JsonArray TopItems(JsonObject c, Dictionary<string, JsonObject> itemById)
    {
        var arr = new JsonArray();
        if (JsonUtil.Arr(c, "top_itemNames") is JsonArray top)
        {
            foreach (var t in top.OfType<JsonObject>().Take(8))
            {
                var iid = JsonUtil.Str(t, "itemNames");
                arr.Add(new JsonObject
                {
                    ["id"] = iid, ["name"] = iid != null && itemById.TryGetValue(iid, out var it) ? JsonUtil.Str(it, "name") ?? iid : iid,
                    ["count"] = JsonUtil.Num(t, "count") ?? 0, ["avg"] = JsonUtil.Num(t, "avg"), ["pcnt"] = JsonUtil.Num(t, "pcnt"),
                });
            }
        }
        return arr;
    }
    private static JsonArray TopAugments(JsonObject c, Dictionary<string, JsonObject> augmentById)
    {
        var arr = new JsonArray();
        if (JsonUtil.Arr(c, "top_augments") is JsonArray top)
        {
            foreach (var a in top.OfType<JsonObject>().Take(8))
            {
                var id = JsonUtil.Str(a, "aug") ?? JsonUtil.Str(a, "id") ?? JsonUtil.Str(a, "name");
                arr.Add(new JsonObject
                {
                    ["id"] = id, ["name"] = id != null && augmentById.TryGetValue(id, out var au) ? JsonUtil.Str(au, "name") ?? id : id ?? JsonUtil.Str(a, "name"),
                    ["count"] = JsonUtil.Num(a, "count"), ["avg"] = JsonUtil.Num(a, "avg"),
                });
            }
        }
        return arr;
    }
}
