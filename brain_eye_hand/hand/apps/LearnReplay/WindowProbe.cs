using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;

namespace LearnReplay
{
    public class WindowInfo
    {
        public IntPtr Hwnd { get; set; }
        public string Title { get; set; }
        public string ClassName { get; set; }
        public uint Pid { get; set; }
        public IntPtr RootHwnd { get; set; }
        public string RootTitle { get; set; }
        public string RootClassName { get; set; }
        public int Left { get; set; }
        public int Top { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public bool IsOwnProcess { get; set; }
        public string ProcessName { get; set; }
        public string ProcessPath { get; set; }

        public Dictionary<string, object> ToLog()
        {
            return new Dictionary<string, object>
            {
                { "hwnd", "0x" + Hwnd.ToInt64().ToString("X") },
                { "title", Title ?? "" },
                { "class", ClassName ?? "" },
                { "pid", (int)Pid },
                { "process_name", ProcessName ?? "" },
                { "process_path", ProcessPath ?? "" },
                { "own_process", IsOwnProcess },
                { "root_hwnd", "0x" + RootHwnd.ToInt64().ToString("X") },
                { "root_title", RootTitle ?? "" },
                { "root_class", RootClassName ?? "" },
                { "left", Left },
                { "top", Top },
                { "width", Width },
                { "height", Height }
            };
        }
    }

    /// <summary>Đọc cửa sổ foreground + cửa sổ tại điểm click để guard replay khỏi click sai chỗ.</summary>
    public static class WindowProbe
    {
        private static uint OwnPid()
        {
            return (uint)Process.GetCurrentProcess().Id;
        }

        public static WindowInfo FromHwnd(IntPtr hwnd)
        {
            var info = new WindowInfo { Hwnd = hwnd, Title = "", ClassName = "", RootHwnd = IntPtr.Zero, RootTitle = "", RootClassName = "" };
            if (hwnd == IntPtr.Zero) return info;
            try
            {
                int len = NativeMethods.GetWindowTextLength(hwnd);
                if (len > 0)
                {
                    var sb = new StringBuilder(len + 2);
                    NativeMethods.GetWindowText(hwnd, sb, sb.Capacity);
                    info.Title = sb.ToString();
                }
                var cls = new StringBuilder(256);
                NativeMethods.GetClassName(hwnd, cls, cls.Capacity);
                info.ClassName = cls.ToString();
                uint pid;
                NativeMethods.GetWindowThreadProcessId(hwnd, out pid);
                info.Pid = pid;
                info.IsOwnProcess = pid == OwnPid();
                info.ProcessPath = GetProcessPath(pid);
                info.ProcessName = string.IsNullOrEmpty(info.ProcessPath) ? null : System.IO.Path.GetFileName(info.ProcessPath);
                NativeMethods.RECT rc;
                if (NativeMethods.GetWindowRect(hwnd, out rc))
                {
                    info.Left = rc.Left;
                    info.Top = rc.Top;
                    info.Width = rc.Right - rc.Left;
                    info.Height = rc.Bottom - rc.Top;
                }
                IntPtr root = NativeMethods.GetAncestor(hwnd, NativeMethods.GA_ROOT);
                if (root == IntPtr.Zero) root = hwnd;
                info.RootHwnd = root;
                if (root != hwnd)
                {
                    int rlen = NativeMethods.GetWindowTextLength(root);
                    if (rlen > 0)
                    {
                        var rsb = new StringBuilder(rlen + 2);
                        NativeMethods.GetWindowText(root, rsb, rsb.Capacity);
                        info.RootTitle = rsb.ToString();
                    }
                    var rcls = new StringBuilder(256);
                    NativeMethods.GetClassName(root, rcls, rcls.Capacity);
                    info.RootClassName = rcls.ToString();
                }
                else
                {
                    info.RootTitle = info.Title;
                    info.RootClassName = info.ClassName;
                }
            }
            catch { }
            return info;
        }

        public static WindowInfo Foreground()
        {
            try { return FromHwnd(NativeMethods.GetForegroundWindow()); }
            catch { return new WindowInfo { Title = "", ClassName = "", RootTitle = "", RootClassName = "" }; }
        }

        public static WindowInfo AtPoint(int x, int y)
        {
            try
            {
                var pt = new NativeMethods.POINT { X = x, Y = y };
                IntPtr hwnd = NativeMethods.WindowFromPoint(pt);
                return FromHwnd(hwnd);
            }
            catch { return new WindowInfo { Title = "", ClassName = "", RootTitle = "", RootClassName = "" }; }
        }

