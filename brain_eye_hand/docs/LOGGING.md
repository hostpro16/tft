# LOGGING — brain_eye_hand (Hệ thống log xương sống)

> **Cực kỳ quan trọng.** Mọi bước trên luồng xương sống phải ghi log để agent/dev đọc là biết flow đúng hay sai, lỗi ở bước nào, với dữ liệu gì.
> **Living document** — phát hiện gì mới về log/flow phải cập nhật ngay. Cập nhật lần cuối: 2026-12-28.

## 1. Nguyên tắc bắt buộc

1. **Mọi bước trên luồng xương sống đều phải log** (xem bảng mục 3): eye capture/detect/look, brain state/questions/Jev request/response/validate/map/hand call/verify, hand guard/profile/gesture/input/result/stop, lỗi/retry/cooldown.
2. **Log = JSON Lines (JSONL)**: mỗi dòng một object JSON hợp lệ, UTF-8, không xuống dòng giữa object. File chính: `%LOCALAPPDATA%\brain_eye_hand\logs\flow.jsonl` (một file chung cho cả flow, các module append vào cùng file).
3. **Giới hạn cứng 500 dòng cuối:** file log **không bao giờ vượt quá 500 dòng**; mỗi lần ghi xong phải trim còn đúng **500 dòng mới nhất** (xem mục 4). Không có file log phụ tăng vô hạn.
4. **Đủ thông tin để debug 1 lần đọc:** mỗi dòng có đủ `trace_id`/`seq`/module/event/phase/frame_id (nếu có)/action_id (nếu có)/dữ liệu vào-ra/latency/error. Khi lỗi phải thấy ngay **lỗi ở bước nào**, **input là gì**, **kỳ vọng gì**, **thực tế gì**, **mã lỗi**.
5. **Không log bí mật:** API key chỉ log trạng thái `SET`/`EMPTY` (không log giá trị/length nếu không cần); không log header `Authorization`; không log nội dung base64 của ảnh (chỉ log `size_bytes`, `mime`, `hash`, `path` nếu có); không log mật khẩu/tài khoản/dữ liệu cá nhân.
6. **Không log từng pixel di chuyển chuột** (sẽ nhấn chìm 500 dòng): log gesture dạng tổng hợp (start/end, toạ độ, template, speed, steps, duration), log input down/up/click/key ở mức hành động.
7. **Ghi log ngay khi sự kiện xảy ra** (flush), kể cả khi xảy ra lỗi/exception; log lỗi phải có stack/exception type nếu có.
8. **Một file chung, ghi an toàn đa tiến trình:** dùng file lock/mutex + atomic replace khi trim (xem mục 4) để không mất dòng/chen dòng giữa các module.
9. **Đọc log để debug:** agent đọc `flow.jsonl`, lọc theo `trace_id`/`action_id`/`frame_id`/`error.code`; lỗi là thấy chuỗi nhân quả ngay trong 500 dòng cuối.
10. **LUẬT LOG CHO MỌI CODE MỚI (từ 2026-12-28, bắt buộc):**
    - Mọi function quan trọng / điểm vào-ra được viết mới hoặc sửa đổi **phải ghi log** (hoặc caller ghi log đủ context input→output→latency→error). Không chấp nhận code "im lặng" ở các bước quan trọng của flow.
    - Function quan trọng gồm (tối thiểu): capture, detect, look/crop, build state/questions, gọi Jev request/response, validate schema/confidence/option/id, map option/id → toạ độ gọi hand, guard, đọc profile, tính gesture/toạ độ, phát input, trả result, verify, retry/fallback, dừng khẩn cấp, bắt exception.
    - **Checklist bắt buộc trước khi coi là xong:**
      - [ ] Function/entry quan trọng có event log (`start`/`ok`/`error`) hoặc caller log đủ context.
      - [ ] Có `trace_id`, `frame_id`/`action_id`, `latency_ms`; lỗi có `error{code,message,stage,retryable,details}`.
      - [ ] Không log secret/header/base64 ảnh/từng pixel chuột.
      - [ ] Dùng logger chung; có test trim 500 dòng/lock/redaction; function mới có test log nếu khả thi.
      - [ ] Event/field mới đã thêm vào `docs/LOGGING.md` + `<module>/docs/LOGGING.md` (living document).
    - **Không merge / không báo xong** nếu thiếu log ở function quan trọng hoặc log không đủ thông tin để biết lỗi ở đâu.

## 2. Schema một dòng log

Trường chung (bắt buộc trừ khi ghi chú):

