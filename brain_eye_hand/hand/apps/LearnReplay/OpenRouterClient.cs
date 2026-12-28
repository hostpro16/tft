using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading.Tasks;

namespace LearnReplay
{
    /// <summary>Gọi OpenRouter chat/completions (vision/chat model phụ cho phân tích log + tìm mục tiêu).</summary>
    public class OpenRouterClient
    {
        private static readonly HttpClient Http = CreateHttp();
        private readonly string _apiKey;
        private readonly string _baseUrl;
        private readonly string _model;

        public const int DefaultMaxTokens = 8192;
        public const int MaxRetryMaxTokens = 16384;

        public string Model { get { return _model; } }
        public bool IsConfigured { get { return !string.IsNullOrEmpty(_apiKey) && !string.IsNullOrEmpty(_model); } }

        /// <summary>Quyết định tăng max_tokens khi LLM bị cắt (finish_reason=length); trả 0 nếu không retry.</summary>
        public static int ResolveRetryMaxTokens(string finishReason, int maxTokens, bool alreadyRetried)
        {
            if (!string.Equals(finishReason, "length", StringComparison.OrdinalIgnoreCase) || alreadyRetried) return 0;
            int next = maxTokens * 2;
            if (next > MaxRetryMaxTokens) next = MaxRetryMaxTokens;
            return next > maxTokens ? next : 0;
        }

        public const string DefaultVisionModel = "deepseek/deepseek-v4.1-flash-1214";

        public OpenRouterClient()
        {
            _apiKey = DotEnv.Get("OPENROUTER_API_KEY");
            _baseUrl = DotEnv.Get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1").TrimEnd('/');
            _model = DotEnv.Get("OPENROUTER_VISION_MODEL");
            if (string.IsNullOrEmpty(_model)) _model = DotEnv.Get("OPENROUTER_MODEL");
            if (string.IsNullOrEmpty(_model)) _model = DefaultVisionModel;
        }

        private static HttpClient CreateHttp()
        {
            var client = new HttpClient();
            client.Timeout = TimeSpan.FromSeconds(180);
            return client;
        }

