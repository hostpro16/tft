using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace TftAdvisor.Core;

public static class SessionStore
{
    public static SessionState NewSession(long? startedAt = null) => new()
    {
        Id = "g" + (startedAt ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()),
        StartedAt = startedAt ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
    };

    public static string SessionFile(string id) => Path.Combine(Config.SessionsDir, id + ".json");

    public static void Save(SessionState session)
    {
        try
        {
            Directory.CreateDirectory(Config.SessionsDir);
            File.WriteAllText(SessionFile(session.Id), JsonSerializer.Serialize(session, Config.JsonPretty), Encoding.UTF8);
        }
        catch (Exception e) { Log.Warn("saveSession()", "không lưu được session: " + e.Message); }
    }

    public static SessionState Load(string id)
    {
        try
        {
            var p = SessionFile(id);
            if (File.Exists(p)) return JsonSerializer.Deserialize<SessionState>(File.ReadAllText(p), Config.JsonOpts) ?? NewSession();
        }
        catch { }
        return NewSession();
    }
}

public static class MatchSetup
{
    public static string MarkerFile => Path.Combine(Config.Root, "data", "next-match.json");

    public sealed class PreparedMatch
    {
        public string SessionId { get; set; }
        public int? MatchNumber { get; set; }
        public long RequestedAt { get; set; }
        public string Note { get; set; }
    }

    public static PreparedMatch Read()
    {
        try
        {
            if (!File.Exists(MarkerFile)) return null;
            return JsonSerializer.Deserialize<PreparedMatch>(File.ReadAllText(MarkerFile), Config.JsonOpts);
        }
        catch { return null; }
    }

    public static PreparedMatch Consume()
    {
        var p = Read();
        if (p == null) return null;
        try { File.Delete(MarkerFile); } catch { }
        return p;
    }
}

public static class History
{
    private static string SafeId(string s)
    {
        var sb = new StringBuilder();
        foreach (var c in s ?? "unknown") sb.Append(char.IsLetterOrDigit(c) || c == '.' || c == '_' || c == '-' ? c : '_');
        return sb.ToString();
    }
    public static string MatchDir(string sessionId) => Path.Combine(Config.HistoryDir, SafeId(sessionId));

