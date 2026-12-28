# TASKS — LearnReplay theo từng task (#01, #02, #03, #04, #05, …)

> Cập nhật: 2026-12-28. Living document — mỗi task mới hoặc phát hiện phần đặc thù task nào thì ghi ngay vào đây.
> Hiện tại **chỉ có Task #01** (kiểm kê cuối năm PRAHA — `KIEM_KE_CUOI_NAM.exe`). Tương lai sẽ có task #02, #03, #04, #05… rất nhiều; không được biến mẹo riêng của task #01 thành luật chung của engine.

## 0. Nguyên tắc phân loại

1. **Engine cố định (task-agnostic):** phần dùng chung cho mọi task → phải tách khỏi task #01, không hardcode app/dữ liệu task #01 vào đây.
2. **Playbook theo task:** thông tin riêng của từng task (app đích, title, flow, tham số, locator, schema đọc ảnh, câu trả lời, chính sách dừng/đóng cửa sổ) → khai báo/cấu hình theo task, không nhét vào engine.
3. **Đánh dấu `TASK-01-ONLY`:** bất kỳ đoạn code/prompt/heuristic nào hiện chỉ đúng cho task #01 phải được ghi rõ `TASK-01-ONLY` trong code + ghi trong file này; task #02+ sẽ thay bằng strategy/profile riêng.

## 1. Phần CỐ ĐỊNH / engine dùng chung (phải tách ra, dùng cho mọi task)

| Thành phần | File hiện tại | Nhiệm vụ chung | Trạng thái tách |
|---|---|---|---|
| Ghi raw events + gộp double-click | `InputRecorder.cs`, `ActionBuilder.cs`, `Models.cs` (`LearnRawEvent`, `LearnAction`) | Poll chuột/phím, bỏ qua app mình/F9, lưu rect cửa sổ + offset tương đối, gộp 2 click nhanh thành `ClickCount=2` | Đã tách khỏi app đích; dùng chung |
| Nhận diện cửa sổ + guard | `WindowProbe.cs`, `ReplayLogic.cs` (phần `MatchesStepWindow`/`MatchesTarget`/`ResolveClickPoint`/`CanRunCommand`), `NativeMethods.cs` (`GetWindowRect`…) | So khớp title+process, foreground/điểm click, launch-by-path, focus app, toạ độ tương đối theo rect cửa sổ, chặn click sai | Đã tách; còn vài default nghiêng Windows desktop (`IsDesktopTitle`…) chấp nhận được |
| Phát input | `InputSender.cs` | `SetCursorPos` + `mouse_event` nút, click/double-click (`clickCount`), type unicode, keybd_event | Đã tách; dùng chung (tham khảo AutoTask) |
| Vòng replay cơ bản | `FlowRunner.cs` (`PrepareReplay`, `GuardBeforeStep`, `RunExploreAsync`, `RunCommandAsync` phần lõi) | Chờ delay, guard từng bước, skip click desktop launch, replay step, F9 stop, log | **Cần tách dần**: đang chứa block task #01 (`RowLocator`, observe/analyze detail) — xem §5 |
| Gọi LLM/OpenRouter base | `OpenRouterClient.cs` (`ChatAsync`, retry `finish_reason=length`, log request/response/usage; `LocateTargetAsync` chung) | HTTP OpenRouter, reasoning low, max_tokens 8192→retry 16384, parse response, redact key | Đã tách; **riêng `AnalyzeDetailImageAsync` đang là TASK-01-ONLY** |
| Phân tích log → flow / hiểu lệnh | `FlowAnalyzer.cs` phần schema chung (`AnalyzeLearnLogAsync`, `AnalyzeWithScreenshotsAsync`, `InterpretCommandAsync` schema `parameters`/`vision_targets`/`analyze_detail`) | LLM đọc action log tạo flow JSON, hiểu lệnh mới map tham số/vision target | Schema chung đã tách; **`LooksLikeDetailQuestion` là TASK-01-ONLY** |
| Lưu trữ / log / tiện ích | `FlowLogger.cs`, `SessionReset.cs`, `DataStore.cs`, `DotEnv.cs`, `JsonUtil.cs`, `ScreenCapture.cs` base (`CaptureToPng`, `CaptureRegionToPng`, `MakeJpegForLlm`) | Log JSONL 500 dòng cuối, lock/redact, reset phiên, đọc/ghi JSON, chụp màn hình/crop ảnh | Đã tách; lưu ý `ScreenCapture` hiện chỉ màn hình chính (multi-monitor sẽ mở rộng sau) |
| UI quy trình chung | `MainForm.cs` (nút Học/Phân tích/Khám phá/Thực hiện lệnh, status, output, preview, F9), `ReplayLogic.CanRunCommand` | Điều khiển luồng học → phân tích → khám phá → lệnh; enable textbox lệnh theo flow đã phân tích log | Đã tách; dùng chung |
| Test nền | `tests/LearnReplay.Tests/Program.cs` (logger, ActionBuilder, JsonUtil, FlowData roundtrip, ReplayLogic, WindowProbe, OpenRouter retry, RowLocator) | Test logic thuần | Dùng chung; test `RowLocator` hiện là test cho strategy task #01 (cần chuyển vào bộ test task riêng khi tách) |

