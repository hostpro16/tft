using System.Diagnostics;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using TftAdvisor.Core;

namespace TftAdvisor.App;

public static class Native
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hWnd, ref POINT pt);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
    [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
}

public sealed class GameWindowInfo
{
    public IntPtr Hwnd;
    public string Title;
    public uint Pid;
    public Native.RECT Client; // screen coordinates of client area
    public int Width => Client.Right - Client.Left;
    public int Height => Client.Bottom - Client.Top;
}

public static class GameCapture
{
    public const string GameTitlePattern = @"^(?:TFT|Teamfight Tactics|League of Legends)\b";
    private static readonly Regex GameRe = new(GameTitlePattern, RegexOptions.IgnoreCase);

    public static List<(IntPtr hWnd, string title)> ListWindows()
    {
        var list = new List<(IntPtr, string)>();
        Native.EnumWindows((h, _) =>
        {
            if (!Native.IsWindowVisible(h)) return true;
            int len = Native.GetWindowTextLength(h);
            if (len <= 0) return true;
            var sb = new StringBuilder(len + 1);
            Native.GetWindowText(h, sb, sb.Capacity);
            var title = sb.ToString().Trim();
            if (title.Length > 0) list.Add((h, title));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    public static GameWindowInfo FindGameWindow()
    {
        foreach (var (h, title) in ListWindows())
        {
            if (!GameRe.IsMatch(title) || Regex.IsMatch(title, @"quân sư|quan su", RegexOptions.IgnoreCase)) continue;
            if (!Native.GetClientRect(h, out var cr)) continue;
            int w = cr.Right - cr.Left, ht = cr.Bottom - cr.Top;
            if (w <= 0 || ht <= 0) continue;
            var tl = new Native.POINT { X = 0, Y = 0 };
            if (!Native.ClientToScreen(h, ref tl)) continue;
            Native.GetWindowThreadProcessId(h, out var pid);
            return new GameWindowInfo
            {
                Hwnd = h, Title = title, Pid = pid,
                Client = new Native.RECT { Left = tl.X, Top = tl.Y, Right = tl.X + w, Bottom = tl.Y + ht },
            };
        }
        return null;
    }

    public static bool IsForeground(IntPtr hwnd) => Native.GetForegroundWindow() == hwnd;

    /// <summary>Capture the TFT client area to a 1280-max JPEG in data/sessions/<sessionId>/. Hides overlay briefly.</summary>
    public static async Task<(string file, GameWindowInfo win, string error)> CaptureToFileAsync(Form overlay, string tag, string sessionId, CancellationToken ct = default)
    {
        var win = FindGameWindow();
        if (win == null) return (null, null, "Không tìm thấy cửa sổ game TFT — mở game borderless/windowed rồi thử lại nha anh.");
        if (win.Width < 50 || win.Height < 50) return (null, win, "Cửa sổ game quá nhỏ hoặc đang thu nhỏ.");
        double prevOpacity = 1;
        try
        {
            if (overlay != null && !overlay.IsDisposed)
            {
                prevOpacity = overlay.Opacity;
                overlay.Opacity = 0;
                await Task.Delay(120, ct);
            }
            using var full = new Bitmap(win.Width, win.Height, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(full))
            {
                g.CopyFromScreen(win.Client.Left, win.Client.Top, 0, 0, new Size(win.Width, win.Height), CopyPixelOperation.SourceCopy);
            }
            int targetW = Math.Min(1280, full.Width);
            Bitmap resized = full;
            if (targetW < full.Width)
            {
                int targetH = (int)Math.Round(full.Height * (double)targetW / full.Width);
                resized = new Bitmap(full, targetW, targetH);
            }
            try
            {
                var dir = Path.Combine(Config.SessionsDir, sessionId);
                Directory.CreateDirectory(dir);
                var file = Path.Combine(dir, $"{tag}-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}.jpg");
                var codec = ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.MimeType == "image/jpeg");
                if (codec != null)
                {
                    var ep = new EncoderParameters(1);
                    ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 82L);
                    resized.Save(file, codec, ep);
                }
                else resized.Save(file, ImageFormat.Jpeg);
                PruneShots(dir, 10);
                Log.Ok("captureToFile()", $"đã lưu ảnh {new FileInfo(file).Length / 1024}KB ({resized.Width}x{resized.Height}) từ cửa sổ game \"{win.Title}\"", new { file, client = new { left = win.Client.Left, top = win.Client.Top, width = win.Width, height = win.Height } });
                return (file, win, null);
            }
            finally
            {
                if (!ReferenceEquals(resized, full)) resized.Dispose();
            }
        }
        catch (Exception e)
        {
            Log.Error("captureToFile()", "chụp ảnh lỗi", e);
            return (null, win, "Chụp ảnh lỗi: " + e.Message);
        }
        finally
        {
            try { if (overlay != null && !overlay.IsDisposed) overlay.Opacity = prevOpacity > 0 ? prevOpacity : 1; } catch { }
        }
    }

    private static void PruneShots(string dir, int keep)
    {
        try
        {
            var files = Directory.GetFiles(dir).Where(f => f.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".png", StringComparison.OrdinalIgnoreCase)).OrderBy(f => f).ToList();
            while (files.Count > keep)
            {
                var old = files[0];
                files.RemoveAt(0);
                try { File.Delete(old); } catch { }
            }
        }
        catch { }
    }
}
