# FLOW — eye

> Luồng chạy của tầng mắt: CV local → Observation JSON; crop ảnh on-demand `look`; không gọi mạng/LLM. Cập nhật lần cuối: 2026-12-28 (đặc tả, chưa có code).

## 1. Chu kỳ chụp – nhận diện local cơ bản (đường chính)

1. Xác định HWND cửa sổ game (theo title/lớp/tiến trình đã cấu hình).
2. Đọc `GetClientRect` + `ClientToScreen` → `client {left, top, width, height}` pixel vật lý.
3. Kiểm tra cửa sổ hợp lệ (không minimized, kích thước > 0).
4. Chụp đúng vùng client → frame ảnh `W×H` (hoặc downscale, ghi `image_scale`).
5. Nếu ảnh đen/không hợp lệ → trả lỗi `capture_black`/`capture_failed`.
6. Chạy detector local (template/color/OCR/model nhẹ) → danh sách `{id, label, confidence, bbox, u, v}`.
7. Gán `frame_id` mới + `captured_at_ms`; trả **Observation JSON**. Giữ frame gần nhất (cache ngắn) cho `look`.
8. Lặp lại theo nhịp 5–10 fps (khi brain yêu cầu); eye **không** gọi LLM/OpenRouter.

## 2. Nhận diện vật phẩm rơi (orb) — mục tiêu động

1. Chụp client area (borderless windowed).
2. Chạy `OrbDetector` (template matching hoặc lọc màu–độ sáng đặc trưng).
3. Với mỗi ứng viên: tính tâm bbox → chuẩn hoá `(u,v)`; gán `id` (`orb-1`, `orb-2`…); lọc theo ngưỡng confidence.
4. Trả detections trong Observation JSON cho brain/script test.
5. Sau khi hand click phải, eye được gọi lại để xác nhận orb đã biến mất (không tự quyết định retry).

Lưu ý:
- Orb có thể xuất hiện nhiều viên cùng lúc → trả nhiều detections, kèm id riêng để LLM chọn (`orb-1`…).
- Nếu orb ngoài khung hình (camera mở) → eye không thấy; brain/người test điều khiển camera rồi quét lại.
- Game đổi patch đổi hình ảnh orb → cập nhật mẫu/template.

## 3. `look(region)` — cắt ảnh on-demand cho brain gửi Jev/vision

1. Brain gọi `look` với vùng chuẩn hoá `(u0,v0)-(u1,v1)` hoặc `id` đối tượng trong Observation gần nhất (lý do: nhãn unknown/confidence thấp/tướng-item lạ hoặc cần Box tìm chi tiết).
2. Eye kiểm tra frame gần nhất còn hiệu lực (theo `frame_id`/thời gian cache); không có → `look_no_frame`.
3. Đổi vùng chuẩn hoá / bbox id → pixel trên frame gốc (không upscale; kẹp biên; nếu quá lớn có thể downscale và ghi rõ).
4. Encode PNG/JPEG; trả `{ image, mime, frame_id, captured_at_ms, client, region_px, source_size }`.
5. Eye **không** gọi OpenRouter — brain mới đưa ảnh vào `state` của Jev Decisions API (Box/Choice/Noul — Jev không trả text tự do) hoặc gửi vision model phụ (`OPENROUTER_VISION_MODEL`) và cache kết quả.
6. Không tự động gửi/cắt ảnh mỗi frame; chỉ khi được gọi.

## 4. Self-test khớp toạ độ với hand

1. Hand di chuyển con trỏ tới 3 điểm thử (tâm client + 2 điểm gần góc), không click.
2. Eye chụp màn hình, tìm con trỏ (nếu nguồn capture ghép cursor) hoặc phát hiện dấu test.
3. Eye trả toạ độ quan sát được `(u_obs, v_obs)` trong Observation JSON.
4. Bên gọi (hand/script test) so với `(u_target, v_target)`:
   - lệch ≤ 1–2 px → pass;
   - lệch đều cố định → kiểm DPI/offset;
   - không tìm thấy cursor → kiểm nguồn capture có cursor không (xem GOTCHA).

## 5. Phát hiện UI tĩnh (tuỳ chọn, hỗ trợ calibration)

- Eye **không lưu** profile UI tĩnh; nhưng có thể cung cấp template matching để tìm mốc (khung shop, nút reroll…) nhằm:
  - kiểm chứng profile của hand; hoặc
  - tự định vị lại khi bố cục đổi nhẹ.
- Toạ độ vẫn trả chuẩn hoá; quyết định dùng hay không thuộc hand/brain.

## 6. Xử lý lỗi

| Tình huống | Eye làm |
|---|---|
| Không tìm thấy cửa sổ game | trả `window_not_found` |
| Game minimize / fullscreen exclusive làm ảnh đen | trả `capture_black`, gợi ý borderless |
| Cửa sổ đổi kích thước giữa chừng | mỗi frame đo lại client; metadata gắn đúng frame đó |
| Không có detection | trả `detections: []` (không phải lỗi) |
| Quá nhiều false positive | tăng ngưỡng confidence, lọc vùng, cải thiện template/model |
| `look` vùng/id sai | trả `look_invalid_region` |
| `look` khi không có frame khả dụng | trả `look_no_frame` |

## 7. Chế độ test giai đoạn đầu

- CLI/console: `eye capture` lưu ảnh + in metadata; `eye detect orb` in Observation JSON; `eye look --region ...` xuất crop PNG/JPEG + metadata.
- Overlay debug để người dùng kiểm bằng mắt.
- Bộ test ảnh tổng hợp cho `EyeGeometry` (chuẩn hoá, scale, bbox, crop) — không cần màn hình thật.
- Test logger: trim 500 dòng, lock/đa tiến trình, redaction (không base64 ảnh/secret).

## 8. Logging bắt buộc

Mọi bước capture/detect/look/selftest + function quan trọng phải log theo [`LOGGING.md`](LOGGING.md): `eye.capture`, `eye.detect`, `eye.look`, `eye.selftest`, lỗi/exception; đủ `trace_id`/`frame_id`, hwnd/client rect, method/image_scale, detections `{id,label,u,v,confidence,bbox}`, kích thước/mime/hash crop (không base64), latency, `error{...}`; giới hạn **500 dòng cuối**.
