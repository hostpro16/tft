// Self-contained tests for the C# Hand + Jev + MCP port (no xunit; custom assertion helper).
// Entry point: HandTests.RunAll() -> (passed, failed, failures).
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using TftAdvisor.Core.Brain;
using TftAdvisor.Core.Hand;

namespace TftAdvisor.Tests;

public static class HandTests
{
    private static readonly ClientRect Client = new(100, 50, 1000, 500);

    public static (int passed, int failed, List<string> failures) RunAll()
    {
        var tests = new (string name, Func<Task> fn)[]
        {
            ("geometry: uvToScreen bounds roundtrip stale-frame fingerprint", () => { GeometryTest(); return Task.CompletedTask; }),
            ("gesture: drag path speed/steps/hold/exact target + click/key plans", () => { GestureTest(); return Task.CompletedTask; }),
            ("profile: normalize, buildGestureTemplate, save/load", () => { ProfileTest(); return Task.CompletedTask; }),
            ("logger: 500-line trim, seq, redaction, truncation, filters", () => { LoggerTest(); return Task.CompletedTask; }),
            ("hand fake driver: click maps uv to pixel, logs events, no raw trail", ClickTest),
            ("hand fake driver: drag intermediate moves + hold + no points in log", DragTest),
            ("hand guards: foreground mismatch / stale frame / out of bounds", GuardTest),
            ("hand stop/reset/dry-run + releaseHeld on error", StopResetDryRunTest),
            ("hand selftest points + get_geometry", () => { SelfTestAndGeometryTest(); return Task.CompletedTask; }),
            ("jev validation: questions/answers/accept confidence", () => { JevValidationTest(); return Task.CompletedTask; }),
            ("jev client: success logs request/response, key redacted", JevClientSuccessTest),
            ("jev client: missing key, HTTP 401, invalid + low-confidence answers, network error", JevClientErrorsTest),
            ("mcp: initialize, tools/list, tools/call, jev_decide, errors, logs", McpCoreTest),
            ("mcp: remaining tools wiring (drag/move/key/scroll/selftest/geometry)", McpToolsWiringTest),
        };

        int passed = 0, failed = 0;
        var failures = new List<string>();
        foreach (var (name, fn) in tests)
        {
            try
            {
                fn().GetAwaiter().GetResult();
                passed++;
            }
            catch (Exception ex)
            {
                failed++;
                failures.Add($"{name}: {ex.Message}");
            }
        }
        return (passed, failed, failures);
    }

    // ---- assertions -------------------------------------------------------

    private static void True(bool cond, string message = "expected true")
    {
        if (!cond) throw new Exception(message);
    }

    private static void Eq<T>(T actual, T expected, string message = null)
    {
        if (!EqualityComparer<T>.Default.Equals(actual, expected))
            throw new Exception($"{message ?? "eq"}: expected [{expected}] got [{actual}]");
    }

    private static void Near(double actual, double expected, double tol = 1e-9, string message = null)
    {
        if (double.IsNaN(actual) || Math.Abs(actual - expected) > tol)
            throw new Exception($"{message ?? "near"}: expected {expected} got {actual}");
    }

    private static void ThrowsCode(Action act, string code)
    {
        try
        {
            act();
        }
        catch (HandError e)
        {
            Eq(e.Code, code, "error code");
            return;
        }
        throw new Exception($"expected HandError {code}");
    }

    private static JsonObject O(JsonNode n) => n as JsonObject ?? throw new Exception("expected JsonObject but got null/other");
    private static JsonArray A(JsonNode n) => n as JsonArray ?? throw new Exception("expected JsonArray but got null/other");
    private static string S(JsonNode n) => Js.GetString(n);

    private static double N(JsonNode n)
    {
        if (Js.TryNumber(n, out var d)) return d;
        throw new Exception($"expected number but got [{n?.ToJsonString() ?? "null"}]");
    }

    private static bool B(JsonNode n) => Js.GetBool(n) ?? throw new Exception("expected bool");

    // ---- fixtures ---------------------------------------------------------

    private static string TempFile(string prefix)
    {
        var dir = Path.Combine(Path.GetTempPath(), prefix + "-" + Guid.NewGuid().ToString("N")[..10]);
        Directory.CreateDirectory(dir);
        return Path.Combine(dir, "flow.jsonl");
    }

    private static GameGeometry DefaultGeometry() => new()
    {
        Found = true,
        Hwnd = new IntPtr(1),
        HwndStr = "0x1",
        Title = "TFT",
        Pid = 10,
        Foreground = new ForegroundInfo { Title = "TFT", Pid = 10, Hwnd = new IntPtr(1), IsGame = true },
        Client = new ClientRect(Client.Left, Client.Top, Client.Width, Client.Height),
        Window = new WindowInfo { Left = 0, Top = 0, Width = 1024, Height = 540 },
    };

    private sealed class FakeDriver : IWin32Driver
    {
        public List<string> Calls { get; } = new();
        public GameGeometry GeometryValue { get; set; } = DefaultGeometry();
        public Func<GameGeometry> GeometryFn { get; set; }
        public Action<double, double> MoveAction { get; set; }
        public readonly bool[] LeftDown = { false };

        public bool EnsureDpiAware() => true;
        public Task Delay(double ms) => Task.CompletedTask;
        public GameGeometry GameGeometry(Regex gameRe) => GeometryFn != null ? GeometryFn() : GeometryValue;
        public CursorPoint CursorPos() => new(0, 0);

        public void MoveCursor(double x, double y)
        {
            MoveAction?.Invoke(x, y);
            Calls.Add($"move:{Js.RoundLong(x)},{Js.RoundLong(y)}");
        }

        public void MouseDown(string button) => Calls.Add("down:" + button);
        public void MouseUp(string button) => Calls.Add("up:" + button);
        public void Wheel(double delta) => Calls.Add("wheel:" + Js.Num(delta));
        public void KeyDown(int vk) => Calls.Add("keydown:" + vk);
        public void KeyUp(int vk) => Calls.Add("keyup:" + vk);

