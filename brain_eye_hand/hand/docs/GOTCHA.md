# GOTCHA — hand

> Bẫy của tầng tay. Thêm mục mới `Gxx` (không tái dùng số cũ trong file này). Cập nhật lần cuối: 2026-12-28.

Độ tin cậy: `✅` đã kiểm chứng (bài học từ AutoTask hoặc test thật) · `🔶` suy luận/kinh nghiệm · `❓` chưa xác minh.

---

### G01 — DPI awareness thiếu làm toạ độ lệch khi Windows scale 125%/150%
- **Triệu chứng:** click lệch đều khỏi vị trí mắt thấy; `SetCursorPos` tới chỗ khác ảnh chụp.
- **Nguyên nhân:** process không bật DPI awareness → Windows ảo hoá toạ độ.
- **Xử lý:** manifest `PerMonitorV2`; dùng pixel vật lý; self-test 3 điểm với eye sau khi khởi động. 🔶

### G02 — `mouse_event(MOVE|ABSOLUTE)` làm lệch tới 1 px
- **Triệu chứng:** click lệch 1 px (vd 114 → 113, 500 → 499).
- **Nguyên nhân:** chuột tuyệt đối chỉ có 65536 mức, Windows làm tròn xuống (bài học AutoTask G12/G13).
- **Xử lý:** **chỉ** dùng `SetCursorPos` để đặt vị trí; `mouse_event` chỉ dùng nhấn/thả nút. ✅ (đã đo trên máy thật bên AutoTask)

### G03 — Kéo thả nhảy cóc/không mốc trung gian làm game không nhận
- **Triệu chứng:** thả tướng không dính, game không coi là kéo.
- **Nguyên nhân:** `SetCursorPos` thẳng tới đích quá nhanh; game cần chuỗi di chuyển + thời gian giữ.
- **Xử lý:** gesture template có `hold_before_move_ms`, `steps`, `step_pause_ms`, `settle_ms`; ghi mẫu từ người dùng thật. 🔶

### G04 — Thời gian kéo cố định (ms) làm thao tác sai trên màn hình khác độ phân giải
- **Triệu chứng:** màn 4K kéo quá nhanh hoặc màn nhỏ kéo quá chậm.
- **Nguyên nhân:** lưu `duration_ms` cố định thay vì tốc độ.
- **Xử lý:** lưu `speed_px_per_ms`; lúc phát `duration = distance_px / speed`, kẹp min/max. 🔶

### G05 — Cửa sổ game đổi kích thước giữa lúc mắt chụp và tay bấm
- **Triệu chứng:** click trúng chỗ cũ; kéo thả lệch.
- **Nguyên nhân:** frame eye dùng client rect cũ; tay đọc rect mới.
- **Xử lý:** hand kiểm `client.width/height` hiện tại khớp frame eye; khác → `stale_frame`, yêu cầu quét lại.

### G06 — Game fullscreen exclusive làm toạ độ/cửa sổ không ổn định
- **Triệu chứng:** click lệch, capture đen, khó xác định client rect.
- **Nguyên nhân:** fullscreen exclusive không có client rect windowed bình thường.
- **Xử lý:** yêu cầu game chạy **borderless windowed**; guard kiểm tra chế độ cửa sổ hợp lệ. 🔶

### G07 — Bấm nhầm vào cửa sổ của chính app tool
- **Triệu chứng:** click rơi vào wizard/app thay vì game.
- **Nguyên nhân:** app tool che game hoặc đang foreground lúc phát.
- **Xử lý:** guard kiểm foreground đúng HWND game trước mọi thao tác; wizard ẩn/đặt ngoài vùng client game khi phát; từ chối nếu không phải game (bài học AutoTask: click vào cửa sổ app bị loại khỏi bản ghi). 🔶

### G08 — Anti-cheat/Raw Input chặn input mô phỏng
- **Triệu chứng:** API chạy không lỗi nhưng game không phản hồi; hoặc tài khoản bị cảnh báo/ban.
- **Nguyên nhân:** game dùng Raw Input/DirectInput hoặc anti-cheat (vd Vanguard) phát hiện input tổng hợp.
- **Xử lý:** làm bản thử nhỏ ghi–phát 1 thao tác trước; chấp nhận rủi ro là quyết định chủ dự án; **không** tìm cách bypass anti-cheat. ❓ (chưa test với TFT)

