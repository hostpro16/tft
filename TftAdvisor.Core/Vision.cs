using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace TftAdvisor.Core;

public sealed class ChatResult
{
    public bool Ok { get; set; }
    public string Text { get; set; } = "";
    public string Error { get; set; }
    public long Ms { get; set; }
    public string Model { get; set; }
    public string Provider { get; set; } = "none";
    public bool Cancelled { get; set; }
    public string SessionId { get; set; }
    public double? CostUsd { get; set; }
    public bool FailedOver { get; set; }
}

public sealed class ParseScreenResult
{
    public GameState State { get; set; }
    public string Error { get; set; }
    public long Ms { get; set; }
    public string Model { get; set; }
    public string Provider { get; set; }
    public bool Cancelled { get; set; }
    public string SessionId { get; set; }
}

public sealed class ScoutResult
{
    public bool IsScout { get; set; }
    public string PlayerName { get; set; }
    public List<string> Units { get; set; } = new();
    public List<string> Traits { get; set; } = new();
}

public static class Vision
{
    private static readonly HttpClient Http = new() { Timeout = Timeout.InfiniteTimeSpan };
    private static long _blockedUntil;
    private static string _blockedReason;

    public static string OpenRouterKey => Environment.GetEnvironmentVariable("OPENROUTER_API_KEY");
    public static bool OpenRouterBlocked => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() < _blockedUntil;
    public static bool OpenRouterAvailable => !string.IsNullOrWhiteSpace(OpenRouterKey) && !OpenRouterBlocked;

    public static object RouteInfo() => new
    {
        available = OpenRouterAvailable ? "openrouter" : "opencode",
        openrouterModels = Config.OpenRouterModels,
        opencodeModels = Config.OpenCodeModels,
    };

