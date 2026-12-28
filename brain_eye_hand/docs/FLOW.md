# FLOW — brain_eye_hand

> Luồng xương sống và các luồng chính của toàn dự án — **living document**: phát hiện mới phải cập nhật ngay. Cập nhật lần cuối: 2026-12-28 (Jev = decision model / Decisions API, câu hỏi typed Choice/Noul/Score/Box; look ảnh on-demand).

## 1. Luồng xương sống (backbone)

```
        ┌─────────────────────────────────────────────────────────────┐
        │                        Game window                          │
        │                  (borderless windowed)                      │
        └───────────────┬───────────────────────────────▲─────────────┘
                        │ capture client area           │ input Win32
                        ▼                               │
   ┌────────────────────────────────┐                   │
   │ EYE (local, không mạng)        │                   │
   │ capture → CV/template/OCR      │                   │
   │ → Observation JSON (id,u,v,conf,frame)              │
   └───────────────┬────────────────┘                   │
                   │ JSON                               │
                   ▼                                    │
   ┌────────────────────────────────┐                   │
   │ BRAIN                          │                   │
   │ state from observation         │                   │
   │ dựng questions typed (Choice/Noul/Score/Box)       │
   │ gọi Jev Decisions API qua OpenRouter (theo sự kiện, không mỗi frame)
   │ → answers typed + probabilities/confidence + usage.cost
   │ validate ngưỡng + option/id                       │
   │ map option/id → (u,v) từ observation hiện tại      │
   └───────────────┬────────────────┘                   │
                   │ MCP tool call (u,v hoặc semantic)  │
                   ▼                                    │
   ┌────────────────────────────────┐                   │
   │ HAND (MCP + Win32)             │───────────────────┘
   │ validate → profile → gesture → input → result      │
   └────────────────────────────────┘
                   │
                   └─→ verify: chờ settle → eye quét lại → brain xác nhận/retry
```

**Nhịp chạy:**
- **Vòng local nhanh (5–10 fps):** eye chụp + CV local → Observation JSON; brain cập nhật state. **Không gọi Jev mỗi frame.**
- **Vòng quyết định (event-driven):** khi có sự kiện/thay đổi state/cooldown (vd orb mới, shop đổi, bắt đầu phase chuẩn bị) → brain gửi `state` + `questions` typed tới Jev qua OpenRouter Decisions API → nhận `answers` typed + probabilities/confidence.
- **Vòng thực thi + kiểm chứng:** brain validate answer (choice/box/noul/score + confidence + option/id hợp lệ trong observation **hiện tại**) → map option/id → `(u,v)` hoặc tham số ngữ nghĩa → gọi hand → chờ `settle_ms`/animation → eye quét lại → brain xác nhận thành công/thất bại → retry có giới hạn hoặc cập nhật state.
- **Chỉ 1 hành động tại 1 thời điểm** (hàng đợi tuần tự của hand); có cooldown; hotkey dừng khẩn cấp dừng cả brain + hand.
- **Jev không bịa pixel:** Jev chỉ chọn trong option/criteria brain đưa ra (hoặc trả Box/Score/Noul); brain đối chiếu option/id với observation mới nhất rồi mới đưa toạ độ cho hand.
- **Jev lỗi/timeout/low confidence → không thao tác (fail-safe)**, log, thử lại có giới hạn/circuit breaker.

## 2. Calibration (một lần cho mỗi tỉ lệ/HUD scale)

Mục tiêu: ghi lại toạ độ chuẩn hoá của UI tĩnh + mẫu cử chỉ từ người dùng thật.

1. Người dùng mở game (borderless windowed), chạy wizard calibration của `hand`.
2. Wizard đọc cửa sổ game: `client rect` (pixel vật lý) + fingerprint `(aspect, hud_scale)`.
3. Nếu đã có profile khớp fingerprint → hỏi ghi đè hay dùng lại.
4. Wizard hiện danh sách mục tiêu theo thứ tự, vd:
   - "Click vào ô Bench 1" … "Bench 9"
   - "Click vào tâm từng ô Board (7×4)"
   - "Click vào từng ô Shop (5 ô)"
   - "Click nút Reroll", "Click nút XP", "Click vùng bán"
   - "Click từng ô đồ (item bench)"
