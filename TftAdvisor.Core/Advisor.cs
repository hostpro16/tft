using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace TftAdvisor.Core;

public static class Advisor
{
    private static readonly Dictionary<string, double> TierVal = new() { ["S"] = 5, ["A"] = 4, ["B"] = 3, ["C"] = 2, ["D"] = 1 };
    private static readonly Dictionary<string, Dictionary<string, double>> Weights = new()
    {
        ["early"] = new() { ["meta"] = 0.14, ["unit"] = 0.52, ["trait"] = 0.1, ["item"] = 0.16, ["aug"] = 0.08 },
        ["mid"] = new() { ["meta"] = 0.3, ["unit"] = 0.28, ["trait"] = 0.1, ["item"] = 0.16, ["aug"] = 0.16 },
        ["late"] = new() { ["meta"] = 0.36, ["unit"] = 0.14, ["trait"] = 0.04, ["item"] = 0.2, ["aug"] = 0.26 },
    };
    private static double Clamp(double x, double a = 0, double b = 1) => Math.Max(a, Math.Min(b, x));
    private static double R4(double x) => Math.Round(x * 10000) / 10000;

    private sealed class OwnedUnit { public string Name; public double Weight; public double Star; public double Cost; public bool Known; }
    private sealed class OwnedData
    {
        public Dictionary<string, OwnedUnit> Units = new();
        public List<JsonObject> OwnedAugments = new();
        public List<(AugmentEntry raw, JsonObject aug)> OfferedAugments = new();
        public HashSet<string> CompletedItems = new();
    }
    internal sealed class CompCarryData { public string Id; public string Name; public double Cost; public List<CompBuild> Builds = new(); public JsonArray RawBuilds; }
    internal sealed class CompScore
    {
        public JsonObject Comp;
        public string CompId;
        public string Name;
        public double Score;
        public double MetaScore;
        public Dictionary<string, double> Fits = new();
        public int Contest;
        public List<string> MatchedUnits = new();
        public CompCarryData Carry;
        public List<string> Reasons = new();
    }

    public static string DisplayName(JsonObject comp)
    {
        if (comp == null) return "?";
        var lv = JsonUtil.Str(comp, "levelling");
        var suffix = !string.IsNullOrEmpty(lv) && lv != "Standard" ? $" ({lv})" : "";
        return $"{JsonUtil.Str(comp, "name") ?? "?"}{suffix}";
    }

    public static GameState NormalizeState(GameState raw)
    {
        var s = raw ?? new GameState();
        var state = new GameState
        {
            ScreenType = string.IsNullOrEmpty(s.ScreenType) ? "planning" : s.ScreenType,
            Stage = s.Stage,
            Round = s.Round,
            RoundId = s.RoundId,
            PlanningTimeLeftSec = s.PlanningTimeLeftSec,
            Level = s.Level,
            Xp = s.Xp,
            Gold = s.Gold,
            Hp = s.Hp,
            Streak = s.Streak,
            Shop = (s.Shop ?? new()).Where(u => u != null && !string.IsNullOrEmpty(u.Name)).ToList(),
            Board = (s.Board ?? new()).Where(u => u != null && !string.IsNullOrEmpty(u.Name)).ToList(),
            Bench = (s.Bench ?? new()).Where(u => u != null && !string.IsNullOrEmpty(u.Name)).ToList(),
            Items = (s.Items ?? new()).Where(x => !string.IsNullOrEmpty(x)).ToList(),
            Orbs = (s.Orbs ?? new()).Where(o => double.IsFinite(o.X) && double.IsFinite(o.Y)).Select(o => new OrbEntry { X = o.X, Y = o.Y }).ToList(),
            AugmentsOffered = (s.AugmentsOffered ?? new()).Where(a => a != null && !string.IsNullOrEmpty(a.Name)).ToList(),
            AugmentsOwned = (s.AugmentsOwned ?? new()).Where(x => !string.IsNullOrEmpty(x)).ToList(),
            Traits = (s.Traits ?? new()).Where(t => t != null && !string.IsNullOrEmpty(t.Name)).ToList(),
            ScoutedPlayer = s.ScoutedPlayer != null && s.ScoutedPlayer.Units != null ? s.ScoutedPlayer : null,
            Patch = s.Patch,
            GameEnded = s.GameEnded,
        };
        if (string.IsNullOrEmpty(state.RoundId)) state.RoundId = Timeline.NormalizeRoundId(state);
        var m = Regex.Match(state.RoundId ?? "", @"^(\d+)-(\d+)$");
        if (m.Success)
        {
            if (state.Stage == null) state.Stage = int.Parse(m.Groups[1].Value);
            if (state.Round == null) state.Round = int.Parse(m.Groups[2].Value);
        }
        return state;
    }

    private static List<JsonObject> CompUnits(JsonObject c) => JsonUtil.Arr(c, "units")?.OfType<JsonObject>().ToList() ?? new();
    private static List<JsonObject> CompTraits(JsonObject c) => JsonUtil.Arr(c, "traits")?.OfType<JsonObject>().ToList() ?? new();
    private static string CompId(JsonObject c) => JsonUtil.Str(c, "id");
    private static double CompTop4(JsonObject c) => JsonUtil.Num(JsonUtil.Obj(c, "stats"), "top4Rate") ?? 0;

