using System;
using System.Collections.Generic;
using System.IO;

namespace LearnReplay
{
    /// <summary>Xóa sạch dữ liệu của phiên học cũ (learn / flow / explore / screenshots / command run).</summary>
    public static class SessionReset
    {
        public static Dictionary<string, object> ClearAll(string dataRoot)
        {
            var result = new Dictionary<string, object>
            {
                { "data_root", dataRoot },
                { "deleted_files", 0 },
                { "deleted_screenshots", 0 },
                { "errors", 0 }
            };
            string[] dirs = new string[]
            {
                Path.Combine(dataRoot, "learn"),
                Path.Combine(dataRoot, "flows"),
                Path.Combine(dataRoot, "explore")
            };
            int deletedFiles = 0, deletedShots = 0, errors = 0;
            foreach (string dir in dirs)
            {
                if (!Directory.Exists(dir)) continue;
                try
                {
                    string[] files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories);
                    foreach (string f in files)
                    {
                        try
                        {
                            File.Delete(f);
                            if (f.IndexOf("screenshots", StringComparison.OrdinalIgnoreCase) >= 0) deletedShots++;
                            else deletedFiles++;
                        }
                        catch { errors++; }
                    }
                }
                catch { errors++; }
            }
            result["deleted_files"] = deletedFiles;
            result["deleted_screenshots"] = deletedShots;
            result["errors"] = errors;
            return result;
        }
    }
}
