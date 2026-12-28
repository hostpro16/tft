# ARCHITECTURE — brain_eye_hand

> Tài liệu kiến trúc tổng thể — **living document**: phát hiện mới phải cập nhật ngay. Cập nhật lần cuối: 2026-12-28 (sửa đúng bản chất Jev: decision model / Decisions API, không phải chat model; chưa có code).

## 1. Mục tiêu & phạm vi

Xây bộ điều khiển game tự động trên **Windows**, tách làm 3 tầng độc lập để dễ test và thay thế từng phần:

- **Eye (mắt):** chụp màn hình game, nhận diện **local** (template/OCR/YOLO nhẹ), trả **Observation JSON** toạ độ chuẩn hoá + confidence + metadata frame; cung cấp thêm `eye.look(region)` crop ảnh on-demand.
- **Brain (não):** nhận Observation JSON, dựng state + câu hỏi **typed** gửi **Jev qua OpenRouter Decisions API** (Choice/Noul/Score/Box); nhận câu trả lời typed + probabilities/confidence; validate + map sang tool của hand; kiểm chứng bằng eye.
- **Hand (tay):** nghe lệnh chuẩn (MCP), kiểm tra an toàn, đổi toạ độ chuẩn hoá ra pixel, bơm chuột/phím Win32.

**Ví dụ mục tiêu đầu tiên:** TFT trên PC — xoay tướng (kéo bench ↔ board), ghép đồ, nâng cấp, xoay shop, điều khiển pet nhặt vật phẩm rơi ngẫu nhiên. Lõi không hardcode TFT; phần đặc thù game nằm ở profile + adapter.

**Không thuộc phạm vi giai đoạn đầu:**
- Đọc bộ nhớ game, can thiệp tiến trình game, chỉnh sửa file game; vượt anti-cheat.
- Video/âm thanh trực tiếp cho Jev (Jev nhận text + image; không nhận video/audio trong tài liệu hiện tại).
- Hỗ trợ game khác Windows hoặc mobile.

## 2. Sơ đồ tổng thể (luồng xương sống)

```
                 ┌──────────────────────────────────┐
                 │          Game window              │
                 │      (borderless windowed)        │
                 └───────┬──────────────────▲────────┘
                         │ frame (client)   │ SetCursorPos /
                         ▼                  │ mouse_event / keybd_event
              ┌──────────────────────┐      │
              │         EYE          │      │
              │ capture → CV local   │      │
              │ → Observation JSON   │      │
              │ (+ look crop ảnh)    │      │
              └─────────┬────────────┘      │
                        │ JSON (id,label,u,v,conf,frame)
                        ▼                   │
              ┌──────────────────────┐      │
              │        BRAIN         │      │
              │ state + questions    │      │
              │ → Jev Decisions API  │      │
              │ (Choice/Noul/Score/Box)
              │ → answers typed +    │      │
              │   probabilities/conf │      │
              │ validate → map sang  │      │
              │ tool ngữ nghĩa       │      │
              └─────────┬────────────┘      │
                        │ MCP tool call       │
                        ▼                     │
              ┌──────────────────────┐      │
              │         HAND         │──────┘
              │ validate → profile   │
              │ → gesture → input    │
              └──────────────────────┘
```

Ba vòng:
1. **Vòng local nhanh:** eye chụp + CV → JSON (5–10 fps); brain cập nhật state. **Không gọi Jev mỗi frame.**
2. **Vòng quyết định:** khi có sự kiện/thay đổi state/cooldown → brain dựng state JSON + bộ câu hỏi typed (Choice/Noul/Score/Box) → gọi Jev Decisions API → nhận `answers` typed + probabilities/confidence → validate theo ngưỡng → map sang action/tool của hand (id → `(u,v)` từ observation hiện tại).
3. **Vòng kiểm chứng:** sau hành động chờ `settle_ms`/animation → eye quét lại → brain xác nhận thành công/thất bại → retry có giới hạn hoặc cập nhật state.