    private static OwnedData CollectOwned(GameState state, Kb kb, List<string> warnings)
    {
        var data = new OwnedData();
        void Add(UnitEntry entry, double sourceWeight)
        {
            var raw = kb.FindUnit(entry.Name);
            var name = JsonUtil.Str(raw, "name") ?? entry.Name;
            var key = JsonUtil.NormName(name);
            if (raw == null) warnings.Add($"Không nhận ra tướng \"{entry.Name}\" trong kho tri thức — bỏ qua khi chấm điểm.");
            var cost = JsonUtil.Num(raw, "cost") ?? entry.Cost ?? 1;
            var star = entry.Star ?? 1;
            var weight = sourceWeight * (star >= 2 ? 1.3 : 1) * (cost >= 4 ? 1.15 : 1);
            if (!data.Units.TryGetValue(key, out var prev) || weight > prev.Weight)
                data.Units[key] = new OwnedUnit { Name = name, Weight = weight, Star = star, Cost = cost, Known = raw != null };
        }
        foreach (var u in state.Board) Add(u, 1.0);
        foreach (var u in state.Bench) Add(u, 0.8);
        foreach (var u in state.Shop) Add(u, 0.5);
        foreach (var name in state.AugmentsOwned)
        {
            var a = kb.FindAugment(name);
            if (a != null) data.OwnedAugments.Add(a);
            else warnings.Add($"Không nhận ra augment \"{name}\".");
        }
        foreach (var o in state.AugmentsOffered)
        {
            var a = kb.FindAugment(o.Name);
            if (a == null) warnings.Add($"Không nhận ra augment \"{o.Name}\" trong kho tri thức.");
            data.OfferedAugments.Add((o, a));
        }
        foreach (var u in state.Board) foreach (var it in u.Items ?? new()) data.CompletedItems.Add(JsonUtil.NormName(it));
        foreach (var it in state.Items) data.CompletedItems.Add(JsonUtil.NormName(it));
        return data;
    }

    private static CompCarryData CompCarry(JsonObject comp, Kb kb)
    {
        var carryIds = JsonUtil.StrList(comp, "carryIds");
        var units = CompUnits(comp);
        var ids = new List<string>();
        if (carryIds.Count > 0) ids.AddRange(carryIds);
        ids.AddRange(units.Select(u => JsonUtil.Str(u, "id")).Where(x => x != null));
        foreach (var id in ids)
        {
            var u = units.FirstOrDefault(x => JsonUtil.Str(x, "id") == id);
            if (u == null) continue;
            var builds = BuildsFor(comp, id);
            if (builds != null && builds.Count > 0)
                return new CompCarryData { Id = id, Name = JsonUtil.Str(u, "name"), Cost = JsonUtil.Num(u, "cost") ?? 0, Builds = builds.Select(b => new CompBuild { Items = b.Items, Count = b.Count, Avg = b.Avg }).ToList(), RawBuilds = JsonUtil.Arr(JsonUtil.Obj(comp, "builds"), id) };
        }
        return null;
    }

    private static List<(List<string> Items, double Count, double? Avg)> BuildsFor(JsonObject comp, string unitId)
    {
        var ui = JsonUtil.Obj(comp, "unitItems");
        if (ui != null && ui.TryGetPropertyValue(unitId, out var node) && node is JsonArray arr && arr.Count > 0)
        {
            var items = arr.Take(3).Select(x => JsonUtil.Str(x, "item")).Where(x => x != null).ToList();
            return new() { (items, JsonUtil.Num(arr[0], "count") ?? 0, JsonUtil.Num(arr[0], "avg")) };
        }
        var legacy = JsonUtil.Obj(comp, "builds");
        if (legacy != null && legacy.TryGetPropertyValue(unitId, out var leg) && leg is JsonArray larr && larr.Count > 0)
        {
            var outList = new List<(List<string>, double, double?)>();
            foreach (var b in larr.Take(2).OfType<JsonObject>())
                outList.Add((JsonUtil.StrList(b, "items"), JsonUtil.Num(b, "count") ?? 0, JsonUtil.Num(b, "avg")));
            return outList;
        }
        return null;
    }

    public static List<string> EarlyFrameFor(JsonObject comp, double level)
    {
        var earlyOptions = JsonUtil.Obj(comp, "earlyOptions");
        if (earlyOptions != null)
        {
            var keys = earlyOptions.Select(kv => int.TryParse(kv.Key, out var n) ? n : (int?)null).Where(n => n != null).Select(n => n!.Value).OrderBy(n => n).ToList();
            if (keys.Count > 0)
            {
                int lv = (int)level;
                int k = keys.Where(x => x <= lv).DefaultIfEmpty(keys[0]).Max();
                if (earlyOptions.TryGetPropertyValue(k.ToString(), out var arr) && arr is JsonArray ea && ea.Count > 0)
                {
                    var units = JsonUtil.StrList(JsonUtil.Obj(ea[0]), "units");
                    if (units.Count > 0) return units;
                }
            }
        }
        return CompUnits(comp).OrderBy(u => JsonUtil.Num(u, "cost") ?? 1).Take((int)Math.Max(3, level)).Select(u => JsonUtil.Str(u, "name")).Where(x => x != null).ToList();
    }

    public static double RollLevelFor(JsonObject comp, Kb kb)
    {
        var rerolls = JsonUtil.Obj(JsonUtil.Obj(comp, "levelPlan"), "rerolls");
        int? bestLevel = null; double bestRerolls = 0;
        if (rerolls != null)
        {
            foreach (var kv in rerolls)
            {
                if (!int.TryParse(kv.Key, out var n) || n < 1 || n > 10) continue;
                var v = JsonUtil.Num(kv.Value, "rerolls") ?? 0;
                if (v > bestRerolls) { bestRerolls = v; bestLevel = n; }
            }
        }
        if (bestLevel != null) return bestLevel.Value;
        var lv = JsonUtil.Str(comp, "levelling") ?? "";
        var m = Regex.Match(lv, @"(\d)");
        if (m.Success) return int.Parse(m.Groups[1].Value);
        return 8;
    }