        public int KeyToVK(string key)
        {
            if (key == "bad") throw new HandError("invalid_key", "bad key");
            if (key == "space") return 0x20;
            return 0x41;
        }

        public bool IsLeftButtonDown() => LeftDown[0];
        public bool IsRightButtonDown() => false;
    }

    private sealed class FakeHandler : HttpMessageHandler
    {
        public int Calls;
        public string Url;
        public string Auth;
        public string Body;
        public Func<HttpRequestMessage, string, HttpResponseMessage> Responder;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            Url = request.RequestUri?.ToString();
            Auth = request.Headers.Authorization?.ToString();
            Body = request.Content != null ? await request.Content.ReadAsStringAsync(cancellationToken) : "";
            if (Responder != null) return Responder(request, Body);
            return JsonResponse(200, "{}");
        }

        public static HttpResponseMessage JsonResponse(int status, string json)
            => new((HttpStatusCode)status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

        public static HttpResponseMessage TextResponse(int status, string text)
            => new((HttpStatusCode)status) { Content = new StringContent(text, Encoding.UTF8, "text/plain") };
    }

    private sealed class FakeJev : IJevClient
    {
        public JsonNode LastState;
        public JsonNode LastQuestions;
        public string LastModel = "unset";
        public double LastMinConfidence = -1;
        public string KeyStatus => "SET";
        public string Endpoint => "fake://jev";

        public Task<JsonObject> AskAsync(JsonNode state = null, JsonNode questions = null, string model = null, double minConfidence = 0.6, CancellationToken cancellationToken = default)
        {
            LastState = state?.DeepClone();
            LastQuestions = questions?.DeepClone();
            LastModel = model;
            LastMinConfidence = minConfidence;
            return Task.FromResult<JsonObject>(new JsonObject
            {
                ["ok"] = true,
                ["answers"] = new JsonObject
                {
                    ["next_action"] = new JsonObject { ["type"] = "choice", ["choice"] = "pick_orb", ["confidence"] = 0.95 },
                    ["has_orb"] = new JsonObject { ["type"] = "noul", ["noul"] = 0.99 },
                },
                ["accepted"] = new JsonObject
                {
                    ["next_action"] = new JsonObject { ["accepted"] = true, ["choice"] = "pick_orb" },
                    ["has_orb"] = new JsonObject { ["accepted"] = true, ["bool"] = true },
                },
                ["usage"] = new JsonObject { ["input_tokens"] = 10, ["output_tokens"] = 1, ["cost"] = 0.00001 },
                ["validation"] = new JsonObject { ["ok"] = true, ["errors"] = new JsonArray() },
                ["latency_ms"] = 12,
                ["model"] = "typesafe/jev-1.16",
            });
        }
    }

    private const string QuestionsJson = """
{
  "next_action": {
    "type": "choice",
    "instructions": "Chọn hành động tiếp theo",
    "criteria": { "pick_orb": "có orb", "wait": "chưa cần làm gì" }
  },
  "has_orb": {
    "type": "noul",
    "instructions": "Có orb cần nhặt không?",
    "criteria": { "true": "có", "false": "không" }
  }
}
""";

    // ---- tests ------------------------------------------------------------

    private static void GeometryTest()
    {
        var p0 = HandGeometry.UvToScreen(Client, 0, 0);
        Eq(p0.X, 100); Eq(p0.Y, 50);
        var p1 = HandGeometry.UvToScreen(Client, 1, 1);
        Eq(p1.X, 1099); Eq(p1.Y, 549);
        var pMid = HandGeometry.UvToScreen(Client, 0.5, 0.5);
        Eq(pMid.X, 600); Eq(pMid.Y, 300);
        var p = HandGeometry.UvToScreen(Client, 0.25, 0.75);
        var back = HandGeometry.ScreenToUV(Client, p.X, p.Y);
        True(Math.Abs(back.U - 0.25) * Client.Width <= 1, "u roundtrip");
        True(Math.Abs(back.V - 0.75) * Client.Height <= 1, "v roundtrip");
        ThrowsCode(() => HandGeometry.ValidateUV(1.1, 0.5), "target_out_of_bounds");
        ThrowsCode(() => HandGeometry.ValidateUV(-0.01, 0.5), "target_out_of_bounds");
        ThrowsCode(() => HandGeometry.AssertFrameMatches(new FrameClient(1920, 1080), Client), "stale_frame");
        True(HandGeometry.AssertFrameMatches(new FrameClient(1000, 500), Client), "matching frame");
        var pts = HandGeometry.SelfTestPoints(Client);
        Eq(pts.Count, 5);
        True(pts.Max(x => x.ErrorPx.Max()) <= 1, "selftest max error <= 1px");
        Eq(HandGeometry.AspectOf(1920, 1080), "16:9");
        var fp = HandGeometry.ProfileFingerprint("tft", 1920, 1080, 100);
        Eq(S(fp["game"]), "tft");
        Eq(S(fp["aspect"]), "16:9");
        Eq(N(fp["hud_scale"]), 100);
    }

    private static void GestureTest()
    {
        var tpl = new JsonObject
        {
            ["speed_px_per_ms"] = 2, ["min_ms"] = 100, ["max_ms"] = 900, ["steps"] = 10,
            ["hover_ms"] = 30, ["hold_before_move_ms"] = 25, ["step_pause_ms"] = 5, ["settle_ms"] = 150,
        };
        var plan = GesturePlanner.PlanDrag(new ScreenPoint(100, 100), new ScreenPoint(500, 100), tpl);
        Eq(plan.DistancePx, 400.0);
        Eq(plan.DurationMs, 200.0);
        Eq(plan.Steps, 10);
        Eq(plan.Points.Count, 10);
        var last = plan.Points[^1];
        Eq(last.X, 500); Eq(last.Y, 100); Eq(last.WaitMs, 5.0);
        Eq(plan.HoldBeforeMoveMs, 25.0);
        Eq(plan.Points[0].X, 140); Eq(plan.Points[0].Y, 100);

        var slow = GesturePlanner.PlanDrag(new ScreenPoint(0, 0), new ScreenPoint(10, 0),
            new JsonObject { ["speed_px_per_ms"] = 100, ["min_ms"] = 120, ["max_ms"] = 500, ["steps"] = 4 });
        Eq(slow.DurationMs, 120.0);
        var fast = GesturePlanner.PlanDrag(new ScreenPoint(0, 0), new ScreenPoint(5000, 0),
            new JsonObject { ["speed_px_per_ms"] = 1, ["min_ms"] = 120, ["max_ms"] = 900, ["steps"] = 4 });
        Eq(fast.DurationMs, 900.0);
        var dc = GesturePlanner.PlanClick(2);
        Eq(dc.Count, 2);
        Eq(dc.GapMs, 110.0);
        Eq(GesturePlanner.PlanClick(1).Count, 1);
        Eq(GesturePlanner.PlanKey().HoldMs, 35.0);
        Eq(GesturePlanner.PlanKey(holdMs: 2).HoldMs, 5.0);
    }

