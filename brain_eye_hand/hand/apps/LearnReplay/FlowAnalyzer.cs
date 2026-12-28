using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;

namespace LearnReplay
{
    /// <summary>
    /// 3 lần gọi LLM:
    /// 1) Học → Phân tích log → flow có bước/param/vision_needed.
    /// 2) Khám phá → Phân tích ảnh → mô tả vùng quan trọng.
    /// 3) Textbox lệnh mới → hiểu lệnh → params + vision target.
    /// </summary>
    public class FlowAnalyzer
    {
        private readonly OpenRouterClient _llm;

        public FlowAnalyzer(OpenRouterClient llm)
        {
            _llm = llm;
        }

        private void CheckConfigured()
        {
            if (_llm == null || !_llm.IsConfigured)
                throw new InvalidOperationException("Chưa cấu hình OPENROUTER_API_KEY / OPENROUTER_VISION_MODEL trong .env");
        }

        public async Task<FlowData> AnalyzeLearnLogAsync(LearnSession session)
        {
            CheckConfigured();
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            string actionLog = ActionBuilder.DescribeLog(session.Actions);
            FlowLogger.Shared.Log("brain", "brain.analyze.log.start", "start", new Dictionary<string, object>
            {
                { "learn_id", session.Id },
                { "actions_count", session.Actions.Count },
                { "actions_log", actionLog },
                { "model", _llm.Model }
            });

            try
            {
                string systemPrompt =
                    "Bạn là AI phân tích log thao tác người dùng trên Windows để tạo workflow có thể phát lại. " +
                    "Bạn nhận danh sách action đánh số 0..N-1 (click toạ độ màn hình, type_text gõ chữ, key bấm phím). " +
                    "Hãy trả về DUY NHẤT một JSON object đúng schema sau, không markdown, không giải thích:\n" +
                    "{\n" +
                    "  \"name\": \"tên_ngắn_gạch_dưới\",\n" +
                    "  \"summary\": \"mô tả ngắn bằng tiếng Việt việc người dùng vừa làm\",\n" +
                    "  \"parameters\": [ { \"name\": \"ten_tham_so\", \"description\": \"ý nghĩa\", \"default\": \"giá trị đã gõ khi học\" } ],\n" +
                    "  \"steps\": [ { \"action_index\": 0, \"description\": \"mô tả tiếng Việt bước này\", \"vision_needed\": false, \"vision_prompt\": null, \"param\": null } ]\n" +
                    "}\n" +
                    "Luật:\n" +
                    "- steps phải có ĐỦ mọi action_index từ 0 đến N-1, mỗi index đúng 1 lần, giữ nguyên thứ tự.\n" +
                    "- Tham số: giá trị người dùng gõ vào ô nhập liệu mà khi có yêu cầu mới có thể thay đổi (vd từ khoá tìm kiếm, mã hàng, tên hàng) → tạo parameters[] và set step.param = tên tham số đó cho action type_text; default là chữ đã gõ (vd \"123456\").\n" +
                    "- vision_needed=true cho bước mà vị trí/mục tiêu KHÔNG cố định hoặc phụ thuộc nội dung màn hình kết quả (vd click vào một sản phẩm/dòng kết quả cụ thể sau khi tìm kiếm, click theo chữ/nhãn hiển thị). Khi đó vision_prompt mô tả ngắn cần nhìn gì (vd \"dòng sản phẩm có nhãn/EAN praha\").\n" +
                    "- Bước click vào ô cố định, phím Enter/Tab, gõ chữ thì vision_needed=false.\n" +
                    "- Log có thể ghi 'double click left at (x,y)' (bấm đúp 2 lần liên tiếp cùng toạ độ, vd double-click dòng kết quả để mở chi tiết) — giữ nguyên 1 step (action_index tương ứng), KHÔNG tách thành 2 click; nếu mục tiêu phụ thuộc kết quả tìm kiếm thì vision_needed=true.\n" +
                    "- Nếu action click có window rỗng hoặc \"Program Manager\" (click trên desktop/shortcut để mở app) → description ghi rõ là mở/chọn shortcut trên desktop để khởi động app; app sẽ tự ưu tiên mở/focus app đích theo đường dẫn (path trong log) thay vì click mù toạ độ desktop.\n" +
                    "- description viết tiếng Việt dễ hiểu.";

                string userText = "Log thao tác đã học (action_index bắt đầu từ 0):\n" + actionLog +
                                  "\nTổng số action: " + session.Actions.Count + "\nTrả JSON:";

                string content = await _llm.ChatAsync("analyze_learn_log", systemPrompt, userText, OpenRouterClient.DefaultMaxTokens).ConfigureAwait(false);
                string json = JsonUtil.ExtractJsonObject(content);
                var root = JsonUtil.AsDict(JsonUtil.DeserializeObject(json));

                FlowData flow = BuildFlowFromSession(session);
                flow.Name = JsonUtil.GetString(root, "name", flow.Name);
                flow.Summary = JsonUtil.GetString(root, "summary", flow.Summary);

                // parameters
                var llmParams = JsonUtil.GetList(root, "parameters");
                var paramByName = new Dictionary<string, FlowParameter>(StringComparer.OrdinalIgnoreCase);
                flow.Parameters.Clear();
                if (llmParams != null)
                {
                    foreach (object pObj in llmParams)
                    {
                        var pd = pObj as Dictionary<string, object>;
                        if (pd == null) continue;
                        string pname = JsonUtil.GetString(pd, "name");
                        if (string.IsNullOrWhiteSpace(pname)) continue;
                        var fp = new FlowParameter
                        {
                            Name = pname,
                            Description = JsonUtil.GetString(pd, "description", ""),
                            Default = JsonUtil.GetString(pd, "default", "")
                        };
                        flow.Parameters.Add(fp);
                        paramByName[pname] = fp;
                    }
                }

                // steps annotation
                var llmSteps = JsonUtil.GetList(root, "steps");
                var annotated = new Dictionary<int, Dictionary<string, object>>();
                if (llmSteps != null)
                {
                    foreach (object sObj in llmSteps)
                    {
                        var sd = sObj as Dictionary<string, object>;
                        if (sd == null) continue;
                        int idx = JsonUtil.GetInt(sd, "action_index", -1);
                        if (idx >= 0 && idx < flow.Steps.Count) annotated[idx] = sd;
                    }
                }

                for (int i = 0; i < flow.Steps.Count; i++)
                {
                    FlowStep step = flow.Steps[i];
                    Dictionary<string, object> ann;
                    if (annotated.TryGetValue(i, out ann))
                    {
                        step.Description = JsonUtil.GetString(ann, "description", step.Description);
                        step.VisionNeeded = JsonUtil.GetBool(ann, "vision_needed", false);
                        step.VisionPrompt = JsonUtil.GetString(ann, "vision_prompt");
                        step.Param = JsonUtil.GetString(ann, "param");
                    }
                    // bảo đảm type_text có tham số để thay khi ra lệnh mới
                    if (step.Kind == "type_text")
                    {
                        if (string.IsNullOrWhiteSpace(step.Param))
                        {
                            string pname = "text_step_" + i;
                            step.Param = pname;
                            if (!paramByName.ContainsKey(pname))
                            {
                                var fp = new FlowParameter
                                {
                                    Name = pname,
                                    Description = "Giá trị gõ ở bước " + i + " (" + step.Description + ")",
                                    Default = step.Text
                                };
                                flow.Parameters.Add(fp);
                                paramByName[pname] = fp;
                            }
                        }
                        else
                        {
                            FlowParameter fp;
                            if (!paramByName.TryGetValue(step.Param, out fp))
                            {
                                fp = new FlowParameter { Name = step.Param, Description = "Giá trị gõ ở bước " + i, Default = step.Text };
                                flow.Parameters.Add(fp);
                                paramByName[step.Param] = fp;
                            }
                            if (string.IsNullOrEmpty(fp.Default)) fp.Default = step.Text;
                        }
                    }
                    if (step.VisionNeeded && string.IsNullOrWhiteSpace(step.VisionPrompt))
                        step.VisionPrompt = step.Description;
                }

                flow.LogAnalyzed = true;
                flow.LogAnalyzedAt = DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
                flow.VisualAnalyzed = false;
                flow.VisualAnalyzedAt = null;
                flow.VisualSummary = null;
                flow.UpdatedAt = flow.LogAnalyzedAt;
                DataStore.Save(AppPaths.FlowFile, flow);
                string skillDir = SkillStore.SaveSkill(flow, session);

                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("brain", "brain.analyze.log.ok", "ok", new Dictionary<string, object>
                {
                    { "flow_name", flow.Name },
                    { "skill_name", flow.SkillName },
                    { "skill_slug", flow.SkillSlug },
                    { "skill_dir", skillDir },
                    { "summary", flow.Summary },
                    { "target_app", flow.TargetApp != null ? new Dictionary<string, object>
                        {
                            { "name", flow.TargetApp.Name }, { "exe_path", flow.TargetApp.ExePath },
                            { "window_title", flow.TargetApp.WindowTitle }, { "window_class", flow.TargetApp.WindowClass }
                        } : null },
                    { "parameters", flow.Parameters.ConvertAll(p => (object)new Dictionary<string, object>
                        { { "name", p.Name }, { "default", p.Default } }) },
                    { "steps_count", flow.Steps.Count },
                    { "vision_steps", flow.Steps.FindAll(s => s.VisionNeeded).Count }
                }, null, null, ms);
                return flow;
            }
            catch (Exception ex)
            {
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("brain", "brain.analyze.log.start", "error", null, null, null, ms,
                    FlowLogger.MakeError("analyze_log_failed", ex.Message, "FlowAnalyzer.AnalyzeLearnLogAsync", true,
                        new Dictionary<string, object> { { "learn_id", session.Id } }));
                throw;
            }
        }

