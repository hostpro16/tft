// Hand layer for TFT — Windows input executor with client-area (u,v) contract, guards, calibrated gestures and JSONL logging.
// Follows brain_eye_hand hand/ARCHITECTURE.md + docs/LOGGING.md. No screen capture, no vision, no game decisions here.
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace TftAdvisor.Core.Hand;

public sealed class HandOptions
{
    public Regex GameRe { get; set; }
    public string ProfileFile { get; set; }
    public bool DryRun { get; set; }
    public string LogFile { get; set; }
    public string TraceId { get; set; }
    public IWin32Driver Driver { get; set; }
    public Func<long> NowMs { get; set; }
    /// <summary>Raw injected profile (optional; bypasses profile file).</summary>
    public JsonObject Profile { get; set; }
}

public sealed class HandController
{
    public const string HandVersion = "1.0.0";

    private readonly Regex _gameRe;
    private readonly IWin32Driver _driver;
    private readonly bool _dryRun;
    private readonly Func<long> _now;
    private readonly FlowLogger _logger;
    private readonly HandProfile _profile;
    private readonly string _profileFile;
    private readonly bool _profileExists;
    private readonly List<string> _heldButtons = new();
    private readonly List<int> _heldKeys = new();
    private bool _stopped;
    private int _actionSeq;
    private GameGeometry _lastGeometry;

    public string Version => HandVersion;
    public string TraceId { get; }
    public string LogFile { get; }
    public HandProfile Profile => _profile;
    public bool DryRun => _dryRun;
    public FlowLogger Logger => _logger;
    public bool IsStopped => _stopped;
    public GameGeometry LastGeometry => _lastGeometry;

    public HandController(HandOptions options = null)
    {
        options ??= new HandOptions();
        _gameRe = options.GameRe ?? TftPaths.GameWindowRegex;
        _driver = options.Driver ?? new Win32Driver();
        _dryRun = options.DryRun;
        _now = options.NowMs ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        LogFile = options.LogFile ?? TftPaths.DefaultFlowLog;
        TraceId = options.TraceId ?? FlowLog.MakeTraceId("hand");
        _logger = new FlowLogger(LogFile, TraceId, "hand");

        ProfileLoadResult loaded;
        if (options.Profile != null)
        {
            loaded = new ProfileLoadResult { Profile = HandProfileSchema.NormalizeProfile(options.Profile), Exists = true, File = "(injected)" };
        }
        else
        {
            loaded = HandProfileSchema.LoadProfile(options.ProfileFile ?? HandProfileSchema.DefaultProfilePath);
        }
        _profile = loaded.Profile;
        _profileFile = loaded.File;
        _profileExists = loaded.Exists;

        try { _driver.EnsureDpiAware(); } catch { /* best-effort */ }

        var gestures = new JsonObject();
        foreach (var kv in _profile.Gestures)
        {
            var summary = new JsonObject();
            foreach (var k in new[] { "speed_px_per_ms", "steps", "hold_before_move_ms", "settle_ms" })
            {
                if (kv.Value != null && kv.Value.TryGetPropertyValue(k, out var v) && v != null)
                    summary[k] = v.DeepClone();
            }
            gestures[kv.Key] = summary;
        }
        _logger.Ok("system.start", new JsonObject
        {
            ["hand_version"] = HandVersion,
            ["dry_run"] = _dryRun,
            ["trace_id"] = TraceId,
            ["log_file"] = LogFile,
            ["profile_file"] = _profileFile,
            ["profile_exists"] = _profileExists,
            ["profile_fingerprint"] = _profile.Fingerprint?.DeepClone() ?? new JsonObject(),
            ["gestures"] = gestures,
        });
    }

    private string NextActionId() => $"act-{++_actionSeq:D4}";

    private JsonObject Gesture(string name)
    {
        if (_profile.Gestures.TryGetValue(name, out var g) && g != null) return g;
        var defaults = HandProfileSchema.DefaultGestures();
        return defaults.TryGetValue(name, out var def) ? def : new JsonObject();
    }

