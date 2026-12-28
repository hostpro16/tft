# LOGGING — brain

> Theo schema + giới hạn **500 dòng cuối** tại [`../docs/LOGGING.md`](../../docs/LOGGING.md). Ghi log bắt buộc cho mọi bước của brain trên luồng xương sống. Living document. Cập nhật lần cuối: 2026-12-28.

## Sự kiện brain phải ghi

| Event | Khi nào | `data` bắt buộc |
|---|---|---|
| `brain.cycle` | mỗi vòng lặp/trigger | lý do (`state_changed`/`event`/`cooldown`), `frame_id`, `frame_age_ms`, `should_ask_jev`, tóm tắt state/state hash |
| `brain.state` | state cập nhật/đổi | state đầy đủ (gold/level/hp/stage/orbs/bench/shop với id,u,v,confidence), diff so với lần trước |
| `brain.questions` | trước khi gọi Jev | model, toàn bộ `state` gửi đi (đã lọc), toàn bộ `questions` typed (type/instructions/criteria/options), kích thước payload, mode (text/image: kèm meta ảnh: frame_id/region_px/mime/size_bytes/hash — **không** base64) |
| `brain.jev.request` | trước/sau HTTP (hoặc gộp trong response) | endpoint, model, timeout_ms, attempt/retry, số câu hỏi; **không** log `Authorization`/key |
| `brain.jev.response` | nhận response/lỗi | `http_status`, `model` trả về (snapshot), `latency_ms`, toàn bộ `answers` (choice/probabilities/confidence, noul, score/legend, box+confidence), `usage{input_tokens,output_tokens,cost}`, lỗi HTTP đã redact |
| `brain.validate` | trước khi gọi hand | từng check pass/fail: schema, confidence vs ngưỡng, option hợp lệ, id tồn tại trong observation hiện tại, frame freshness, box→toạ độ; `accepted`/`rejected` + lý do; action mapped (`tool`, `args`, `(u,v)`/semantic) |
| `brain.hand_call` | gọi hand | `action_id`, `tool`, args đã validate, kết quả hand (`ok`, `error`, `clicked_screen`, `normalized`, `client`, `duration_ms`, `frame_checked`) |
| `brain.verify` | sau hành động + eye quét lại | kỳ vọng, observation mới (frame_id + detections liên quan), `pass`/`fail`, retry count/cooldown, quyết định tiếp |
| `brain.look` | khi gọi `eye.look` (nếu brain là bên ghi) | trigger, region/id, `frame_id`, kết quả crop (kích thước/mime/hash) hoặc lỗi |
| `brain.stop` | dừng khẩn cấp/lỗi | lý do, hành động đang chạy, đã gọi `hand.stop()` chưa, vòng lặp thoát chưa |
| `brain.llm.request` / `brain.llm.response` | gọi OpenRouter chat/vision model (LearnReplay phân tích log/ảnh/lệnh) | `purpose` (analyze_learn_log/analyze_visual/interpret_command/locate_target/analyze_detail), endpoint, model, max_tokens, attempt, image_count, prompt_chars; response: http_status, model_returned, finish_reason, max_tokens, content (đã giới hạn/truncate), usage (cost), lỗi HTTP; **không** key/header/base64 ảnh |
| `brain.analyze.detail.start` / `brain.analyze.detail.ok` | đọc ảnh cửa sổ chi tiết mới mở sau bước vision (vd Tìm Hàng Chi Tiết) để trả lời câu hỏi người dùng | `step_index`, `step_id`, `window_title`, `question`, `screenshot`, `jpeg_width/height`; kết quả `answer`, `ma_hang`, `tong_dong`, `tong_kus`; dùng kèm `hand.command.observe` + `hand.command.row_locate`; lỗi `detail_code_mismatch` nếu mã hàng đọc được lệch tham số |
| `brain.llm.retry` | LLM trả `finish_reason=length` → tăng gấp đôi `max_tokens` (tối đa 16384), retry tối đa 1 lần | `purpose`, `reason=finish_reason_length`, `finish_reason`, `old_max_tokens`, `new_max_tokens`, `content_length`, `reasoning_chars`; nếu lần retry vẫn `length` → `phase:error` code `llm_error` với message nêu rõ hết token |
| `brain.analyze.log.start` / `brain.analyze.log.ok` | phân tích action log sau Học | learn_id, actions_count, actions_log, model; kết quả flow_name, summary, parameters, steps_count, vision_steps |
| `brain.analyze.vision.start` / `brain.analyze.vision.ok` | phân tích ảnh các bước quan trọng sau Khám phá | flow_name, shots_count, model; kết quả summary + từng step visual_description/target_hint |
| `brain.command.interpret.start` / `brain.command.interpret.ok` | hiểu lệnh mới từ textbox | command, flow_name, model; kết quả understood, summary, parameters, vision_targets |

## Lỗi & redaction

- Mọi lỗi: `phase:"error"` + `error{code,message,stage,retryable,details}` (vd `llm_error`, `llm_invalid_output`, `llm_invalid_choice`, `unknown_target`, `low_confidence`, `stale_frame`, `timeout`, `emergency_stop`).
- Không log API key, không log header; env chỉ log `OPENROUTER_API_KEY` = SET/EMPTY.
- Không log base64 ảnh; chỉ log `frame_id`, `region_px`, `mime`, `size_bytes`, `hash`.
- Ghi đủ `trace_id`/`action_id`/`frame_id` để nối chuỗi eye → brain → Jev → hand → verify.
- Logger dùng chung, giới hạn 500 dòng cuối, trim khi vượt; test bắt buộc khi code.