**On-demand vision:** khi local CV không đủ chắc (tướng/item lạ, vùng rối) → brain gọi `eye.look(region)` → nhận crop PNG/JPEG + metadata → đưa ảnh vào `state` của Jev (kèm câu hỏi Box để tìm vị trí, Choice để chọn trong danh sách ứng viên, Noul để kiểm tra tồn tại) **hoặc** gửi chat/vision model phụ qua OpenRouter (`OPENROUTER_VISION_MODEL`) nếu cần text tự do. Không gửi full screenshot mỗi vòng.

### Ranh giới trách nhiệm

| Tầng | Làm | Không làm |
|---|---|---|
| Eye | Chụp client area, CV local, trả JSON `(u,v,confidence,frame)`, crop ảnh on-demand | Bơm input, quyết định, gọi mạng/LLM, gọi OpenRouter |
| Brain | State, gọi Jev/OpenRouter Decisions API, xây câu hỏi typed, validate answer, map sang hand, verify | Gọi Win32 trực tiếp, tự bịa pixel, gọi Jev mỗi frame, chờ text tự do từ Jev |
| Hand | Validate, đổi toạ độ, calibration, bơm input, an toàn, log | Chụp màn hình/nhận diện, gọi LLM, tự chọn mục tiêu |

## 3. Hợp đồng toạ độ chuẩn

**Hệ toạ độ duy nhất trao đổi giữa các tầng:** `(u, v)` trong `[0, 1]`, gốc `(0, 0)` ở góc **trên-trái vùng client** của cửa sổ game, trục `u` sang phải, trục `v` xuống dưới.

### Quy đổi

Với ảnh/màn hình vùng client kích thước `W × H` pixel vật lý:

- **Eye (pixel → chuẩn hoá):**
  - `u = (px + 0.5) / W`
  - `v = (py + 0.5) / H`
  (dùng tâm pixel; nếu lấy tâm bounding box thì `px = (x0 + x1) / 2`…)
- **Hand (chuẩn hoá → pixel màn hình):**
  - `x = clientLeft + floor(u * W)`
  - `y = clientTop + floor(v * H)`
  - kẹp `x ∈ [clientLeft, clientLeft + W - 1]`, `y ∈ [clientTop, clientTop + H - 1]`.
- `clientLeft/clientTop` lấy bằng `GetClientRect` + `ClientToScreen` (toạ độ virtual screen, có thể âm với màn hình phụ).

### Metadata bắt buộc kèm kết quả mắt

```json
{
  "frame_id": "f-00042",
  "captured_at_ms": 1735000000000,
  "window": { "title": "League of Legends (TM) Client", "hwnd": "0x..." },
  "client": { "left": 0, "top": 0, "width": 1920, "height": 1080 },
  "image_scale": 1.0,
  "detections": [
    { "id": "orb-1", "label": "orb", "confidence": 0.93, "u": 0.4123, "v": 0.5781, "bbox": [780, 610, 812, 650] }
  ]
}
```

- `client` là pixel vật lý tại thời điểm chụp; `bbox` là pixel trên ảnh gốc (đã nhân ngược scale nếu chụp thu nhỏ).
- `image_scale` = kích thước ảnh chụp / kích thước client thật (1.0 nếu không thu nhỏ).
- `id` ổn định trong phạm vi một frame để brain/Jev tham chiếu (vd `orb-1`); giữa các frame có thể đổi.

### Quy tắc bắt buộc

1. Cả eye và hand đều bật **DPI awareness `PerMonitorV2`**.
2. Chụp đúng vùng client (crop bỏ title bar/viền nếu API chụp cả cửa sổ).
3. Nếu thu nhỏ ảnh để nhận diện nhanh, phải nhân ngược về kích thước client trước khi chuẩn hoá.
4. Tay kiểm tra `client.width/height` hiện tại khớp frame mắt dùng; khác thì từ chối và yêu cầu quét lại.
5. Mọi chuyển đổi nằm trong một module `GameGeometry` dùng chung + unit test round-trip (sai số ≤ 0.5 px).