    public static async Task<ChatResult> OpenRouterChatAsync(string model, string prompt, string imagePath, int maxTokens, int timeoutMs, CancellationToken ct = default)
    {
        var started = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var key = OpenRouterKey;
        if (string.IsNullOrWhiteSpace(key))
            return new ChatResult { Error = "OPENROUTER_API_KEY EMPTY", Model = "openrouter/" + model };
        if (OpenRouterBlocked)
            return new ChatResult { Error = $"OpenRouter tạm nghỉ ({_blockedReason})", Model = "openrouter/" + model };
        if (ct.IsCancellationRequested)
            return new ChatResult { Cancelled = true, Error = "cancelled", Model = "openrouter/" + model };

        var content = new JsonArray { new JsonObject { ["type"] = "text", ["text"] = prompt } };
        if (!string.IsNullOrEmpty(imagePath))
        {
            var bytes = await File.ReadAllBytesAsync(imagePath, ct);
            var mime = imagePath.EndsWith(".png", StringComparison.OrdinalIgnoreCase) ? "image/png" : "image/jpeg";
            content.Add(new JsonObject
            {
                ["type"] = "image_url",
                ["image_url"] = new JsonObject { ["url"] = $"data:{mime};base64,{Convert.ToBase64String(bytes)}" },
            });
        }
        var reasoningOff = Environment.GetEnvironmentVariable("TFT_OPENROUTER_REASONING") != "1";
        var body = new JsonObject
        {
            ["model"] = model,
            ["temperature"] = 0,
            ["max_tokens"] = maxTokens,
            ["messages"] = new JsonArray(new JsonObject { ["role"] = "user", ["content"] = content }),
        };
        if (reasoningOff) body["reasoning"] = new JsonObject { ["enabled"] = false };
        Log.Step("openRouterChat()", "call", new { model, chars = prompt.Length, image = imagePath != null ? Path.GetFileName(imagePath) : null, maxTokens });
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, Config.OpenRouterUrl);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            req.Headers.TryAddWithoutValidation("HTTP-Referer", "http://localhost");
            req.Headers.TryAddWithoutValidation("X-Title", "tft-advisor");
            req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(timeoutMs);
            using var resp = await Http.SendAsync(req, timeoutCts.Token);
            var raw = await resp.Content.ReadAsStringAsync(timeoutCts.Token);
            var ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - started;
            var j = JsonUtil.TryParse(raw) as JsonObject ?? new JsonObject();
            var err = JsonUtil.Obj(j, "error");
            if (!resp.IsSuccessStatusCode || err != null)
            {
                int code = (int?)JsonUtil.Num(err, "code") ?? (int)resp.StatusCode;
                var error = $"{JsonUtil.Str(err, "message") ?? $"HTTP {(int)resp.StatusCode}"} ({code})";
                if (code == 402 || resp.StatusCode == System.Net.HttpStatusCode.Unauthorized || resp.StatusCode == System.Net.HttpStatusCode.Forbidden)
                {
                    _blockedUntil = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 60000;
                    _blockedReason = code == 402 ? "hết credit 402" : $"lỗi xác thực {code}";
                    Log.Warn("openRouterChat()", $"OpenRouter tạm nghỉ 1 phút ({_blockedReason})", new { model, status = (int)resp.StatusCode });
                }
                else Log.Warn("openRouterChat()", "lỗi", new { model, status = (int)resp.StatusCode, error });
                return new ChatResult { Error = error, Ms = ms, Model = "openrouter/" + model };
            }
            var firstChoice = JsonUtil.Arr(j, "choices") is { Count: > 0 } ch ? ch[0] : null;
            var message = JsonUtil.Obj(firstChoice, "message");
            var text = JsonUtil.Str(message, "content") ?? "";
            var cost = JsonUtil.Num(JsonUtil.Obj(j, "usage"), "cost");
            Log.Ok("openRouterChat()", $"answered in {ms}ms", new { model, cost });
            return new ChatResult { Ok = true, Text = text.Trim(), Ms = ms, Model = "openrouter/" + model, Provider = "openrouter", CostUsd = cost };
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            return new ChatResult { Cancelled = true, Error = "cancelled", Model = "openrouter/" + model };
        }
        catch (Exception e)
        {
            var ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - started;
            var error = e is OperationCanceledException || e is TaskCanceledException ? $"timeout {timeoutMs}ms" : e.Message;
            Log.Error("openRouterChat()", error, e, new { model });
            return new ChatResult { Error = error, Ms = ms, Model = "openrouter/" + model };
        }
    }

    public static string ResolveOpenCodeBin()
    {
        if (!string.IsNullOrWhiteSpace(Config.OpenCodeBin) && File.Exists(Config.OpenCodeBin)) return Config.OpenCodeBin;
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var candidate = Path.Combine(appData, "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");
        return File.Exists(candidate) ? candidate : "opencode";
    }

    public static async Task<ChatResult> RunOpenCodeAsync(string model, string prompt, string imagePath, string sessionId, int timeoutMs, CancellationToken ct = default)
    {
        var started = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var args = new List<string> { "run", "--format", "json", "--model", model };
        if (!string.IsNullOrEmpty(sessionId)) args.AddRange(new[] { "--session", sessionId });
        else args.AddRange(new[] { "--title", "TFT quân sư" });
        if (!string.IsNullOrEmpty(imagePath)) args.AddRange(new[] { "--file", imagePath });
        args.Add(prompt);
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = ResolveOpenCodeBin(),
                WorkingDirectory = Config.Root,
                UseShellExecute = false,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var proc = new Process { StartInfo = psi };
            var text = new StringBuilder();
            string collectedSession = sessionId;
            string openError = null;
            Log.Info("runOpenCode()", "spawn", new { model, sessionId, promptChars = prompt.Length, timeoutMs });
            if (!proc.Start())
                return new ChatResult { Error = "Không start được opencode", Model = model, Provider = "opencode" };
            try { proc.StandardInput.Close(); } catch { }
            var stderrTask = proc.StandardError.ReadToEndAsync();
            var readTask = Task.Run(async () =>
            {
                while (!proc.StandardOutput.EndOfStream)
                {
                    var line = await proc.StandardOutput.ReadLineAsync();
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    var s = line.Trim();
                    if (s[0] != '{') continue;
                    var j = JsonUtil.TryParse(s) as JsonObject;
                    if (j == null) continue;
                    var sid = JsonUtil.Str(j, "sessionID");
                    if (!string.IsNullOrEmpty(sid) && string.IsNullOrEmpty(collectedSession)) collectedSession = sid;
                    if (JsonUtil.Str(j, "type") == "text")
                    {
                        var part = JsonUtil.Str(JsonUtil.Obj(j, "part"), "text");
                        if (!string.IsNullOrEmpty(part)) { if (text.Length > 0) text.Append('\n'); text.Append(part); }
                    }
                    else if (JsonUtil.Str(j, "type") == "error")
                    {
                        var e = JsonUtil.Obj(j, "error");
                        openError = $"{JsonUtil.Str(e, "message") ?? JsonUtil.Str(e, "type") ?? "opencode error"} {(JsonUtil.Num(e, "status") != null ? $"({(int)JsonUtil.Num(e, "status")})" : "")}".Trim();
                    }
                }
            });
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(timeoutMs);
            using var reg = timeoutCts.Token.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
            try { await proc.WaitForExitAsync(timeoutCts.Token); } catch (OperationCanceledException) { }
            var stderr = (await stderrTask).Trim();
            try { await readTask.WaitAsync(TimeSpan.FromSeconds(2)); } catch { }
            var ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - started;
            if (ct.IsCancellationRequested) return new ChatResult { Cancelled = true, Error = "cancelled", Model = model, Provider = "opencode", SessionId = collectedSession };
            if (timeoutCts.IsCancellationRequested) return new ChatResult { Error = $"timeout {timeoutMs}ms", Model = model, Provider = "opencode", SessionId = collectedSession, Text = text.ToString().Trim(), Ms = ms };
            var ok = proc.ExitCode == 0 && openError == null;
            var error = ok ? null : openError ?? (stderr.Length > 0 ? stderr[^Math.Min(300, stderr.Length)..] : $"exit {proc.ExitCode}");
            return new ChatResult { Ok = ok, Text = text.ToString().Trim(), SessionId = collectedSession, Error = error, Ms = ms, Model = model, Provider = "opencode" };
        }
        catch (Exception e)
        {
            return new ChatResult { Error = e.Message, Model = model, Provider = "opencode", SessionId = sessionId };
        }
    }

    public static async Task<ChatResult> CallWithFallbackAsync(string prompt, string imagePath, string sessionId = null, CancellationToken ct = default)
    {
        var tried = new List<string>();
        if (OpenRouterAvailable)
        {
            foreach (var model in Config.OpenRouterModels)
            {
                if (ct.IsCancellationRequested) return new ChatResult { Cancelled = true, Error = "cancelled" };
                if (!OpenRouterAvailable) break;
                var r = await OpenRouterChatAsync(model, prompt, imagePath, Config.OpenRouterMaxTokens, Config.OpenRouterTimeoutMs, ct);
                if (r.Cancelled) return r;
                if (r.Ok && !string.IsNullOrEmpty(r.Text)) { r.SessionId = sessionId; return r; }
                Log.Warn("callWithFallback()", $"OpenRouter lỗi với {model}: {r.Error}");
                tried.Add(r.Model);
            }
        }
        foreach (var model in Config.OpenCodeModels)
        {
            if (ct.IsCancellationRequested) return new ChatResult { Cancelled = true, Error = "cancelled" };
            var r = await RunOpenCodeAsync(model, prompt, imagePath, sessionId, Config.OpenCodeParseTimeoutMs, ct);
            if (r.Cancelled) return r;
            if (r.Ok || !string.IsNullOrEmpty(r.Text)) { r.FailedOver = true; return r; }
            Log.Warn("callWithFallback()", $"OpenCode lỗi với model {model}: {r.Error}");
            tried.Add(model);
        }
        return new ChatResult { Error = "Không model nào trả lời", Provider = "none", Model = tried.FirstOrDefault() ?? "?" };
    }

    private static List<string> AsStringArray(JsonNode v)
    {
        if (v is not JsonArray arr) return new();
        var outList = new List<string>();
        foreach (var x in arr)
        {
            var s = x is JsonValue jv && jv.TryGetValue<string>(out var str) ? str.Trim() : (JsonUtil.Str(x, "name") ?? "").Trim();
            if (!string.IsNullOrEmpty(s)) outList.Add(s);
        }
        return outList;
    }

    public static GameState NormalizeParsed(JsonNode raw)
    {
        var j = raw as JsonObject ?? new JsonObject();
        UnitEntry ToShop(JsonNode u)
        {
            if (u is JsonValue jv && jv.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s)) return new UnitEntry { Name = s.Trim() };
            if (u is JsonObject o && !string.IsNullOrEmpty(JsonUtil.Str(o, "name"))) return new UnitEntry { Name = JsonUtil.Str(o, "name"), Cost = JsonUtil.Num(o, "cost") };
            return null;
        }
        UnitEntry ToUnit(JsonNode u)
        {
            if (u is JsonValue jv && jv.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s)) return new UnitEntry { Name = s.Trim(), Star = 1 };
            if (u is JsonObject o && !string.IsNullOrEmpty(JsonUtil.Str(o, "name"))) return new UnitEntry { Name = JsonUtil.Str(o, "name"), Star = JsonUtil.Num(o, "star") ?? 1, Items = AsStringArray(JsonUtil.Arr(o, "items")) };
            return null;
        }
        TraitEntry ToTrait(JsonNode t)
        {
            if (t is JsonValue jv && jv.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s))
            {
                var m = System.Text.RegularExpressions.Regex.Match(s.Trim(), @"^(\d+)\s*[x×:]?\s+(.+)$");
                return m.Success ? new TraitEntry { Name = m.Groups[2].Value.Trim(), Count = int.Parse(m.Groups[1].Value) } : new TraitEntry { Name = s.Trim(), Count = 1 };
            }
            if (t is JsonObject o && !string.IsNullOrEmpty(JsonUtil.Str(o, "name"))) return new TraitEntry { Name = JsonUtil.Str(o, "name"), Count = JsonUtil.Num(o, "count") ?? 1 };
            return null;
        }
        AugmentEntry ToAug(JsonNode a)
        {
            if (a is JsonValue jv && jv.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s)) return new AugmentEntry { Name = s.Trim() };
            if (a is JsonObject o && !string.IsNullOrEmpty(JsonUtil.Str(o, "name"))) return new AugmentEntry { Name = JsonUtil.Str(o, "name"), Rarity = JsonUtil.Str(o, "rarity") };
            return null;
        }
        var rawShop = JsonUtil.Arr(j, "shop");
        var shopSlots = Enumerable.Range(0, 5).Select(i => i < (rawShop?.Count ?? 0) ? ToShop(rawShop[i]) : null).Where(x => x != null).ToList();
        var timeLeft = JsonUtil.Num(j, "planningTimeLeftSec") ?? JsonUtil.Num(j, "timeLeftSec");
        var outState = new GameState
        {
            ScreenType = JsonUtil.Str(j, "screenType") ?? "other",
            Stage = JsonUtil.Num(j, "stage"),
            Round = JsonUtil.Num(j, "round"),
            RoundId = JsonUtil.Str(j, "roundId"),
            PlanningTimeLeftSec = timeLeft,
            Level = JsonUtil.Num(j, "level"),
            Gold = JsonUtil.Num(j, "gold"),
            Hp = JsonUtil.Num(j, "hp"),
            Streak = j.TryGetPropertyValue("streak", out var st) ? st?.ToString() : null,
            Shop = shopSlots,
            Board = (JsonUtil.Arr(j, "board") ?? new JsonArray()).Select(ToUnit).Where(x => x != null).ToList(),
            Bench = (JsonUtil.Arr(j, "bench") ?? new JsonArray()).Select(ToUnit).Where(x => x != null).ToList(),
            Items = AsStringArray(JsonUtil.Arr(j, "items")),
            AugmentsOffered = (JsonUtil.Arr(j, "augmentsOffered") ?? new JsonArray()).Select(ToAug).Where(x => x != null).ToList(),
            AugmentsOwned = AsStringArray(JsonUtil.Arr(j, "augmentsOwned")),
            Traits = (JsonUtil.Arr(j, "traits") ?? new JsonArray()).Select(ToTrait).Where(x => x != null).ToList(),
        };
        if (JsonUtil.Arr(j, "orbs") is JsonArray orbs)
        {
            foreach (var o in orbs)
            {
                double x, y;
                if (o is JsonArray oa && oa.Count >= 2) { x = oa[0]?.GetValue<double>() ?? double.NaN; y = oa[1]?.GetValue<double>() ?? double.NaN; }
                else { x = JsonUtil.Num(o, "x") ?? double.NaN; y = JsonUtil.Num(o, "y") ?? double.NaN; }
                if (double.IsNaN(x) || double.IsNaN(y)) continue;
                if (x < 50 || x > 950 || y < 90 || y > 660) continue;
                outState.Orbs.Add(new OrbEntry { X = Math.Round(x), Y = Math.Round(y) });
                if (outState.Orbs.Count >= 8) break;
            }
        }
        if (string.IsNullOrEmpty(outState.RoundId) && outState.Stage != null && outState.Round != null)
            outState.RoundId = $"{(int)outState.Stage}-{(int)outState.Round}";
        if (JsonUtil.Obj(j, "scoutedPlayer") is JsonObject sp && JsonUtil.Arr(sp, "units") is JsonArray spUnits && spUnits.Count > 0)
        {
            outState.ScoutedPlayer = new ScoutedPlayer
            {
                Name = JsonUtil.Str(sp, "name"),
                Units = spUnits.Select(u => u is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : JsonUtil.Str(u, "name")).Where(x => !string.IsNullOrEmpty(x)).ToList(),
                Traits = AsStringArray(JsonUtil.Arr(sp, "traits")),
            };
            if (outState.ScreenType == "planning" || outState.ScreenType == "other") outState.ScreenType = "scout";
        }
        return outState;
    }

    public static async Task<ParseScreenResult> ParseScreenAsync(string imagePath, Kb kb, string sessionId = null, CancellationToken ct = default)
    {
        var res = await CallWithFallbackAsync(Prompts.BuildParsePrompt(kb), imagePath, sessionId, ct);
        var sid = res.SessionId ?? sessionId;
        if (!res.Ok && string.IsNullOrEmpty(res.Text))
            return new ParseScreenResult { Error = res.Error ?? "Vision lỗi", Ms = res.Ms, Model = res.Model, Provider = res.Provider, Cancelled = res.Cancelled, SessionId = sid };
        var parsed = JsonUtil.ExtractJson(res.Text);
        if (parsed is not JsonObject && parsed is not JsonArray)
            return new ParseScreenResult { Error = "Vision trả về không phải JSON hợp lệ", Ms = res.Ms, Model = res.Model, Provider = res.Provider };
        var state = NormalizeParsed(parsed);
        Log.Info("parseScreen()", "state đã đọc", new
        {
            screenType = state.ScreenType, roundId = state.RoundId, level = state.Level, gold = state.Gold, hp = state.Hp,
            shop = state.Shop.Select(u => u.Name), board = state.Board.Select(u => u.Name),
            augmentsOffered = state.AugmentsOffered.Select(a => a.Name), orbs = state.Orbs.Count,
            timeLeft = state.PlanningTimeLeftSec, model = res.Model,
        });
        return new ParseScreenResult { State = state, Error = null, Ms = res.Ms, Model = res.Model, Provider = res.Provider, SessionId = sid };
    }

    public static async Task<(ScoutResult scout, string error, long ms, string model, string provider, bool cancelled)> ParseScoutAsync(string imagePath, Kb kb, CancellationToken ct = default)
    {
        var res = await CallWithFallbackAsync(Prompts.BuildScoutPrompt(kb), imagePath, null, ct);
        if (!res.Ok && string.IsNullOrEmpty(res.Text)) return (null, res.Error ?? "Vision lỗi", res.Ms, res.Model, res.Provider, res.Cancelled);
        var parsed = JsonUtil.ExtractJson(res.Text);
        if (parsed is not JsonObject o) return (null, "Không đọc được JSON scout", res.Ms, res.Model, res.Provider, false);
        var scout = new ScoutResult
        {
            IsScout = JsonUtil.Bool(o, "isScout"),
            PlayerName = JsonUtil.Str(o, "playerName"),
            Units = AsStringArray(JsonUtil.Arr(o, "units")),
            Traits = AsStringArray(JsonUtil.Arr(o, "traits")),
        };
        Log.Info("parseScout()", "scout đã đọc", new { scout.IsScout, scout.PlayerName, units = scout.Units.Count, model = res.Model });
        return (scout, null, res.Ms, res.Model, res.Provider, false);
    }
}
