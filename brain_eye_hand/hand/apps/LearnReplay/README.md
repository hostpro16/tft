# LearnReplay (WinForms .NET Framework 4.8)

App đơn giản "chưng cất tinh hoa hand" để thử luồng **Học → Phân tích log → Khám phá → Phân tích ảnh → Lệnh mới**.

## Luồng sử dụng

1. **Bấm Học** → **reset lại mọi thứ từ đầu** (xóa `last-learn.json`, `flow.json`, `explore.json`, ảnh chụp cũ, `last-command-run.json`, xóa output/ảnh/textbox trên UI, đóng preview; log `hand.learn.reset`) → chuyển sang app đích làm thao tác (vd đăng nhập, click ô tìm kiếm, gõ `123456`, Enter, click sản phẩm) → bấm **Dừng học (F9)** hoặc quay lại bấm nút.
   - App ghi raw events chuột/phím (poll `GetAsyncKeyState`, bỏ qua khi cửa sổ app đang foreground, bỏ qua F9), dựng action log dễ đọc (click / type_text / key), lưu `%LOCALAPPDATA%\brain_eye_hand\learn\last-learn.json`.
   - **Nhận diện app đang thao tác:** mỗi event/action lưu kèm `window_title`, `window_class`, `pid`, `process_name`, **`process_path` (đường dẫn exe)**; log `hand.learn.app` khi đổi app, `hand.learn.target_app` + `hand.learn.saved` khi dừng; UI hiển thị **App đích: name | path | window**. Flow phân tích lưu `TargetApp {name, exe_path, window_title, window_class}`.
2. **Bấm Phân tích (lần 1)** → gửi action log + prompt cho LLM (OpenRouter chat model trong `OPENROUTER_VISION_MODEL`) → nhận flow JSON:
   - `parameters[]`: tham số biến (vd `ma_hang` / `search_term` default `123456`) gắn vào bước `type_text`.
   - `steps[]`: mô tả từng bước, `vision_needed` + `vision_prompt` cho bước cần nhìn màn hình (vd click kết quả sản phẩm).
   - Lưu `%LOCALAPPDATA%\brain_eye_hand\flows\flow.json`.
3. **Bấm Khám phá** → replay flow đã học; tại mỗi bước `vision_needed=true`:
   - chụp màn hình (`explore-step<id>-<time>.png`),
   - hiện ảnh vừa chụp trong app (PictureBox) + cửa sổ preview nổi không cướp focus, **click-through** (WS_EX_TRANSPARENT) ~1.5 giây,
   - lưu metadata vào `%LOCALAPPDATA%\brain_eye_hand\explore\explore.json`.
   - **Trước khi replay:** nếu app đích (khớp **cả title+ExePath**) đã mở → focus app + **bỏ qua các bước click desktop launch**; nếu chưa mở và có `ExePath` → chạy app theo đường dẫn, chờ **đúng cửa sổ khớp title+exe**, focus + bỏ qua click desktop; nếu chỉ thấy cửa sổ cùng exe khác title (vd `Đăng nhập`) hoặc quá 6s không ra cửa sổ đích → dừng với lỗi rõ kèm `visible_windows[]`, không mở thêm instance và không fallback click desktop; nếu không có path → replay click desktop nhưng có guard.
   - **Toạ độ tương đối:** khi học, mỗi click ghi kèm rect cửa sổ top-level + offset `(RelX,RelY)`; khi replay, click trên cửa sổ app được tính lại = `rect cửa sổ hiện tại + offset` nên cửa sổ mở ở vị trí khác vẫn bấm đúng control (bài học production AutoTask G16); click desktop/flow cũ không có offset vẫn dùng toạ độ tuyệt đối. Nếu `GetForegroundWindow()==0` lúc ghi, lấy cửa sổ tại điểm click bằng `WindowFromPoint`.
   - **Double-click:** 2 click cùng điểm/cửa sổ cách nhau ≤500ms được gộp thành 1 action `ClickCount=2` (log ghi `double click`); replay gửi 2 cú cách ~110ms và chỉ chụp 1 ảnh vision trước double-click (không chèn chờ giữa 2 cú — tham khảo AutoTask G11).
   - **Guard trước mỗi bước** (`hand.replay.guard`): kiểm foreground khớp **cả title lẫn process** của bước đã học (cùng exe khác title vẫn tính mismatch); kiểm cửa sổ tại điểm click (đã map offset) đúng app đích (không phải cửa sổ LearnReplay/cửa sổ khác); bước click desktop phải thực sự còn trên desktop. Lệch → **dừng ngay với lỗi rõ ràng** (`foreground_mismatch`, `click_point_mismatch`, `click_point_out_of_screen`, `launch_point_blocked`, `launch_point_own_app`…) thay vì click bừa làm sai cả flow. Main form tự minimize khi replay.
