using System;
using System.Collections.Generic;
using System.IO;

namespace LearnReplay
{
    /// <summary>Logic thuần cho guard replay: nhận diện bước desktop/launch, prefix app, so khớp title.</summary>
    public static class ReplayLogic
    {
        public static bool IsDesktopTitle(string title)
        {
            if (string.IsNullOrWhiteSpace(title)) return true;
            string t = title.Trim();
            return t.Equals("Program Manager", StringComparison.OrdinalIgnoreCase)
                || t.Equals("Desktop", StringComparison.OrdinalIgnoreCase)
                || t.Equals("Chương trình quản lý", StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsDesktopClass(string cls)
        {
            if (string.IsNullOrEmpty(cls)) return false;
            return cls.Equals("Progman", StringComparison.OrdinalIgnoreCase)
                || cls.Equals("WorkerW", StringComparison.OrdinalIgnoreCase)
                || cls.Equals("SysListView32", StringComparison.OrdinalIgnoreCase)
                || cls.Equals("SHELLDLL_DefView", StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsDesktopWindow(WindowInfo w)
        {
            if (w == null) return false;
            return IsDesktopClass(w.ClassName) || IsDesktopClass(w.RootClassName) || IsDesktopTitle(w.RootTitle);
        }

        /// <summary>Số bước click liên tiếp đầu flow rơi vào desktop (dùng để launch app).</summary>
        public static int LeadingDesktopClickCount(FlowData flow)
        {
            int count = 0;
            if (flow == null || flow.Steps == null) return 0;
            foreach (FlowStep s in flow.Steps)
            {
                if (s.Kind == "click" && IsDesktopTitle(s.WindowTitle)) count++;
                else break;
            }
            return count;
        }

        /// <summary>Prefix title của app đích từ các bước không phải desktop (cắt phần " | user...").</summary>
        public static string AppTitlePrefix(FlowData flow)
        {
            if (flow == null || flow.Steps == null) return null;
            var titles = new List<string>();
            foreach (FlowStep s in flow.Steps)
            {
                if (!string.IsNullOrWhiteSpace(s.WindowTitle) && !IsDesktopTitle(s.WindowTitle))
                    titles.Add(s.WindowTitle.Trim());
            }
            if (titles.Count == 0) return null;
            string prefix = titles[0];
            for (int i = 1; i < titles.Count; i++)
            {
                string t = titles[i];
                int n = Math.Min(prefix.Length, t.Length);
                int j = 0;
                while (j < n && prefix[j] == t[j]) j++;
                prefix = prefix.Substring(0, j);
                if (prefix.Length == 0) break;
            }
            int bar = prefix.IndexOf(" | ", StringComparison.Ordinal);
            if (bar > 0) prefix = prefix.Substring(0, bar);
            prefix = prefix.Trim().TrimEnd('|', '-', ':', ' ');
            return prefix.Length >= 3 ? prefix : null;
        }

        /// <summary>
        /// Tính điểm click thật khi replay: bước click trên cửa sổ app dùng offset tương đối theo rect cửa sổ hiện tại
        /// (cửa sổ có thể mở ở vị trí khác lúc học — AutoTask G16); desktop/step cũ không có offset thì dùng toạ độ tuyệt đối.
        /// </summary>
        public static void ResolveClickPoint(FlowStep step, WindowInfo foreground, out int x, out int y, out bool usedWindowOffset)
        {
            usedWindowOffset = false;
            if (step == null) { x = 0; y = 0; return; }
            if (step.Kind == "click" && !IsDesktopTitle(step.WindowTitle) && step.HasWindowOffset &&
                foreground != null && foreground.Width > 0 && foreground.Height > 0)
            {
                x = foreground.Left + step.RelX;
                y = foreground.Top + step.RelY;
                usedWindowOffset = true;
                return;
            }
            x = step.X;
            y = step.Y;
        }

        /// <summary>
        /// Có được nhập/thực hiện lệnh mới không: chỉ cần flow đã phân tích log (vision lúc chạy lệnh tự chụp ảnh mới),
        /// không bắt buộc phải phân tích ảnh Khám phá trước.
        /// </summary>
        public static bool CanRunCommand(FlowData flow, bool busy, bool recording)
        {
            if (busy || recording) return false;
            if (flow == null || !flow.LogAnalyzed) return false;
            if (flow.Steps == null || flow.Steps.Count == 0) return false;
            return true;
        }

        public static bool TitleMatches(string expected, string actual, string appPrefix)
        {
            if (string.IsNullOrWhiteSpace(expected)) return true;
            if (string.IsNullOrWhiteSpace(actual)) return false;
            if (string.Equals(expected.Trim(), actual.Trim(), StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(appPrefix) && appPrefix.Length >= 3)
            {
                if (expected.IndexOf(appPrefix, StringComparison.OrdinalIgnoreCase) >= 0 &&
                    actual.IndexOf(appPrefix, StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            }
            return false;
        }

        public static TargetAppInfo DetectTargetAppFromActions(IList<LearnAction> actions)
        {
            if (actions == null) return null;
            var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var samples = new Dictionary<string, LearnAction>(StringComparer.OrdinalIgnoreCase);
            foreach (LearnAction a in actions)
            {
                if (a == null || string.IsNullOrWhiteSpace(a.ProcessPath)) continue;
                if (IsDesktopTitle(a.WindowTitle)) continue;
                string k = a.ProcessPath;
                int c;
                counts.TryGetValue(k, out c);
                counts[k] = c + 1;
                if (!samples.ContainsKey(k)) samples[k] = a;
            }
            string best = null;
            int bestCount = -1;
            foreach (var kv in counts)
                if (kv.Value > bestCount) { bestCount = kv.Value; best = kv.Key; }
            if (best == null) return null;
            LearnAction s = samples[best];
            return new TargetAppInfo
            {
                Name = !string.IsNullOrEmpty(s.ProcessName) ? s.ProcessName : Path.GetFileName(best),
                ExePath = best,
                WindowTitle = s.WindowTitle,
                WindowClass = s.WindowClass
            };
        }

        public static TargetAppInfo DetectTargetAppFromSteps(IList<FlowStep> steps, string titlePrefix)
        {
            if (steps == null) return null;
            var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var samples = new Dictionary<string, FlowStep>(StringComparer.OrdinalIgnoreCase);
            foreach (FlowStep s in steps)
            {
                if (s == null || string.IsNullOrWhiteSpace(s.ProcessPath)) continue;
                if (IsDesktopTitle(s.WindowTitle)) continue;
                string k = s.ProcessPath;
                int c;
                counts.TryGetValue(k, out c);
                counts[k] = c + 1;
                if (!samples.ContainsKey(k)) samples[k] = s;
            }
            string best = null;
            int bestCount = -1;
            foreach (var kv in counts)
                if (kv.Value > bestCount) { bestCount = kv.Value; best = kv.Key; }
            if (best == null) return null;
            FlowStep sample = samples[best];
            return new TargetAppInfo
            {
                Name = !string.IsNullOrEmpty(sample.ProcessName) ? sample.ProcessName : Path.GetFileName(best),
                ExePath = best,
                WindowTitle = !string.IsNullOrEmpty(titlePrefix) ? titlePrefix : sample.WindowTitle,
                WindowClass = sample.WindowClass
            };
        }
    }
}
