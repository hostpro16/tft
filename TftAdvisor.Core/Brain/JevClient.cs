// Jev Decisions API client (OpenRouter) — follows brain_eye_hand brain/docs/ARCHITECTURE.md §3.
// Jev is a DECISION model: input typed state + questions (Choice/Noul/Score/Box), output typed answers.
// Never logs API key or raw Authorization header.
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using TftAdvisor.Core.Hand;

namespace TftAdvisor.Core.Brain;

public sealed class QuestionsValidation
{
    public bool Ok { get; set; }
    public List<string> Errors { get; set; } = new();

    public JsonArray ErrorsToJson() => new(Errors.Select(e => (JsonNode)JsonValue.Create(e)).ToArray());

    public JsonObject ToJson() => new()
    {
        ["ok"] = Ok,
        ["errors"] = ErrorsToJson(),
    };
}

public sealed class AnswersValidation
{
    public bool Ok { get; set; }
    public List<string> Errors { get; set; } = new();
    public JsonObject Answers { get; set; } = new();

    public JsonArray ErrorsToJson() => new(Errors.Select(e => (JsonNode)JsonValue.Create(e)).ToArray());

    public JsonObject ToJson() => new()
    {
        ["ok"] = Ok,
        ["errors"] = ErrorsToJson(),
    };
}

public interface IJevClient
{
    Task<JsonObject> AskAsync(JsonNode state = null, JsonNode questions = null, string model = null, double minConfidence = 0.6, CancellationToken cancellationToken = default);
    string KeyStatus { get; }
    string Endpoint { get; }
}

public sealed class JevOptions
{
    public string Endpoint { get; set; }
    /// <summary>null = read env OPENROUTER_API_KEY; empty string = explicitly no key.</summary>
    public string ApiKey { get; set; }
    public string Model { get; set; }
    public double? TimeoutMs { get; set; }
    public string LogFile { get; set; }
    public string TraceId { get; set; }
    public FlowLogger Logger { get; set; }
    public HttpMessageHandler Handler { get; set; }
    public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> Sender { get; set; }
    public string TestMarker { get; set; }
    public Func<long> NowMs { get; set; }
}

public sealed class JevClient : IJevClient
{
    public const string DefaultModelName = "typesafe/jev-1.16";
    public const string DefaultBaseUrl = "https://openrouter.ai/api/v1";
    public const double DefaultTimeoutMs = 15000;

    private static readonly HashSet<string> ValidQuestionTypes = new(StringComparer.Ordinal) { "choice", "noul", "score", "box" };
    private static readonly HttpClient SharedHttp = new();

    private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _sender;
    private readonly string _apiKey;
    private readonly string _model;
    private readonly double _timeoutMs;
    private readonly FlowLogger _logger;
    private readonly Func<long> _now;
    private readonly string _testMarker;

    public string Endpoint { get; }
    public string Model => _model;
    public string TraceId { get; }
    public FlowLogger Logger => _logger;
    public string KeyStatus => string.IsNullOrEmpty(_apiKey) ? "EMPTY" : "SET";

    public static string DefaultModel()
    {
        var a = Environment.GetEnvironmentVariable("JEV_MODEL");
        if (!string.IsNullOrEmpty(a)) return a;
        var b = Environment.GetEnvironmentVariable("OPENROUTER_DECISION_MODEL");
        if (!string.IsNullOrEmpty(b)) return b;
        return DefaultModelName;
    }

    public static string DefaultEndpoint()
    {
        var baseUrl = Environment.GetEnvironmentVariable("OPENROUTER_BASE_URL");
        if (string.IsNullOrEmpty(baseUrl)) baseUrl = DefaultBaseUrl;
        return baseUrl.TrimEnd('/') + "/decisions";
    }

    public static double DefaultTimeout()
    {
        var raw = Environment.GetEnvironmentVariable("JEV_TIMEOUT_MS");
        if (!string.IsNullOrEmpty(raw) && double.TryParse(raw, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) && double.IsFinite(v))
            return v;
        return DefaultTimeoutMs;
    }