### G09 — Không tìm thấy profile khớp fingerprint / profile lệch tỉ lệ
- **Triệu chứng:** tool ngữ nghĩa báo `profile_not_found` hoặc click UI trượt khi đổi tỉ lệ/HUD scale.
- **Nguyên nhân:** profile lưu theo tỉ lệ/HUD scale; đổi cấu hình là không khớp.
- **Xử lý:** khóa profile `(game, aspect, hud_scale)`; tự nhận fingerprint khi chạy; hướng dẫn chạy lại wizard; self-test sau khi chọn profile.

### G10 — Toạ độ ngoài client hoặc màn hình phụ có toạ độ âm
- **Triệu chứng:** click ra ngoài game, hoặc lệch khi game ở monitor thứ 2 bên trái.
- **Nguyên nhân:** quên kẹp biên; giả định gốc `(0,0)` là màn hình chính.
- **Xử lý:** dùng `ClientToScreen` (virtual screen, có thể âm); kẹp pixel trong client; từ chối `(u,v)` ngoài `[0,1]`.

### G11 — Retry/spam không cooldown làm rối trạng thái game
- **Triệu chứng:** pet đi nhầm, click liên tục vào orb đã mất, hành động sau đè hành động trước.
- **Nguyên nhân:** gọi lặp không chờ game xử lý; nhiều lệnh chạy song song.
- **Xử lý:** 1 hàng đợi tuần tự; cooldown giữa retry; timeout tổng; chờ `settle_ms` sau mỗi lần click/kéo.

### G12 — Dừng khẩn cấp giữa lúc đang giữ chuột/phím
- **Triệu chứng:** thả tay ra chuột vẫn kẹt trạng thái giữ (game tưởng đang kéo).
- **Nguyên nhân:** hủy luồng giữa chừng mà không nhả nút.
- **Xử lý:** `Safety.stop()` gửi UP cho mọi nút/phím đang giữ trước khi thoát; xóa hàng đợi; trả `emergency_stop`.

### G13 — Phím đặc biệt/numpad sai scan code
- **Triệu chứng:** gửi phím ra ký tự khác hoặc game không nhận (vd numpad).
- **Nguyên nhân:** suy đoán scan code (numpad không theo `0x02 + digit`).
- **Xử lý:** dùng bảng scan code chuẩn; bài học AutoTask: `NUMPAD7=0x47`, `NUMPAD8=0x48`, `NUMPAD9=0x49`; phím mở rộng cần cờ extended nếu dùng `keybd_event`/`SendInput`. ✅ (bài học AutoTask)

### G14 — Chuỗi thao tác liên tiếp không chờ animation
- **Triệu chứng:** bước sau bị bỏ qua dù bước trước đã gửi input.
- **Nguyên nhân:** click/kéo xong game còn animation (shop, thả tướng, pet đi bộ).
- **Xử lý:** `settle_ms` sau mỗi hành động; với chuỗi quan trọng dùng vòng kiểm chứng bằng eye thay vì đoán delay cố định.

### G15 — Wizard calibration ghi nhầm toạ độ khi game chưa foreground
- **Triệu chứng:** profile lưu toạ độ của cửa sổ khác hoặc click rơi vào app wizard.
- **Nguyên nhân:** không kiểm tra click có nằm trong vùng game không.
- **Xử lý:** lúc ghi, kiểm điểm click nằm trong client rect của game + game foreground; hiển thị lại `(u,v)` cho user xác nhận; cho phép làm lại.

### G16 — Tham số ảo/tool lạ từ LLM hoặc brain gửi vào hand
- **Triệu chứng:** hand kéo/click sai chỗ, chỉ số bench/slot ngoài phạm vi, toạ độ ngoài màn hình.
- **Nguyên nhân:** raw output LLM chưa validate, hoặc map id sai, hoặc caller gửi `(u,v)` ngoài `[0,1]`.
- **Xử lý:** hand **không** nhận raw LLM; chỉ nhận lệnh đã qua brain validate/map id → `(u,v)`. Hand vẫn tự validate schema/tham số, chỉ số hợp lệ, `(u,v) ∈ [0,1]`, pixel trong client rect, foreground, client size; sai → trả lỗi (`invalid_argument`, `target_out_of_bounds`, `stale_frame`…), không thao tác. 🔶