5. Mỗi lần người dùng click: ghi `(px, py)` trên màn hình + `(u, v)` chuẩn hoá; xác nhận bằng tiếng/overlay; có nút Bỏ qua / Làm lại.
6. Phần gesture: người dùng làm mẫu thật một lần mỗi loại:
   - kéo 1 tướng bench → board (mẫu `drag`)
   - click 1 lần (mẫu `click`), chuột phải 1 lần (mẫu `right_click`), bấm phím F (mẫu `press_key`)
   Wizard ghi: hover delay, thời gian giữ chuột, các mốc di chuyển + khoảng nghỉ, thời gian chờ sau thả, thời gian giữ phím; quy ra `speed_px_per_ms`.
7. Lưu profile JSON; chạy self-test (mục 3). Có thể xuất/nhập file để chép sang máy khác cùng tỉ lệ/HUD scale.

## 3. Self-test khớp toạ độ tay–mắt

1. Hand đọc client rect hiện tại của game.
2. Hand di chuyển chuột (không click) tới 3 điểm thử: tâm client + 2 điểm gần góc (vd 10%, 10% và 90%, 90%).
3. Mắt chụp màn hình, tìm con trỏ (hoặc dấu test) và trả toạ độ chuẩn hoá quan sát được.
4. So sánh với `(u,v)` tay nhắm tới:
   - lệch ≤ 1–2 px → pass;
   - lệch đều cố định → ghi nhận offset hiệu chỉnh (hoặc cảnh báo DPI);
   - lệch nhiều/không tìm thấy con trỏ → báo lỗi (kiểm DPI awareness, fullscreen exclusive, nguồn capture có cursor không…).

## 4. Thao tác tĩnh (vd xoay tướng bench 2 → board (3,1))

1. Brain (hoặc người test) gọi `move_champion(from="bench:2", to="board:3,1")`.
2. Hand kiểm tra: foreground đúng game; profile khớp fingerprint; chỉ số hợp lệ; client size khớp frame (nếu có).
3. Hand tra profile ra `(u1,v1)` và `(u2,v2)` → đổi ra pixel màn hình bằng `client rect`.
4. Phát gesture `drag`: `SetCursorPos` tới nguồn → chờ `hover_ms` → giữ chuột trái → di chuyển qua `steps` mốc trung gian → thả ở đích → chờ `settle_ms`.
5. Trả `{ ok, clicked_screen, normalized, duration_ms }`; nếu lỗi giữa chừng → nhả chuột an toàn, trả lỗi.

## 5. Mục tiêu động + Jev (vd orb rơi ngẫu nhiên, pet nhặt đồ)

1. **Eye** chụp client area → phát hiện orb → Observation JSON: `{ id:"orb-1", label:"orb", u, v, confidence:0.93, frame_id, client, captured_at_ms }`.
2. **Brain** kiểm `confidence ≥ ngưỡng`; nếu cần quyết định → dựng state JSON + câu hỏi typed:
   - `has_orb` (Noul): có orb nào không.
   - `next_action` (Choice): `pick_orb` / `level_up` / `roll_shop` / `move_champion` / `wait`.
   - `orb_target` (Choice): các option là id orb thật trong state (vd `orb-1`).
   (Các câu hỏi trong cùng request độc lập — không phụ thuộc câu trả lời của nhau.)
3. **Jev** (`POST {OPENROUTER_BASE_URL}/decisions`, model `typesafe/jev-1.16`) trả `answers`:
   - `has_orb.noul` (0..1), `next_action.choice` + `confidence`/`probabilities`, `orb_target.choice` + `confidence`; kèm `usage.cost`.
4. **Brain** validate:
   - `has_orb.noul`/`next_action.confidence` ≥ ngưỡng; `choice` phải nằm trong option;
   - `orb_target.choice` là id orb đang có trong observation **hiện tại** (kiểm `frame_id`/tuổi frame/client);
   - map `orb-1` → `(u,v)` → gọi `hand.pet_pickup(u, v, timeout_ms)`.
