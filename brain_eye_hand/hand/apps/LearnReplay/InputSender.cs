using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace LearnReplay
{
    /// <summary>Bơm chuột/phím thật vào Windows (SetCursorPos + SendInput/mouse_event).</summary>
    public static class InputSender
    {
        public static void Click(int x, int y, string button, int clickCount = 1)
        {
            int count = clickCount < 1 ? 1 : clickCount;
            LogInput("click", x, y, button, null, null, count);
            if (!NativeMethods.SetCursorPos(x, y))
                throw new InvalidOperationException("SetCursorPos failed at " + x + "," + y);
            Thread.Sleep(50);
            uint down = button == "right" ? NativeMethods.MOUSEEVENTF_RIGHTDOWN : NativeMethods.MOUSEEVENTF_LEFTDOWN;
            uint up = button == "right" ? NativeMethods.MOUSEEVENTF_RIGHTUP : NativeMethods.MOUSEEVENTF_LEFTUP;
            for (int i = 0; i < count; i++)
            {
                NativeMethods.mouse_event(down, 0, 0, 0, UIntPtr.Zero);
                Thread.Sleep(30);
                NativeMethods.mouse_event(up, 0, 0, 0, UIntPtr.Zero);
                // Giữ khoảng cách giữa 2 click của double-click ~110ms (< ngưỡng double-click Windows ~500ms).
                if (i + 1 < count) Thread.Sleep(80);
            }
            Thread.Sleep(60);
        }

        public static void TypeText(string text)
        {
            if (text == null) return;
            LogInput("type_text", 0, 0, null, text, null);
            foreach (char c in text)
            {
                SendUnicodeChar(c);
                Thread.Sleep(25);
            }
        }

        public static void PressKey(int vk, string keyName, string modifiers)
        {
            LogInput("key", 0, 0, null, null, keyName ?? ("VK_" + vk));
            var modsDown = new List<byte>();
            if (!string.IsNullOrEmpty(modifiers))
            {
                if (modifiers.IndexOf("Ctrl", StringComparison.OrdinalIgnoreCase) >= 0) modsDown.Add(0x11);
                if (modifiers.IndexOf("Alt", StringComparison.OrdinalIgnoreCase) >= 0) modsDown.Add(0x12);
                if (modifiers.IndexOf("Shift", StringComparison.OrdinalIgnoreCase) >= 0) modsDown.Add(0x10);
            }
            foreach (byte m in modsDown) NativeMethods.keybd_event(m, 0, 0, UIntPtr.Zero);
            bool extended = vk == 0x21 || vk == 0x22 || vk == 0x23 || vk == 0x24 || vk == 0x25 || vk == 0x26 ||
                            vk == 0x27 || vk == 0x28 || vk == 0x2D || vk == 0x2E;
            keybd(vk, extended, false);
            Thread.Sleep(35);
            keybd(vk, extended, true);
            for (int i = modsDown.Count - 1; i >= 0; i--) NativeMethods.keybd_event(modsDown[i], 0, NativeMethods.KEYEVENTF_KEYUP, UIntPtr.Zero);
            Thread.Sleep(40);
        }

        public static void KeyDown(int vk, bool up)
        {
            keybd(vk, false, up);
        }

        private static void keybd(int vk, bool extended, bool up)
        {
            byte scan = (byte)NativeMethods.MapVirtualKey((uint)vk, 0);
            uint flags = 0;
            if (extended) flags |= NativeMethods.KEYEVENTF_EXTENDEDKEY;
            if (up) flags |= NativeMethods.KEYEVENTF_KEYUP;
            NativeMethods.keybd_event((byte)vk, scan, flags, UIntPtr.Zero);
        }

        private static void SendUnicodeChar(char c)
        {
            var inputs = new NativeMethods.INPUT[2];
            inputs[0].type = NativeMethods.INPUT_KEYBOARD;
            inputs[0].U.ki = new NativeMethods.KEYBDINPUT
            {
                wVk = 0,
                wScan = (ushort)c,
                dwFlags = NativeMethods.KEYEVENTF_UNICODE,
                time = 0,
                dwExtraInfo = IntPtr.Zero
            };
            inputs[1].type = NativeMethods.INPUT_KEYBOARD;
            inputs[1].U.ki = new NativeMethods.KEYBDINPUT
            {
                wVk = 0,
                wScan = (ushort)c,
                dwFlags = NativeMethods.KEYEVENTF_UNICODE | NativeMethods.KEYEVENTF_KEYUP,
                time = 0,
                dwExtraInfo = IntPtr.Zero
            };
            int size = Marshal.SizeOf(typeof(NativeMethods.INPUT));
            uint sent = NativeMethods.SendInput(2, inputs, size);
            if (sent != 2)
                throw new InvalidOperationException("SendInput unicode failed, lastError=" + Marshal.GetLastWin32Error());
        }

        private static void LogInput(string kind, int x, int y, string button, string text, string key, int clickCount = 1)
        {
            var data = new Dictionary<string, object>
            {
                { "kind", kind }
            };
            if (kind == "click") { data["x"] = x; data["y"] = y; data["button"] = button; data["count"] = clickCount; }
            if (kind == "key") data["key"] = key;
            if (text != null)
            {
                data["text_length"] = text.Length;
                data["text_hash"] = JsonUtil.ShortHash(text);
            }
            FlowLogger.Shared.Log("hand", "hand.input", "ok", data);
        }
    }
}
