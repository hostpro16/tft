# LOGGING — eye

> Theo schema + giới hạn **500 dòng cuối** tại [`../docs/LOGGING.md`](../../docs/LOGGING.md). Ghi log bắt buộc cho mọi bước eye trên luồng xương sống. Living document. Cập nhật lần cuối: 2026-12-28.

## Sự kiện eye phải ghi

| Event | Khi nào | `data` bắt buộc |
|---|---|---|
| `eye.capture` | mỗi lần chụp (`start`/`ok`/`error`) | hwnd/title game, `client{left,top,width,height}`, capture method, `image_scale`, kích thước ảnh gốc/sau scale, `frame_id`, `captured_at_ms`, ảnh đen?, `capture_ms`, lỗi nếu có |
| `eye.detect` | mỗi lần chạy detector | detector/template/model version, ngưỡng confidence, danh sách từng detection `{id,label,u,v,confidence,bbox}`, tổng số, `detect_ms` |
| `eye.look` | mỗi lần được gọi crop on-demand | trigger/lý do (nếu truyền), `region`/`id`, `frame_id`, kích thước ảnh gốc/crop, có pad/scale không, `mime`, `size_bytes`, `hash` (không base64!), `look_ms`, lỗi `look_invalid_region`/`look_no_frame` nếu có |
| `eye.selftest` | khi chạy self-test | điểm thử `(u,v)`, toạ độ cursor quan sát được, lệch px, pass/fail |
| `eye.error` / lỗi trong event | mọi lỗi | `error{code,message,stage,retryable,details}`: `window_not_found`, `capture_black`, `capture_failed`, `look_invalid_region`, `look_no_frame`, … |

## Nguyên tắc riêng của eye

- Không log base64 ảnh; chỉ log metadata + hash; nếu lưu ảnh debug thì log `path` (không commit).
- `frame_id` phải có trong mọi log liên quan frame để nối với brain/hand.
- Log đủ `u,v,confidence,bbox` của detections để đối chiếu khi lệch; cảnh báo khi crop quá nhỏ (gợi ý pad/crop rộng hơn).
- Không log dữ liệu tài khoản/ảnh chụp thật ra file ngoài ý muốn; log file chính bị giới hạn 500 dòng cuối.
- Logger dùng chung, giới hạn 500 dòng cuối, trim khi vượt; test bắt buộc khi code.
