using System.Text;
using System.Text.Json.Nodes;
using TftAdvisor.Core;

namespace TftAdvisor.Cli;

public static class Program
{
    public static async Task<int> Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        var cmd = args.FirstOrDefault() ?? "help";
        var rest = args.Skip(1).ToList();
        switch (cmd)
        {
            case "sync":
                try
                {
                    var meta = await MetaSync.RunSyncAsync(force: rest.Contains("--force"), log: Console.WriteLine);
                    Console.WriteLine($"[sync] OK set={JsonUtil.Str(meta, "set")} patch={JsonUtil.Str(meta, "patch")}");
                    return 0;
                }
                catch (Exception e) { Console.Error.WriteLine("[sync] LỖI: " + e.Message); return 1; }
            case "setup-match":
            {
                var note = rest.FirstOrDefault() ?? "";
                var session = SessionStore.NewSession();
                var n = History.NextMatchNumber();
                var markerDir = Path.Combine(Config.Root, "data");
                Directory.CreateDirectory(markerDir);
                var marker = new JsonObject
                {
                    ["sessionId"] = session.Id, ["matchNumber"] = n, ["requestedAt"] = session.StartedAt, ["note"] = note,
                };
                File.WriteAllText(MatchSetup.MarkerFile, marker.ToJsonString(Config.JsonPretty), Encoding.UTF8);
                SessionStore.Save(session);
                Console.WriteLine($"🆕 Đã setup Ván #{n} — session {session.Id}");
                Console.WriteLine($"   Marker: {MatchSetup.MarkerFile}");
                Console.WriteLine($"   Bài học tích luỹ: {History.CountLessons()} (data/history/LESSONS.md)");
                Console.WriteLine("👉 Vào trận, tới thời điểm quan trọng (planning/augment/carousel) rồi bấm 🎯 Phân tích (F8).");
                return 0;
            }
            case "history":
            {
                var sub = rest.FirstOrDefault() ?? "list";
                if (sub == "list")
                {
                    var matches = History.ListMatches();
                    foreach (var m in matches)
                    {
                        var fin = JsonUtil.Obj(m, "final");
                        Console.WriteLine($"#{JsonUtil.Num(m, "matchNumber") ?? 0} | {JsonUtil.Str(m, "status") ?? "?"} | {JsonUtil.Str(fin, "roundId") ?? "-"} lv{JsonUtil.Num(fin, "level") ?? 0} {JsonUtil.Num(fin, "gold") ?? 0}v {JsonUtil.Num(fin, "hp") ?? 0}hp | {JsonUtil.Str(m, "stopReason") ?? "-"}");
                    }
                    if (matches.Count == 0) Console.WriteLine("(chưa có ván nào)");
                    return 0;
                }
                if (sub == "lessons")
                {
                    var lines = History.ReadLessonLines();
                    Console.WriteLine($"Tổng {lines.Count} bài học:");
                    foreach (var l in lines) Console.WriteLine(l);
                    return 0;
                }
                if (sub == "note")
                {
                    var text = string.Join(" ", rest.Skip(1));
                    var e = History.RecordLesson(text);
                    Console.WriteLine("✅ Đã ghi bài học: " + JsonUtil.Str(e, "text"));
                    return 0;
                }
                Console.Error.WriteLine("Dùng: tft-cli history list|lessons|note \"...\"");
                return 2;
            }
            default:
                Console.WriteLine("TFT Quân Sư CLI (C#)\n" +
                    "  dotnet run --project TftAdvisor.Cli -- sync [--force]\n" +
                    "  dotnet run --project TftAdvisor.Cli -- setup-match \"ghi chú\"\n" +
                    "  dotnet run --project TftAdvisor.Cli -- history list|lessons|note \"...\"");
                return 0;
        }
    }
}