        public static WindowInfo FindVisibleWindowByTitlePrefix(string prefix)
        {
            if (string.IsNullOrWhiteSpace(prefix)) return null;
            WindowInfo found = null;
            try
            {
                NativeMethods.EnumWindows((hWnd, lParam) =>
                {
                    if (found != null) return false;
                    if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                    int len = NativeMethods.GetWindowTextLength(hWnd);
                    if (len <= 0) return true;
                    var sb = new StringBuilder(len + 2);
                    NativeMethods.GetWindowText(hWnd, sb, sb.Capacity);
                    string title = sb.ToString();
                    if (title.IndexOf(prefix, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        found = FromHwnd(hWnd);
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
            }
            catch { }
            return found;
        }

        public static string GetProcessPath(uint pid)
        {
            if (pid == 0) return null;
            IntPtr h = IntPtr.Zero;
            try
            {
                h = NativeMethods.OpenProcess(NativeMethods.PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                if (h != IntPtr.Zero)
                {
                    var sb = new StringBuilder(1024);
                    uint size = (uint)sb.Capacity;
                    if (NativeMethods.QueryFullProcessImageName(h, 0, sb, ref size))
                        return sb.ToString();
                }
            }
            catch { }
            finally
            {
                if (h != IntPtr.Zero) NativeMethods.CloseHandle(h);
            }
            try
            {
                Process p = Process.GetProcessById((int)pid);
                return p.MainModule != null ? p.MainModule.FileName : null;
            }
            catch { }
            return null;
        }

        public static bool Activate(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return false;
            try
            {
                if (NativeMethods.IsIconic(hwnd)) NativeMethods.ShowWindow(hwnd, NativeMethods.SW_RESTORE);
                else NativeMethods.ShowWindow(hwnd, NativeMethods.SW_SHOW);
                NativeMethods.BringWindowToTop(hwnd);
                return NativeMethods.SetForegroundWindow(hwnd);
            }
            catch { return false; }
        }

        private static bool MatchesExpectedTitle(WindowInfo w, string expectedTitle, string appPrefix)
        {
            if (string.IsNullOrWhiteSpace(expectedTitle)) return true;
            string title = !string.IsNullOrEmpty(w.RootTitle) ? w.RootTitle : w.Title;
            return ReplayLogic.TitleMatches(expectedTitle, title, appPrefix)
                || ReplayLogic.TitleMatches(expectedTitle, w.Title, appPrefix);
        }

        private static bool MatchesProcessPathOrName(WindowInfo w, string processPath, string processName)
        {
            if (!string.IsNullOrEmpty(processPath) && !string.IsNullOrEmpty(w.ProcessPath))
                return string.Equals(processPath, w.ProcessPath, StringComparison.OrdinalIgnoreCase);
            if (!string.IsNullOrEmpty(processName) && !string.IsNullOrEmpty(w.ProcessName))
                return string.Equals(processName, w.ProcessName, StringComparison.OrdinalIgnoreCase);
            return true;
        }

        public static bool MatchesStepWindow(WindowInfo w, FlowStep step, string appPrefix)
        {
            if (w == null || step == null) return false;
            // BẮT BUỘC khớp title trước: cùng exe có thể có cửa sổ phụ (vd "Đăng nhập") không phải cửa sổ đã học.
            if (!MatchesExpectedTitle(w, step.WindowTitle, appPrefix)) return false;
            return MatchesProcessPathOrName(w, step.ProcessPath, step.ProcessName);
        }

        public static bool MatchesTarget(WindowInfo w, TargetAppInfo target, string appPrefix)
        {
            if (w == null || target == null) return false;
            if (!MatchesExpectedTitle(w, target.WindowTitle, appPrefix)) return false;
            return MatchesProcessPathOrName(w, target.ExePath, target.Name);
        }

        public static bool MatchesTargetProcess(WindowInfo w, TargetAppInfo target)
        {
            if (w == null || target == null) return false;
            if (!string.IsNullOrEmpty(target.ExePath) && !string.IsNullOrEmpty(w.ProcessPath))
                return string.Equals(target.ExePath, w.ProcessPath, StringComparison.OrdinalIgnoreCase);
            if (!string.IsNullOrEmpty(target.Name) && !string.IsNullOrEmpty(w.ProcessName))
                return string.Equals(target.Name, w.ProcessName, StringComparison.OrdinalIgnoreCase);
            return false;
        }

        public static List<WindowInfo> FindVisibleWindowsForTargetProcess(TargetAppInfo target)
        {
            var result = new List<WindowInfo>();
            if (target == null) return result;
            try
            {
                NativeMethods.EnumWindows((hWnd, lParam) =>
                {
                    if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                    WindowInfo w = FromHwnd(hWnd);
                    if (MatchesTargetProcess(w, target)) result.Add(w);
                    return true;
                }, IntPtr.Zero);
            }
            catch { }
            return result;
        }

        public static WindowInfo FindVisibleWindowForTarget(TargetAppInfo target, string appPrefix)
        {
            if (target == null) return null;
            WindowInfo found = null;
            try
            {
                NativeMethods.EnumWindows((hWnd, lParam) =>
                {
                    if (found != null) return false;
                    if (!NativeMethods.IsWindowVisible(hWnd)) return true;
                    WindowInfo w = FromHwnd(hWnd);
                    if (MatchesTarget(w, target, appPrefix))
                    {
                        found = w;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
            }
            catch { }
            return found;
        }
    }
}
