# FLOW — brain

> Luồng của tầng quyết định — **living document**: phát hiện mới phải cập nhật ngay. Cập nhật lần cuối: 2026-12-28 (Jev Decisions API: câu hỏi typed Choice/Noul/Score/Box).

## 1. Vòng lặp chính

```
loop:
  1. obs = eye.capture_and_detect()       # JSON local (5–10 fps)
  2. nếu obs không hợp lệ/không mới → chờ ngắn, lặp lại
  3. state = update_state(state, obs)     # adapter game dựng state từ detections + lịch sử
  4. action = decide_local(state)         # luật nhanh/reflex (nếu có) hoặc None
  5. nếu cần quyết định chiến thuật và should_ask_jev(state):
        nếu local CV "bí" (nhãn unknown/confidence thấp/state rối):
            crop = eye.look(region)               # ảnh crop PNG/JPEG, eye không gọi mạng
            # đưa ảnh vào state Jev kèm câu hỏi typed (Box/Choice/Noul)
            # hoặc dùng vision/chat model phụ (OPENROUTER_VISION_MODEL) nếu cần text tự do
        req = question_builder.build(state)       # model + state + questions {Choice/Noul/Score/Box}
        resp = jev.decisions(req)                 # POST {OPENROUTER_BASE_URL}/decisions
        # timeout + retry giới hạn; lỗi → không thực thi; log usage.cost
        action = validate_and_map(resp.answers, obs)
        # confidence/ngưỡng + option/id tồn tại trong obs hiện tại + frame còn mới
  6. nếu action là None → chờ 100–200 ms → lặp lại
  7. result = hand.call(action)           # 1 hành động tại 1 thời điểm
  8. nếu result.ok → lên lịch verify sau delay (settle_ms/animation)
  9. verify: obs mới → xác nhận kỳ vọng; sai → retry (có giới hạn) / báo Jev ở request sau / bỏ qua
```

**Điều kiện gọi Jev (`should_ask_jev`):** có sự kiện/thay đổi state (orb mới, shop đổi, bước vào phase chuẩn bị, verify thất bại), hoặc hết cooldown. **Không gọi mỗi frame.**

**Map option/id → toạ độ:** Jev trả `orb_target.choice = "orb-1"` (option này do brain tạo từ state); brain lấy `(u,v)` của `orb-1` từ observation **hiện tại** (kiểm `frame_id`/tuổi frame/client size). Nếu observation đã cũ sau khi chờ Jev → quét lại, tìm lại id, nếu không còn thì không thực thi (hoặc gửi request Jev mới).

**Lưu ý câu hỏi:** các câu hỏi trong 1 request Jev trả lời **song song, độc lập** — không hỏi kiểu "nếu next_action=pick_orb thì chọn orb nào" rồi trông chờ Jev tự hiểu; hãy hỏi các câu độc lập (`has_orb`, `next_action`, `orb_target` với option hợp lệ) hoặc gửi request tiếp theo khi cần phụ thuộc.

## 2. Ví dụ: phát hiện orb rơi và nhặt (có Jev)

1. Eye trả `detections: [{id:"orb-1", label:"orb", u, v, confidence:0.94}]`.
2. Brain kiểm `confidence ≥ ngưỡng`; state có orb mới → `should_ask_jev = true`.
3. Brain dựng questions:
   - `has_orb` (Noul) — có orb không;
   - `next_action` (Choice) — `pick_orb / level_up / roll_shop / move_champion / wait`;
   - `orb_target` (Choice) — option là `orb-1` (kèm mô tả toạ độ).
   Gửi `state` + `questions` tới Jev (`typesafe/jev-1.16`) qua `POST /api/v1/decisions`.
4. Jev trả `answers` typed + probabilities/confidence (+ `usage.cost`); vd `has_orb.noul=0.97`, `next_action.choice="pick_orb"` (confidence 0.88), `orb_target.choice="orb-1"` (confidence 0.94).
5. Brain validate: confidence ≥ ngưỡng; option hợp lệ; `orb-1` có trong observation hiện tại; frame còn mới → lấy `(u,v)` → gọi `hand.pet_pickup(u, v, timeout_ms=1500)`.
6. Hand kiểm tra và click phải; trả `ok` + toạ độ pixel thật.
7. Brain chờ 300–500 ms → đọc observation mới:
   - không còn orb → state đánh dấu đã nhặt, đưa kết quả vào lịch sử cho request sau;
   - còn orb → lần quyết định sau Jev có thể chọn lại `pick_orb`/`orb-1` (tối đa 2–3 lần, cooldown);
   - quá timeout → ghi log, chuyển ưu tiên khác.
8. Nếu orb ngoài khung hình (adapter nhận biết) → gọi hand cuộn camera rồi quét lại.

## 3. Ví dụ: xoay tướng theo kế hoạch (TFT)