    private static JsonObject MergeGesture(JsonObject baseTemplate, JsonObject overrides)
    {
        var merged = new JsonObject();
        if (baseTemplate != null)
        {
            foreach (var kv in baseTemplate) merged[kv.Key] = kv.Value?.DeepClone();
        }
        if (overrides != null)
        {
            foreach (var kv in overrides) merged[kv.Key] = kv.Value?.DeepClone();
        }
        return merged;
    }

    private (List<string> buttons, List<int> keys, string stage) ReleaseHeld(string stage = "hand.stop")
    {
        var releasedButtons = new List<string>(_heldButtons);
        var releasedKeys = new List<int>(_heldKeys);
        foreach (var b in releasedButtons)
        {
            try { _driver.MouseUp(b); } catch { /* best-effort */ }
        }
        foreach (var k in releasedKeys)
        {
            try { _driver.KeyUp(k); } catch { /* best-effort */ }
        }
        _heldButtons.Clear();
        _heldKeys.Clear();
        return (releasedButtons, releasedKeys, stage);
    }

    private static double GestureNum(JsonObject gesture, string key, double fallback = 0)
    {
        return gesture != null && Js.TryNumber(gesture[key], out var v) && double.IsFinite(v) ? v : fallback;
    }

    /// <summary>Guard all preconditions before emitting input. Logs hand.guard start/ok/error.</summary>
    private GameGeometry Guard(string actionId, string tool, List<(double u, double v)> uvs = null, FrameClient frameClient = null, bool requireForeground = true)
    {
        uvs ??= new List<(double, double)>();
        var t0 = _now();
        var g = _driver.GameGeometry(_gameRe);
        _lastGeometry = g;
        var fgTitle = g?.Foreground?.Title ?? "";
        bool found = g != null && g.Found;
        bool fgIsGame = g != null && g.Foreground != null && g.Foreground.IsGame;
        var checks = new JsonObject
        {
            ["found"] = found,
            ["foreground"] = !requireForeground || (found && fgIsGame),
            ["client_valid"] = false,
            ["in_bounds"] = true,
            ["frame_matches"] = false,
            ["not_stopped"] = !_stopped,
            ["dry_run"] = _dryRun,
        };
        _logger.Start("hand.guard", new JsonObject
        {
            ["action"] = tool,
            ["action_id"] = actionId,
            ["checks"] = checks.DeepClone(),
            ["foreground_title"] = fgTitle,
            ["require_foreground"] = requireForeground,
        }, actionId);

        try
        {
            if (_stopped) throw new HandError("emergency_stop", "Hand đang dừng khẩn cấp — bỏ qua thao tác");
            if (!found) throw new HandError("window_not_found", "Không tìm thấy cửa sổ game TFT", new JsonObject { ["gameRe"] = "/" + _gameRe + "/" });
            if (requireForeground && !fgIsGame)
            {
                throw new HandError("window_not_foreground", "Cửa sổ game không ở foreground", new JsonObject
                {
                    ["expected_hwnd"] = g.HwndStr,
                    ["foreground"] = new JsonObject
                    {
                        ["title"] = g.Foreground?.Title ?? "",
                        ["pid"] = g.Foreground?.Pid ?? 0,
                        ["hwnd"] = g.Foreground?.Hwnd.ToInt64().ToString(),
                        ["isGame"] = g.Foreground?.IsGame ?? false,
                    },
                });
            }
            HandGeometry.ValidateClient(g.Client);
            checks["client_valid"] = true;
            foreach (var (u, v) in uvs) HandGeometry.ValidateUV(u, v);
            if (frameClient != null)
            {
                HandGeometry.AssertFrameMatches(frameClient, g.Client);
                checks["frame_matches"] = true;
            }
            else
            {
                checks["frame_matches"] = true;
            }
            var latency = _now() - t0;
            _logger.Ok("hand.guard", new JsonObject
            {
                ["action"] = tool,
                ["checks"] = checks.DeepClone(),
                ["client"] = g.Client.ToJson(),
                ["hwnd"] = g.HwndStr,
                ["title"] = g.Title,
                ["foreground_title"] = fgTitle,
                ["latency_ms"] = latency,
            }, actionId, latency);
            return g;
        }
        catch (Exception e)
        {
            var he = e as HandError;
            var details = new JsonObject();
            if (he?.Details is JsonObject dObj)
            {
                foreach (var kv in dObj) details[kv.Key] = kv.Value?.DeepClone();
            }
            details["checks"] = checks.DeepClone();
            var logErr = new HandError(he?.Code ?? "guard_failed", e.Message, details, "hand.guard", false);
            var latency = _now() - t0;
            _logger.Error("hand.guard", logErr, null, actionId, latency);
            throw;
        }
    }