        public async Task<string> ChatAsync(string purpose, string systemPrompt, object userContent, int maxTokens = DefaultMaxTokens)
        {
            if (string.IsNullOrEmpty(_apiKey)) throw new InvalidOperationException("Thiếu OPENROUTER_API_KEY trong .env");
            if (string.IsNullOrEmpty(_model)) throw new InvalidOperationException("Thiếu OPENROUTER_VISION_MODEL trong .env");

            var contentParts = userContent as List<Dictionary<string, object>>;
            int imageCount = 0;
            int promptChars = 0;
            if (contentParts != null)
            {
                foreach (var p in contentParts)
                {
                    if (p.ContainsKey("type") && Convert.ToString(p["type"]) == "image_url") imageCount++;
                    else if (p.ContainsKey("text")) promptChars += Convert.ToString(p["text"]).Length;
                }
            }
            else if (userContent is string)
            {
                promptChars = ((string)userContent).Length;
            }

            var userMessageContent = contentParts != null ? (object)contentParts : userContent;
            string url = _baseUrl + "/chat/completions";
            long t0 = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            bool alreadyRetried = false;
            int effectiveMaxTokens = maxTokens > 0 ? maxTokens : DefaultMaxTokens;

            while (true)
            {
                var body = new Dictionary<string, object>
                {
                    { "model", _model },
                    { "messages", new List<Dictionary<string, object>>
                        {
                            new Dictionary<string, object> { { "role", "system" }, { "content", systemPrompt } },
                            new Dictionary<string, object> { { "role", "user" }, { "content", userMessageContent } }
                        }
                    },
                    { "max_tokens", effectiveMaxTokens },
                    { "reasoning", new Dictionary<string, object> { { "effort", "low" } } }
                };

                FlowLogger.Shared.Log("brain", "brain.llm.request", "start", new Dictionary<string, object>
                {
                    { "purpose", purpose },
                    { "endpoint", url },
                    { "model", _model },
                    { "max_tokens", effectiveMaxTokens },
                    { "attempt", alreadyRetried ? 2 : 1 },
                    { "image_count", imageCount },
                    { "prompt_chars", promptChars }
                });

                try
                {
                    string json = JsonUtil.Serialize(body);
                    using (var req = new HttpRequestMessage(HttpMethod.Post, url))
                    {
                        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
                        req.Headers.TryAddWithoutValidation("HTTP-Referer", "https://github.com/hostpro16/brain_eye_hand");
                        req.Headers.TryAddWithoutValidation("X-Title", "LearnReplay");
                        req.Content = new StringContent(json, Encoding.UTF8, "application/json");
                        using (var resp = await Http.SendAsync(req).ConfigureAwait(false))
                        {
                            string respText = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
                            long ms = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                            if (!resp.IsSuccessStatusCode)
                            {
                                string snippet = respText != null && respText.Length > 700 ? respText.Substring(0, 700) : respText;
                                FlowLogger.Shared.Log("brain", "brain.llm.response", "error", new Dictionary<string, object>
                                {
                                    { "purpose", purpose },
                                    { "http_status", (int)resp.StatusCode },
                                    { "response_snippet", snippet }
                                }, null, null, ms,
                                    FlowLogger.MakeError("llm_http_error", "HTTP " + (int)resp.StatusCode, "OpenRouterClient.ChatAsync", true,
                                        new Dictionary<string, object> { { "body", snippet } }));
                                throw new InvalidOperationException("OpenRouter HTTP " + (int)resp.StatusCode + ": " + snippet);
                            }

                            object parsed = JsonUtil.DeserializeObject(respText);
                            var root = JsonUtil.AsDict(parsed);
                            string content = null;
                            string finishReason = null;
                            string reasoningLen = null;
                            object usageObj = null;
                            var choices = JsonUtil.GetList(root, "choices");
                            if (choices != null && choices.Count > 0)
                            {
                                var c0 = choices[0] as Dictionary<string, object>;
                                finishReason = JsonUtil.GetString(c0, "finish_reason");
                                var msg = JsonUtil.GetDict(c0, "message");
                                content = JsonUtil.GetString(msg, "content");
                                string reasoning = JsonUtil.GetString(msg, "reasoning");
                                if (!string.IsNullOrEmpty(reasoning)) reasoningLen = reasoning.Length.ToString();
                            }
                            root.TryGetValue("usage", out usageObj);
                            var respLog = new Dictionary<string, object>
                            {
                                { "purpose", purpose },
                                { "http_status", (int)resp.StatusCode },
                                { "model_returned", JsonUtil.GetString(root, "model") },
                                { "finish_reason", finishReason },
                                { "max_tokens", effectiveMaxTokens },
                                { "image_count", imageCount },
                                { "content_length", content != null ? content.Length : 0 },
                                { "content", content },
                                { "reasoning_chars", reasoningLen },
                                { "usage", usageObj }
                            };
                            FlowLogger.Shared.Log("brain", "brain.llm.response", "ok", respLog, null, null, ms);

                            int retryTokens = ResolveRetryMaxTokens(finishReason, effectiveMaxTokens, alreadyRetried);
                            if (retryTokens > 0)
                            {
                                FlowLogger.Shared.Log("brain", "brain.llm.retry", "warn", new Dictionary<string, object>
                                {
                                    { "purpose", purpose },
                                    { "reason", "finish_reason_length" },
                                    { "finish_reason", finishReason },
                                    { "old_max_tokens", effectiveMaxTokens },
                                    { "new_max_tokens", retryTokens },
                                    { "content_length", content != null ? content.Length : 0 },
                                    { "reasoning_chars", reasoningLen }
                                }, null, null, ms);
                                alreadyRetried = true;
                                effectiveMaxTokens = retryTokens;
                                continue;
                            }
                            if (string.Equals(finishReason, "length", StringComparison.OrdinalIgnoreCase))
                                throw new InvalidOperationException("LLM trả JSON bị cắt vì hết token (finish_reason=length, max_tokens=" + effectiveMaxTokens +
                                    ", content_length=" + (content != null ? content.Length : 0) + "). Hãy tăng max_tokens hoặc giảm reasoning.");
                            if (string.IsNullOrEmpty(content))
                                throw new InvalidOperationException("LLM trả content rỗng (finish_reason=" + finishReason + "). Có thể cần tăng max_tokens hoặc giảm reasoning.");
                            return content;
                        }
                    }
                }
                catch (Exception ex)
                {
                    if (!(ex is InvalidOperationException && ex.Message.StartsWith("OpenRouter HTTP")))
                    {
                        long msErr = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - t0;
                        FlowLogger.Shared.Log("brain", "brain.llm.request", "error", new Dictionary<string, object>
                        {
                            { "purpose", purpose },
                            { "model", _model }
                        }, null, null, msErr, FlowLogger.MakeError("llm_error", ex.Message, "OpenRouterClient.ChatAsync", true, null));
                    }
                    throw;
                }
            }
        }

