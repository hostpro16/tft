# FLOW — hand

> Luồng chạy của tầng tay. Cập nhật lần cuối: 2026-12-28 (đặc tả, chưa có code).

## 1. Calibration wizard

Mục tiêu: ghi profile UI tĩnh + mẫu cử chỉ từ người dùng thật, một lần cho mỗi fingerprint `(game, aspect, hud_scale)`.

1. Người dùng mở game (borderless windowed), chạy wizard.
2. Wizard đọc HWND game → `client rect` + fingerprint `(aspect, hud_scale)`.
3. Nếu đã có profile khớp → hỏi dùng lại/ghi đè; chưa có → bắt đầu ghi.
4. **Phần toạ độ UI tĩnh** (đếm ngược 3-2-1 trước khi ghi từng bước):
   - "Click ô Bench 1" … "Bench 9"
   - "Click tâm từng ô Board (7×4)"
   - "Click từng ô Shop (5 ô)"
   - "Click nút Reroll", "Click nút XP", "Click vùng bán"
   - "Click từng ô Item bench"
   - Mỗi click ghi `(px,py)` thật + `(u,v)` chuẩn hoá; có Bỏ qua/Làm lại; hiện xác nhận.
5. **Phần gesture:** người dùng làm mẫu thật trong game:
   - kéo 1 tướng bench → board (mẫu `drag`): ghi hover, thời gian giữ, các mốc di chuyển, khoảng nghỉ, thời gian chờ sau thả → quy ra `speed_px_per_ms`;
   - click trái 1 lần (`click`), click phải 1 lần (`right_click`), bấm phím F (`press_key`).
6. Lưu profile JSON; chạy self-test (mục 2); báo pass/fail.
7. Có thể xuất/nhập profile để dùng máy khác cùng fingerprint.

## 2. Self-test khớp toạ độ (với eye)

1. Hand đọc client rect; kiểm game foreground.
2. Hand `SetCursorPos` (không click) tới 3 điểm: tâm client + (10%,10%) + (90%,90%).
3. Eye chụp và trả toạ độ con trỏ quan sát được.
4. So sánh: lệch ≤ 1–2 px → pass; lệch đều cố định → kiểm DPI/offset; không thấy cursor → kiểm nguồn capture (xem GOTCHA).
5. Lưu kết quả self-test gần nhất để tham chiếu.

## 3. `click_at(u, v)` / `right_click_at(u, v)`

1. Nhận lệnh; kiểm tham số `u,v ∈ [0,1]` (không hợp lệ → `target_out_of_bounds`).
2. Guard:
   - game foreground đúng HWND (không phải cửa sổ app tool);
   - nếu lệnh kèm `client` từ frame eye thì client size hiện tại phải khớp, khác → `stale_frame`.
3. Đổi `(u,v)` → `(x,y)` pixel màn hình; kẹp trong client.
4. Phát gesture: `SetCursorPos(x,y)` → chờ `hover_ms` → `mouse_event` down/up nút tương ứng → chờ `settle_ms`.
5. Trả `{ok, normalized:[u,v], clicked_screen:[x,y], client, duration_ms, frame_checked}`; ghi log.

## 4. `move_champion(from, to)` (tool ngữ nghĩa)

1. Kiểm `from/to` hợp lệ (bench index/board cell theo profile).
2. Tìm profile khớp fingerprint hiện tại; không có → `profile_not_found`.
3. Tra profile ra `(u1,v1)`, `(u2,v2)` → pixel `(x1,y1)`, `(x2,y2)`.
4. Guard foreground + toạ độ trong client.
5. Phát gesture `drag`:
   - `SetCursorPos(x1,y1)`, chờ `hover_ms`;
   - nhấn giữ chuột trái;
   - chờ `hold_before_move_ms`;
   - di chuyển qua `steps` mốc nội suy tới `(x2,y2)`, mỗi mốc nghỉ `step_pause_ms`;
   - thả chuột trái tại đích; chờ `settle_ms`.
6. Trả kết quả + log. Nếu mất foreground/đổi client size giữa chừng → nhả chuột an toàn, trả lỗi.

## 5. `pet_pickup(u, v, timeout_ms)`

1. Nhận `(u,v)` từ eye/brain (orb do mắt phát hiện động, không lấy từ profile).
2. Guard như `right_click_at`: biên client, foreground, frame client size khớp.
3. `SetCursorPos` tới `(x,y)` → chuột phải (hold theo template) → chờ ngắn.
4. Trả `{ok, clicked_screen, normalized, ...}`.
5. **Không tự xác nhận orb đã mất** — brain/script test gọi eye quét lại; nếu orb còn thì gọi lại `pet_pickup` (có cooldown) tới khi hết `timeout_ms`/số lần retry.

