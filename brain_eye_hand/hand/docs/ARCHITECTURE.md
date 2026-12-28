# ARCHITECTURE — hand

> Tầng thực thi: MCP server + bơm chuột/phím + calibration + an toàn. Cập nhật lần cuối: 2026-12-28 (scaffold, chưa có code).

## 1. Vai trò & phạm vi

**Làm:**
- Expose **MCP tools** (stdio/HTTP) cho brain hoặc người test gọi (brain đã validate output Jev/OpenRouter và map id → tham số/toạ độ trước khi gọi hand).
- Nhận lệnh toạ độ chuẩn hoá `(u,v)` hoặc tham số ngữ nghĩa (`bench:2`, `board:3,1`…); tool batch (vd `roll_shop(times)`) để tránh round-trip LLM từng click.
- Đổi toạ độ chuẩn hoá → pixel màn hình qua client rect của cửa sổ game.
- Phát input Win32: `SetCursorPos`, `mouse_event` (nút), `keybd_event`/`SendInput` theo scan code.
- Calibration wizard ghi profile UI tĩnh + gesture template từ người dùng thật.
- Guard an toàn: foreground, biên client, stale frame, hàng đợi tuần tự, timeout, dừng khẩn cấp, log.

**Không làm:** chụp màn hình/nhận diện, quyết định mục tiêu/hành động, gọi LLM/OpenRouter, nhận trực tiếp raw output của Jev, đọc bộ nhớ game, bypass anti-cheat.

**Trạng thái:** chưa có code; ưu tiên test thao tác đơn giản (click, kéo, ghi–phát lại) trước.

## 2. Thành phần

```
hand/
├─ GameGeometry     # (thuần) chuẩn hoá ↔ pixel, lấy client rect (wrapper Win32 tách riêng), test xUnit
├─ ProfileStore     # đọc/ghi profile JSON theo fingerprint (aspect, hud_scale)
├─ GestureEngine    # (thuần phần tính toán) sinh đường di chuyển từ gesture template + distance
├─ InputDriver      # Win32: SetCursorPos, mouse_event (buttons), keybd_event/SendInput (scan code)
├─ WindowGuard      # tìm HWND game, foreground check, client rect hiện tại
├─ Safety           # hàng đợi tuần tự, emergency stop, timeout, nhả phím/chuột
├─ CalibrationWizard# UI (WinForms/console) hướng dẫn user click UI + làm mẫu gesture
├─ McpServer        # expose tools; wrapper gọi các thành phần trên
└─ Logger           # log hành động: thời điểm, tool, args, toạ độ thật đã click, lỗi
```

## 3. Hợp đồng toạ độ

- **Vào:** `(u, v)` trong `[0,1]` theo vùng client, gốc trên-trái.
- **Ra pixel màn hình:**
  - `clientLeft, clientTop, W, H` lấy từ `GetClientRect` + `ClientToScreen` (pixel vật lý, virtual screen có thể âm).
  - `x = clientLeft + floor(u * W)`, `y = clientTop + floor(v * H)`.
  - kẹp `x ∈ [clientLeft, clientLeft + W - 1]`, `y ∈ [clientTop, clientTop + H - 1]`.
- **Kiểm frame:** nếu lệnh kèm `client.width/height` (từ eye) thì phải khớp kích thước client hiện tại; khác → `stale_frame`.
- **Self-test 3 điểm** với eye (tâm + 2 góc) để phát hiện lệch DPI/offset.

## 4. Profile calibration

```json
{
  "schema": 1,
  "fingerprint": { "game": "tft", "aspect": "16:9", "hud_scale": 100 },
  "elements": {
    "bench": [[0.30, 0.88], ["..."]],
    "board": { "cols": 7, "rows": 4, "cells": [["..."]] },
    "shop": [["..."]],
    "reroll_button": [0.61, 0.95],
    "xp_button": [0.68, 0.95],
    "sell_area": [0.50, 0.80],
    "item_bench": [["..."]]
  }
}
```

- Lưu tại thư mục profile cục bộ (dự kiến `hand/profiles/`); toạ độ chuẩn hoá.
- Khóa chọn profile: `(game, aspect, hud_scale)`. Cùng khóa dùng chung mọi độ phân giải; khác tỉ lệ/HUD scale → profile riêng.
- Wizard ghi cả pixel thật lẫn `(u,v)` để đối chiếu; hỗ trợ xuất/nhập file JSON.
- Không commit profile/log cá nhân chứa dữ liệu máy người dùng.

## 5. Gesture template

```json
{
  "schema": 1,
  "name": "drag",
  "speed_px_per_ms": 1.8,
  "steps": 8,
  "hover_ms": 40,
  "hold_before_move_ms": 20,
  "step_pause_ms": 8,
  "settle_ms": 180,
  "key_hold_ms": 35
}
```