1. State biết cần xếp lại đội hình (từ adapter/kế hoạch hoặc Jev chọn `move_champion`).
2. Brain chọn cặp `from`/`to` (bench index ↔ board cell) — có thể hỏi Jev Choice với các option là cặp hợp lệ — gọi `hand.move_champion(from, to)`.
3. Hand phát gesture kéo; trả kết quả.
4. Brain chờ `settle_ms` + verify bằng eye nếu cần (ô đích có tướng, ô nguồn trống).
5. Nếu lệch → thử lại 1 lần; vẫn sai → log và dừng chuỗi.

## 4. `look` on-demand (ảnh cho Jev/vision)

- **Kích hoạt:** local CV trả `unknown`/confidence thấp; hoặc cần Box tìm vị trí chi tiết; không kích hoạt trong vòng lặp thường.
- **Luồng với Jev:**
  1. brain gọi `eye.look(region hoặc id)` → nhận crop PNG/JPEG + `frame_id`, `client`, `region_px`, `mime`.
  2. brain đưa ảnh vào `state` của Jev (content part `image_url` data URL) + câu hỏi typed:
     - **Box**: mô tả mục tiêu cần tìm → nhận `box{top,bottom,left,right}` phân số theo ảnh + confidence;
     - **Noul** kèm theo: "mục tiêu có trong ảnh không?" (vì Box luôn trả box, không có "not found");
     - **Choice**: chọn trong danh sách ứng viên do brain cung cấp — không hỏi "đây là gì?" để chờ text.
  3. brain đổi box phân số theo ảnh đã gửi → cộng offset crop → chuẩn hoá theo frame gốc; kiểm biên; cache theo `(frame_id, id/region)`.
- **Luồng với vision/chat model phụ:** nếu cần text tự do (mô tả/tên tướng/item lạ), gửi crop tới `OPENROUTER_VISION_MODEL` qua OpenRouter → nhận text/JSON → đưa vào state Jev.
- **Giới hạn:** crop nhỏ, 1 ảnh/lần, cache, timeout; ảnh hoặc text > ~32KB → long-context mode chậm/ít chính xác hơn; không gửi full screenshot mỗi vòng; kết quả vẫn phải validate.

## 5. Xử lý lỗi

| Tình huống | Brain làm |
|---|---|
| Jev timeout / mất mạng | Không thực thi (`llm_error`), log, chờ sự kiện/state sau; circuit breaker nếu lỗi liên tục |
| Jev trả `answers` thiếu/sai schema | Không thực thi (`llm_invalid_output`), log, thử lại tối đa 1 lần nếu hợp lý |
| Jev chọn option không hợp lệ / id không có trong observation hiện tại | Không thực thi (`llm_invalid_choice`/`unknown_target`), quan sát lại, có thể hỏi lại Jev |
| Confidence dưới ngưỡng | Coi như `wait`, không thao tác, log; có thể hỏi lại sau khi state đổi |
| Box trả 4 cạnh dù không có mục tiêu | Kiểm Noul tồn tại; không đủ ngưỡng → bỏ qua |
| Observation cũ sau khi chờ Jev | Quét lại observation mới, kiểm frame_id/tuổi/client; map lại id rồi mới gọi hand |
| Hand trả `window_not_foreground` | Tạm dừng vòng lặp, log, chờ foreground trở lại (hoặc dừng nếu quá lâu) |
| Hand trả `stale_frame` | Bỏ qua action, yêu cầu/quét observation mới rồi quyết lại |
| Hand trả `profile_not_found` | Dừng, nhắc người dùng chạy calibration |
| Eye trả `capture_black` | Dừng, nhắc chuyển game sang borderless windowed |
| Confidence mắt thấp | Không gọi hand; cân nhắc `look` hoặc chờ frame sau |
| Timeout/retry hết | Ghi log, đánh dấu thất bại, chuyển mục tiêu khác |
| Người dùng bấm dừng khẩn cấp | Dừng ngay vòng lặp, gọi `hand.stop()`, không gọi action mới |

## 6. Giai đoạn chưa có brain

Khi chưa triển khai brain, người test/script gọi trực tiếp hand tool hoặc chạy kịch bản tuần tự đơn giản (vd script test gọi eye → hand → eye) để kiểm chứng các tầng trước. Khi làm brain, test trước bằng **mock JevClient** (không cần mạng), sau đó mới nối OpenRouter/Jev thật.

## 7. Logging bắt buộc

Mọi bước trong vòng lặp trên + mọi function quan trọng (`brain.cycle/state/questions/jev.request/jev.response/validate/hand_call/verify/look/stop`, retry/fallback/exception) phải log theo [`LOGGING.md`](LOGGING.md) và checklist luật log ở root `AGENTS.md`: JSONL, đủ `trace_id`/`action_id`/`frame_id`, input→output→latency→error, giới hạn **500 dòng cuối**, không log key/base64 ảnh/từng pixel.
