# AGENTS.md — brain (Não)

> Chỉ mục của tầng quyết định. Đọc file này rồi mở tài liệu trong [`docs/`](docs/ARCHITECTURE.md).
> Cập nhật lần cuối: **2026-12-28** (chốt Jev là decision model — Decisions API; thêm luật living document).

## 0. Trạng thái

🚧 **Chưa có code** — đã chốt hướng tích hợp **Jev qua OpenRouter Decisions API** (`POST /api/v1/decisions`, câu hỏi typed Choice/Noul/Score/Box — **không phải chat model/tool-call**); ưu tiên làm `eye` + `hand` test thao tác đơn giản trước, rồi nối brain (spike gọi thử Decisions API trước khi viết code lâu dài).

## 1. Vai trò

- Nhận **Observation JSON** từ eye (toạ độ chuẩn hoá + confidence + metadata frame; có thể kèm ảnh crop khi `look`).
- Duy trì state game (hoặc state công việc), dựng **câu hỏi typed** (Choice/Noul/Score/Box) với option/criteria rõ ràng lấy từ state thật.
- Gọi **Jev qua OpenRouter Decisions API** khi có sự kiện/thay đổi state/cooldown → nhận `answers` typed + probabilities/confidence (+ `usage.cost`).
- Validate answer (schema, confidence/ngưỡng, option/id hợp lệ trong observation hiện tại) → map option/id → `(u,v)` hoặc tham số ngữ nghĩa → gọi **hand** (MCP).
- Lên lịch kiểm chứng bằng eye sau hành động; quản lý retry/cooldown/timeout/circuit breaker/dừng khẩn cấp.
- Là nơi chứa logic game (adapter, vd TFT) — lõi trừu tượng, không hardcode toạ độ.

**Không làm:** bơm chuột/phím (`SetCursorPos`, `mouse_event`, `keybd_event`), chụp màn hình/nhận diện ảnh trực tiếp, gọi Win32 trực tiếp. Mọi thao tác đi qua hand; mọi quan sát/crop đi qua eye. Không chờ Jev trả text tự do/reasoning/tool-call kiểu chat.

## 2. LUẬT CỨNG

1. **LUẬT SỐNG (living document):** phát hiện kiến thức mới (API/Jev, tham số model, hành vi game, bẫy, giới hạn, cách làm đúng) → **cập nhật docs ngay lập tức trong cùng lượt** (kèm ngày + độ tin cậy + nguồn nếu có); không chờ code xong, không để "lần sau". Docs là nguồn sự thật.

**LUẬT LOG (bắt buộc từ 2026-12-28, áp dụng cho mọi code sinh ra từ nay):** mọi function quan trọng/điểm vào-ra của brain trên luồng xương sống phải ghi log JSONL theo [`docs/LOGGING.md`](docs/LOGGING.md): `brain.cycle`, `brain.state`, `brain.questions`, `brain.jev.request/response`, `brain.validate`, `brain.hand_call`, `brain.verify`, `brain.look`, `brain.stop`, retry/fallback/lỗi. Log đủ `trace_id`/`action_id`/`frame_id`, input→output, confidence/ngưỡng, usage.cost, latency, `error{code,message,stage,retryable,details}`. Function quan trọng không được "im lặng" (nếu function không log thì caller phải log đủ context). Logger dùng chung, giới hạn cứng **500 dòng cuối**, lock/trim; không log API key/header/base64 ảnh; không log từng pixel. Thêm bước mới → cập nhật `docs/LOGGING.md` ngay; code thiếu log không coi là xong.
2. **Không Win32** trong tầng brain (không DllImport, không `System.Windows.Forms`) — mọi thao tác qua hand MCP; mọi ảnh/toạ độ qua eye.
3. **Chỉ làm việc với toạ độ chuẩn hoá `(u,v)`** do eye trả; không tự đổi ra pixel.
4. **Jev là decision model — hỏi đúng kiểu:** gửi `state` + `questions` (Choice/Noul/Score/Box) tới `POST {OPENROUTER_BASE_URL}/decisions`; **không** gửi kiểu chat/system-prompt/tool schema và không chờ text tự do hay `{tool,args}` JSON. Các câu hỏi trong cùng request độc lập (song song, không thấy answer của nhau); cần chuỗi phụ thuộc → gửi request sau.
5. **Option/criteria phải thật:** option `Choice` lấy từ observation/state thật (vd id `orb-1`); cấm option/id không tồn tại; cấm pixel tự bịa. Brain validate schema + option/id trong observation **hiện tại** rồi mới map sang tool hand; mỗi lần một hành động (trừ tool batch do hand lo).
6. **Validate mọi answer:** kiểm `choice/box/score/noul` + `confidence`/`probabilities` với ngưỡng đã tune theo mức nguy hiểm của sai sót; thấp/không chắc → không thực thi (coi như `wait`); `box` phải đi kèm Noul kiểm tra tồn tại vì Box không có "not found"; đổi box phân số theo ảnh đã gửi → toạ độ chuẩn hoá đúng frame gốc.
7. **Không gọi Jev mỗi frame:** vòng local dựa trên observation JSON; gọi Jev theo sự kiện/state đổi/cooldown; timeout + retry giới hạn + circuit breaker; Jev lỗi thì **không thao tác** (fail-safe); log `usage.cost`. Phản xạ nhanh để code thường/local xử lý, không giao cho Jev.
8. **Ảnh chỉ on-demand:** dùng `eye.look(region)` khi local CV trả nhãn lạ/confidence thấp; crop nhỏ, cache; ảnh đưa vào `state` của Jev (content part `image_url` data URL) kèm câu hỏi typed (Box/Choice/Noul) — crop phải đủ lớn (64×64 bị Jev từ chối `Invalid image dimensions`, 512×512 OK — test 2026-12-28). Nếu cần text tự do dùng chat/vision model phụ qua OpenRouter (`OPENROUTER_VISION_MODEL`, đề xuất `deepseek/deepseek-v4.1-flash-1214` — là reasoning model, cần `max_tokens` lớn (test 4096 vẫn có thể bị cắt với flow dài; LearnReplay dùng 8192 + retry 1 lần lên 16384 khi `finish_reason=length` — xem root GOTCHA G27) + `reasoning:{effort:"low"}` nếu không `content:null`; `google/gemini-3.1-flash-lite` đắt hơn nhưng vision/đa phương tiện mạnh hơn; **không** dùng Jev cho text tự do). Lưu ý ảnh hoặc text > ~32KB → long-context mode chậm/ít chính xác hơn.
9. **OpenRouter:** key từ biến môi trường `OPENROUTER_API_KEY` (không hardcode/log/commit); base URL + model ID cấu hình; model hiện tại `typesafe/jev-1.16` (alias `~typesafe/jev-latest`); pin version để ngưỡng ổn định — đổi model/version → tune lại ngưỡng.
10. **Không tin mù dữ liệu mắt:** kiểm `confidence ≥ ngưỡng`, `frame_id`, `client` size; sau hành động phải có vòng kiểm chứng (eye quét lại) nếu hành động có thể thất bại.
11. **TDD cho logic thuần** (state machine, dựng questions, validate answer, map option→toạ độ, retry policy): test đỏ trước; dùng mock Jev client/observation giả để test không cần mạng/game.
12. **Không hardcode TFT:** đặc thù game nằm trong adapter/profile riêng; lõi chỉ biết tool + observation tổng quát.
13. **Chống spam:** cooldown giữa hành động, giới hạn retry, timeout, mỗi lúc 1 hành động chờ hand thực thi xong.
14. **Không ghi registry, không mạng ngoài OpenRouter** (đã được duyệt) nếu chưa được hỏi thêm; không lưu/không log dữ liệu tài khoản, API key.
15. **Build sạch** `0 Warning(s) 0 Error(s)`; không commit `bin/obj/publish/.env`.