        private static FlowData BuildFlowFromSession(LearnSession session)
        {
            string skillName = string.IsNullOrWhiteSpace(session.SkillName) ? "" : session.SkillName.Trim();
            var flow = new FlowData
            {
                SourceLearnId = session.Id,
                SkillName = skillName.Length > 0 ? skillName : null,
                SkillSlug = skillName.Length > 0 ? SkillStore.Slugify(skillName) : null,
                Name = skillName.Length > 0 ? SkillStore.Slugify(skillName) : "learned_flow",
                Summary = "Flow học từ " + session.Actions.Count + " hành động."
            };
            for (int i = 0; i < session.Actions.Count; i++)
            {
                LearnAction a = session.Actions[i];
                var step = new FlowStep
                {
                    Id = i + 1,
                    ActionIndex = i,
                    Kind = a.Kind,
                    X = a.X,
                    Y = a.Y,
                    ClickCount = a.ClickCount > 0 ? a.ClickCount : 1,
                    RelX = a.RelX,
                    RelY = a.RelY,
                    HasWindowOffset = a.HasWindowOffset,
                    WindowLeft = a.WindowLeft,
                    WindowTop = a.WindowTop,
                    WindowWidth = a.WindowWidth,
                    WindowHeight = a.WindowHeight,
                    Button = a.Button ?? "left",
                    Vk = a.Vk,
                    Key = a.Key,
                    Modifiers = a.Modifiers,
                    Text = a.Text,
                    DelayMs = a.DelayMs,
                    WindowTitle = a.WindowTitle,
                    WindowClass = a.WindowClass,
                    ProcessId = a.ProcessId,
                    ProcessName = a.ProcessName,
                    ProcessPath = a.ProcessPath,
                    Description = a.Describe(),
                    VisionNeeded = false
                };
                flow.Steps.Add(step);
            }
            string prefix = ReplayLogic.AppTitlePrefix(flow);
            flow.TargetApp = ReplayLogic.DetectTargetAppFromSteps(flow.Steps, prefix);
            if (flow.TargetApp != null && string.IsNullOrEmpty(flow.TargetApp.WindowTitle))
                flow.TargetApp.WindowTitle = prefix;
            return flow;
        }

