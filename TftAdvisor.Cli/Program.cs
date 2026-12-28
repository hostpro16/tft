using System.Text;
using System.Text.Json.Nodes;
using TftAdvisor.Core;
using TftAdvisor.Core.Tasks;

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
            case "skill":
            {
                var sub = rest.FirstOrDefault() ?? "list";
                var skillsDir = Path.Combine(Config.Root, "data", "skills");
                if (sub == "list")
                {
                    if (!Directory.Exists(skillsDir))
                    {
                        Console.WriteLine("(chưa có kĩ năng nào — học bằng brain_eye_hand LearnReplay: gõ tên kĩ năng + bấm Học → Phân tích)");
                        return 0;
                    }
                    var dirs = Directory.GetDirectories(skillsDir).OrderBy(d => d).ToList();
                    if (dirs.Count == 0) Console.WriteLine("(chưa có kĩ năng nào)");
                    foreach (var d in dirs)
                    {
                        var meta = JsonUtil.TryParseFile(Path.Combine(d, "meta.json")) as JsonObject;
                        if (meta == null) continue;
                        Console.WriteLine($"{JsonUtil.Str(meta, "name") ?? Path.GetFileName(d)} | slug={JsonUtil.Str(meta, "slug") ?? Path.GetFileName(d)} | steps={JsonUtil.Num(meta, "steps_count") ?? 0} | vision={JsonUtil.Num(meta, "vision_steps") ?? 0} | {JsonUtil.Str(meta, "summary") ?? ""}");
                    }
                    return 0;
                }
                if (sub == "show")
                {
                    var slug = rest.ElementAtOrDefault(1);
                    var dir = string.IsNullOrWhiteSpace(slug) ? null : Path.Combine(skillsDir, slug);
                    var metaFile = dir != null ? Path.Combine(dir, "meta.json") : null;
                    if (metaFile == null || !File.Exists(metaFile))
                    {
                        Console.Error.WriteLine("Dùng: tft-cli skill list | skill show <slug>");
                        return 2;
                    }
                    Console.WriteLine(File.ReadAllText(metaFile, Encoding.UTF8));
                    return 0;
                }
                Console.Error.WriteLine("Dùng: tft-cli skill list | skill show <slug>");
                return 2;
            }
            case "task":
            {
                var sub = rest.FirstOrDefault() ?? "help";
                if (sub == "list")
                {
                    Console.WriteLine("task-01 | Bật LoL → TFT Xếp Hạng → chấp nhận trận → vào trận (adaptive vision loop)");
                    Console.WriteLine("task-02 | Mua tướng lần lượt 5 vị trí shop (chờ planning)");
                    Console.WriteLine("task-03 | Đổi lại (reroll) shop (chờ planning)");
                    Console.WriteLine("task-04 | Mua XP nâng cấp (chờ planning)");
                    Console.WriteLine("task-05 | Điều khiển linh thú tới nhặt orb vật phẩm (chuột phải, lặp tới khi hết orb)");
                    return 0;
                }
                if (sub == "run")
                {
                    var id = rest.ElementAtOrDefault(1) ?? Task01Playbook.Id;
                    var known = new[] { "task-01", "task-02", "task-03", "task-04", "task-05" };
                    if (!known.Contains(id) && id != Task01Playbook.Id)
                    {
                        Console.Error.WriteLine($"Không rõ task \"{id}\" (hiện có: {string.Join(", ", known)})");
                        return 2;
                    }
                    int minutes = id == "task-01" ? 12 : 5;
                    var mi = rest.IndexOf("--minutes");
                    if (mi >= 0 && mi + 1 < rest.Count && int.TryParse(rest[mi + 1], out var m) && m > 0) minutes = m;
                    var opt = new TaskRunOptions
                    {
                        TaskId = id,
                        WindowRegex = @"^(?:TFT|Teamfight Tactics)\b",
                        MaxMinutes = minutes,
                        DryRun = rest.Contains("--dry"),
                    };
                    if (id == Task01Playbook.Id || id == "task-01") return await TaskRunner.RunAsync(opt);
                    return await TaskRunner.RunGameActionAsync(opt, id);
                }
                Console.Error.WriteLine("Dùng: tft-cli task list | task run task-01..05 [--minutes N] [--dry]");
                return 2;
            }
            default:
                Console.WriteLine("TFT Quân Sư CLI (C#)\n" +
                    "  dotnet run --project TftAdvisor.Cli -- sync [--force]\n" +
                    "  dotnet run --project TftAdvisor.Cli -- setup-match \"ghi chú\"\n" +
                    "  dotnet run --project TftAdvisor.Cli -- history list|lessons|note \"...\"\n" +
                    "  dotnet run --project TftAdvisor.Cli -- task run task-01..05 [--minutes N] [--dry]\n" +
                    "  dotnet run --project TftAdvisor.Cli -- skill list|show <slug>");
                return 0;
        }
    }
}
