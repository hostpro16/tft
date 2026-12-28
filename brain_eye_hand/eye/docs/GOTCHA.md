# GOTCHA — eye

> Bẫy của tầng mắt. Thêm mục mới `Gxx` (không tái dùng số cũ trong file này). Cập nhật lần cuối: 2026-12-28.

Độ tin cậy: `✅` đã kiểm chứng · `🔶` suy luận/kinh nghiệm · `❓` chưa xác minh.

---

### G01 — Ảnh chụp lẫn title bar/viền làm toạ độ lệch
- **Triệu chứng:** detection bị lệch dọc/ngang một khoảng cố định; click của hand trúng chỗ khác.
- **Nguyên nhân:** chụp cả cửa sổ (window rect) nhưng chuẩn hoá theo client rect (hoặc ngược lại).
- **Xử lý:** crop đúng client area; nếu API trả ảnh cả cửa sổ thì trừ offset `(clientOrigin - captureOrigin)` trước khi chuẩn hoá. 🔶

### G02 — Windows scale 125%/150% làm ảnh và toạ độ lệch
- **Triệu chứng:** ảnh chụp nhỏ/to hơn thực tế hoặc toạ độ chuẩn hoá lệch so với hand.
- **Nguyên nhân:** process không DPI-aware → Windows ảo hoá kích thước/toạ độ.
- **Xử lý:** manifest `PerMonitorV2`; đo client bằng pixel vật lý; self-test với hand.

### G03 — Downscale ảnh làm toạ độ lệch theo tỉ lệ
- **Triệu chứng:** detect đúng nhưng click lệch ~2× hoặc theo hệ số thu nhỏ.
- **Nguyên nhân:** chuẩn hoá theo kích thước ảnh downscale nhưng hand dùng kích thước client thật.
- **Xử lý:** ghi `image_scale`; nhân ngược toạ độ/bbox về pixel client thật trước khi chia `W/H`.

### G04 — Fullscreen exclusive cho ảnh đen/thiếu hình
- **Triệu chứng:** capture trả ảnh đen, hoặc chỉ chụp được desktop.
- **Nguyên nhân:** game độc quyền màn hình, API capture không lấy được nội dung.
- **Xử lý:** yêu cầu game chạy borderless windowed; nếu vẫn đen trả lỗi `capture_black` rõ ràng.

### G05 — Sai số 1 px do không dùng tâm pixel
- **Triệu chứng:** round-trip pixel → `(u,v)` → pixel lệch 1 px.
- **Nguyên nhân:** dùng `px / W` thay vì `(px + 0.5) / W`; hoặc trộn floor/round.
- **Xử lý:** chốt công thức `u=(px+0.5)/W`; test round-trip sai số ≤ 0.5 px.

### G06 — Nguồn capture không ghép hardware cursor
- **Triệu chứng:** self-test không thấy con trỏ trong ảnh dù hand đã di chuyển tới nơi.
- **Nguyên nhân:** `BitBlt`/một số API capture không vẽ cursor; cursor bị ẩn khi game chiếm chuột.
- **Xử lý:** dùng nguồn capture có cursor, hoặc test bằng dấu test/overlay, hoặc đối chiếu `GetCursorPos` thay vì kết luận lệch toạ độ. ❓

### G07 — Cửa sổ game bị đổi vị trí/kích thước giữa lúc chụp
- **Triệu chứng:** metadata `client` không khớp thời điểm ảnh thật sự được chụp.
- **Nguyên nhân:** đọc rect trước/sau khi chụp ở thời điểm khác với frame.
- **Xử lý:** đọc rect ngay trước/sau capture và gắn với `frame_id`; hand sẽ kiểm lại client size trước khi bấm.

### G08 — Ảnh chụp màn hình phụ bị lệch/không thấy game
- **Triệu chứng:** chụp ra màn hình chính trong khi game nằm ở màn hình phụ.
- **Nguyên nhân:** API capture theo màn hình chính hoặc giả định gốc `(0,0)` là màn hình chính.
- **Xử lý:** chụp theo monitor chứa cửa sổ game; `ClientToScreen` cho toạ độ có thể âm; không giả định toạ độ không âm.