    public JevClient(JevOptions options = null)
    {
        options ??= new JevOptions();
        Endpoint = options.Endpoint ?? DefaultEndpoint();
        _apiKey = options.ApiKey != null ? options.ApiKey : (Environment.GetEnvironmentVariable("OPENROUTER_API_KEY") ?? "");
        _model = options.Model ?? DefaultModel();
        _timeoutMs = options.TimeoutMs ?? DefaultTimeout();
        var logFile = options.LogFile ?? TftPaths.DefaultFlowLog;
        TraceId = options.TraceId ?? FlowLog.MakeTraceId("brain");
        _logger = options.Logger ?? new FlowLogger(logFile, TraceId, "brain");
        _now = options.NowMs ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        _testMarker = options.TestMarker;
        if (options.Sender != null)
        {
            _sender = options.Sender;
        }
        else if (options.Handler != null)
        {
            _sender = (req, ct) => new HttpMessageInvoker(options.Handler, disposeHandler: false).SendAsync(req, ct);
        }
        else
        {
            _sender = (req, ct) => SharedHttp.SendAsync(req, ct);
        }
    }

    private static string TypeOf(JsonNode node)
    {
        if (node == null) return "";
        var s = Js.GetString(node);
        return (s ?? Js.Str(node)).ToLowerInvariant();
    }

    private static bool IsNum01(JsonNode node)
    {
        return Js.TryNumber(node, out var v) && double.IsFinite(v) && v >= 0 && v <= 1;
    }

    private static bool HasNonNull(JsonObject obj, string key, out JsonNode value)
    {
        if (obj.TryGetPropertyValue(key, out value) && value != null) return true;
        return false;
    }

    private static JsonObject CloneObject(JsonObject o)
    {
        var copy = new JsonObject();
        if (o == null) return copy;
        foreach (var kv in o) copy[kv.Key] = kv.Value?.DeepClone();
        return copy;
    }

    /// <summary>Validate questions shape before sending (pure).</summary>
    public static QuestionsValidation ValidateQuestions(JsonNode questions)
    {
        var errors = new List<string>();
        if (questions is not JsonObject qObj)
            return new QuestionsValidation { Ok = false, Errors = { "questions must be an object map" } };
        if (qObj.Count == 0) errors.Add("at least one question required");
        foreach (var kv in qObj)
        {
            var key = kv.Key;
            if (kv.Value is not JsonObject q)
            {
                errors.Add($"{key}: must be object");
                continue;
            }
            var type = TypeOf(q["type"]);
            if (!ValidQuestionTypes.Contains(type))
            {
                var rawType = q.ContainsKey("type") && q["type"] != null ? Js.Str(q["type"]) : "undefined";
                errors.Add($"{key}: invalid type \"{rawType}\"");
                continue;
            }
            var instructions = q["instructions"] is JsonValue iv && iv.TryGetValue<string>(out var ins) ? ins : null;
            if (instructions == null || string.IsNullOrWhiteSpace(instructions)) errors.Add($"{key}: instructions required");
            if (type == "choice")
            {
                if (q["criteria"] is not JsonObject crit || crit.Count == 0)
                    errors.Add($"{key}: choice requires criteria map with options");
            }
            else if (type == "noul")
            {
                if (q["criteria"] is not JsonObject crit || !crit.ContainsKey("true") || !crit.ContainsKey("false"))
                    errors.Add($"{key}: noul requires criteria {{true,false}}");
            }
            else if (type == "score")
            {
                if (q["criteria"] is not JsonArray arr || arr.Count < 2)
                    errors.Add($"{key}: score requires criteria array (>=2 levels)");
            }
        }
        return new QuestionsValidation { Ok = errors.Count == 0, Errors = errors };
    }

