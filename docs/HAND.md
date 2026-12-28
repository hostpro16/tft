# HAND — bàn tay mới cho TFT (Windows, chuẩn brain_eye_hand)

> Cập nhật: 2026-12-28. Hand chỉ **thực thi input + log**; không chụp màn hình, không nhìn ảnh, không quyết định game.
> Toạ độ dùng chung: `(u, v) ∈ [0, 1]` theo **client area** của cửa sổ game TFT (gốc trên-trái, pixel vật lý).
> **Bản chính thức hiện là C# .NET 11:** `TftAdvisor.Core/Hand/*.cs` (Geometry, Gesture, Profile, Logger, Win32Driver, HandController, McpServer) + `TftAdvisor.Core/Brain/JevClient.cs` + `TftHand.Mcp/Program.cs`; bảng file `.mjs` bên dưới chỉ là lịch sử bản Node trước khi migrate (xem docs/CSHARP.md).
>
> **Window target override:** env `TFT_HAND_WINDOW_RE` đổi regex window đích cho hand (mặc định `^(?:TFT|Teamfight Tactics|League of Legends)\b`). Ví dụ khi điều khiển Riot Client: `$env:TFT_HAND_WINDOW_RE='^Riot Client$'`; LoL client: `$env:TFT_HAND_WINDOW_RE='^League of Legends$'`.
> **Task playbook & adaptive runner:** xem [`docs/TASKS.md`](TASKS.md) (Task #01: Bật LoL → TFT Xếp Hạng → chấp nhận trận → vào trận; chạy `dotnet run --project TftAdvisor.Cli -- task run task-01`).

## 1. Thành phần

| File | Vai trò |
|---|---|
| `src/hand/logger.mjs` | Logger JSONL chuẩn `brain_eye_hand/docs/LOGGING.md`: `ts, ts_ms, seq, trace_id, module, event, phase, frame_id, action_id, latency_ms, error, data`; **giới hạn 500 dòng cuối**, lock file + atomic replace; redact secret/base64; truncate data >8KB (`truncated`, `full_hash`). Mặc định `data/logs/hand-flow.jsonl`. |
| `src/hand/geometry.mjs` | Hợp đồng toạ độ thuần: `uvToScreen`, `screenToUV`, `validateUV`, `validateClient`, `assertFrameMatches` (`stale_frame`), `selfTestPoints`, `aspectOf`, `profileFingerprint`. |
| `src/hand/profile.mjs` | Profile calibration (`data/hand/profile.json`, schema 1): gestures `click/right_click/double_click/drag/press_key`; `buildGestureTemplate(samples)` từ mẫu kéo thật (speed px/ms, steps, hold_before_move_ms, step_pause_ms). |
| `src/hand/gesture.mjs` | Planner thuần: `planDrag` (duration = distance/speed kẹp min/max, nhiều bước, pixel đích chính xác), `planClick`, `planKey`. |
| `src/hand/win32.mjs` | FFI `user32.dll` qua koffi: PerMonitorV2 DPI, `EnumWindows` tìm cửa sổ TFT, `GetClientRect` + `ClientToScreen`, `SetCursorPos` (định vị) + `mouse_event` (chỉ nút/bánh xe — **không** MOVE|ABSOLUTE), `keybd_event` + `MapVirtualKeyW`. |
| `src/hand/index.mjs` | `createHand()`: guard → gesture → input → result; click/right/move/drag/pressKey/scroll/stop/reset/selfTest; nhả nút/phím khi lỗi/stop. |
| `src/hand/mcp.mjs` | MCP server core (JSON-RPC 2.0 stdio): `initialize`, `tools/list`, `tools/call`; expose hand tools + `jev_decide`. |
| `src/brain/jev.mjs` | Client **Jev Decisions API** (OpenRouter `POST {base}/decisions`, model `typesafe/jev-1.16`, env `OPENROUTER_API_KEY`): validate questions typed (choice/noul/score/box), validate answers + confidence threshold; log `brain.jev.*` (key chỉ SET/EMPTY). |
| `scripts/hand-test.mjs` | CLI test: `info`, `selftest`, `click u v`, `right u v`, `drag u1 v1 u2 v2`, `key space`, `log [--errors] [--lines N]`; `--dry` không gửi input. |
| `scripts/hand-calibrate.mjs` | Ghi 1 thao tác kéo thật của anh trong TFT → tính template drag → lưu profile. |
| `scripts/hand-mcp.mjs` | MCP stdio server (`node scripts/hand-mcp.mjs [--dry]`), stdout chỉ JSON-RPC, log vào `data/logs/hand-flow.jsonl`. |

## 2. Guard & an toàn (mọi hành động)

Trước khi gửi input, `guard()` kiểm và log `hand.guard`:
- `found`: tìm thấy cửa sổ title khớp `TFT_WINDOW_RE` (không phải overlay "TFT Quân Sư").
- `foreground`: cửa sổ TFT phải là foreground (khớp HWND); sai → `window_not_foreground`, không gửi input.
- `client_valid`: client width/height > 0.
- `in_bounds`: `(u,v) ∈ [0,1]`; sai → `target_out_of_bounds`.
- `frame_matches`: nếu caller truyền `frame_client {width,height}` phải khớp client hiện tại; sai → `stale_frame`.
- `not_stopped`: sau `stop` mọi thao tác bị chặn (`emergency_stop`) cho tới `reset`.
- Khi lỗi giữa chừng: `releaseHeld()` nhả mọi nút chuột/phím đang giữ rồi mới trả lỗi.

## 3. Tool MCP (cho LLM/agent gọi như tool)

`node scripts/hand-mcp.mjs` (stdio). Tools:
- `get_geometry`, `selftest`
- `click_at {u,v,button?,count?,hold_ms?,frame_client?}`
- `right_click_at {u,v,hold_ms?,frame_client?}`
- `drag {from_u,from_v,to_u,to_v,button?,frame_client?}`
- `move_to {u,v}`
- `press_key {key,hold_ms?}`
- `scroll {delta,at_u?,at_v?}`
- `stop {reason?}`, `reset`
- `jev_decide {state,questions,model?,min_confidence?}` → gọi Jev Decisions API, trả `answers` typed + `accepted/rejected` + `usage.cost` + `validation`.

Ví dụ cấu hình MCP client (OpenCode/Claude Desktop):
```json
{
  "mcpServers": {
    "tft-hand": {
      "command": "node",
      "args": ["C:/Dev/tft/scripts/hand-mcp.mjs"]
    }
  }
}
```
(`--dry` để test không gửi input; `--log <path>` đổi file log; `--profile <path>` đổi profile.)

Jev cần env `OPENROUTER_API_KEY`; `JEV_MODEL` mặc định `typesafe/jev-1.16`; `OPENROUTER_BASE_URL` mặc định `https://openrouter.ai/api/v1`. Thiếu key → `missing_api_key` (log `OPENROUTER_API_KEY:"EMPTY"`), không crash.
Lưu ý Jev Decisions API: Jev là **decision model** (Choice/Noul/Score/Box), không trả text tự do/tool-call; câu hỏi trong 1 request độc lập; option phải có trong state; validate schema + confidence trước khi dùng.

## 4. Log chuẩn để tự debug

File: `data/logs/hand-flow.jsonl` (đổi qua env `TFT_HAND_LOG` hoặc `--log`). Xem log:
```powershell
node scripts/hand-test.mjs log --lines 60
node scripts/hand-test.mjs log --errors
```
Mỗi dòng JSONL:
```json
{"ts":"...","ts_ms":123,"seq":12,"trace_id":"hand-20261228-220000-ab12","module":"hand","event":"hand.result","phase":"ok","frame_id":null,"action_id":"act-0001","latency_ms":215,"error":null,"data":{"tool":"drag","from_screen":[700,910],"to_screen":[900,720],"steps":8,"duration_ms":380,"dry_run":false}}
```
Events chính: `system.start`, `hand.guard` (start/ok/error + checks), `hand.profile`, `hand.gesture` (template, speed, steps, hold_before_move_ms, step_pause_ms, settle_ms, toạ độ — **không log từng pixel di chuyển**), `hand.input`, `hand.result`, `hand.stop`, `hand.reset`, `hand.selftest`, `hand.calibrate*`, `mcp.server.start`, `mcp.tool.call`, `mcp.tool.result`, `mcp.error`, `brain.jev.request`, `brain.jev.response`, `brain.jev.error`.
- Lỗi: `phase:"error"` + `error{code,message,stage,retryable,details}`; mã hay gặp: `window_not_found`, `window_not_foreground`, `invalid_client_rect`, `target_out_of_bounds`, `stale_frame`, `emergency_stop`, `invalid_key`, `input_failed`, `jev_invalid_questions`, `jev_invalid_answers`, `jev_auth_error`, `jev_network_error`, `timeout`, `missing_api_key`.
- File luôn giữ tối đa **500 dòng cuối**; mỗi lần ghi có `trace_id` + `action_id` để nối chuỗi một thao tác.

## 5. Calibration & test thực tế

```powershell
# 1) Xem cửa sổ game + client rect + profile (không gửi input)
node scripts/hand-test.mjs info

# 2) Self-test toạ độ (u,v) <-> pixel trên TFT client (không gửi input)
node scripts/hand-test.mjs selftest

# 3) Kéo thử dry-run (chỉ log, không gửi input)
node scripts/hand-test.mjs drag 0.22 0.69 0.43 0.50 --dry

# 4) Calibrate gesture kéo thả thật: chạy lệnh, chuyển qua TFT, kéo thả 1 lần
node scripts/hand-calibrate.mjs

# 5) Kéo thật thử 1 tướng/vật phẩm (TFT foreground, borderless windowed)
node scripts/hand-test.mjs drag 0.22 0.69 0.43 0.50
```
Kết quả trả về: `{ok, action_id, clicked_screen/from_screen/to_screen, normalized, client, duration_ms, frame_checked, dry_run}`.

## 6. Giới hạn & lưu ý

- Chỉ Windows; game phải **borderless/windowed**; guard foreground bắt buộc.
- Hand **không tự biết** mục tiêu nào là tướng/ô hợp lệ — Brain/LLM phải cung cấp `(u,v)` đã validate; sau thao tác cần Eye/verify kiểm chứng (chưa làm trong module này).
- Chưa có tool ngữ nghĩa kiểu `move_champion/roll_shop` — sẽ thêm khi có profile toạ độ + eye.
- Input mô phỏng vẫn có rủi ro ToS/anti-cheat; chỉ test nhỏ trước.

## 7. Task #01 & bẫy focus (2026-12-28)

- Xem [`docs/TASKS.md`](TASKS.md). Chạy adaptive: `dotnet run --project TftAdvisor.Cli -- task run task-01 --minutes 12`.
- Env `TFT_HAND_WINDOW_RE` đổi regex window đích (`^Riot Client$` / `^League of Legends$` / mặc định TFT).
- Hand guard đòi target foreground; phải focus window trước khi click; `CopyFromScreen` cần window hiển thị trên cùng nếu không ảnh sẽ chụp nhầm app khác.
- Riot Client minimize sau khi bấm Play → `ShowWindow(SW_RESTORE=9)` khi focus lại.
- Lần chạy thật 2026-12-28: `task run task-01` tự bấm BẮT ĐẦU → chờ queue → bấm CHẤP NHẬN → loading → `in_game` (31 bước, ảnh ở `data/tasks/runs/<runId>/`).