### G09 — Template/model cũ sau khi game cập nhật patch
- **Triệu chứng:** detector bỏ sót orb hoặc detect nhầm hiệu ứng.
- **Nguyên nhân:** hình ảnh orb/icon thay đổi theo patch; màu/độ sáng khác.
- **Xử lý:** quản lý phiên bản template theo patch; thêm chế độ debug overlay để cập nhật nhanh; có ngưỡng confidence và test ảnh mẫu.

### G10 — False positive từ hiệu ứng/hình nền
- **Triệu chứng:** tưởng có orb ở chỗ không có, hand click phải vô ích.
- **Nguyên nhân:** lọc màu/template quá lỏng; hiệu ứng kỹ năng giống orb.
- **Xử lý:** kết hợp nhiều đặc trưng (màu + hình dạng + vùng hợp lệ), ngưỡng confidence, và vòng kiểm chứng sau click của brain.

### G11 — Chụp quá chậm hoặc ngốn CPU/GPU
- **Triệu chứng:** giật, trễ, vòng lặp nhặt đồ phản ứng chậm.
- **Nguyên nhân:** chụp full-resolution mỗi vòng với API nặng; detector quá nặng.
- **Xử lý:** tần số 5–10 fps là đủ; downscale khi detect; chỉ chụp đúng vùng client; tái sử dụng buffer.

### G12 — Toạ độ trả theo ảnh bị crop khác vùng client
- **Triệu chứng:** click lệch đều khi cửa sổ bị crop bởi thanh taskbar/viền cửa sổ.
- **Nguyên nhân:** vùng chụp bị cắt thêm so với client rect.
- **Xử lý:** luôn xuất phát từ `GetClientRect` + `ClientToScreen`; kiểm kích thước ảnh chụp phải khớp `client.width/height` (sau khi tính `image_scale`).

### G13 — Crop ảnh `look` bị upscale/nén mạnh làm LLM đọc sai
- **Triệu chứng:** gửi crop cho Jev/vision model nhưng nó nhận diện sai tướng/item hoặc không đọc được số.
- **Nguyên nhân:** upscale ảnh nhỏ làm mờ chi tiết; JPEG quality thấp; crop thiếu viền ngữ cảnh; region lệch do chuẩn hoá.
- **Xử lý:** crop đúng độ phân giải gốc, không upscale, JPEG chất lượng cao (hoặc PNG khi cần nét), gửi kèm `region_px`/`source_size`; test với ảnh mẫu. 🔶

### G14 — Gọi `look` thay cho detector local làm chậm vòng lặp
- **Triệu chứng:** vòng lặp phụ thuộc LLM/ảnh, latency cao, tốn chi phí.
- **Nguyên nhân:** lạm dụng ảnh thay vì làm CV local → JSON; gọi `look` mỗi frame.
- **Xử lý:** đường chính là CV local → Observation JSON; `look` chỉ on-demand khi nhãn unknown/confidence thấp; cache kết quả theo `(frame_id,id/region)`; giới hạn tần suất phía brain. 🔶

### G15 — `id` detection đổi giữa các frame gây LLM tham chiếu nhầm
- **Triệu chứng:** Jev chọn `orb-1` nhưng frame mới `orb-1` là vật thể khác/đã mất.
- **Nguyên nhân:** `id` chỉ ổn định trong một frame; brain map id theo observation cũ.
- **Xử lý:** eye ghi rõ id theo từng `frame_id`; brain chỉ map id trong observation hiện tại/cùng frame hoặc tracking lại; không tái sử dụng id cũ nếu frame đổi. 🔶

### G16 — Crop `look` quá nhỏ bị Jev từ chối (HTTP 400 Invalid image dimensions)
- **Triệu chứng:** brain gửi crop 64×64 cho Jev Box/Noul → HTTP 400 Invalid image dimensions (test 2026-12-28); ảnh 512×512 OK.
- **Nguyên nhân:** Jev/TypeSafe có kích thước ảnh tối thiểu.
- **Xử lý:** `look` nên đảm bảo crop tối thiểu đủ lớn (hoặc pad nền) trước khi trả cho brain; ghi rõ `region_px`/kích thước ảnh; tránh upscale làm mờ ảnh — ưu tiên crop rộng hơn hoặc pad. ✅ (test thực tế 2026-12-28)
