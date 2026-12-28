# ARCHITECTURE — eye

> Tầng nhìn: chụp màn hình game, nhận diện local → Observation JSON; cung cấp crop ảnh on-demand `look`; không gọi mạng/LLM. Cập nhật lần cuối: 2026-12-28 (scaffold, chưa có code).

## 1. Vai trò & phạm vi

**Làm:**
- Tìm cửa sổ game theo HWND/title.
- Chụp đúng vùng client ở pixel vật lý (DPI `PerMonitorV2`), chạy nhận diện local (template matching/OCR/YOLO nhẹ).
- Chuẩn hoá toạ độ về `(u,v)` 0..1, gán `id` trong frame, trả kèm confidence + metadata frame.
- Cung cấp `look(region)` crop ảnh PNG/JPEG on-demand cho brain gửi LLM khi cần.
- Ảnh overlay debug để người dùng kiểm bằng mắt.

**Không làm:** bơm chuột/phím, quyết định hành động, gọi mạng/LLM/OpenRouter, lưu profile UI tĩnh (việc của hand), đọc bộ nhớ game.

**Trạng thái:** chưa có code. Giai đoạn đầu làm cùng hand để test thao tác đơn giản trước; brain (Jev/OpenRouter) nối sau.

## 2. Pipeline

```
HWND game
   │ GetClientRect / ClientToScreen / GetWindowRect
   ▼
client rect (physical px): left, top, width, height
   │ capture đúng vùng client (borderless windowed)
   ▼
frame ảnh gốc W×H
   │ (tuỳ chọn) downscale để detect nhanh — ghi image_scale
   ▼
detectors local (template matching / color blob / OCR / ONNX-YOLO…)
   │ → bbox trên ảnh gốc (đã nhân ngược scale)
   ▼
normalize: u=(px+0.5)/W, v=(py+0.5)/H ; gán id ổn định trong frame
   │
   ▼
Observation JSON { frame_id, captured_at_ms, client, image_scale, detections[] }

[Nhánh on-demand] look(region hoặc id) → crop PNG/JPEG từ frame gần nhất + metadata (không gọi mạng)
```

### Thành phần dự kiến

```
eye/
├─ EyeGeometry      # chuẩn hoá/giải chuẩn hoá, crop region, scale ảnh; test thuần không cần màn hình
├─ WindowLocator    # tìm HWND + client rect (Win32)
├─ ScreenCapture    # chụp client area: Windows.Graphics.Capture / DXGI; fallback BitBlt
├─ Detectors/       # OrbDetector (template/color), CursorDetector, OCR/model ONNX sau này
├─ LookProvider     # cắt crop PNG/JPEG theo vùng/id + metadata; giới hạn kích thước
├─ EyeService       # ghép pipeline, quản lý frame_id, trả kết quả/lỗi
└─ Cli/Mcp          # wrapper test thủ công; không gọi OpenRouter
```

## 3. Hợp đồng toạ độ

- **Input:** frame ảnh vùng client kích thước `W×H` pixel vật lý.
- **Output:** toạ độ chuẩn hoá `(u,v)` trong `[0,1]`, gốc trên-trái, `u` sang phải, `v` xuống dưới.
- Công thức: `u = (px + 0.5) / W`, `v = (py + 0.5) / H`; với bbox dùng tâm `((x0+x1)/2, (y0+y1)/2)`.
- **Nếu downscale:** `scale = kích_thước_ảnh_chụp / kích_thước_client`; toạ độ trên ảnh chụp phải nhân `1/scale` về pixel client trước khi chuẩn hoá; `bbox` trả về theo pixel ảnh gốc (client gốc), kèm `image_scale` để đối chiếu.
- **Metadata bắt buộc:** `frame_id` (tăng dần hoặc uuid), `captured_at_ms`, `client {left, top, width, height}` (physical px, lấy tại thời điểm chụp), `image_scale`.
- Cùng công thức với `GameGeometry` của hand — phải có test round-trip sai số ≤ 0.5 px.

### Observation JSON mẫu