5. **Hand** kiểm client size hiện tại khớp frame, toạ độ trong `[0,1]`/client rect, game foreground → `SetCursorPos` → chuột phải (hold theo template) → trả kết quả kèm pixel thật đã click.
6. **Vòng kiểm chứng:** chờ 150–400 ms → eye quét lại:
   - orb biến mất / đã vào túi → thành công, cập nhật state;
   - orb vẫn còn → lần quyết định sau Jev có thể chọn `pick_orb`/`orb-1` lần nữa (giới hạn retry, vd 3 lần) → hết timeout thì log + bỏ qua;
   - nếu orb ngoài khung hình (camera mở) → brain điều khiển camera rồi quét lại.
7. Nếu local CV trả nhãn lạ/không chắc (vd item lạ) → brain có thể gọi `look` (mục 6) rồi hỏi Jev tiếp (Choice/Box/Noul) hoặc vision model phụ.

## 6. `look` — ảnh on-demand cho Jev/vision

Chỉ dùng khi local CV không đủ chắc; **không** gửi ảnh mỗi vòng.

1. **Trigger:** detection `unknown`, confidence thấp, hoặc cần Box tìm vị trí chi tiết.
2. **Eye** `look(region)`: cắt crop PNG/JPEG từ frame gần nhất theo vùng chuẩn hoá hoặc theo đối tượng id → trả `{image (PNG/JPEG), frame_id, client, region_px, mime}`. Eye **không** gọi mạng.
3. **Brain** gửi crop tới OpenRouter:
   - **Jev Decisions API:** đưa ảnh vào `state` (content part `image_url` dạng data URL) + câu hỏi typed:
     - **Box**: `instructions` mô tả mục tiêu → trả `box{top,bottom,left,right}` là phân số theo kích thước ảnh + confidence. Nhớ **Box không có "not found"** → hỏi thêm **Noul** "mục tiêu có trong ảnh không?" trong cùng request.
     - **Choice**: chọn trong danh sách ứng viên do brain cung cấp (vd các tướng/item biết trước); **không** hỏi kiểu "đây là gì?" để chờ text vì Jev không trả text tự do.
   - **Vision/chat model phụ** (`OPENROUTER_VISION_MODEL`) nếu cần mô tả/text tự do.
4. Brain đổi Box (phân số) → toạ độ chuẩn hoá trong region/frame gốc; kiểm biên; cache kết quả theo `(frame_id, id/region)`; kết quả vẫn phải validate như mọi dữ liệu khác.
5. Giới hạn: crop nhỏ nhưng phải đủ kích thước tối thiểu (test 2026-12-28: 64×64 bị Jev trả HTTP 400 `Invalid image dimensions`; 512×512 OK → pad/crop rộng hơn nếu quá nhỏ), 1 ảnh/lần, cache, timeout; ảnh/request > ~32KB text → long-context mode chậm/ít chính xác hơn; không gửi full screenshot mỗi vòng. DeepSeek vision fallback là reasoning model: cần `max_tokens` lớn (test 4096) + `reasoning:{effort:"low"}`.

## 7. Vòng lặp brain chi tiết

```
loop:
  obs = eye.capture_and_detect()           # JSON local, 5–10 fps
  if obs lỗi/không mới: chờ ngắn, lặp
  state = update_state(state, obs)

  if should_ask_jev(state):                # sự kiện / state đổi / cooldown
      if cần xem chi tiết: crop = eye.look(region) → thêm ảnh vào state/questions (Box/Choice/Noul) hoặc vision model phụ
      req = build_decision_request(state)   # model + state + questions typed (Choice/Noul/Score/Box)
      resp = openrouter_decisions(req)      # timeout, retry giới hạn; lỗi → không thực thi
      if resp invalid/low confidence: log, xử lý lỗi, không thực thi
      else:
          action = validate_and_map(resp.answers, obs)   # option/id có trong obs hiện tại → (u,v)/semantic args
          if action: result = hand.call(action)
          log usage.cost
  # verify sau hành động:
  chờ settle_ms/animation → obs mới → xác nhận kỳ vọng → retry (giới hạn) hoặc cập nhật state
  chờ nhịp ngắn (100–200 ms) → lặp
```

- Chỉ 1 hành động thực thi tại một thời điểm (hàng đợi tuần tự của hand).
- Cooldown giữa các hành động cùng loại; giới hạn số lần gọi Jev/phút để kiểm soát chi phí.
- Hotkey dừng khẩn cấp → brain dừng vòng lặp, gọi `hand.stop()`, không gọi action mới.

