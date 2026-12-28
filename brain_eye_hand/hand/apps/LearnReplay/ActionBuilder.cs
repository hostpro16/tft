using System;
using System.Collections.Generic;
using System.Text;

namespace LearnReplay
{
    /// <summary>Chuyển raw events thành action log dễ đọc cho LLM/replay.</summary>
    public static class ActionBuilder
    {
        public const int DoubleClickMaxMs = 500;
        public const int DoubleClickMaxDistancePx = 4;

        private static bool SameClickTarget(LearnRawEvent a, LearnRawEvent b)
        {
            if (!string.Equals(a.Button ?? "", b.Button ?? "", StringComparison.OrdinalIgnoreCase)) return false;
            if (!string.IsNullOrEmpty(a.Hwnd) && !string.IsNullOrEmpty(b.Hwnd) &&
                !string.Equals(a.Hwnd, b.Hwnd, StringComparison.OrdinalIgnoreCase)) return false;
            if (!string.IsNullOrEmpty(a.ProcessPath) && !string.IsNullOrEmpty(b.ProcessPath) &&
                !string.Equals(a.ProcessPath, b.ProcessPath, StringComparison.OrdinalIgnoreCase)) return false;
            if (string.IsNullOrEmpty(a.Hwnd) || string.IsNullOrEmpty(b.Hwnd) || a.Hwnd == "0x0" || b.Hwnd == "0x0")
            {
                if (!string.IsNullOrEmpty(a.WindowTitle) && !string.IsNullOrEmpty(b.WindowTitle) &&
                    !string.Equals(a.WindowTitle, b.WindowTitle, StringComparison.OrdinalIgnoreCase)) return false;
            }
            return true;
        }

        private class BuiltAction
        {
            public LearnAction Action;
            public long StartMs;
            public long EndMs;
        }

