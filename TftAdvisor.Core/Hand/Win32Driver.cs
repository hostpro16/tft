// Win32 driver for the hand layer (P/Invoke user32.dll). NO decision logic, NO capture.
// Rules from brain_eye_hand GOTCHA:
// - SetCursorPos for positioning; mouse_event only for button down/up/wheel (never MOVE|ABSOLUTE).
// - PerMonitorV2 DPI awareness; client coordinates are physical pixels.
// - Never logs raw pixel trails; caller logs summarized gesture events.
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace TftAdvisor.Core.Hand;

public sealed class ForegroundInfo
{
    public string Title { get; set; } = "";
    public long Pid { get; set; }
    public IntPtr Hwnd { get; set; }
    public bool IsGame { get; set; }
}

public sealed class WindowInfo
{
    public long Left { get; set; }
    public long Top { get; set; }
    public long Width { get; set; }
    public long Height { get; set; }

    public JsonObject ToJson() => new()
    {
        ["left"] = Left, ["top"] = Top, ["width"] = Width, ["height"] = Height,
    };
}

public sealed class GameGeometry
{
    public bool Found { get; set; }
    public IntPtr Hwnd { get; set; }
    public string HwndStr { get; set; } = "";
    public string Title { get; set; } = "";
    public long Pid { get; set; }
    public ForegroundInfo Foreground { get; set; }
    public ClientRect Client { get; set; }
    public WindowInfo Window { get; set; }

    /// <summary>Snapshot JSON mirroring the Node gameGeometry shape.</summary>
    public JsonObject ToJson()
    {
        if (!Found)
        {
            return new JsonObject
            {
                ["found"] = false,
                ["foreground"] = new JsonObject
                {
                    ["title"] = Foreground?.Title ?? "",
                    ["pid"] = Foreground?.Pid ?? 0,
                },
                ["client"] = null,
                ["window"] = null,
            };
        }
        return new JsonObject
        {
            ["found"] = true,
            ["hwnd"] = HwndStr,
            ["hwndStr"] = HwndStr,
            ["title"] = Title,
            ["pid"] = Pid,
            ["foreground"] = new JsonObject
            {
                ["title"] = Foreground?.Title ?? "",
                ["pid"] = Foreground?.Pid ?? 0,
                ["hwnd"] = Foreground != null ? (Foreground.Hwnd == IntPtr.Zero ? null : HwndToString(Foreground.Hwnd)) : null,
                ["isGame"] = Foreground?.IsGame ?? false,
            },
            ["client"] = Client?.ToJson(),
            ["window"] = Window?.ToJson(),
        };
    }

    private static string HwndToString(IntPtr h) => h.ToInt64().ToString();
}

public readonly struct CursorPoint
{
    public int X { get; }
    public int Y { get; }

    public CursorPoint(int x, int y) { X = x; Y = y; }

    public JsonObject ToJson() => new() { ["x"] = X, ["y"] = Y };
}

/// <summary>Injectable driver contract (tests use a fake; production uses Win32Driver).</summary>
public interface IWin32Driver
{
    bool EnsureDpiAware();
    Task Delay(double ms);
    GameGeometry GameGeometry(Regex gameRe);
    CursorPoint CursorPos();
    void MoveCursor(double x, double y);
    void MouseDown(string button);
    void MouseUp(string button);
    void Wheel(double delta);
    void KeyDown(int vk);
    void KeyUp(int vk);
    int KeyToVK(string key);
    bool IsLeftButtonDown();
    bool IsRightButtonDown();
}

