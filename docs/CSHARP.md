# CSHARP — C# .NET 11 migration (main implementation)

> Cập nhật: 2026-12-28. Toàn bộ app TFT Quân Sư + hand MCP + Jev client + task runner đã chuyển sang C# (.NET 11, SDK `11.0.101`), không cần npm/Electron/koffi.

## Solution

`TftAdvisor.slnx`

| Project | Target | Vai trò |
|---|---|---|
| `TftAdvisor.Core` | `net11.0` | Logic thuần: Config/JsonUtil/Log, Models, Kb, Timeline, Playbook, Prompts, Vision (OpenRouter + OpenCode CLI), Advisor, MetaSync (MetaTFT), History/Session/MatchSetup, Hand (Geometry/Gesture/Profile/Logger/Win32/HandController), Brain/JevClient, Hand/McpServer, **Tasks/Task01Playbook** (parse/map vision state task-agnostic engine + TASK-01-ONLY prompt/state) |
| `TftAdvisor.App` | `net11.0-windows` (WinForms) | Overlay quân sư: chụp client area TFT (CopyFromScreen), lưu ảnh JPG, F5 sync KB / F8 Phân tích / F9 Soi lobby / F6 Trận mới / F7 ẩn hiện, hiển thị advice |
| `TftAdvisor.Cli` | `net11.0-windows` (WinForms enabled for System.Drawing capture) | CLI: `sync`, `setup-match`, `history list|lessons|note`, **`task list|run task-01`** (adaptive vision task runner) |
| `TftHand.Mcp` | `net11.0` | MCP stdio server (JSON-RPC 2.0): tools hand + `jev_decide` |
| `TftAdvisor.Tests` | `net11.0` | Test console (không cần NuGet/xUnit): core advisor/timeline/kb/playbook/vision/metasync + Task01Playbook + hand/MCP/Jev |

## Build / chạy

```powershell
dotnet build TftAdvisor.slnx
dotnet run --project TftAdvisor.App                 # mở overlay quân sư WinForms
dotnet run --project TftAdvisor.Tests               # chạy toàn bộ test C#
dotnet run --project TftAdvisor.Cli -- sync --force
dotnet run --project TftAdvisor.Cli -- setup-match "ghi chú"
dotnet run --project TftAdvisor.Cli -- history list
dotnet run --project TftAdvisor.Cli -- task list
dotnet run --project TftAdvisor.Cli -- task run task-01 --minutes 12
dotnet run --project TftHand.Mcp -- --dry           # MCP stdio server (dry-run)
```

MCP config cho LLM/agent:
```json
{
  "mcpServers": {
    "tft-hand": {
      "command": "dotnet",
      "args": ["run", "--project", "C:/Dev/tft/TftHand.Mcp", "--"]
    }
  }
}
```
Tools: `get_geometry`, `selftest`, `click_at`, `right_click_at`, `drag`, `move_to`, `press_key`, `scroll`, `stop`, `reset`, `jev_decide`.

Env hand hữu ích: `TFT_HAND_WINDOW_RE` (regex window đích; mặc định `^(?:TFT|Teamfight Tactics|League of Legends)\b`; dùng `^Riot Client$` / `^League of Legends$` khi điều khiển bước ngoài TFT), `TFT_HAND_DRY=1`, `TFT_HAND_LOG`, `TFT_HAND_PROFILE`.

## Task playbook

Xem [`docs/TASKS.md`](TASKS.md). Task #01 = **Bật LoL → TFT Xếp Hạng → chấp nhận trận → vào trận thành công**:
- Engine: `TftAdvisor.Cli/TaskRunner.cs` (focus window → capture → vision → validate → hand click → log; adaptive theo màn hình hiện tại, không cứng thứ tự bước).
- Playbook: `TftAdvisor.Core/Tasks/Task01Playbook.cs` (prompt + schema vision + map state→action, đánh dấu `TASK-01-ONLY`).
- Bằng chứng: ảnh `data/tasks/runs/<runId>/step-NNN.jpg`, log `data/logs/hand-flow.jsonl` (`task.run.start`, `task.decision`, `task.action`, `task.run.end`), console `data/tasks/run-latest.log`.

## Dữ liệu & log (giữ nguyên đường dẫn Node cũ + bổ sung task)

- `data/kb/*.json` — kho tri thức MetaTFT (loader C# đọc trực tiếp).
- `data/logs/app.log` — log app/advisor/vision (format `time | LEVEL | fn | msg | json`).
- `data/logs/hand-flow.jsonl` — log hand/MCP/Jev/task chuẩn `brain_eye_hand/docs/LOGGING.md` (tối đa 500 dòng cuối, `trace_id`, `action_id`, `latency_ms`, `error{code,message,stage,retryable,details}`).
- `data/sessions/<id>/shot-*.jpg` — ảnh thuần (giữ 10 ảnh/session).
- `data/tasks/runs/<runId>/step-*.jpg` — ảnh từng bước của task runner (gitignore phần runtime; không commit).
- `data/hand/profile.json` — profile calibration gesture.
- `data/history/` — match.json/events.jsonl/INDEX.md/LESSONS.md; `data/playbook/`.

## Ghi chú migrate

- Node/Electron cũ (`src/*.mjs`, `scripts/*.mjs`, `package.json`) đã được **xoá khỏi repo** khi migrate xong (lịch sử vẫn còn trong git); bản chính thức là C#.
- Không còn `koffi` — Win32 dùng P/Invoke `user32.dll` (`SetCursorPos`, `mouse_event`, `keybd_event`, `GetClientRect`, `ClientToScreen`, `EnumWindows`, `RegisterHotKey`...).
- Token saving giữ nguyên cho advisor: không polling nền; cache ảnh trùng SHA1; không narrative LLM; không tự soi lobby (F9 thủ công); `OPENROUTER.maxTokens = 800`. Task runner gọi vision ~1–2s/lượt khi chạy task và dừng ngay khi vào trận.
