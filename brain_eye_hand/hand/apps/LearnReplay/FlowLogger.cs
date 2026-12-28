using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace LearnReplay
{
    /// <summary>
    /// Logger JSONL dùng chung: lock liên tiến trình, giới hạn cứng 500 dòng cuối,
    /// atomic replace khi trim. Không ghi bí mật / base64 ảnh.
    /// </summary>
    public class FlowLogger
    {
        public const int DefaultMaxLines = 500;
        private readonly string _path;
        private readonly int _maxLines;
        private readonly string _traceId;
        private readonly Mutex _mutex;
        private static FlowLogger _shared;
        private static readonly object SharedSync = new object();

        public static FlowLogger Shared
        {
            get
            {
                if (_shared == null)
                {
                    lock (SharedSync)
                    {
                        if (_shared == null)
                        {
                            string dir = Path.Combine(
                                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                "brain_eye_hand", "logs");
                            _shared = new FlowLogger(Path.Combine(dir, "flow.jsonl"), DefaultMaxLines);
                        }
                    }
                }
                return _shared;
            }
        }

        public string LogPath { get { return _path; } }
        public string TraceId { get { return _traceId; } }

        public FlowLogger(string path, int maxLines = DefaultMaxLines, string traceId = null)
        {
            if (string.IsNullOrEmpty(path)) throw new ArgumentNullException("path");
            _path = path;
            _maxLines = maxLines > 0 ? maxLines : DefaultMaxLines;
            _traceId = string.IsNullOrEmpty(traceId)
                ? ("run-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6))
                : traceId;
            string mutexName = "Local\\brain_eye_hand_flow_log_" + Math.Abs(path.ToLowerInvariant().GetHashCode());
            try { _mutex = new Mutex(false, mutexName); }
            catch { _mutex = new Mutex(false, "Local\\brain_eye_hand_flow_log"); }
        }

        public static Dictionary<string, object> MakeError(string code, string message, string stage, bool retryable, Dictionary<string, object> details = null)
        {
            return new Dictionary<string, object>
            {
                { "code", code ?? "error" },
                { "message", message ?? "" },
                { "stage", stage ?? "" },
                { "retryable", retryable },
                { "details", details ?? new Dictionary<string, object>() }
            };
        }

        public void Log(string module, string eventName, string phase, Dictionary<string, object> data = null,
            string frameId = null, string actionId = null, long? latencyMs = null, Dictionary<string, object> error = null)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_path));
                bool lockTaken = false;
                try
                {
                    try { lockTaken = _mutex.WaitOne(5000); } catch (AbandonedMutexException) { lockTaken = true; }
                    if (!lockTaken) return;

                    var lines = new List<string>();
                    int maxSeq = 0;
                    if (File.Exists(_path))
                    {
                        try
                        {
                            foreach (string l in File.ReadAllLines(_path, Encoding.UTF8))
                            {
                                if (string.IsNullOrWhiteSpace(l)) continue;
                                lines.Add(l);
                                Match m = Regex.Match(l, "\"seq\"\\s*:\\s*(\\d+)");
                                if (m.Success)
                                {
                                    int seqVal;
                                    if (int.TryParse(m.Groups[1].Value, out seqVal) && seqVal > maxSeq) maxSeq = seqVal;
                                }
                            }
                        }
                        catch { }
                    }

                    DateTimeOffset now = DateTimeOffset.Now;
                    var record = new Dictionary<string, object>
                    {
                        { "ts", now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz") },
                        { "ts_ms", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() },
                        { "seq", maxSeq + 1 },
                        { "trace_id", _traceId },
                        { "module", module },
                        { "event", eventName },
                        { "phase", phase },
                        { "frame_id", frameId },
                        { "action_id", actionId },
                        { "latency_ms", latencyMs.HasValue ? (object)latencyMs.Value : null },
                        { "error", error != null ? Sanitize(error) : null },
                        { "data", data != null ? Sanitize(data) : new Dictionary<string, object>() }
                    };

                    string line = JsonUtil.Serialize(record);
                    // đảm bảo đúng 1 dòng
                    line = line.Replace("\r", " ").Replace("\n", " ");
                    lines.Add(line);
                    if (lines.Count > _maxLines)
                        lines = lines.GetRange(lines.Count - _maxLines, _maxLines);

                    string tmp = _path + ".tmp_" + Guid.NewGuid().ToString("N");
                    File.WriteAllLines(tmp, lines.ToArray(), new UTF8Encoding(false));
                    if (File.Exists(_path))
                    {
                        try { File.Replace(tmp, _path, null); }
                        catch
                        {
                            File.Copy(tmp, _path, true);
                            try { File.Delete(tmp); } catch { }
                        }
                    }
                    else
                    {
                        File.Move(tmp, _path);
                    }
                }
                finally
                {
                    if (lockTaken) _mutex.ReleaseMutex();
                }
            }
            catch
            {
                // logger fail-safe: không được làm sập app
            }
        }

        private static object Sanitize(object value)
        {
            var dict = value as IDictionary<string, object>;
            if (dict != null)
            {
                var result = new Dictionary<string, object>();
                foreach (var kv in dict)
                {
                    string k = kv.Key;
                    string lower = (k ?? "").ToLowerInvariant();
                    if (lower.Contains("authorization") || lower.Contains("api_key") || lower.Contains("apikey") ||
                        lower.Contains("password") || lower.Contains("secret") || lower.Contains("image_base64") ||
                        lower.Contains("data_url") || lower == "header" || lower == "headers")
                    {
                        string sv = kv.Value as string;
                        // cho phép log trạng thái SET/EMPTY (không phải giá trị bí mật)
                        if (sv == "SET" || sv == "EMPTY") result[k] = sv;
                        else result[k] = "***REDACTED***";
                        continue;
                    }
                    result[k] = Sanitize(kv.Value);
                }
                return result;
            }
            var list = value as System.Collections.IEnumerable;
            if (list != null && !(value is string))
            {
                var result = new List<object>();
                foreach (object item in list) result.Add(Sanitize(item));
                return result;
            }
            string s = value as string;
            if (s != null && s.Length > 8000)
                return s.Substring(0, 8000) + "...(truncated,len=" + s.Length + ")";
            return value;
        }

        /// <summary>Đọc n dòng cuối (cho test/debug).</summary>
        public static string[] ReadLastLines(string path, int n)
        {
            if (!File.Exists(path)) return new string[0];
            string[] all = File.ReadAllLines(path, Encoding.UTF8);
            if (all.Length <= n) return all;
            string[] result = new string[n];
            Array.Copy(all, all.Length - n, result, 0, n);
            return result;
        }
    }
}
