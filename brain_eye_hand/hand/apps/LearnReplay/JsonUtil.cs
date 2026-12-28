using System;
using System.Collections;
using System.Collections.Generic;
using System.Web.Script.Serialization;

namespace LearnReplay
{
    /// <summary>Tiện ích JSON dùng JavaScriptSerializer (.NET Framework).</summary>
    public static class JsonUtil
    {
        private static readonly JavaScriptSerializer Serializer = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public static string Serialize(object value, bool indented = false)
        {
            lock (Serializer)
            {
                string s = Serializer.Serialize(value);
                if (!indented) return s;
                return PrettyPrint(s);
            }
        }

        public static T Deserialize<T>(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) throw new ArgumentException("JSON rỗng");
            lock (Serializer)
            {
                return Serializer.Deserialize<T>(json);
            }
        }

        public static object DeserializeObject(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) throw new ArgumentException("JSON rỗng");
            lock (Serializer)
            {
                return Serializer.DeserializeObject(json);
            }
        }

        public static Dictionary<string, object> AsDict(object obj)
        {
            return obj as Dictionary<string, object>;
        }

        public static string GetString(Dictionary<string, object> d, string key, string fallback = null)
        {
            if (d == null) return fallback;
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return fallback;
            return Convert.ToString(v);
        }

        public static bool GetBool(Dictionary<string, object> d, string key, bool fallback = false)
        {
            if (d == null) return fallback;
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return fallback;
            if (v is bool) return (bool)v;
            bool b;
            if (bool.TryParse(Convert.ToString(v), out b)) return b;
            return fallback;
        }

        public static int GetInt(Dictionary<string, object> d, string key, int fallback = 0)
        {
            if (d == null) return fallback;
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return fallback;
            try { return Convert.ToInt32(v); } catch { return fallback; }
        }

        public static double GetDouble(Dictionary<string, object> d, string key, double fallback = 0)
        {
            if (d == null) return fallback;
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return fallback;
            try { return Convert.ToDouble(v); } catch { return fallback; }
        }

        public static List<object> GetList(Dictionary<string, object> d, string key)
        {
            if (d == null) return null;
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return null;
            var list = v as List<object>;
            if (list != null) return list;
            // JavaScriptSerializer trả mảng JSON dưới dạng object[]/ArrayList
            var il = v as System.Collections.IList;
            if (il != null)
            {
                var result = new List<object>();
                foreach (object item in il) result.Add(item);
                return result;
            }
            return null;
        }

        public static Dictionary<string, object> GetDict(Dictionary<string, object> d, string key)
        {
            if (d == null) return null;
            object v;
            if (!d.TryGetValue(key, out v) || v == null) return null;
            return v as Dictionary<string, object>;
        }

        /// <summary>Lấy object JSON đầu tiên trong text (bỏ markdown fence, text bao quanh).</summary>
        public static string ExtractJsonObject(string content)
        {
            if (string.IsNullOrWhiteSpace(content)) throw new InvalidOperationException("Nội dung LLM rỗng");
            string s = content.Trim();
            // bỏ ```json ... ```
            if (s.StartsWith("```"))
            {
                int nl = s.IndexOf('\n');
                if (nl >= 0) s = s.Substring(nl + 1);
                int endFence = s.LastIndexOf("```", StringComparison.Ordinal);
                if (endFence >= 0) s = s.Substring(0, endFence);
                s = s.Trim();
            }
            int start = s.IndexOf('{');
            if (start < 0) throw new InvalidOperationException("Không thấy JSON object trong trả lời LLM");
            int depth = 0;
            bool inString = false;
            bool escape = false;
            for (int i = start; i < s.Length; i++)
            {
                char c = s[i];
                if (inString)
                {
                    if (escape) { escape = false; continue; }
                    if (c == '\\') { escape = true; continue; }
                    if (c == '"') inString = false;
                    continue;
                }
                if (c == '"') { inString = true; continue; }
                if (c == '{') depth++;
                else if (c == '}')
                {
                    depth--;
                    if (depth == 0) return s.Substring(start, i - start + 1);
                }
            }
            throw new InvalidOperationException("JSON không đóng ngoặc đầy đủ");
        }

        /// <summary>Pretty-print tối giản (chỉ thêm xuống dòng/thụt lề ngoài string).</summary>
        public static string PrettyPrint(string json)
        {
            if (string.IsNullOrEmpty(json)) return json;
            var sb = new System.Text.StringBuilder();
            int indent = 0;
            bool inString = false, escape = false;
            foreach (char c in json)
            {
                if (inString)
                {
                    sb.Append(c);
                    if (escape) escape = false;
                    else if (c == '\\') escape = true;
                    else if (c == '"') inString = false;
                    continue;
                }
                if (c == '"') { inString = true; sb.Append(c); continue; }
                if (c == '{' || c == '[')
                {
                    sb.Append(c); sb.Append('\n'); indent++; sb.Append(' ', indent * 2);
                }
                else if (c == '}' || c == ']')
                {
                    sb.Append('\n'); indent = Math.Max(0, indent - 1); sb.Append(' ', indent * 2); sb.Append(c);
                }
                else if (c == ',') { sb.Append(c); sb.Append('\n'); sb.Append(' ', indent * 2); }
                else sb.Append(c);
            }
            return sb.ToString();
        }

        public static string ShortHash(string s)
        {
            if (s == null) return null;
            using (var sha = System.Security.Cryptography.SHA256.Create())
            {
                byte[] bytes = System.Text.Encoding.UTF8.GetBytes(s);
                byte[] hash = sha.ComputeHash(bytes);
                var sb = new System.Text.StringBuilder();
                for (int i = 0; i < Math.Min(8, hash.Length); i++) sb.Append(hash[i].ToString("x2"));
                return sb.ToString();
            }
        }
    }
}
