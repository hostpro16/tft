// TASK-01 playbook (TASK-01-ONLY): launch LoL -> TFT -> ranked queue -> accept -> in game.
// Adaptive screen recognition: every loop the eye captures the target window, vision returns
// the current UI state + target button coordinates, and the brain maps that to a hand click/wait.
// Task-agnostic engine lives in TaskRunner.cs; task-specific prompts/states/actions live here.
using System.Text.Json.Nodes;

namespace TftAdvisor.Core.Tasks;

public sealed class Task01Decision
{
    public string State { get; set; } = "other";
    public string ButtonText { get; set; } = "";
    public double? U { get; set; }
    public double? V { get; set; }
    public double Confidence { get; set; }
    public string Note { get; set; } = "";
    public string Action { get; set; } = "wait"; // click | wait | done | invalid
    public string Error { get; set; }
}

public static class Task01Playbook
{
    public const string Id = "task-01";
    public const double MinConfidence = 0.45;

    public const string VisionPrompt = """
Bạn đang xem ảnh chụp cửa sổ game Teamfight Tactics (TFT) của Riot/League of Legends.
Hãy nhận diện màn hình hiện tại và trả về DUY NHẤT một JSON (không markdown, không giải thích):
{"state":"...","button_text":"...","u":0.0,"v":0.0,"confidence":0.0,"note":"..."}

state là một trong:
- "home": màn hình chính TFT có nút "CHƠI" ở góc dưới bên phải.
- "mode_select": popup chọn chế độ 4 ô (ĐẤU THƯỜNG, XẾP HẠNG, CẶP ĐÔI HOÀN HẢO, THỬ THÁCH CỦA GÀ MẬY) -> cần chọn ô "XẾP HẠNG".
- "ranked_lobby": phòng chờ xếp hạng (có chữ XẾP HẠNG, có nút "BẮT ĐẦU" ở góc dưới bên phải).
- "queue": đang tìm trận (có chữ đang tìm trận / thời gian chờ, không có nút chấp nhận).
- "match_found": đã tìm thấy trận, có nút "CHẤP NHẬN" (Accept) -> cần bấm ngay.
- "loading": màn hình tải trận / chuẩn bị vào trận.
- "in_game": đã vào trận đấu (bàn cờ TFT, shop, vòng đấu...) -> xong.
- "other": màn hình khác (ghi chú ngắn).

u, v là tọa độ chuẩn hóa (0..1, gốc trên-trái của ảnh) tại TÂM nút cần bấm cho state tương ứng.
Quy tắc chọn nút:
- home -> nút "CHƠI"
- mode_select -> ô "XẾP HẠNG"
- ranked_lobby -> nút "BẮT ĐẦU"
- match_found -> nút "CHẤP NHẬN"
Nếu state không cần bấm (queue/loading/in_game/other) thì u,v = null.
Chỉ trả JSON.
""";

    /// <summary>Parse vision text into a decision. Never throws.</summary>
    public static Task01Decision Parse(string text)
    {
        var node = JsonUtil.ExtractJson(text);
        if (node is not JsonObject o)
            return new Task01Decision { Action = "invalid", Error = "vision_not_json" };
        var d = new Task01Decision
        {
            State = (JsonUtil.Str(o, "state") ?? "other").Trim().ToLowerInvariant(),
            ButtonText = JsonUtil.Str(o, "button_text") ?? "",
            U = JsonUtil.Num(o, "u"),
            V = JsonUtil.Num(o, "v"),
            Confidence = JsonUtil.Num(o, "confidence") ?? 0,
            Note = JsonUtil.Str(o, "note") ?? "",
        };
        Map(d);
        return d;
    }

    /// <summary>Pure mapping: state + confidence + coords -> action for the hand.</summary>
    public static void Map(Task01Decision d)
    {
        // TASK-01-ONLY state machine for LoL->TFT ranked match entry.
        switch (d.State)
        {
            case "in_game":
                d.Action = "done";
                return;
            case "queue":
            case "loading":
                d.Action = "wait";
                return;
            case "home":
            case "mode_select":
            case "ranked_lobby":
            case "match_found":
                if (d.Confidence < MinConfidence)
                {
                    d.Action = "wait";
                    d.Note = (d.Note + " low_confidence").Trim();
                    return;
                }
                if (!d.U.HasValue || !d.V.HasValue ||
                    double.IsNaN(d.U.Value) || double.IsNaN(d.V.Value) ||
                    d.U.Value < 0 || d.U.Value > 1 || d.V.Value < 0 || d.V.Value > 1)
                {
                    d.Action = "invalid";
                    d.Error = "missing_or_invalid_uv";
                    return;
                }
                d.Action = "click";
                return;
            default:
                d.Action = "wait";
                return;
        }
    }
}