```json
{
  "ts": "2026-12-28T10:15:30.123+07:00",
  "ts_ms": 1795000000123,
  "seq": 128,
  "trace_id": "run-20261228-101500-a1b2",
  "module": "brain",
  "event": "brain.jev.response",
  "phase": "ok",
  "frame_id": "f-00042",
  "action_id": "act-0007",
  "latency_ms": 255,
  "error": null,
  "data": {
    "model": "typesafe/jev-1.16",
    "http_status": 200,
    "answers": {
      "next_action": { "type": "choice", "choice": "pick_orb", "confidence": 0.98 }
    },
    "usage": { "input_tokens": 525, "output_tokens": 77, "cost": 0.000011 }
  }
}
```

- `ts`/`ts_ms`: thời gian wall-clock; `seq`: số thứ tự tăng dần toàn cục (cấp phát trong lock); `trace_id`: một run/session flow; `module`: `eye|brain|hand|system`; `event`: tên sự kiện (mục 3); `phase`: `start|ok|error|warn|skip`.
- `frame_id`: frame mắt đang dùng (nếu có); `action_id`: id hành động/hand call (nếu có); `latency_ms`: thời gian bước đó.
- `error`: `null` hoặc object:

```json
{
  "code": "stale_frame",
  "message": "client size mismatch: frame 1920x1080 != current 1600x900",
  "stage": "hand.guard",
  "retryable": false,
  "details": { "expected": [1920, 1080], "actual": [1600, 900] }
}
```

Mã lỗi dùng thống nhất với docs FLOW (vd `stale_frame`, `window_not_foreground`, `target_out_of_bounds`, `profile_not_found`, `llm_error`, `llm_invalid_output`, `llm_invalid_choice`, `unknown_target`, `low_confidence`, `capture_black`, `look_invalid_region`, `look_no_frame`, `timeout`, `emergency_stop`, `input_failed`).

- `data`: object chứa đủ thông tin của bước đó; nếu payload quá lớn (state/questions/answers/exception) thì ghi **đầy đủ đến giới hạn hợp lý** (đề xuất ≤ 8 KB/dòng, ghi rõ `truncated:true` + `full_hash`/`full_path` nếu cắt).

## 3. Sự kiện bắt buộc theo luồng xương sống

| Bước | `module` / `event` | Bắt buộc ghi trong `data` |
|---|---|---|
| S0 | `system.start` | phiên bản app, `trace_id`, log path; env: `OPENROUTER_API_KEY` = SET/EMPTY; `OPENROUTER_MODEL`, `OPENROUTER_VISION_MODEL`, base URL; `OPENROUTER_MODEL`/vision timeout/retry; chế độ chạy (dry-run?) |
| S1 | `eye.capture` (`start`/`ok`/`error`) | hwnd/title game, `client{left,top,width,height}`, capture method, `image_scale`, kích thước ảnh, `frame_id`, có ảnh đen không, `capture_ms` |
| S2 | `eye.detect` | detector/template/model version, danh sách từng detection `{id,label,u,v,confidence,bbox}`, tổng số, ngưỡng confidence, `detect_ms` |
| S3 | `eye.look` | trigger (ai gọi/lý do: unknown/low confidence/Box), `region`/`id`, `frame_id`, kích thước ảnh gốc & crop, có pad/scale không, `mime`, `size_bytes`, `look_ms`, lỗi nếu có |
| S4 | `brain.cycle` / `brain.state` | lý do trigger gọi Jev (state đổi/sự kiện/cooldown), tuổi frame (`frame_age_ms`), `state` tóm tắt/đầy đủ (gold/level/hp/orbs/bench/shop + id/u/v/confidence), thay đổi so với lần trước, `should_ask_jev` |
| S5 | `brain.questions` | `model`, toàn bộ `state` gửi đi (đã lọc), toàn bộ `questions` typed (type + instructions + criteria/options), số câu hỏi, kích thước payload |
| S6 | `brain.jev.request` / `brain.jev.response` | endpoint, model, timeout, attempt/retry; response: `http_status`, `model` trả về, `latency_ms`, toàn bộ `answers` (choice/probabilities/confidence/noul/score/box), `usage{input_tokens,output_tokens,cost}`, lỗi (HTTP body đã redact) |
| S7 | `brain.validate` | từng check + kết quả pass/fail: schema, ngưỡng confidence (giá trị vs ngưỡng), option hợp lệ, id có trong observation hiện tại, frame còn mới, box chuyển đổi/phân số; kết quả `accepted`/`rejected` + lý do; action đã map (`tool`, `args`, `(u,v)`/semantic) |
| S8 | `brain.hand_call` | `tool`, args đã validate (u,v hoặc semantic), `action_id`, kết quả hand trả về (ok/error/clicked_screen/normalized/client/duration_ms/frame_checked) |
| S9 | `hand.guard` | từng guard check pass/fail: foreground đúng hwnd, client size khớp frame (`expected` vs `actual`), `(u,v)` trong `[0,1]`/client rect, profile fingerprint khớp, cờ dừng, hàng đợi; snapshot `client` + hwnd |
| S10 | `hand.profile` / `hand.gesture` | fingerprint + profile path + element/target; template name, `speed_px_per_ms`, `steps`, `hover_ms`, `hold_before_move_ms`, `step_pause_ms`, `settle_ms`, `key_hold_ms`; toạ độ chuẩn hoá → pixel `(x,y)`, `distance_px`, `duration_ms` |
| S11 | `hand.input` / `hand.result` | tóm tắt input đã phát (button/UP/DOWN/key + toạ độ/key scan code), kết quả cuối: `ok`, `clicked_screen`, `normalized`, `client`, `duration_ms`, `frame_checked`, lỗi; cho batch: tổng số lần + kết quả từng lần (tóm tắt) |
| S12 | `brain.verify` | kỳ vọng (vd orb biến mất/ô đích có tướng), observation mới (`frame_id`, detections liên quan), kết quả pass/fail, retry count/cooldown, quyết định tiếp theo |
| S13 | `hand.stop` / `brain.stop` | ai dừng/lý do (hotkey/lỗi/timeout), hành động đang chạy bị hủy, nút/phím đã nhả, hàng đợi đã xóa, cờ dừng |

