using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using LearnReplay;

namespace LearnReplay.Tests
{
    internal static class Program
    {
        private static int _passed, _failed;

        private static void Assert(bool cond, string name)
        {
            if (cond) { _passed++; Console.WriteLine("PASS " + name); }
            else { _failed++; Console.WriteLine("FAIL " + name); }
        }

        private static int Main(string[] args)
        {
            string tempDir = Path.Combine(Path.GetTempPath(), "LearnReplayTests-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);
            try
            {
                TestLoggerTrimAndRedaction(tempDir);
                TestActionBuilder();
                TestJsonUtil();
                TestOpenRouterRetryPolicy();
                TestRowLocator();
                TestFlowSchemaRoundtrip(tempDir);
                TestReplayLogic();
                TestSessionReset(tempDir);
                TestSkillStore();
                if (args.Length > 0 && args[0] == "--ai")
                {
                    RunAiIntegrationAsync().GetAwaiter().GetResult();
                }
                if (args.Length > 1 && args[0] == "--detail")
                {
                    RunDetailAnalysisAsync(args[1]).GetAwaiter().GetResult();
                }
            }
            catch (Exception ex)
            {
                _failed++;
                Console.WriteLine("EXCEPTION: " + ex);
            }
            finally
            {
                try { Directory.Delete(tempDir, true); } catch { }
            }
            Console.WriteLine("RESULT passed=" + _passed + " failed=" + _failed);
            return _failed == 0 ? 0 : 1;
        }

        private static void TestSkillStore()
        {
            Assert(SkillStore.Slugify("mua tướng") == "mua-tuong", "SkillStore slugify Vietnamese name");
            string unique = "mua tướng test " + Guid.NewGuid().ToString("N").Substring(0, 8);
            var flow = new FlowData
            {
                SourceLearnId = "learn-test",
                Name = "learned_flow",
                SkillName = unique,
                Summary = "test skill",
                LogAnalyzed = true,
                Steps = new List<FlowStep> { new FlowStep { Id = 1, ActionIndex = 0, Kind = "click", X = 10, Y = 20, Description = "click" } }
            };
            string dir = SkillStore.SaveSkill(flow);
            Assert(!string.IsNullOrEmpty(dir) && Directory.Exists(dir), "SkillStore saves skill dir");
            Assert(File.Exists(Path.Combine(dir, "flow.json")), "SkillStore saves flow.json");
            Assert(File.Exists(Path.Combine(dir, "meta.json")), "SkillStore saves meta.json");
            string meta = File.ReadAllText(Path.Combine(dir, "meta.json"), Encoding.UTF8);
            Assert(meta.Contains("\"slug\":\"mua-tuong-test-") && meta.Contains("\"steps_count\":1"), "SkillStore meta has slug and steps");
            try { Directory.Delete(dir, true); } catch { }
        }

        private static void TestLoggerTrimAndRedaction(string tempDir)
        {
            string logPath = Path.Combine(tempDir, "flow.jsonl");
            var logger = new FlowLogger(logPath, 500, "test-trace");
            for (int i = 1; i <= 600; i++)
            {
                logger.Log("hand", "test.event", "ok", new Dictionary<string, object>
                {
                    { "i", i },
                    { "text", "value-" + i }
                });
            }
            string[] lines = File.ReadAllLines(logPath);
            Assert(lines.Length == 500, "logger keeps exactly 500 lines after 600 logs");
            Assert(lines[0].Contains("\"i\":101"), "logger trims oldest lines (first kept i=101)");
            Assert(lines[lines.Length - 1].Contains("\"i\":600"), "logger last line is newest i=600");
            bool allParse = true;
            int prevSeq = 0;
            bool seqMono = true;
            foreach (string line in lines)
            {
                try
                {
                    var o = JsonUtil.AsDict(JsonUtil.DeserializeObject(line));
                    if (o == null) allParse = false;
                    else
                    {
                        int seq = JsonUtil.GetInt(o, "seq");
                        if (seq <= prevSeq) seqMono = false;
                        prevSeq = seq;
                    }
                }
                catch { allParse = false; }
            }
            Assert(allParse, "logger every line valid JSON");
            Assert(seqMono, "logger seq monotonically increasing");

            // redaction + truncation
            var logger2 = new FlowLogger(logPath, 500, "test-trace");
            logger2.Log("brain", "test.secret", "ok", new Dictionary<string, object>
            {
                { "api_key", "sk-secret-123" },
                { "authorization", "Bearer secret" },
                { "big", new string('x', 9000) }
            });
            string last = File.ReadAllLines(logPath)[File.ReadAllLines(logPath).Length - 1];
            Assert(!last.Contains("sk-secret-123"), "logger redacts api_key");
            Assert(!last.Contains("Bearer secret"), "logger redacts authorization");
            Assert(last.Contains("truncated"), "logger truncates huge string");
            logger2.Log("system", "test.key_status", "ok", new Dictionary<string, object>
            {
                { "OPENROUTER_API_KEY", "SET" }
            });
            string keyStatusLine = File.ReadAllLines(logPath)[File.ReadAllLines(logPath).Length - 1];
            Assert(keyStatusLine.Contains("\"OPENROUTER_API_KEY\":\"SET\""), "logger allows key SET status without leaking secret");

            // concurrent writers (2 instances, same path)
            string log2 = Path.Combine(tempDir, "flow-concurrent.jsonl");
            var l1 = new FlowLogger(log2, 500, "t1");
            var l2 = new FlowLogger(log2, 500, "t2");
            var t1 = Task.Run(() => { for (int i = 0; i < 200; i++) l1.Log("hand", "c1", "ok", new Dictionary<string, object> { { "i", i } }); });
            var t2 = Task.Run(() => { for (int i = 0; i < 200; i++) l2.Log("brain", "c2", "ok", new Dictionary<string, object> { { "i", i } }); });
            Task.WaitAll(t1, t2);
            string[] cLines = File.ReadAllLines(log2);
            Assert(cLines.Length <= 500 && cLines.Length == 400, "logger concurrent writes not lost");
            bool concurrentParse = true;
            foreach (string line in cLines)
            {
                try { JsonUtil.DeserializeObject(line); } catch { concurrentParse = false; }
            }
            Assert(concurrentParse, "logger concurrent lines valid JSON");
        }

        private static void TestActionBuilder()
        {
            var session = new LearnSession { Id = "s1" };
            session.Events.Add(new LearnRawEvent { TMs = 100, Type = "mouse_down", Button = "left", X = 500, Y = 300, WindowTitle = "App" });
            session.Events.Add(new LearnRawEvent { TMs = 140, Type = "mouse_up", Button = "left", X = 500, Y = 300, WindowTitle = "App" });
            long t = 700;
            foreach (char c in "123456")
            {
                session.Events.Add(new LearnRawEvent { TMs = t, Type = "key_down", Vk = 0x30 + (c - '0'), Key = c.ToString(), Char = c.ToString(), WindowTitle = "App" });
                session.Events.Add(new LearnRawEvent { TMs = t + 40, Type = "key_up", Vk = 0x30 + (c - '0'), Key = c.ToString(), WindowTitle = "App" });
                t += 90;
            }
            session.Events.Add(new LearnRawEvent { TMs = t + 200, Type = "key_down", Vk = 13, Key = "Enter", WindowTitle = "App" });
            session.Events.Add(new LearnRawEvent { TMs = t + 240, Type = "key_up", Vk = 13, Key = "Enter", WindowTitle = "App" });
            session.Events.Add(new LearnRawEvent { TMs = t + 900, Type = "mouse_down", Button = "left", X = 700, Y = 400, WindowTitle = "App" });
            session.Events.Add(new LearnRawEvent { TMs = t + 960, Type = "mouse_up", Button = "left", X = 700, Y = 400, WindowTitle = "App" });

            List<LearnAction> actions = ActionBuilder.Build(session);
            Assert(actions.Count == 4, "ActionBuilder groups into 4 actions (click/type/key/click), got " + actions.Count);
            Assert(actions[0].Kind == "click" && actions[0].X == 500 && actions[0].Y == 300, "ActionBuilder click coords");
            Assert(actions[1].Kind == "type_text" && actions[1].Text == "123456", "ActionBuilder groups typed text 123456");
            Assert(actions[2].Kind == "key" && actions[2].Vk == 13, "ActionBuilder special key Enter");
            Assert(actions[3].Kind == "click" && actions[3].X == 700 && actions[3].Y == 400, "ActionBuilder second click");
            Assert(actions[0].DelayMs == 300 && actions[1].DelayMs >= 30, "ActionBuilder delays sane");
            session.Actions = actions;
            Assert(ActionBuilder.DescribeLog(actions).Contains("type_text \"123456\""), "ActionBuilder describe log");

            // Relative click coords: capture window rect at record time so replay tolerates window moved/resized position.
            var session2 = new LearnSession { Id = "s2" };
            session2.Events.Add(new LearnRawEvent
            {
                TMs = 100, Type = "mouse_down", Button = "left", X = 703, Y = 274,
                WindowTitle = "Cài đặt", WindowLeft = 500, WindowTop = 200, WindowWidth = 1245, WindowHeight = 267
            });
            session2.Events.Add(new LearnRawEvent { TMs = 150, Type = "mouse_up", Button = "left", X = 703, Y = 274 });
            List<LearnAction> actions2 = ActionBuilder.Build(session2);
            Assert(actions2.Count == 1 && actions2[0].Kind == "click", "ActionBuilder keeps click with window rect");
            Assert(actions2[0].HasWindowOffset && actions2[0].RelX == 203 && actions2[0].RelY == 74, "ActionBuilder stores click offset relative to window, got rel=(" + actions2[0].RelX + "," + actions2[0].RelY + ")");

            // Double-click: 2 mouse_down/up cùng điểm trong ngưỡng ~500ms + cùng cửa sổ → gộp thành 1 action ClickCount=2.
            var session3 = new LearnSession { Id = "s3" };
            session3.Events.Add(new LearnRawEvent { TMs = 100, Type = "mouse_down", Button = "left", X = 835, Y = 729, Hwnd = "0xABC", WindowTitle = "KIỂM KÊ CUỐI NĂM PRAHA 2026", WindowLeft = 286, WindowTop = 286, WindowWidth = 1380, WindowHeight = 715 });
            session3.Events.Add(new LearnRawEvent { TMs = 160, Type = "mouse_up", Button = "left", X = 835, Y = 729, Hwnd = "0xABC", WindowTitle = "KIỂM KÊ CUỐI NĂM PRAHA 2026" });
            session3.Events.Add(new LearnRawEvent { TMs = 318, Type = "mouse_down", Button = "left", X = 835, Y = 729, Hwnd = "0xABC", WindowTitle = "KIỂM KÊ CUỐI NĂM PRAHA 2026" });
            session3.Events.Add(new LearnRawEvent { TMs = 400, Type = "mouse_up", Button = "left", X = 835, Y = 729, Hwnd = "0xABC", WindowTitle = "KIỂM KÊ CUỐI NĂM PRAHA 2026" });
            List<LearnAction> actions3 = ActionBuilder.Build(session3);
            Assert(actions3.Count == 1 && actions3[0].Kind == "click" && actions3[0].ClickCount == 2, "ActionBuilder merges rapid same-point clicks into one double-click action, got count=" + actions3.Count + " clickCount=" + (actions3.Count > 0 ? actions3[0].ClickCount : 0));
            Assert(actions3.Count == 1 && actions3[0].Describe().StartsWith("double click "), "ActionBuilder describes double-click action for LLM");
            Assert(actions3.Count == 1 && actions3[0].HasWindowOffset && actions3[0].RelX == 549 && actions3[0].RelY == 443, "ActionBuilder keeps relative offset for double-click action");

            // 2 click nhanh nhưng khác điểm → vẫn 2 action riêng.
            var session4 = new LearnSession { Id = "s4" };
            session4.Events.Add(new LearnRawEvent { TMs = 100, Type = "mouse_down", Button = "left", X = 100, Y = 100, Hwnd = "0xABC" });
            session4.Events.Add(new LearnRawEvent { TMs = 160, Type = "mouse_up", Button = "left", X = 100, Y = 100 });
            session4.Events.Add(new LearnRawEvent { TMs = 318, Type = "mouse_down", Button = "left", X = 200, Y = 200, Hwnd = "0xABC" });
            session4.Events.Add(new LearnRawEvent { TMs = 400, Type = "mouse_up", Button = "left", X = 200, Y = 200 });
            List<LearnAction> actions4 = ActionBuilder.Build(session4);
            Assert(actions4.Count == 2 && actions4[0].ClickCount == 1 && actions4[1].ClickCount == 1, "ActionBuilder does not merge clicks at different points");

            // 2 click cùng điểm nhưng chậm > 500ms → vẫn 2 action riêng.
            var session5 = new LearnSession { Id = "s5" };
            session5.Events.Add(new LearnRawEvent { TMs = 100, Type = "mouse_down", Button = "left", X = 835, Y = 729, Hwnd = "0xABC" });
            session5.Events.Add(new LearnRawEvent { TMs = 160, Type = "mouse_up", Button = "left", X = 835, Y = 729 });
            session5.Events.Add(new LearnRawEvent { TMs = 800, Type = "mouse_down", Button = "left", X = 835, Y = 729, Hwnd = "0xABC" });
            session5.Events.Add(new LearnRawEvent { TMs = 860, Type = "mouse_up", Button = "left", X = 835, Y = 729 });
            List<LearnAction> actions5 = ActionBuilder.Build(session5);
            Assert(actions5.Count == 2 && actions5[0].ClickCount == 1 && actions5[1].ClickCount == 1, "ActionBuilder does not merge slow double clicks (>500ms)");
        }

        private static void TestJsonUtil()
        {
            string fenced = "```json\n{\"a\": 1, \"b\": {\"c\": \"x}y\"}}\n```\ntext after";
            string extracted = JsonUtil.ExtractJsonObject(fenced);
            var d = JsonUtil.AsDict(JsonUtil.DeserializeObject(extracted));
            Assert(JsonUtil.GetInt(d, "a") == 1, "JsonUtil extracts fenced JSON object");
            Assert(JsonUtil.GetString(JsonUtil.GetDict(d, "b"), "c") == "x}y", "JsonUtil handles brace inside string");
            bool threw = false;
            try { JsonUtil.ExtractJsonObject("no json here"); } catch { threw = true; }
            Assert(threw, "JsonUtil throws when no JSON");
            Assert(JsonUtil.ShortHash("abc") == JsonUtil.ShortHash("abc") && JsonUtil.ShortHash("abc") != JsonUtil.ShortHash("abd"), "JsonUtil hash stable");
            var arrObj = JsonUtil.AsDict(JsonUtil.DeserializeObject("{\"arr\":[{\"x\":1},{\"x\":2}]}"));
            var arr = JsonUtil.GetList(arrObj, "arr");
            Assert(arr != null && arr.Count == 2, "JsonUtil.GetList reads JSON array (object[])");
            Assert(JsonUtil.GetInt(JsonUtil.AsDict(arr[1]), "x") == 2, "JsonUtil.GetList item fields readable");
            bool truncatedThrew = false;
            try { JsonUtil.ExtractJsonObject("{\"name\":\"x\",\"steps\":[{\"action_index\":0"); }
            catch (Exception ex) { truncatedThrew = ex.Message.Contains("không đóng ngoặc"); }
            Assert(truncatedThrew, "JsonUtil throws clear error on truncated JSON");
        }

        private static void TestRowLocator()
        {
            using (var bmp = new Bitmap(200, 100, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.White);
                    using (var blue = new SolidBrush(Color.FromArgb(0, 120, 215)))
                        g.FillRectangle(blue, 20, 30, 160, 20);
                }
                Rectangle row;
                bool found = RowLocator.TryFindSelectedRow(bmp, new Rectangle(0, 0, 200, 100), out row);
                Assert(found, "RowLocator finds blue highlighted row");
                Assert(found && row.Top == 30 && row.Height == 20 && row.Left == 20 && row.Width == 160,
                    "RowLocator row rect exact, got " + row);
                Assert(found && row.Top + row.Height / 2 == 40 && row.Left + row.Width / 2 == 100,
                    "RowLocator row center exact");
            }
            using (var bmp = new Bitmap(200, 100, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp)) g.Clear(Color.White);
                Rectangle row;
                Assert(!RowLocator.TryFindSelectedRow(bmp, new Rectangle(0, 0, 200, 100), out row), "RowLocator no highlight -> false");
            }
            using (var bmp = new Bitmap(200, 100, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.White);
                    using (var blue = new SolidBrush(Color.FromArgb(0, 120, 215)))
                        g.FillRectangle(blue, 10, 10, 10, 10); // noise nhỏ < 30% chiều rộng
                }
                Rectangle row;
                Assert(!RowLocator.TryFindSelectedRow(bmp, new Rectangle(0, 0, 200, 100), out row), "RowLocator ignores small blue noise");
            }
        }

        private static void TestOpenRouterRetryPolicy()
        {
            Assert(OpenRouterClient.DefaultMaxTokens == 8192, "OpenRouter default max_tokens raised to 8192");
            Assert(OpenRouterClient.ResolveRetryMaxTokens("length", 4096, false) == 8192, "OpenRouter doubles max_tokens once on finish_reason=length");
            Assert(OpenRouterClient.ResolveRetryMaxTokens("length", 8192, false) == 16384, "OpenRouter doubles 8192 to 16384 max cap");
            Assert(OpenRouterClient.ResolveRetryMaxTokens("length", 16384, false) == 0, "OpenRouter does not retry beyond max cap");
            Assert(OpenRouterClient.ResolveRetryMaxTokens("length", 4096, true) == 0, "OpenRouter retries at most once");
            Assert(OpenRouterClient.ResolveRetryMaxTokens("stop", 4096, false) == 0, "OpenRouter no retry when finish_reason=stop");
            Assert(OpenRouterClient.ResolveRetryMaxTokens(null, 4096, false) == 0, "OpenRouter no retry when finish_reason null");
        }

        private static void TestFlowSchemaRoundtrip(string tempDir)
        {
            var flow = new FlowData
            {
                SourceLearnId = "s1",
                Name = "test_flow",
                Summary = "test",
                LogAnalyzed = true
            };
            flow.Parameters.Add(new FlowParameter { Name = "search_term", Default = "123456" });
            flow.Steps.Add(new FlowStep
            {
                Id = 1, ActionIndex = 0, Kind = "type_text", Text = "123456", Param = "search_term",
                Description = "gõ từ khoá", VisionNeeded = false, DelayMs = 300
            });
            flow.Steps.Add(new FlowStep
            {
                Id = 2, ActionIndex = 1, Kind = "click", X = 700, Y = 400, Button = "left",
                Description = "click sản phẩm praha", VisionNeeded = true, VisionPrompt = "san pham praha",
                VisualDescription = "dòng sản phẩm", TargetHint = "tìm theo praha"
            });
            flow.Steps.Add(new FlowStep
            {
                Id = 3, ActionIndex = 2, Kind = "click", X = 703, Y = 274, Button = "left", ClickCount = 2,
                WindowTitle = "Cài đặt", HasWindowOffset = true, RelX = 203, RelY = 74,
                WindowLeft = 500, WindowTop = 200, WindowWidth = 1245, WindowHeight = 267
            });
            string path = Path.Combine(tempDir, "flow.json");
            DataStore.Save(path, flow);
            FlowData loaded = DataStore.Load<FlowData>(path);
            Assert(loaded != null && loaded.Steps.Count == 3, "FlowData roundtrip steps");
            Assert(loaded.Steps[0].Param == "search_term" && loaded.Steps[0].Text == "123456", "FlowData roundtrip param");
            Assert(loaded.Steps[1].VisionNeeded && loaded.Steps[1].VisionPrompt == "san pham praha", "FlowData roundtrip vision fields");
            Assert(loaded.Steps[2].HasWindowOffset && loaded.Steps[2].RelX == 203 && loaded.Steps[2].RelY == 74 &&
                   loaded.Steps[2].WindowLeft == 500 && loaded.Steps[2].WindowTop == 200, "FlowData roundtrip relative click fields");
            Assert(loaded.Steps[2].ClickCount == 2, "FlowData roundtrip double-click count");
        }

        private static void TestReplayLogic()
        {
            Assert(ReplayLogic.IsDesktopTitle("Program Manager"), "ReplayLogic detects Program Manager desktop");
            Assert(ReplayLogic.IsDesktopTitle(""), "ReplayLogic treats empty title as desktop launch");
            Assert(!ReplayLogic.IsDesktopTitle("PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Nguyễn Thanh Lâm"), "ReplayLogic non-desktop title");
            Assert(ReplayLogic.IsDesktopClass("Progman") && ReplayLogic.IsDesktopClass("WorkerW") && ReplayLogic.IsDesktopClass("SysListView32"), "ReplayLogic desktop classes");

            var flow = new FlowData();
            flow.Steps.Add(new FlowStep { Id = 1, Kind = "click", X = 434, Y = 1117, WindowTitle = "", DelayMs = 300 });
            flow.Steps.Add(new FlowStep { Id = 2, Kind = "click", X = 434, Y = 1117, WindowTitle = "Program Manager", DelayMs = 100 });
            flow.Steps.Add(new FlowStep { Id = 3, Kind = "click", X = 377, Y = 319, WindowTitle = "PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Nguyễn Thanh Lâm", ProcessName = "praha.exe", ProcessPath = @"C:\Apps\praha.exe", DelayMs = 2442 });
            flow.Steps.Add(new FlowStep { Id = 4, Kind = "type_text", Text = "101", WindowTitle = "PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Nguyễn Thanh Lâm", ProcessName = "praha.exe", ProcessPath = @"C:\Apps\praha.exe" });
            flow.Steps.Add(new FlowStep { Id = 5, Kind = "key", Vk = 13, Key = "Enter", WindowTitle = "PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Đồng Việt Anh", ProcessName = "praha.exe", ProcessPath = @"C:\Apps\praha.exe" });
            Assert(ReplayLogic.LeadingDesktopClickCount(flow) == 2, "ReplayLogic detects 2 leading desktop launch clicks");
            string prefix = ReplayLogic.AppTitlePrefix(flow);
            Assert(prefix == "PRAHA ĐỔI GIÁ v24.10.14.3", "ReplayLogic AppTitlePrefix strips ' | user' suffix, got: " + prefix);
            Assert(ReplayLogic.TitleMatches("PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Nguyễn Thanh Lâm", "PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Đồng Việt Anh", prefix), "ReplayLogic TitleMatches same app different user");
            Assert(!ReplayLogic.TitleMatches("PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - A", "Notepad", prefix), "ReplayLogic TitleMatches rejects other app");
            TargetAppInfo app = ReplayLogic.DetectTargetAppFromSteps(flow.Steps, prefix);
            Assert(app != null && app.Name == "praha.exe" && app.ExePath == @"C:\Apps\praha.exe", "ReplayLogic detects target app path/name from steps");
            Assert(app.WindowTitle == prefix, "ReplayLogic target app window title uses prefix");

            var actions = new List<LearnAction>
            {
                new LearnAction { Kind = "click", ProcessName = "praha.exe", ProcessPath = @"C:\Apps\praha.exe", WindowTitle = "PRAHA A" },
                new LearnAction { Kind = "key", ProcessName = "praha.exe", ProcessPath = @"C:\Apps\praha.exe", WindowTitle = "PRAHA B" },
                new LearnAction { Kind = "click", ProcessName = "other.exe", ProcessPath = @"C:\Apps\other.exe", WindowTitle = "Other" }
            };
            TargetAppInfo fromActions = ReplayLogic.DetectTargetAppFromActions(actions);
            Assert(fromActions != null && fromActions.Name == "praha.exe", "ReplayLogic detects target app from learn actions (most frequent)");

            var analyzedFlow = new FlowData { LogAnalyzed = true };
            analyzedFlow.Steps.Add(new FlowStep { Id = 1, Kind = "click" });
            Assert(ReplayLogic.CanRunCommand(analyzedFlow, false, false), "ReplayLogic command enabled after log analyzed without visual analysis");
            Assert(!ReplayLogic.CanRunCommand(analyzedFlow, true, false), "ReplayLogic command disabled while busy");
            Assert(!ReplayLogic.CanRunCommand(analyzedFlow, false, true), "ReplayLogic command disabled while recording");
            Assert(!ReplayLogic.CanRunCommand(new FlowData(), false, false), "ReplayLogic command disabled before log analyzed");
            Assert(!ReplayLogic.CanRunCommand(null, false, false), "ReplayLogic command disabled without flow");

            // Same exe can show another window (vd login dialog) — phải khớp cả title, không chỉ process path.
            const string exe = @"\\server\share\DOI_GIA.exe";
            const string mainTitle = "PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Nguyễn Thanh Lâm";
            const string appPrefix = "PRAHA ĐỔI GIÁ v24.10.14.3";
            var mainWin = new WindowInfo
            {
                Hwnd = new IntPtr(10), RootHwnd = new IntPtr(10),
                Title = mainTitle, RootTitle = mainTitle,
                ClassName = "WindowsForms10.Window.8.app.0.30495d1_r8_ad1",
                RootClassName = "WindowsForms10.Window.8.app.0.30495d1_r8_ad1",
                ProcessName = "DOI_GIA.exe", ProcessPath = exe
            };
            var loginWin = new WindowInfo
            {
                Hwnd = new IntPtr(20), RootHwnd = new IntPtr(20),
                Title = "Đăng nhập", RootTitle = "Đăng nhập",
                ClassName = "WindowsForms10.Window.8.app.0.30495d1_r8_ad1",
                RootClassName = "WindowsForms10.Window.8.app.0.30495d1_r8_ad1",
                ProcessName = "DOI_GIA.exe", ProcessPath = exe
            };
            var loginChild = new WindowInfo
            {
                Hwnd = new IntPtr(21), RootHwnd = new IntPtr(20),
                Title = "Mã số lương:", RootTitle = "Đăng nhập",
                ClassName = "WindowsForms10.STATIC.app.0.30495d1_r8_ad1",
                RootClassName = "WindowsForms10.Window.8.app.0.30495d1_r8_ad1",
                ProcessName = "DOI_GIA.exe", ProcessPath = exe
            };
            var target = new TargetAppInfo { Name = "DOI_GIA.exe", ExePath = exe, WindowTitle = appPrefix };
            var mainStep = new FlowStep
            {
                Id = 4, Kind = "click", X = 149, Y = 92,
                WindowTitle = mainTitle, ProcessName = "DOI_GIA.exe", ProcessPath = exe
            };
            Assert(WindowProbe.MatchesTarget(mainWin, target, appPrefix), "WindowProbe target matches main window (title + exe)");
            Assert(!WindowProbe.MatchesTarget(loginWin, target, appPrefix), "WindowProbe target rejects same-exe login window (wrong title)");
            Assert(WindowProbe.MatchesStepWindow(mainWin, mainStep, appPrefix), "WindowProbe step matches main window");
            Assert(WindowProbe.MatchesStepWindow(loginChild, new FlowStep { Id = 5, Kind = "click", WindowTitle = mainTitle, ProcessName = "DOI_GIA.exe", ProcessPath = exe }, appPrefix) == false, "WindowProbe step rejects child of same-exe login window");
            Assert(!WindowProbe.MatchesStepWindow(loginWin, mainStep, appPrefix), "WindowProbe step rejects same-exe different-title window");
            var otherUserStep = new FlowStep { Id = 6, Kind = "type_text", WindowTitle = "PRAHA ĐỔI GIÁ v24.10.14.3 | ADMIN - Đồng Việt Anh", ProcessName = "DOI_GIA.exe", ProcessPath = exe };
            Assert(WindowProbe.MatchesStepWindow(mainWin, otherUserStep, appPrefix), "WindowProbe step accepts same app different user suffix");

            // Relative click coords: replay maps offset to current window origin (window moved between learn and replay).
            var relStep = new FlowStep { Id = 3, Kind = "click", X = 703, Y = 274, WindowTitle = "Cài đặt", HasWindowOffset = true, RelX = 203, RelY = 74 };
            var samePos = new WindowInfo { Left = 500, Top = 200, Width = 1245, Height = 267, Title = "Cài đặt", RootTitle = "Cài đặt" };
            var movedPos = new WindowInfo { Left = 0, Top = 250, Width = 1245, Height = 267, Title = "Cài đặt", RootTitle = "Cài đặt" };
            int rx, ry; bool used;
            ReplayLogic.ResolveClickPoint(relStep, samePos, out rx, out ry, out used);
            Assert(used && rx == 703 && ry == 274, "ReplayLogic relative click same window position -> original point");
            ReplayLogic.ResolveClickPoint(relStep, movedPos, out rx, out ry, out used);
            Assert(used && rx == 203 && ry == 324, "ReplayLogic relative click follows moved window, got (" + rx + "," + ry + ")");
            var desktopStep = new FlowStep { Id = 1, Kind = "click", X = 1021, Y = 736, WindowTitle = "Program Manager", HasWindowOffset = true, RelX = 10, RelY = 10 };
            ReplayLogic.ResolveClickPoint(desktopStep, movedPos, out rx, out ry, out used);
            Assert(!used && rx == 1021 && ry == 736, "ReplayLogic desktop click stays absolute");
            var legacyStep = new FlowStep { Id = 2, Kind = "click", X = 703, Y = 274, WindowTitle = "Cài đặt", HasWindowOffset = false };
            ReplayLogic.ResolveClickPoint(legacyStep, movedPos, out rx, out ry, out used);
            Assert(!used && rx == 703 && ry == 274, "ReplayLogic legacy step without offset falls back to absolute");
            var invalidFg = new WindowInfo { Left = 0, Top = 0, Width = 0, Height = 0, Title = "Cài đặt", RootTitle = "Cài đặt" };
            ReplayLogic.ResolveClickPoint(relStep, invalidFg, out rx, out ry, out used);
            Assert(!used && rx == 703 && ry == 274, "ReplayLogic invalid window rect falls back to absolute");
        }

        private static void TestSessionReset(string tempDir)
        {
            string root = Path.Combine(tempDir, "resetroot");
            Directory.CreateDirectory(Path.Combine(root, "learn"));
            Directory.CreateDirectory(Path.Combine(root, "flows"));
            Directory.CreateDirectory(Path.Combine(root, "explore", "screenshots"));
            Directory.CreateDirectory(Path.Combine(root, "logs"));
            File.WriteAllText(Path.Combine(root, "learn", "last-learn.json"), "{}");
            File.WriteAllText(Path.Combine(root, "flows", "flow.json"), "{}");
            File.WriteAllText(Path.Combine(root, "flows", "last-command-run.json"), "{}");
            File.WriteAllText(Path.Combine(root, "explore", "explore.json"), "{}");
            File.WriteAllText(Path.Combine(root, "explore", "screenshots", "a.png"), "x");
            File.WriteAllText(Path.Combine(root, "explore", "screenshots", "b.png"), "x");
            File.WriteAllText(Path.Combine(root, "logs", "flow.jsonl"), "keep-log");

            Dictionary<string, object> result = SessionReset.ClearAll(root);
            Assert(Convert.ToInt32(result["deleted_files"]) == 4, "SessionReset deletes learn/flow/explore/command files");
            Assert(Convert.ToInt32(result["deleted_screenshots"]) == 2, "SessionReset deletes screenshots");
            Assert(!File.Exists(Path.Combine(root, "learn", "last-learn.json")) &&
                   !File.Exists(Path.Combine(root, "flows", "flow.json")) &&
                   !File.Exists(Path.Combine(root, "explore", "explore.json")), "SessionReset leaves no learn/flow/explore files");
            Assert(File.Exists(Path.Combine(root, "logs", "flow.jsonl")), "SessionReset keeps flow log");
            Assert(Directory.Exists(Path.Combine(root, "learn")) && Directory.Exists(Path.Combine(root, "flows")) &&
                   Directory.Exists(Path.Combine(root, "explore", "screenshots")), "SessionReset keeps data dirs");
        }

        private static async Task RunDetailAnalysisAsync(string imagePath)
        {
            Console.WriteLine("--- detail analysis test (OpenRouter vision, không in key) ---");
            var llm = new OpenRouterClient();
            Assert(llm.IsConfigured, "AI config loaded for detail analysis");
            if (!llm.IsConfigured) return;
            int w, h;
            byte[] jpeg = ScreenCapture.MakeJpegForLlm(imagePath, 1600, out w, out h);
            Console.WriteLine("Detail image -> jpeg " + w + "x" + h);
            DetailAnalysis da = await llm.AnalyzeDetailImageAsync(jpeg,
                "Mặt hàng trong ảnh được kiểm kê những lần nào (giờ kiểm, ID kiểm) và tổng bao nhiêu kus?",
                "Ảnh form Tìm Hàng Chi Tiết");
            Console.WriteLine("Detail ma_hang=" + da.MaHang + " tong_dong=" + da.TongDong + " tong_kus=" + da.TongKus);
            Console.WriteLine("Answer: " + da.Answer);
            Assert(!string.IsNullOrWhiteSpace(da.Answer), "Detail analysis returns answer");
        }

        private static async Task RunAiIntegrationAsync()
        {
            Console.WriteLine("--- AI integration test (gọi OpenRouter thật, không in key) ---");
            var llm = new OpenRouterClient();
            Assert(llm.IsConfigured, "AI config loaded (key SET + vision model)");
            if (!llm.IsConfigured) return;
            var session = new LearnSession { Id = "ai-test" };
            session.Actions.Add(new LearnAction { Kind = "click", X = 500, Y = 300, Button = "left", DelayMs = 300, WindowTitle = "App" });
            session.Actions.Add(new LearnAction { Kind = "type_text", Text = "123456", DelayMs = 500, WindowTitle = "App" });
            session.Actions.Add(new LearnAction { Kind = "key", Vk = 13, Key = "Enter", DelayMs = 200, WindowTitle = "App" });
            session.Actions.Add(new LearnAction { Kind = "click", X = 700, Y = 400, Button = "left", DelayMs = 1000, WindowTitle = "App" });
            var analyzer = new FlowAnalyzer(llm);
            FlowData flow = await analyzer.AnalyzeLearnLogAsync(session);
            Assert(flow != null && flow.Steps.Count == 4, "AI analyze learn log returns 4 steps");
            Console.WriteLine("Flow: " + flow.Name + " | " + flow.Summary);
            foreach (var p in flow.Parameters) Console.WriteLine("  param " + p.Name + " default=" + p.Default);
            foreach (var s in flow.Steps) Console.WriteLine("  step " + s.Id + " " + s.Kind + " vision=" + s.VisionNeeded + " param=" + s.Param + " desc=" + s.Description);
            Assert(flow.Parameters.Exists(p => p.Default == "123456"), "AI identifies search_term parameter default 123456");
            Assert(flow.Steps.Exists(s => s.VisionNeeded), "AI marks at least one vision_needed step");
            CommandPlan plan = await analyzer.InterpretCommandAsync(flow, "tìm hàng 456789 đi rồi click vào ean sản phẩm praha");
            Console.WriteLine("Plan understood=" + plan.Understood + " | " + plan.Summary);
            foreach (var kv in plan.Parameters) Console.WriteLine("  plan param " + kv.Key + "=" + kv.Value);
            foreach (var kv in plan.VisionTargets) Console.WriteLine("  plan vision " + kv.Key + "=" + kv.Value);
            Assert(plan.Understood, "AI understands new command");
            bool mappedSearch = false;
            foreach (var kv in plan.Parameters)
                if (kv.Value != null && kv.Value.Contains("456789")) mappedSearch = true;
            Assert(mappedSearch, "AI maps new search term 456789 to flow parameter");
            Assert(plan.VisionTargets.Count > 0 && new List<string>(plan.VisionTargets.Values).Exists(v => v.IndexOf("praha", StringComparison.OrdinalIgnoreCase) >= 0), "AI maps vision target praha");
        }
    }
}