## 2. Phần LINH HOẠT THEO TASK (playbook/strategy — khai báo riêng cho từng task)

| Hạng mục | Task #01 hiện tại (chỉ phù hợp task này) | Task #02, #03, #04, #05… dự kiến |
|---|---|---|
| App đích / cửa sổ | `KIEM_KE_CUOI_NAM.exe`; các title `Cài đặt`, `Danh sách kiểm kê`, `KIỂM KÊ CUỐI NĂM PRAHA 2026`, `Tìm Hàng Chi Tiết` | App/exe/title khác → khai báo trong task profile |
| Flow & tham số | Flow 9 bước: tìm mã `ma_hang` → Enter → double-click dòng → mở `Tìm Hàng Chi Tiết` → đóng | Flow/tham số riêng từng task; nên lưu kèm `task_id` |
| Locator cho bước vision | **TASK-01-ONLY:** `RowLocator` quét dải highlight xanh `#0078D7` (≥30% chiều rộng vùng cửa sổ, cao ≥6px), giả định “Enter tìm mã hàng → app tự select dòng”; fallback `LocateTargetAsync` | Task #02+: strategy khác (OCR, UI Automation/control tree, template/anchor, ROI crop + vision…). Cần registry locator theo task/step |
| Đọc ảnh chi tiết | **TASK-01-ONLY:** sau vision click mở cửa sổ mới → trước bước kế tiếp đóng cửa sổ → chụp crop cửa sổ → prompt/schema bảng kiểm kê: `ma_hang`, `tong_dong`, `tong_kus`, `lan_kiem_ke[{so_luong, cong_thuc, vi_tri, gio_kiem, id_kiem}]`, `answer` | Task #02+: analyzer/prompt/schema riêng (hóa đơn, bảng lương, form, PDF, web…) |
| Kiểm tra sai hàng | **TASK-01-ONLY:** đối chiếu `ma_hang` đọc từ ảnh với tham số lệnh → lệch báo `detail_code_mismatch` | Tổng quát hoá thành `identity_param` + `identity_field` khai báo theo task |
| Heuristic câu hỏi chi tiết | **TASK-01-ONLY:** `LooksLikeDetailQuestion` bật `analyze_detail` khi lệnh chứa `?`, `bao nhiêu`, `lần nào`, `những lần`, `tổng `, `kus`, `chi tiết` | Task #02+: dựa hoàn toàn vào LLM hoặc từ khoá khai báo theo task |
| Chính sách kết thúc | Flow đã học có bước đóng `Tìm Hàng Chi Tiết` + đóng cửa sổ chính; app chụp/đọc chi tiết trước khi đóng | Task #02+: cờ `keep_open_after_observe` / `stop_after_step` / cleanup policy riêng |
| Màu/ngưỡng highlight & timing | Màu `#0078D7` (theme sáng Windows), ngưỡng 30%, ±4px, double-click ≤500ms, 2 cú cách ~110ms | Theme tối/khác phải cấu hình; ngưỡng OS/timing có thể để trong task profile |
| Fixtures / dữ liệu kiểm chứng | `2.PNG`, `1062861` (16 dòng/2282 kus), lệnh `6015475` → 3 lần/43 kus | Fixtures riêng theo task (`tasks/task-02/…`) |

## 3. Danh sách task