4. **Bấm Phân tích (lần 2 — khuyến nghị, không bắt buộc)** → gửi flow + ảnh các bước quan trọng cho LLM vision → cập nhật `visual_description`, `anchors`, `target_hint` cho từng bước cần mắt; lưu flow (`visual_analyzed=true`). **Textbox lệnh + nút Thực hiện lệnh đã enable ngay sau khi Phân tích log** (bước 2), không cần chờ phân tích ảnh; bước vision lúc thực hiện lệnh tự chụp ảnh màn hình mới và gọi LLM vision tìm mục tiêu. Phân tích ảnh chỉ giúp mô tả mục tiêu tốt hơn.
5. **Nhập lệnh mới vào textbox** (vd *"tìm hàng 456789 đi rồi click vào ean sản phẩm praha"*) → bấm **Thực hiện lệnh** (hoặc Enter):
   - LLM hiểu lệnh → trả `{understood, summary, parameters, vision_targets, analyze_detail, detail_question}` (map tham số mới vào `parameters`, mô tả mục tiêu cho bước vision; `analyze_detail=true` khi câu hỏi cần đọc thông tin từ cửa sổ chi tiết mở ra sau bước vision).
   - App replay flow: bước `type_text` dùng giá trị tham số mới; bước `click` có `vision_needed=true` thì chụp màn hình hiện tại:
     - Nếu là double-click (`ClickCount>=2`): ưu tiên `RowLocator` quét pixel highlight xanh của dòng đang được app tự select (vd sau Enter tìm mã hàng) và double-click tâm dòng đó; fallback gửi ảnh + mô tả cho LLM vision trả `(x_norm,y_norm)`.
     - Ngay sau khi vision mở cửa sổ mới (vd `Tìm Hàng Chi Tiết`) và trước khi bước kế tiếp đóng nó: nếu `analyze_detail=true`, chụp ảnh **crop cửa sổ đó** (JPEG maxWidth 1600) → LLM vision `analyze_detail` đọc bảng (mã hàng, tổng dòng, tổng kus, các lần kiểm kê/giờ kiểm/ID kiểm) → in câu trả lời ra output + lưu `last-command-run.json` + hiện ảnh preview. Kiểm tra mã hàng đọc được khớp tham số; lệch → dừng với `detail_code_mismatch` để không trả lời cho dòng click nhầm.
   - Hiển thị ảnh chụp từng lần như bước Khám phá; log toàn bộ.
6. **F9** = dừng khẩn cấp (dừng ghi / dừng Khám phá / dừng thực hiện lệnh).

## Build & chạy

```powershell
# build cả Debug + Release, tự đóng LearnReplay đang chạy từ bin của repo trước khi build:
pwsh hand/apps/LearnReplay/build.ps1 -All
# hoặc build 1 cấu hình (script vẫn tự đóng bản đang chạy để không bị khoá exe):
pwsh hand/apps/LearnReplay/build.ps1 -Configuration Release
# chạy:
hand\apps\LearnReplay\bin\Release\net48\LearnReplay.exe
```

**Luật build/nâng cấp:** mỗi lần sửa/nâng cấp LearnReplay phải tự đóng instance `LearnReplay.exe` đang mở từ `hand/apps/LearnReplay/bin/...` (không đóng app đích) rồi build lại **cả Debug và Release**, kiểm `0 Warning(s) 0 Error(s)`; không để bản cũ nằm lại. `build.ps1` làm tự động bước đóng + build.

Yêu cầu: .NET Framework 4.8 targeting pack (máy anh ViAn đã có); file `.env` ở repo root với `OPENROUTER_API_KEY`, `OPENROUTER_VISION_MODEL=deepseek/deepseek-v4.1-flash-1214` (LLM phân tích cần chat/vision model trả text — Jev không trả text tự do nên app dùng `OPENROUTER_VISION_MODEL`).

## Dữ liệu & log (local)

- `%LOCALAPPDATA%\brain_eye_hand\logs\flow.jsonl` — log JSONL dùng chung, **tối đa 500 dòng cuối**, lock + trim atomic, không log API key/base64 ảnh/từng pixel.
- `%LOCALAPPDATA%\brain_eye_hand\learn\last-learn.json` — raw events + action log.
- `%LOCALAPPDATA%\brain_eye_hand\flows\flow.json` — flow đã phân tích (tham số, bước, mô tả ảnh).
- `%LOCALAPPDATA%\brain_eye_hand\explore\explore.json` + `screenshots\*.png` — ảnh chụp ở bước cần mắt.
- `%LOCALAPPDATA%\brain_eye_hand\flows\last-command-run.json` — tóm tắt lần thực hiện lệnh gần nhất.