    public static (JsonObject comp, double score, int hit, double ratio)? MapPlayerToComp(IEnumerable<string> units, Kb kb)
    {
        var names = (units ?? Enumerable.Empty<string>()).Where(x => !string.IsNullOrWhiteSpace(x)).ToList();
        var keys = new HashSet<string>(names.Select(JsonUtil.NormName).Where(x => !string.IsNullOrEmpty(x)));
        if (keys.Count < 3) return null;
        (JsonObject comp, double score, int hit, double ratio)? best = null;
        foreach (var c in kb.ActiveComps)
        {
            var cu = CompUnits(c);
            int hit = cu.Count(u => keys.Contains(JsonUtil.NormName(JsonUtil.Str(u, "name"))));
            if (hit < 3) continue;
            var ratio = (double)hit / Math.Max(1, cu.Count);
            var score = ratio * 0.7 + Math.Min(1, hit / 5.0) * 0.3;
            if (best == null || score > best.Value.score) best = (c, score, hit, ratio);
        }
        if (best != null && best.Value.ratio >= 0.33) return best;
        return null;
    }

    private static List<CompScore> ScoreComps(GameState state, Kb kb, SessionState session, RoundInfo info, OwnedData owned)
    {
        var active = kb.ActiveComps;
        if (active.Count == 0) return new();
        var top4s = active.Select(CompTop4).ToList();
        var minT4 = top4s.Min(); var maxT4 = top4s.Max();
        var span = maxT4 - minT4;
        if (span == 0) span = 1;
        int stage = (int)(info?.Stage ?? state.Stage ?? 1);
        var profile = stage <= 2 ? Weights["early"] : stage == 3 ? Weights["mid"] : Weights["late"];
        var lobbyList = session.Lobby.Values.ToList();

        var activeTraits = new Dictionary<string, double>();
        foreach (var t in state.Traits)
        {
            var tr = kb.FindTrait(t.Name);
            var key = JsonUtil.NormName(JsonUtil.Str(tr, "name") ?? t.Name);
            var cnt = t.Count ?? 1;
            activeTraits[key] = Math.Max(activeTraits.TryGetValue(key, out var v) ? v : 0, cnt);
        }

        var results = new List<CompScore>();
        foreach (var c in active)
        {
            var units = CompUnits(c);
            double got = 0, total = 0;
            var matchedUnits = new List<string>();
            foreach (var u in units)
            {
                var cw = 1 + Math.Max(0, (JsonUtil.Num(u, "cost") ?? 1) - 1) * 0.55;
                total += cw;
                var uname = JsonUtil.Str(u, "name");
                if (owned.Units.TryGetValue(JsonUtil.NormName(uname), out var o))
                {
                    got += cw * o.Weight;
                    matchedUnits.Add(uname);
                }
            }
            var unitFit = Clamp(got / (total * 0.6), 0, 1);

            double traitFit = 0;
            var matchedTraits = new List<string>();
            var traits = CompTraits(c);
            if (activeTraits.Count > 0 && traits.Count > 0)
            {
                double sum = 0;
                foreach (var tr in traits)
                {
                    var k = JsonUtil.NormName(JsonUtil.Str(tr, "name"));
                    var need = JsonUtil.Num(tr, "count") ?? 1;
                    var have = activeTraits.TryGetValue(k, out var hv) ? hv : 0;
                    if (have > 0)
                    {
                        sum += Math.Min(1, have / Math.Max(1, need));
                        matchedTraits.Add(JsonUtil.Str(tr, "name") ?? k);
                    }
                }
                traitFit = Clamp(sum / traits.Count, 0, 1);
            }

            var carry = CompCarry(c, kb);
            double itemFit = 0;
            var matchedItems = new List<string>();
            if (carry != null)
            {
                var buildItems = new HashSet<string>(carry.Builds.SelectMany(b => b.Items).Select(JsonUtil.NormName));
                int hit = 0;
                foreach (var it in owned.CompletedItems)
                    if (buildItems.Contains(it)) { hit++; matchedItems.Add(it); }
                itemFit = buildItems.Count > 0 ? Clamp(hit / (double)Math.Min(3, buildItems.Count), 0, 1) : 0;
            }

            double augFit = 0;
            var matchedAugs = new List<string>();
            if (owned.OwnedAugments.Count > 0)
            {
                var map = kb.CompAugments.TryGetValue(CompId(c), out var m) ? m : null;
                double sum = 0;
                foreach (var a in owned.OwnedAugments)
                {
                    var aid = JsonUtil.Str(a, "id");
                    var tier = JsonUtil.Str(map, aid) ?? JsonUtil.Str(a, "tiers");
                    if (tier != null && TierVal.TryGetValue(tier, out var val))
                    {
                        sum += val / 5;
                        matchedAugs.Add($"{JsonUtil.Str(a, "name")} ({tier})");
                    }
                }
                augFit = Clamp(sum / owned.OwnedAugments.Count, 0, 1);
            }

            var metaScore = Clamp((CompTop4(c) - minT4) / span, 0, 1);
            int contest = lobbyList.Count(p => p.CompId == CompId(c));
            double contestPenalty = contest == 0 ? 0 : contest == 1 ? 0.07 : 0.09 + 0.15 + (contest - 2) * 0.05;
            var score = profile["meta"] * metaScore + profile["unit"] * unitFit + profile["trait"] * traitFit + profile["item"] * itemFit + profile["aug"] * augFit - contestPenalty;

            var reasons = new List<string>();
            if (matchedUnits.Count > 0) reasons.Add($"có sẵn {string.Join(", ", matchedUnits.Take(4))}");
            if (matchedTraits.Count > 0) reasons.Add($"khớp trait {string.Join(", ", matchedTraits.Take(3))}");
            if (matchedItems.Count > 0) reasons.Add($"đồ khớp carry {string.Join(", ", matchedItems.Distinct().Take(3))}");
            if (matchedAugs.Count > 0) reasons.Add($"augment hợp: {string.Join(", ", matchedAugs.Take(2))}");
            if (contest > 0) reasons.Add($"bị {contest} người tranh");

            results.Add(new CompScore
            {
                Comp = c, CompId = CompId(c), Name = DisplayName(c), Score = R4(score), MetaScore = R4(metaScore),
                Fits = new() { ["unit"] = R4(unitFit), ["trait"] = R4(traitFit), ["item"] = R4(itemFit), ["aug"] = R4(augFit) },
                Contest = contest, MatchedUnits = matchedUnits, Carry = carry, Reasons = reasons,
            });
        }
        return results.OrderByDescending(x => x.Score).ToList();
    }