    /// <summary>Validate Jev typed answers against the questions that were asked (pure).</summary>
    public static AnswersValidation ValidateJevAnswers(JsonNode answers, JsonNode questions)
    {
        var errors = new List<string>();
        if (answers is not JsonObject answersObj)
            return new AnswersValidation { Ok = false, Errors = { "answers must be an object" }, Answers = new JsonObject() };
        if (questions is not JsonObject questionsObj)
            return new AnswersValidation { Ok = false, Errors = { "questions missing" }, Answers = new JsonObject() };

        foreach (var kv in questionsObj)
        {
            var key = kv.Key;
            var q = kv.Value as JsonObject;
            var type = TypeOf(q?["type"]);
            var a = answersObj[key] as JsonObject;
            if (a == null)
            {
                errors.Add($"{key}: missing answer");
                continue;
            }
            var at = TypeOf(a["type"]);
            if (at.Length > 0 && at != type)
                errors.Add($"{key}: answer type \"{at}\" != question type \"{type}\"");

            if (type == "choice")
            {
                var options = (q?["criteria"] as JsonObject)?.Select(p => p.Key).ToList() ?? new List<string>();
                var choiceIsString = a["choice"] is JsonValue cv && cv.TryGetValue<string>(out _);
                var choice = Js.GetString(a["choice"]);
                if (!choiceIsString || !options.Contains(choice))
                {
                    var shown = a.ContainsKey("choice") && a["choice"] != null ? Js.Str(a["choice"]) : "undefined";
                    errors.Add($"{key}: choice \"{shown}\" not in options");
                }
                if (HasNonNull(a, "confidence", out var conf) && !IsNum01(conf))
                    errors.Add($"{key}: confidence out of [0,1]");
            }
            else if (type == "noul")
            {
                if (!IsNum01(a["noul"])) errors.Add($"{key}: noul must be number in [0,1]");
            }
            else if (type == "score")
            {
                if (!Js.TryNumber(a["score"], out _)) errors.Add($"{key}: score must be number");
                if (HasNonNull(a, "confidence", out var conf) && !IsNum01(conf))
                    errors.Add($"{key}: confidence out of [0,1]");
            }
            else if (type == "box")
            {
                var b = a["box"] as JsonObject;
                bool okBox = b != null
                    && b["top"] is JsonNode top && IsNum01(top)
                    && b["bottom"] is JsonNode bottom && IsNum01(bottom)
                    && b["left"] is JsonNode left && IsNum01(left)
                    && b["right"] is JsonNode right && IsNum01(right);
                if (okBox)
                {
                    Js.TryNumber(b["top"], out var t);
                    Js.TryNumber(b["bottom"], out var bo);
                    Js.TryNumber(b["left"], out var l);
                    Js.TryNumber(b["right"], out var r);
                    okBox = t <= bo && l <= r;
                }
                if (!okBox) errors.Add($"{key}: box invalid (need top<=bottom, left<=right in [0,1])");
                if (HasNonNull(a, "confidence", out var conf) && !IsNum01(conf))
                    errors.Add($"{key}: confidence out of [0,1]");
            }
        }
        return new AnswersValidation { Ok = errors.Count == 0, Errors = errors, Answers = CloneObject(answersObj) };
    }

    /// <summary>Answer is accepted only if confidence/noul meets threshold and schema valid.</summary>
    public static JsonObject AcceptAnswer(JsonNode answer, double minConfidence = 0.6)
    {
        if (answer is not JsonObject a)
            return new JsonObject { ["accepted"] = false, ["reason"] = "missing_answer" };
        var type = TypeOf(a["type"]);
        if (type == "choice")
        {
            double? c = null;
            if (HasNonNull(a, "confidence", out var confNode) && Js.TryNumber(confNode, out var confVal)) c = confVal;
            else
            {
                var choiceKey = Js.GetString(a["choice"]);
                if (choiceKey != null && a["probabilities"] is JsonObject probs && Js.TryNumber(probs[choiceKey], out var probVal)) c = probVal;
            }
            if (c.HasValue && c.Value < minConfidence)
                return new JsonObject { ["accepted"] = false, ["reason"] = "low_confidence", ["confidence"] = c.Value };
            var choiceStr = Js.GetString(a["choice"]);
            return new JsonObject
            {
                ["accepted"] = !string.IsNullOrEmpty(choiceStr),
                ["choice"] = a["choice"]?.DeepClone(),
                ["confidence"] = c.HasValue ? Js.NumNode(c.Value) : null,
            };
        }
        if (type == "noul")
        {
            Js.TryNumber(a["noul"], out var noulVal);
            var yes = noulVal >= 0.5;
            var confidence = yes ? noulVal : 1 - noulVal;
            if (confidence < minConfidence)
                return new JsonObject { ["accepted"] = false, ["reason"] = "low_confidence", ["confidence"] = confidence };
            return new JsonObject { ["accepted"] = true, ["bool"] = yes, ["confidence"] = confidence };
        }
        if (type == "score")
        {
            return new JsonObject
            {
                ["accepted"] = true,
                ["score"] = a["score"]?.DeepClone(),
                ["confidence"] = a["confidence"]?.DeepClone(),
            };
        }
        if (type == "box")
        {
            return new JsonObject
            {
                ["accepted"] = true,
                ["box"] = a["box"]?.DeepClone(),
                ["confidence"] = a["confidence"]?.DeepClone(),
            };
        }
        return new JsonObject { ["accepted"] = false, ["reason"] = "unknown_type" };
    }

    private long Latency(long t0) => Math.Max(0, _now() - t0);

