# CSHARP — C# .NET 11 migration (main implementation)

> Cập nhật: 2026-12-28. Toàn bộ app TFT Quân Sư + hand MCP + Jev client đã chuyển sang C# (.NET 11, SDK `11.0.101`), không cần npm/Electron/koffi.

## Solution

`TftAdvisor.slnx`

| Project | Target | Vai trò |
|---|---|---|
| `TftAdvisor.Core` | `net11.0` | Logic thuần: Config/JsonUtil/Log, Models, Kb, Timeline, Playbook, Prompts, Vision (OpenRouter + OpenCode CLI), Advisor, MetaSync (MetaTFT), History/Session/MatchSetup, Hand (Geometry/Gesture/Profile/Logger/Win32/HandController), Brain/JevClient, Hand/McpServer |
| `TftAdvisor.App` | `net11.0-windows` (WinForms) | Overlay quân sư: chụp client area TFT (CopyFromScreen), lưu ảnh JPG, F5 sync KB / F8 Phân tích / F9 Soi lobby / F6 Trận mới / F7 ẩn hiện, hiển thị advice |
| `TftAdvisor.Cli` | `net11.0` | CLI: `sync`, `setup-match`, `history list|lessons|note` |
| `TftHand.Mcp` | `net11.0` | MCP stdio server (JSON-RPC 2.0): tools hand + `jev_decide` |
| `TftAdvisor.Tests` | `net11.0` | Test console (không cần NuGet/xUnit): core advisor/timeline/kb/playbook/vision/metasync + hand/MCP/Jev |

## Build / chạy

```powershell
dotnet build TftAdvisor.slnx
dotnet run --project TftAdvisor.App                 # mở overlay quân sư WinForms
dotnet run --project TftAdvisor.Tests               # chạy toàn bộ test C#
dotnet run --project TftAdvisor.Cli -- sync --force
dotnet run --project TftAdvisor.Cli -- setup-match "ghi chú"
dotnet run --project TftAdvisor.Cli -- history list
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

## Dữ liệu & log (giữ nguyên đường dẫn Node cũ)

- `data/kb/*.json` — kho tri thức MetaTFT (loader C# đọc trực tiếp).
- `data/logs/app.log` — log app/advisor/vision (format `time | LEVEL | fn | msg | json`).
- `data/logs/hand-flow.jsonl` — log hand/MCP/Jev chuẩn `brain_eye_hand/docs/LOGGING.md` (tối đa 500 dòng cuối, `trace_id`, `action_id`, `latency_ms`, `error{code,message,stage,retryable,details}`).
- `data/sessions/<id>/shot-*.jpg` — ảnh thuần (giữ 10 ảnh/session).
- `data/hand/profile.json` — profile calibration gesture.
- `data/history/` — match.json/events.jsonl/INDEX.md/LESSONS.md; `data/playbook/`.

## Ghi chú migrate

- Node/Electron cũ (`src/*.mjs`, `scripts/*.mjs`, `package.json`) đã được **xoá khỏi repo** khi migrate xong (lịch sử vẫn còn trong git); bản chính thức là C#.
- Không còn `koffi` — Win32 dùng P/Invoke `user32.dll` (`SetCursorPos`, `mouse_event`, `keybd_event`, `GetClientRect`, `ClientToScreen`, `EnumWindows`, `RegisterHotKey`...).
- Token saving giữ nguyên: không polling nền; cache ảnh trùng SHA1; không narrative LLM; không tự soi lobby (F9 thủ công); `OPENROUTER.maxTokens = 800`.