    private static bool IsEconAugment(JsonObject a)
    {
        var tags = (JsonUtil.StrList(a, "tags").Concat(JsonUtil.StrList(a, "manualTags"))).Aggregate("", (x, y) => x + " " + y).ToLowerInvariant();
        var desc = (JsonUtil.Str(a, "desc") ?? "").ToLowerInvariant();
        if (desc.Length > 80) desc = desc[..80];
        return Regex.IsMatch(tags, "economic|econ|gold|interest|income") || Regex.IsMatch(desc, @"gain \d+ gold|interest|gold");
    }
    private static bool IsTraitAugment(JsonObject a)
    {
        var tags = string.Join(" ", JsonUtil.StrList(a, "tags")).ToLowerInvariant();
        var desc = (JsonUtil.Str(a, "desc") ?? "").ToLowerInvariant();
        if (desc.Length > 120) desc = desc[..120];
        return JsonUtil.StrList(a, "associatedTraits").Count > 0 || Regex.IsMatch(tags, "trait|emblem") || Regex.IsMatch(desc, "emblem|trait");
    }

    internal static AugmentAdvice ScoreAugments(GameState state, Kb kb, List<CompScore> candidates, RoundInfo info, PlaybookData playbook = null)
    {
        if (state.AugmentsOffered.Count == 0) return null;
        var roundId = info?.RoundId ?? state.RoundId;
        var top = candidates.Take(3).ToList();
        var totalW = top.Sum(c => Math.Max(0.05, c.Score));
        if (totalW == 0) totalW = 1;
        var topCompId = top.FirstOrDefault()?.CompId;
        var pbComp = playbook != null && playbook.Enabled ? Playbook.For(playbook, topCompId) : null;
        var picks = new List<AugmentPick>();
        foreach (var o in state.AugmentsOffered)
        {
            var a = kb.FindAugment(o.Name);
            var rarity = o.Rarity ?? JsonUtil.Str(a, "rarity");
            if (a == null)
            {
                picks.Add(new AugmentPick { Name = o.Name, Known = false, Rarity = rarity, Score = 0, Verdict = "avoid", Why = "Không có trong kho tri thức — không dám đoán, tránh chọn nếu có lựa chọn khác." });
                continue;
            }
            var tier = JsonUtil.Str(a, "tiers");
            var tierScore = tier != null && TierVal.TryGetValue(tier, out var tv) ? tv / 5 : 0.45;
            double compFitRaw = 0;
            var compHits = new List<string>();
            foreach (var c in top)
            {
                var w = Math.Max(0.05, c.Score);
                var map = kb.CompAugments.TryGetValue(c.CompId, out var m) ? m : null;
                var t = JsonUtil.Str(map, JsonUtil.Str(a, "id"));
                var v = t != null && TierVal.TryGetValue(t, out var vv) ? vv : 0;
                compFitRaw += w * (v / 5);
                if (t == "S" || t == "A") compHits.Add($"{c.Name} ({t})");
            }
            var compFit = totalW > 0 ? Clamp(compFitRaw / totalW, 0, 1) : 0;
            var hay = JsonUtil.NormName($"{JsonUtil.Str(a, "name")} {JsonUtil.Str(a, "desc")} {string.Join(" ", JsonUtil.StrList(a, "tags"))} {string.Join(" ", JsonUtil.StrList(a, "associatedTraits"))}");
            double syn = 0;
            var synHits = new List<string>();
            var assoc = new HashSet<string>(JsonUtil.StrList(a, "associatedTraits"));
            foreach (var c in top)
            {
                var traits = CompTraits(c.Comp);
                if (assoc.Any(t => traits.Any(ct => JsonUtil.Str(ct, "id") == t))) syn += 0.6;
                foreach (var t in traits)
                {
                    var nt = JsonUtil.NormName(JsonUtil.Str(t, "name"));
                    if (!string.IsNullOrEmpty(nt) && hay.Contains(nt)) { syn += 0.4; synHits.Add(JsonUtil.Str(t, "name")); break; }
                }
                foreach (var u in CompUnits(c.Comp))
                {
                    var nu = JsonUtil.NormName(JsonUtil.Str(u, "name"));
                    if (!string.IsNullOrEmpty(nu) && hay.Contains(nu)) { syn += 0.3; synHits.Add(JsonUtil.Str(u, "name")); break; }
                }
            }
            var synergy = Clamp(syn, 0, 1);
            var econ = IsEconAugment(a);
            var traitish = IsTraitAugment(a);
            double phaseAdj = 0;
            var phaseNote = "";
            if (roundId == "2-1")
            {
                if (econ) { phaseAdj += 0.12; phaseNote = "augment kinh tế rất hợp ở 2-1 (còn cả trận để sinh lời)"; }
                if (traitish && rarity != "Prismatic") { phaseAdj -= 0.08; phaseNote = string.IsNullOrEmpty(phaseNote) ? "augment trait/unit ở 2-1 chỉ đáng chọn nếu Prismatic hoặc đã có tướng của trait" : phaseNote; }
            }
            else if (roundId == "3-2")
            {
                if (traitish) { phaseAdj += 0.08; phaseNote = "augment trait/unit/emblem hợp ở 3-2 để chốt hướng"; }
                if (econ) { phaseAdj -= 0.06; phaseNote = string.IsNullOrEmpty(phaseNote) ? "kinh tế bắt đầu hết đất diễn ở 3-2" : phaseNote; }
            }
            else if (roundId == "4-2")
            {
                if (econ) { phaseAdj -= 0.25; phaseNote = "augment kinh tế gần như vô dụng ở 4-2 — tránh"; }
                else phaseAdj += 0.05;
            }
            double pbAdj = 0;
            var pbNote = "";
            if (pbComp != null && JsonUtil.Arr(pbComp, "augments") is JsonArray pbAugs)
            {
                var hit = pbAugs.Any(n => JsonUtil.NormName(n?.ToString()) == JsonUtil.NormName(JsonUtil.Str(a, "name")) || JsonUtil.NormName(n?.ToString()) == JsonUtil.NormName(JsonUtil.Str(a, "nameVi")));
                if (hit) { pbAdj = 0.08; pbNote = "playbook comp ưa chọn"; }
            }
            var score = 0.42 * tierScore + 0.33 * compFit + 0.15 * synergy + phaseAdj + pbAdj;
            var why = new List<string>();
            why.Add(tier != null ? $"tier toàn cục {tier}" : "chưa có tier toàn cục");
            if (compHits.Count > 0) why.Add($"rất tốt cho {string.Join(", ", compHits.Take(2))}");
            else if (compFit >= 0.5) why.Add("khớp tốt với comp đang nhắm");
            if (synHits.Count > 0) why.Add($"hợp trait/tướng: {string.Join(", ", synHits.Distinct().Take(3))}");
            if (!string.IsNullOrEmpty(phaseNote)) why.Add(phaseNote);
            if (!string.IsNullOrEmpty(pbNote)) why.Add(pbNote);
            if (!string.IsNullOrEmpty(rarity)) why.Add($"độ hiếm {rarity}");
            picks.Add(new AugmentPick
            {
                Id = JsonUtil.Str(a, "id"), Name = JsonUtil.Str(a, "name"), Known = true, Rarity = rarity, Tier = tier,
                Score = R4(score), CompFit = R4(compFit), Synergy = R4(synergy), Verdict = "avoid", Why = string.Join(" · ", why), Econ = econ,
                Tags = JsonUtil.StrList(a, "tags"),
            });
        }
        picks = picks.OrderByDescending(p => p.Score).ToList();
        if (picks.Count > 0 && picks[0].Known) picks[0].Verdict = "pick";
        if (picks.Count > 1 && picks[1].Known) picks[1].Verdict = "alt";
        var critical = roundId == "2-1" || roundId == "3-2" || roundId == "4-2";
        string note = roundId switch
        {
            "2-1" => "★★★ AUGMENT #1 — quyết định CẢ TRẬN: chọn cái định hình hướng chơi (econ / tempo / trait / carry). Silver → linh hoạt chưa chốt; Prismatic/Vàng mạnh → chốt hướng ngay.",
            "3-2" => "★★★ AUGMENT #2 — chốt hướng đội hình (cơ hội cuối để đổi hướng).",
            "4-2" => "★★★ AUGMENT #3 — power spike ngay lập tức, bỏ qua augment kinh tế.",
            _ => null,
        };
        return new AugmentAdvice { RoundId = roundId, Critical = critical, Note = note, Picks = picks };
    }