## 4. Observation JSON & state cho Jev

Eye trả **detections thô + nhãn + số OCR** (không quyết định). Brain/adapter ghép thành `state` gửi Jev; ví dụ TFT:

```json
{
  "frame_id": "f-00042",
  "captured_at_ms": 1735000000000,
  "client": { "width": 1920, "height": 1080 },
  "state": {
    "gold": 32, "level": 6, "hp": 88, "stage": "3-2",
    "shop": [{ "slot": 0, "unit": "unknown", "u": 0.31, "v": 0.96 }],
    "bench": [{ "id": "unit-1", "label": "unit", "u": 0.35, "v": 0.88 }],
    "orbs": [{ "id": "orb-1", "u": 0.41, "v": 0.58, "confidence": 0.93 }]
  }
}
```

- Jev **không** tự tạo pixel; brain định nghĩa option/criteria từ state thật (id, mô tả toạ độ chuẩn hoá) và map kết quả trở lại id/`(u,v)` hiện tại.
- Khi state có phần "unknown" hoặc confidence thấp → brain có thể gọi `look` (mục 8) rồi đưa ảnh vào state.

## 5. Hợp đồng Jev qua OpenRouter (Decisions API)

> **Nguồn:** OpenRouter docs — Jev hub / tutorial / Decisions API reference (truy cập 2026-12-28). Jev là **System One decision model**, KHÔNG phải chat model: không trả reasoning/text tự do, không tool-call kiểu chat.

