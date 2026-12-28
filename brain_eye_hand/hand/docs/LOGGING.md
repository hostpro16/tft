# LOGGING — hand

> Theo schema + giới hạn **500 dòng cuối** tại [`../docs/LOGGING.md`](../../docs/LOGGING.md). Ghi log bắt buộc cho mọi bước hand trên luồng xương sống. Living document. Cập nhật lần cuối: 2026-12-28.

## Sự kiện hand phải ghi

| Event | Khi nào | `data` bắt buộc |
|---|---|---|
| `hand.guard` | trước mọi thao tác | từng check pass/fail: foreground đúng hwnd (hwnd thực/expected), client size khớp frame (`expected` vs `actual`), `(u,v)` trong `[0,1]`, pixel trong client rect, profile fingerprint khớp, cờ dừng, hàng đợi; snapshot `client` + hwnd; lỗi `window_not_foreground`/`stale_frame`/`target_out_of_bounds`/`profile_not_found` |
| `hand.queue` | khi nhận/hoàn tất/xóa lệnh | `action_id`, tool, thời gian chờ hàng đợi, lệnh bị hủy (nếu có) |
| `hand.profile` | khi tra profile | fingerprint, profile path, element/target (bench/board/shop…), toạ độ chuẩn hoá `(u,v)` |
| `hand.gesture` | trước/sau khi phát gesture | template name, `speed_px_per_ms`, `steps`, `hover_ms`, `hold_before_move_ms`, `step_pause_ms`, `settle_ms`, `key_hold_ms`; toạ độ chuẩn hoá → pixel `(x,y)`, `distance_px`, `duration_ms`; kết quả/lỗi |
| `hand.input` | tóm tắt input đã phát | nút/phím + DOWN/UP, toạ độ pixel, scan code (nếu phím), count (double click), hold_ms; **không** log từng bước di chuyển chuột nếu không cần (tóm tắt), lỗi `input_failed` |
| `hand.result` | trả kết quả tool | `ok`, `error`, `normalized`, `clicked_screen`, `client`, `duration_ms`, `frame_checked`; batch `roll_shop(times)`: tổng số + tóm tắt từng lần |
| `hand.stop` | dừng khẩn cấp / lỗi giữa chừng | lý do, action_id đang chạy bị hủy, nút/phím đã nhả (LEFTUP/RIGHTUP/keyup), hàng đợi đã xóa, cờ dừng |
| `hand.selftest` | self-test 3 điểm | điểm thử, pixel đã tới, kết quả quan sát/lệch, pass/fail |
| `hand.learn.reset` | bấm Học — reset toàn bộ phiên cũ (LearnReplay) | `data_root`, `deleted_files`, `deleted_screenshots`, `errors` |
| `hand.learn.start` / `hand.learn.stop` | bắt đầu/dừng ghi (app LearnReplay) | `session_id`, `poll_ms`, `raw_events` |
| `hand.learn.app` | app foreground đổi trong lúc học | `window_title`, `window_class`, `hwnd`, `pid`, `process_name`, **`process_path`** (đường dẫn exe) |
| `hand.learn.target_app` | xác định app đích sau khi học | `session_id`, `target_app{name, exe_path, window_title, window_class}` |
| `hand.learn.saved` | dựng action log sau khi học | `session_id`, `raw_events`, `actions_count`, `target_app`, `actions[]` (kind/x/y/button/vk/key/delay/window/title/class/process_name/process_path; click có thêm `click_count` (1/2), `rel_x`/`rel_y`/`has_window_offset` + rect cửa sổ lúc học; text chỉ length+hash — **không** log nội dung gõ) |
| `hand.replay.launch_skip` | app đích đã mở → focus + bỏ click desktop; hoặc cùng app đang mở cửa sổ khác title (vd `Đăng nhập`) → dừng | `stage`, `reason=app_already_open`, `skipped_steps`, `app_prefix`, `window{title,class,pid,process_path,hwnd}`, `activated`; lỗi `target_window_not_found` kèm `expected_app`, `visible_windows[]` |
| `hand.replay.launch_by_path` | app chưa mở → chạy theo exe path, chờ đúng cửa sổ khớp title | `stage`, `exe_path`, `app_name`, `skipped_steps`; kết quả `window`, `activated`; lỗi `launch_window_not_found` (quá 6s không có cửa sổ khớp title) kèm `app_prefix`, `visible_windows[]` (không fallback click desktop) hoặc `launch_by_path_failed` (Process.Start lỗi, fallback desktop có guard) |
| `hand.replay.step_skip` | bỏ qua bước click desktop launch | `stage`, `step_index`, `step_id`, `description`, `reason` |
| `hand.replay.guard` | trước mỗi bước replay (explore/command) | `stage`, `step_index`, `step_id`, `kind`, `click_count` (1/2), `expected_title`, `expected_process`, `expected_path`, `app_prefix`, `foreground{title,class,pid,process_name,process_path,own_process,left,top,width,height}`, `point{...}`, `recorded_x/y`, `resolved_x/y`, `used_window_offset`, `relative_x/y`, `ok`; bắt buộc khớp title đã học (cùng exe khác title vẫn tính mismatch); click app dùng offset tương đối theo rect cửa sổ hiện tại; lỗi `foreground_mismatch`/`click_point_mismatch`/`click_point_out_of_screen`/`launch_point_blocked`/`launch_point_own_app`/`vision_click_point_mismatch`/`vision_click_point_own_app` |
| `hand.screenshot` | mỗi lần chụp màn hình (Khám phá/Lệnh) | `path`, `screen_width`, `screen_height`, `size_bytes`, `reason`, `method`, `latency_ms` (không base64) |
| `hand.explore.start` / `hand.explore.done` | Khám phá replay flow | `flow_name`, `steps_count`, `shots_count` |
| `hand.explore.step` | từng bước replay trong Khám phá | `step_index`, `step_id`, `kind`, `click_count`, `x/y` (toạ độ thực đã click sau khi map offset cửa sổ), `recorded_x/y`, `relative_x/y`, `key`, `vision_needed`, `description`, `delay_ms` |
| `hand.explore.screenshot` | chụp ảnh tại bước `vision_needed` | `step_index`, `step_id`, `description`, `vision_prompt` + metadata ảnh ở `hand.screenshot` |
| `hand.command.start` / `hand.command.done` | bắt đầu/xong thực hiện lệnh mới | `flow_name`, `summary`, `parameter_names`, `vision_target_keys`, `steps_count` |
| `hand.command.step` | từng bước thực hiện lệnh | `step_index`, `step_id`, `kind` (click/vision_click/type_text/key), `click_count` (1/2), `clicked_screen` (sau map offset cửa sổ) + `recorded_screen`/`relative_x/y` (với click) hoặc `target`/`locator` (`selected_row_highlight`/`vision_llm`)/`vision_confidence`/`seen_text` (với vision_click) hoặc `param`/`value_source`/`value_length`/`value_hash` (không log raw text), `description` |
| `hand.command.vision_locate` | gọi LLM vision tìm mục tiêu trong ảnh (fallback khi không tìm thấy dòng highlight) | `step_index`, `step_id`, `target`, `screenshot`, `jpeg_width/height`; kết quả `found`, `x_norm`, `y_norm`, `confidence`, `seen_text` (không base64) |
| `hand.command.row_locate` | tìm dòng đang được app chọn bằng pixel highlight xanh (ưu tiên cho bước double-click vision) | `step_index`, `step_id`, `method=selected_row_highlight`, `window{...rect}`, `row_rect{left,top,width,height}`, `clicked_screen[x,y]`; lỗi locator → phase `warn` `reason=locator_error`, `message` |
| `hand.command.observe` | chụp ảnh cửa sổ mới mở (vd chi tiết) sau bước vision để phân tích trả lời | `step_index`, `step_id`, `window{title,class,pid,process_path,left,top,width,height}`, `screenshot`; lỗi `detail_code_mismatch` kèm `expected_ma_hang`, `got_ma_hang`, `screenshot` |
| `brain.llm.request` / `brain.llm.response` / `brain.llm.retry` | LearnReplay gọi OpenRouter chat/vision (chi tiết ở `brain/docs/LOGGING.md`) | `purpose`, `model`, `max_tokens`, `attempt`, `image_count`, `prompt_chars`; response `http_status`, `finish_reason`, `content_length/content` (truncate), `usage`; retry `reason=finish_reason_length`, `old_max_tokens`, `new_max_tokens`, `reasoning_chars` (không key/base64) |
| `hand.input` | phát input thật | `kind` (click/type_text/key), `x/y/button` + `count` (1=click, 2=double-click) hoặc `key`; text chỉ `text_length`/`text_hash` |
| `hand.stop` | F9 / dừng khẩn cấp | `reason`, `stage` |

## Nguyên tắc riêng của hand

- Log đủ `(u,v)` → pixel để đối chiếu với eye; luôn có `action_id`/`frame_id` để nối với brain.
- Mọi lỗi: `phase:"error"` + `error{code,message,stage,retryable,details}` với đầy đủ expected/actual.
- Không log key/secret; không log screenshot/base64; không log từng pixel di chuyển làm nhấn chìm 500 dòng — log gesture tổng hợp.
- Logger dùng chung, giới hạn 500 dòng cuối, trim khi vượt, lock đa tiến trình; test bắt buộc khi code.