    private void LogProfileUse(string actionId, string tool, GameGeometry g)
    {
        var aspect = g.Client != null ? HandGeometry.AspectOf(g.Client.Width, g.Client.Height) : null;
        var profileAspect = Js.GetString(_profile.Fingerprint?["aspect"]);
        var aspectOk = string.IsNullOrEmpty(profileAspect) || aspect == null || profileAspect == aspect;
        var gestures = new JsonObject
        {
            ["click"] = Gesture("click").DeepClone(),
            ["drag"] = Gesture("drag").DeepClone(),
        };
        _logger.Ok("hand.profile", new JsonObject
        {
            ["action"] = tool,
            ["profile_file"] = _profileFile,
            ["profile_exists"] = _profileExists,
            ["fingerprint"] = _profile.Fingerprint?.DeepClone() ?? new JsonObject(),
            ["current_aspect"] = aspect,
            ["aspect_ok"] = aspectOk,
            ["gestures"] = gestures,
        }, actionId);
        if (!aspectOk)
        {
            _logger.Warn("hand.profile", new JsonObject
            {
                ["action"] = tool,
                ["reason"] = "aspect_mismatch",
                ["expected"] = profileAspect,
                ["actual"] = aspect,
            }, actionId);
        }
    }

    private JsonObject Finish(string actionId, string tool, long startedAt, JsonObject data)
    {
        var latency = _now() - startedAt;
        var logData = new JsonObject { ["tool"] = tool };
        if (data != null)
        {
            foreach (var kv in data) logData[kv.Key] = kv.Value?.DeepClone();
        }
        logData["duration_ms"] = latency;
        logData["dry_run"] = _dryRun;
        _logger.Ok("hand.result", logData, actionId, latency);

        var result = new JsonObject { ["ok"] = true, ["action_id"] = actionId, ["dry_run"] = _dryRun, ["duration_ms"] = latency };
        if (data != null)
        {
            foreach (var kv in data) result[kv.Key] = kv.Value?.DeepClone();
        }
        return result;
    }

    private JsonObject Fail(string actionId, string tool, long startedAt, Exception e)
    {
        var latency = _now() - startedAt;
        var he = e as HandError;
        var code = !string.IsNullOrEmpty(he?.Code) ? he.Code : "input_failed";
        var message = e?.Message ?? e?.ToString() ?? "input_failed";
        var stage = $"hand.{tool}";
        var errorDetails = he?.Details?.DeepClone();
        var logErr = new HandError(code, message, errorDetails, stage, he?.Retryable ?? false);
        _logger.Error("hand.result", logErr, null, actionId, latency);
        return new JsonObject
        {
            ["ok"] = false,
            ["action_id"] = actionId,
            ["error"] = new JsonObject { ["code"] = code, ["message"] = message, ["stage"] = stage },
            ["duration_ms"] = latency,
            ["dry_run"] = _dryRun,
        };
    }

    private static JsonArray Pair(double a, double b) => Js.Numbers(a, b);

    private static JsonArray ScreenPair(ScreenPoint p) => Js.Numbers(p.X, p.Y);

    public GameGeometry GetGeometry() => _driver.GameGeometry(_gameRe);