- **Model:** `typesafe/jev-1.16` tại 2026-12-28 (alias mới nhất `~typesafe/jev-latest`; model page: https://openrouter.ai/typesafe/jev-1.16). Input `text+image → output decisions`, context 262,144 tokens. **Pin version** khi cần ngưỡng ổn định; đổi model/version → tune lại ngưỡng confidence.
- **Endpoint:** `POST https://openrouter.ai/api/v1/decisions` (base từ `OPENROUTER_BASE_URL`, mặc định `https://openrouter.ai/api/v1`). Auth: `Authorization: Bearer $OPENROUTER_API_KEY`.
- **Request:** `{ "model": "...", "state": <object/string/array text+image>, "questions": { <tên>: { "type": "choice|noul|score|box", "instructions": "...", "criteria": ... } } }`.
  - `**choice**`: `criteria` là map `{option: mô tả}` → trả `choice`, `probabilities`, `confidence`.
  - `**noul**`: câu hỏi yes/no, `criteria: {true, false}` → trả `noul` (xác suất yes 0..1).
  - `**score**`: `criteria` là mảng có thứ tự → trả `score` (vị trí), `legend`, `probabilities`, `confidence`.
  - `**box**`: `instructions` mô tả mục tiêu trong ảnh (không có `criteria`) → trả `box:{top,bottom,left,right}` là **phân số** theo chiều rộng/cao ảnh (gốc trên-trái) + `confidence`. Cần Jev 1.14+. **Không có "not found"** — luôn trả 4 cạnh; muốn kiểm tra có tồn tại thì hỏi thêm Noul trong cùng request.
- **Nhiều câu hỏi trong 1 request:** trả lời **song song, độc lập** — không thấy câu trả lời của nhau. Cần chuỗi phụ thuộc (A xong mới biết hỏi B) → gửi request sau hoặc chỉ hỏi những câu độc lập.
- **Response:** `{ id, model, provider, answers: {...}, usage: { input_tokens, output_tokens, cost } }`. Output tokens free; billed theo input tokens (giá xem model page); ghi `usage.cost` để theo dõi chi phí.
- **Ảnh:** Jev 1.16 nhận ảnh trong `state` dạng content part (`{type:"image_url", image_url:{url:"data:image/png;base64,..."}}`); là early feature, format/limits có thể đổi. Request có ảnh hoặc text > ~32,000 bytes chạy **long-context mode** (chậm hơn, ít chính xác hơn theo FAQ OpenRouter). **Đã test 2026-12-28:** ảnh 512×512 OK (Box+Noul ~255–379 ms, ~$0.000023/call); ảnh 64×64 bị HTTP 400 `Invalid image dimensions` → crop phải đủ lớn/pad nền.
- **Không có text tự do:** nếu cần trích xuất mô tả/tên tướng/item không nằm trong danh sách option → không thể hỏi Jev kiểu "đây là gì?"; dùng `eye.look` crop + danh sách ứng viên (Choice) hoặc vision/chat model phụ qua OpenRouter (`OPENROUTER_VISION_MODEL`) rồi đưa kết quả vào state/câu hỏi Jev.
- **Ví dụ request (TFT):**

```json
{
  "model": "typesafe/jev-1.16",
  "state": {
    "frame_id": "f-00042",
    "gold": 32, "level": 6, "hp": 88, "stage": "3-2",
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
      "instructions": "Chọn orb cần nhặt (chỉ có ý nghĩa nếu có orb).",
      "criteria": { "orb-1": "Orb id orb-1 tại (u=0.41, v=0.58)." }
    }
  }
}
```

- **Ví dụ response (rút gọn):**

```json
{
  "answers": {
    "has_orb": { "type": "noul", "noul": 0.97 },
    "next_action": {
      "type": "choice", "choice": "pick_orb", "confidence": 0.88,
      "probabilities": { "pick_orb": 0.88, "wait": 0.08, "level_up": 0.04 }
    },
    "orb_target": {
      "type": "choice", "choice": "orb-1", "confidence": 0.94,
      "probabilities": { "orb-1": 0.94 }
    }
  },
  "usage": { "input_tokens": 420, "output_tokens": 12, "cost": 0.00001 }
}
```

- **Luật validate (brain):**
  - Chọn ngưỡng `confidence`/xác suất theo mức độ sai sót (tune trên mẫu); thấp → không thực thi/`wait`.
  - `choice` phải là option hợp lệ; với option là id (vd `orb-1`) phải có trong observation **hiện tại**; brain map id → `(u,v)` rồi mới gọi hand; hand vẫn validate biên/foreground độc lập.
  - Box: đổi phân số sang pixel theo ảnh/region đã gửi, kiểm biên; kết hợp Noul để xử lý "không có mục tiêu".
  - Một hành động mỗi lần quyết định (trừ tool batch như `roll_shop(times)` do hand lo).
  - Không gọi Jev mỗi frame; chỉ khi state đổi/sự kiện/cooldown; timeout + retry giới hạn + circuit breaker; lỗi → không thao tác.
- **Bí mật:** key từ env `OPENROUTER_API_KEY`; không log/in key; `.env` không commit.

## 6. Profile calibration (UI tĩnh)

UI cố định (bench, board, shop, nút reroll/XP, vùng bán, ô đồ) thay đổi theo **tỉ lệ cửa sổ** và **HUD scale** trong game. Lưu thành file JSON theo dấu vân tay bố cục:

```json
{
  "schema": 1,
  "fingerprint": { "game": "tft", "aspect": "16:9", "hud_scale": 100 },
  "elements": {
    "bench": [[0.30, 0.88], ["..."]],
    "board": { "cols": 7, "rows": 4, "cells": [["..."]] },
    "shop": [[0.31, 0.96], ["..."]],
    "reroll_button": [0.61, 0.95],
    "xp_button": [0.68, 0.95],
    "sell_area": [0.50, 0.80],
    "item_bench": [["..."]]
  }
}
```

- Toạ độ trong profile là **chuẩn hoá 0..1** (không phải pixel); số thật do wizard ghi.
- Cùng `aspect` + `hud_scale` thì dùng chung cho mọi độ phân giải (1920×1080, 2560×1440, 1280×720…).
- Khác tỉ lệ (16:9 vs 16:10 vs 21:9) hoặc khác HUD scale → profile riêng.
- Lưu trữ dự kiến: `hand/profiles/<game>-<aspect>-hud<scale>.json`; wizard ghi cả `(u,v)` lẫn pixel để đối chiếu.

## 7. Gesture template (động tác)

Lưu **cách** thao tác để tái sử dụng cho mọi toạ độ:

```json
{
  "schema": 1,
  "name": "drag",
  "speed_px_per_ms": 1.8,
  "steps": 8,
  "hover_ms": 40,
  "hold_before_move_ms": 20,
  "step_pause_ms": 8,
  "settle_ms": 180,
  "key_hold_ms": 35
}
```

- Không lưu thời gian kéo cố định (ms); lúc phát tính `duration_ms = khoảng_cách_pixel / speed_px_per_ms`, kẹp `[min_ms, max_ms]`.
- Các mẫu dự kiến: `click`, `right_click`, `drag`, `press_key`; wizard ghi mẫu từ người dùng thật trong game.

## 8. `look` — ảnh cho Jev/vision on-demand

- **Khi nào:** local CV trả nhãn `unknown`/confidence thấp hoặc cần phân biệt chi tiết (tướng/item lạ, trạng thái rối), hoặc cần Box tìm vị trí. Không dùng cho vòng lặp thường.
- **Ai làm gì:**
  - `eye.look(region)` (region theo toạ độ chuẩn hoá hoặc theo đối tượng id) → cắt ảnh PNG/JPEG từ frame (kèm `frame_id`, `client`, `region_px`, `mime`) — eye **không** gọi mạng.
  - `brain` đưa ảnh vào `state` của Jev Decisions API kèm câu hỏi typed:
    - **Box** — tìm vị trí mục tiêu trong ảnh (trả box phân số + confidence); kèm **Noul** để biết có tồn tại không.
    - **Choice** — chọn trong danh sách ứng viên do brain cung cấp (không hỏi kiểu "đây là gì?" để chờ text).
  - Nếu cần text tự do/mô tả → dùng chat/vision model phụ qua OpenRouter (`OPENROUTER_VISION_MODEL`) rồi đưa kết quả vào state Jev.
    - Đề xuất `deepseek/deepseek-v4.1-flash-1214` (text+image → text, rẻ; là reasoning model — cần `max_tokens` đủ lớn (test 4096) + `reasoning:{effort:"low"}`, nếu không sẽ trả `content:null` do reasoning ăn hết token; test 2026-12-28: ~2.0 s, ~$0.000063/call cho ảnh vuông đỏ).
    - `google/gemini-3.1-flash-lite` (text/image/video/audio → text, ~$0.25/M input, ~$1.50/M output) — vision mạnh/đa phương tiện hơn nhưng đắt hơn; để dành khi cần đọc ảnh khó hoặc video.
    - Không đặt Jev vào `OPENROUTER_VISION_MODEL`: Jev là decision model, không trả text tự do; dùng Jev ở `OPENROUTER_MODEL` với Box/Choice/Noul cho ảnh. Để trống `OPENROUTER_VISION_MODEL` nếu không cần text tự do.
- **Giới hạn:** crop nhỏ, ưu tiên 1 ảnh/lần, có cache; không gửi full screenshot mỗi vòng; ảnh là early feature, long-context chậm/ít chính xác hơn; kết quả phải validate.

## 9. MCP tool surface (hand)

### Tool toạ độ động

| Tool | Input chính | Việc |
|---|---|---|
| `get_geometry` | — | Trả client rect + fingerprint hiện tại |
| `click_at` | `u, v, button?, count?, hold_ms?` | Di chuột tới `(u,v)`, click trái/phải |
| `right_click_at` | `u, v, hold_ms?` | Chuột phải (vd pet đi tới orb) |
| `drag` | `from_u, from_v, to_u, to_v, button?, template?` | Kéo có mốc trung gian |
| `press_key` | `key, hold_ms?` | Bấm phím qua scan code |
| `stop` | — | Dừng khẩn cấp, xóa hàng đợi, nhả phím/chuột |

### Tool ngữ nghĩa (dùng profile UI tĩnh)

| Tool | Input chính | Việc |
|---|---|---|
| `move_champion` | `from, to` (bench index / board cell) | Kéo tướng bench ↔ board |
| `roll_shop` | `times` | Bấm reroll batch (delay giữa các lần) |
| `buy_champion` | `slot` | Mua tướng ô shop |
| `sell_champion` | `from` | Bán tướng |
| `level_up` | `times` | Bấm F / nút XP |
| `equip_item` | `item_slot, target` | Kéo đồ vào tướng |
| `pet_pickup` | `u, v, timeout_ms?` | Chuột phải tới toạ độ orb (brain map từ `orb_id`); kiểm chứng do eye/brain |

Mỗi tool trả tối thiểu: `{ ok, error?, clicked_screen?: [x,y], normalized?: [u,v], client?, duration_ms, frame_checked }`.

## 10. Công nghệ dự kiến

- **Ngôn ngữ/nền tảng:** C# .NET 9, Windows. MCP server stdio/HTTP; wizard calibration console/WinForms.
- **Brain:** OpenRouter **Decisions API** gọi Jev (`POST /api/v1/decisions`), parse answers typed; client testable bằng mock transport; không dùng chat-completions cho Jev.
- **Eye — capture:** `Windows.Graphics.Capture` hoặc DXGI Desktop Duplication cho game; fallback `BitBlt`/`Graphics.CopyFromScreen`.
- **Eye — nhận diện:** giai đoạn đầu template matching / lọc màu–độ sáng / OCR; sau nâng lên ONNX/YOLO nhỏ nếu cần.
- **Hand — input:** `SetCursorPos` + `mouse_event` (nút trái/phải) + `keybd_event`/`SendInput` scan code; **không dùng `mouse_event(MOVE|ABSOLUTE)`**.
- **Dùng chung:** `GameGeometry`, `ProfileStore`, `GestureEngine`.
- **Cấu hình môi trường (`.env`):** copy `.env.example` → `.env` (đã ignore, không commit). Biến chính: `OPENROUTER_API_KEY` (bắt buộc, bí mật), `OPENROUTER_MODEL` (mặc định `typesafe/jev-1.16`; alias `~typesafe/jev-latest`), `OPENROUTER_BASE_URL` (mặc định `https://openrouter.ai/api/v1`), `OPENROUTER_VISION_MODEL` (chat/vision model phụ nếu cần text tự do), `OPENROUTER_HTTP_REFERER`/`OPENROUTER_APP_TITLE` (tuỳ chọn), `LLM_TIMEOUT_MS`/`LLM_MIN_INTERVAL_MS`/`LLM_MAX_RETRIES` (tuỳ chọn). Toạ độ calibration/game config không để trong `.env`.

## 11. Cấu trúc thư mục dự kiến khi có code

```
brain/  — logic thuần + JevClient Decisions API (mock được), test xUnit, không Win32
eye/    — capture + detector local + geometry/crop thuần (test được) + wrapper/CLI/MCP
hand/   — core geometry/profile/gesture (thuần, test xUnit) + MCP/app + wizard
```

Mỗi module giữ bộ tài liệu riêng `AGENTS.md` + `docs/{ARCHITECTURE,FLOW,GOTCHA}.md`.

## 12. An toàn & rủi ro

- **Anti-cheat:** TFT PC có thể chặn hoặc gắn cờ input mô phỏng (Riot Vanguard). Làm bản thử nhỏ trước; chấp nhận rủi ro tài khoản là quyết định của chủ dự án; không bypass.
- **Guard:** kiểm foreground + toạ độ trong client rect + hotkey dừng khẩn cấp + hàng đợi tuần tự + timeout.
- **Sai tham số mắt/Jev → tay làm sai:** confidence threshold cho answer Jev, validate option/id từ observation hiện tại, và vòng kiểm chứng sau hành động.
- **Bí mật & chi phí:** API key trong env, không log; gọi Jev có kiểm soát tần suất/số lượng, theo dõi `usage.cost`, tránh gửi ảnh mỗi frame; Jev 1.16 early image feature/alert changes.
- **Không đọc/ghi bộ nhớ game, không bypass anti-cheat.**
