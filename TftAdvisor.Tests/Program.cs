using System.Text.Json.Nodes;
using TftAdvisor.Core;
using TftAdvisor.Core.Tasks;

namespace TftAdvisor.Tests;

public static class Program
{
    private static int _passed;
    private static readonly List<string> Failures = new();

    private static void Check(bool cond, string message)
    {
        if (!cond) throw new Exception("Assertion failed: " + message);
    }
    private static void Eq<T>(T actual, T expected, string message = null)
    {
        if (!EqualityComparer<T>.Default.Equals(actual, expected))
            throw new Exception($"Assertion failed{(message != null ? " (" + message + ")" : "")}: expected [{expected}] got [{actual}]");
    }
    private static void Run(string name, Action fn)
    {
        try { fn(); _passed++; Console.WriteLine("PASS " + name); }
        catch (Exception e) { Failures.Add(name + ": " + e.Message); Console.WriteLine("FAIL " + name + " — " + e.Message); }
    }

    public static int Main()
    {
        Run("JsonUtil.normName strips Vietnamese diacritics & punctuation", () =>
        {
            Eq(JsonUtil.NormName("Găng Đấu Tập"), "gang dau tap");
            Eq(JsonUtil.NormName("Kai'Sa"), "kaisa");
            Eq(JsonUtil.NormName("  B.F. Sword!! "), "b f sword");
        });

        Run("JsonUtil.ExtractJson handles fences, prose and nested braces in strings", () =>
        {
            var a = JsonUtil.ExtractJson("```json\n{\"a\":1}\n```");
            Eq(JsonUtil.Num(a, "a"), 1d);
            var b = JsonUtil.ExtractJson("prefix {\"x\":\"has } brace\",\"y\":[1,2]} suffix");
            Eq(JsonUtil.Str(b, "x"), "has } brace");
            Eq(JsonUtil.ExtractJson("no json"), null);
        });

        Run("Timeline: Set 19 augment/carousel/PvE rounds, clock, benchmark, XP gold", () =>
        {
            var kb = Kb.Load();
            var r21 = Timeline.RoundInfoFor("2-1", kb.Tables);
            Eq(r21.RoundId, "2-1");
            Eq(r21.IsAugment, true);
            Eq(r21.Index, 5);
            Eq(r21.EstElapsedSec, 240);
            Eq(r21.EstClock, "4:00");
            Eq(r21.TypeLabel, "Chọn Augment ★");
            var r24 = Timeline.RoundInfoFor("2-4", kb.Tables);
            Eq(r24.IsCarousel, true);
            var r27 = Timeline.RoundInfoFor("3-7", kb.Tables);
            Eq(r27.IsPve, true);
            Eq(r27.PlanningSec, 20);
            Eq(Timeline.BenchmarkLevel("2-1", "Standard"), 4);
            Eq(Timeline.BenchmarkLevel("4-1", "Fast 8"), 7);
            Eq(Timeline.BenchmarkLevel("4-2", "Fast 8"), 8);
            Eq(Timeline.BenchmarkLevel("5-1", "Fast 9"), 9);
            Check(Timeline.GoldToLevel(4, 5, kb.Tables) >= 4, "gold to level > 0");
            Eq(Timeline.DecisionMoments(r21).Count > 0, true);
            Eq(Timeline.DecisionMoments(r27).Any(x => x.Contains("PvE")), true);
        });

        Run("Kb.Load: loads MetaTFT Set 19 KB, lookups VN/EN, comps/augments/units/items", () =>
        {
            var kb = Kb.Load();
            Check(kb.Comps.Count > 10, "comps loaded");
            Check(kb.ActiveComps.Count > 0, "active comps");
            Check(kb.Augments.Count > 50, "augments loaded");
            Check(kb.UnitsById.Count > 50, "units loaded");
            Check(kb.GetComp(kb.ActiveComps[0].Select(kv => kv.Key).ToString() == "" ? null : JsonUtil.Str(kb.ActiveComps[0], "id")) != null, "getComp works");
            Check(kb.FindUnit("Jhin") != null, "findUnit Jhin");
            Check(kb.FindItem("B.F. Sword") != null, "findItem BF Sword");
            Check(kb.FindAugment("Birthday Present") != null, "findAugment");
            var comp = kb.ActiveComps[0];
            var stats = JsonUtil.Obj(comp, "stats");
            Check(JsonUtil.Num(stats, "top4Rate") > 0, "stats top4Rate");
        });

        Run("Playbook: default loads data/playbook if valid, invalid/missing returns disabled", () =>
        {
            var missing = Playbook.Load(Path.Combine(Path.GetTempPath(), "tft-pb-missing-" + Guid.NewGuid().ToString("N")));
            Eq(missing.Enabled, false);
            var dir = Path.Combine(Path.GetTempPath(), "tft-pb-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "index.json"), "{not json");
            Eq(Playbook.Load(dir).Enabled, false);
            File.WriteAllText(Path.Combine(dir, "index.json"), "{\"patch\":\"19.1\",\"comps\":{\"1\":{\"levelRounds\":{\"7\":\"4-1\"}}}}");
            Eq(Playbook.Load(dir, "19.2b").Enabled, false);
            File.WriteAllText(Path.Combine(dir, "index.json"), "{\"patch\":\"19.2b\",\"comps\":{\"431022\":{\"levelRounds\":{\"4\":\"2-1\",\"5\":\"3-1\",\"6\":\"3-2\",\"7\":\"4-1\"},\"roll\":{\"level\":7,\"fromRound\":\"4-1\",\"floorGold\":10}},\"bad\":{\"levelRounds\":{\"7\":\"nope\"}}}}");
            var pb = Playbook.Load(dir, "19.2b");
            Eq(pb.Enabled, true);
            Check(Playbook.For(pb, "431022") != null, "valid comp kept");
            Eq(Playbook.For(pb, "bad"), null);
            Eq(Playbook.BenchmarkLevel(pb, "431022", "3-2"), 6);
            Eq(Playbook.BenchmarkLevel(pb, "431022", "2-1"), 4);
            var rr = Playbook.RollRule(pb, "431022");
            Eq(JsonUtil.Num(rr, "level"), 7d);
            Eq(JsonUtil.Str(rr, "fromRound"), "4-1");
        });

        Run("Vision.NormalizeParsed: shop 5 slots, units/items/traits/orbs/scout", () =>
        {
            var raw = JsonUtil.ParseFile(Path.Combine(Config.Root, "test", "fixtures", "parsed-sample.json"));
            var st = Vision.NormalizeParsed(raw);
            Eq(st.ScreenType, "planning");
            Eq(st.RoundId, "3-5");
            Eq(st.Level, 6d);
            Eq(st.Gold, 91d);
            Eq(st.Hp, 30d);
            Eq(st.PlanningTimeLeftSec, 11d);
            Eq(st.Shop.Count, 5);
            Eq(st.Shop[0].Name, "Taric");
            Eq(st.Board.Count > 0, true);
            Eq(st.Items.Count, 2);
            Eq(st.Orbs.Count, 1);
            Check(st.Orbs[0].X >= 50 && st.Orbs[0].Y >= 90, "orb in arena range");
        });

        Run("Advisor.Analyze: stage 2-1 augment advice picks best, commit later, lobby scout, warnings", () =>
        {
            var kb = Kb.Load();
            var session = new SessionState { Id = "t1" };
            var state = new GameState
            {
                ScreenType = "planning", RoundId = "2-1", Level = 3, Gold = 10, Hp = 96,
                Board = new() { new UnitEntry { Name = "Jhin", Star = 1 } },
                Bench = new() { new UnitEntry { Name = "Vladimir" } },
                Shop = new() { new UnitEntry { Name = "Thresh" }, new UnitEntry { Name = "Jhin" } },
                AugmentsOffered = new()
                {
                    new AugmentEntry { Name = "Birthday Present", Rarity = "Prismatic" },
                    new AugmentEntry { Name = "Calculated Loss", Rarity = "Silver" },
                    new AugmentEntry { Name = "All That Shimmers", Rarity = "Gold" },
                },
            };
            var adv = Advisor.Analyze(state, kb, session, 100000);
            Eq(adv.Header.RoundId, "2-1");
            Eq(adv.Header.RoundLabel, "Chọn Augment ★");
            Check(adv.Augment != null, "augment advice present");
            Eq(adv.Augment.Critical, true);
            Eq(adv.Augment.Picks.Count, 3);
            Eq(adv.Augment.Picks[0].Verdict, "pick");
            Check(adv.Frame.Candidates.Count > 0, "frame candidates");
            Eq(adv.Frame.Provisional, true);
            Check(adv.Actions.Any(a => a.Text.Contains("stage 1") || a.Text.Contains("Augment")), "actions include augment/stage hints");
            Eq(session.History.Count, 1);

            // Stage 4-1 should commit a final comp
            state = new GameState
            {
                ScreenType = "planning", RoundId = "4-1", Level = 7, Gold = 50, Hp = 55,
                Board = new() { new UnitEntry { Name = "Jhin" }, new UnitEntry { Name = "Thresh" } },
                Bench = new() { new UnitEntry { Name = "Vladimir" }, new UnitEntry { Name = "Mel" } },
                Items = new() { "Infinity Edge", "Last Whisper" },
            };
            var adv2 = Advisor.Analyze(state, kb, session, 200000);
            Check(adv2.FinalComp != null, "final comp committed at 4-1");
            Check(adv2.FinalComp.Units.Count > 0, "final comp has units");
            Check(adv2.Tempo != null, "tempo present");
            // Scout player -> lobby entry + contest penalty path
            var scoutState = new GameState
            {
                ScreenType = "scout", RoundId = "4-1", Stage = 4, Round = 1,
                ScoutedPlayer = new ScoutedPlayer { Name = "morzen", Units = { "Jhin", "Thresh", "Vladimir", "Mel", "Galio" } },
            };
            var adv3 = Advisor.Analyze(scoutState, kb, session, 300000);
            Eq(session.Lobby.Count, 1);
            Eq(session.Lobby["morzen"].CompName != null, true);
            Check(adv3.Lobby.Scouted.Count == 1, "lobby scouted list");
        });

        Run("MetaSync pure helpers: places stats, units/traits parsing, situational, patch detect", () =>
        {
            var st = MetaSync.StatsFromPlaces(new JsonArray(100, 100, 100, 100, 50, 50, 50, 50, 600));
            Eq(st.count, 600d);
            Eq(st.top4Rate, Math.Round(400d / 600, 4));
            Eq(st.winRate, Math.Round(100d / 600, 4));
            var uneven = MetaSync.StatsFromPlaces(new JsonArray(100, 100, 100, 100, 50, 50, 50, 50), null);
            Eq(uneven.count, 600d);
            var empty = MetaSync.StatsFromPlaces(new JsonArray(), 0);
            Eq(empty.avgPlace, 8d);
            Eq(MetaSync.ParseUnitsString(" A , B,,C ").Count, 3);
            Eq(MetaSync.ParseAmpUnits("DA_Annie19&DA_Ashe19").Count, 2);
            var tr = MetaSync.ParseTraitsString("A_3,B");
            Eq(tr[0].id, "A");
            Eq(tr[0].count, 3);
            Eq(tr[1].count, 1);
            var itemsById = new Dictionary<string, JsonObject> { ["Emblem1"] = new JsonObject { ["tags"] = new JsonArray("Emblem") } };
            Eq(MetaSync.IsSituational(new JsonObject { ["name_string"] = "Augment comp" }, itemsById), true);
            var gadget = new JsonObject { ["name_string"] = "Normal", ["top_itemNames"] = new JsonArray(new JsonObject { ["itemNames"] = "Emblem1", ["pcnt"] = 0.6 }) };
            Eq(MetaSync.IsSituational(gadget, itemsById), true);
            gadget = new JsonObject { ["name_string"] = "Normal", ["top_itemNames"] = new JsonArray(new JsonObject { ["itemNames"] = "Emblem1", ["pcnt"] = 0.2 }) };
            Eq(MetaSync.IsSituational(gadget, itemsById), false);
            var games = new JsonObject
            {
                ["games"] = new JsonArray(
                    new JsonObject { ["day"] = 5, ["patch"] = new JsonArray("19", "2", "b"), ["count"] = 100, ["srq"] = new JsonArray(0, 0, "1100") },
                    new JsonObject { ["day"] = 5, ["patch"] = new JsonArray("19", "2", "a"), ["count"] = 20, ["srq"] = new JsonArray(0, 0, "1100") },
                    new JsonObject { ["day"] = 6, ["patch"] = new JsonArray("19", "3"), ["count"] = 999, ["srq"] = new JsonArray(0, 0, "1100") }),
            };
            Eq(MetaSync.DetectLatestPatch(games), "192b");
        });

        Run("History: MaxRoundId ordering and next match number", () =>
        {
            Eq(History.MaxRoundId("3-5", "4-1"), "4-1");
            Eq(History.MaxRoundId("3-7", "3-5"), "3-7");
            Eq(History.MaxRoundId(null, "2-1"), "2-1");
            Eq(History.NextMatchNumber() >= 1, true);
        });

        Run("Task01Playbook: parse vision JSON + adaptive state->action mapping (TASK-01)", () =>
        {
            var click = Task01Playbook.Parse("```json\n{\"state\":\"mode_select\",\"button_text\":\"XẾP HẠNG\",\"u\":0.5656,\"v\":0.374,\"confidence\":0.92}\n```");
            Eq(click.State, "mode_select");
            Eq(click.Action, "click");
            Eq(click.ButtonText, "XẾP HẠNG");
            Check(click.U > 0.5 && click.V > 0.3, "uv parsed");
            var home = Task01Playbook.Parse("{\"state\":\"home\",\"u\":0.894,\"v\":0.931,\"confidence\":0.9}");
            Eq(home.Action, "click");
            var lobby = Task01Playbook.Parse("{\"state\":\"ranked_lobby\",\"u\":0.89,\"v\":0.94,\"confidence\":0.97}");
            Eq(lobby.Action, "click");
            var queue = Task01Playbook.Parse("{\"state\":\"queue\",\"u\":null,\"v\":null,\"confidence\":0.93}");
            Eq(queue.Action, "wait");
            var found = Task01Playbook.Parse("{\"state\":\"match_found\",\"u\":0.9,\"v\":0.5,\"confidence\":0.8}");
            Eq(found.Action, "click");
            var ingame = Task01Playbook.Parse("{\"state\":\"in_game\",\"u\":null,\"v\":null,\"confidence\":0.99}");
            Eq(ingame.Action, "done");
            var low = Task01Playbook.Parse("{\"state\":\"home\",\"u\":0.5,\"v\":0.5,\"confidence\":0.1}");
            Eq(low.Action, "wait");
            var missing = Task01Playbook.Parse("{\"state\":\"home\",\"confidence\":0.9}");
            Eq(missing.Action, "invalid");
            var bad = Task01Playbook.Parse("không phải json");
            Eq(bad.Action, "invalid");
        });

        Run("InGamePlaybook: parse phase/round/gold/shop/buttons/orbs + timeline planning gate", () =>
        {
            var st = InGamePlaybook.Parse("{\"phase\":\"planning\",\"round\":\"2-1\",\"gold\":3,\"confidence\":0.95,\"shop_slots\":[{\"u\":0.31,\"v\":0.91},{\"u\":0.4,\"v\":0.91},{\"u\":0.49,\"v\":0.91},{\"u\":0.59,\"v\":0.91},{\"u\":0.69,\"v\":0.91}],\"reroll\":{\"u\":0.2,\"v\":0.95},\"buy_xp\":{\"u\":0.2,\"v\":0.87},\"orbs\":[{\"u\":0.3,\"v\":0.4}]}");
            Eq(st.Phase, "planning");
            Eq(st.Round, "2-1");
            Eq(st.Gold, 3d);
            Eq(st.ShopSlots.Count, 5);
            Eq(st.ShopSlots[0].U, 0.31);
            Eq(st.Reroll.V, 0.95);
            Eq(st.BuyXp.U, 0.2);
            Eq(st.Orbs.Count, 1);
            Eq(InGamePlaybook.IsPlanning(st), true);
            Eq(InGamePlaybook.TargetFor(st, "task-03").V, 0.949);
            Eq(InGamePlaybook.SlotsFor(st)[0].U, 0.306);
            var combat = InGamePlaybook.Parse("{\"phase\":\"combat\",\"round\":\"2-2\",\"gold\":0,\"confidence\":0.9,\"shop_slots\":[],\"orbs\":[]}");
            Eq(InGamePlaybook.IsPlanning(combat), false);
            Eq(combat.ShopSlots.Count, 5); // fallback TFT 16:9 coords
            Eq(InGamePlaybook.TargetFor(combat, "task-04").V, 0.874);
            var bad = InGamePlaybook.Parse("not json");
            Eq(bad.Phase, "other");
            Eq(InGamePlaybook.IsPlanning(bad), false);
        });

        try
        {
            var handType = Type.GetType("TftAdvisor.Tests.HandTests, TftAdvisor.Tests");
            if (handType != null)
            {
                var m = handType.GetMethod("RunAll");
                if (m != null)
                {
                    var tuple = m.Invoke(null, null);
                    var tType = tuple.GetType();
                    int p = (int)tType.GetField("Item1").GetValue(tuple);
                    int f = (int)tType.GetField("Item2").GetValue(tuple);
                    var fails = (List<string>)tType.GetField("Item3").GetValue(tuple);
                    _passed += p;
                    if (fails != null && fails.Count > 0) Failures.AddRange(fails.Select(x => "HandTests: " + x));
                    Console.WriteLine($"PASS HandTests: {p} passed, {fails?.Count ?? 0} failed");
                }
            }
        }
        catch (Exception e)
        {
            Failures.Add("HandTests threw: " + (e.InnerException?.Message ?? e.Message));
        }

        Console.WriteLine();
        Console.WriteLine($"Tests: {_passed} passed, {Failures.Count} failed");
        if (Failures.Count > 0)
        {
            foreach (var f in Failures) Console.WriteLine("  - " + f);
            return 1;
        }
        return 0;
    }
}