    public static string MaxRoundId(string a, string b)
    {
        (int stage, int round)? Parse(string s)
        {
            var m = System.Text.RegularExpressions.Regex.Match(s ?? "", @"^(\d+)-(\d+)$");
            return m.Success ? (int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value)) : null;
        }
        var pa = Parse(a); var pb = Parse(b);
        if (pa == null) return pb != null ? b : a;
        if (pb == null) return a;
        return pa.Value.stage > pb.Value.stage || (pa.Value.stage == pb.Value.stage && pa.Value.round >= pb.Value.round) ? a : b;
    }

    public static List<JsonObject> ListMatches()
    {
        var res = new List<JsonObject>();
        try
        {
            if (!Directory.Exists(Config.HistoryDir)) return res;
            foreach (var dir in Directory.GetDirectories(Config.HistoryDir))
            {
                var f = Path.Combine(dir, "match.json");
                if (!File.Exists(f)) continue;
                try
                {
                    if (JsonUtil.ParseFile(f) is JsonObject o)
                    {
                        o["dir"] = Path.GetFileName(dir);
                        res.Add(o);
                    }
                }
                catch { }
            }
        }
        catch { }
        return res.OrderBy(m => JsonUtil.Num(m, "matchNumber") ?? 0).ToList();
    }

    public static List<string> ReadLessonLines()
    {
        var f = Path.Combine(Config.HistoryDir, "lessons.jsonl");
        try { return File.Exists(f) ? File.ReadAllLines(f).Where(l => !string.IsNullOrWhiteSpace(l)).ToList() : new(); }
        catch { return new(); }
    }

    public static int CountLessons() => ReadLessonLines().Count;

    public static int NextMatchNumber()
    {
        var matches = ListMatches();
        int max = 0;
        foreach (var m in matches) max = Math.Max(max, (int)(JsonUtil.Num(m, "matchNumber") ?? 0));
        return max + 1;
    }

    public static void RecordEvent(string sessionId, object ev)
    {
        try
        {
            var d = MatchDir(sessionId);
            Directory.CreateDirectory(d);
            var line = JsonSerializer.Serialize(new { ts = DateTime.UtcNow.ToString("o"), ev }, Config.JsonOpts);
            File.AppendAllText(Path.Combine(d, "events.jsonl"), line + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }

    public static void WriteLessonsMd()
    {
        try
        {
            Directory.CreateDirectory(Config.HistoryDir);
            var lessons = ReadLessonLines();
            var lines = new List<string> { "# Bài học tích luỹ qua các ván", "", $"Cập nhật: {DateTime.UtcNow:o} · Tổng: {lessons.Count} bài học", "" };
            if (lessons.Count == 0) lines.Add("_(chưa có bài học nào)_");
            else lines.AddRange(lessons);
            File.WriteAllText(Path.Combine(Config.HistoryDir, "LESSONS.md"), string.Join("\n", lines) + "\n", Encoding.UTF8);
        }
        catch { }
    }

    public static void WriteIndex()
    {
        try
        {
            Directory.CreateDirectory(Config.HistoryDir);
            var matches = ListMatches();
            var lines = new List<string>
            {
                "# Lịch sử các ván TFT Quân Sư", "",
                $"Cập nhật: {DateTime.UtcNow:o} · Tổng ván: {matches.Count} · Tổng bài học: {CountLessons()}", "",
                "| Ván | Bắt đầu | Trạng thái | Thời lượng | Cuối ván | Lý do dừng |", "|---|---|---|---|---|---|",
            };
            foreach (var m in matches)
            {
                var fin = JsonUtil.Obj(m, "final");
                var start = JsonUtil.Num(m, "startedAt");
                var when = start != null ? DateTimeOffset.FromUnixTimeMilliseconds((long)start).LocalDateTime.ToString("g", CultureInfo.GetCultureInfo("vi-VN")) : "?";
                lines.Add($"| #{JsonUtil.Num(m, "matchNumber") ?? 0} | {when} | {JsonUtil.Str(m, "status") ?? "?"} | {Math.Round((JsonUtil.Num(m, "durationMs") ?? 0) / 1000)}s | {JsonUtil.Str(fin, "roundId") ?? "-"} · lv{JsonUtil.Num(fin, "level") ?? 0} · {JsonUtil.Num(fin, "gold") ?? 0}v · {JsonUtil.Num(fin, "hp") ?? 0}hp | {JsonUtil.Str(m, "stopReason") ?? "-"} |");
            }
            File.WriteAllText(Path.Combine(Config.HistoryDir, "INDEX.md"), string.Join("\n", lines) + "\n", Encoding.UTF8);
        }
        catch { }
    }

    public static (int matchNumber, string matchId, int previousMatches, int lessonsCount, string dir, string indexFile) StartMatch(string sessionId, long? startedAt = null, int? matchNumber = null, string kbPatch = null)
    {
        int n = matchNumber ?? NextMatchNumber();
        long st = startedAt ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var d = MatchDir(sessionId);
        Directory.CreateDirectory(d);
        var match = new JsonObject
        {
            ["id"] = sessionId, ["matchNumber"] = n, ["status"] = "playing", ["startedAt"] = st,
            ["endedAt"] = null, ["durationMs"] = null, ["kbPatch"] = kbPatch, ["stopReason"] = null, ["final"] = null, ["stats"] = null,
        };
        File.WriteAllText(Path.Combine(d, "match.json"), match.ToJsonString(Config.JsonPretty), Encoding.UTF8);
        RecordEvent(sessionId, new { type = "match-start", matchNumber = n, startedAt = st, kbPatch });
        WriteIndex();
        Log.Info("history", "bắt đầu ghi lịch sử ván", new { matchNumber = n, matchId = sessionId, previousMatches = Math.Max(0, n - 1), lessonsCount = CountLessons(), dir = d });
        return (n, sessionId, Math.Max(0, n - 1), CountLessons(), d, Path.Combine(Config.HistoryDir, "INDEX.md"));
    }

    public static void FinalizeMatch(string sessionId, string reason, GameState state = null, object stats = null)
    {
        try
        {
            var d = MatchDir(sessionId);
            var file = Path.Combine(d, "match.json");
            if (!File.Exists(file)) return;
            var match = JsonUtil.ParseFile(file) as JsonObject;
            if (match == null || JsonUtil.Str(match, "status") == "finished") return;
            long endedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var started = (long?)(JsonUtil.Num(match, "startedAt") ?? endedAt) ?? endedAt;
            match["status"] = "finished";
            match["endedAt"] = endedAt;
            match["durationMs"] = Math.Max(0, endedAt - started);
            match["stopReason"] = reason;
            match["final"] = state == null ? null : new JsonObject
            {
                ["roundId"] = state.RoundId, ["stage"] = state.Stage, ["level"] = state.Level, ["gold"] = state.Gold, ["hp"] = state.Hp, ["screenType"] = state.ScreenType,
            };
            match["stats"] = stats == null ? null : JsonSerializer.SerializeToNode(stats, Config.JsonOpts);
            File.WriteAllText(file, match.ToJsonString(Config.JsonPretty), Encoding.UTF8);
            RecordEvent(sessionId, new { type = "match-end", reason, final = match["final"], stats = match["stats"] });
            WriteIndex();
            Log.Ok("history", "chốt lịch sử ván", new { matchId = sessionId, matchNumber = JsonUtil.Num(match, "matchNumber"), reason });
        }
        catch (Exception e) { Log.Warn("history", "lỗi chốt lịch sử ván: " + e.Message); }
    }

    public static JsonObject RecordLesson(string text, string kind = "lesson", string matchId = null, int? matchNumber = null)
    {
        var trimmed = (text ?? "").Trim();
        if (trimmed.Length == 0) throw new ArgumentException("Lesson text rỗng");
        Directory.CreateDirectory(Config.HistoryDir);
        var entry = new JsonObject
        {
            ["ts"] = DateTime.UtcNow.ToString("o"), ["kind"] = kind, ["matchId"] = matchId, ["matchNumber"] = matchNumber, ["text"] = trimmed, ["evidence"] = null,
        };
        File.AppendAllText(Path.Combine(Config.HistoryDir, "lessons.jsonl"), entry.ToJsonString() + Environment.NewLine, Encoding.UTF8);
        WriteLessonsMd();
        WriteIndex();
        return entry;
    }

    public static (int kept, int removed) PruneHistory(int keep = 100)
    {
        var all = ListMatches();
        int removeCount = Math.Max(0, all.Count - keep);
        foreach (var m in all.Take(removeCount))
        {
            try { Directory.Delete(MatchDir(JsonUtil.Str(m, "id") ?? JsonUtil.Str(m, "dir")), true); } catch { }
        }
        if (removeCount > 0) WriteIndex();
        return (Math.Min(all.Count, keep), removeCount);
    }
}