    public static LobbyEntry RecordScoutPlayer(SessionState session, ScoutedPlayer sp, Kb kb, long now, string roundId = null)
    {
        var units = (sp?.Units ?? new()).Where(x => !string.IsNullOrWhiteSpace(x)).ToList();
        if (units.Count == 0) return null;
        var match = MapPlayerToComp(units, kb);
        var playerName = !string.IsNullOrEmpty(sp.Name) ? sp.Name : $"Đối thủ {session.Lobby.Count + 1}";
        var entry = new LobbyEntry
        {
            Player = playerName, Units = units,
            CompId = match != null ? CompId(match.Value.comp) : null,
            CompName = match != null ? DisplayName(match.Value.comp) : null,
            Hit = match?.hit ?? 0, SeenAt = now, RoundId = roundId,
        };
        session.Lobby[playerName] = entry;
        session.LastScoutAt = now;
        Log.Ok("recordScoutPlayer()", $"{playerName} → {entry.CompName ?? "?"}", new { units, entry.Hit, lobbyCount = session.Lobby.Count });
        return entry;
    }

    public static ScoutInfo ShouldScout(RoundInfo info, SessionState session, long now)
    {
        if (info == null) return new ScoutInfo { Need = false, Reason = "" };
        var lobbyCount = session.Lobby.Count;
        var sinceScout = session.LastScoutAt.HasValue ? now - session.LastScoutAt.Value : long.MaxValue;
        if (info.Stage <= 1) return new ScoutInfo { Need = false, Reason = "Stage 1 chưa cần soi — mọi người chưa chốt đội." };
        if (info.RoundId == "2-1") return new ScoutInfo { Need = false, Reason = "2-1 vừa chọn augment, chưa cần soi lobby." };
        if (sinceScout < 45000) return new ScoutInfo { Need = false, Reason = "Vừa soi lobby xong, chưa cần soi lại." };
        if (new[] { "3-2", "4-1", "4-2", "5-1" }.Contains(info.RoundId))
            return new ScoutInfo { Need = true, Reason = $"{info.RoundId} là mốc chốt hướng/dùng vàng — cần biết lobby đang chơi gì để tránh trùng." };
        if (info.Stage >= 2 && (lobbyCount < 2 || sinceScout > 90000))
            return new ScoutInfo { Need = true, Reason = lobbyCount < 2 ? $"Mới biết {lobbyCount}/7 đối thủ — nên soi để tránh trùng comp." : "Thông tin lobby đã cũ — soi lại cho chắc." };
        return new ScoutInfo { Need = false, Reason = "Lobby còn mới, chưa cần soi lại." };
    }

