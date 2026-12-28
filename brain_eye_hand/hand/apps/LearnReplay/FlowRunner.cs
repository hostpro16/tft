using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace LearnReplay
{
    /// <summary>Chạy Khám phá (replay + chụp ảnh chỗ cần mắt) và chạy lệnh mới (thay param + vision click).</summary>
    public class FlowRunner
    {
        private readonly OpenRouterClient _llm;
        private readonly Action<string> _onStatus;
        private readonly Action<string, string> _onScreenshot;
        private readonly Action<string> _onAnswer;
        private readonly Func<bool> _isStopRequested;

        private class ReplayPrep
        {
            public int SkipDesktopSteps;
            public string AppPrefix;
            public TargetAppInfo TargetApp;
        }

        public FlowRunner(OpenRouterClient llm, Action<string> onStatus, Action<string, string> onScreenshot, Action<string> onAnswer, Func<bool> isStopRequested)
        {
            _llm = llm;
            _onStatus = onStatus;
            _onScreenshot = onScreenshot;
            _onAnswer = onAnswer;
            _isStopRequested = isStopRequested;
        }

        private void CheckStop()
        {
            if (_isStopRequested != null && _isStopRequested()) throw new OperationCanceledException("emergency_stop");
        }

        private void WaitWithStop(int ms)
        {
            int remain = Math.Max(0, ms);
            while (remain > 0)
            {
                CheckStop();
                int slice = Math.Min(50, remain);
                Thread.Sleep(slice);
                remain -= slice;
            }
            CheckStop();
        }

        private void ValidateScreenPoint(int x, int y)
        {
            int w = ScreenCapture.PrimaryWidth, h = ScreenCapture.PrimaryHeight;
            if (x < 0 || y < 0 || x >= w || y >= h)
                throw new InvalidOperationException("Toạ độ click ngoài màn hình: (" + x + "," + y + ") screen=" + w + "x" + h);
        }

        private static string DescribeWindows(List<WindowInfo> windows)
        {
            if (windows == null || windows.Count == 0) return "(none)";
            var parts = new List<string>();
            foreach (WindowInfo w in windows)
            {
                string title = !string.IsNullOrEmpty(w.RootTitle) ? w.RootTitle : w.Title;
                string cls = !string.IsNullOrEmpty(w.RootClassName) ? w.RootClassName : w.ClassName;
                parts.Add("'" + title + "' (class=" + cls + ", pid=" + w.Pid + ")");
            }
            return string.Join(", ", parts);
        }

        private static List<Dictionary<string, object>> WindowsToLog(List<WindowInfo> windows)
        {
            var list = new List<Dictionary<string, object>>();
            if (windows != null)
                foreach (WindowInfo w in windows) list.Add(w.ToLog());
            return list;
        }

        private static int ClickCountOf(FlowStep step)
        {
            return step.ClickCount >= 2 ? 2 : 1;
        }

        private void ExecuteBasicStep(FlowStep step, int clickX, int clickY)
        {
            if (step.Kind == "click")
            {
                ValidateScreenPoint(clickX, clickY);
                InputSender.Click(clickX, clickY, step.Button ?? "left", ClickCountOf(step));
            }
            else if (step.Kind == "type_text")
            {
                InputSender.TypeText(step.Text ?? "");
            }
            else if (step.Kind == "key")
            {
                InputSender.PressKey(step.Vk, step.Key, step.Modifiers);
            }
            else
            {
                throw new InvalidOperationException("Bước không hỗ trợ: " + step.Kind);
            }
        }

        /// <summary>
        /// Trước khi replay: xác định app đích (path/title đã học).
        /// Nếu app đã mở → focus app + bỏ qua các bước click desktop (launch).
        /// Nếu app chưa mở và có exe path → chạy app theo đường dẫn + chờ cửa sổ + bỏ qua click desktop.
        /// </summary>
        private ReplayPrep PrepareReplay(FlowData flow, string stage)
        {
            var prep = new ReplayPrep
            {
                TargetApp = flow.TargetApp,
                AppPrefix = flow.TargetApp != null && !string.IsNullOrEmpty(flow.TargetApp.WindowTitle)
                    ? flow.TargetApp.WindowTitle
                    : ReplayLogic.AppTitlePrefix(flow)
            };
            int desktopLead = ReplayLogic.LeadingDesktopClickCount(flow);
            if (desktopLead <= 0) return prep;

            WindowInfo existing = null;
            if (flow.TargetApp != null)
                existing = WindowProbe.FindVisibleWindowForTarget(flow.TargetApp, prep.AppPrefix);
            if (existing == null && !string.IsNullOrEmpty(prep.AppPrefix))
                existing = WindowProbe.FindVisibleWindowByTitlePrefix(prep.AppPrefix);

            if (existing != null)
            {
                bool activated = WindowProbe.Activate(existing.Hwnd);
                prep.SkipDesktopSteps = desktopLead;
                FlowLogger.Shared.Log("hand", "hand.replay.launch_skip", activated ? "ok" : "warn", new Dictionary<string, object>
                {
                    { "stage", stage },
                    { "reason", "app_already_open" },
                    { "skipped_steps", desktopLead },
                    { "app_prefix", prep.AppPrefix },
                    { "window", existing.ToLog() },
                    { "activated", activated }
                });
                if (_onStatus != null) _onStatus("App đích đã mở — focus app và bỏ qua " + desktopLead + " bước click desktop.");
                WaitWithStop(400);
                return prep;
            }

            // Có cửa sổ cùng app nhưng title không khớp cửa sổ đã học (vd dialog "Đăng nhập" của cùng exe)
            // → KHÔNG mở thêm instance, KHÔNG replay click desktop; dừng và báo rõ để tránh click sai.
            if (flow.TargetApp != null)
            {
                List<WindowInfo> sameApp = WindowProbe.FindVisibleWindowsForTargetProcess(flow.TargetApp);
                if (sameApp.Count > 0)
                {
                    string msg = "App đích đang mở nhưng không thấy cửa sổ khớp '" + prep.AppPrefix + "' (app=" +
                                 flow.TargetApp.Name + "). Cửa sổ cùng app đang thấy: " + DescribeWindows(sameApp) +
                                 ". Hãy đăng nhập/đóng cửa sổ phụ để về cửa sổ chính rồi thử lại.";
                    var data = new Dictionary<string, object>
                    {
                        { "stage", stage },
                        { "reason", "same_app_wrong_window" },
                        { "app_prefix", prep.AppPrefix },
                        { "expected_app", flow.TargetApp.Name },
                        { "visible_windows", WindowsToLog(sameApp) }
                    };
                    FlowLogger.Shared.Log("hand", "hand.replay.launch_skip", "error", data, null, null, null,
                        FlowLogger.MakeError("target_window_not_found", msg, "FlowRunner.PrepareReplay", true, data));
                    throw new InvalidOperationException(msg);
                }
            }

            if (flow.TargetApp != null && !string.IsNullOrEmpty(flow.TargetApp.ExePath) && File.Exists(flow.TargetApp.ExePath))
            {
                string targetWindowMissingMsg = null;
                try
                {
                    FlowLogger.Shared.Log("hand", "hand.replay.launch_by_path", "start", new Dictionary<string, object>
                    {
                        { "stage", stage },
                        { "exe_path", flow.TargetApp.ExePath },
                        { "app_name", flow.TargetApp.Name },
                        { "skipped_steps", desktopLead }
                    });
                    var psi = new ProcessStartInfo
                    {
                        FileName = flow.TargetApp.ExePath,
                        WorkingDirectory = Path.GetDirectoryName(flow.TargetApp.ExePath),
                        UseShellExecute = true
                    };
                    Process proc = Process.Start(psi);
                    WindowInfo found = null;
                    long deadline = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 6000;
                    while (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() < deadline)
                    {
                        CheckStop();
                        found = WindowProbe.FindVisibleWindowForTarget(flow.TargetApp, prep.AppPrefix);
                        if (found != null) break;
                        Thread.Sleep(200);
                    }
                    if (found != null)
                    {
                        bool activated = WindowProbe.Activate(found.Hwnd);
                        prep.SkipDesktopSteps = desktopLead;
                        FlowLogger.Shared.Log("hand", "hand.replay.launch_by_path", "ok", new Dictionary<string, object>
                        {
                            { "stage", stage },
                            { "exe_path", flow.TargetApp.ExePath },
                            { "window", found.ToLog() },
                            { "activated", activated },
                            { "skipped_steps", desktopLead }
                        });
                        if (_onStatus != null) _onStatus("Đã mở app theo đường dẫn — bỏ qua click desktop.");
                        WaitWithStop(500);
                        return prep;
                    }

                    // Process.Start thành công nhưng không thấy cửa sổ khớp title đã học trong 6s
                    // (vd app đang hiện dialog "Đăng nhập" của cùng exe) → DỪNG, không fallback click desktop mù.
                    List<WindowInfo> sameApp = WindowProbe.FindVisibleWindowsForTargetProcess(flow.TargetApp);
                    string seen = sameApp.Count > 0
                        ? "Cửa sổ cùng app đang thấy: " + DescribeWindows(sameApp) +
                          ". App có thể đang chờ đăng nhập/thao tác thủ công — hãy xử lý rồi bấm lại."
                        : "Không thấy cửa sổ nào của app.";
                    targetWindowMissingMsg = "Đã chạy app theo đường dẫn nhưng không thấy cửa sổ khớp '" + prep.AppPrefix +
                                             "' (app=" + flow.TargetApp.Name + ") trong 6s. " + seen;
                    var errData = new Dictionary<string, object>
                    {
                        { "stage", stage },
                        { "exe_path", flow.TargetApp.ExePath },
                        { "app_prefix", prep.AppPrefix },
                        { "visible_windows", WindowsToLog(sameApp) }
                    };
                    FlowLogger.Shared.Log("hand", "hand.replay.launch_by_path", "error", errData, null, null, null,
                        FlowLogger.MakeError("launch_window_not_found", targetWindowMissingMsg, "FlowRunner.PrepareReplay", true, errData));
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    FlowLogger.Shared.Log("hand", "hand.replay.launch_by_path", "error", null, null, null, null,
                        FlowLogger.MakeError("launch_by_path_failed", ex.Message, "FlowRunner.PrepareReplay", true,
                            new Dictionary<string, object> { { "exe_path", flow.TargetApp.ExePath } }));
                    // fallback: replay click desktop có guard
                }
                if (targetWindowMissingMsg != null)
                    throw new InvalidOperationException(targetWindowMissingMsg);
            }
            else
            {
                FlowLogger.Shared.Log("hand", "hand.replay.launch_by_path", "skip", new Dictionary<string, object>
                {
                    { "stage", stage },
                    { "reason", "missing_exe_path_or_file" },
                    { "app_name", flow.TargetApp != null ? flow.TargetApp.Name : null },
                    { "exe_path", flow.TargetApp != null ? flow.TargetApp.ExePath : null }
                });
            }
            return prep;
        }

        /// <summary>Guard bắt buộc trước mỗi bước replay: foreground/app tại điểm click phải đúng app đã học.</summary>
        private void GuardBeforeStep(FlowData flow, FlowStep step, int index, ReplayPrep prep, string stage, out int clickX, out int clickY)
        {
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            WindowInfo fg = null;
            WindowInfo pt = null;
            string errorCode = null;
            string errorMsg = null;
            bool usedWindowOffset = false;
            clickX = step.X;
            clickY = step.Y;
            bool isDesktopClick = step.Kind == "click" && ReplayLogic.IsDesktopTitle(step.WindowTitle);

            if (isDesktopClick)
            {
                pt = WindowProbe.AtPoint(step.X, step.Y);
                if (pt.IsOwnProcess)
                {
                    errorCode = "launch_point_own_app";
                    errorMsg = "Bước " + step.Id + ": điểm click desktop (" + step.X + "," + step.Y + ") bị cửa sổ LearnReplay che. Hãy di chuyển/đóng app rồi chạy lại.";
                }
                else if (!ReplayLogic.IsDesktopWindow(pt))
                {
                    errorCode = "launch_point_blocked";
                    errorMsg = "Bước " + step.Id + ": điểm click (" + step.X + "," + step.Y + ") không còn trên desktop — đang bị cửa sổ '" +
                               (string.IsNullOrEmpty(pt.RootTitle) ? pt.Title : pt.RootTitle) + "' (" + pt.RootClassName + ", " + pt.ProcessName + ") che. " +
                               "Hãy đóng/di chuyển cửa sổ đó hoặc bấm Học lại.";
                }
            }
            else
            {
                // chờ tối đa 1500ms cho foreground ổn định (vd app vừa mở)
                long deadline = t0 + 1500;
                while (true)
                {
                    fg = WindowProbe.Foreground();
                    if (string.IsNullOrWhiteSpace(step.WindowTitle) || WindowProbe.MatchesStepWindow(fg, step, prep.AppPrefix)) break;
                    if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= deadline) break;
                    CheckStop();
                    Thread.Sleep(100);
                }
                bool fgMatches = string.IsNullOrWhiteSpace(step.WindowTitle) || WindowProbe.MatchesStepWindow(fg, step, prep.AppPrefix);
                if (!fgMatches)
                {
                    errorCode = "foreground_mismatch";
                    errorMsg = "Bước " + step.Id + ": cửa sổ foreground không khớp app đã học. Mong đợi '" + step.WindowTitle +
                               "' (app=" + (step.ProcessName ?? "?") + "), thực tế '" + fg.Title + "' (class=" + fg.ClassName +
                               ", app=" + fg.ProcessName + ", pid=" + fg.Pid + "). Dừng replay để tránh click/type sai.";
                }
                else if (step.Kind == "click")
                {
                    // Cửa sổ app có thể mở ở vị trí khác lúc học → dùng offset tương đối theo rect cửa sổ hiện tại (AutoTask G16).
                    ReplayLogic.ResolveClickPoint(step, fg, out clickX, out clickY, out usedWindowOffset);
                    int sw = ScreenCapture.PrimaryWidth, sh = ScreenCapture.PrimaryHeight;
                    if (clickX < 0 || clickY < 0 || clickX >= sw || clickY >= sh)
                    {
                        errorCode = "click_point_out_of_screen";
                        errorMsg = "Bước " + step.Id + ": điểm click sau khi đổi theo cửa sổ (" + clickX + "," + clickY +
                                   ") nằm ngoài màn hình " + sw + "x" + sh + ". Dừng replay để tránh click sai.";
                    }
                    else
                    {
                        pt = WindowProbe.AtPoint(clickX, clickY);
                        if (pt.IsOwnProcess)
                        {
                            errorCode = "click_point_own_app";
                            errorMsg = "Bước " + step.Id + ": điểm click (" + clickX + "," + clickY + ") bị cửa sổ LearnReplay che. Hãy di chuyển/đóng app rồi chạy lại.";
                        }
                        else if (!WindowProbe.MatchesStepWindow(pt, step, prep.AppPrefix))
                        {
                            errorCode = "click_point_mismatch";
                            errorMsg = "Bước " + step.Id + ": điểm click (" + clickX + "," + clickY + ")" +
                                       (usedWindowOffset ? " [offset (" + step.RelX + "," + step.RelY + ") + cửa sổ (" + fg.Left + "," + fg.Top + ")]" : "") +
                                       " không thuộc cửa sổ đích. Mong đợi '" +
                                       step.WindowTitle + "' (app=" + (step.ProcessName ?? "?") + "), tại điểm là '" +
                                       (string.IsNullOrEmpty(pt.RootTitle) ? pt.Title : pt.RootTitle) + "' (class=" + pt.RootClassName +
                                       ", app=" + pt.ProcessName + "). Dừng replay để tránh click sai.";
                        }
                    }
                }
            }

            var data = new Dictionary<string, object>
            {
                { "stage", stage },
                { "step_index", index },
                { "step_id", step.Id },
                { "kind", step.Kind },
                { "click_count", step.Kind == "click" ? ClickCountOf(step) : 1 },
                { "expected_title", step.WindowTitle },
                { "expected_process", step.ProcessName },
                { "expected_path", step.ProcessPath },
                { "app_prefix", prep.AppPrefix },
                { "foreground", fg != null ? fg.ToLog() : null },
                { "point", pt != null ? pt.ToLog() : null },
                { "recorded_x", step.X },
                { "recorded_y", step.Y },
                { "resolved_x", clickX },
                { "resolved_y", clickY },
                { "used_window_offset", usedWindowOffset },
                { "relative_x", step.RelX },
                { "relative_y", step.RelY },
                { "ok", errorCode == null }
            };
            long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
            if (errorCode != null)
            {
                FlowLogger.Shared.Log("hand", "hand.replay.guard", "error", data, null, "step-" + step.Id, ms,
                    FlowLogger.MakeError(errorCode, errorMsg, "FlowRunner.GuardBeforeStep", false, null));
                throw new InvalidOperationException(errorMsg);
            }
            FlowLogger.Shared.Log("hand", "hand.replay.guard", "ok", data, null, "step-" + step.Id, ms);
        }

        private void GuardVisionPoint(FlowStep step, int index, int x, int y, ReplayPrep prep)
        {
            ValidateScreenPoint(x, y);
            WindowInfo pt = WindowProbe.AtPoint(x, y);
            string errorCode = null;
            string errorMsg = null;
            if (pt.IsOwnProcess)
            {
                errorCode = "vision_click_point_own_app";
                errorMsg = "Bước " + step.Id + ": vision chọn điểm (" + x + "," + y + ") bị cửa sổ LearnReplay che.";
            }
            else if (!WindowProbe.MatchesStepWindow(pt, step, prep.AppPrefix))
            {
                errorCode = "vision_click_point_mismatch";
                errorMsg = "Bước " + step.Id + ": vision chọn điểm (" + x + "," + y + ") không thuộc app đích. Mong đợi '" +
                           step.WindowTitle + "', tại điểm là '" +
                           (string.IsNullOrEmpty(pt.RootTitle) ? pt.Title : pt.RootTitle) + "' (class=" + pt.RootClassName +
                           ", app=" + pt.ProcessName + ").";
            }
            var data = new Dictionary<string, object>
            {
                { "stage", "command" },
                { "step_index", index },
                { "step_id", step.Id },
                { "kind", "vision_click" },
                { "expected_title", step.WindowTitle },
                { "expected_process", step.ProcessName },
                { "point", pt.ToLog() },
                { "app_prefix", prep.AppPrefix },
                { "ok", errorCode == null }
            };
            if (errorCode != null)
            {
                FlowLogger.Shared.Log("hand", "hand.replay.guard", "error", data, null, "step-" + step.Id, null,
                    FlowLogger.MakeError(errorCode, errorMsg, "FlowRunner.GuardVisionPoint", false, null));
                throw new InvalidOperationException(errorMsg);
            }
            FlowLogger.Shared.Log("hand", "hand.replay.guard", "ok", data, null, "step-" + step.Id, null);
        }

        public async Task<ExploreData> RunExploreAsync(FlowData flow)
        {
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var explore = new ExploreData
            {
                SourceLearnId = flow.SourceLearnId,
                CreatedAt = DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz"),
                Shots = new List<ExploreShot>()
            };
            FlowLogger.Shared.Log("hand", "hand.explore.start", "start", new Dictionary<string, object>
            {
                { "flow_name", flow.Name },
                { "steps_count", flow.Steps.Count },
                { "target_app", flow.TargetApp != null ? new Dictionary<string, object>
                    { { "name", flow.TargetApp.Name }, { "exe_path", flow.TargetApp.ExePath }, { "window_title", flow.TargetApp.WindowTitle } } : null }
            });
            try
            {
                ReplayPrep prep = PrepareReplay(flow, "explore");
                for (int i = 0; i < flow.Steps.Count; i++)
                {
                    CheckStop();
                    FlowStep step = flow.Steps[i];
                    if (i < prep.SkipDesktopSteps)
                    {
                        FlowLogger.Shared.Log("hand", "hand.replay.step_skip", "skip", new Dictionary<string, object>
                        {
                            { "stage", "explore" },
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "description", step.Description },
                            { "reason", "app_already_open_or_launched_by_path" }
                        }, null, "step-" + step.Id);
                        if (_onStatus != null) _onStatus("Khám phá: bỏ qua bước mở app " + step.Id + " (app đã mở/focus theo đường dẫn).");
                        continue;
                    }
                    if (_onStatus != null) _onStatus("Khám phá: chờ " + step.DelayMs + "ms trước bước " + (i + 1) + "/" + flow.Steps.Count);
                    WaitWithStop(step.DelayMs);
                    int clickX, clickY;
                    GuardBeforeStep(flow, step, i, prep, "explore", out clickX, out clickY);

                    if (step.VisionNeeded)
                    {
                        string path = Path.Combine(AppPaths.ScreenshotDir,
                            "explore-step" + step.Id + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".png");
                        FlowLogger.Shared.Log("hand", "hand.explore.screenshot", "start", new Dictionary<string, object>
                        {
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "description", step.Description },
                            { "vision_prompt", step.VisionPrompt }
                        }, null, "step-" + step.Id);
                        ScreenCapture.CaptureToPng(path, "explore step " + step.Id);
                        int sw = ScreenCapture.PrimaryWidth, sh = ScreenCapture.PrimaryHeight;
                        var shot = new ExploreShot
                        {
                            StepIndex = i,
                            StepId = step.Id,
                            Path = path,
                            ScreenWidth = sw,
                            ScreenHeight = sh,
                            CapturedAt = DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz"),
                            Description = step.Description,
                            VisionPrompt = step.VisionPrompt
                        };
                        explore.Shots.Add(shot);
                        DataStore.Save(AppPaths.ExploreFile, explore);
                        if (_onScreenshot != null)
                            _onScreenshot(path, "Khám phá — bước " + step.Id + ": " + (step.Description ?? ""));
                        if (_onStatus != null) _onStatus("Khám phá: đã chụp ảnh bước " + step.Id);
                        WaitWithStop(350);
                    }

                    CheckStop();
                    if (_onStatus != null) _onStatus("Khám phá: thực hiện bước " + (i + 1) + "/" + flow.Steps.Count + " — " + step.Description);
                    ExecuteBasicStep(step, clickX, clickY);
                    FlowLogger.Shared.Log("hand", "hand.explore.step", "ok", new Dictionary<string, object>
                    {
                        { "step_index", i },
                        { "step_id", step.Id },
                        { "kind", step.Kind },
                        { "click_count", step.Kind == "click" ? ClickCountOf(step) : 1 },
                        { "x", clickX },
                        { "y", clickY },
                        { "recorded_x", step.X },
                        { "recorded_y", step.Y },
                        { "relative_x", step.RelX },
                        { "relative_y", step.RelY },
                        { "key", step.Key },
                        { "vision_needed", step.VisionNeeded },
                        { "description", step.Description },
                        { "delay_ms", step.DelayMs }
                    }, null, "step-" + step.Id);
                }

                DataStore.Save(AppPaths.ExploreFile, explore);
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("hand", "hand.explore.done", "ok", new Dictionary<string, object>
                {
                    { "shots_count", explore.Shots.Count },
                    { "steps_count", flow.Steps.Count }
                }, null, null, ms);
                return explore;
            }
            catch (OperationCanceledException)
            {
                FlowLogger.Shared.Log("hand", "hand.stop", "ok", new Dictionary<string, object>
                {
                    { "reason", "emergency_stop" },
                    { "stage", "explore" }
                });
                throw;
            }
            catch (Exception ex)
            {
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("hand", "hand.explore.start", "error", null, null, null, ms,
                    FlowLogger.MakeError("explore_failed", ex.Message, "FlowRunner.RunExploreAsync", false, null));
                throw;
            }
        }

        private string ResolveVisionTarget(FlowData flow, CommandPlan plan, FlowStep step, int stepIndex, string command)
        {
            if (plan != null && plan.VisionTargets != null)
            {
                string v;
                if (plan.VisionTargets.TryGetValue(stepIndex.ToString(), out v) && !string.IsNullOrWhiteSpace(v)) return v;
                if (plan.VisionTargets.TryGetValue(step.Id.ToString(), out v) && !string.IsNullOrWhiteSpace(v)) return v;
            }
            var parts = new List<string>();
            if (!string.IsNullOrEmpty(command)) parts.Add(command);
            if (!string.IsNullOrEmpty(step.Description)) parts.Add(step.Description);
            if (!string.IsNullOrEmpty(step.VisualDescription)) parts.Add(step.VisualDescription);
            if (!string.IsNullOrEmpty(step.TargetHint)) parts.Add(step.TargetHint);
            if (!string.IsNullOrEmpty(step.VisionPrompt)) parts.Add(step.VisionPrompt);
            return string.Join(" | ", parts);
        }

        private static string ExtractDigits(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var sb = new System.Text.StringBuilder();
            foreach (char c in s) if (char.IsDigit(c)) sb.Append(c);
            return sb.ToString();
        }

        /// <summary>
        /// TASK-01-ONLY: sau khi bước vision mở cửa sổ mới (vd Tìm Hàng Chi Tiết), chụp ảnh cửa sổ foreground hiện tại,
        /// nhờ LLM vision đọc bảng kiểm kê và trả lời câu hỏi; kiểm tra mã hàng trong ảnh có khớp tham số không.
        /// Task #02+ cần analyzer/observer theo task (xem TASKS.md).
        /// </summary>
        private async Task<DetailAnalysis> ObserveAndAnalyzeDetailAsync(FlowData flow, CommandPlan plan, string command, FlowStep step, int stepIndex)
        {
            WindowInfo fg = WindowProbe.Foreground();
            if (fg == null || fg.Width <= 0 || fg.Height <= 0)
                throw new InvalidOperationException("Không có cửa sổ foreground để chụp phân tích chi tiết.");
            string title = string.IsNullOrEmpty(fg.RootTitle) ? fg.Title : fg.RootTitle;
            string path = Path.Combine(AppPaths.ScreenshotDir,
                "command-detail-step" + step.Id + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".png");
            ScreenCapture.CaptureRegionToPng(path, fg.Left, fg.Top, fg.Width, fg.Height, "command detail step " + step.Id);
            FlowLogger.Shared.Log("hand", "hand.command.observe", "ok", new Dictionary<string, object>
            {
                { "step_index", stepIndex },
                { "step_id", step.Id },
                { "window", fg.ToLog() },
                { "screenshot", path }
            }, null, "step-" + step.Id);
            if (_onScreenshot != null) _onScreenshot(path, "Chi tiết — " + title);
            if (_onStatus != null) _onStatus("Lệnh: đã chụp cửa sổ '" + title + "', đang đọc và phân tích...");

            string q = plan != null && !string.IsNullOrWhiteSpace(plan.DetailQuestion) ? plan.DetailQuestion : command;
            string context = "flow=" + flow.Name + "; command=" + command +
                             "; summary=" + (plan != null ? plan.Summary : "") +
                             "; step=" + step.Id + " (" + (step.Description ?? "") + "); window_title=" + fg.Title;
            int jw, jh;
            byte[] jpeg = ScreenCapture.MakeJpegForLlm(path, 1600, out jw, out jh);
            FlowLogger.Shared.Log("brain", "brain.analyze.detail.start", "start", new Dictionary<string, object>
            {
                { "step_index", stepIndex },
                { "step_id", step.Id },
                { "window_title", title },
                { "question", q },
                { "screenshot", path },
                { "jpeg_width", jw },
                { "jpeg_height", jh }
            }, null, "step-" + step.Id);
            DetailAnalysis da = await _llm.AnalyzeDetailImageAsync(jpeg, q, context).ConfigureAwait(false);
            da.Question = q;
            da.WindowTitle = title;
            da.ScreenshotPath = path;
            FlowLogger.Shared.Log("brain", "brain.analyze.detail.ok", "ok", new Dictionary<string, object>
            {
                { "step_index", stepIndex },
                { "step_id", step.Id },
                { "answer", da.Answer },
                { "ma_hang", da.MaHang },
                { "tong_dong", da.TongDong },
                { "tong_kus", da.TongKus }
            }, null, "step-" + step.Id);

            // Đối chiếu mã hàng LLM đọc được từ ảnh chi tiết với tham số lệnh: tránh trả lời cho dòng click nhầm.
            string gotDigits = ExtractDigits(da.MaHang);
            string expected = null;
            if (plan != null && plan.Parameters != null)
            {
                foreach (var kv in plan.Parameters)
                {
                    if (string.IsNullOrWhiteSpace(kv.Value)) continue;
                    string d = ExtractDigits(kv.Value);
                    if (expected == null) expected = kv.Value;
                    if (!string.IsNullOrEmpty(gotDigits) && d.Length == gotDigits.Length) { expected = kv.Value; break; }
                }
            }
            string expDigits = ExtractDigits(expected);
            if (!string.IsNullOrEmpty(expDigits) && !string.IsNullOrEmpty(gotDigits) && gotDigits != expDigits)
            {
                string msg = "Chi tiết mở sai mã hàng: mong đợi " + expected + " nhưng ảnh chi tiết là " + da.MaHang + ". Dừng để không trả lời sai.";
                FlowLogger.Shared.Log("hand", "hand.command.observe", "error", new Dictionary<string, object>
                {
                    { "step_index", stepIndex },
                    { "step_id", step.Id },
                    { "expected_ma_hang", expected },
                    { "got_ma_hang", da.MaHang },
                    { "screenshot", path }
                }, null, "step-" + step.Id, null,
                    FlowLogger.MakeError("detail_code_mismatch", msg, "FlowRunner.ObserveAndAnalyzeDetailAsync", false, null));
                if (_onStatus != null) _onStatus(msg);
                throw new InvalidOperationException(msg);
            }

            string answerText = string.IsNullOrWhiteSpace(da.Answer) ? (da.RawJson ?? "") : da.Answer;
            if (_onAnswer != null) _onAnswer("Kết quả đọc cửa sổ '" + title + "' — " + answerText);
            if (_onStatus != null) _onStatus("Đã phân tích chi tiết: " + answerText);
            return da;
        }

        public async Task RunCommandAsync(FlowData flow, CommandPlan plan, string command)
        {
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            FlowLogger.Shared.Log("hand", "hand.command.start", "start", new Dictionary<string, object>
            {
                { "flow_name", flow.Name },
                { "summary", plan != null ? plan.Summary : null },
                { "parameter_names", plan != null ? new List<string>(plan.Parameters.Keys) : new List<string>() },
                { "vision_target_keys", plan != null ? new List<string>(plan.VisionTargets.Keys) : new List<string>() },
                { "target_app", flow.TargetApp != null ? new Dictionary<string, object>
                    { { "name", flow.TargetApp.Name }, { "exe_path", flow.TargetApp.ExePath }, { "window_title", flow.TargetApp.WindowTitle } } : null }
            });
            DetailAnalysis detailAnalysis = null;
            bool pendingDetailAnalysis = false;
            bool analyzeDetail = plan != null && plan.AnalyzeDetail;
            try
            {
                ReplayPrep prep = PrepareReplay(flow, "command");
                for (int i = 0; i < flow.Steps.Count; i++)
                {
                    CheckStop();
                    FlowStep step = flow.Steps[i];
                    if (i < prep.SkipDesktopSteps)
                    {
                        FlowLogger.Shared.Log("hand", "hand.replay.step_skip", "skip", new Dictionary<string, object>
                        {
                            { "stage", "command" },
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "description", step.Description },
                            { "reason", "app_already_open_or_launched_by_path" }
                        }, null, "step-" + step.Id);
                        if (_onStatus != null) _onStatus("Lệnh: bỏ qua bước mở app " + step.Id + " (app đã mở/focus theo đường dẫn).");
                        continue;
                    }
                    WaitWithStop(step.DelayMs);
                    int clickX, clickY;
                    GuardBeforeStep(flow, step, i, prep, "command", out clickX, out clickY);

                    // TASK-01-ONLY: sau bước vision mở cửa sổ chi tiết, trước khi bước kế tiếp đóng nó, chụp ảnh cửa sổ
                    // hiện tại và nhờ LLM đọc bảng để trả lời câu hỏi (vd kiểm kê lần nào, tổng bao nhiêu kus).
                    // Task #02+ cần cấu hình observer/analyzer riêng (xem TASKS.md).
                    if (pendingDetailAnalysis && analyzeDetail)
                    {
                        pendingDetailAnalysis = false;
                        detailAnalysis = await ObserveAndAnalyzeDetailAsync(flow, plan, command, step, i).ConfigureAwait(false);
                    }

                    if (step.Kind == "click" && step.VisionNeeded)
                    {
                        WaitWithStop(250);
                        string path = Path.Combine(AppPaths.ScreenshotDir,
                            "command-step" + step.Id + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".png");
                        WindowInfo fgBefore = WindowProbe.Foreground();
                        ScreenCapture.CaptureToPng(path, "command step " + step.Id);
                        if (_onScreenshot != null)
                            _onScreenshot(path, "Lệnh mới — bước " + step.Id + ": " + (step.Description ?? ""));
                        if (_onStatus != null) _onStatus("Lệnh: chụp ảnh bước " + step.Id + " và tìm mục tiêu...");

                        string target = ResolveVisionTarget(flow, plan, step, i, command);
                        string context = "flow=" + flow.Name + "; buoc=" + step.Id + "; mo_ta=" + (step.Description ?? "") +
                                         "; mo_ta_anh=" + (step.VisualDescription ?? "") + "; goi_y=" + (step.TargetHint ?? "") +
                                         "; anchor=" + string.Join(", ", step.VisualAnchors ?? new List<string>());
                        int sx = -1, sy = -1;
                        string locateMethod = null;
                        object visionConfidence = null;
                        string seenText = null;

                        // TASK-01-ONLY: ưu tiên dòng đang được app tự select (highlight xanh, vd sau khi Enter tìm mã hàng):
                        // double-click đúng dòng, tránh LLM vision trả toạ độ lệch vài dòng.
                        // Task #02+ sẽ dùng locator strategy khác (xem TASKS.md).
                        if (step.ClickCount >= 2 && fgBefore != null && fgBefore.Width > 0 && fgBefore.Height > 0)
                        {
                            try
                            {
                                using (Bitmap bmp = ScreenCapture.LoadCopy(path))
                                {
                                    Rectangle rowRect;
                                    Rectangle searchRect = new Rectangle(fgBefore.Left, fgBefore.Top, fgBefore.Width, fgBefore.Height);
                                    if (RowLocator.TryFindSelectedRow(bmp, searchRect, out rowRect))
                                    {
                                        sx = rowRect.Left + rowRect.Width / 2;
                                        sy = rowRect.Top + rowRect.Height / 2;
                                        locateMethod = "selected_row_highlight";
                                        FlowLogger.Shared.Log("hand", "hand.command.row_locate", "ok", new Dictionary<string, object>
                                        {
                                            { "step_index", i },
                                            { "step_id", step.Id },
                                            { "method", locateMethod },
                                            { "window", fgBefore.ToLog() },
                                            { "row_rect", new Dictionary<string, object>
                                                {
                                                    { "left", rowRect.Left }, { "top", rowRect.Top },
                                                    { "width", rowRect.Width }, { "height", rowRect.Height }
                                                }
                                            },
                                            { "clicked_screen", new List<int> { sx, sy } }
                                        }, null, "step-" + step.Id);
                                    }
                                }
                            }
                            catch (Exception ex)
                            {
                                FlowLogger.Shared.Log("hand", "hand.command.row_locate", "warn", new Dictionary<string, object>
                                {
                                    { "step_index", i }, { "step_id", step.Id }, { "reason", "locator_error" },
                                    { "message", ex.Message }
                                }, null, "step-" + step.Id);
                            }
                        }

                        if (sx < 0)
                        {
                            // Fallback: nhờ LLM vision tìm toạ độ (kém chính xác hơn trên bảng dày).
                            locateMethod = "vision_llm";
                            int jw, jh;
                            byte[] jpeg = ScreenCapture.MakeJpegForLlm(path, 1280, out jw, out jh);
                            FlowLogger.Shared.Log("hand", "hand.command.vision_locate", "start", new Dictionary<string, object>
                            {
                                { "step_index", i },
                                { "step_id", step.Id },
                                { "target", target },
                                { "screenshot", path },
                                { "jpeg_width", jw },
                                { "jpeg_height", jh }
                            }, null, "step-" + step.Id);

                            ViResult vi = await _llm.LocateTargetAsync(jpeg, target, context).ConfigureAwait(false);
                            FlowLogger.Shared.Log("hand", "hand.command.vision_locate", "ok", new Dictionary<string, object>
                            {
                                { "step_index", i },
                                { "step_id", step.Id },
                                { "found", vi.Found },
                                { "x_norm", vi.XNorm },
                                { "y_norm", vi.YNorm },
                                { "confidence", vi.Confidence },
                                { "seen_text", vi.SeenText }
                            }, null, "step-" + step.Id);
                            if (!vi.Found || vi.XNorm < 0 || vi.XNorm > 1 || vi.YNorm < 0 || vi.YNorm > 1)
                                throw new InvalidOperationException("Vision không tìm thấy mục tiêu: " + target);

                            int sw = ScreenCapture.PrimaryWidth, sh = ScreenCapture.PrimaryHeight;
                            sx = Math.Min(sw - 1, Math.Max(0, (int)Math.Floor(vi.XNorm * sw)));
                            sy = Math.Min(sh - 1, Math.Max(0, (int)Math.Floor(vi.YNorm * sh)));
                            visionConfidence = vi.Confidence;
                            seenText = vi.SeenText;
                        }

                        GuardVisionPoint(step, i, sx, sy, prep);
                        InputSender.Click(sx, sy, step.Button ?? "left", ClickCountOf(step));
                        FlowLogger.Shared.Log("hand", "hand.command.step", "ok", new Dictionary<string, object>
                        {
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "kind", "vision_click" },
                            { "locator", locateMethod },
                            { "click_count", ClickCountOf(step) },
                            { "target", target },
                            { "clicked_screen", new List<int> { sx, sy } },
                            { "vision_confidence", visionConfidence },
                            { "seen_text", seenText },
                            { "description", step.Description }
                        }, null, "step-" + step.Id);

                        if (analyzeDetail) pendingDetailAnalysis = true;
                    }
                    else if (step.Kind == "click")
                    {
                        ValidateScreenPoint(clickX, clickY);
                        InputSender.Click(clickX, clickY, step.Button ?? "left", ClickCountOf(step));
                        FlowLogger.Shared.Log("hand", "hand.command.step", "ok", new Dictionary<string, object>
                        {
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "kind", "click" },
                            { "click_count", ClickCountOf(step) },
                            { "clicked_screen", new List<int> { clickX, clickY } },
                            { "recorded_screen", new List<int> { step.X, step.Y } },
                            { "relative_x", step.RelX },
                            { "relative_y", step.RelY },
                            { "description", step.Description }
                        }, null, "step-" + step.Id);
                    }
                    else if (step.Kind == "type_text")
                    {
                        string value = step.Text ?? "";
                        string source = "recorded_text";
                        if (!string.IsNullOrEmpty(step.Param) && plan != null && plan.Parameters != null)
                        {
                            string newVal;
                            if (plan.Parameters.TryGetValue(step.Param, out newVal) && newVal != null)
                            {
                                value = newVal;
                                source = "param:" + step.Param;
                            }
                            else
                            {
                                FlowParameter fp = flow.Parameters.Find(p => string.Equals(p.Name, step.Param, StringComparison.OrdinalIgnoreCase));
                                if (fp != null && !string.IsNullOrEmpty(fp.Default)) { value = fp.Default; source = "param_default:" + step.Param; }
                            }
                        }
                        InputSender.TypeText(value);
                        FlowLogger.Shared.Log("hand", "hand.command.step", "ok", new Dictionary<string, object>
                        {
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "kind", "type_text" },
                            { "param", step.Param },
                            { "value_source", source },
                            { "value_length", value.Length },
                            { "value_hash", JsonUtil.ShortHash(value) },
                            { "description", step.Description }
                        }, null, "step-" + step.Id);
                    }
                    else if (step.Kind == "key")
                    {
                        InputSender.PressKey(step.Vk, step.Key, step.Modifiers);
                        FlowLogger.Shared.Log("hand", "hand.command.step", "ok", new Dictionary<string, object>
                        {
                            { "step_index", i },
                            { "step_id", step.Id },
                            { "kind", "key" },
                            { "key", step.Key },
                            { "modifiers", step.Modifiers },
                            { "description", step.Description }
                        }, null, "step-" + step.Id);
                    }
                    if (_onStatus != null) _onStatus("Lệnh: xong bước " + (i + 1) + "/" + flow.Steps.Count + " — " + step.Description);
                }

                if (pendingDetailAnalysis && analyzeDetail && flow.Steps.Count > 0)
                {
                    pendingDetailAnalysis = false;
                    WaitWithStop(1200);
                    FlowStep lastStep = flow.Steps[flow.Steps.Count - 1];
                    detailAnalysis = await ObserveAndAnalyzeDetailAsync(flow, plan, command, lastStep, flow.Steps.Count - 1).ConfigureAwait(false);
                }

                var detailLog = detailAnalysis != null ? new Dictionary<string, object>
                {
                    { "answer", detailAnalysis.Answer },
                    { "ma_hang", detailAnalysis.MaHang },
                    { "tong_dong", detailAnalysis.TongDong },
                    { "tong_kus", detailAnalysis.TongKus },
                    { "question", detailAnalysis.Question },
                    { "window_title", detailAnalysis.WindowTitle },
                    { "screenshot", detailAnalysis.ScreenshotPath }
                } : null;
                DataStore.Save(Path.Combine(AppPaths.FlowDir, "last-command-run.json"), new Dictionary<string, object>
                {
                    { "executed_at", DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz") },
                    { "flow_name", flow.Name },
                    { "command", command },
                    { "plan_summary", plan != null ? plan.Summary : null },
                    { "parameters", plan != null ? plan.Parameters : new Dictionary<string, string>() },
                    { "vision_targets", plan != null ? plan.VisionTargets : new Dictionary<string, string>() },
                    { "analyze_detail", detailAnalysis != null ? (object)detailLog : null }
                });
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("hand", "hand.command.done", "ok", new Dictionary<string, object>
                {
                    { "flow_name", flow.Name },
                    { "steps_count", flow.Steps.Count }
                }, null, null, ms);
            }
            catch (OperationCanceledException)
            {
                FlowLogger.Shared.Log("hand", "hand.stop", "ok", new Dictionary<string, object>
                {
                    { "reason", "emergency_stop" },
                    { "stage", "command" }
                });
                throw;
            }
            catch (Exception ex)
            {
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("hand", "hand.command.start", "error", null, null, null, ms,
                    FlowLogger.MakeError("command_failed", ex.Message, "FlowRunner.RunCommandAsync", false, null));
                throw;
            }
        }
    }
}