        public async Task<ViResult> LocateTargetAsync(byte[] jpegBytes, string targetDescription, string flowContext)
        {
            string systemPrompt =
                "Bạn là bộ phận thị giác cho một macro trên Windows. Bạn nhìn ảnh chụp màn hình và tìm vị trí một mục tiêu. " +
                "Chỉ trả về JSON đúng dạng: {\"found\": true/false, \"x_norm\": 0..1, \"y_norm\": 0..1, \"confidence\": 0..1, \"seen_text\": \"...\"} " +
                "Trong đó x_norm/y_norm là toạ độ chuẩn hoá từ góc trên-trái của ảnh (x=0 mép trái, x=1 mép phải, y=0 mép trên, y=1 mép dưới), " +
                "trỏ vào giữa mục tiêu cần click. Không giải thích gì thêm ngoài JSON.";
            string userText =
                "Ngữ cảnh flow: " + (flowContext ?? "") + "\n" +
                "Mục tiêu cần tìm và click: " + (targetDescription ?? "") + "\n" +
                "Hãy trả JSON.";
            var parts = new List<Dictionary<string, object>>
            {
                new Dictionary<string, object> { { "type", "text" }, { "text", userText } },
                new Dictionary<string, object>
                {
                    { "type", "image_url" },
                    { "image_url", new Dictionary<string, object>
                        {
                            { "url", "data:image/jpeg;base64," + Convert.ToBase64String(jpegBytes) }
                        }
                    }
                }
            };
            string content = await ChatAsync("locate_target", systemPrompt, parts, DefaultMaxTokens).ConfigureAwait(false);
            string json = JsonUtil.ExtractJsonObject(content);
            var obj = JsonUtil.AsDict(JsonUtil.DeserializeObject(json));
            var res = new ViResult
            {
                Found = JsonUtil.GetBool(obj, "found", false),
                XNorm = JsonUtil.GetDouble(obj, "x_norm", -1),
                YNorm = JsonUtil.GetDouble(obj, "y_norm", -1),
                Confidence = JsonUtil.GetDouble(obj, "confidence", 0),
                SeenText = JsonUtil.GetString(obj, "seen_text")
            };
            return res;
        }

        /// <summary>
        /// TASK-01-ONLY: đọc bảng kiểm kê PRAHA trong ảnh cửa sổ chi tiết (Mã Hàng/Tên Hàng/Số Lượng/Công Thức/
        /// Vị Trí/Giờ Kiểm/ID Kiểm, tổng dòng/tổng kus) và trả lời câu hỏi người dùng (JSON answer + tổng).
        /// Task #02+ cần prompt/schema analyzer riêng (xem TASKS.md).
        /// </summary>
        public async Task<DetailAnalysis> AnalyzeDetailImageAsync(byte[] jpegBytes, string question, string context)
        {
            string systemPrompt =
                "Bạn là bộ phận đọc ảnh chụp cửa sổ chi tiết của một ứng dụng Windows (WinForms). " +
                "Trong ảnh thường có ô mã hàng, nhãn tổng số dòng/tổng kus và bảng các dòng kiểm kê (cột Mã Hàng, Tên Hàng, Số Lượng, Công Thức, Vị Trí, Giờ Kiểm, ID Kiểm). " +
                "Hãy đọc kỹ, chính xác từng chữ số trong ảnh (đối chiếu mã hàng ở ô nhập với cột Mã Hàng). " +
                "Trả về DUY NHẤT JSON object đúng dạng sau, không markdown, không giải thích ngoài JSON:\n" +
                "{\"ma_hang\":\"mã hàng đọc được\",\"tong_dong\":số_dòng,\"tong_kus\":tổng_kus_số,\"lan_kiem_ke\":[{\"so_luong\":số,\"cong_thuc\":\"...\",\"vi_tri\":\"...\",\"gio_kiem\":\"...\",\"id_kiem\":\"...\"}],\"answer\":\"câu trả lời tiếng Việt ngắn gọn cho câu hỏi\"}\n" +
                "Quy tắc:\n" +
                "- answer trả lời trực tiếp câu hỏi: nêu các lần kiểm kê (ngày giờ Giờ Kiểm + ID Kiểm, có thể gộp các dòng cùng Giờ Kiểm/ID Kiểm và cộng số lượng nếu hợp lý) và tổng số kus đọc từ nhãn tổng (nếu có) hoặc cộng cột Số Lượng.\n" +
                "- Không bịa số/ngày không thấy trong ảnh; nếu ảnh mờ/không thấy thì nói rõ trong answer.\n" +
                "- tong_kus và tong_dong là số (không chứa dấu chấm/space phân cách nghìn).";
            string userText =
                "Ngữ cảnh: " + (context ?? "") + "\n" +
                "Câu hỏi cần trả lời từ ảnh: " + (question ?? "") + "\n" +
                "Trả JSON:";
            var parts = new List<Dictionary<string, object>>
            {
                new Dictionary<string, object> { { "type", "text" }, { "text", userText } },
                new Dictionary<string, object>
                {
                    { "type", "image_url" },
                    { "image_url", new Dictionary<string, object>
                        {
                            { "url", "data:image/jpeg;base64," + Convert.ToBase64String(jpegBytes) }
                        }
                    }
                }
            };
            string content = await ChatAsync("analyze_detail", systemPrompt, parts, DefaultMaxTokens).ConfigureAwait(false);
            string json = JsonUtil.ExtractJsonObject(content);
            var root = JsonUtil.AsDict(JsonUtil.DeserializeObject(json));
            var res = new DetailAnalysis
            {
                Answer = JsonUtil.GetString(root, "answer", ""),
                MaHang = JsonUtil.GetString(root, "ma_hang", ""),
                TongDong = JsonUtil.GetInt(root, "tong_dong", 0),
                TongKus = JsonUtil.GetDouble(root, "tong_kus", 0),
                RawJson = json,
                Question = question
            };
            return res;
        }
    }
}
