# AGENTS.md — brain_eye_hand

> Chỉ mục gốc cho mọi agent/lập trình viên làm việc trong repo này.
> Đọc file này trước, rồi mở tài liệu tương ứng ở [`docs/`](docs/ARCHITECTURE.md) hoặc tài liệu của từng module.
> Cập nhật lần cuối: **2026-12-28** (chốt Jev là decision model — Decisions API; thêm luật living document).

---

## 0. Đọc 30 giây

**Sản phẩm:** bộ điều khiển game tự động trên Windows, tách 3 tầng độc lập:

```
Game window
   │ chụp client area (borderless windowed)
   ▼
[eye] nhận diện local (template/OCR/YOLO nhẹ)
   │  Observation JSON: id, label, (u,v), confidence, frame_id, client…
   ▼
[brain] dựng state + câu hỏi typed → Jev qua OpenRouter Decisions API
   │  POST {OPENROUTER_BASE_URL}/decisions
   │  state JSON + questions {Choice/Noul/Score/Box}
   │  → answers typed + probabilities/confidence (+ usage.cost)
   │  validate confidence/choice → map sang tool hand (KHÔNG tự bịa pixel)
   ▼
[hand] MCP server: validate → map id/(u,v) → pixel → gesture template → Win32 input
   │
   ▼
Game window → eye quét lại kiểm chứng (orb mất chưa, tướng đúng ô chưa…)
```

- **Eye (mắt):** chụp client area + nhận diện local → trả JSON chuẩn hoá; cung cấp `eye.look(region)` cắt ảnh PNG/JPEG on-demand cho brain đưa vào state của Jev (hoặc vision model phụ). **Không** bơm input, **không** gọi LLM/mạng, **không** quyết định.
- **Brain (não):** điều phối + gọi **Jev qua OpenRouter Decisions API** để lấy quyết định dạng typed; map kết quả → tool của hand; lên lịch kiểm chứng. **Không** Win32, **không** tự bịa pixel, **không** gọi Jev mỗi frame.
- **Hand (tay):** MCP server + tầng thực thi — nhận lệnh toạ độ/ngữ nghĩa, kiểm tra an toàn, đổi toạ độ chuẩn hoá ra pixel màn hình, bơm chuột/phím bằng Win32, trả kết quả + log. **Không** chụp ảnh/nhận diện, **không** gọi LLM.

**Jev là DECISION MODEL, không phải chat model:**
- Gọi `POST https://openrouter.ai/api/v1/decisions` (hoặc `{OPENROUTER_BASE_URL}/decisions`) với `model`, `state`, `questions`.
- Primitives: **Choice** (chọn 1 trong các option + probabilities/confidence), **Noul** (xác suất yes/no), **Score** (vị trí trên thang có thứ tự), **Box** (toạ độ hộp trong ảnh dạng phân số + confidence; cần Jev 1.14+).
- **Không** sinh text tự do/reasoning, **không** tool-call kiểu chat, **không** thay thế chat model. Nhiều câu hỏi trong cùng request được trả lời **song song, độc lập** (không thấy câu trả lời của nhau).
- Model hiện tại (2026-12-28): `typesafe/jev-1.16`; alias mới nhất `~typesafe/jev-latest`. Input: text + image (`text+image → decisions`), context 262,144 tokens; output tokens free, billed input tokens; `usage.cost` có trong response.
- Ảnh: Jev 1.16 nhận ảnh trong `state` (content part `image_url` dạng data URL); là early feature, format/limits có thể đổi. Box **không có** câu trả lời "not found" — luôn trả 4 cạnh; muốn kiểm tra có tồn tại thì hỏi thêm Noul trong cùng request. Text > ~32,000 bytes hoặc có ảnh → long-context mode chậm hơn/ít chính xác hơn.
- Cần text tự do (vd mô tả tướng/item lạ) → không dùng Jev; có thể dùng chat/vision model qua OpenRouter (`OPENROUTER_VISION_MODEL`) như kênh phụ.