    private static void ProfileTest()
    {
        var raw = JsonNode.Parse("""{"gestures":{"drag":{"speed_px_per_ms":2.5,"steps":-3}}}""") as JsonObject;
        var norm = HandProfileSchema.NormalizeProfile(raw);
        Eq(Js.NumberOrNull(norm.Gestures["drag"]["speed_px_per_ms"]), 2.5);
        Eq(Js.NumberOrNull(norm.Gestures["drag"]["steps"]), 8.0);
        True(norm.Gestures.ContainsKey("click") && norm.Gestures.ContainsKey("double_click") && norm.Gestures.ContainsKey("press_key"), "default gestures present");

        var samples = new List<DragSample>
        {
            new(0, 100, 100), new(20, 101, 100), new(40, 105, 100),
            new(60, 130, 100), new(80, 180, 100), new(100, 200, 100),
        };
        var tpl = HandProfileSchema.BuildGestureTemplate(samples, HandProfileSchema.DefaultDragTemplate());
        Eq(B(tpl["calibrated"]), true);
        True(N(tpl["speed_px_per_ms"]) > 0.2, "speed > 0.2");
        True(N(tpl["hold_before_move_ms"]) >= 5, "hold >= 5");
        True(N(tpl["steps"]) >= 4, "steps >= 4");
        Eq(N(tpl["measured_distance_px"]), 100.0);
        Near(N(tpl["speed_px_per_ms"]), 1.25);
        Eq(N(tpl["hold_before_move_ms"]), 40.0);
        Eq(N(tpl["steps"]), 4.0);
        Eq(N(tpl["measured_move_ms"]), 80.0);
        Eq(B(HandProfileSchema.BuildGestureTemplate(new List<DragSample> { new(0, 1, 1) })["calibrated"]), false);

        var file = Path.Combine(Path.GetTempPath(), "tft-prof-" + Guid.NewGuid().ToString("N")[..10], "profile.json");
        var toSave = new JsonObject { ["gestures"] = new JsonObject { ["drag"] = tpl.DeepClone() } };
        var saved = HandProfileSchema.SaveProfile(toSave, file);
        var loaded = HandProfileSchema.LoadProfile(file);
        Eq(loaded.Exists, true);
        Eq(Js.NumberOrNull(loaded.Profile.Gestures["drag"]["speed_px_per_ms"]), Js.NumberOrNull(saved.Gestures["drag"]["speed_px_per_ms"]));
        Eq(Js.GetBool(loaded.Profile.Gestures["drag"]["calibrated"]), true);
        Eq(HandProfileSchema.LoadProfile(file + ".missing").Exists, false);
    }

    private static void LoggerTest()
    {
        var file = TempFile("tft-cs-log");
        for (int i = 0; i < 600; i++)
        {
            FlowLog.Append(new JsonObject
            {
                ["trace_id"] = "t1", ["module"] = "hand", ["event"] = "hand.test", ["phase"] = "ok",
                ["data"] = new JsonObject { ["i"] = i },
            }, file, 1000 + i);
        }
        var raw = File.ReadAllText(file).Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 0).ToList();
        Eq(raw.Count, FlowLog.MaxLogLines);
        var first = O(JsonNode.Parse(raw[0]));
        var last = O(JsonNode.Parse(raw[^1]));
        Eq(N(O(first["data"])["i"]), 100.0);
        Eq(N(last["seq"]), 600.0);
        Eq(N(O(last["data"])["i"]), 599.0);
        True(raw.All(l => N(O(JsonNode.Parse(l))["seq"]) >= 101), "seq >= 101");

        var rec = FlowLog.Append(new JsonObject
        {
            ["trace_id"] = "t2", ["module"] = "brain", ["event"] = "brain.jev.response", ["phase"] = "error",
            ["error"] = new JsonObject
            {
                ["code"] = "timeout", ["message"] = "boom", ["stage"] = "brain.jev", ["retryable"] = true,
                ["details"] = new JsonObject { ["key"] = "abc" },
            },
            ["data"] = new JsonObject
            {
                ["OPENROUTER_API_KEY"] = "sk-or-secret",
                ["note"] = "data:image/png;base64,AAAA",
                ["authorization"] = "Bearer xyz",
            },
        }, file, 9999);
        var recData = O(rec["data"]);
        Eq(S(recData["OPENROUTER_API_KEY"]), "SET");
        Eq(S(recData["authorization"]), "SET");
        True(!S(recData["note"]).Contains("AAAA"), "base64 redacted");
        var recErr = O(rec["error"]);
        Eq(S(recErr["code"]), "timeout");
        Eq(S(recErr["message"]), "boom");
        Eq(S(recErr["stage"]), "brain.jev");
        Eq(B(recErr["retryable"]), true);
        Eq(S(O(recErr["details"])["key"]), "abc");
        Eq(S(rec["trace_id"]), "t2");
        True(!string.IsNullOrEmpty(S(rec["ts"])), "ts present");
        Eq(N(rec["ts_ms"]), 9999.0);
        True(N(rec["seq"]) > 600, "seq > 600");