Mọi lỗi phải log ở chính bước xảy ra với `phase:"error"` kèm `error{code,message,stage,retryable,details}`; nếu lỗi lan sang tầng khác thì log thêm ở tầng đó với `action_id`/`trace_id` cũ để nối chuỗi.

## 4. Giới hạn 500 dòng cuối (bắt buộc)

- Giới hạn: **tối đa 500 dòng** trong file `flow.jsonl`. Không bao giờ append vô hạn.
- Thuật toán ghi (mọi module dùng chung):
  1. Acquire lock liên tiến trình (named mutex/file lock) cho file log.
  2. Đọc danh sách dòng hiện có (có thể cache trong process nhưng phải validate lại khi lock).
  3. Append dòng JSON mới (một dòng).
  4. Nếu tổng số dòng > 500: giữ đúng **500 dòng cuối** (bỏ các dòng cũ nhất).
  5. Ghi ra file tạm cùng thư mục rồi atomic replace file chính (hoặc ghi đè an toàn trong lock); flush.
  6. Release lock.
- Ưu tiên giữ **dòng mới nhất**; khi trim không được cắt giữa dòng JSON.
- Thư mục log tự tạo nếu chưa có (`%LOCALAPPDATA%\brain_eye_hand\logs\`).
- Test bắt buộc (khi code): append 600 dòng → file còn 500 dòng cuối, đúng thứ tự, parse JSON được từng dòng; 2 writer đồng thời không mất dòng/không hỏng JSON; không ghi key/base64 ảnh.

## 5. Ví dụ chuỗi log một lượt nhặt orb (rút gọn)

```json
{"ts":"2026-12-28T10:15:30.100+07:00","ts_ms":1795000000100,"seq":1,"trace_id":"run-...","module":"system","event":"system.start","phase":"ok","data":{"OPENROUTER_API_KEY":"SET","OPENROUTER_MODEL":"typesafe/jev-1.16","OPENROUTER_VISION_MODEL":"deepseek/deepseek-v4.1-flash-1214"}}
{"ts":"2026-12-28T10:15:30.200+07:00","ts_ms":1795000000200,"seq":2,"trace_id":"run-...","module":"eye","event":"eye.capture","phase":"ok","frame_id":"f-00042","latency_ms":18,"data":{"hwnd":"0x1234","client":{"left":0,"top":0,"width":1920,"height":1080},"image_scale":1.0,"black":false}}
{"ts":"2026-12-28T10:15:30.230+07:00","ts_ms":1795000000230,"seq":3,"trace_id":"run-...","module":"eye","event":"eye.detect","phase":"ok","frame_id":"f-00042","latency_ms":22,"data":{"detections":[{"id":"orb-1","label":"orb","u":0.41,"v":0.58,"confidence":0.93,"bbox":[768,608,820,654]}]}}
{"ts":"2026-12-28T10:15:30.240+07:00","ts_ms":1795000000240,"seq":4,"trace_id":"run-...","module":"brain","event":"brain.state","phase":"ok","frame_id":"f-00042","data":{"trigger":"new_orb","should_ask_jev":true,"state":{"gold":32,"level":6,"stage":"3-2","orbs":[{"id":"orb-1","u":0.41,"v":0.58}]}}}
{"ts":"2026-12-28T10:15:30.245+07:00","ts_ms":1795000000245,"seq":5,"trace_id":"run-...","module":"brain","event":"brain.questions","phase":"ok","frame_id":"f-00042","data":{"model":"typesafe/jev-1.16","questions":{"has_orb":{"type":"noul"},"next_action":{"type":"choice","criteria":{"pick_orb":"...","wait":"..."}},"orb_target":{"type":"choice","criteria":{"orb-1":"..."}}}}}
{"ts":"2026-12-28T10:15:30.500+07:00","ts_ms":1795000000500,"seq":6,"trace_id":"run-...","module":"brain","event":"brain.jev.response","phase":"ok","frame_id":"f-00042","latency_ms":255,"data":{"http_status":200,"model":"typesafe/jev-1.16-20261216","answers":{"has_orb":{"type":"noul","noul":0.99},"next_action":{"type":"choice","choice":"pick_orb","confidence":0.98},"orb_target":{"type":"choice","choice":"orb-1","confidence":0.94}},"usage":{"input_tokens":525,"output_tokens":77,"cost":0.000011}}}
{"ts":"2026-12-28T10:15:30.505+07:00","ts_ms":1795000000505,"seq":7,"trace_id":"run-...","module":"brain","event":"brain.validate","phase":"ok","frame_id":"f-00042","action_id":"act-0007","data":{"accepted":true,"checks":{"schema":true,"confidence":true,"option_in_state":true,"frame_fresh":true},"action":{"tool":"pet_pickup","args":{"u":0.41,"v":0.58},"target_id":"orb-1"}}}
{"ts":"2026-12-28T10:15:30.510+07:00","ts_ms":1795000000510,"seq":8,"trace_id":"run-...","module":"brain","event":"brain.hand_call","phase":"ok","frame_id":"f-00042","action_id":"act-0007","data":{"tool":"pet_pickup","args":{"u":0.41,"v":0.58},"result":{"ok":true,"clicked_screen":[787,626],"duration_ms":42,"frame_checked":true}}}
{"ts":"2026-12-28T10:15:30.560+07:00","ts_ms":1795000000560,"seq":9,"trace_id":"run-...","module":"hand","event":"hand.guard","phase":"ok","frame_id":"f-00042","action_id":"act-0007","data":{"foreground":true,"client_matches":true,"in_bounds":true,"profile_ok":true}}
{"ts":"2026-12-28T10:15:30.720+07:00","ts_ms":1795000000720,"seq":10,"trace_id":"run-...","module":"hand","event":"hand.gesture","phase":"ok","action_id":"act-0007","latency_ms":42,"data":{"template":"right_click","from_norm":[0.41,0.58],"to_screen":[787,626],"hold_ms":35,"settle_ms":180}}
{"ts":"2026-12-28T10:15:31.100+07:00","ts_ms":1795000001100,"seq":11,"trace_id":"run-...","module":"brain","event":"brain.verify","phase":"ok","frame_id":"f-00043","action_id":"act-0007","data":{"expected":"orb-1 mất","observed":"no_orb","pass":true,"retries":0}}
```

## 6. Ghi chú triển khai

- App thử nghiệm `hand/apps/LearnReplay` dùng đúng file log `%LOCALAPPDATA%\brain_eye_hand\logs\flow.jsonl`, giới hạn 500 dòng cuối, và ghi thêm các event: `hand.learn.*`, `hand.screenshot`, `hand.explore.*`, `hand.command.*`, `hand.input`, `hand.stop`, `brain.llm.*`, `brain.analyze.log.*`, `brain.analyze.vision.*`, `brain.command.interpret.*`, `system.start/hotkey/stop/ui.error` (chi tiết ở `hand/docs/LOGGING.md` + `brain/docs/LOGGING.md`).

- Mỗi module có `docs/LOGGING.md` riêng liệt kê sự kiện/field cụ thể của module đó (vẫn theo schema + giới hạn 500 dòng ở file này).
- Logger nên là thư viện dùng chung (cùng format, cùng lock, cùng trim 500 dòng) — tránh mỗi module tự viết kiểu log khác nhau.
- Cấm log kiểu `Console.WriteLine` rời rạc không qua logger chung cho các bước trên luồng xương sống.
- Khi debug: agent đọc 500 dòng cuối `flow.jsonl`, tìm `error` + `phase:"error"` trước, nối theo `trace_id`/`action_id`/`frame_id` để biết lỗi ở bước nào.
