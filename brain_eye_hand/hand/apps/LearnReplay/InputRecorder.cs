using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;

namespace LearnReplay
{
    /// <summary>Ghi lại thao tác chuột/phím bằng poll GetAsyncKeyState (không hook).</summary>
    public class InputRecorder
    {
        private readonly object _sync = new object();
        private Thread _thread;
        private volatile bool _running;
        private LearnSession _session;
        private Stopwatch _clock;
        private bool[] _prevKey = new bool[256];
        private bool _prevLeft, _prevRight;
        private uint _ownPid;
        private string _lastLoggedAppKey;

        public bool IsRecording { get { return _running; } }
        public LearnSession CurrentSession { get { return _session; } }

        public LearnSession Start()
        {
            lock (_sync)
            {
                if (_running) throw new InvalidOperationException("Đang ghi rồi");
                _ownPid = (uint)Process.GetCurrentProcess().Id;
                _session = new LearnSession
                {
                    Id = "learn-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6),
                    StartedAt = DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz"),
                    EndedAt = null
                };
                _clock = Stopwatch.StartNew();
                _lastLoggedAppKey = null;
                // baseline: không sinh sự kiện giả cho phím/nút đang giữ
                for (int vk = 1; vk < 256; vk++) _prevKey[vk] = NativeMethods.IsKeyDown(vk);
                _prevLeft = NativeMethods.IsKeyDown(1);
                _prevRight = NativeMethods.IsKeyDown(2);
                _running = true;
                _thread = new Thread(Loop) { IsBackground = true, Name = "LearnReplayRecorder" };
                _thread.Start();
                FlowLogger.Shared.Log("hand", "hand.learn.start", "ok", new Dictionary<string, object>
                {
                    { "session_id", _session.Id },
                    { "poll_ms", 8 }
                });
                return _session;
            }
        }

        public LearnSession Stop()
        {
            lock (_sync)
            {
                if (!_running) return _session;
                _running = false;
                Thread t = _thread;
                if (t != null && t.IsAlive)
                {
                    try { t.Join(2000); } catch { }
                }
                if (_session != null)
                {
                    _session.EndedAt = DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
                    FlowLogger.Shared.Log("hand", "hand.learn.stop", "ok", new Dictionary<string, object>
                    {
                        { "session_id", _session.Id },
                        { "raw_events", _session.Events.Count }
                    });
                }
                return _session;
            }
        }

        private void Loop()
        {
            while (_running)
            {
                try { SampleOnce(); } catch { }
                Thread.Sleep(8);
            }
        }

        private void SampleOnce()
        {
            IntPtr fg = NativeMethods.GetForegroundWindow();
            uint fgPid = 0;
            if (fg != IntPtr.Zero) NativeMethods.GetWindowThreadProcessId(fg, out fgPid);
            bool ownForeground = fgPid == _ownPid;

            // phím
            for (int vk = 1; vk < 256; vk++)
            {
                bool down = NativeMethods.IsKeyDown(vk);
                bool was = _prevKey[vk];
                _prevKey[vk] = down;
                if (down == was) continue;
                if (ownForeground) continue;
                if (vk == 1 || vk == 2 || vk == 4 || vk == 5 || vk == 6) continue;
                if (vk == NativeMethods.VK_F9) continue; // hotkey dừng khẩn cấp
                if (down) AddKeyEvent(vk, fg, true);
                else AddKeyEvent(vk, fg, false);
            }

            // chuột
            bool left = NativeMethods.IsKeyDown(1);
            bool right = NativeMethods.IsKeyDown(2);
            NativeMethods.POINT p;
            NativeMethods.GetCursorPos(out p);
            if (left != _prevLeft)
            {
                _prevLeft = left;
                if (!ownForeground)
                    AddMouseEvent(left ? "mouse_down" : "mouse_up", "left", p.X, p.Y, fg);
            }
            if (right != _prevRight)
            {
                _prevRight = right;
                if (!ownForeground)
                    AddMouseEvent(right ? "mouse_down" : "mouse_up", "right", p.X, p.Y, fg);
            }
        }