        public static List<LearnAction> Build(LearnSession session)
        {
            var actions = new List<BuiltAction>();
            if (session == null || session.Events == null) return new List<LearnAction>();
            var events = new List<LearnRawEvent>(session.Events);
            events.Sort((a, b) => a.TMs.CompareTo(b.TMs));

            var used = new bool[events.Count];
            var typing = new StringBuilder();
            long typingStart = -1, typingLast = -1;
            string typingTitle = null, typingClass = null, typingPath = null, typingName = null;
            int typingPid = 0;

            Action flushTyping = () =>
            {
                if (typing.Length > 0)
                {
                    actions.Add(new BuiltAction
                    {
                        Action = new LearnAction
                        {
                            Kind = "type_text",
                            Text = typing.ToString(),
                            WindowTitle = typingTitle,
                            WindowClass = typingClass,
                            ProcessId = typingPid,
                            ProcessName = typingName,
                            ProcessPath = typingPath
                        },
                        StartMs = typingStart,
                        EndMs = typingLast
                    });
                    typing.Clear();
                    typingStart = -1;
                    typingLast = -1;
                    typingTitle = null;
                    typingClass = null;
                    typingPid = 0;
                    typingName = null;
                    typingPath = null;
                }
            };

            for (int i = 0; i < events.Count; i++)
            {
                if (used[i]) continue;
                LearnRawEvent ev = events[i];
                if (ev.Type == "mouse_down")
                {
                    flushTyping();
                    long endMs = ev.TMs + 40;
                    int firstUpIdx = -1;
                    for (int j = i + 1; j < events.Count; j++)
                    {
                        if (used[j]) continue;
                        LearnRawEvent up = events[j];
                        if (up.Type == "mouse_up" && up.Button == ev.Button && up.TMs - ev.TMs <= 800)
                        {
                            endMs = up.TMs;
                            firstUpIdx = j;
                            break;
                        }
                    }
                    int clickCount = 1;
                    // Windows coi 2 lần nhấn cùng điểm trong ~500ms là double-click. Gộp thành 1 action
                    // để replay không chèn chụp ảnh/chờ giữa 2 cú click làm mất double-click.
                    if (firstUpIdx >= 0 && firstUpIdx + 1 < events.Count && !used[firstUpIdx + 1])
                    {
                        LearnRawEvent secondDown = events[firstUpIdx + 1];
                        if (secondDown.Type == "mouse_down" &&
                            secondDown.TMs - ev.TMs <= DoubleClickMaxMs &&
                            Math.Abs(secondDown.X - ev.X) <= DoubleClickMaxDistancePx &&
                            Math.Abs(secondDown.Y - ev.Y) <= DoubleClickMaxDistancePx &&
                            SameClickTarget(ev, secondDown))
                        {
                            int secondUpIdx = -1;
                            for (int l = firstUpIdx + 2; l < events.Count; l++)
                            {
                                if (used[l]) continue;
                                LearnRawEvent up2 = events[l];
                                if (up2.Type == "mouse_up" && up2.Button == secondDown.Button && up2.TMs - secondDown.TMs <= 800)
                                {
                                    secondUpIdx = l;
                                    break;
                                }
                            }
                            if (secondUpIdx >= 0)
                            {
                                clickCount = 2;
                                endMs = events[secondUpIdx].TMs;
                                used[firstUpIdx + 1] = true;
                                used[secondUpIdx] = true;
                            }
                        }
                    }
                    if (firstUpIdx >= 0) used[firstUpIdx] = true;

                    bool hasWindowOffset = ev.WindowWidth > 0 && ev.WindowHeight > 0;
                    actions.Add(new BuiltAction
                    {
                        Action = new LearnAction
                        {
                            Kind = "click",
                            X = ev.X,
                            Y = ev.Y,
                            ClickCount = clickCount,
                            RelX = hasWindowOffset ? ev.X - ev.WindowLeft : 0,
                            RelY = hasWindowOffset ? ev.Y - ev.WindowTop : 0,
                            HasWindowOffset = hasWindowOffset,
                            WindowLeft = ev.WindowLeft,
                            WindowTop = ev.WindowTop,
                            WindowWidth = ev.WindowWidth,
                            WindowHeight = ev.WindowHeight,
                            Button = ev.Button ?? "left",
                            WindowTitle = ev.WindowTitle,
                            WindowClass = ev.WindowClass,
                            ProcessId = ev.ProcessId,
                            ProcessName = ev.ProcessName,
                            ProcessPath = ev.ProcessPath
                        },
                        StartMs = ev.TMs,
                        EndMs = endMs
                    });
                }
                else if (ev.Type == "key_down")
                {
                    int vk = ev.Vk;
                    bool modifierOnly = vk == 0x10 || vk == 0x11 || vk == 0x12 || vk == 0xA0 || vk == 0xA1 ||
                                        vk == 0xA2 || vk == 0xA3 || vk == 0xA4 || vk == 0xA5 || vk == 0x5B || vk == 0x5C;
                    if (modifierOnly) continue;

                    string mods = ev.Modifiers ?? "";
                    bool hasCtrlOrAlt = mods.IndexOf("Ctrl", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                        mods.IndexOf("Alt", StringComparison.OrdinalIgnoreCase) >= 0;
                    bool printable = !string.IsNullOrEmpty(ev.Char) && ev.Char.Length == 1 && !char.IsControl(ev.Char[0]) &&
                                     !hasCtrlOrAlt;
                    if (printable)
                    {
                        if (typing.Length > 0 && (ev.TMs - typingLast > 1500 ||
                            (!string.IsNullOrEmpty(ev.WindowTitle) && !string.IsNullOrEmpty(typingTitle) && ev.WindowTitle != typingTitle)))
                            flushTyping();
                        if (typing.Length == 0)
                        {
                            typingStart = ev.TMs;
                            typingTitle = ev.WindowTitle;
                            typingClass = ev.WindowClass;
                            typingPid = ev.ProcessId;
                            typingName = ev.ProcessName;
                            typingPath = ev.ProcessPath;
                        }
                        typing.Append(ev.Char);
                        typingLast = ev.TMs;
                    }
                    else
                    {
                        flushTyping();
                        actions.Add(new BuiltAction
                        {
                            Action = new LearnAction
                            {
                                Kind = "key",
                                Vk = ev.Vk,
                                Key = ev.Key,
                                Modifiers = ev.Modifiers,
                                WindowTitle = ev.WindowTitle,
                                WindowClass = ev.WindowClass,
                                ProcessId = ev.ProcessId,
                                ProcessName = ev.ProcessName,
                                ProcessPath = ev.ProcessPath
                            },
                            StartMs = ev.TMs,
                            EndMs = ev.TMs + 40
                        });
                    }
                }
            }
            flushTyping();

            actions.Sort((a, b) => a.StartMs.CompareTo(b.StartMs));
            var result = new List<LearnAction>();
            long prevEnd = -1;
            foreach (var built in actions)
            {
                long delay;
                if (prevEnd < 0) delay = 300;
                else delay = built.StartMs - prevEnd;
                if (delay < 30) delay = 30;
                if (delay > 4000) delay = 4000;
                built.Action.DelayMs = (int)delay;
                result.Add(built.Action);
                prevEnd = built.EndMs;
            }
            return result;
        }

        public static string DescribeLog(IList<LearnAction> actions)
        {
            if (actions == null) return "";
            var sb = new System.Text.StringBuilder();
            for (int i = 0; i < actions.Count; i++)
            {
                LearnAction a = actions[i];
                sb.Append(i).Append(". ").Append(a.Describe());
                if (!string.IsNullOrEmpty(a.WindowTitle)) sb.Append(" | window=\"").Append(a.WindowTitle).Append("\"");
                if (!string.IsNullOrEmpty(a.ProcessName)) sb.Append(" | app=\"").Append(a.ProcessName).Append("\"");
                if (!string.IsNullOrEmpty(a.ProcessPath)) sb.Append(" | path=\"").Append(a.ProcessPath).Append("\"");
                sb.Append(" | delay_before_ms=").Append(a.DelayMs);
                sb.Append('\n');
            }
            return sb.ToString();
        }
    }
}