| Task | Tên | Trạng thái | Ghi chú |
|---|---|---|---|
| **#01** | Kiểm kê cuối năm PRAHA (`KIEM_KE_CUOI_NAM.exe`) | ✅ Đã triển khai (LearnReplay) | Các phần `TASK-01-ONLY` ở §2 chỉ phù hợp task này |
| #02 | (chưa có) | ⏳ Dự kiến | Sẽ tạo `tasks/task-02-<slug>.md` + playbook/strategy riêng |
| #03 | (chưa có) | ⏳ Dự kiến | … |
| #04 | (chưa có) | ⏳ Dự kiến | … |
| #05 | (chưa có) | ⏳ Dự kiến | … |

## 4. Quy ước khi thêm task #02, #03, #04, #05…

1. Tạo `tasks/task-XX-<slug>.md`: app/exe/title, các cửa sổ, flow steps, tham số, locator cho bước vision, cửa sổ cần observe + schema đọc ảnh, identity check, chính sách kết thúc, fixtures.
2. Khai báo task profile/strategy tương ứng; không sửa engine theo kiểu `if (task == 1)`.
3. Nếu cần strategy mới (vd OCR/UIA) → thêm implementation sau interface chung + test riêng của task.
4. Đánh dấu code cũ `TASK-01-ONLY` và chuyển dần sang `Task01...`/strategy riêng khi tách.
5. Cập nhật bảng §3 + docs/LOGGING + GOTCHA + test.

## 5. Roadmap tách code task #01 khỏi engine (chưa làm ngay, ghi để không quên)

- [ ] `TaskProfile`/`ITaskStrategy`: target app + window matcher, locator strategy cho từng step, observer/analyzer sau bước vision, identity check, stop/cleanup policy.
- [ ] Đưa `RowLocator` ra sau interface `ISelectedRowLocator` (task #01 dùng `HighlightSelectedRowLocator`; task #02+ có thể dùng `VisionLocator`, `UiaLocator`, `OcrLocator`…).
- [ ] Tách `OpenRouterClient.AnalyzeDetailImageAsync` + `FlowRunner.ObserveAndAnalyzeDetailAsync` thành `IDetailAnalyzer` cấu hình prompt/schema theo task (task #01 = bảng kiểm kê PRAHA).
- [ ] Chuyển `LooksLikeDetailQuestion` + check `ma_hang` sang task config (`identity_param`, `identity_field`, từ khoá câu hỏi).
- [ ] Thêm `task_id` vào flow JSON / `last-command-run.json` / log events.
- [ ] Hỗ trợ multi-monitor cho `ScreenCapture`; locator UIA/OCR/template cho UI không highlight.
- [ ] Tách test `RowLocator`/fixtures task #01 sang bộ test task; engine tests giữ task-agnostic.
- [ ] Cấu hình `keep_open_after_observe`/`stop_after_step` để task không bị đóng app ngoài ý muốn.

## 6. Đánh dấu `TASK-01-ONLY` trong code hiện tại

| File | Vị trí/ý nghĩa |
|---|---|
| `RowLocator.cs` | Toàn bộ class: nhận diện dải highlight xanh `#0078D7` + giả định dòng đang select là mục tiêu (DataGridView WinForms theme sáng, sau Enter tìm mã hàng) |
| `FlowRunner.cs` | Block `RowLocator.TryFindSelectedRow` trong `RunCommandAsync` (vision double-click); block `pendingDetailAnalysis` + `ObserveAndAnalyzeDetailAsync` (chụp cửa sổ mới mở sau vision, đối chiếu `ma_hang`, trả lời) |
| `OpenRouterClient.cs` | `AnalyzeDetailImageAsync`: prompt/schema đọc bảng kiểm kê PRAHA (`ma_hang`/`tong_dong`/`tong_kus`/`lan_kiem_ke` + cột Mã Hàng/Tên Hàng/Số Lượng/Công Thức/Vị Trí/Giờ Kiểm/ID Kiểm) |
| `FlowAnalyzer.cs` | `LooksLikeDetailQuestion`: heuristic tiếng Việt theo từ khoá kiểm kê (`kus`, `bao nhiêu`, `lần nào`…) bật `analyze_detail` |
| `tests/LearnReplay.Tests/Program.cs` | `TestRowLocator` (màu highlight test), `--detail` fixture ảnh `2.PNG` |
