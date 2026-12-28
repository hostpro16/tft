# AGENTS.md — hand (Tay)

> Chỉ mục của tầng thực thi. Đọc file này rồi mở tài liệu trong [`docs/`](docs/ARCHITECTURE.md).
> Cập nhật lần cuối: **2026-12-28**.

## 0. Trạng thái

🚧 **Chưa có code** — giai đoạn scaffold; ưu tiên làm cùng `eye` để test các thao tác đơn giản trước (click, kéo, ghi–phát lại).

## 1. Vai trò

- Là **MCP server** (và/hoặc CLI/app test) nhận lệnh chuẩn từ brain/người dùng (brain đã nhận answer typed từ Jev Decisions API, validate confidence/option/id rồi map id → tham số/toạ độ trước khi gọi hand).
- Tool toạ độ động: `click_at(u,v)`, `right_click_at(u,v)`, `drag(from→to)`, `press_key`.
- Tool ngữ nghĩa dùng profile UI tĩnh: `move_champion`, `roll_shop`, `buy_champion`, `sell_champion`, `level_up`, `equip_item`, `pet_pickup`…
- Tool batch (vd `roll_shop(times)`) chạy local trong hand để tránh round-trip LLM từng click.
- Calibration wizard: ghi profile toạ độ UI + gesture template từ người dùng thật.
- Đổi toạ độ chuẩn hoá `(u,v)` → pixel màn hình, phát gesture bằng Win32 input, guard an toàn, log.

**Không làm:** chụp màn hình/nhận diện (việc của eye), không quyết định nên làm gì, **không gọi LLM/OpenRouter**, không nhận trực tiếp raw output của Jev (brain validate + map id → toạ độ/tham số trước), không đọc bộ nhớ game, không bypass anti-cheat.

## 2. LUẬT CỨNG

**LUẬT SỐNG (living document):** Phát hiện kiến thức mới (hành vi game, API Win32, bẫy/cách làm đúng, giới hạn) → **cập nhật docs ngay lập tức trong cùng lượt** (kèm ngày + độ tin cậy + nguồn nếu có); không chờ code xong, không để "lần sau".

**LUẬT LOG (bắt buộc từ 2026-12-28, áp dụng cho mọi code sinh ra từ nay):** mọi function quan trọng/điểm vào-ra của hand trên luồng xương sống phải ghi log JSONL theo [`docs/LOGGING.md`](docs/LOGGING.md): `hand.guard`, `hand.queue`, `hand.profile`, `hand.gesture`, `hand.input`, `hand.result`, `hand.stop`, `hand.selftest`, chuyển đổi toạ độ `(u,v)→pixel`, validate tham số, bắt exception. Log đủ `trace_id`/`action_id`/`frame_id`, input→output, toạ độ chuẩn hoá→pixel, template/gesture params, latency, `error{code,message,stage,retryable,details}`. Function quan trọng không được "im lặng" (nếu function không log thì caller phải log đủ context). Logger dùng chung, giới hạn cứng **500 dòng cuối**, lock/trim; không log secret/base64/từng pixel chuột. Thêm bước mới → cập nhật `docs/LOGGING.md` ngay; code thiếu log không coi là xong.

1. **Không nhận diện ảnh, không quyết định mục tiêu, không gọi mạng/LLM** — chỉ thực thi lệnh đã được brain/người test validate; hand vẫn tự validate lại schema/tham số/biên/foreground.
2. **Hợp đồng toạ độ bất biến:** nhận `(u,v)` 0..1 theo vùng client; đổi sang pixel bằng `ClientToScreen` + công thức `x = clientLeft + floor(u * W)`, `y = clientTop + floor(v * H)`; kẹp trong client; từ chối nếu ngoài `[0,1]`.
3. **DPI awareness `PerMonitorV2`**; pixel vật lý; chạy game borderless windowed.
4. **Chỉ dùng `SetCursorPos`** để đặt vị trí chuột; **không** dùng `mouse_event(MOVE|ABSOLUTE)` (bị làm tròn 65536 mức, lệch 1 px). `mouse_event` chỉ để nhấn/thả nút.
5. **Guard bắt buộc trước mọi thao tác:**
   - cửa sổ game đang foreground (đúng HWND, không phải cửa sổ app tool);
   - client size hiện tại khớp `client.width/height` của frame eye (nếu lệnh kèm frame) — khác thì trả `stale_frame`;
   - toạ độ nằm trong client rect;
   - có profile khớp fingerprint khi dùng tool ngữ nghĩa;
   - chỉ 1 hành động chạy tại một thời điểm (hàng đợi tuần tự);
   - hotkey dừng khẩn cấp; nhả chuột/phím an toàn khi có lỗi/dừng.