    private static string CarouselPriority(FinalCompInfo finalComp, CompScore top)
    {
        var carry = finalComp?.Carry;
        if (carry != null && carry.Builds.Count > 0)
        {
            var items = carry.Builds[0].Items ?? new();
            if (items.Count > 0) return $"{string.Join(" / ", items.Take(2))} cho {carry.Name}";
        }
        if (top?.Carry != null && top.Carry.Builds.Count > 0)
        {
            var items = top.Carry.Builds[0].Items ?? new();
            if (items.Count > 0) return $"{string.Join(" / ", items.Take(2))} cho {top.Carry.Name}";
        }
        return "món đồ cho carry chính của comp đang nhắm (xem mục Chốt đội)";
    }

    private static List<AdviceAction> BuildActions(GameState state, RoundInfo info, CompScore top, FinalCompInfo finalComp, Kb kb, ScoutInfo scout)
    {
        var actions = new List<AdviceAction>();
        if (info == null)
        {
            actions.Add(new AdviceAction { Text = "Chưa đọc được vòng hiện tại từ ảnh — anh bấm phân tích lại khi đang ở màn hình chuẩn bị (planning)." });
            return actions;
        }
        int stage = info.Stage;
        var level = state.Level; var gold = state.Gold; var hp = state.Hp;
        var levelling = finalComp?.Levelling ?? JsonUtil.Str(top?.Comp, "levelling") ?? "Standard";
        if (info.IsAugment)
        {
            if (state.AugmentsOffered.Count > 0) actions.Add(new AdviceAction { Text = "Chọn augment ngay (em đã chấm điểm ở mục Augment bên dưới).", Urgent = true });
            else actions.Add(new AdviceAction { Text = "Vòng augment: mở 3 lựa chọn augment rồi bấm Phân tích (F8) để em chấm điểm.", Urgent = true });
        }
        if (stage == 1)
        {
            actions.Add(new AdviceAction { Text = "Đầu trận (stage 1): mua tướng, xếp board mạnh nhất, ghép đồ components; chưa cần chốt comp." });
            if (state.Shop.Count > 0) actions.Add(new AdviceAction { Text = "Giữ tướng đôi/cặp đôi trong shop để lên 2-sao; tướng lẻ thì cân nhắc bán lấy vàng." });
            if (state.Board.Count == 0) actions.Add(new AdviceAction { Text = "Kéo tướng từ shop/bench lên board ngay để không mất máu oan." });
            return actions;
        }
        if (info.IsCarousel) actions.Add(new AdviceAction { Text = $"Carousel: ưu tiên lấy {CarouselPriority(finalComp, top)}." });
        if (info.IsPve && !info.IsAugment) actions.Add(new AdviceAction { Text = "Vòng quái (PvE): planning ngắn (~20s) — ghép đồ, dọn bench, xếp lại board; không roll." });
        if (level != null)
        {
            var bm = Timeline.BenchmarkLevel(info.RoundId, levelling);
            if (bm != null && level < bm)
            {
                var need = Timeline.GoldToLevel(level, bm, kb.Tables);
                actions.Add(new AdviceAction
                {
                    Text = $"Lên cấp {bm} (đang lv {(int)level}): còn thiếu ~{(int)need} vàng{(gold != null ? $" — đang có {(int)gold}" : "")}.",
                    Urgent = gold != null && gold >= need,
                });
            }
        }
        bool lowHp = hp != null && (hp < 35 || (stage >= 4 && hp < 45));
        if (lowHp) actions.Add(new AdviceAction { Text = $"Máu thấp ({(int)hp}): ưu tiên giữ máu — roll/lên cấp để ổn định board, đừng giữ 50 vàng.", Urgent = true });
        else if (stage <= 3 && gold != null)
        {
            if (gold < 50) actions.Add(new AdviceAction { Text = $"Kinh tế: giữ lãi tới mốc 50 vàng (đang {(int)gold} → còn {50 - (int)gold} vàng), chỉ tiêu đúng mốc lên cấp." });
            else actions.Add(new AdviceAction { Text = $"Đã {(int)gold} vàng: dùng vàng dư trên 50 để lên cấp đúng mốc hoặc roll giữ chuỗi." });
        }
        if (info.RoundId == "4-1" || info.RoundId == "4-2")
        {
            if (gold != null && gold >= 30) actions.Add(new AdviceAction { Text = $"{info.RoundId} — mốc quyết định: lên lvl 7 rồi roll xuống tìm carry (giữ ~10–20 vàng nếu máu > 50).", Urgent = true });
            else actions.Add(new AdviceAction { Text = $"{info.RoundId} — mốc quyết định: board yếu/máu thấp thì roll ổn định ngay; khoẻ thì lên lvl 8 sớm.", Urgent = true });
        }
        if (info.RoundId == "5-1" || info.RoundId == "5-2") actions.Add(new AdviceAction { Text = "Lvl 8 + roll tìm 4-cost / 2-sao 4-cost để khoá top 4 (chưa lv 8 thì lên 8 trước).", Urgent = true });
        if (stage >= 6) actions.Add(new AdviceAction { Text = "Late game: lvl 9 hoặc roll 2-sao 4/5-cost; chỉnh positioning theo đối thủ từng vòng." });
        if (scout?.Need == true) actions.Add(new AdviceAction { Text = $"Soi lobby: {scout.Reason}" });
        return actions;
    }