### G17 — Tool batch (`roll_shop(times)`) bị LLM gọi lặp từng lần làm chậm
- **Triệu chứng:** mỗi click roll phải chờ một vòng LLM → roll 50 vàng rất lâu, tốn token, dễ lỡ nhịp.
- **Nguyên nhân:** để LLM quyết định từng cú click thay vì giao batch cho hand.
- **Xử lý:** hand có tool batch `roll_shop(times)` (delay giữa các lần, timeout tổng); brain/LLM chỉ chọn số lần hoặc giao kế hoạch; verify bằng eye sau batch. 🔶

### G18 — LearnReplay nhận nhầm cửa sổ phụ cùng exe (vd `Đăng nhập`) là cửa sổ đích
- **Triệu chứng:** Khám phá app `DOI_GIA.exe` tự mở theo path → guard dừng ở điểm click rơi xuống desktop (`Program Manager`) dù trước đó đã click vào cửa sổ `Đăng nhập` của cùng app.
- **Nguyên nhân:** `WindowProbe.MatchesTarget`/`MatchesStepWindow` ưu tiên `ProcessPath` trùng là khớp, không kiểm title; `PrepareReplay` chờ cửa sổ đầu tiên của exe (login) thay vì chờ cửa sổ chính khớp title đã học.
- **Xử lý:** match phải khớp title (theo prefix app) + process; launch chờ đúng cửa sổ đích; gặp cửa sổ cùng exe khác title hoặc timeout → dừng với lỗi rõ (`target_window_not_found`/`launch_window_not_found`, kèm `visible_windows`), không mở thêm instance, không fallback click desktop. ✅ (log + test 2026-12-28)

### G19 — LearnReplay Phân tích log báo "JSON không đóng ngoặc đầy đủ" do LLM hết token
- **Triệu chứng:** bấm Phân tích sau khi học flow dài (11 action) → `LỖI Phân tích: JSON không đóng ngoặc đầy đủ`; log `brain.llm.response` có `finish_reason:"length"`, `max_tokens:4096`, `completion_tokens:4096`, `reasoning_tokens:3527`, content bị cắt giữa JSON.
- **Nguyên nhân:** `deepseek/deepseek-v4.1-flash-1214` là reasoning model; `max_tokens` tính cả reasoning tokens; 4096 không đủ cho reasoning + JSON flow dài.
- **Xử lý:** LearnReplay tăng mặc định lên 8192, tự retry 1 lần lên 16384 khi `finish_reason=="length"` (log `brain.llm.retry`); nếu vẫn `length` → lỗi rõ nguyên nhân hết token. Chi tiết root `docs/GOTCHA.md` G27. ✅ (2026-12-28)

### G20 — LearnReplay replay click trượt do cửa sổ app đổi vị trí giữa lúc học và lúc phát
- **Triệu chứng:** học flow `KIEM_KE_CUOI_NAM.exe`, bước click trên `Cài đặt` mở `Danh sách kiểm kê`; replay bấm cùng toạ độ tuyệt đối nhưng trúng ô textbox SQL → foreground vẫn `Cài đặt` → bước sau guard báo `foreground_mismatch`.
- **Nguyên nhân:** toạ độ ghi theo màn hình tuyệt đối; form WinForms mở ở vị trí khác giữa 2 lần chạy (bài học production AutoTask `d:\DEV\Google Drive\C Sharp\2026\autotask\docs\gotchas.md` G16). Ngoài ra `GetForegroundWindow()` trả `0` lúc ghi click cuối làm mất window identity.
- **Xử lý:** ghi `WindowLeft/Top/Width/Height` + offset tương đối `RelX/RelY` cho mỗi click; replay cộng offset vào rect cửa sổ hiện tại (`ReplayLogic.ResolveClickPoint`), desktop/flow cũ giữ toạ độ tuyệt đối; fallback `WindowFromPoint` khi ghi nếu foreground `0`; log `resolved_x/y`, `used_window_offset`, `relative_x/y`; guard chặn `click_point_out_of_screen`. Test 65/65 pass. ✅ (2026-12-28)