**Nguyên tắc vàng:**
- **LOG XUYÊN SUỐT (luật bắt buộc):** mọi bước trên luồng xương sống và mọi function quan trọng của code sinh ra từ 2026-12-28 phải ghi log JSONL theo [`docs/LOGGING.md`](docs/LOGGING.md); file log chung chỉ giữ **500 dòng cuối**; đọc log là biết lỗi ở bước nào. Không log secret/base64 ảnh/từng pixel chuột.
- **JSON-first:** vòng lặp nhanh dùng CV local → JSON; Jev chỉ gọi khi cần (sự kiện/thay đổi state/cooldown), không gửi ảnh full màn hình mỗi vòng.
- **Jev không bịa toạ độ:** Jev chỉ trả `choice` trong tập option/criteria do brain định nghĩa (hoặc box/score/noul); brain validate confidence + option, map sang id/`(u,v)` trong observation **hiện tại** rồi mới gọi hand. Option `Choice` phải lấy từ dữ liệu thật (vd id `orb-1`).
- **Ảnh on-demand:** chỉ qua `eye.look(region)` khi local CV "bí" hoặc cần Box/Choice trên crop; crop nhỏ, cache; kết quả vẫn validate.
- **Hợp đồng toạ độ dùng chung:** `(u, v)` trong `[0, 1]` theo vùng client của game (gốc trên-trái), `u = (px + 0.5) / W`, `v = (py + 0.5) / H`. Xem [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#3-hợp-đồng-toạ-độ-chuẩn).
- **DPI awareness `PerMonitorV2`** cho mọi process; pixel vật lý; chạy game **borderless windowed**.
- **Không hardcode pixel:** UI tĩnh lưu trong profile calibration theo `(game, aspect, hud_scale)`; mục tiêu động do eye quét mỗi lần.
- **Gesture template lưu tốc độ (px/ms)**, không lưu thời gian cố định.
- **An toàn:** hand chỉ bấm khi game foreground, kiểm toạ độ trong client, có hotkey dừng khẩn cấp, hàng đợi tuần tự, timeout/retry; brain kiểm cờ dừng.
- **Bí mật:** API key OpenRouter để trong biến môi trường (`OPENROUTER_API_KEY`), không nhúng vào code/log/commit. Không commit `.env`.
- **Cảnh báo:** input mô phỏng có thể bị game/anti-cheat (vd Riot Vanguard) chặn hoặc gắn cờ; test bản thử nhỏ trước.

---

## 1. LUẬT CỨNG

1. **LUẬT SỐNG (living document) — bắt buộc:** Phát hiện bất kỳ kiến thức mới nào (API/tham số model, hành vi game, bẫy, giới hạn, cách làm đúng, thay đổi giá/model) → **cập nhật docs NGAY LẬP TỨC trong cùng lượt** (kèm ngày + độ tin cậy + nguồn nếu có). Không chờ code xong, không để "lần sau". Docs là nguồn sự thật duy nhất; code và docs lệch nhau → sửa ngay, không để sai lan sang lượt sau.
2. **LUẬT LOG (bắt buộc từ 2026-12-28, áp dụng cho MỌI code sinh ra từ nay):**
   - **Mọi function quan trọng / điểm vào-ra trên luồng xương sống phải ghi log** theo schema [`docs/LOGGING.md`](docs/LOGGING.md): capture/detect/look, build state/questions, gọi Jev request/response, validate/map option/id, gọi hand, guard/profile/gesture/input/result/stop, verify, retry/fallback, chuyển đổi toạ độ, đọc/ghi profile, bắt exception… Function quan trọng không được "im lặng": nếu bản thân function không log thì caller phải log đủ **input → output → latency → error**; không có log ở bất kỳ đâu = vi phạm.
   - Log JSONL: mỗi bước có `trace_id`, `seq`, `module`, `event`, `phase`, `frame_id`/`action_id` (nếu có), `data` đủ thông tin vào-ra, `latency_ms`, `error{code,message,stage,retryable,details}`. Lỗi phải thấy ngay lỗi ở bước nào + kỳ vọng/thực tế.
   - **Giới hạn cứng 500 dòng cuối** trong `%LOCALAPPDATA%\brain_eye_hand\logs\flow.jsonl`: logger dùng chung, lock đa tiến trình, mỗi lần ghi trim còn đúng 500 dòng mới nhất; **không** để log tăng vô hạn, không tạo file log phụ vô hạn.
   - **Không log bí mật:** API key chỉ `SET`/`EMPTY`, không log header `Authorization`, không log base64 ảnh/mật khẩu/tài khoản; không log từng pixel di chuyển chuột (tóm tắt gesture).
   - **Bắt buộc test** cho logger (trim 500 dòng, đúng thứ tự, lock/đa tiến trình, redaction) và test event log cho function mới khi khả thi.
   - **Thêm bước/tính năng mới vào flow → thêm event/field vào `docs/LOGGING.md` + `<module>/docs/LOGGING.md` NGAY** (living document).
   - **Không coi là xong / không merge** nếu code thiếu log ở function quan trọng hoặc log không đủ thông tin để biết lỗi ở đâu.
3. **Tách tầng nghiêm ngặt:**
   - `eye` **không** bơm chuột/phím, **không** quyết định, **không** gọi mạng/LLM.
   - `hand` **không** chụp màn hình/nhận diện, **không** tự quyết định mục tiêu, **không** gọi LLM/mạng.
   - `brain` **không** gọi Win32 trực tiếp; chỉ gọi tool hand, đọc eye, gọi OpenRouter (đã được duyệt).
4. **Hợp đồng toạ độ bất biến:** mọi toạ độ trao đổi giữa các tầng là `(u,v)` chuẩn hoá; chuyển đổi pixel chỉ nằm trong một module `GameGeometry` dùng chung (hoặc cùng công thức đã ghi trong docs).
5. **Jev là decision model — dùng đúng kiểu:** gửi `state` + `questions` (Choice/Noul/Score/Box); **không** chờ text tự do/tool-call chat; option/criteria phải rõ ràng, lấy từ state thật; các câu hỏi trong 1 request độc lập (không phụ thuộc câu trả lời của nhau — cần chuỗi phụ thuộc thì gửi request sau).
6. **Validate mọi câu trả lời Jev:** kiểm `choice/box/score/noul` + `confidence`/`probabilities` với ngưỡng đã chọn; option/id phải tồn tại trong observation hiện tại; cấm map option ra pixel tự bịa; không chắc/low confidence → không thực thi (hoặc `wait`). Ghi `usage.cost` để theo dõi chi phí.
7. **Không gọi Jev mỗi frame:** vòng lặp local 5–10 fps; gọi theo sự kiện/thay đổi state/cooldown; có timeout, retry có giới hạn, circuit breaker; Jev lỗi thì không thao tác (fail-safe). Kết quả `Choice` có xác suất — chọn ngưỡng theo mức độ nguy hiểm của sai sót.
8. **TDD cho logic thuần** (tính toạ độ, validation, parser profile, parser/validate answer Jev, state machine brain, logger): test đỏ trước, rồi mới code. Không có test thì không coi là xong.
9. **Build sạch:** `0 Warning(s) 0 Error(s)`. Không tắt warning bằng `#pragma` để lách.
10. **Không ghi registry, không persistence lạ, không mạng ngoài OpenRouter** (khi đã duyệt) nếu chưa hỏi chủ dự án. Không đọc/gửi dữ liệu tài khoản/mật khẩu; không log API key.
11. **Không commit** `bin/`, `obj/`, `publish/`, `*.user`, `.env`, file profile cá nhân, ảnh chụp màn hình thật, log chứa dữ liệu tài khoản/API key.
12. **Không sửa docs để "cho khớp code sai"** — sửa code cho khớp hành vi đã chốt, hoặc cập nhật docs kèm lý do rõ ràng.
13. **Mỗi thay đổi hành vi/kiến thức mới → cập nhật docs trong cùng lượt** (ARCHITECTURE / FLOW / GOTCHA / LOGGING của module tương ứng); bẫy mới thêm `Gxx` (không tái dùng số cũ).
14. **Cập nhật trạng thái** trong bảng dưới đây + sub-AGENTS khi xong việc.

---

## 2. Trạng thái hiện tại

| Module | Trạng thái | Ghi chú |
|---|---|---|
| `brain/` | 🚧 Chưa code — đã chốt hướng | Jev qua OpenRouter **Decisions API** (typed Choice/Noul/Score/Box); nhận Observation JSON, validate answers + map option/id → tool call ngữ nghĩa cho hand; chưa triển khai |
| `eye/` | 🚧 Chưa code | Ưu tiên: chụp client area + detector local → JSON + `look` crop on-demand + metadata frame |
| `hand/` | 🚧 Chưa code | Ưu tiên: MCP server + `click_at`/`right_click_at`/`drag` + calibration + self-test |

Luồng xương sống chi tiết: [`docs/FLOW.md`](docs/FLOW.md#1-luồng-xương-sống-backbone).

Thứ tự test gợi ý giai đoạn đầu:
0. **Spike OpenRouter + Jev Decisions API:** gửi `state` giả + vài câu hỏi Choice/Noul/Score (và Box với ảnh nếu cần) tới `typesafe/jev-1.16`; kiểm format answers + confidence + `usage.cost` + latency; ghi kết quả vào GOTCHA (không ghi key).
1. `hand`: `click_at(u, v)` / `right_click_at(u, v)` với toạ độ nhập tay; self-test khớp với eye.
2. `eye`: detector đầu tiên (orb hoặc cursor) → JSON.
3. Ghi–phát lại một thao tác kéo tướng (calibration) trong game thật.
4. Vòng lặp brain: Observation JSON → câu hỏi typed → Jev → validate/map → hand → eye verify.
5. Bật `eye.look` on-demand (ảnh trong state + Box/Choice/Noul, hoặc vision model fallback nếu cần text tự do).

---

## 3. Bản đồ repo

```
brain_eye_hand/
├─ README.md
├─ AGENTS.md                     # file này (chỉ mục gốc)
├─ .env.example                  # mẫu biến môi trường OpenRouter/Jev (copy → .env)
├─ docs/
│  ├─ ARCHITECTURE.md            # kiến trúc tổng thể + hợp đồng toạ độ + hợp đồng Jev Decisions API
│  ├─ FLOW.md                    # luồng xương sống, calibration, look on-demand, verify…
│  ├─ LOGGING.md                 # schema log JSONL + mọi bước flow + giới hạn 500 dòng cuối
│  └─ GOTCHA.md                  # bẫy đã biết (G01…)
├─ brain/
│  ├─ AGENTS.md
│  └─ docs/{ARCHITECTURE,FLOW,LOGGING,GOTCHA}.md
├─ eye/
│  ├─ AGENTS.md
│  └─ docs/{ARCHITECTURE,FLOW,LOGGING,GOTCHA}.md
└─ hand/
   ├─ AGENTS.md
   ├─ docs/{ARCHITECTURE,FLOW,LOGGING,GOTCHA}.md
   └─ apps/LearnReplay/            # WinForms net48: Học / Phân tích / Khám phá / lệnh mới
tests/
└─ LearnReplay.Tests/             # test console net48 (unit + --ai integration)
```

> Chưa có source code ở giai đoạn scaffold. Khi thêm code, mỗi module tự tạo project riêng (dự kiến C# .NET 9 trên Windows) và cập nhật lại bản đồ này.

---

## 4. Chỉ mục tài liệu

| File | Nội dung |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Mục tiêu, sơ đồ 3 tầng, hợp đồng toạ độ, Observation JSON, hợp đồng Jev Decisions API, profile, gesture, look on-demand, công nghệ |
| [`docs/FLOW.md`](docs/FLOW.md) | Luồng xương sống, calibration, self-test, thao tác tĩnh/động, câu hỏi typed cho Jev, look ảnh on-demand, xử lý lỗi |
| [`docs/LOGGING.md`](docs/LOGGING.md) | **Hệ thống log bắt buộc:** schema JSONL, sự kiện từng bước flow S0–S13, giới hạn 500 dòng cuối, redaction, lock/trim |
| [`docs/GOTCHA.md`](docs/GOTCHA.md) | Bẫy DPI, fullscreen, offset viền, scale ảnh, toạ độ động, Jev/Box/confidence, chi phí ảnh, API key, log… |
| [`brain/AGENTS.md`](brain/AGENTS.md) | Vai trò & luật của tầng não (Jev/OpenRouter Decisions API) |
| [`brain/docs/ARCHITECTURE.md`](brain/docs/ARCHITECTURE.md) · [`FLOW.md`](brain/docs/FLOW.md) · [`LOGGING.md`](brain/docs/LOGGING.md) · [`GOTCHA.md`](brain/docs/GOTCHA.md) | Chi tiết tầng não |
| [`eye/AGENTS.md`](eye/AGENTS.md) | Vai trò & luật của tầng mắt |
| [`eye/docs/ARCHITECTURE.md`](eye/docs/ARCHITECTURE.md) · [`FLOW.md`](eye/docs/FLOW.md) · [`LOGGING.md`](eye/docs/LOGGING.md) · [`GOTCHA.md`](eye/docs/GOTCHA.md) | Chi tiết tầng mắt |
| [`hand/AGENTS.md`](hand/AGENTS.md) | Vai trò & luật của tầng tay |
| [`hand/docs/ARCHITECTURE.md`](hand/docs/ARCHITECTURE.md) · [`FLOW.md`](hand/docs/FLOW.md) · [`LOGGING.md`](hand/docs/LOGGING.md) · [`GOTCHA.md`](hand/docs/GOTCHA.md) | Chi tiết tầng tay |

---

## 5. Quy trình làm việc cho agent

1. Đọc `AGENTS.md` → docs gốc → `AGENTS.md` + docs của module sắp sửa.
2. Xác định thay đổi thuộc `eye`, `hand` hay `brain`; giữ đúng ranh giới tầng.
3. Viết test đỏ trước cho logic thuần; chạy test, dán kết quả vào báo cáo.
4. Code tối thiểu, build sạch, test xanh.
5. **Cập nhật docs ngay** khi có kiến thức/thay đổi mới + thêm `Gxx` nếu phát hiện bẫy mới (luật sống).
6. Commit + push; không để việc đã xong nằm local.
7. Báo cáo: đã làm gì, bằng chứng (output test), rủi ro còn lại.

---

## 6. Giới hạn đã biết (giai đoạn đầu)

- Chưa có code; mới có scaffold tài liệu và hướng tích hợp Jev/OpenRouter.
- Chưa gọi thử Jev Decisions API thật (format answers, latency, chất lượng câu hỏi, Box với ảnh) — phải spike trước.
- Chưa xác minh game thật có nhận input mô phỏng không (phải làm bản thử nhỏ trước).
- Chưa hỗ trợ nhiều game; TFT chỉ là ví dụ mục tiêu đầu tiên, không hardcode vào lõi.
- Chỉ hỗ trợ Windows.