        public async Task<FlowData> AnalyzeWithScreenshotsAsync(FlowData flow, ExploreData explore)
        {
            CheckConfigured();
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            FlowLogger.Shared.Log("brain", "brain.analyze.vision.start", "start", new Dictionary<string, object>
            {
                { "flow_name", flow.Name },
                { "shots_count", explore != null && explore.Shots != null ? explore.Shots.Count : 0 },
                { "model", _llm.Model }
            });

            try
            {
                string systemPrompt =
                    "Bạn là AI phân tích ảnh chụp màn hình ở các bước quan trọng của một workflow đã học. " +
                    "Bạn nhận mô tả flow + ảnh chụp tại từng bước có vision_needed=true. " +
                    "Hãy quan sát ảnh và trả về DUY NHẤT JSON object đúng schema, không markdown:\n" +
                    "{\n" +
                    "  \"summary\": \"tóm tắt những gì nhìn thấy ở các bước quan trọng\",\n" +
                    "  \"steps\": [ { \"step_index\": 0, \"visual_description\": \"mô tả cụ thể vùng/mục tiêu quan trọng trông như thế nào (chữ, màu, vị trí tương đối, hàng/cột)\", \"anchors\": [\"từ khoá/nhãn nhìn thấy\"], \"target_hint\": \"gợi ý để tìm lại mục tiêu này khi nội dung thay đổi\" } ]\n" +
                    "}\n" +
                    "Luật: step_index là index 0-based của bước trong flow; chỉ trả các bước vision_needed. Mô tả bằng tiếng Việt, cụ thể để lần sau tìm đúng mục tiêu tương tự.";

                var parts = new List<Dictionary<string, object>>();
                string flowText = JsonUtil.Serialize(flow, false);
                if (flowText.Length > 12000) flowText = flowText.Substring(0, 12000) + "...(truncated)";
                parts.Add(new Dictionary<string, object>
                {
                    { "type", "text" },
                    { "text", "Flow JSON:\n" + flowText + "\n\nCác ảnh chụp tại bước quan trọng:" }
                });

                if (explore != null && explore.Shots != null)
                {
                    foreach (ExploreShot shot in explore.Shots)
                    {
                        if (string.IsNullOrEmpty(shot.Path) || !File.Exists(shot.Path)) continue;
                        int w, h;
                        byte[] jpeg = ScreenCapture.MakeJpegForLlm(shot.Path, 1280, out w, out h);
                        parts.Add(new Dictionary<string, object>
                        {
                            { "type", "text" },
                            { "text", "Ảnh bước step_index=" + shot.StepIndex + " | step_id=" + shot.StepId + " | mô tả=" + (shot.Description ?? "") + " | vision_prompt=" + (shot.VisionPrompt ?? "") }
                        });
                        parts.Add(new Dictionary<string, object>
                        {
                            { "type", "image_url" },
                            { "image_url", new Dictionary<string, object>
                                { { "url", "data:image/jpeg;base64," + Convert.ToBase64String(jpeg) } }
                            }
                        });
                    }
                }

                parts.Add(new Dictionary<string, object> { { "type", "text" }, { "text", "Trả JSON phân tích ảnh:" } });

                string content = await _llm.ChatAsync("analyze_visual", systemPrompt, parts, OpenRouterClient.DefaultMaxTokens).ConfigureAwait(false);
                string json = JsonUtil.ExtractJsonObject(content);
                var root = JsonUtil.AsDict(JsonUtil.DeserializeObject(json));
                flow.VisualSummary = JsonUtil.GetString(root, "summary", "");

                var llmSteps = JsonUtil.GetList(root, "steps");
                if (llmSteps != null)
                {
                    foreach (object sObj in llmSteps)
                    {
                        var sd = sObj as Dictionary<string, object>;
                        if (sd == null) continue;
                        int idx = JsonUtil.GetInt(sd, "step_index", -1);
                        if (idx < 0 || idx >= flow.Steps.Count) continue;
                        FlowStep step = flow.Steps[idx];
                        step.VisualDescription = JsonUtil.GetString(sd, "visual_description");
                        step.TargetHint = JsonUtil.GetString(sd, "target_hint");
                        var anchors = JsonUtil.GetList(sd, "anchors");
                        step.VisualAnchors = new List<string>();
                        if (anchors != null)
                            foreach (object a in anchors) if (a != null) step.VisualAnchors.Add(Convert.ToString(a));
                    }
                }

                flow.VisualAnalyzed = true;
                flow.VisualAnalyzedAt = DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
                flow.UpdatedAt = flow.VisualAnalyzedAt;
                DataStore.Save(AppPaths.FlowFile, flow);
                SkillStore.SaveSkill(flow);

                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("brain", "brain.analyze.vision.ok", "ok", new Dictionary<string, object>
                {
                    { "skill_name", flow.SkillName },
                    { "skill_slug", flow.SkillSlug },
                    { "summary", flow.VisualSummary },
                    { "steps", flow.Steps.ConvertAll(s => (object)new Dictionary<string, object>
                        {
                            { "index", s.ActionIndex }, { "id", s.Id }, { "vision_needed", s.VisionNeeded },
                            { "visual_description", s.VisualDescription }, { "target_hint", s.TargetHint }
                        }) }
                }, null, null, ms);
                return flow;
            }
            catch (Exception ex)
            {
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("brain", "brain.analyze.vision.start", "error", null, null, null, ms,
                    FlowLogger.MakeError("analyze_visual_failed", ex.Message, "FlowAnalyzer.AnalyzeWithScreenshotsAsync", true, null));
                throw;
            }
        }