public sealed class Win32Driver : IWin32Driver
{
    private const uint LEFTDOWN = 0x0002, LEFTUP = 0x0004, RIGHTDOWN = 0x0008, RIGHTUP = 0x0010, WHEEL = 0x0800, KEYUP = 0x0002;
    private static readonly Regex OwnTitleRe = new(@"quân sư|quan su", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Dictionary<string, int> KeyVk = BuildKeyMap();

    private static bool IsWin => OperatingSystem.IsWindows();
    private static bool _dpiSet;
    private static readonly object DpiLock = new();

    private static Dictionary<string, int> BuildKeyMap()
    {
        var map = new Dictionary<string, int>(StringComparer.Ordinal)
        {
            ["space"] = 0x20, ["escape"] = 0x1b, ["esc"] = 0x1b, ["enter"] = 0x0d, ["return"] = 0x0d,
            ["tab"] = 0x09, ["backspace"] = 0x08, ["delete"] = 0x2e,
            ["left"] = 0x25, ["up"] = 0x26, ["right"] = 0x27, ["down"] = 0x28,
            ["home"] = 0x24, ["end"] = 0x23, ["pageup"] = 0x21, ["pagedown"] = 0x22,
            ["shift"] = 0x10, ["ctrl"] = 0x11, ["alt"] = 0x12,
        };
        for (int i = 0; i < 12; i++) map[$"f{i + 1}"] = 0x70 + i;
        for (int i = 0; i < 10; i++) map[$"{i}"] = 0x30 + i;
        for (int i = 0; i < 26; i++) map[((char)('a' + i)).ToString()] = 0x41 + i;
        return map;
    }

    public static bool Available => IsWin;

    public bool EnsureDpiAware()
    {
        if (!IsWin || _dpiSet) return _dpiSet;
        lock (DpiLock)
        {
            if (_dpiSet) return _dpiSet;
            _dpiSet = true;
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                var ok = SetProcessDpiAwarenessContext(new IntPtr(-4));
                if (!ok) SetProcessDPIAware();
            }
            catch
            {
                // best-effort (process may already have DPI awareness set)
            }
        }
        return _dpiSet;
    }

    public Task Delay(double ms) => Task.Delay((int)Math.Max(0, Js.Round(ms)));

    private static void RequireWindows()
    {
        if (!IsWin) throw new HandError("not_windows", "Hand chỉ hỗ trợ Windows");
    }

    private static string ReadTitle(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return "";
        var sb = new StringBuilder(512);
        var len = GetWindowTextW(hWnd, sb, 512);
        return len > 0 ? sb.ToString().Trim() : "";
    }