        private string TitleOf(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return "";
            int len = NativeMethods.GetWindowTextLength(hwnd);
            if (len <= 0) return "";
            var sb = new StringBuilder(len + 2);
            NativeMethods.GetWindowText(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private string ModifiersString()
        {
            var mods = new List<string>();
            if (NativeMethods.IsKeyDown(0x11)) mods.Add("Ctrl");
            if (NativeMethods.IsKeyDown(0x12)) mods.Add("Alt");
            if (NativeMethods.IsKeyDown(0x10)) mods.Add("Shift");
            return mods.Count > 0 ? string.Join("+", mods) : null;
        }

        private string CharFor(int vk, int scan)
        {
            try
            {
                var state = new byte[256];
                if (!NativeMethods.GetKeyboardState(state)) return null;
                IntPtr hkl = NativeMethods.GetKeyboardLayout(0);
                var sb = new StringBuilder(8);
                int r = NativeMethods.ToUnicodeEx((uint)vk, (uint)scan, state, sb, sb.Capacity, 0, hkl);
                if (r <= 0) return null;
                string s = sb.ToString();
                if (s.Length == 0) return null;
                char c = s[0];
                if (char.IsControl(c)) return null;
                return c.ToString();
            }
            catch { return null; }
        }

        private void LogAppSeen(WindowInfo wi)
        {
            if (wi == null) return;
            string key = (wi.ProcessPath ?? "") + "|" + wi.Pid + "|" + (wi.Title ?? "");
            if (key == _lastLoggedAppKey) return;
            _lastLoggedAppKey = key;
            FlowLogger.Shared.Log("hand", "hand.learn.app", "ok", new Dictionary<string, object>
            {
                { "window_title", wi.Title },
                { "window_class", wi.ClassName },
                { "hwnd", "0x" + wi.Hwnd.ToInt64().ToString("X") },
                { "pid", (int)wi.Pid },
                { "process_name", wi.ProcessName },
                { "process_path", wi.ProcessPath }
            });
        }

        private void AddKeyEvent(int vk, IntPtr fg, bool down)
        {
            int scan = (int)NativeMethods.MapVirtualKey((uint)vk, 0);
            WindowInfo wi = WindowProbe.FromHwnd(fg);
            if (down) LogAppSeen(wi);
            var ev = new LearnRawEvent
            {
                TMs = _clock.ElapsedMilliseconds,
                Type = down ? "key_down" : "key_up",
                Vk = vk,
                Scan = scan,
                Key = NativeMethods.GetKeyName(vk),
                Modifiers = down ? ModifiersString() : null,
                Char = down ? CharFor(vk, scan) : null,
                WindowTitle = wi.Title,
                WindowClass = wi.ClassName,
                ProcessId = (int)wi.Pid,
                ProcessName = wi.ProcessName,
                ProcessPath = wi.ProcessPath,
                Hwnd = "0x" + fg.ToInt64().ToString("X")
            };
            lock (_session) { _session.Events.Add(ev); }
        }

        private void AddMouseEvent(string type, string button, int x, int y, IntPtr fg)
        {
            // GetForegroundWindow có thể trả 0 (vd lúc cửa sổ đang chuyển/đóng) → lấy cửa sổ tại điểm click.
            IntPtr target = fg;
            if (target == IntPtr.Zero)
            {
                var pt = new NativeMethods.POINT { X = x, Y = y };
                IntPtr hit = NativeMethods.WindowFromPoint(pt);
                if (hit != IntPtr.Zero) target = NativeMethods.GetAncestor(hit, NativeMethods.GA_ROOT);
            }
            WindowInfo wi = WindowProbe.FromHwnd(target);
            if (type == "mouse_down") LogAppSeen(wi);
            var ev = new LearnRawEvent
            {
                TMs = _clock.ElapsedMilliseconds,
                Type = type,
                X = x,
                Y = y,
                Button = button,
                WindowTitle = wi.Title,
                WindowClass = wi.ClassName,
                WindowLeft = wi.Left,
                WindowTop = wi.Top,
                WindowWidth = wi.Width,
                WindowHeight = wi.Height,
                ProcessId = (int)wi.Pid,
                ProcessName = wi.ProcessName,
                ProcessPath = wi.ProcessPath,
                Hwnd = "0x" + target.ToInt64().ToString("X")
            };
            lock (_session) { _session.Events.Add(ev); }
        }
    }
}
