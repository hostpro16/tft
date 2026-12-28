# AGENTS.md — eye (Mắt)

> Chỉ mục của tầng nhìn. Đọc file này rồi mở tài liệu trong [`docs/`](docs/ARCHITECTURE.md).
> Cập nhật lần cuối: **2026-12-28** (JSON-first + `look` crop ảnh on-demand cho LLM).

## 0. Trạng thái

🚧 **Chưa có code** — đang ở giai đoạn scaffold, ưu tiên làm cùng `hand` để test thao tác đơn giản trước; sau đó nối `brain` (Jev qua OpenRouter) nhận Observation JSON.

## 1. Vai trò

- Chụp **đúng vùng client** của cửa sổ game (pixel vật lý), chạy **nhận diện local** (template/OCR/YOLO nhẹ) — đường chính là xuất **Observation JSON**.
- Trả kết quả: `id`, `label`, `confidence`, toạ độ **chuẩn hoá `(u,v)` 0..1**, metadata frame (`frame_id`, `captured_at_ms`, `client`, `image_scale`).
- Cung cấp `look(region)` / crop ảnh **on-demand**: cắt PNG/JPEG từ frame gần nhất cho brain đưa vào `state` của Jev (Decisions API: Box/Choice/Noul) hoặc vision model phụ (`OPENROUTER_VISION_MODEL`) khi local CV không đủ chắc.
- Có thể trả ảnh debug overlay để kiểm tra bằng mắt.

**Không làm:** bơm chuột/phím (không `SetCursorPos`, `mouse_event`, `keybd_event`, `SendInput`), **không** quyết định hành động, **không** gọi mạng/LLM/OpenRouter (việc gửi ảnh/state cho Jev do brain làm), không sửa trạng thái game.

## 2. LUẬT CỨNG

**LUẬT SỐNG (living document):** Phát hiện kiến thức mới (hành vi game, API/capture, bẫy, giới hạn, cách làm đúng) → **cập nhật docs ngay lập tức trong cùng lượt** (kèm ngày + độ tin cậy + nguồn nếu có); không chờ code xong, không để "lần sau".

**LUẬT LOG (bắt buộc từ 2026-12-28, áp dụng cho mọi code sinh ra từ nay):** mọi function quan trọng/điểm vào-ra của eye trên luồng xương sống phải ghi log JSONL theo [`docs/LOGGING.md`](docs/LOGGING.md): `eye.capture`, `eye.detect`, `eye.look`, `eye.selftest`, lỗi/exception. Log đủ `trace_id`/`frame_id`, hwnd/client rect, method, image_scale, detections `{id,label,u,v,confidence,bbox}`, latency, `error{code,message,stage,retryable,details}`. Function quan trọng không được "im lặng" (nếu function không log thì caller phải log đủ context). Logger dùng chung, giới hạn cứng **500 dòng cuối**, lock/trim; không log base64 ảnh/dữ liệu tài khoản; không log từng pixel. Thêm bước mới → cập nhật `docs/LOGGING.md` ngay; code thiếu log không coi là xong.

1. **Chỉ đọc màn hình** — không inject input, không đọc/ghi bộ nhớ game, không can thiệp tiến trình game.
2. **Không gọi mạng/LLM.** `look` chỉ cắt ảnh + trả metadata; brain mới là bên gửi OpenRouter.
3. **Bật DPI awareness `PerMonitorV2`**; làm việc bằng pixel vật lý; chụp đúng client area (crop title bar/viền).
4. **Công thức chuẩn hoá bất biến:** `u = (px + 0.5) / W`, `v = (py + 0.5) / H`; nếu thu nhỏ ảnh phải nhân ngược `image_scale` về kích thước client thật trước khi chuẩn hoá.
5. **Luôn trả metadata frame** (`frame_id`, `captured_at_ms`, `client.width/height`, `image_scale`) kèm detections — để brain/hand kiểm tra frame còn khớp không.
6. **`id` ổn định trong một frame** (vd `orb-1`, `unit-2`) để LLM tham chiếu; `id` có thể đổi giữa các frame (brain không được dùng id cũ nếu frame đổi).
7. **Có ngưỡng confidence**; không trả detection rác; phân biệt rõ "không tìm thấy" với "lỗi chụp".
8. **JSON-first, ảnh on-demand:** không gửi/không cắt full screenshot mỗi vòng cho LLM; `look` chỉ khi được gọi, ưu tiên crop nhỏ đúng vùng, có giới hạn kích thước/mime (PNG/JPEG) + metadata; không phóng to ảnh crop làm sai lệch nhận diện.
9. **Không hardcode toạ độ UI tĩnh** — UI tĩnh nằm ở profile calibration của hand; eye chỉ phát hiện mục tiêu động/đặc trưng ảnh.
10. **TDD cho logic thuần** (chuyển đổi toạ độ, scale ảnh, crop region, lọc detection, parser kết quả): test đỏ trước, dùng ảnh tổng hợp.
11. **Không commit** ảnh chụp màn hình thật, log chứa dữ liệu tài khoản, `bin/obj/publish`.
12. **Build sạch** `0 Warning(s) 0 Error(s)`; cập nhật docs cùng lượt khi đổi hành vi; bẫy mới thêm `Gxx` vào [`docs/GOTCHA.md`](docs/GOTCHA.md).

## 3. Interface dự kiến

### Observation JSON (đường chính)

```json
{
  "frame_id": "f-00001",
  "captured_at_ms": 1735000000000,
  "client": { "left": 0, "top": 0, "width": 1920, "height": 1080 },
  "image_scale": 1.0,
  "detections": [
    { "id": "orb-1", "label": "orb", "confidence": 0.93, "u": 0.4123, "v": 0.5781, "bbox": [780, 610, 812, 650] }
  ]
}
```

### `look(region)` — crop ảnh on-demand

- Input: vùng chuẩn hoá `(u0,v0)-(u1,v1)` hoặc `id` đối tượng trong frame gần nhất (+ tuỳ chọn max kích thước, mime png/jpeg).
- Output: ảnh crop PNG/JPEG + `{ frame_id, client, region_px, mime }` (không gọi mạng).
- Chỉ trả crop từ frame gần nhất còn hiệu lực; hết hạn/không có frame → lỗi rõ ràng.

Lỗi trả mã rõ: `window_not_found`, `capture_black`, `capture_failed`, `low_confidence`, `look_invalid_region`, `look_no_frame`…

## 4. Bản đồ tài liệu

| File | Nội dung |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Pipeline capture → CV local → JSON, `look` crop, công nghệ dự kiến |
| [`docs/FLOW.md`](docs/FLOW.md) | Chu kỳ chụp–nhận diện, nhận orb, `look`, self-test, xử lý lỗi |
| [`docs/LOGGING.md`](docs/LOGGING.md) | Sự kiện/field log bắt buộc của eye (eye.capture/detect/look/selftest…) |
| [`docs/GOTCHA.md`](docs/GOTCHA.md) | Bẫy DPI, fullscreen, downscale, cursor không có trong capture, crop/look… |

## 5. Việc cần làm khi bắt đầu triển khai

1. Chốt module `EyeGeometry` thuần + test round-trip toạ độ, crop region (cùng công thức với hand).
2. Chụp client area game → trả Observation JSON + metadata frame; test với cửa sổ mẫu.
3. Detector đầu tiên: orb (template matching/lọc màu) hoặc cursor cho self-test.
4. `look(region)` crop PNG/JPEG + metadata (chưa gọi mạng).
5. Overlay debug + chế độ CLI/MCP để test thủ công.