        var big = FlowLog.Append(new JsonObject
        {
            ["trace_id"] = "t3", ["module"] = "hand", ["event"] = "hand.test", ["phase"] = "ok",
            ["data"] = new JsonObject { ["big"] = new string('x', 10000) },
        }, file, 99999);
        Eq(B(O(big["data"])["truncated"]), true);
        True(!string.IsNullOrEmpty(S(O(big["data"])["full_hash"])), "full_hash present");

        var rows = FlowLog.Read(file, traceId: "t2", onlyErrors: true);
        Eq(rows.Count, 1);
        Eq(S(O(O(FlowLog.Redact(JsonNode.Parse("""{"a":{"token":""}}""")))["a"])["token"]), "EMPTY");
        True(Regex.IsMatch(FlowLog.MakeTraceId("hand"), @"^hand-\d{8}-\d{6}-[0-9a-f]{4}$"), "trace id format");
    }

    private static async Task ClickTest()
    {
        var file = TempFile("tft-cs-hand-log");
        var drv = new FakeDriver();
        var hand = new HandController(new HandOptions
        {
            Driver = drv, ProfileFile = Path.Combine(Path.GetTempPath(), "missing-prof-" + Guid.NewGuid().ToString("N") + ".json"),
            LogFile = file, TraceId = "hand-test-1",
        });
        var res = await hand.ClickAtAsync(0.5, 0.5);
        Eq(B(res["ok"]), true);
        var clicked = A(res["clicked_screen"]);
        Eq(N(clicked[0]), 600.0); Eq(N(clicked[1]), 300.0);
        var norm = A(res["normalized"]);
        Eq(N(norm[0]), 0.5); Eq(N(norm[1]), 0.5);
        Eq(B(res["frame_checked"]), false);
        Eq(string.Join("|", drv.Calls), "move:600,300|down:left|up:left");

        var rows = FlowLog.Read(file, traceId: "hand-test-1");
        var events = rows.Select(r => $"{S(r["event"])}:{S(r["phase"])}").ToList();
        True(events.Contains("system.start:ok"), "system.start:ok");
        True(events.Contains("hand.guard:start") && events.Contains("hand.guard:ok"), "guard start/ok");
        True(events.Contains("hand.gesture:ok") && events.Contains("hand.input:ok") && events.Contains("hand.result:ok"), "gesture/input/result ok");
        var resultRow = rows.First(r => S(r["event"]) == "hand.result" && S(r["phase"]) == "ok");
        Eq(S(resultRow["action_id"]), S(res["action_id"]));
        True(resultRow["latency_ms"] != null && Js.TryNumber(resultRow["latency_ms"], out _), "latency number");
        Eq(N(A(O(resultRow["data"])["clicked_screen"])[0]), 600.0);
        True(!rows.Any(r => r.ToJsonString().Contains("raw_trail")), "no raw_trail");

        // matching frame_client passes frame check
        var framed = await hand.ClickAtAsync(0.5, 0.5, "left", 1, null, new FrameClient(1000, 500));
        Eq(B(framed["ok"]), true);
        Eq(B(framed["frame_checked"]), true);
    }

    private static async Task DragTest()
    {
        var file = TempFile("tft-cs-hand-drag");
        var drv = new FakeDriver();
        var profile = JsonNode.Parse("""{"gestures":{"drag":{"speed_px_per_ms":5,"steps":6,"hold_before_move_ms":15,"step_pause_ms":4,"settle_ms":20,"hover_ms":10,"min_ms":50,"max_ms":500}}}""") as JsonObject;
        var hand = new HandController(new HandOptions { Driver = drv, LogFile = file, TraceId = "hand-drag-1", Profile = profile });
        var res = await hand.DragAsync(0.1, 0.2, 0.3, 0.2);
        Eq(B(res["ok"]), true);
        Eq(N(res["distance_px"]), 200.0);
        Eq(N(res["steps"]), 6.0);
        var fromS = A(res["from_screen"]);
        var toS = A(res["to_screen"]);
        Eq(N(fromS[0]), 200.0); Eq(N(fromS[1]), 150.0);
        Eq(N(toS[0]), 400.0); Eq(N(toS[1]), 150.0);
        var moves = drv.Calls.Where(c => c.StartsWith("move:")).ToList();
        Eq(moves.Count, 7);
        Eq(drv.Calls[1], "down:left");
        Eq(drv.Calls[^1], "up:left");

        var rows = FlowLog.Read(file, traceId: "hand-drag-1");
        var g = rows.First(r => S(r["event"]) == "hand.gesture" && S(r["phase"]) == "ok");
        var gd = O(g["data"]);
        Eq(S(gd["template"]), "drag");
        Eq(N(gd["speed_px_per_ms"]), 5.0);
        Eq(N(gd["steps"]), 6.0);
        Eq(N(gd["hold_before_move_ms"]), 15.0);
        True(N(gd["duration_ms"]) >= 50, "duration >= 50");
        True(!g.ToJsonString().Contains("\"points\""), "no points array in gesture log");
        True(rows.Any(r => S(r["event"]) == "hand.profile"), "profile log present");
    }

    private static async Task GuardTest()
    {
        var file = TempFile("tft-cs-hand-guard");
        var drv = new FakeDriver();
        drv.GeometryValue = new GameGeometry
        {
            Found = true, Hwnd = new IntPtr(1), HwndStr = "0x1", Title = "TFT",
            Foreground = new ForegroundInfo { Title = "Visual Studio Code", Pid = 5, Hwnd = new IntPtr(2), IsGame = false },
            Client = new ClientRect(Client.Left, Client.Top, Client.Width, Client.Height),
            Window = null,
        };
        var hand = new HandController(new HandOptions { Driver = drv, LogFile = file, TraceId = "hand-guard-1" });
        var res = await hand.ClickAtAsync(0.5, 0.5);
        Eq(B(res["ok"]), false);
        Eq(S(O(res["error"])["code"]), "window_not_foreground");
        Eq(drv.Calls.Count, 0);
        var rows = FlowLog.Read(file, traceId: "hand-guard-1", onlyErrors: true);
        True(rows.Any(r => S(r["event"]) == "hand.guard" && S(O(r["error"])["code"]) == "window_not_foreground"), "guard error logged");

        var drv2 = new FakeDriver();
        var hand2 = new HandController(new HandOptions { Driver = drv2, LogFile = file, TraceId = "hand-guard-2" });
        var stale = await hand2.ClickAtAsync(0.5, 0.5, "left", 1, null, new FrameClient(1920, 1080));
        Eq(B(stale["ok"]), false);
        Eq(S(O(stale["error"])["code"]), "stale_frame");
        var oob = await hand2.DragAsync(1.2, 0.5, 0.5, 0.5);
        Eq(B(oob["ok"]), false);
        Eq(S(O(oob["error"])["code"]), "target_out_of_bounds");
        var badKey = await hand2.PressKeyAsync("bad");
        Eq(B(badKey["ok"]), false);
        Eq(S(O(badKey["error"])["code"]), "invalid_key");
        Eq(drv2.Calls.Count, 0);

        // not found window
        var drv3 = new FakeDriver();
        drv3.GeometryFn = () => new GameGeometry { Found = false, Foreground = new ForegroundInfo { Title = "", Pid = 0 } };
        var hand3 = new HandController(new HandOptions { Driver = drv3, LogFile = file, TraceId = "hand-guard-3" });
        var notFound = await hand3.ClickAtAsync(0.5, 0.5);
        Eq(S(O(notFound["error"])["code"]), "window_not_found");
    }

    private static async Task StopResetDryRunTest()
    {
        var file = TempFile("tft-cs-hand-stop");
        var drv = new FakeDriver();
        var hand = new HandController(new HandOptions { Driver = drv, LogFile = file, TraceId = "hand-stop-1" });
        var stopped = hand.Stop("test-stop");
        Eq(B(stopped["ok"]), true);
        Eq(B(stopped["stopped"]), true);
        var blocked = await hand.PressKeyAsync("space");
        Eq(B(blocked["ok"]), false);
        Eq(S(O(blocked["error"])["code"]), "emergency_stop");
        hand.Reset();
        var key = await hand.PressKeyAsync("space");
        Eq(B(key["ok"]), true);
        Eq(N(key["vk"]), 32.0);
        True(drv.Calls.Contains("keydown:32") && drv.Calls.Contains("keyup:32"), "key down/up calls");

        var dryDrv = new FakeDriver();
        var dry = new HandController(new HandOptions { Driver = dryDrv, LogFile = file, TraceId = "hand-dry-1", DryRun = true });
        var r = await dry.ClickAtAsync(0.5, 0.5);
        Eq(B(r["ok"]), true);
        Eq(B(r["dry_run"]), true);
        Eq(dryDrv.Calls.Count, 0);
        var rows = FlowLog.Read(file, traceId: "hand-dry-1");
        True(rows.Any(x => S(x["event"]) == "hand.input" && S(O(x["data"])["action"]) == "dry_run"), "dry_run input logged");

        // releaseHeld on mid-drag error: second cursor move fails after mouse down -> mouseUp released
        var errDrv = new FakeDriver();
        int moves = 0;
        errDrv.MoveAction = (x, y) =>
        {
            moves++;
            if (moves == 2) throw new HandError("input_failed", "boom");
        };
        var handErr = new HandController(new HandOptions { Driver = errDrv, LogFile = file, TraceId = "hand-err-1" });
        var fail = await handErr.DragAsync(0.1, 0.2, 0.3, 0.2);
        Eq(B(fail["ok"]), false);
        Eq(S(O(fail["error"])["code"]), "input_failed");
        True(errDrv.Calls.Contains("down:left"), "mouse down happened");
        True(errDrv.Calls.Last() == "up:left", "held button released on error");
        Eq(A(handErr.GetHeld()["buttons"]).Count, 0);
    }

    private static void SelfTestAndGeometryTest()
    {
        var file = TempFile("tft-cs-hand-self");
        var hand = new HandController(new HandOptions { Driver = new FakeDriver(), LogFile = file, TraceId = "hand-self-1" });
        var r = hand.SelfTest();
        Eq(B(r["ok"]), true);
        Eq(S(r["title"]), "TFT");
        Eq(A(r["points"]).Count, 5);
        True(N(r["max_roundtrip_error_px"]) <= 1, "selftest err <= 1");
        var rows = FlowLog.Read(file, traceId: "hand-self-1");
        True(rows.Any(x => S(x["event"]) == "hand.selftest" && S(x["phase"]) == "ok"), "hand.selftest ok logged");

        var geom = hand.GetGeometry().ToJson();
        Eq(B(geom["found"]), true);
        Eq(S(geom["title"]), "TFT");
        Eq(N(O(geom["client"])["width"]), 1000.0);
        Eq(S(geom["hwndStr"]), "0x1");
        True(hand.GetCursor().HasValue, "cursor available");
    }

    private static void JevValidationTest()
    {
        var questions = JsonNode.Parse(QuestionsJson);
        Eq(JevClient.ValidateQuestions(questions).Ok, true);
        Eq(JevClient.ValidateQuestions(JsonNode.Parse("""{"q":{"type":"choice","instructions":"x","criteria":{}}}""")).Ok, false);
        Eq(JevClient.ValidateQuestions(JsonNode.Parse("""{"q":{"type":"noul","instructions":"x","criteria":{"true":"a"}}}""")).Ok, false);
        Eq(JevClient.ValidateQuestions(JsonNode.Parse("""{"q":{"type":"box","instructions":"x"}}""")).Ok, true);
        Eq(JevClient.ValidateQuestions(JsonNode.Parse("""{"q":{"type":"score","instructions":"x","criteria":["a"]}}""")).Ok, false);
        Eq(JevClient.ValidateQuestions(JsonNode.Parse("""{"q":{"type":"bogus","instructions":"x"}}""")).Ok, false);
        Eq(JevClient.ValidateQuestions(JsonNode.Parse("{}")).Ok, false);

        var good = JevClient.ValidateJevAnswers(JsonNode.Parse("""
        {
          "next_action": { "type": "choice", "choice": "pick_orb", "confidence": 0.95, "probabilities": { "pick_orb": 0.95, "wait": 0.05 } },
          "has_orb": { "type": "noul", "noul": 0.99 }
        }
        """), questions);
        Eq(good.Ok, true);

        var bad = JevClient.ValidateJevAnswers(JsonNode.Parse("""
        {
          "next_action": { "type": "choice", "choice": "roll_shop", "confidence": 1.2 },
          "has_orb": { "type": "noul", "noul": 2 }
        }
        """), questions);
        Eq(bad.Ok, false);
        True(bad.Errors.Any(e => e.Contains("not in options")), "choice option error");
        True(bad.Errors.Any(e => e.Contains("noul")), "noul error");
        True(bad.Errors.Any(e => e.Contains("confidence")), "confidence error");

        var boxQ = JsonNode.Parse("""{"pos":{"type":"box","instructions":"find"}}""");
        Eq(JevClient.ValidateJevAnswers(JsonNode.Parse("""{"pos":{"type":"box","box":{"top":0.1,"bottom":0.3,"left":0.2,"right":0.4},"confidence":0.9}}"""), boxQ).Ok, true);
        Eq(JevClient.ValidateJevAnswers(JsonNode.Parse("""{"pos":{"type":"box","box":{"top":0.5,"bottom":0.2,"left":0.2,"right":0.4},"confidence":0.9}}"""), boxQ).Ok, false);
        var scoreQ = JsonNode.Parse("""{"s":{"type":"score","instructions":"rate","criteria":["low","mid","high"]}}""");
        Eq(JevClient.ValidateJevAnswers(JsonNode.Parse("""{"s":{"type":"score","score":2}}"""), scoreQ).Ok, true);
        Eq(JevClient.ValidateJevAnswers(JsonNode.Parse("""{"s":{"type":"score","score":"x"}}"""), scoreQ).Ok, false);

        Eq(B(JevClient.AcceptAnswer(JsonNode.Parse("""{"type":"choice","choice":"pick_orb","confidence":0.5}"""), 0.6)["accepted"]), false);
        var noul = JevClient.AcceptAnswer(JsonNode.Parse("""{"type":"noul","noul":0.9}"""));
        Eq(B(noul["accepted"]), true);
        Eq(B(noul["bool"]), true);
        Near(N(noul["confidence"]), 0.9);
        var score = JevClient.AcceptAnswer(JsonNode.Parse("""{"type":"score","score":3}"""));
        Eq(N(score["score"]), 3.0);
        Eq(S(JevClient.AcceptAnswer(JsonNode.Parse("""{"type":"choice","choice":"wait","confidence":0.3}"""), 0.6)["reason"]), "low_confidence");
    }

    private static async Task JevClientSuccessTest()
    {
        var file = TempFile("tft-cs-jev");
        var handler = new FakeHandler
        {
            Responder = (req, body) => FakeHandler.JsonResponse(200, """
            {
              "id": "dec-1", "model": "typesafe/jev-1.16", "provider": "typesafe",
              "answers": {
                "next_action": { "type": "choice", "choice": "pick_orb", "confidence": 0.93, "probabilities": { "pick_orb": 0.93, "wait": 0.07 } },
                "has_orb": { "type": "noul", "noul": 0.97 }
              },
              "usage": { "input_tokens": 525, "output_tokens": 12, "cost": 0.000011 }
            }
            """),
        };
        var jev = new JevClient(new JevOptions
        {
            Handler = handler, ApiKey = "sk-test-secret", LogFile = file, TraceId = "brain-test-1",
            Endpoint = "https://example.test/api/v1/decisions",
        });
        Eq(jev.KeyStatus, "SET");
        var questions = JsonNode.Parse(QuestionsJson);
        var state = JsonNode.Parse("""{"gold":32,"level":6,"orbs":[{"id":"orb-1"}]}""");
        var res = await jev.AskAsync(state, questions, null, 0.6);
        Eq(B(res["ok"]), true);
        Eq(S(O(O(res["accepted"])["next_action"])["choice"]), "pick_orb");
        Eq(B(O(O(res["accepted"])["has_orb"])["bool"]), true);
        Near(N(O(res["usage"])["cost"]), 0.000011, 1e-12);
        Eq(handler.Calls, 1);
        Eq(handler.Url, "https://example.test/api/v1/decisions");
        Eq(handler.Auth, "Bearer sk-test-secret");
        var sent = O(JsonNode.Parse(handler.Body));
        Eq(S(sent["model"]), "typesafe/jev-1.16");
        Eq(S(O(O(sent["questions"])["next_action"])["type"]), "choice");
        Eq(N(O(sent["state"])["gold"]), 32.0);
        var raw = File.ReadAllText(file);
        True(!raw.Contains("sk-test-secret"), "API key never logged");

        var rows = FlowLog.Read(file, traceId: "brain-test-1");
        var req = rows.First(r => S(r["event"]) == "brain.jev.request");
        Eq(S(O(req["data"])["OPENROUTER_API_KEY"]), "SET");
        var resp = rows.First(r => S(r["event"]) == "brain.jev.response" && S(r["phase"]) == "ok");
        var respData = O(resp["data"]);
        Near(N(O(respData["usage"])["cost"]), 0.000011, 1e-12);
        var respAnswers = O(respData["answers"]);
        Near(N(O(respAnswers["has_orb"])["noul"]), 0.97);

        var noKeyHandler = new FakeHandler();
        var noKey = new JevClient(new JevOptions { Handler = noKeyHandler, ApiKey = "", LogFile = file, TraceId = "brain-test-2" });
        Eq(noKey.KeyStatus, "EMPTY");
        var r2 = await noKey.AskAsync(new JsonObject(), questions);
        Eq(B(r2["ok"]), false);
        Eq(S(O(r2["error"])["code"]), "missing_api_key");
        Eq(noKeyHandler.Calls, 0);
        var rows2 = FlowLog.Read(file, traceId: "brain-test-2", onlyErrors: true);
        var errRow = rows2.First(r => S(r["event"]) == "brain.jev.error");
        Eq(S(O(errRow["data"])["OPENROUTER_API_KEY"]), "EMPTY");
    }

    private static async Task JevClientErrorsTest()
    {
        var file = TempFile("tft-cs-jev-err");
        var questions = JsonNode.Parse(QuestionsJson);

        var h401 = new FakeHandler { Responder = (req, b) => FakeHandler.TextResponse(401, "unauthorized") };
        var jev = new JevClient(new JevOptions { Handler = h401, ApiKey = "sk-x", LogFile = file, TraceId = "brain-err-1" });
        var r = await jev.AskAsync(new JsonObject(), questions);
        Eq(B(r["ok"]), false);
        Eq(S(O(r["error"])["code"]), "jev_auth_error");
        var rows = FlowLog.Read(file, traceId: "brain-err-1", onlyErrors: true);
        var lastRow = rows[^1];
        Eq(S(lastRow["event"]), "brain.jev.response");
        Eq(S(O(lastRow["error"])["code"]), "jev_auth_error");
        Eq(N(O(lastRow["data"])["http_status"]), 401.0);

        var hBad = new FakeHandler
        {
            Responder = (req, b) => FakeHandler.JsonResponse(200, """
            {"answers":{"next_action":{"type":"choice","choice":"nope","confidence":0.9},"has_orb":{"type":"noul","noul":0.9}}}
            """),
        };
        var jev2 = new JevClient(new JevOptions { Handler = hBad, ApiKey = "sk-x", LogFile = file, TraceId = "brain-bad-1" });
        var r2 = await jev2.AskAsync(new JsonObject(), questions);
        Eq(B(r2["ok"]), false);
        Eq(S(O(r2["error"])["code"]), "jev_invalid_answers");
        var errs = A(O(r2["validation"])["errors"]);
        True(errs.Any(e => S(e).Contains("not in options")), "invalid answers includes not in options");

        var hLow = new FakeHandler
        {
            Responder = (req, b) => FakeHandler.JsonResponse(200, """
            {"answers":{"next_action":{"type":"choice","choice":"wait","confidence":0.3},"has_orb":{"type":"noul","noul":0.9}}}
            """),
        };
        var jev3 = new JevClient(new JevOptions { Handler = hLow, ApiKey = "sk-x", LogFile = file, TraceId = "brain-low-1" });
        var r3 = await jev3.AskAsync(new JsonObject(), questions, null, 0.6);
        Eq(B(r3["ok"]), true);
        Eq(S(O(O(r3["rejected"])["next_action"])["reason"]), "low_confidence");
        Eq(B(O(O(r3["accepted"])["has_orb"])["bool"]), true);

        var hThrow = new FakeHandler { Responder = (req, b) => throw new HttpRequestException("network down") };
        var jev4 = new JevClient(new JevOptions { Handler = hThrow, ApiKey = "sk-x", LogFile = file, TraceId = "brain-net-1" });
        var r4 = await jev4.AskAsync(new JsonObject(), questions);
        Eq(B(r4["ok"]), false);
        Eq(S(O(r4["error"])["code"]), "jev_network_error");

        var jev5 = new JevClient(new JevOptions { Handler = hThrow, ApiKey = "sk-x", LogFile = file, TraceId = "brain-invq-1" });
        var r5 = await jev5.AskAsync(new JsonObject(), new JsonObject { ["q"] = new JsonObject { ["type"] = "choice", ["instructions"] = "x", ["criteria"] = new JsonObject() } });
        Eq(B(r5["ok"]), false);
        Eq(S(O(r5["error"])["code"]), "jev_invalid_questions");
        var invRows = FlowLog.Read(file, traceId: "brain-invq-1", onlyErrors: true);
        True(invRows.Any(x => S(x["event"]) == "brain.jev.error" && S(O(x["error"])["code"]) == "jev_invalid_questions"), "invalid questions logged");
    }

    private static async Task McpCoreTest()
    {
        var file = TempFile("tft-cs-mcp");
        var logger = new FlowLogger(file, "mcp-test-1", "hand");
        var drv = new FakeDriver();
        var hand = new HandController(new HandOptions { Driver = drv, LogFile = file, TraceId = "mcp-test-1" });
        var fakeJev = new FakeJev();
        var ctx = new McpContext { Hand = hand, Jev = fakeJev, Logger = logger, TraceId = "mcp-test-1", LogFile = file };

        var init = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}"""), ctx);
        var initResult = O(init["result"]);
        Eq(S(initResult["protocolVersion"]), "2024-11-05");
        Eq(S(O(initResult["serverInfo"])["name"]), "tft-hand");
        Eq(B(O(O(initResult["capabilities"])["tools"])["listChanged"]), false);
        True(S(initResult["instructions"]).Contains("stop"), "instructions present");

        Eq(await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","method":"notifications/initialized"}"""), ctx), null);
        var ping = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":9,"method":"ping"}"""), ctx);
        True(ping["result"] is JsonObject, "ping returns {}");

        var list = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":2,"method":"tools/list"}"""), ctx);
        var names = A(O(list["result"])["tools"]).Select(t => S(O(t)["name"])).ToList();
        foreach (var n in new[] { "click_at", "right_click_at", "drag", "move_to", "press_key", "scroll", "get_geometry", "selftest", "stop", "reset", "jev_decide" })
            True(names.Contains(n), "tools/list missing " + n);

        var click = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"click_at","arguments":{"u":0.5,"v":0.5}}}"""), ctx);
        var clickResult = O(click["result"]);
        Eq(B(clickResult["isError"]), false);
        var parsed = O(JsonNode.Parse(S(O(A(clickResult["content"])[0])["text"])));
        Eq(B(parsed["ok"]), true);
        var clicked = A(parsed["clicked_screen"]);
        Eq(N(clicked[0]), 600.0); Eq(N(clicked[1]), 300.0);
        Eq(B(O(clickResult["structuredContent"])["ok"]), true);

        var bad = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"click_at","arguments":{"u":"nope","v":0.5}}}"""), ctx);
        var badResult = O(bad["result"]);
        Eq(B(badResult["isError"]), true);
        var badParsed = O(JsonNode.Parse(S(O(A(badResult["content"])[0])["text"])));
        Eq(S(O(badParsed["error"])["code"]), "invalid_arguments");

        var stop = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"stop","arguments":{"reason":"test"}}}"""), ctx);
        Eq(B(O(stop["result"])["isError"]), false);
        var blocked = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"right_click_at","arguments":{"u":0.5,"v":0.5}}}"""), ctx);
        Eq(B(O(blocked["result"])["isError"]), true);
        var reset = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"reset","arguments":{}}}"""), ctx);
        Eq(B(O(reset["result"])["isError"]), false);

        var questions = JsonNode.Parse(QuestionsJson);
        var jdMsg = new JsonObject
        {
            ["jsonrpc"] = "2.0", ["id"] = 7, ["method"] = "tools/call",
            ["params"] = new JsonObject
            {
                ["name"] = "jev_decide",
                ["arguments"] = new JsonObject
                {
                    ["state"] = new JsonObject { ["gold"] = 10 },
                    ["questions"] = questions.DeepClone(),
                },
            },
        };
        var jd = await McpServer.HandleMcpMessageAsync(jdMsg, ctx);
        var jdResult = O(jd["result"]);
        Eq(B(jdResult["isError"]), false);
        var jdParsed = O(JsonNode.Parse(S(O(A(jdResult["content"])[0])["text"])));
        Eq(S(O(O(jdParsed["accepted"])["next_action"])["choice"]), "pick_orb");
        True(fakeJev.LastModel == null, "no model override passed");
        Near(fakeJev.LastMinConfidence, 0.6);
        Eq(N(O(fakeJev.LastState)["gold"]), 10.0);

        var unknown = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":8,"method":"bogus"}"""), ctx);
        Eq(N(O(unknown["error"])["code"]), -32601.0);
        var missingName = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{}}"""), ctx);
        Eq(N(O(missingName["error"])["code"]), -32602.0);
        var invalidReq = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"id":1}"""), ctx);
        Eq(N(O(invalidReq["error"])["code"]), -32600.0);
        var unknownTool = await McpServer.HandleMcpMessageAsync(JsonNode.Parse("""{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"nope","arguments":{}}}"""), ctx);
        var unknownParsed = O(JsonNode.Parse(S(O(A(O(unknownTool["result"])["content"])[0])["text"])));
        Eq(S(O(unknownParsed["error"])["code"]), "unknown_tool");

        var rows = FlowLog.Read(file, traceId: "mcp-test-1");
        True(rows.Any(r => S(r["event"]) == "mcp.tool.call" && S(O(r["data"])["tool"]) == "click_at"), "mcp.tool.call logged");
        True(rows.Any(r => S(r["event"]) == "mcp.tool.result" && S(r["phase"]) == "error" && S(O(r["data"])["tool"]) == "click_at"), "mcp.tool.result error logged");
        True(rows.Any(r => S(r["event"]) == "mcp.tool.result" && S(r["phase"]) == "ok" && S(O(r["data"])["tool"]) == "jev_decide"), "jev result logged");
    }

    private static async Task McpToolsWiringTest()
    {
        var file = TempFile("tft-cs-mcp-wire");
        var logger = new FlowLogger(file, "mcp-wire-1", "hand");
        var drv = new FakeDriver();
        var hand = new HandController(new HandOptions { Driver = drv, LogFile = file, TraceId = "mcp-wire-1" });
        var ctx = new McpContext { Hand = hand, Jev = null, Logger = logger, TraceId = "mcp-wire-1", LogFile = file };

        async Task<JsonObject> Call(string json)
        {
            var res = await McpServer.HandleMcpMessageAsync(JsonNode.Parse(json), ctx);
            return O(res["result"]);
        }

        var geomMsg = await Call("""{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_geometry","arguments":{}}}""");
        Eq(B(geomMsg["isError"]), false);
        var geomParsed = O(JsonNode.Parse(S(O(A(geomMsg["content"])[0])["text"])));
        Eq(B(O(geomParsed["geometry"])["found"]), true);
        Eq(S(geomParsed["trace_id"]), "mcp-wire-1");

        var selfMsg = await Call("""{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"selftest","arguments":{}}}""");
        Eq(B(selfMsg["isError"]), false);
        Eq(A(O(JsonNode.Parse(S(O(A(selfMsg["content"])[0])["text"])))["points"]).Count, 5);

        var moveMsg = await Call("""{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"move_to","arguments":{"u":0.25,"v":0.75}}}""");
        Eq(B(moveMsg["isError"]), false);
        Eq(drv.Calls[^1], "move:350,425");

        var keyMsg = await Call("""{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"press_key","arguments":{"key":"space","hold_ms":10}}}""");
        Eq(B(keyMsg["isError"]), false);
        True(drv.Calls.Contains("keydown:32") && drv.Calls.Contains("keyup:32"), "press_key wiring");

        var scrollMsg = await Call("""{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"scroll","arguments":{"delta":-120,"at_u":0.5,"at_v":0.5}}}""");
        Eq(B(scrollMsg["isError"]), false);
        True(drv.Calls.Contains("wheel:-120"), "scroll wiring");

        var dragMsg = await Call("""{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"drag","arguments":{"from_u":0.1,"from_v":0.2,"to_u":0.3,"to_v":0.2,"button":"right"}}}""");
        Eq(B(dragMsg["isError"]), false);
        var dragParsed = O(JsonNode.Parse(S(O(A(dragMsg["content"])[0])["text"])));
        Eq(B(dragParsed["ok"]), true);
        True(drv.Calls.Contains("down:right") && drv.Calls.Contains("up:right"), "drag right button wiring");

        var jevUnavailable = await Call("""{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"jev_decide","arguments":{"state":{},"questions":{}}}}""");
        Eq(B(jevUnavailable["isError"]), true);
        var juParsed = O(JsonNode.Parse(S(O(A(jevUnavailable["content"])[0])["text"])));
        Eq(S(O(juParsed["error"])["code"]), "jev_unavailable");

        var rclick = await Call("""{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"right_click_at","arguments":{"u":0.5,"v":0.5,"hold_ms":10}}}""");
        Eq(B(rclick["isError"]), false);
        True(drv.Calls.Contains("down:right") && drv.Calls.Contains("up:right"), "right click wiring");
    }
}