## 3. Hợp đồng giao tiếp (dự kiến)

- **Input từ eye:** `Observation { frame_id, captured_at_ms, client, detections: [{id,label,u,v,confidence,bbox?}] }` (+ `look` crop khi cần).
- **Gửi Jev:** `POST {OPENROUTER_BASE_URL}/decisions` với `{ model, state, questions }`; state JSON từ observation + lịch sử ngắn; questions là Choice/Noul/Score/Box với instructions + criteria.
- **Nhận từ Jev:** `answers` typed (choice/probabilities/confidence; noul; score; box top/bottom/left/right fractions + confidence) + `usage.cost`.
- **Gửi hand:** tool call đã validate; option/id đã map thành `(u,v)` (hoặc tham số ngữ nghĩa như `bench:2`) từ observation hiện tại.
- **Verify:** sau hành động, chờ `settle_ms` rồi đọc observation mới để xác nhận kết quả.

## 4. Bản đồ tài liệu

| File | Nội dung |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Thành phần, JevClient Decisions API, validate/map, interface eye/hand |
| [`docs/FLOW.md`](docs/FLOW.md) | Vòng lặp observation → questions typed → Jev → validate/map → hand → verify; look on-demand; lỗi Jev |
| [`docs/LOGGING.md`](docs/LOGGING.md) | Sự kiện/field log bắt buộc của brain (brain.cycle/state/questions/jev/validate/hand_call/verify…) |
| [`docs/GOTCHA.md`](docs/GOTCHA.md) | Bẫy Jev không phải chat model, low confidence, Box không "not found", câu hỏi song song, chi phí ảnh… |

## 5. Việc cần làm khi bắt đầu triển khai

1. **Spike Jev Decisions API:** gửi `state` giả + câu hỏi Choice/Noul/Score tới `typesafe/jev-1.16`; kiểm format answers/confidence/`usage.cost`/latency; thử Box với ảnh crop; ghi kết quả vào GOTCHA (kèm model ID/version, không ghi key).
2. Chốt schema Observation / question builder / answer validator / cấu hình `.env` (xem `.env.example`).
3. Viết logic thuần: state machine, dựng questions, validate answer, map option/id→toạ độ, retry/cooldown + test với mock Jev client.
4. JevClient gọi `/decisions` (HTTP client có injectable transport để test offline; parse lỗi; timeout/retry).
5. Adapter TFT đầu tiên (ưu tiên: nhặt orb → nâng cấp → xoay tướng) với option/criteria cụ thể; nối thật với eye/hand.
6. Thêm `look` on-demand (Box/Choice/Noul với ảnh; hoặc vision model phụ khi cần text tự do).
