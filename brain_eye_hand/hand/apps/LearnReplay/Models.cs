using System;
using System.Collections.Generic;

namespace LearnReplay
{
    public class LearnSession
    {
        public int Schema { get; set; }
        public string Id { get; set; }
        public string SkillName { get; set; }     // tên kĩ năng người dùng gõ trước khi bấm Học (vd "mua tướng")
        public string StartedAt { get; set; }
        public string EndedAt { get; set; }
        public List<LearnRawEvent> Events { get; set; }
        public List<LearnAction> Actions { get; set; }

        public LearnSession()
        {
            Schema = 1;
            Events = new List<LearnRawEvent>();
            Actions = new List<LearnAction>();
        }
    }

    public class LearnRawEvent
    {
        public long TMs { get; set; }
        public string Type { get; set; }          // key_down | key_up | mouse_down | mouse_up
        public int Vk { get; set; }
        public int Scan { get; set; }
        public string Key { get; set; }
        public string Char { get; set; }
        public string Modifiers { get; set; }
        public int X { get; set; }
        public int Y { get; set; }
        public string Button { get; set; }        // left | right
        public string WindowTitle { get; set; }
        public string Hwnd { get; set; }
        public string WindowClass { get; set; }
        public int WindowLeft { get; set; }
        public int WindowTop { get; set; }
        public int WindowWidth { get; set; }
        public int WindowHeight { get; set; }
        public int ProcessId { get; set; }
        public string ProcessName { get; set; }
        public string ProcessPath { get; set; }
    }

    public class LearnAction
    {
        public string Kind { get; set; }          // click | type_text | key
        public int X { get; set; }
        public int Y { get; set; }
        public int ClickCount { get; set; }       // 1 = click, 2 = double-click (rapid same-point clicks)
        public int RelX { get; set; }             // click offset from top-level foreground window rect
        public int RelY { get; set; }
        public bool HasWindowOffset { get; set; }
        public int WindowLeft { get; set; }
        public int WindowTop { get; set; }
        public int WindowWidth { get; set; }
        public int WindowHeight { get; set; }
        public string Button { get; set; }
        public int Vk { get; set; }
        public string Key { get; set; }
        public string Modifiers { get; set; }
        public string Text { get; set; }
        public int DelayMs { get; set; }
        public string WindowTitle { get; set; }
        public string WindowClass { get; set; }
        public int ProcessId { get; set; }
        public string ProcessName { get; set; }
        public string ProcessPath { get; set; }

        public string Describe()
        {
            if (Kind == "click")
            {
                string action = ClickCount >= 2 ? "double click " : "click ";
                return action + (Button ?? "left") + " at (" + X + "," + Y + ")";
            }
            if (Kind == "type_text") return "type_text \"" + (Text ?? "") + "\"";
            if (Kind == "key") return "key " + (string.IsNullOrEmpty(Modifiers) ? "" : Modifiers + "+") + (Key ?? ("VK_" + Vk));
            return Kind ?? "?";
        }
    }

    public class FlowParameter
    {
        public string Name { get; set; }
        public string Description { get; set; }
        public string Default { get; set; }
    }

    public class TargetAppInfo
    {
        public string Name { get; set; }          // tên file exe, vd praha.exe
        public string ExePath { get; set; }       // đường dẫn đầy đủ
        public string WindowTitle { get; set; }   // title prefix đã học
        public string WindowClass { get; set; }
    }

    public class FlowStep
    {
        public int Id { get; set; }
        public int ActionIndex { get; set; }
        public string Kind { get; set; }          // click | type_text | key
        public int X { get; set; }
        public int Y { get; set; }
        public int ClickCount { get; set; }       // 1 = click, 2 = double-click
        public int RelX { get; set; }             // click offset from top-level window rect at learn time
        public int RelY { get; set; }
        public bool HasWindowOffset { get; set; }
        public int WindowLeft { get; set; }
        public int WindowTop { get; set; }
        public int WindowWidth { get; set; }
        public int WindowHeight { get; set; }
        public string Button { get; set; }
        public int Vk { get; set; }
        public string Key { get; set; }
        public string Modifiers { get; set; }
        public string Text { get; set; }
        public int DelayMs { get; set; }
        public string WindowTitle { get; set; }
        public string WindowClass { get; set; }
        public int ProcessId { get; set; }
        public string ProcessName { get; set; }
        public string ProcessPath { get; set; }

        public string Description { get; set; }
        public bool VisionNeeded { get; set; }
        public string VisionPrompt { get; set; }
        public string Param { get; set; }          // tên tham số cho type_text

        public string VisualDescription { get; set; }
        public List<string> VisualAnchors { get; set; }
        public string TargetHint { get; set; }

        public FlowStep()
        {
            Button = "left";
            ClickCount = 1;
            VisualAnchors = new List<string>();
        }
    }

    public class FlowData
    {
        public int Schema { get; set; }
        public string SourceLearnId { get; set; }
        public string Name { get; set; }
        public string SkillName { get; set; }     // tên kĩ năng cho TFT app (vd "mua tướng")
        public string SkillSlug { get; set; }     // slug thư mục trong data/skills
        public string Summary { get; set; }
        public TargetAppInfo TargetApp { get; set; }
        public List<FlowParameter> Parameters { get; set; }
        public List<FlowStep> Steps { get; set; }
        public bool LogAnalyzed { get; set; }
        public string LogAnalyzedAt { get; set; }
        public bool VisualAnalyzed { get; set; }
        public string VisualSummary { get; set; }
        public string VisualAnalyzedAt { get; set; }
        public string UpdatedAt { get; set; }

        public FlowData()
        {
            Schema = 1;
            Parameters = new List<FlowParameter>();
            Steps = new List<FlowStep>();
        }
    }

    public class ExploreShot
    {
        public int StepIndex { get; set; }
        public int StepId { get; set; }
        public string Path { get; set; }
        public int ScreenWidth { get; set; }
        public int ScreenHeight { get; set; }
        public string CapturedAt { get; set; }
        public string Description { get; set; }
        public string VisionPrompt { get; set; }
    }

    public class ExploreData
    {
        public int Schema { get; set; }
        public string SourceLearnId { get; set; }
        public string CreatedAt { get; set; }
        public List<ExploreShot> Shots { get; set; }

        public ExploreData()
        {
            Schema = 1;
            Shots = new List<ExploreShot>();
        }
    }

    public class CommandPlan
    {
        public bool Understood { get; set; }
        public string Summary { get; set; }
        public Dictionary<string, string> Parameters { get; set; }
        public Dictionary<string, string> VisionTargets { get; set; }
        public bool AnalyzeDetail { get; set; }
        public string DetailQuestion { get; set; }

        public CommandPlan()
        {
            Parameters = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            VisionTargets = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }
    }

    public class DetailAnalysis
    {
        public string Answer { get; set; }
        public string MaHang { get; set; }
        public int TongDong { get; set; }
        public double TongKus { get; set; }
        public string RawJson { get; set; }
        public string Question { get; set; }
        public string WindowTitle { get; set; }
        public string ScreenshotPath { get; set; }
    }

    public class ViResult
    {
        public bool Found { get; set; }
        public double XNorm { get; set; }
        public double YNorm { get; set; }
        public double Confidence { get; set; }
        public string SeenText { get; set; }
    }
}