    private static JsonObject ErrorResult(string code, string message, JsonNode details = null)
    {
        var err = new JsonObject { ["code"] = code, ["message"] = message };
        if (details != null) err["details"] = details;
        return err;
    }

    public async Task<JsonObject> AskAsync(JsonNode state = null, JsonNode questions = null, string model = null, double minConfidence = 0.6, CancellationToken cancellationToken = default)
    {
        var t0 = _now();
        var usedModel = !string.IsNullOrEmpty(model) ? model : _model;
        var qCheck = ValidateQuestions(questions);
        if (!qCheck.Ok)
        {
            var err = new HandError("jev_invalid_questions", "Questions không hợp lệ: " + string.Join("; ", qCheck.Errors), new JsonObject { ["errors"] = qCheck.ErrorsToJson() });
            var latency = Latency(t0);
            _logger.Error("brain.jev.error", err, new JsonObject { ["endpoint"] = Endpoint, ["model"] = usedModel }, latencyMs: latency);
            return new JsonObject
            {
                ["ok"] = false,
                ["error"] = ErrorResult(err.Code, err.Message, err.Details),
                ["latency_ms"] = latency,
            };
        }
        if (string.IsNullOrEmpty(_apiKey))
        {
            var err = new HandError("missing_api_key", "OPENROUTER_API_KEY = EMPTY — không gọi được Jev Decisions API");
            var latency = Latency(t0);
            _logger.Error("brain.jev.error", err, new JsonObject { ["endpoint"] = Endpoint, ["model"] = usedModel, ["OPENROUTER_API_KEY"] = "EMPTY" }, latencyMs: latency);
            return new JsonObject
            {
                ["ok"] = false,
                ["error"] = ErrorResult(err.Code, err.Message),
                ["latency_ms"] = latency,
            };
        }

        var questionKeys = new JsonArray();
        var questionTypes = new JsonObject();
        if (questions is JsonObject qObj)
        {
            foreach (var kv in qObj)
            {
                questionKeys.Add(kv.Key);
                questionTypes[kv.Key] = (kv.Value as JsonObject)?["type"]?.DeepClone();
            }
        }
        var stateKeys = new JsonArray();
        if (state is JsonObject sObj)
        {
            foreach (var kv in sObj) stateKeys.Add(kv.Key);
        }
        _logger.Start("brain.jev.request", new JsonObject
        {
            ["endpoint"] = Endpoint,
            ["model"] = usedModel,
            ["OPENROUTER_API_KEY"] = "SET",
            ["question_keys"] = questionKeys,
            ["question_types"] = questionTypes,
            ["timeout_ms"] = _timeoutMs,
            ["state_keys"] = stateKeys,
        });

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var timeoutInt = (int)Math.Max(1, Math.Min(int.MaxValue, Js.Round(_timeoutMs)));
        cts.CancelAfter(timeoutInt);
        int? status = null;
        try
        {
            var bodyJson = JsonSerializer.Serialize(new JsonObject
            {
                ["model"] = usedModel,
                ["state"] = state?.DeepClone() ?? new JsonObject(),
                ["questions"] = questions?.DeepClone() ?? new JsonObject(),
            }, Js.Compact);
            using var req = new HttpRequestMessage(HttpMethod.Post, Endpoint)
            {
                Content = new StringContent(bodyJson, Encoding.UTF8, "application/json"),
            };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
            using var res = await _sender(req, cts.Token).ConfigureAwait(false);
            status = (int)res.StatusCode;
            var text = res.Content != null ? await res.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false) : "";
            JsonNode bodyNode;
            try
            {
                bodyNode = JsonNode.Parse(text);
            }
            catch
            {
                bodyNode = new JsonObject { ["raw"] = text[..Math.Min(500, text.Length)] };
            }
            var bodyObj = bodyNode as JsonObject;
            var latency = Latency(t0);
            if (!res.IsSuccessStatusCode)
            {
                var code = status == 401 || status == 403 ? "jev_auth_error" : status == 429 ? "jev_rate_limited" : "jev_http_error";
                var details = new JsonObject
                {
                    ["http_status"] = status,
                    ["body_preview"] = text[..Math.Min(300, text.Length)],
                };
                var err = new HandError(code, $"Jev HTTP {status}", details);
                _logger.Error("brain.jev.response", err, new JsonObject
                {
                    ["endpoint"] = Endpoint,
                    ["model"] = usedModel,
                    ["http_status"] = status,
                    ["usage"] = bodyObj?["usage"]?.DeepClone(),
                }, latencyMs: latency);
                return new JsonObject
                {
                    ["ok"] = false,
                    ["error"] = ErrorResult(err.Code, err.Message, details),
                    ["http_status"] = status,
                    ["latency_ms"] = latency,
                };
            }

            var answersNode = bodyObj?["answers"]?.DeepClone();
            var validation = ValidateJevAnswers(answersNode, questions);
            var accepted = new JsonObject();
            var rejected = new JsonObject();
            if (questions is JsonObject questionsForKeys)
            {
                foreach (var kv in questionsForKeys)
                {
                    var key = kv.Key;
                    var ans = validation.Answers[key];
                    if (ans == null || !Js.IsTruthy(ans)) continue;
                    var decision = AcceptAnswer(ans, minConfidence);
                    if (Js.GetBool(decision["accepted"]) == true) accepted[key] = decision;
                    else rejected[key] = decision;
                }
            }
            var modelNode = bodyObj?["model"]?.DeepClone();
            if (!Js.IsTruthy(modelNode)) modelNode = usedModel;
            var providerNode = bodyObj?["provider"]?.DeepClone();
            if (!Js.IsTruthy(providerNode)) providerNode = null;
            var idNode = bodyObj?["id"]?.DeepClone();
            if (!Js.IsTruthy(idNode)) idNode = null;
            var usageNode = bodyObj?["usage"]?.DeepClone();
            if (!Js.IsTruthy(usageNode)) usageNode = null;

            var responseData = new JsonObject
            {
                ["endpoint"] = Endpoint,
                ["model"] = modelNode?.DeepClone(),
                ["provider"] = providerNode?.DeepClone(),
                ["http_status"] = status,
                ["id"] = idNode?.DeepClone(),
                ["answers"] = answersNode?.DeepClone(),
                ["validation"] = validation.ToJson(),
                ["accepted"] = accepted.DeepClone(),
                ["rejected"] = rejected.DeepClone(),
                ["usage"] = usageNode?.DeepClone(),
            };
            if (_testMarker != null) responseData["test"] = _testMarker;
            _logger.Ok("brain.jev.response", responseData, latencyMs: latency);

            var result = new JsonObject
            {
                ["ok"] = validation.Ok && answersNode != null,
                ["answers"] = validation.Answers?.DeepClone() ?? new JsonObject(),
                ["accepted"] = accepted,
                ["rejected"] = rejected,
                ["validation"] = validation.ToJson(),
                ["model"] = modelNode,
                ["provider"] = providerNode,
                ["usage"] = usageNode,
                ["id"] = idNode,
                ["http_status"] = status,
                ["latency_ms"] = latency,
                ["error"] = validation.Ok
                    ? null
                    : new JsonObject
                    {
                        ["code"] = "jev_invalid_answers",
                        ["message"] = "Answers failed validation",
                        ["details"] = new JsonObject { ["errors"] = validation.ErrorsToJson() },
                    },
            };
            return result;
        }
        catch (OperationCanceledException)
        {
            var latency = Latency(t0);
            var callerAborted = cancellationToken.IsCancellationRequested;
            var timedOut = !callerAborted;
            var code = callerAborted ? "cancelled" : timedOut ? "timeout" : "jev_network_error";
            var err = new HandError(code, timedOut ? "timeout" : "cancelled");
            _logger.Error("brain.jev.response", err, new JsonObject
            {
                ["endpoint"] = Endpoint,
                ["model"] = usedModel,
                ["phrase"] = "aborted",
            }, latencyMs: latency);
            return new JsonObject
            {
                ["ok"] = false,
                ["error"] = ErrorResult(code, err.Message),
                ["latency_ms"] = latency,
            };
        }
        catch (Exception e)
        {
            var latency = Latency(t0);
            var aborted = cts.IsCancellationRequested;
            var code = cancellationToken.IsCancellationRequested ? "cancelled" : aborted ? "timeout" : "jev_network_error";
            var message = string.IsNullOrEmpty(e.Message) ? e.GetType().Name : e.Message;
            var err = new HandError(code, message);
            _logger.Error("brain.jev.response", err, new JsonObject
            {
                ["endpoint"] = Endpoint,
                ["model"] = usedModel,
                ["phrase"] = aborted ? "aborted" : "failure",
            }, latencyMs: latency);
            return new JsonObject
            {
                ["ok"] = false,
                ["error"] = ErrorResult(code, message),
                ["latency_ms"] = latency,
            };
        }
    }
}