6. **Gesture template lưu tốc độ (px/ms)**, không lưu thời gian kéo cố định; lúc phát `duration = distance_px / speed_px_per_ms` (kẹp min/max); di chuyển qua nhiều mốc + `settle_ms` sau thả.
7. **Profile calibration** lưu theo fingerprint `(game, aspect, hud_scale)`, toạ độ chuẩn hoá, không hardcode pixel; wizard ghi cả pixel + `(u,v)` để đối chiếu; có xuất/nhập.
8. **TDD cho logic thuần** (`GameGeometry`, `ProfileStore`, validation toạ độ, chọn gesture, parser lệnh): test đỏ trước.
9. **Không ghi registry, không mạng, không lưu mật khẩu/tài khoản.** Không commit `bin/obj/publish`, profile/log cá nhân.
10. **Build sạch** `0 Warning(s) 0 Error(s)`; cập nhật docs cùng lượt khi đổi hành vi; bẫy mới thêm `Gxx` vào [`docs/GOTCHA.md`](docs/GOTCHA.md).
11. **Mọi tool trả kết quả rõ ràng:** `{ok, error?, clicked_screen?, normalized?, duration_ms, frame_checked}` + log để debug.
12. **Tham chiếu production AutoTask (bắt buộc khi xây/sửa luật hand):** trước khi đặt cơ chế mới cho input/ghi–phát/toạ độ/guard/foreground/gesture, tham khảo code + docs của project production đã chạy ổn định tại `D:\DEV\Google Drive\C Sharp\2026\autotask\` — đặc biệt `AGENTS.md`, `docs/gotchas.md` (vd G11/G12/G16), `docs/usage.md`, `src/AutoTask.App/NativeInput.cs`, `src/AutoTask.App/MainForm.cs`, `src/AutoTask.Core/PlaybackMapping.cs`. Ghi rõ trong docs hand đã học/áp dụng gì từ AutoTask (vd `SetCursorPos` + `mouse_event` chỉ cho nút, cảnh báo toạ độ tuyệt đối trượt khi cửa sổ đổi vị trí — AutoTask G16 → LearnReplay dùng offset tương đối theo rect cửa sổ).

## 3. Interface dự kiến

> Luồng: `eye → Observation JSON → brain dựng questions typed → Jev Decisions API (OpenRouter) → answers typed` → **brain validate + map option/id ra `(u,v)`** → gọi hand. Hand không bao giờ nhận pixel do LLM tự bịa.

```json
// Tool call (brain đã map id orb-1 → u,v từ observation hiện tại)
{ "tool": "pet_pickup", "args": { "u": 0.4123, "v": 0.5781, "timeout_ms": 1500 } }

// Kết quả
{
  "ok": true,
  "normalized": [0.4123, 0.5781],
  "clicked_screen": [792, 625],
  "client": { "left": 0, "top": 0, "width": 1920, "height": 1080 },
  "duration_ms": 42,
  "frame_checked": true
}
```

Lỗi gợi ý: `window_not_foreground`, `stale_frame`, `target_out_of_bounds`, `profile_not_found`, `emergency_stop`, `timeout`…

## 4. Bản đồ tài liệu

| File | Nội dung |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Thành phần (MCP server, geometry, profile, gesture, guard), danh sách tool, công nghệ |
| [`docs/FLOW.md`](docs/FLOW.md) | Calibration wizard, self-test, click/drag, move_champion, pet_pickup, dừng khẩn cấp |
| [`docs/LOGGING.md`](docs/LOGGING.md) | Sự kiện/field log bắt buộc của hand (hand.guard/queue/profile/gesture/input/result/stop…) |
| [`docs/GOTCHA.md`](docs/GOTCHA.md) | Bẫy DPI, SetCursorPos, fullscreen, anti-cheat, foreground, gesture timing… |

## 5. App thử nghiệm LearnReplay

- [`apps/LearnReplay/`](apps/LearnReplay/README.md) — WinForms **.NET Framework 4.8** (net48), gồm nút **Học → Phân tích log → Khám phá → Phân tích ảnh → textbox lệnh mới + Thực hiện lệnh**, hotkey dừng F9.
- Dùng chung luật: log JSONL 500 dòng cuối (`FlowLogger.cs`), redaction, DPI PerMonitorV2, `SetCursorPos`/`SendInput`, không gọi LLM/OpenRouter trực tiếp trong input/replay (chỉ `OpenRouterClient` cho phân tích/lệnh bằng `OPENROUTER_VISION_MODEL` — Jev không trả text tự do).
- Test: `tests/LearnReplay.Tests` (unit + `--ai` integration). Khi sửa app phải giữ test xanh, cập nhật docs/LOGGING + GOTCHA.
- **Tổng quát hoá theo task:** đọc [`apps/LearnReplay/TASKS.md`](apps/LearnReplay/TASKS.md) trước khi thêm tính năng — phần cố định/engine dùng chung phải tách khỏi task; phần linh hoạt theo task phải khai báo riêng. Code hiện đánh dấu `TASK-01-ONLY` (highlight xanh `RowLocator`, prompt/schema đọc bảng kiểm kê, heuristic câu hỏi, observe/analyze sau vision, check `ma_hang`) **chỉ phù hợp Task #01**; tương lai sẽ có Task #02, #03, #04, #05… nên không hardcode mẹo task #01 vào engine.
- **LUẬT BUILD/NÂNG CẤP LearnReplay (bắt buộc):** mỗi lần nâng cấp code LearnReplay phải tự đóng các instance `LearnReplay.exe` đang mở từ `hand/apps/LearnReplay/bin/...` (đang khoá file exe) trước khi build — ưu tiên `CloseMainWindow`, chờ ~3s, nếu chưa thoát thì `Kill`; **chỉ** đóng LearnReplay của repo này, không đóng app đích/app khác. Sau đó build lại **cả Debug và Release** để bản anh ViAn đang chạy khớp code mới, kiểm `0 Warning(s) 0 Error(s)`, rồi báo rõ pid đã đóng. Dùng script `hand/apps/LearnReplay/build.ps1 -All` (hoặc `-Configuration Debug`/`Release`); không để bản Debug/Release cũ nằm lại sau khi sửa.

## 6. Việc cần làm khi bắt đầu triển khai

1. `GameGeometry` thuần + test round-trip chuẩn hoá/pixel (cùng công thức với eye).
2. MCP server + `get_geometry`, `click_at`, `right_click_at`; test bằng MCP client/CLI.
3. Calibration wizard ghi profile + gesture; nút Ghi/Phát lại thử.
4. Self-test 3 điểm với eye; sau đó tool ngữ nghĩa `move_champion`, `pet_pickup`…
