using System;
using System.Collections.Generic;
using System.IO;

namespace LearnReplay
{
    /// <summary>Đọc .env cục bộ (không bao giờ log giá trị bí mật).</summary>
    public static class DotEnv
    {
        private static readonly object Sync = new object();
        private static Dictionary<string, string> _values;
        private static string _path;

        public static string EnvPath
        {
            get
            {
                EnsureLoaded();
                return _path;
            }
        }

        public static string Get(string name, string fallback = "")
        {
            EnsureLoaded();
            string v;
            if (_values != null && _values.TryGetValue(name, out v) && !string.IsNullOrEmpty(v))
                return v.Trim();
            string env = Environment.GetEnvironmentVariable(name);
            if (!string.IsNullOrEmpty(env)) return env.Trim();
            return fallback;
        }

        public static bool Has(string name)
        {
            return !string.IsNullOrEmpty(Get(name));
        }

        private static void EnsureLoaded()
        {
            if (_values != null) return;
            lock (Sync)
            {
                if (_values != null) return;
                var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                string path = FindEnvFile();
                _path = path;
                if (path != null)
                {
                    try
                    {
                        foreach (string raw in File.ReadAllLines(path))
                        {
                            string line = raw.Trim();
                            if (line.Length == 0 || line.StartsWith("#")) continue;
                            int idx = line.IndexOf('=');
                            if (idx <= 0) continue;
                            string key = line.Substring(0, idx).Trim();
                            string val = line.Substring(idx + 1).Trim();
                            if (val.Length >= 2 && ((val[0] == '"' && val[val.Length - 1] == '"') ||
                                                    (val[0] == '\'' && val[val.Length - 1] == '\'')))
                                val = val.Substring(1, val.Length - 2);
                            dict[key] = val;
                        }
                    }
                    catch { }
                }
                _values = dict;
            }
        }

        private static string FindEnvFile()
        {
            try
            {
                string dir = AppDomain.CurrentDomain.BaseDirectory;
                for (int i = 0; i < 8 && !string.IsNullOrEmpty(dir); i++)
                {
                    string candidate = Path.Combine(dir, ".env");
                    if (File.Exists(candidate)) return candidate;
                    DirectoryInfo parent = Directory.GetParent(dir);
                    if (parent == null) break;
                    dir = parent.FullName;
                }
                string cwd = Environment.CurrentDirectory;
                if (!string.IsNullOrEmpty(cwd))
                {
                    string candidate = Path.Combine(cwd, ".env");
                    if (File.Exists(candidate)) return candidate;
                }
            }
            catch { }
            return null;
        }
    }
}