## 6. Hàng đợi, timeout, dừng khẩn cấp

- Mọi tool chạy tuần tự qua **1 hàng đợi**; lệnh sau không chen vào lệnh đang chạy.
- Tool dài (drag, batch roll) tự chia delay giữa các bước; có timeout tổng.
- Hotkey dừng khẩn cấp (đăng ký toàn cục) hoặc tool `stop`:
  - hủy lệnh hiện tại, nhả chuột/phím (LEFTUP/RIGHTUP nếu đang giữ),
  - xóa hàng đợi,
  - trả `emergency_stop` cho lệnh bị hủy,
  - không nhận lệnh mới cho tới khi người dùng bật lại.

## 7. Xử lý lỗi

| Mã lỗi | Khi nào |
|---|---|
| `target_out_of_bounds` | `(u,v)` ngoài `[0,1]` hoặc pixel ngoài client |
| `window_not_foreground` | Game không foreground / không tìm thấy HWND |
| `stale_frame` | Client size hiện tại khác frame eye |
| `profile_not_found` | Không có profile khớp fingerprint |
| `invalid_argument` | Chỉ số bench/cell/slot không hợp lệ |
| `emergency_stop` | Người dùng dừng khẩn cấp |
| `timeout` | Lệnh chạy quá thời gian cho phép |
| `input_failed` | Win32 API lỗi (SetCursorPos/mouse_event/keybd_event) |

## 8. Bản thử nhỏ đầu tiên (spike)

Trước khi xây đầy đủ: MCP/CLI tối giản với `get_geometry`, `click_at`, `right_click_at`, `drag` + tự nhập toạ độ tay; test trong game thật một thao tác kéo tướng để xem game có nhận input mô phỏng không và cần nhịp bao nhiêu ms. Kết quả ghi lại vào GOTCHA.

## 9. Vai trò của hand trong luồng Jev/OpenRouter

```
eye → Observation JSON → brain dựng state + questions typed (Choice/Noul/Score/Box)
     → Jev Decisions API (POST /api/v1/decisions) → answers typed + probabilities/confidence
     → brain validate + map option/id (vd orb-1) → (u,v) từ observation hiện tại
     → hand.pet_pickup(u, v)  hoặc hand.move_champion(from, to)…
```

- Hand **không** nhận raw answer của Jev/LLM và **không** gọi OpenRouter; mọi thứ hand nhận đã qua validate/map ở brain.
- Hand vẫn tự validate lại: schema/tham số, toạ độ trong `[0,1]`/client rect, foreground, client size khớp frame, profile hợp lệ.
- Tool batch (`roll_shop(times)`) chạy hoàn toàn trong hand với delay giữa các lần để tránh gọi Jev từng click.
- Kết quả trả về (`ok`, `clicked_screen`, `normalized`, `client`, `duration_ms`) để brain log + verify bằng eye.

## 10. Logging bắt buộc

Mọi bước guard/queue/profile/gesture/input/result/stop/selftest + function quan trọng (chuyển toạ độ `(u,v)→pixel`, validate tham số, giải phóng chuột/phím khi lỗi) phải log theo [`LOGGING.md`](LOGGING.md): `hand.guard`, `hand.queue`, `hand.profile`, `hand.gesture`, `hand.input`, `hand.result`, `hand.stop`, `hand.selftest`, exception; đủ `trace_id`/`action_id`/`frame_id`, input→output, expected/actual khi lỗi, latency, `error{...}`; không log secret/base64/từng pixel; giới hạn **500 dòng cuối** (logger chung, lock/trim; test bắt buộc).

## 11. App LearnReplay (Học → Phân tích log → Khám phá → Phân tích ảnh → Lệnh mới)

Chi tiết ở [`apps/LearnReplay/README.md`](../apps/LearnReplay/README.md):

