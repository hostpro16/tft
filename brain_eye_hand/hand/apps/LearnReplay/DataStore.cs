using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

namespace LearnReplay
{
    /// <summary>Đường dẫn dữ liệu cục bộ + đọc/ghi JSON.</summary>
    public static class AppPaths
    {
        public static string Root
        {
            get
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "brain_eye_hand");
            }
        }
        public static string LearnDir { get { return Path.Combine(Root, "learn"); } }
        public static string FlowDir { get { return Path.Combine(Root, "flows"); } }
        public static string ExploreDir { get { return Path.Combine(Root, "explore"); } }
        public static string ScreenshotDir { get { return Path.Combine(ExploreDir, "screenshots"); } }
        public static string LearnFile { get { return Path.Combine(LearnDir, "last-learn.json"); } }
        public static string FlowFile { get { return Path.Combine(FlowDir, "flow.json"); } }
        public static string ExploreFile { get { return Path.Combine(ExploreDir, "explore.json"); } }
        public static string LogFile { get { return Path.Combine(Root, "logs", "flow.jsonl"); } }

        /// <summary>Tìm repo TFT (C:\Dev\tft) để lưu kĩ năng vào data/skills cho app này.</summary>
        public static string FindTftRoot()
        {
            try
            {
                string env = Environment.GetEnvironmentVariable("TFT_ROOT");
                if (!string.IsNullOrWhiteSpace(env) && Directory.Exists(env)) return env;
                string dir = AppDomain.CurrentDomain.BaseDirectory;
                for (int i = 0; i < 12 && !string.IsNullOrEmpty(dir); i++)
                {
                    if (File.Exists(Path.Combine(dir, "TftAdvisor.slnx")) ||
                        Directory.Exists(Path.Combine(dir, "data", "kb")))
                        return dir;
                    DirectoryInfo parent = Directory.GetParent(dir);
                    if (parent == null) break;
                    dir = parent.FullName;
                }
            }
            catch { }
            return null;
        }

        public static string TftRoot { get { return FindTftRoot(); } }

        public static string SkillsDir
        {
            get
            {
                string tft = FindTftRoot();
                if (!string.IsNullOrEmpty(tft)) return Path.Combine(tft, "data", "skills");
                return Path.Combine(Root, "skills");
            }
        }

        public static string SkillDir(string slug)
        {
            return Path.Combine(SkillsDir, slug);
        }

        public static void Ensure()
        {
            Directory.CreateDirectory(LearnDir);
            Directory.CreateDirectory(FlowDir);
            Directory.CreateDirectory(ExploreDir);
            Directory.CreateDirectory(ScreenshotDir);
            Directory.CreateDirectory(SkillsDir);
            Directory.CreateDirectory(Path.GetDirectoryName(LogFile));
        }
    }

    public static class DataStore
    {
        public static void Save<T>(string path, T value)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string json = JsonUtil.Serialize(value, true);
            string tmp = path + ".tmp";
            File.WriteAllText(tmp, json, new System.Text.UTF8Encoding(false));
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
        }

        public static T Load<T>(string path) where T : class
        {
            if (!File.Exists(path)) return null;
            try
            {
                return JsonUtil.Deserialize<T>(File.ReadAllText(path));
            }
            catch { return null; }
        }
    }

    /// <summary>
    /// Mỗi task học xong = 1 kĩ năng cho TFT app: data/skills/&lt;slug&gt;/flow.json + meta.json (+ learn.json).
    /// </summary>
    public static class SkillStore
    {
        public static string Slugify(string name)
        {
            string s = (name ?? "").Trim().ToLowerInvariant();
            if (s.Length == 0) return "skill";
            string formD = s.Normalize(NormalizationForm.FormD);
            var sb = new StringBuilder();
            bool lastDash = false;
            foreach (char ch in formD)
            {
                var cat = CharUnicodeInfo.GetUnicodeCategory(ch);
                if (cat == UnicodeCategory.NonSpacingMark) continue;
                if (ch == 'đ' || ch == 'Đ') { sb.Append('d'); lastDash = false; continue; }
                if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9'))
                {
                    sb.Append(ch); lastDash = false;
                }
                else if (!lastDash && sb.Length > 0)
                {
                    sb.Append('-'); lastDash = true;
                }
            }
            string slug = sb.ToString().Trim('-');
            return slug.Length > 0 ? slug : "skill";
        }

        public static string SaveSkill(FlowData flow, LearnSession session = null)
        {
            if (flow == null) return null;
            string name = flow.SkillName;
            if (string.IsNullOrWhiteSpace(name) && session != null) name = session.SkillName;
            if (string.IsNullOrWhiteSpace(name)) name = flow.Name;
            if (string.IsNullOrWhiteSpace(name)) name = "skill";
            string slug = Slugify(name);
            flow.SkillName = name;
            flow.SkillSlug = slug;
            string dir = AppPaths.SkillDir(slug);
            Directory.CreateDirectory(dir);
            flow.UpdatedAt = flow.UpdatedAt ?? DateTimeOffset.Now.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
            DataStore.Save(Path.Combine(dir, "flow.json"), flow);
            if (session != null) DataStore.Save(Path.Combine(dir, "learn.json"), session);

            var paramList = new List<object>();
            if (flow.Parameters != null)
            {
                foreach (FlowParameter p in flow.Parameters)
                {
                    paramList.Add(new Dictionary<string, object>
                    {
                        { "name", p.Name }, { "description", p.Description }, { "default", p.Default }
                    });
                }
            }
            var meta = new Dictionary<string, object>
            {
                { "schema", 1 },
                { "name", name },
                { "slug", slug },
                { "source_learn_id", flow.SourceLearnId },
                { "summary", flow.Summary ?? "" },
                { "parameters", paramList },
                { "steps_count", flow.Steps != null ? flow.Steps.Count : 0 },
                { "vision_steps", flow.Steps != null ? flow.Steps.FindAll(s => s.VisionNeeded).Count : 0 },
                { "logged_analyzed", flow.LogAnalyzed },
                { "visual_analyzed", flow.VisualAnalyzed },
                { "target_app", flow.TargetApp != null ? new Dictionary<string, object>
                    {
                        { "name", flow.TargetApp.Name }, { "exe_path", flow.TargetApp.ExePath },
                        { "window_title", flow.TargetApp.WindowTitle }, { "window_class", flow.TargetApp.WindowClass }
                    } : null },
                { "flow_file", "flow.json" },
                { "updated_at", flow.UpdatedAt },
            };
            DataStore.Save(Path.Combine(dir, "meta.json"), meta);
            return dir;
        }
    }
}
