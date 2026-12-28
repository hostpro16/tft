# ARCHITECTURE — brain

> Tầng quyết định: nhận Observation JSON từ eye, dựng câu hỏi typed gửi Jev qua OpenRouter **Decisions API**, validate/map sang hand. Cập nhật lần cuối: 2026-12-28 (sửa đúng bản chất Jev; chưa có code).

## 1. Vai trò & phạm vi

Brain là "bộ não" của hệ thống: nhìn dữ liệu eye cung cấp, biết mình đang ở trạng thái nào, muốn đạt gì, rồi gọi tool của hand để làm.

**Trong phạm vi (khi triển khai):**
- Chuẩn hoá observation từ eye thành state (qua adapter game).
- Dựng câu hỏi typed (Choice/Noul/Score/Box) với option/criteria rõ ràng từ state thật; gọi **Jev qua OpenRouter Decisions API** theo sự kiện; validate answer + confidence; map option/id → toạ độ từ observation hiện tại.
- Điều phối hand tool + lên lịch kiểm chứng bằng eye.
- Quản lý retry, cooldown, timeout, circuit breaker, dừng khẩn cấp.
- Gọi `eye.look` on-demand khi local CV không đủ chắc; ảnh có thể đưa vào `state` Jev cho Box/Choice/Noul; cần text tự do → vision/chat model phụ (`OPENROUTER_VISION_MODEL`).

**Ngoài phạm vi:** chụp ảnh, nhận diện ảnh trực tiếp, toạ độ pixel, bơm input, đọc bộ nhớ game, bypass anti-cheat. **Jev không trả text tự do/tool-call** — brain không chờ parse text kiểu chat.

**Trạng thái hiện tại:** chưa code; đã chốt hướng Jev qua OpenRouter Decisions API + JSON-first; ưu tiên test eye + hand thủ công trước.

## 2. Thành phần dự kiến

```
brain/
├─ Observation      # dữ liệu eye trả (JSON + metadata frame)
├─ GameState        # state suy ra từ observation + lịch sử hành động (adapter game)
├─ Rules/Triggers   # khi nào cần hỏi Jev (sự kiện/state đổi/cooldown), local reflex nếu có
├─ QuestionBuilder  # Chuyển state + nhu cầu quyết định → state JSON + questions typed (Choice/Noul/Score/Box) + criteria
├─ JevClient        # POST {OPENROUTER_BASE_URL}/decisions; timeout/retry; mock được khi test
├─ AnswerValidator  # parse answers, kiểm schema/option/id/confidence/box; map option/id → (u,v) từ observation hiện tại
├─ Executor         # gọi hand MCP, theo dõi kết quả, retry/cooldown, log usage.cost
├─ Verifier         # chờ settle + đọc observation mới xác nhận hành động
└─ LookService      # eye.look(region) → ảnh vào state Jev (Box/Choice/Noul) hoặc vision model phụ; cache
```

- **Adapter game** (vd `TftAdapter`) chứa tri thức đặc thù: label nào là orb/tướng/nút, option/criteria nào cho hành động nào, ưu tiên gì. Lõi không hardcode.
- **Interface hand:** gọi tool MCP (`move_champion`, `pet_pickup`, `right_click_at`, `level_up`…); không tự gọi Win32.
- **Interface eye:** nhận `Observation`; gọi `look(region)` khi cần crop ảnh.

### Dữ liệu mẫu — Observation từ eye

```json
{
  "frame_id": "f-00042",
  "captured_at_ms": 1735000000000,
  "client": { "left": 0, "top": 0, "width": 1920, "height": 1080 },
  "detections": [
    { "id": "orb-1", "label": "orb", "confidence": 0.94, "u": 0.41, "v": 0.58 },
    { "id": "unit-1", "label": "unit", "confidence": 0.97, "u": 0.35, "v": 0.88 }
  ]
}
```

### Dữ liệu gửi Jev (state + questions typed)

```json
{
  "model": "typesafe/jev-1.16",
  "state": {
    "frame_id": "f-00042",
    "gold": 32, "level": 6, "hp": 88, "stage": "3-2",
    "shop": [{ "slot": 0, "unit": "unknown", "u": 0.31, "v": 0.96 }],
    "bench": [{ "id": "unit-1", "label": "unit", "u": 0.35, "v": 0.88 }],
    "orbs": [{ "id": "orb-1", "u": 0.41, "v": 0.58, "confidence": 0.93 }]
  },
  "questions": {
    "has_orb": {
      "type": "noul",
      "instructions": "Trên sân có vật phẩm/orb nào cần pet nhặt không?",
      "criteria": {
        "true": "Có orb trong state và confidence đủ cao.",
        "false": "Không có orb hoặc không chắc."
      }
    },
    "next_action": {
      "type": "choice",
      "instructions": "Chọn hành động tiếp theo nên làm ngay lúc này.",
      "criteria": {
        "pick_orb": "Có orb trên sân cần pet nhặt.",
        "level_up": "Nên nâng cấp đội hình.",
        "roll_shop": "Nên xoay shop tìm tướng.",
        "move_champion": "Cần xếp lại tướng bench/board.",
        "wait": "Chưa cần làm gì."
      }
    },
    "orb_target": {
      "type": "choice",
      "instructions": "Chọn orb cần nhặt.",
      "criteria": { "orb-1": "Orb id orb-1 tại (u=0.41, v=0.58)." }
    }
  }
}
```

> Các câu hỏi trong cùng request được trả lời **song song, độc lập**, không thấy answer của nhau → không đặt câu hỏi phụ thuộc nhau trong cùng request; cần chuỗi phụ thuộc thì gửi request Jev sau.