    private static long PidOf(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero) return 0;
        GetWindowThreadProcessId(hWnd, out var pid);
        return pid;
    }

    public ForegroundInfo Foreground()
    {
        if (!IsWin) return new ForegroundInfo { Hwnd = IntPtr.Zero, Title = "", Pid = 0 };
        var hWnd = GetForegroundWindow();
        return new ForegroundInfo { Hwnd = hWnd, Title = ReadTitle(hWnd), Pid = PidOf(hWnd) };
    }

    public List<(IntPtr Hwnd, string Title, long Pid)> ListWindows()
    {
        var output = new List<(IntPtr, string, long)>();
        if (!IsWin) return output;
        EnsureDpiAware();
        EnumWindowsProc cb = (hwnd, _) =>
        {
            if (IsWindowVisible(hwnd))
            {
                var title = ReadTitle(hwnd);
                if (!string.IsNullOrEmpty(title)) output.Add((hwnd, title, PidOf(hwnd)));
            }
            return true;
        };
        EnumWindows(cb, IntPtr.Zero);
        GC.KeepAlive(cb);
        return output;
    }

    /// <summary>Find the first visible game window matching re, excluding our own overlay.</summary>
    public (IntPtr Hwnd, string Title, long Pid)? FindGameWindow(Regex re)
    {
        foreach (var w in ListWindows())
        {
            if (re.IsMatch(w.Title) && !OwnTitleRe.IsMatch(w.Title)) return w;
        }
        return null;
    }

    public ClientRect ClientRect(IntPtr hWnd)
    {
        if (!IsWin || hWnd == IntPtr.Zero) return null;
        EnsureDpiAware();
        if (!GetClientRect(hWnd, out var cr)) return null;
        var width = cr.Right - cr.Left;
        var height = cr.Bottom - cr.Top;
        if (width <= 0 || height <= 0) return null;
        var pt = new POINT { X = 0, Y = 0 };
        if (!ClientToScreen(hWnd, ref pt)) return null;
        return new ClientRect(pt.X, pt.Y, width, height);
    }

    public WindowInfo WindowRect(IntPtr hWnd)
    {
        if (!IsWin || hWnd == IntPtr.Zero) return null;
        if (!GetWindowRect(hWnd, out var buf)) return null;
        return new WindowInfo { Left = buf.Left, Top = buf.Top, Width = buf.Right - buf.Left, Height = buf.Bottom - buf.Top };
    }

    /// <summary>Snapshot of the game window + foreground state for hand guards/logging.</summary>
    public GameGeometry GameGeometry(Regex re)
    {
        EnsureDpiAware();
        var fg = Foreground();
        var w = FindGameWindow(re);
        if (w == null)
        {
            return new GameGeometry
            {
                Found = false,
                Foreground = new ForegroundInfo { Title = fg.Title, Pid = fg.Pid },
                Client = null,
                Window = null,
            };
        }
        var win = w.Value;
        return new GameGeometry
        {
            Found = true,
            Hwnd = win.Hwnd,
            HwndStr = win.Hwnd.ToInt64().ToString(),
            Title = win.Title,
            Pid = win.Pid,
            Foreground = new ForegroundInfo
            {
                Title = fg.Title,
                Pid = fg.Pid,
                Hwnd = fg.Hwnd,
                IsGame = fg.Hwnd == win.Hwnd,
            },
            Client = ClientRect(win.Hwnd),
            Window = WindowRect(win.Hwnd),
        };
    }

    public CursorPoint CursorPos()
    {
        if (!IsWin) return new CursorPoint(0, 0);
        if (!GetCursorPos(out var p)) throw new HandError("input_failed", "Không đọc được vị trí con trỏ");
        return new CursorPoint(p.X, p.Y);
    }

    public (int Width, int Height) ScreenMetrics()
    {
        if (!IsWin) return (0, 0);
        EnsureDpiAware();
        return (GetSystemMetrics(0), GetSystemMetrics(1));
    }

    public void MoveCursor(double x, double y)
    {
        RequireWindows();
        var rx = (int)Js.Round(x);
        var ry = (int)Js.Round(y);
        if (!SetCursorPos(rx, ry)) throw new HandError("input_failed", $"SetCursorPos({Js.Num(x)},{Js.Num(y)}) thất bại");
    }

    public void MouseDown(string button = "left")
    {
        RequireWindows();
        mouse_event(button == "right" ? RIGHTDOWN : LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
    }

    public void MouseUp(string button = "left")
    {
        RequireWindows();
        mouse_event(button == "right" ? RIGHTUP : LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }

    public void Wheel(double delta)
    {
        RequireWindows();
        mouse_event(WHEEL, 0, 0, unchecked((uint)(int)Js.Round(delta)), UIntPtr.Zero);
    }

    /// <summary>Resolve a key name ("space", "f", "1", "enter"...) to a Windows virtual-key code.</summary>
    public int KeyToVK(string key)
    {
        var k = (key ?? "").Trim().ToLowerInvariant();
        if (KeyVk.TryGetValue(k, out var vk)) return vk;
        if (k.Length == 1)
        {
            var up = (int)char.ToUpperInvariant(k[0]);
            if (up >= 0x30 && up <= 0x5A) return up;
        }
        throw new HandError("invalid_key", $"Không hỗ trợ phím \"{key}\"");
    }

    private static byte ScanFor(int vk)
    {
        if (!IsWin) return 0;
        return (byte)(MapVirtualKeyW((uint)vk, 0) & 0xff);
    }

    public void KeyDown(int vk)
    {
        RequireWindows();
        keybd_event((byte)vk, ScanFor(vk), 0, UIntPtr.Zero);
    }

    public void KeyUp(int vk)
    {
        RequireWindows();
        keybd_event((byte)vk, ScanFor(vk), KEYUP, UIntPtr.Zero);
    }

    public bool IsLeftButtonDown()
    {
        if (!IsWin) return false;
        return (GetAsyncKeyState(0x01) & 0x8000) != 0;
    }

    public bool IsRightButtonDown()
    {
        if (!IsWin) return false;
        return (GetAsyncKeyState(0x02) & 0x8000) != 0;
    }

    // ---- P/Invoke user32.dll ------------------------------------------------

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X, Y; }

    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetProcessDPIAware();
    [DllImport("user32.dll", SetLastError = true)] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);
    [DllImport("user32.dll")] private static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extraInfo);
    [DllImport("user32.dll")] private static extern uint MapVirtualKeyW(uint uCode, uint uMapType);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int maxCount);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr hWnd, ref POINT pt);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
}
