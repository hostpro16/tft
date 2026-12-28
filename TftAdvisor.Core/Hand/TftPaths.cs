// Repo-root + path resolution for the Hand layer (port of src/config.mjs ROOT + env defaults).
using System.Text.RegularExpressions;

namespace TftAdvisor.Core.Hand;

public static class TftPaths
{
    public static Regex GameWindowRegex { get; } =
        new(Environment.GetEnvironmentVariable("TFT_HAND_WINDOW_RE") is { Length: > 0 } custom
                ? custom
                : @"^(?:TFT|Teamfight Tactics|League of Legends)\b",
            RegexOptions.Compiled);

    /// <summary>Repo root: env TFT_ROOT, else nearest ancestor of AppContext.BaseDirectory containing "data/kb".</summary>
    public static string Root
    {
        get
        {
            var envRoot = Environment.GetEnvironmentVariable("TFT_ROOT");
            if (!string.IsNullOrWhiteSpace(envRoot)) return Path.GetFullPath(envRoot);
            var found = FindAncestor(AppContext.BaseDirectory);
            if (found != null) return found;
            found = FindAncestor(Directory.GetCurrentDirectory());
            return found ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", ".."));
        }
    }

    private static string FindAncestor(string start)
    {
        try
        {
            var dir = new DirectoryInfo(Path.GetFullPath(start));
            while (dir != null)
            {
                if (Directory.Exists(Path.Combine(dir.FullName, "data", "kb"))) return dir.FullName;
                dir = dir.Parent;
            }
        }
        catch
        {
            // ignore invalid path
        }
        return null;
    }

    public static string DefaultFlowLog
    {
        get
        {
            var env = Environment.GetEnvironmentVariable("TFT_HAND_LOG");
            return !string.IsNullOrWhiteSpace(env) ? env : Path.Combine(Root, "data", "logs", "hand-flow.jsonl");
        }
    }

    public static string DefaultProfilePath
    {
        get
        {
            var env = Environment.GetEnvironmentVariable("TFT_HAND_PROFILE");
            return !string.IsNullOrWhiteSpace(env) ? env : Path.Combine(Root, "data", "hand", "profile.json");
        }
    }

    public static bool DryRunEnv => Environment.GetEnvironmentVariable("TFT_HAND_DRY") == "1";
}