    private static FinalCompInfo BuildFinalComp(JsonObject comp, Kb kb, GameState state, List<string> reasons)
    {
        var carry = CompCarry(comp, kb);
        var stars = new HashSet<string>(JsonUtil.StrList(comp, "stars").Select(JsonUtil.NormName));
        var stats = JsonUtil.Obj(comp, "stats");
        return new FinalCompInfo
        {
            CompId = CompId(comp),
            Name = DisplayName(comp),
            CompName = JsonUtil.Str(comp, "name"),
            Levelling = JsonUtil.Str(comp, "levelling"),
            Stats = new CompStats
            {
                Top4Rate = JsonUtil.Num(stats, "top4Rate") ?? 0,
                WinRate = JsonUtil.Num(stats, "winRate") ?? 0,
                AvgPlace = JsonUtil.Num(stats, "avgPlace") ?? 0,
                Count = JsonUtil.Num(stats, "count") ?? 0,
            },
            Units = CompUnits(comp).Select(u => new CompUnit
            {
                Name = JsonUtil.Str(u, "name"),
                Cost = JsonUtil.Num(u, "cost") ?? 0,
                Target = stars.Contains(JsonUtil.NormName(JsonUtil.Str(u, "name"))) ? "3★" : "2★",
            }).ToList(),
            Carry = carry == null ? null : new FinalCarry
            {
                Name = carry.Name, Cost = carry.Cost,
                Builds = carry.Builds.Select(b => new CompBuild { Items = b.Items, Count = b.Count, Avg = b.Avg }).ToList(),
            },
            EarlyFrame = EarlyFrameFor(comp, state.Level ?? 4),
            RollLevel = RollLevelFor(comp, kb),
            Reasons = reasons ?? new(),
        };
    }