Lưu ý bảo mật: file học lưu thao tác + chữ đã gõ (có thể có mật khẩu nếu anh ghi lúc đăng nhập) trong `%LOCALAPPDATA%`; không commit thư mục này; log hệ thống chỉ ghi độ dài/hash của text, không ghi nội dung.

## Mã nguồn

| File | Việc |
|---|---|
| `Program.cs` | Khởi động, DPI awareness PerMonitorV2, TLS 1.2 |
| `MainForm.cs` | UI nút Học / Phân tích / Khám phá / textbox + Thực hiện lệnh; F9 hotkey |
| `InputRecorder.cs` | Poll chuột/phím, ghi raw events + rect cửa sổ/offset (bỏ qua app mình + F9; fallback `WindowFromPoint` khi foreground 0) |
| `ActionBuilder.cs` | Raw events → action log (click / double-click `ClickCount=2` / type_text / key; click có `RelX/RelY/HasWindowOffset` + rect cửa sổ) |
| `InputSender.cs` | SetCursorPos + SendInput unicode / keybd_event / mouse_event |
| `ScreenCapture.cs` | Chụp màn hình chính, resize JPEG cho LLM |
| `FlowAnalyzer.cs` | Prompt + parse 3 lần gọi LLM (log → ảnh → lệnh) |
| `FlowRunner.cs` | Khám phá (replay + chụp ảnh) & thực hiện lệnh (vision click) |
| `OpenRouterClient.cs` | Gọi OpenRouter chat/completions (reasoning effort low, max_tokens mặc định 8192; tự retry 1 lần lên 16384 nếu `finish_reason=length`, log `brain.llm.retry`) |
| `FlowLogger.cs` | Logger JSONL 500 dòng cuối, lock đa tiến trình, redaction |
| `SessionReset.cs` | Reset sạch dữ liệu phiên cũ khi bấm Học (learn/flow/explore/screenshots/command run) |
| `ScreenshotPreviewForm.cs` | Cửa sổ nổi hiển thị ảnh vừa chụp, không cướp focus |
| `Models.cs`, `JsonUtil.cs`, `DotEnv.cs`, `DataStore.cs`, `NativeMethods.cs` | Model / JSON / đọc .env / lưu file / P/Invoke |

## Guard chống sai vị trí / sai flow

- `hand.learn.app` / `hand.learn.target_app`: học xong biết app đích là gì (tên, đường dẫn exe, title, class).
- `hand.replay.launch_skip`: app đích đã mở sẵn → focus + bỏ qua click desktop (không click mù vào vị trí icon có thể bị che).
- `hand.replay.launch_by_path`: app chưa mở → chạy theo `TargetApp.ExePath`, chờ đúng cửa sổ khớp title+exe, focus; timeout/cùng exe khác title → dừng với `launch_window_not_found`/`target_window_not_found` + `visible_windows[]`.
- `hand.replay.guard`: trước mỗi bước kiểm foreground (bắt buộc khớp cả title lẫn process) + cửa sổ tại điểm click; sai → dừng, log expected/actual, không thao tác tiếp.
- Preview form click-through (không chặn click replay), main form minimize khi replay (không che app đích).

## Tổng quát hoá theo task (#01, #02, #03…)

- Xem [`TASKS.md`](TASKS.md): phân loại **phần cố định/engine dùng chung phải tách ra** vs **phần linh hoạt theo từng task**; đánh dấu rõ các đoạn `TASK-01-ONLY` hiện **chỉ phù hợp Task #01** (KIEM_KE_CUOI_NAM.exe — kiểm kê PRAHA): `RowLocator` highlight xanh, prompt/schema đọc bảng kiểm kê, heuristic câu hỏi, observe/analyze sau vision.
- Tương lai có task #02, #03, #04, #05…: mỗi task tạo `tasks/task-XX-<slug>.md` + playbook/strategy riêng, không hardcode mẹo task #01 vào engine.

## Test

```powershell
# unit tests (không mạng)
dotnet run --project tests/LearnReplay.Tests/LearnReplay.Tests.csproj -c Release

# kèm integration test gọi OpenRouter thật (dùng .env; tốn vài cent)
dotnet run --project tests/LearnReplay.Tests/LearnReplay.Tests.csproj -c Release -- --ai

# test đọc ảnh chi tiết bằng vision thật (không ghi đè flow.json; chỉ gọi analyze_detail)
dotnet run --project tests/LearnReplay.Tests/LearnReplay.Tests.csproj -c Release -- --detail "đường_dẫn_ảnh.png"
```

Test bao phủ: logger trim đúng 500 dòng/thứ tự/JSON/redaction/concurrent; ActionBuilder gộp click + gõ text + phím; JsonUtil extract JSON từ markdown; FlowData roundtrip; AI integration (log → flow có param + vision step; lệnh mới → param 456789 + target praha).