## 8. Xử lý lỗi & mã lỗi gợi ý

| Tình huống | Hành vi |
|---|---|
| Game không foreground | Hand từ chối, không bấm, trả `window_not_foreground` |
| Client size khác frame mắt | Hand từ chối, trả `stale_frame`, yêu cầu eye quét lại |
| Toạ độ ngoài `[0,1]` / ngoài client | Hand từ chối, trả `target_out_of_bounds` |
| Không có profile khớp fingerprint | Hand từ chối, trả `profile_not_found`, gợi ý chạy calibration |
| Confidence mắt dưới ngưỡng | Brain không gọi hand; eye trả/đánh dấu `low_confidence` |
| Chụp màn hình đen (fullscreen exclusive) | Eye trả `capture_black`; nhắc chuyển borderless |
| Hết retry/timeout khi nhặt đồ | Trả `timeout`, log frame_id + toạ độ đã click |
| Dừng khẩn cấp | Hủy hành động hiện tại an toàn, trả `emergency_stop` |
| Jev timeout/mất mạng | Không thực thi (`llm_error`), log, chờ state/sự kiện sau; circuit breaker nếu lỗi liên tục |
| Jev trả answer thiếu/sai schema | Không thực thi (`llm_invalid_output`), log, thử lại 1 lần nếu hợp lý |
| Jev chọn option/id không hợp lệ (không có trong observation hiện tại) | Không thực thi (`unknown_target`/`llm_invalid_choice`), yêu cầu quan sát mới |
| Jev confidence thấp hơn ngưỡng | Coi như `wait`, không thao tác, log; có thể hỏi lại sau khi state đổi |
| Observation cũ sau khi chờ Jev | Brain kiểm tuổi/frame_id, quét lại rồi mới map option/id → toạ độ; hand kiểm `stale_frame` lần nữa |
| Box trả 4 cạnh dù không có mục tiêu | Hỏi kèm Noul để xác nhận tồn tại; không dùng Box một mình để kết luận có mục tiêu |
| Ảnh `look` lỗi/không hỗ trợ | Bỏ qua ảnh, tiếp tục với JSON hoặc vision model fallback; log `look_failed` |

## 9. Thứ tự test giai đoạn đầu

0. **Spike OpenRouter + Jev Decisions API:** gửi `state` giả + câu hỏi Choice/Noul/Score tới `typesafe/jev-1.16`; kiểm format `answers`, confidence, `usage.cost`, latency; thử Box với ảnh crop; ghi kết quả vào GOTCHA (không ghi key).
1. `hand` MCP: `get_geometry`, `click_at`, `right_click_at`; gọi thử bằng MCP client/CLI.
2. `eye`: self-test cursor → JSON; detector orb đầu tiên.
3. Ghi–phát lại 1 thao tác kéo tướng trong game thật (calibration wizard).
4. Brain loop với mock Jev client (không cần mạng) → sau đó nối OpenRouter/Jev thật.
5. Eye phát hiện orb → Jev chọn `pick_orb`/`orb-1` → hand click → eye xác nhận orb mất.
6. Bật `look` ảnh on-demand (Box/Choice/Noul) cho tình huống nhận diện local không chắc.

## 10. Logging bắt buộc trên toàn luồng

- **Mọi bước S0–S13 ở trên + mọi function quan trọng đều phải ghi log** theo schema và checklist bắt buộc trong [`LOGGING.md`](LOGGING.md); file chung `%LOCALAPPDATA%\brain_eye_hand\logs\flow.jsonl` chỉ giữ **500 dòng cuối** (lock + trim khi mỗi lần ghi).
- Mỗi bước flow ghi `trace_id`/`seq`/`module`/`event`/`phase`/`frame_id`/`action_id`/`latency_ms` + dữ liệu vào-ra đủ để đọc là biết lỗi ở đâu; lỗi có `error{code,message,stage,retryable,details}`.
- Không log API key/header/base64 ảnh/từng pixel chuột; event mới phải thêm vào `docs/LOGGING.md` + `<module>/docs/LOGGING.md` ngay.
- Thứ tự test giai đoạn đầu bổ sung: test logger (trim 500 dòng, lock đa tiến trình, redaction) trước khi ráp các tầng.