        /// <summary>TASK-01-ONLY: heuristic tiếng Việt theo từ khoá kiểm kê (kus/bao nhiêu/lần nào…) để bật analyze_detail.</summary>
        private static bool LooksLikeDetailQuestion(string command)
        {
            if (string.IsNullOrWhiteSpace(command)) return false;
            string c = command.ToLowerInvariant();
            return c.Contains("?") || c.Contains("bao nhiêu") || c.Contains("lần nào") ||
                   c.Contains("những lần") || c.Contains("tổng ") || c.Contains("kus") || c.Contains("chi tiết");
        }

        public async Task<CommandPlan> InterpretCommandAsync(FlowData flow, string command)
        {
            CheckConfigured();
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            FlowLogger.Shared.Log("brain", "brain.command.interpret.start", "start", new Dictionary<string, object>
            {
                { "flow_name", flow.Name },
                { "command", command },
                { "model", _llm.Model }
            });
            try
            {
                string systemPrompt =
                    "Bạn là AI điều phối một macro đã học. Bạn nhận flow JSON (các bước + parameters + mô tả ảnh) và yêu cầu mới của người dùng bằng tiếng Việt. " +
                    "Hãy xác định người dùng muốn thay tham số nào và ở bước vision_needed nào cần tìm mục tiêu gì trong ảnh mới. " +
                    "Trả về DUY NHẤT JSON object đúng schema, không markdown:\n" +
                    "{\n" +
                    "  \"understood\": true,\n" +
                    "  \"summary\": \"tóm tắt bạn hiểu yêu cầu mới là gì bằng tiếng Việt\",\n" +
                    "  \"parameters\": { \"tên_tham_so\": \"giá trị mới\" },\n" +
                    "  \"vision_targets\": { \"step_index\": \"mô tả mục tiêu cần tìm/click trong ảnh ở bước đó\" },\n" +
                    "  \"analyze_detail\": true,\n" +
                    "  \"detail_question\": \"câu hỏi cụ thể cần đọc từ cửa sổ chi tiết mở ra sau bước vision\"\n" +
                    "}\n" +
                    "Luật:\n" +
                    "- parameters: chỉ dùng đúng tên tham số có trong flow.parameters; giá trị mới lấy từ yêu cầu người dùng (vd 'tìm hàng 456789' → search_term='456789').\n" +
                    "- vision_targets: key là step_index (0-based) của bước vision_needed cần đổi mục tiêu; value mô tả rõ mục tiêu mới dựa theo yêu cầu (vd 'sản phẩm có EAN/nhãn praha'), dùng cả visual_description/anchors của bước nếu có.\n" +
                    "- analyze_detail: true khi người dùng hỏi thông tin cần đọc từ cửa sổ chi tiết/mới mở ra sau bước vision (vd 'kiểm kê những lần nào', 'tổng bao nhiêu kus', 'xem chi tiết hàng...'). App sẽ chụp ảnh cửa sổ mới mở sau bước vision và nhờ vision đọc bảng để trả lời — KHÔNG được nói 'không thể trả lời' nếu thông tin nằm trong cửa sổ chi tiết đó.\n" +
                    "- detail_question: câu hỏi cụ thể sẽ gửi cho vision đọc ảnh cửa sổ chi tiết (kèm mã hàng mới và các thông tin cần tìm như lần kiểm kê/giờ kiểm/ID kiểm/tổng kus). Nếu analyze_detail=false thì để null hoặc \"\".\n" +
                    "- Nếu yêu cầu không thể thực hiện bằng flow này, set understood=false và giải thích trong summary.\n" +
                    "- Không bịa thêm bước không có trong flow. Chỉ trả JSON.";

                string flowJson = JsonUtil.Serialize(flow, false);
                if (flowJson.Length > 16000) flowJson = flowJson.Substring(0, 16000) + "...(truncated)";
                string userText = "Flow JSON:\n" + flowJson + "\n\nYêu cầu mới của người dùng: " + command + "\nTrả JSON:";
                string content = await _llm.ChatAsync("interpret_command", systemPrompt, userText, OpenRouterClient.DefaultMaxTokens).ConfigureAwait(false);
                string json = JsonUtil.ExtractJsonObject(content);
                var root = JsonUtil.AsDict(JsonUtil.DeserializeObject(json));

                var plan = new CommandPlan
                {
                    Understood = JsonUtil.GetBool(root, "understood", false),
                    Summary = JsonUtil.GetString(root, "summary", ""),
                    AnalyzeDetail = JsonUtil.GetBool(root, "analyze_detail", false),
                    DetailQuestion = JsonUtil.GetString(root, "detail_question", "")
                };
                // Fallback: câu hỏi rõ ràng về chi tiết thì bật đọc ảnh chi tiết dù LLM quên field analyze_detail.
                if (!plan.AnalyzeDetail && LooksLikeDetailQuestion(command))
                {
                    plan.AnalyzeDetail = true;
                    if (string.IsNullOrWhiteSpace(plan.DetailQuestion)) plan.DetailQuestion = command;
                }
                var pd = JsonUtil.GetDict(root, "parameters");
                if (pd != null)
                    foreach (var kv in pd)
                        plan.Parameters[kv.Key] = kv.Value == null ? "" : Convert.ToString(kv.Value);
                var vd = JsonUtil.GetDict(root, "vision_targets");
                if (vd != null)
                    foreach (var kv in vd)
                        plan.VisionTargets[kv.Key] = kv.Value == null ? "" : Convert.ToString(kv.Value);

                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("brain", "brain.command.interpret.ok", "ok", new Dictionary<string, object>
                {
                    { "understood", plan.Understood },
                    { "summary", plan.Summary },
                    { "parameters", plan.Parameters },
                    { "vision_targets", plan.VisionTargets }
                }, null, null, ms);
                return plan;
            }
            catch (Exception ex)
            {
                long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                FlowLogger.Shared.Log("brain", "brain.command.interpret.start", "error", null, null, null, ms,
                    FlowLogger.MakeError("interpret_command_failed", ex.Message, "FlowAnalyzer.InterpretCommandAsync", true, null));
                throw;
            }
        }
    }
}
