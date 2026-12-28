// Task-agnostic adaptive task runner (engine): focus/capture window -> vision -> validate -> hand click -> log.
// Per-task prompt/state mapping is injected via a playbook parser + decision mapper (see Task01Playbook).
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using TftAdvisor.Core;
using TftAdvisor.Core.Hand;
using TftAdvisor.Core.Tasks;

namespace TftAdvisor.Cli;

public sealed class TaskRunOptions
{
    public string TaskId { get; set; } = Task01Playbook.Id;
    public string WindowRegex { get; set; } = @"^(?:TFT|Teamfight Tactics)\b";
    public int MaxMinutes { get; set; } = 12;
    public int PollQueueMs { get; set; } = 1200;
    public int PollIdleMs { get; set; } = 900;
    public bool DryRun { get; set; }
}

public static class TaskRunner
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int max);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hWnd, ref POINT pt);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    public sealed class WinInfo
    {
        public IntPtr Hwnd;
        public string Title = "";
        public string ProcName = "";
        public uint Pid;
        public int Left, Top, Width, Height; // client area in screen pixels
    }

    public static void EnsureDpi()
    {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { /* best effort */ }
    }

    public static List<WinInfo> ListWindows(Regex re)
    {
        var list = new List<WinInfo>();
        EnumWindows((h, _) =>
        {
            if (!IsWindowVisible(h) || IsIconic(h)) return true;
            var sb = new StringBuilder(512);
            var len = GetWindowTextW(h, sb, 512);
            if (len <= 0) return true;
            var title = sb.ToString().Trim();
            if (!re.IsMatch(title)) return true;
            if (!GetClientRect(h, out var cr)) return true;
            int w = cr.Right - cr.Left, ht = cr.Bottom - cr.Top;
            if (w < 100 || ht < 100) return true;
            var pt = new POINT { X = 0, Y = 0 };
            if (!ClientToScreen(h, ref pt)) return true;
            GetWindowThreadProcessId(h, out var pid);
            string procName = "";
            try { procName = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch { }
            list.Add(new WinInfo { Hwnd = h, Title = title, Pid = pid, ProcName = procName, Left = pt.X, Top = pt.Y, Width = w, Height = ht });
            return true;
        }, IntPtr.Zero);
        list.Sort((a, b) => (b.Width * b.Height).CompareTo(a.Width * a.Height));
        return list;
    }

    public static bool FocusWindow(IntPtr hWnd)
    {
        if (GetForegroundWindow() == hWnd) return true;
        keybd_event(0x12, 0, 0, UIntPtr.Zero); // Alt down trick unlocks SetForegroundWindow
        ShowWindow(hWnd, 9);                    // SW_RESTORE
        BringWindowToTop(hWnd);
        keybd_event(0x12, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(hWnd);
        for (int i = 0; i < 12; i++)
        {
            Thread.Sleep(60);
            if (GetForegroundWindow() == hWnd) return true;
        }
        return GetForegroundWindow() == hWnd;
    }

    public static string CaptureWindow(WinInfo win, string outFile)
    {
        var dir = Path.GetDirectoryName(outFile);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        using var full = new Bitmap(win.Width, win.Height, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(full))
            g.CopyFromScreen(win.Left, win.Top, 0, 0, new Size(win.Width, win.Height), CopyPixelOperation.SourceCopy);
        int targetW = Math.Min(1280, full.Width);
        Bitmap resized = full;
        try
        {
            if (targetW < full.Width)
            {
                int targetH = (int)Math.Round(full.Height * (double)targetW / full.Width);
                resized = new Bitmap(full, targetW, targetH);
            }
            resized.Save(outFile, ImageFormat.Jpeg);
        }
        finally
        {
            if (!ReferenceEquals(resized, full)) resized.Dispose();
        }
        return outFile;
    }

    public static async Task<int> RunAsync(TaskRunOptions opt)
    {
        EnsureDpi();
        var re = new Regex(opt.WindowRegex, RegexOptions.Compiled | RegexOptions.IgnoreCase);
        var traceId = FlowLog.MakeTraceId("task");
        var runId = DateTimeOffset.Now.ToString("yyyyMMdd-HHmmss");
        var runDir = Path.Combine(Config.Root, "data", "tasks", "runs", runId);
        Directory.CreateDirectory(runDir);
        var log = new FlowLogger(Path.Combine(TftPaths.Root, "data", "logs", "hand-flow.jsonl"), traceId, "task");
        var hand = new HandController(new HandOptions
        {
            GameRe = re,
            DryRun = opt.DryRun,
            TraceId = traceId,
            LogFile = Path.Combine(TftPaths.Root, "data", "logs", "hand-flow.jsonl"),
        });

        var started = DateTimeOffset.UtcNow;
        var deadline = started.AddMinutes(opt.MaxMinutes);
        var stepNo = 0;
        var lastState = "";
        var lastClickAt = DateTime.MinValue;
        var stateStreak = 0;
        log.Ok("task.run.start", new JsonObject
        {
            ["task_id"] = opt.TaskId,
            ["window_regex"] = opt.WindowRegex,
            ["max_minutes"] = opt.MaxMinutes,
            ["dry_run"] = opt.DryRun,
            ["run_dir"] = runDir,
        });
        Console.WriteLine($"[task] {opt.TaskId} run {runId} trace={traceId} window={opt.WindowRegex}");

        try
        {
            while (DateTimeOffset.UtcNow < deadline)
            {
                stepNo++;
                var wins = ListWindows(re);
                if (wins.Count == 0)
                {
                    Console.WriteLine("[task] chưa thấy cửa sổ game — chờ...");
                    log.Warn("task.window", new JsonObject { ["step"] = stepNo, ["reason"] = "window_not_found" });
                    await Task.Delay(1000);
                    continue;
                }
                var win = wins[0];
                FocusWindow(win.Hwnd);
                await Task.Delay(180);
                var shot = Path.Combine(runDir, $"step-{stepNo:D3}.jpg");
                try { CaptureWindow(win, shot); }
                catch (Exception e)
                {
                    Console.WriteLine("[task] capture lỗi: " + e.Message);
                    await Task.Delay(500);
                    continue;
                }

                // ---- eye: vision state recognition ----
                ChatResult vr = null;
                foreach (var model in Config.OpenRouterModels)
                {
                    if (!Vision.OpenRouterAvailable) break;
                    vr = await Vision.OpenRouterChatAsync(model, Task01Playbook.VisionPrompt, shot, 300, 15000);
                    if (vr.Ok && !string.IsNullOrWhiteSpace(vr.Text)) break;
                    if (vr.Cancelled) break;
                }
                if (vr == null || !vr.Ok || string.IsNullOrWhiteSpace(vr.Text))
                {
                    Console.WriteLine($"[task] step {stepNo}: vision lỗi ({vr?.Error ?? "unavailable"}) — chờ");
                    log.Warn("task.vision", new JsonObject { ["step"] = stepNo, ["error"] = vr?.Error ?? "unavailable", ["shot"] = shot });
                    await Task.Delay(700);
                    continue;
                }
                var d = Task01Playbook.Parse(vr.Text);
                if (d.State == lastState) stateStreak++; else { stateStreak = 1; lastState = d.State; }
                log.Ok("task.decision", new JsonObject
                {
                    ["step"] = stepNo,
                    ["state"] = d.State,
                    ["action"] = d.Action,
                    ["confidence"] = d.Confidence,
                    ["button_text"] = d.ButtonText,
                    ["u"] = d.U,
                    ["v"] = d.V,
                    ["note"] = d.Note,
                    ["shot"] = shot,
                    ["model"] = vr.Model,
                    ["ms"] = vr.Ms,
                    ["streak"] = stateStreak,
                });
                Console.WriteLine($"[task] step {stepNo}: state={d.State} action={d.Action} conf={d.Confidence:0.00} uv=({d.U:0.000},{d.V:0.000}) btn=\"{d.ButtonText}\" note=\"{d.Note}\" ({vr.Model} {vr.Ms}ms)");

                if (d.Action == "done")
                {
                    Console.WriteLine("[task] ✅ ĐÃ VÀO TRẬN THÀNH CÔNG (in_game)!");
                    log.Ok("task.run.end", new JsonObject { ["ok"] = true, ["reason"] = "in_game", ["steps"] = stepNo, ["state"] = d.State, ["shot"] = shot });
                    return 0;
                }
                if (d.Action == "click")
                {
                    // throttle clicks: match_found retries quickly, other states slower to avoid toggling queue
                    var minGapMs = d.State == "match_found" ? 650 : 2200;
                    if ((DateTime.UtcNow - lastClickAt).TotalMilliseconds < minGapMs)
                    {
                        await Task.Delay(350);
                        continue;
                    }
                    FocusWindow(win.Hwnd);
                    await Task.Delay(120);
                    var res = await hand.ClickAtAsync(d.U.Value, d.V.Value);
                    var ok = res["ok"]?.GetValue<bool>() == true;
                    lastClickAt = DateTime.UtcNow;
                    log.Ok("task.action", new JsonObject
                    {
                        ["step"] = stepNo,
                        ["state"] = d.State,
                        ["action"] = "click",
                        ["uv"] = new JsonArray(d.U.Value, d.V.Value),
                        ["ok"] = ok,
                        ["hand_result"] = res.DeepClone(),
                    });
                    if (ok) Console.WriteLine($"[task]   -> hand click ({d.U:0.000},{d.V:0.000}) OK");
                    else Console.WriteLine($"[task]   -> hand click FAIL: {res["error"]?["code"]} {res["error"]?["message"]}");
                    await Task.Delay(d.State == "match_found" ? 700 : opt.PollIdleMs + 300);
                }
                else
                {
                    await Task.Delay(d.State == "queue" ? opt.PollQueueMs : opt.PollIdleMs);
                }
            }
            Console.WriteLine("[task] ⏱ hết giờ — dừng");
            log.Warn("task.run.end", new JsonObject { ["ok"] = false, ["reason"] = "timeout", ["steps"] = stepNo });
            return 2;
        }
        catch (Exception e)
        {
            log.Error("task.run.end", e);
            Console.WriteLine("[task] lỗi: " + e.Message);
            return 1;
        }
        finally
        {
            try { hand.Stop("task runner finished"); } catch { }
        }
    }

    /// <summary>
    /// Timeline-aware in-game actions (TASK-02..05): wait for planning phase (or orbs), then act via hand.
    /// shop buy/reroll/XP are blocked unless vision reports phase=planning (never in combat/carousel/augment).
    /// </summary>
    public static async Task<int> RunGameActionAsync(TaskRunOptions opt, string action)
    {
        EnsureDpi();
        var re = new Regex(opt.WindowRegex, RegexOptions.Compiled | RegexOptions.IgnoreCase);
        var traceId = FlowLog.MakeTraceId(action);
        var runId = DateTimeOffset.Now.ToString("yyyyMMdd-HHmmss");
        var runDir = Path.Combine(Config.Root, "data", "tasks", "runs", runId);
        Directory.CreateDirectory(runDir);
        var log = new FlowLogger(Path.Combine(TftPaths.Root, "data", "logs", "hand-flow.jsonl"), traceId, "task");
        var hand = new HandController(new HandOptions
        {
            GameRe = re,
            DryRun = opt.DryRun,
            TraceId = traceId,
            LogFile = Path.Combine(TftPaths.Root, "data", "logs", "hand-flow.jsonl"),
        });
        var deadline = DateTimeOffset.UtcNow.AddMinutes(opt.MaxMinutes);
        var stepNo = 0;
        var attempts = 0;
        var isOrbTask = action == "task-05";
        log.Ok("task.run.start", new JsonObject
        {
            ["task_id"] = action,
            ["window_regex"] = opt.WindowRegex,
            ["max_minutes"] = opt.MaxMinutes,
            ["dry_run"] = opt.DryRun,
            ["run_dir"] = runDir,
        });
        Console.WriteLine($"[task] {action} run {runId} trace={traceId} (timeline-aware: chỉ hành động đúng pha planning)");
        try
        {
            while (DateTimeOffset.UtcNow < deadline)
            {
                stepNo++;
                var wins = ListWindows(re);
                if (wins.Count == 0)
                {
                    Console.WriteLine("[task] chưa thấy cửa sổ TFT — chờ...");
                    await Task.Delay(800);
                    continue;
                }
                var win = wins[0];
                FocusWindow(win.Hwnd);
                await Task.Delay(160);
                var shot = Path.Combine(runDir, $"step-{stepNo:D3}.jpg");
                try { CaptureWindow(win, shot); }
                catch (Exception e) { Console.WriteLine("[task] capture lỗi: " + e.Message); await Task.Delay(500); continue; }

                ChatResult vr = null;
                foreach (var model in Config.OpenRouterModels)
                {
                    if (!Vision.OpenRouterAvailable) break;
                    vr = await Vision.OpenRouterChatAsync(model, InGamePlaybook.VisionPrompt, shot, 400, 15000);
                    if (vr.Ok && !string.IsNullOrWhiteSpace(vr.Text)) break;
                    if (vr.Cancelled) break;
                }
                if (vr == null || !vr.Ok || string.IsNullOrWhiteSpace(vr.Text))
                {
                    Console.WriteLine($"[task] step {stepNo}: vision lỗi ({vr?.Error ?? "unavailable"}) — chờ");
                    await Task.Delay(600);
                    continue;
                }
                var st = InGamePlaybook.Parse(vr.Text);
                log.Ok("task.decision", new JsonObject
                {
                    ["step"] = stepNo,
                    ["task_id"] = action,
                    ["phase"] = st.Phase,
                    ["round"] = st.Round,
                    ["gold"] = st.Gold,
                    ["confidence"] = st.Confidence,
                    ["shop_slots"] = st.ShopSlots.Count,
                    ["orbs"] = st.Orbs.Count,
                    ["note"] = st.Note,
                    ["shot"] = shot,
                    ["model"] = vr.Model,
                    ["ms"] = vr.Ms,
                });
                Console.WriteLine($"[task] {action} step {stepNo}: phase={st.Phase} round=\"{st.Round}\" gold={st.Gold} slots={st.ShopSlots.Count} orbs={st.Orbs.Count} ({vr.Model} {vr.Ms}ms)");

                if (isOrbTask)
                {
                    if (st.Orbs.Count == 0)
                    {
                        var reason = attempts > 0 ? "orbs_cleared" : "no_orbs";
                        Console.WriteLine($"[task] task-05: không còn orb vật phẩm ({reason}) — xong.");
                        log.Ok("task.run.end", new JsonObject { ["ok"] = true, ["reason"] = reason, ["steps"] = stepNo, ["attempts"] = attempts });
                        return 0;
                    }
                    if (attempts >= 10)
                    {
                        Console.WriteLine("[task] task-05: đã thử 10 lần nhặt orb — dừng.");
                        log.Warn("task.run.end", new JsonObject { ["ok"] = false, ["reason"] = "max_orb_attempts", ["steps"] = stepNo, ["attempts"] = attempts });
                        return 2;
                    }
                    var orb = st.Orbs[0];
                    FocusWindow(win.Hwnd);
                    await Task.Delay(120);
                    var res = await hand.RightClickAtAsync(orb.U, orb.V);
                    var ok = res["ok"]?.GetValue<bool>() == true;
                    attempts++;
                    log.Ok("task.action", new JsonObject
                    {
                        ["step"] = stepNo,
                        ["task_id"] = action,
                        ["action"] = "right_click_orb",
                        ["uv"] = new JsonArray(orb.U, orb.V),
                        ["attempt"] = attempts,
                        ["ok"] = ok,
                        ["hand_result"] = res.DeepClone(),
                    });
                    Console.WriteLine($"[task]   -> linh thú tới orb ({orb.U:0.000},{orb.V:0.000}) attempt {attempts} ok={ok}");
                    await Task.Delay(1500);
                    continue;
                }

                // TASK-02..04: timeline gate — chỉ hành động khi đang planning.
                if (!InGamePlaybook.IsPlanning(st))
                {
                    log.Warn("task.wait", new JsonObject
                    {
                        ["step"] = stepNo,
                        ["task_id"] = action,
                        ["phase"] = st.Phase,
                        ["round"] = st.Round,
                        ["reason"] = "not_planning_phase",
                    });
                    Console.WriteLine($"[task]   chưa phải planning (phase={st.Phase}, round={st.Round}) — chờ đúng timeline...");
                    await Task.Delay(900);
                    continue;
                }

                if (action == "task-02")
                {
                    var slots = InGamePlaybook.SlotsFor(st).ToList();
                    int okCount = 0;
                    for (int i = 0; i < 5 && i < slots.Count; i++)
                    {
                        FocusWindow(win.Hwnd);
                        await Task.Delay(120);
                        var res = await hand.ClickAtAsync(slots[i].U, slots[i].V);
                        var ok = res["ok"]?.GetValue<bool>() == true;
                        if (ok) okCount++;
                        log.Ok("task.action", new JsonObject
                        {
                            ["step"] = stepNo,
                            ["task_id"] = action,
                            ["action"] = "buy_shop_slot",
                            ["slot"] = i + 1,
                            ["uv"] = new JsonArray(slots[i].U, slots[i].V),
                            ["round"] = st.Round,
                            ["gold"] = st.Gold,
                            ["ok"] = ok,
                            ["hand_result"] = res.DeepClone(),
                        });
                        Console.WriteLine($"[task]   -> slot {i + 1}/5 click ({slots[i].U:0.000},{slots[i].V:0.000}) ok={ok}");
                        await Task.Delay(420);
                    }
                    log.Ok("task.run.end", new JsonObject { ["ok"] = true, ["reason"] = "shop_5_clicked", ["steps"] = stepNo, ["clicks_ok"] = okCount, ["round"] = st.Round });
                    Console.WriteLine($"[task] ✅ task-02 xong: đã click 5 vị trí shop ({okCount}/5 ok) ở vòng {st.Round}");
                    return okCount > 0 ? 0 : 1;
                }

                if (action == "task-03" || action == "task-04")
                {
                    var target = InGamePlaybook.TargetFor(st, action);
                    FocusWindow(win.Hwnd);
                    await Task.Delay(120);
                    var res = await hand.ClickAtAsync(target.U, target.V);
                    var ok = res["ok"]?.GetValue<bool>() == true;
                    log.Ok("task.action", new JsonObject
                    {
                        ["step"] = stepNo,
                        ["task_id"] = action,
                        ["action"] = action == "task-03" ? "reroll" : "buy_xp",
                        ["uv"] = new JsonArray(target.U, target.V),
                        ["round"] = st.Round,
                        ["gold"] = st.Gold,
                        ["ok"] = ok,
                        ["hand_result"] = res.DeepClone(),
                    });
                    Console.WriteLine($"[task]   -> {(action == "task-03" ? "Đổi lại (reroll)" : "Mua XP")} click ({target.U:0.000},{target.V:0.000}) ok={ok}");
                    log.Ok("task.run.end", new JsonObject { ["ok"] = ok, ["reason"] = action, ["steps"] = stepNo, ["round"] = st.Round });
                    return ok ? 0 : 1;
                }

                Console.Error.WriteLine($"Không hỗ trợ action \"{action}\"");
                return 2;
            }
            Console.WriteLine("[task] ⏱ hết giờ — dừng");
            log.Warn("task.run.end", new JsonObject { ["ok"] = false, ["reason"] = "timeout", ["steps"] = stepNo });
            return 2;
        }
        catch (Exception e)
        {
            log.Error("task.run.end", e);
            Console.WriteLine("[task] lỗi: " + e.Message);
            return 1;
        }
        finally
        {
            try { hand.Stop("task runner finished"); } catch { }
        }
    }
}