    public static Advice Analyze(GameState rawState, Kb kb, SessionState session = null, long? nowMs = null)
    {
        long now = nowMs ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        session ??= new SessionState();
        Log.Step("analyze()", "start", new { screenType = rawState?.ScreenType, roundId = rawState?.RoundId, stage = rawState?.Stage, round = rawState?.Round, level = rawState?.Level, gold = rawState?.Gold, hp = rawState?.Hp });
        var state = NormalizeState(rawState);
        var warnings = new List<string>();
        var info = Timeline.RoundInfoFor(state.RoundId, kb.Tables);
        Log.Ok("normalizeState()+roundInfo()", $"round {state.RoundId ?? "?"} ({info?.TypeLabel ?? "không rõ"})", new { index = info?.Index, estClock = info?.EstClock, shop = state.Shop.Count, board = state.Board.Count, offered = state.AugmentsOffered.Count });

        foreach (var a in state.AugmentsOwned)
            if (!session.OwnedAugments.Any(x => JsonUtil.NormName(x) == JsonUtil.NormName(a))) session.OwnedAugments.Add(a);
        var mergedState = NormalizeState(state);
        mergedState.AugmentsOwned = session.OwnedAugments.ToList();

        LobbyEntry scoutEntry = null;
        if (state.ScoutedPlayer != null && state.ScoutedPlayer.Units?.Count > 0)
            scoutEntry = RecordScoutPlayer(session, state.ScoutedPlayer, kb, now, state.RoundId);

        var owned = CollectOwned(mergedState, kb, warnings);
        Log.Ok("collectOwned()", $"owned units={owned.Units.Count}, augments={owned.OwnedAugments.Count}, items={owned.CompletedItems.Count}", new { warnings });
        var scored = ScoreComps(mergedState, kb, session, info, owned);
        Log.Ok("scoreComps()", "top3: " + string.Join(" | ", scored.Take(3).Select(c => $"{c.Name}={c.Score}{(c.Contest > 0 ? $"(tranh {c.Contest})" : "")}")));
        int stage = info?.Stage ?? (int)(state.Stage ?? 1);
        int round = info?.Round ?? (int)(state.Round ?? 1);

        bool commit = info != null && (stage >= 3 || (stage == 2 && round >= 2));
        string chosenId = session.ChosenCompId;
        CompScore chosen = null;
        string pivotNote = null;
        if (commit && scored.Count > 0)
        {
            if (!string.IsNullOrEmpty(chosenId))
            {
                chosen = scored.FirstOrDefault(c => c.CompId == chosenId);
                if (chosen != null)
                {
                    var alt = scored.FirstOrDefault(c => c.CompId != chosen.CompId && c.Contest == 0 && c.Score > chosen.Score + (stage < 4 ? 0.15 : 0.12));
                    if (chosen.Contest >= 2 && stage < 5 && alt != null)
                    {
                        pivotNote = $"Comp đang chốt ({chosen.Name}) bị {chosen.Contest} người tranh — cân nhắc pivot sang {alt.Name}.";
                        chosen = alt;
                    }
                    else if (stage <= 3 && alt != null && alt.Score > chosen.Score + 0.15)
                    {
                        pivotNote = $"Đổi hướng sớm ({chosen.Name} → {alt.Name}) vì {alt.Name} khớp tướng/đồ/augment hiện có hơn.";
                        chosen = alt;
                    }
                }
            }
            if (chosen == null)
            {
                chosen = scored[0];
                if (chosen.Contest >= 2)
                {
                    var alt = scored.FirstOrDefault(c => c.Contest == 0 && c.Score >= chosen.Score - 0.12) ?? scored.FirstOrDefault(c => c.Contest == 0);
                    if (alt != null)
                    {
                        pivotNote = $"{chosen.Name} đang bị {chosen.Contest} người tranh — chọn {alt.Name} (cửa mở hơn).";
                        chosen = alt;
                    }
                }
            }
            session.ChosenCompId = chosen.CompId;
        }
        else if (!string.IsNullOrEmpty(chosenId))
        {
            chosen = scored.FirstOrDefault(c => c.CompId == chosenId);
        }

        var top3 = scored.Take(3).ToList();
        var frame = new FrameInfo
        {
            Provisional = !commit,
            Candidates = top3.Select(c => new FrameCandidate
            {
                CompId = c.CompId, Name = c.Name, Score = c.Score, Contest = c.Contest, Reasons = c.Reasons,
                Top4Rate = CompTop4(c.Comp), AvgPlace = JsonUtil.Num(JsonUtil.Obj(c.Comp, "stats"), "avgPlace") ?? 0,
                Levelling = JsonUtil.Str(c.Comp, "levelling"),
                Units = CompUnits(c.Comp).Select(u => JsonUtil.Str(u, "name")).ToList(),
                Carry = c.Carry == null ? null : new CandidateCarry { Name = c.Carry.Name, Items = (c.Carry.Builds.FirstOrDefault()?.Items ?? new()).ToList() },
                EarlyFrame = EarlyFrameFor(c.Comp, state.Level ?? 4),
            }).ToList(),
        };
        var finalComp = commit && chosen != null ? BuildFinalComp(chosen.Comp, kb, mergedState, chosen.Reasons) : null;
        Log.Ok("buildFinalComp()/commit", finalComp != null ? $"CHỐT {finalComp.Name} (carry {finalComp.Carry?.Name ?? "?"}, roll lv {finalComp.RollLevel})" : $"chưa chốt (stage {stage}-{round})", new { pivotNote });

        var augment = ScoreAugments(mergedState, kb, scored, info, Playbook.Load(kbPatch: kb.Patch));
        if (augment != null) Log.Ok("scoreAugments()", string.Join(" | ", augment.Picks.Select(p => $"{p.Verdict}:{p.Name}={p.Score}")), new { augment.Critical, augment.RoundId });

        var lobbyList = session.Lobby.Values.ToList();
        var contested = lobbyList.Where(p => !string.IsNullOrEmpty(p.CompId)).GroupBy(p => p.CompId)
            .Select(g => new ContestedComp { CompId = g.Key, Name = DisplayName(kb.GetComp(g.Key)), Players = g.Count() })
            .OrderByDescending(x => x.Players).ToList();
        var lobbyNotes = new List<string>();
        if (lobbyList.Count == 0) lobbyNotes.Add("Chưa có thông tin lobby — soi bàn đối thủ để tránh trùng comp.");
        if (top3.Count > 0)
        {
            var t = top3[0];
            if (t.Contest == 1) lobbyNotes.Add($"{t.Name} đang có 1 người chơi — theo dõi, có thể tranh carry.");
            else if (t.Contest >= 2) lobbyNotes.Add($"{t.Name} đang bị {t.Contest} người tranh — nên chuyển hướng.");
            else if (lobbyList.Count > 0) lobbyNotes.Add($"{t.Name} chưa bị ai tranh — cửa mở.");
        }
        if (pivotNote != null) lobbyNotes.Add(pivotNote);
        var lobby = new LobbyInfo
        {
            Scouted = lobbyList.Select(p => new LobbyScouted { Player = p.Player, CompId = p.CompId, CompName = p.CompName, Units = p.Units, RoundId = p.RoundId }).ToList(),
            Contested = contested,
            OpenComps = scored.Where(c => c.Contest == 0).Take(3).Select(c => new OpenComp { CompId = c.CompId, Name = c.Name, Score = c.Score }).ToList(),
            Notes = lobbyNotes,
        };
        var scout = ShouldScout(info, session, now);
        Log.Ok("shouldScout()", scout.Need ? "CẦN soi lobby" : "không cần soi", new { scout.Reason, lobbyCount = lobbyList.Count });
        var actions = BuildActions(mergedState, info, scored.FirstOrDefault(), finalComp, kb, scout);
        if (state.PlanningTimeLeftSec != null && state.PlanningTimeLeftSec <= 8)
            actions.Insert(0, new AdviceAction { Text = $"Nhanh lên anh — còn {(int)state.PlanningTimeLeftSec}s trong planning!", Urgent = true });
        if (kb.SyncedAt != null && now - kb.SyncedAt > 24 * 3600 * 1000) warnings.Add("Kho tri thức đã cũ hơn 24 giờ — bấm Nạp tri thức (F5) trước khi vào trận.");
        if (state.ScreenType == "combat") warnings.Add("Ảnh đang ở màn hình combat — phân tích này có thể thiếu thông tin shop/vàng.");
        if (!string.IsNullOrEmpty(kb.Patch) && !string.IsNullOrEmpty(state.Patch) && kb.Patch != state.Patch) warnings.Add($"Patch trên ảnh ({state.Patch}) khác kho tri thức ({kb.Patch}).");

        session.History.Add(new HistoryItem
        {
            At = now, RoundId = state.RoundId, ScreenType = state.ScreenType, Level = state.Level, Gold = state.Gold, Hp = state.Hp,
            TopCompId = top3.FirstOrDefault()?.CompId, OfferedAugments = state.AugmentsOffered.Select(a => a.Name).ToList(),
        });
        if (session.History.Count > 60) session.History.RemoveRange(0, session.History.Count - 60);
        session.UpdatedAt = now;

        var advice = new Advice
        {
            Header = new AdviceHeader
            {
                RoundId = state.RoundId, RoundLabel = info?.TypeLabel, Stage = state.Stage, Round = state.Round,
                EstClock = info?.EstClock, EstElapsedSec = info?.EstElapsedSec, TimeLeftSec = state.PlanningTimeLeftSec,
                Level = state.Level, Gold = state.Gold, Hp = state.Hp, Streak = state.Streak, ScreenType = state.ScreenType,
                DecisionMoments = Timeline.DecisionMoments(info),
            },
            Warnings = warnings, Actions = actions,
            Tempo = new TempoInfo
            {
                RoundId = state.RoundId, Type = info?.Type, IsPve = info?.IsPve ?? false,
                NextAugment = info?.NextAugment, NextCarousel = info?.NextCarousel, NextPve = info?.NextPve,
                BenchmarkLevel = Timeline.BenchmarkLevel(state.RoundId, JsonUtil.Str(chosen?.Comp, "levelling") ?? "Standard"),
            },
            Frame = frame, Augment = augment, Lobby = lobby, Scout = scout, ScoutEntry = scoutEntry,
            FinalComp = finalComp, PivotNote = pivotNote,
            Meta = new MetaInfo { Patch = kb.Patch, Set = kb.SetName, SyncedAt = kb.SyncedAt },
        };
        Log.Ok("analyze()", "xong", new { roundId = state.RoundId, topComp = top3.FirstOrDefault()?.Name, finalComp = finalComp?.Name, augmentPick = augment?.Picks.FirstOrDefault()?.Name, scoutNeed = scout.Need, warnings = warnings.Count });
        return advice;
    }
}