    public CursorPoint? GetCursor()
    {
        try { return _driver.CursorPos(); }
        catch { return null; }
    }

    public JsonObject GetHeld()
    {
        var buttons = new JsonArray();
        foreach (var b in _heldButtons) buttons.Add(b);
        var keys = new JsonArray();
        foreach (var k in _heldKeys) keys.Add(k);
        return new JsonObject { ["buttons"] = buttons, ["keys"] = keys };
    }

    public async Task<JsonObject> MoveToAsync(double u, double v, FrameClient frameClient = null)
    {
        var actionId = NextActionId();
        const string tool = "move_to";
        var startedAt = _now();
        try
        {
            HandGeometry.ValidateUV(u, v);
            var g = Guard(actionId, tool, new List<(double, double)> { (u, v) }, frameClient);
            var p = HandGeometry.UvToScreen(g.Client, u, v);
            var settle = GestureNum(Gesture("click"), "settle_ms");
            _logger.Ok("hand.gesture", new JsonObject
            {
                ["template"] = "move",
                ["from_norm"] = Pair(u, v),
                ["to_screen"] = ScreenPair(p),
                ["settle_ms"] = settle,
            }, actionId);
            if (!_dryRun)
            {
                _driver.MoveCursor(p.X, p.Y);
                await _driver.Delay(settle).ConfigureAwait(false);
            }
            _logger.Ok("hand.input", new JsonObject
            {
                ["action"] = "move",
                ["screen"] = ScreenPair(p),
                ["dry_run"] = _dryRun,
            }, actionId);
            return Finish(actionId, tool, startedAt, new JsonObject
            {
                ["normalized"] = Pair(u, v),
                ["clicked_screen"] = ScreenPair(p),
                ["client"] = g.Client.ToJson(),
                ["frame_checked"] = frameClient != null,
            });
        }
        catch (Exception e)
        {
            return Fail(actionId, tool, startedAt, e);
        }
    }