1. **Học:** **reset toàn bộ dữ liệu phiên cũ trước khi ghi** (`learn/`, `flows/`, `explore/` kể cả screenshots + UI output/ảnh/textbox/preview; log `hand.learn.reset`; giữ lại log flow) → poll chuột/phím (bỏ qua khi app mình foreground, bỏ qua F9); mỗi event/action **ghi kèm app identity**: `window_title`, `window_class`, `pid`, `process_name`, `process_path` (đường dẫn exe); log `hand.learn.app` khi đổi app → action log (`click` / `type_text` / `key`) lưu `%LOCALAPPDATA%\brain_eye_hand\learn\last-learn.json`; khi dừng xác định `TargetApp {name, exe_path, window_title, window_class}` (`hand.learn.target_app`) và hiển thị trên UI.
**Replay guard (Khám phá + lệnh mới):** trước replay, nếu app đích đã mở đúng cửa sổ khớp title đã học → focus + bỏ qua click desktop launch (`hand.replay.launch_skip`); nếu chưa mở + có `TargetApp.ExePath` → chạy theo đường dẫn, chờ **đúng cửa sổ khớp title+exe** rồi focus (`hand.replay.launch_by_path`); nếu cùng app đang mở cửa sổ khác title (vd `Đăng nhập`) hoặc quá 6s không ra cửa sổ đích → dừng với lỗi rõ kèm `visible_windows[]`, không mở thêm instance, không fallback click desktop; nếu không có path → replay click desktop có guard. Khi **học**, mỗi click ghi kèm rect top-level window + offset tương đối `(RelX,RelY)`; 2 click liên tiếp cùng điểm/cửa sổ cách nhau ≤500ms (dung sai 4px) được gộp thành 1 action `ClickCount=2` (`double click`); click cuối nếu `GetForegroundWindow()==0` thì fallback `WindowFromPoint`. Khi **replay**, click trên cửa sổ app dùng `rect cửa sổ hiện tại + offset` (`ReplayLogic.ResolveClickPoint`) để cửa sổ mở ở vị trí khác vẫn bấm đúng control (bài học AutoTask G16); double-click gửi 2 cú cách ~110ms, chỉ chụp 1 ảnh vision trước cặp click (không chèn chờ giữa 2 cú — AutoTask G11); click desktop/flow cũ không có offset vẫn dùng toạ độ tuyệt đối. Trước **mỗi bước**: `hand.replay.guard` kiểm foreground khớp **cả title lẫn process** đã học, cửa sổ tại điểm click (đã map offset) đúng app đích (không phải app mình/cửa sổ khác), click desktop phải còn trên desktop; lệch → dừng ngay với lỗi rõ ràng, không click/type tiếp. Main form minimize khi replay; preview nổi click-through.
2. **Phân tích (lần 1):** LLM (`OPENROUTER_VISION_MODEL` qua OpenRouter chat/completions — Jev không trả text tự do) đọc action log → flow JSON: `parameters[]` (giá trị gõ có thể thay), `steps[]` có `vision_needed` + `vision_prompt` cho bước cần nhìn màn hình (vd click sản phẩm/EAN praha).
3. **Khám phá:** replay flow; bước `vision_needed` chụp màn hình, hiển thị ảnh trong app + cửa sổ preview nổi không cướp focus; lưu `explore/explore.json` + ảnh.
4. **Phân tích (lần 2 — khuyến nghị, không bắt buộc):** gửi flow + ảnh các bước quan trọng cho LLM vision → `visual_description` / `anchors` / `target_hint`. Textbox lệnh + nút **Thực hiện lệnh** enable ngay sau khi Phân tích log (`ReplayLogic.CanRunCommand` — không cần `VisualAnalyzed`), vì bước vision lúc thực hiện lệnh tự chụp ảnh màn hình mới.
5. **Lệnh mới:** textbox + nút Thực hiện lệnh (hoặc Enter) → LLM trả `parameters{...}` + `vision_targets{step_index: mô tả}` + `analyze_detail`/`detail_question` → replay với giá trị mới; bước `vision_click` chụp màn hình hiện tại, **ưu tiên `RowLocator` tìm dòng highlight xanh đang được app tự select** (vd sau Enter tìm mã hàng) để double-click đúng dòng, fallback LLM `LocateTargetAsync`; nếu `analyze_detail=true`, trước khi bước kế tiếp đóng cửa sổ mới mở (vd Tìm Hàng Chi Tiết), chụp crop cửa sổ đó + `AnalyzeDetailImageAsync` đọc bảng trả lời câu hỏi (lần kiểm kê/giờ kiểm/ID kiểm/tổng kus), kiểm `ma_hang` trong ảnh khớp tham số (lệch → `detail_code_mismatch`), in câu trả lời ra output + preview + `last-command-run.json`. F9 dừng khẩn cấp. Log đầy đủ events ở `hand/docs/LOGGING.md` + `brain/docs/LOGGING.md`.
6. **Build/nâng cấp LearnReplay:** tự đóng `LearnReplay.exe` đang mở từ `hand/apps/LearnReplay/bin/...` (ưu tiên `CloseMainWindow`, chờ ~3s, rồi `Kill` nếu cần; không đóng app đích) → build lại **cả Debug và Release** (`pwsh hand/apps/LearnReplay/build.ps1 -All`) → kiểm `0 Warning(s) 0 Error(s)`; không để bản cũ nằm lại.