## 3. Hợp đồng Jev (OpenRouter Decisions API)

- **Model:** `typesafe/jev-1.16` (2026-12-28), alias mới nhất `~typesafe/jev-latest`; input `text+image → decisions`, context 262,144 tokens. Pin version để ngưỡng ổn định; đổi model/version → tune lại ngưỡng.
- **Endpoint:** `POST {OPENROUTER_BASE_URL}/decisions` (mặc định base `https://openrouter.ai/api/v1`); header `Authorization: Bearer $OPENROUTER_API_KEY`, `Content-Type: application/json`.
- **Primitives & answers:**
  - `choice`: `criteria` map `{option: mô tả}` → `{type:"choice", choice, probabilities, confidence}`.
  - `noul`: `criteria {true,false}` → `{type:"noul", noul}` (xác suất yes 0..1).
  - `score`: `criteria` mảng có thứ tự → `{type:"score", score, legend, probabilities, confidence}`.
  - `box`: `instructions` mô tả mục tiêu trong ảnh (không `criteria`) → `{type:"box", box:{top,bottom,left,right}, confidence}`; toạ độ là **phân số** theo chiều rộng/cao ảnh, gốc trên-trái; cần Jev 1.14+; **không có "not found"** → hỏi kèm Noul để kiểm tra tồn tại.
- **Response:** `{ id, model, provider, answers, usage: {input_tokens, output_tokens, cost} }`; output tokens free, billed input tokens; ghi `usage.cost`.
- **Ảnh:** đưa vào `state` dạng content part `{type:"image_url", image_url:{url:"data:image/png;base64,..."}}`; là early feature (format/limits có thể đổi). Text > ~32,000 bytes hoặc có ảnh → long-context mode chậm/ít chính xác hơn. Đã test 2026-12-28: 512×512 OK (Box+Noul ~255–379 ms, ~$0.000023/call); 64×64 lỗi HTTP 400 `Invalid image dimensions` → pad/crop đủ lớn. DeepSeek vision fallback: `max_tokens` 4096 + `reasoning:{effort:"low"}` (nếu không `content:null` do reasoning tokens).
- **Không text tự do:** Jev không trả mô tả/giải thích; cần text (vd nhận diện tướng/item lạ) → dùng danh sách ứng viên (Choice) + ảnh, hoặc chat/vision model phụ qua OpenRouter (`OPENROUTER_VISION_MODEL`) rồi đưa kết quả vào state Jev.
- **Luật validate output (brain):**
  1. Parse `answers`; `choice` phải nằm trong option của câu hỏi; `box` phải có đủ 4 cạnh; `noul/score/confidence` đúng khoảng.
  2. Ngưỡng confidence/probabilities chọn theo mức nguy hiểm của sai sót (tune trên mẫu); thấp → không thực thi/`wait`.
  3. Option là id (vd `orb-1`) phải tồn tại trong observation **hiện tại**; brain map option/id → `(u,v)` rồi mới gọi hand; hand validate biên/foreground độc lập.
  4. Box: đổi phân số theo kích thước ảnh đã gửi → cộng offset crop → chuẩn hoá theo frame gốc; chỉ dùng khi Noul tồn tại đủ cao + confidence đủ ngưỡng.
  5. Một hành động mỗi lần quyết định (trừ tool batch như `roll_shop(times)` do hand lo).
- **Tần suất/chi phí:** chỉ gọi khi có sự kiện/thay đổi state/cooldown; timeout, retry giới hạn, circuit breaker; giới hạn số lần gọi/phút; lỗi Jev → không thao tác (fail-safe). Không gọi Jev mỗi frame.
- **Bí mật:** key chỉ từ env `OPENROUTER_API_KEY`; không log/in key; `.env` không commit.

## 4. Luật quyết định (định hướng)

- Chỉ hành động khi dữ liệu đủ tin cậy (`confidence ≥ ngưỡng`) và frame còn mới.
- Ưu tiên theo mức độ khẩn/giá trị (vd TFT: nhặt orb sắp hết hạn → nâng cấp → ghép đồ → xoay tướng → roll theo kế hoạch) — thể hiện qua option/criteria trong câu hỏi Choice gửi Jev (và/hoặc luật nhanh local nếu chắc chắn).
- Mỗi hành động phải có **kỳ vọng kiểm chứng được** (vd sau `pet_pickup`, orb phải biến mất).
- Không lặp vô hạn: retry có giới hạn + cooldown; thất bại thì ghi log và chuyển hành động khác.
- Có thể chạy "dry-run": chỉ in câu hỏi/answer/quyết định, không gọi hand; mock Jev client cho test.

## 5. Công nghệ dự kiến

- C# .NET 9, logic thuần tách khỏi I/O để test xUnit không cần GUI/game/mạng.
- `JevClient` gọi Decisions API: HTTP client có injectable transport để test offline; parse `answers` typed; timeout/retry; log usage.cost (không log key).
- Giao tiếp hand/eye qua MCP client hoặc interface nội bộ; không phụ thuộc AutoTask.

## 6. Quan hệ với các tầng khác

| Tầng | Brain nhận | Brain gửi |
|---|---|---|
| Eye | Observation JSON (id, toạ độ chuẩn hoá, confidence, frame metadata); crop ảnh từ `look` | Yêu cầu quét lại / `look(region)` |
| OpenRouter/Jev | `answers` typed (choice/noul/score/box + probabilities/confidence) + `usage.cost` | `model` + `state` + `questions` typed (kèm ảnh trong state khi look) |
| Hand | Kết quả tool `{ok, error?, clicked_screen?, normalized?, duration_ms}` | Lời gọi tool MCP (option/id đã map thành toạ độ/tham số hợp lệ) |