    public async Task<JsonObject> ClickAtAsync(double u, double v, string button = "left", int count = 1, double? holdMs = null, FrameClient frameClient = null)
    {
        var actionId = NextActionId();
        var tool = button == "right" ? "right_click_at" : "click_at";
        var startedAt = _now();
        try
        {
            HandGeometry.ValidateUV(u, v);
            var g = Guard(actionId, tool, new List<(double, double)> { (u, v) }, frameClient);
            LogProfileUse(actionId, tool, g);
            var p = HandGeometry.UvToScreen(g.Client, u, v);
            var tpl = count >= 2 ? null : (button == "right" ? Gesture("right_click") : Gesture("click"));
            var plan = GesturePlanner.PlanClick(count, tpl, Gesture("double_click"));
            var holdMsEff = holdMs.HasValue ? Math.Max(5, holdMs.Value) : plan.HoldMs;
            _logger.Ok("hand.gesture", new JsonObject
            {
                ["template"] = count >= 2 ? "double_click" : button == "right" ? "right_click" : "click",
                ["from_norm"] = Pair(u, v),
                ["to_screen"] = ScreenPair(p),
                ["button"] = button,
                ["count"] = count,
                ["hover_ms"] = plan.HoverMs,
                ["hold_ms"] = holdMsEff,
                ["gap_ms"] = plan.GapMs,
                ["settle_ms"] = plan.SettleMs,
            }, actionId);
            if (!_dryRun)
            {
                _driver.MoveCursor(p.X, p.Y);
                await _driver.Delay(plan.HoverMs).ConfigureAwait(false);
                for (int i = 0; i < plan.Count; i++)
                {
                    if (!_heldButtons.Contains(button)) _heldButtons.Add(button);
                    _driver.MouseDown(button);
                    await _driver.Delay(holdMsEff).ConfigureAwait(false);
                    _driver.MouseUp(button);
                    _heldButtons.Remove(button);
                    if (i + 1 < plan.Count) await _driver.Delay(plan.GapMs).ConfigureAwait(false);
                }
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = count >= 2 ? "double_click" : button == "right" ? "right_down_up" : "left_down_up",
                    ["screen"] = ScreenPair(p),
                    ["count"] = plan.Count,
                    ["hold_ms"] = holdMsEff,
                }, actionId);
                await _driver.Delay(plan.SettleMs).ConfigureAwait(false);
            }
            else
            {
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "dry_run",
                    ["screen"] = ScreenPair(p),
                    ["count"] = plan.Count,
                }, actionId);
            }
            return Finish(actionId, tool, startedAt, new JsonObject
            {
                ["normalized"] = Pair(u, v),
                ["clicked_screen"] = ScreenPair(p),
                ["client"] = g.Client.ToJson(),
                ["frame_checked"] = frameClient != null,
                ["count"] = plan.Count,
            });
        }
        catch (Exception e)
        {
            ReleaseHeld("hand.clickAt.error");
            return Fail(actionId, tool, startedAt, e);
        }
    }

    public Task<JsonObject> RightClickAtAsync(double u, double v, double? holdMs = null, FrameClient frameClient = null)
        => ClickAtAsync(u, v, "right", 1, holdMs, frameClient);

    public async Task<JsonObject> DragAsync(double fromU, double fromV, double toU, double toV, string button = "left", JsonObject template = null, FrameClient frameClient = null)
    {
        var actionId = NextActionId();
        const string tool = "drag";
        var startedAt = _now();
        try
        {
            HandGeometry.ValidateUV(fromU, fromV);
            HandGeometry.ValidateUV(toU, toV);
            var g = Guard(actionId, tool, new List<(double, double)> { (fromU, fromV), (toU, toV) }, frameClient);
            LogProfileUse(actionId, tool, g);
            var fromPx = HandGeometry.UvToScreen(g.Client, fromU, fromV);
            var toPx = HandGeometry.UvToScreen(g.Client, toU, toV);
            var tpl = MergeGesture(Gesture("drag"), template);
            var plan = GesturePlanner.PlanDrag(fromPx, toPx, tpl);
            _logger.Ok("hand.gesture", new JsonObject
            {
                ["template"] = "drag",
                ["from_norm"] = Pair(fromU, fromV),
                ["to_norm"] = Pair(toU, toV),
                ["from_screen"] = ScreenPair(plan.FromPx),
                ["to_screen"] = ScreenPair(plan.ToPx),
                ["distance_px"] = plan.DistancePx,
                ["speed_px_per_ms"] = plan.SpeedPxPerMs,
                ["duration_ms"] = plan.DurationMs,
                ["steps"] = plan.Steps,
                ["hover_ms"] = plan.HoverMs,
                ["hold_before_move_ms"] = plan.HoldBeforeMoveMs,
                ["step_pause_ms"] = plan.StepPauseMs,
                ["settle_ms"] = plan.SettleMs,
                ["button"] = button,
            }, actionId);
            if (!_dryRun)
            {
                _driver.MoveCursor(plan.FromPx.X, plan.FromPx.Y);
                await _driver.Delay(plan.HoverMs).ConfigureAwait(false);
                if (!_heldButtons.Contains(button)) _heldButtons.Add(button);
                _driver.MouseDown(button);
                await _driver.Delay(plan.HoldBeforeMoveMs).ConfigureAwait(false);
                foreach (var pt in plan.Points)
                {
                    _driver.MoveCursor(pt.X, pt.Y);
                    await _driver.Delay(pt.WaitMs).ConfigureAwait(false);
                }
                _driver.MouseUp(button);
                _heldButtons.Remove(button);
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "drag",
                    ["button"] = button,
                    ["from_screen"] = ScreenPair(plan.FromPx),
                    ["to_screen"] = ScreenPair(plan.ToPx),
                    ["steps"] = plan.Steps,
                    ["hold_before_move_ms"] = plan.HoldBeforeMoveMs,
                    ["step_pause_ms"] = plan.StepPauseMs,
                }, actionId);
                await _driver.Delay(plan.SettleMs).ConfigureAwait(false);
            }
            else
            {
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "dry_run_drag",
                    ["from_screen"] = ScreenPair(plan.FromPx),
                    ["to_screen"] = ScreenPair(plan.ToPx),
                }, actionId);
            }
            return Finish(actionId, tool, startedAt, new JsonObject
            {
                ["normalized"] = Js.Numbers(fromU, fromV, toU, toV),
                ["from_screen"] = ScreenPair(plan.FromPx),
                ["to_screen"] = ScreenPair(plan.ToPx),
                ["clicked_screen"] = ScreenPair(plan.ToPx),
                ["client"] = g.Client.ToJson(),
                ["frame_checked"] = frameClient != null,
                ["distance_px"] = plan.DistancePx,
                ["steps"] = plan.Steps,
            });
        }
        catch (Exception e)
        {
            ReleaseHeld("hand.drag.error");
            return Fail(actionId, tool, startedAt, e);
        }
    }

    public async Task<JsonObject> PressKeyAsync(string key, double? holdMs = null, FrameClient frameClient = null)
    {
        var actionId = NextActionId();
        const string tool = "press_key";
        var startedAt = _now();
        try
        {
            var vk = _driver.KeyToVK(key);
            var g = Guard(actionId, tool, new List<(double, double)>(), frameClient);
            var plan = GesturePlanner.PlanKey(Gesture("press_key"), holdMs);
            _logger.Ok("hand.gesture", new JsonObject
            {
                ["template"] = "press_key",
                ["key"] = key,
                ["vk"] = vk,
                ["hold_ms"] = plan.HoldMs,
                ["settle_ms"] = plan.SettleMs,
            }, actionId);
            if (!_dryRun)
            {
                if (!_heldKeys.Contains(vk)) _heldKeys.Add(vk);
                _driver.KeyDown(vk);
                await _driver.Delay(plan.HoldMs).ConfigureAwait(false);
                _driver.KeyUp(vk);
                _heldKeys.Remove(vk);
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "key_down_up",
                    ["key"] = key,
                    ["vk"] = vk,
                    ["hold_ms"] = plan.HoldMs,
                }, actionId);
                await _driver.Delay(plan.SettleMs).ConfigureAwait(false);
            }
            else
            {
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "dry_run_key",
                    ["key"] = key,
                    ["vk"] = vk,
                }, actionId);
            }
            return Finish(actionId, tool, startedAt, new JsonObject
            {
                ["key"] = key,
                ["vk"] = vk,
                ["client"] = g.Client.ToJson(),
                ["frame_checked"] = frameClient != null,
            });
        }
        catch (Exception e)
        {
            ReleaseHeld("hand.pressKey.error");
            return Fail(actionId, tool, startedAt, e);
        }
    }

    public async Task<JsonObject> ScrollAsync(double delta, double? atU = null, double? atV = null, FrameClient frameClient = null)
    {
        var actionId = NextActionId();
        const string tool = "scroll";
        var startedAt = _now();
        try
        {
            var hasAt = atU.HasValue && atV.HasValue;
            var uvs = hasAt ? new List<(double, double)> { (atU.Value, atV.Value) } : new List<(double, double)>();
            if (hasAt) HandGeometry.ValidateUV(atU.Value, atV.Value);
            var g = Guard(actionId, tool, uvs, frameClient);
            ScreenPoint? p = null;
            if (hasAt) p = HandGeometry.UvToScreen(g.Client, atU.Value, atV.Value);
            _logger.Ok("hand.gesture", new JsonObject
            {
                ["template"] = "scroll",
                ["delta"] = delta,
                ["at_norm"] = hasAt ? Pair(atU.Value, atV.Value) : null,
                ["to_screen"] = p.HasValue ? ScreenPair(p.Value) : null,
                ["settle_ms"] = 120,
            }, actionId);
            if (!_dryRun)
            {
                if (p.HasValue)
                {
                    _driver.MoveCursor(p.Value.X, p.Value.Y);
                    await _driver.Delay(GestureNum(Gesture("click"), "hover_ms")).ConfigureAwait(false);
                }
                _driver.Wheel(delta);
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "wheel",
                    ["delta"] = delta,
                    ["screen"] = p.HasValue ? ScreenPair(p.Value) : null,
                }, actionId);
                await _driver.Delay(120).ConfigureAwait(false);
            }
            else
            {
                _logger.Ok("hand.input", new JsonObject
                {
                    ["action"] = "dry_run_wheel",
                    ["delta"] = delta,
                }, actionId);
            }
            return Finish(actionId, tool, startedAt, new JsonObject
            {
                ["delta"] = delta,
                ["normalized"] = hasAt ? Pair(atU.Value, atV.Value) : null,
                ["clicked_screen"] = p.HasValue ? ScreenPair(p.Value) : null,
                ["client"] = g.Client.ToJson(),
                ["frame_checked"] = frameClient != null,
            });
        }
        catch (Exception e)
        {
            return Fail(actionId, tool, startedAt, e);
        }
    }

    /// <summary>Emergency stop: release any held mouse buttons / keys and block further actions until Reset().</summary>
    public JsonObject Stop(string reason = "manual")
    {
        _stopped = true;
        var released = ReleaseHeld("hand.stop");
        var buttons = new JsonArray();
        foreach (var b in released.buttons) buttons.Add(b);
        var keys = new JsonArray();
        foreach (var k in released.keys) keys.Add(k);
        _logger.Ok("hand.stop", new JsonObject
        {
            ["reason"] = reason,
            ["released_buttons"] = buttons.DeepClone(),
            ["released_keys"] = keys.DeepClone(),
            ["dry_run"] = _dryRun,
        });
        return new JsonObject
        {
            ["ok"] = true,
            ["stopped"] = true,
            ["released_buttons"] = buttons,
            ["released_keys"] = keys,
        };
    }

    public JsonObject Reset()
    {
        _stopped = false;
        _logger.Ok("hand.reset", new JsonObject());
        return new JsonObject { ["ok"] = true };
    }

    /// <summary>Geometry snapshot + self-test of (u,v) &lt;-&gt; pixel contract for the current game client rect.</summary>
    public JsonObject SelfTest()
    {
        var t0 = _now();
        var actionId = NextActionId();
        var g = _driver.GameGeometry(_gameRe);
        _lastGeometry = g;
        if (g == null || !g.Found)
        {
            var err = new HandError("window_not_found", "Không tìm thấy cửa sổ game TFT để self-test");
            _logger.Error("hand.selftest", err, null, actionId);
            throw err;
        }
        var points = HandGeometry.SelfTestPoints(g.Client);
        var maxErrPx = points.Max(p => p.ErrorPx.Max());
        var pointLog = new JsonArray();
        foreach (var pt in points)
        {
            pointLog.Add(new JsonObject
            {
                ["u"] = pt.U,
                ["v"] = pt.V,
                ["pixel"] = pt.Pixel.ToJson(),
            });
        }
        var latency = _now() - t0;
        var isForeground = g.Foreground != null && g.Foreground.IsGame;
        _logger.Ok("hand.selftest", new JsonObject
        {
            ["action_id"] = actionId,
            ["client"] = g.Client.ToJson(),
            ["hwnd"] = g.HwndStr,
            ["title"] = g.Title,
            ["foreground"] = isForeground,
            ["points"] = pointLog,
            ["max_roundtrip_error_px"] = Js.Round(maxErrPx * 100) / 100,
            ["latency_ms"] = latency,
        }, actionId, latency);

        var resultPoints = new JsonArray();
        foreach (var pt in points) resultPoints.Add(pt.ToJson());
        return new JsonObject
        {
            ["ok"] = true,
            ["client"] = g.Client.ToJson(),
            ["title"] = g.Title,
            ["hwnd"] = g.HwndStr,
            ["foreground"] = isForeground,
            ["points"] = resultPoints,
            ["max_roundtrip_error_px"] = maxErrPx,
            ["action_id"] = actionId,
        };
    }
}