```json
{
  "frame_id": "f-00042",
  "captured_at_ms": 1735000000000,
  "client": { "left": 0, "top": 0, "width": 1920, "height": 1080 },
  "image_scale": 1.0,
  "detections": [
    { "id": "orb-1", "label": "orb", "confidence": 0.93, "u": 0.4123, "v": 0.5781, "bbox": [780, 610, 812, 650] }
  ]
}
```

- `id` unique trong frame (vd `orb-1`, `orb-2`, `unit-1`) để LLM/brain tham chiếu; id giữa các frame có thể đổi.
- Eye **không** dựng state game đầy đủ (vàng, level… là do brain/adapter ghép từ detections/OCR); eye chỉ trả những gì nhìn thấy + nhãn/số đọc được.

## 4. `look(region)` — crop ảnh on-demand (cho Jev/vision)

- **Mục đích:** brain đưa ảnh vào `state` Jev Decisions API (câu hỏi typed Box/Choice/Noul — Jev không trả text tự do) hoặc gửi vision/chat model phụ qua OpenRouter khi local CV không đủ chắc (nhãn unknown, confidence thấp, tướng/item lạ).
- **Input:** vùng chuẩn hoá `(u0,v0)-(u1,v1)` hoặc `id` đối tượng trong frame gần nhất; tuỳ chọn `max_px`/`mime`.
- **Output:** `{ image (PNG hoặc JPEG), mime, frame_id, captured_at_ms, client, region_px, source_size }` — eye **không** gọi OpenRouter, chỉ trả crop.
- **Quy tắc:**
  - Chỉ crop từ frame gần nhất còn hiệu lực (có thể cache frame ngắn hạn); hết hạn → `look_no_frame`.
  - Crop đúng độ phân giải gốc (có thể giảm kích thước nếu quá lớn, ghi rõ scale); **không upscale** làm LLM đọc sai; JPEG chất lượng cao.
  - Vùng quá nhỏ/vượt biên → kẹp hợp lệ hoặc trả `look_invalid_region`.
  - Không tự động gọi/không stream full screenshot; brain quyết định thời điểm + cache kết quả.
  - Ảnh Jev nhận qua OpenRouter cần thực tế kiểm chứng (chưa chốt) — eye chỉ đảm bảo crop PNG/JPEG hợp lệ.

## 5. Công nghệ dự kiến

- **Ngôn ngữ:** C# .NET 9, Windows.
- **Capture:** `Windows.Graphics.Capture` hoặc DXGI Desktop Duplication cho game; fallback `BitBlt`/`Graphics.CopyFromScreen`. Khuyến khích game chạy borderless windowed.
- **Nhận diện local:**
  - Giai đoạn 1: template matching/lọc màu–độ sáng/OCR (nhanh, nhẹ, dễ debug); cập nhật mẫu khi game đổi patch.
  - Giai đoạn sau: model ONNX/YOLO nhỏ nếu nhiều loại mục tiêu/phức tạp.
- **DPI:** manifest `PerMonitorV2`; không dùng toạ độ bị ảo hoá.
- **Vòng lặp:** 5–10 frame/giây là đủ cho nhặt orb/TFT; tránh chiếm CPU/GPU quá mức.
- **Không mạng:** eye không có HTTP client/không gọi LLM; mọi gửi OpenRouter nằm ở brain.

## 6. Lỗi & trạng thái

| Mã lỗi | Khi nào |
|---|---|
| `window_not_found` | Không tìm thấy cửa sổ game |
| `capture_failed` | API chụp lỗi |
| `capture_black` | Ảnh toàn đen (thường do fullscreen exclusive) |
| `low_confidence` | Detection dưới ngưỡng (tuỳ chọn, hoặc chỉ trả detections rỗng) |
| `unsupported_resolution` | Client size/tỉ lệ không hợp lệ (0×0…) |
| `look_invalid_region` | Vùng crop/id không hợp lệ |
| `look_no_frame` | Không có frame gần nhất để crop |

## 7. Debug & kiểm chứng

- Lưu ảnh overlay vẽ bbox + `(u,v)` + confidence + id (tuỳ chọn bật bằng cờ) để người dùng kiểm bằng mắt.
- Chế độ self-test: trả vị trí cursor quan sát được để so với toạ độ hand đã di chuyển tới.
- Không commit ảnh chụp thật/log tài khoản.