- Quy tắc: thời gian kéo tính từ khoảng cách pixel / tốc độ, kẹp `[min_ms, max_ms]`; di chuyển qua `steps` mốc trung gian; chờ `settle_ms` sau thả; `key_hold_ms` khi bấm phím.
- Mẫu chuẩn: `click`, `right_click`, `drag`, `press_key`.
- Người dùng làm mẫu thật trong game (calibration); có thể ghi nhiều mẫu và chọn mẫu ổn định.

## 6. MCP tool surface

### Tool nền / toạ độ động

| Tool | Input | Việc |
|---|---|---|
| `get_geometry` | — | Trả client rect + fingerprint hiện tại + game foreground? |
| `click_at` | `u, v, button?="left", count?=1, hold_ms?` | Di chuột tới `(u,v)` + click |
| `right_click_at` | `u, v, hold_ms?` | Chuột phải (vd pet đi tới orb) |
| `drag` | `from_u, from_v, to_u, to_v, button?="left", template?` | Kéo có mốc trung gian, dùng gesture template |
| `press_key` | `key, hold_ms?` | Bấm phím qua scan code |
| `stop` | — | Dừng khẩn cấp, xóa hàng đợi, nhả phím/chuột |

### Tool ngữ nghĩa (dùng profile)

| Tool | Input | Việc |
|---|---|---|
| `move_champion` | `from, to` | Kéo tướng bench ↔ board |
| `roll_shop` | `times` | Bấm reroll batch (có delay giữa lần) |
| `buy_champion` | `slot` | Mua tướng ở ô shop |
| `sell_champion` | `from` | Bán tướng |
| `level_up` | `times` | Bấm F / nút XP |
| `equip_item` | `item_slot, target` | Kéo đồ vào tướng |
| `pet_pickup` | `u, v, timeout_ms?` | Chuột phải tới toạ độ orb; việc xác nhận orb mất do eye/brain |

**Kết quả chuẩn:** `{ ok, error?, normalized?, clicked_screen?, client?, duration_ms, frame_checked }`.

## 7. Công nghệ dự kiến

- C# .NET 9, Windows; MCP server (stdio/HTTP); console/WinForms cho calibration wizard.
- Win32: `SetCursorPos`, `mouse_event` (LEFTDOWN/LEFTUP/RIGHTDOWN/RIGHTUP), `keybd_event`/`SendInput` với scan code (không dùng scan code numpad suy đoán — học từ AutoTask: NUMPAD7=0x47…).
- Tham khảo AutoTask (repo riêng) cho bài học: `SetCursorPos` thay `mouse_event(ABSOLUTE)`, double-click cần delay ~200 ms, click vào app mình bị loại khỏi bản ghi.
- Không phụ thuộc trực tiếp code AutoTask; có thể chép pattern `Core` thuần + test.

## 8. Lưu ý rủi ro

- Anti-cheat/Raw Input có thể chặn/flag input mô phỏng → làm bản thử nhỏ trước; chấp nhận rủi ro là quyết định của chủ dự án; không bypass.
- Chạy game borderless windowed; foreground guard bắt buộc.

## 9. LearnReplay — tổng quát hoá theo task (#01, #02, #03, …)

- Chi tiết đầy đủ: [`apps/LearnReplay/TASKS.md`](../apps/LearnReplay/TASKS.md).
- **Engine cố định (task-agnostic, phải tách khỏi task):** `InputRecorder`/`ActionBuilder` (raw events, double-click, window rect + offset tương đối), `WindowProbe`/`ReplayLogic` (title+process match, guard, `ResolveClickPoint`, `CanRunCommand`), `InputSender` (`SetCursorPos` + `mouse_event`, click/double-click/type/key), vòng replay/guard/stop/log của `FlowRunner`, `OpenRouterClient.ChatAsync` (retry token, log), schema chung `FlowAnalyzer`, `FlowLogger`/`SessionReset`/`DataStore`/`ScreenCapture` base, UI quy trình `MainForm`.
- **Linh hoạt theo task:** app/exe/title, flow steps + tham số, locator cho bước vision, cửa sổ observe + prompt/schema đọc ảnh, identity check, chính sách kết thúc/đóng cửa sổ, fixtures — mỗi task khai báo riêng (task #01 hiện tại; tương lai #02–#05…).
- **Hiện chỉ phù hợp Task #01 (`TASK-01-ONLY`):** `RowLocator` quét highlight xanh `#0078D7` (WinForms DataGridView sáng, Enter tự select dòng); `AnalyzeDetailImageAsync` prompt/schema bảng kiểm kê PRAHA; `FlowRunner.ObserveAndAnalyzeDetailAsync` + `pendingDetailAnalysis` (chụp cửa sổ chi tiết sau vision trước khi bước sau đóng); `LooksLikeDetailQuestion` heuristic tiếng Việt (`kus/bao nhiêu/lần nào…`); check `ma_hang`; fixtures `2.PNG`/`1062861`/`6015475`. Không được coi các phần này là luật chung; task #02+ phải có strategy/analyzer riêng.