### G21 — LearnReplay double-click row bị mất do tách 2 click và chèn screenshot/chờ ở giữa
- **Triệu chứng:** học double-click dòng ở form kiểm kê mở `Tìm Hàng Chi Tiết`; Khám phá báo bước 10 `foreground_mismatch` mong đợi `Tìm Hàng Chi Tiết`, thực tế main; dòng chỉ bị select/edit.
- **Nguyên nhân:** `ActionBuilder` tách double-click thành 2 click actions; cả 2 step được LLM đánh `vision_needed` nên Explore chèn chụp ảnh + chờ 350ms giữa 2 click → khoảng cách ~893ms > ngưỡng double-click Windows ~500ms (lúc học chỉ 218ms).
- **Xử lý:** gộp cặp click nhanh cùng điểm/cửa sổ (≤500ms, ±4px) thành 1 action `ClickCount=2` + mô tả `double click`; `InputSender.Click(..., clickCount)` gửi 2 click trong ~110ms (tham khảo AutoTask G11: `DoubleClickDelayMs=200` sau double-click); Explore/Command chụp 1 ảnh trước double-click, không chờ giữa 2 cú; log `click_count`/`count`. Test 71/71 pass. ✅ (2026-12-28)

### G22 — Vision LLM chọn toạ độ lệch dòng trên DataGridView → mở chi tiết nhầm mặt hàng
- **Triệu chứng:** lệnh với mã hàng `1062861`, app đã select xanh dòng 2 nhưng vision trả toạ độ hàng 4 → double-click mở `Tìm Hàng Chi Tiết` của mã khác.
- **Nguyên nhân:** LLM vision trả toạ độ tương đối trên ảnh full-screen đã downscale; bảng nhiều dòng chữ nhỏ nên lệch vài dòng (xem root G38).
- **Xử lý:** `RowLocator.TryFindSelectedRow` phát hiện dải highlight xanh của dòng đang được app tự chọn (sau Enter tìm mã hàng) trong rect cửa sổ; bước double-click vision dùng tâm dòng đó (log `hand.command.row_locate`), chỉ fallback LLM khi không thấy highlight. Sau khi mở chi tiết, đối chiếu `ma_hang` LLM đọc được với tham số lệnh; lệch → `detail_code_mismatch`, dừng để không trả lời sai. ✅ (2026-12-28)

### G23 — Lệnh hỏi chi tiết (kiểm kê lần nào, tổng bao nhiêu kus) cần chụp + đọc cửa sổ chi tiết
- **Triệu chứng:** lệnh hỏi thông tin chi tiết nhưng app chỉ replay rồi đóng form chi tiết, không có câu trả lời.
- **Nguyên nhân:** chưa có bước observe/analyze cửa sổ mới mở sau vision; LLM hiểu lệnh không có field yêu cầu đọc chi tiết.
- **Xử lý:** `CommandPlan` có `analyze_detail`/`detail_question`; sau vision click, trước khi bước kế tiếp đóng cửa sổ, chụp crop cửa sổ chi tiết (`ScreenCapture.CaptureRegionToPng`, JPEG 1600), gọi `AnalyzeDetailImageAsync` (purpose `analyze_detail`), in answer ra output + lưu `last-command-run.json`/log, hiện ảnh preview; kiểm mã hàng trong ảnh khớp tham số. Test thật với `2.PNG`: 1062861 / 16 dòng / 2282 kus. ✅ (2026-12-28)
- **Xác nhận e2e:** lệnh `"6015475 giúp tôi tìm hiêu chi tiết kiêm kê bao nhiêu lần bao nhiêu kus tổng"` → đúng 3 lần kiểm kê (ID 21427: 49; ID 21503: -49; ID 21585: 43), tổng 43 kus; `RowLocator` + `analyze_detail` chạy ổn. ✅ (20:29, 2026-12-28)
