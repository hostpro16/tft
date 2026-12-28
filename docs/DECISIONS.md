# DECISIONS — Những chỗ quan trọng cần quyết định

> Đánh dấu: ⚠️ = **cần anh ViAn chốt** (em đang dùng mặc định tạm để làm tiếp) · ★★★ = quyết định trong game, ảnh hưởng cả trận.
> Khi anh chốt cái nào thì ghi `✅ [ngày] quyết định` vào dòng đó.

## A. Quyết định kỹ thuật / sản phẩm (đang chờ anh ViAn)

| # | Chỗ cần quyết định | Mặc định em đang làm | Ảnh hưởng |
|---|---|---|---|
| A1 | ⚠️ Nền tảng & hiển thị | **Electron overlay** nổi trên game (Windows), khung ~470px bên phải | Muốn cửa sổ trình duyệt / terminal thì báo |
| A2 | ✅ **Nguồn suy nghĩ** (chốt 2026-12-27) | **OpenRouter ưu tiên** (`deepseek/deepseek-v4.1-flash-1214` ~1.5s/lượt, fallback `google/gemini-3.1-flash-lite`) dùng `OPENROUTER_API_KEY` + credit anh ViAn đã nạp; khi OpenRouter lỗi/hết credit → fallback OpenCode CLI `deploy/deepseek-v4.1-flash-1214`. Đổi model: `TFT_OPENROUTER_MODELS`, `TFT_VISION_MODELS` | Anh ViAn đã chốt dùng OpenRouter + nạp credit (27/12) |
| A3 | ⚠️ Hotkey | `F5` nạp tri thức · `F8` phân tích · `F9` soi lobby · `F6` trận mới · `F7` ẩn/hiện | Có trùng phím anh hay bấm không? |
| A4 | ⚠️ Tên tướng/augment hiển thị | **Tiếng Anh** như MetaTFT; lời khuyên tiếng Việt | Client tiếng Việt có thể ghi tên khác |
| A5 | ⚠️ **Tự soi lobby** | App tự chụp định kỳ (~2.6s/lần, tối đa 5 lần/24s) khi anh **tự bấm qua bàn đối thủ**; app không tự click vào game | Anh có muốn app tự click avatar đối thủ (inject input — rủi ro ToS/ban)? Mặc định: **KHÔNG** |
| A6 | ⚠️ Chốt đội hình | Từ 3-2 tool chốt **1 comp chính** + 2 dự phòng; bị ≥2 người tranh thì tự pivot | Anh muốn chỉ đưa top 3 để tự chọn? |
| A7 | ⚠️ Lưu ảnh chụp | Có lưu ảnh trong `data/sessions/<trận>/` (giữ 10 ảnh mới nhất, tự xoá session > 5 ngày) để debug đọc ảnh | Muốn xoá ngay sau khi phân tích? |
| A8 | ⚠️ Ghi đồng hồ trên màn hình | Có đọc `planningTimeLeftSec` nếu thấy trong ảnh và ghi log để hiệu chỉnh `TIMELINE.md` | Cần đo thêm vài trận để chốt bảng giây/phút |
| A9 | ⚠️ Filter MetaTFT | Đúng ảnh `docs/assets/filter-1.png`: Ranked · patch mới nhất · Last 3 Days · Diamond+ · Top 4 Rate · bỏ Situational | Muốn đổi theo rank thật / 7 ngày / server VN? |
| A10 | ⚠️ Ngôn ngữ overlay | Tiếng Việt (persona "em" – "anh ViAn") | — |
| A11 | ⚠️ Thời điểm bấm nút | Anh hay bấm **đầu trận** (stage 1/2-1): lúc đó tool lo tempo + augment #1, **chưa** tự soi lobby (không cần). Từ 2-2 trở đi mới auto-soi | Nếu anh muốn auto-soi cả ở 2-1 thì báo |
| A12 | ⚠️ Nút "Nạp tri thức" trước khi chơi | Có, F5/bấm nút → sync lại toàn bộ KB → báo **có gì mới** → hiện **READY** mới vào trận | Nếu KB cũ > 1 giờ, pill hiện "READY (cũ)" nhắc nạp lại |

## B. Quyết định trong game — ★★★ (tool PHẢI trả lời đúng ở các mốc này)

| Mốc | Giờ ~ | Quyết định | Vì sao cả trận |
|---|---|---|---|
| **2-1 · Augment #1** | ~4:00 | Chọn 1 trong 3 augment | **Quyết định cả trận**: không hoàn tác; định hình hướng chơi (econ / tempo / trait / carry). Rarity quyết định "chốt sớm hay linh hoạt" |
| **3-2 · Augment #2** | ~12:00 | Chọn augment commit + chốt hướng | Cơ hội cuối để đổi hướng; lvl 6 |
| **4-1** | ~18:00 | Lên cấp hay roll? Bao nhiêu vàng? | Stage quyết định; hết vàng là hết cơ hội sửa |
| **4-2 · Augment #3** | ~19:00 | Augment power spike ngay | Không còn thời gian cho augment "chờ 10 vòng" |
| Scout trước khi chốt | 2-2, 3-2, 4-1, 4-2, 5-1 | Tránh comp bị tranh | 8 người dùng chung pool tướng |

> Chi tiết từng mốc, giờ ước tính, lịch vòng Set 19: `TIMELINE.md`. Luồng tool: `FLOW.md`.

## C. Đã chốt

- ✅ 2026-12-25 (đổi hướng, anh ViAn xác nhận): **Auto-play toàn phần** — tool được phép inject chuột/phím vào game để tự chơi hết một ván, dùng **koffi FFI + SendInput/user32.dll**, có nút Dừng khẩn cấp (F10 / nút Dừng). Anh ViAn đã được cảnh báo rủi ro ToS/ban của Riot và chấp nhận. Vẫn không đọc bộ nhớ game, không sửa file game.
- ✅ 2026-12-25: **Log cực kỳ chi tiết** mọi bước auto-play (`data/logs/app.log` + `data/sessions/<trận>/actions.jsonl`) để debug.
- ~~2026-12-25: Tool là quân sư, không tự chơi / không inject chuột phím.~~ (đã thay bằng quyết định auto-play ở trên)
- ✅ 2026-12-25: Data từ API công khai MetaTFT, filter theo ảnh `1.png`.
- ✅ 2026-12-25: **Timeline giây/phút là gốc** của logic quân sư.
- ✅ 2026-12-25: `AGENTS.md` làm chỉ mục, kiến thức ghi vào `docs/`.
- ✅ 2026-12-25: **OpenCode là nguồn suy nghĩ** (đọc ảnh + viết lời khuyên), không dùng API key.
- ✅ 2026-12-25: Quy trình: **Nạp tri thức → READY → vào trận → bấm Phân tích**; tool tự đọc vòng, tự biết cần lưu ý gì, tự quyết & tự soi lobby nếu cần rồi mới tư vấn.
- ✅ 2026-12-25: **Ghi lịch sử từng ván (#1, #2…)** (`data/history/INDEX.md`, `match.json`, `events.jsonl`, `actions.jsonl`) + **bài học tích luỹ** (`LESSONS.md`, `lessons.jsonl`); agent phiên sau đọc để ván sau ít lỗi hơn.
- ✅ 2026-12-25: **Setup ván mới bằng 1 lệnh** (`npm run match:new` / `scripts/setup-match.mjs` + marker `data/next-match.json`); app đang mở tự nhận không cần restart. Trigger với agent: "setup ván mới đi, tôi chuẩn bị vào trận này".
- ✅ 2026-12-25: **Chống đầy ảnh vô hạn**: media GC mặc định 300 ảnh / 200MB / 7 ngày (env `TFT_MEDIA_MAX_FILES`, `TFT_MEDIA_MAX_MB`, `TFT_MEDIA_MAX_AGE_DAYS`); mỗi session giữ 10 ảnh mới nhất; history giữ tối đa 100 ván.
- ✅ 2026-12-25: **Overlay nhỏ gọn**: mặc định 340px, tự thu ~300×126px khi auto-play, nút ▾ mở rộng; nút thủ công gom vào mục "Thủ công" ẩn.
- ✅ 2026-12-25: **Điều khiển chuẩn**: regex tên game phân biệt hoa/thường (bỏ overlay `TFT Quân Sư` & `tft - File Explorer`), bỏ qua cửa sổ minimize, quy đổi toạ độ model theo rect cửa sổ game thật, ưu tiên toạ độ augment đã canh, verifyAction dừng sau 4 hành động vô hiệu liên tiếp.
- ✅ 2026-12-25: **Debug bằng log là bắt buộc**: agent đọc `docs/DEBUG.md` trước khi sửa; log `app.log` + `actions.jsonl` + ảnh `auto-*.jpg`; chạy thật > test giả (`TFT_AUTOPLAY_DRY=1` để thử không click).
- ✅ 2026-12-25: **Tiết kiệm token**: không gọi vision liên tục — giãn nhịp theo màn hình (`smartDelayMs`: combat 6000ms, carousel 2500ms, other 3500ms, planning theo `timeLeftSec`), bỏ qua gọi AI nếu ảnh hash không đổi ở màn thụ động; env `TFT_AUTO_COMBAT_WAIT_MS`, `TFT_AUTO_CAROUSEL_WAIT_MS`, `TFT_AUTO_OTHER_WAIT_MS`.
- ✅ 2026-12-25: **Git**: `origin` = https://github.com/hostpro16/tft.git, branch `main`; commit + push sau mỗi thay đổi code/docs; `.gitignore` loại log/session/history/secret.


## D. Quyết định sau phân tích Ván #2 (2026-12-25)

- ✅ **Đồ trên cột trái phải phát hiện bằng pixel**, không tin tuyệt đối vision (vision trả `items: []` 61/70 lần dù có 5–9 món). `src/item-detect.mjs` + bù placeholder "?" vào `state.items`.
- ✅ **Ghép đồ trước, lắp sau**: 2 component → `combine` (kéo ô đồ trên → dưới; toạ độ `itemSlots` đã đo lại bước ~49); đồ hoàn chỉnh → `equipLocated` / `equip`.
- ✅ **Orb guard**: orb cùng ô 40/1000 click 3 lần không giảm → bỏ qua 60s (tránh linh thú chạy theo orb ảo/trang trí).
- ✅ **Augment**: khớp VN↔EN qua KB `nameVi` + token overlap; fallback chọn thẻ #1 khi không khớp; chờ 2.5s + skip AI nếu ảnh không đổi.
- ✅ **Carousel**: prompt phân biệt rõ; click `locateCarouselPick` được lặp lại mỗi vòng nếu chưa nhặt được (không tính vào failedStreak).
- ✅ **Bố cục**: `itemSlots` (x=15, y=271+49i) và `benchSlots` (x=224+60i) đo lại từ ảnh 1280×700 thật. Board hex & ưu tiên ô trống: TODO.


## E. Đổi model vision OpenRouter (2026-12-25 20:10)

- ✅ **OpenRouter mặc định: `deepseek/deepseek-v4.1-flash-1214`**, fallback `google/gemini-3.1-flash-lite`. Lý do: rẻ hơn (~$0.0003/lần), đọc cột đồ tiếng Việt tốt (test ảnh thật: đủ 9 món, lv/vàng/máu/board/bench đúng), ~1.5–4.6s.
- ✅ **Tắt reasoning khi gọi OpenRouter** (`reasoning: { enabled: false }` trong `openrouter.mjs`, env `TFT_OPENROUTER_REASONING=1` để bật lại) — vì model reasoning tiêu hết `max_tokens` vào phần suy nghĩ ẩn → `content` rỗng. Đã test cả deepseek lẫn gemini đều nhận tham số này (200 OK).
- ⚠️ OpenCode CLI free/deploy hiện không ổn định (timeout 30s / 429 free limit) → chỉ là fallback; `GEMINI_API_KEY` cũ 403. OpenRouter key vẫn gọi được paid model (test 200).
- ✅ **2026-12-27:** anh ViAn nạp credit OpenRouter → khôi phục OpenRouter làm đường chính (thử bỏ hẳn rồi quay lại theo yêu cầu). Test ảnh 3-5: `deepseek/deepseek-v4.1-flash-1214` **1.45s · $0.00020148/lượt** · parse đúng round/level/gold/hp/shop/board. Prompt parse rút còn **992 ký tự** (prompt ~3.4k làm model chậm/timeout >25s). Circuit breaker 402 nghỉ **60s** rồi tự thử lại. OpenCode CLI deploy timeout 45s, timeout cooldown 20s, mọi model cooldown vẫn thử lại model chính.


## F. Chốt đội hình sớm + triển khai sớm (2026-12-25)

- **Chốt comp từ 2-2** (trước đây 3-2/4-1) trong `advisor.mjs` để auto mua đúng tướng comp, ghép/lắp đồ cho carry, xếp vị trí ngay từ đầu; trước stage 4 vẫn cho phép **đổi hướng sớm** nếu comp khác khớp hơn ≥ 0.15 điểm (và pivot khi bị ≥2 người tranh).
- **Ghép đồ theo hướng dẫn comp**: chọn cặp component tạo ra món trong `unitItems` top của carry (vd Infinity Edge = B.F. Sword + Sparring Gloves; Guinsoo = Cung Gỗ + Gậy Quá Khổ; Shojin = Tear + B.F. Sword).
- **Lắp đồ đúng người**: đồ tank (Gargoyle, Warmog, Crownguard...) ưu tiên Braum/Swain theo `unitItems`, đồ carry ưu tiên Draven/Kai'Sa.
- **Giữ máu**: auto-refocus TFT khi mất foreground (không đứng im), lấp đầy sân sớm khi stage ≤ 3, mua cặp/tank trước khi đặt tướng, roll lvl 7 tìm 2★ không chờ 50 vàng.
- Test: 99/99 pass.

## G. 2 chế độ — Tự chơi & Học chơi + vòng playbook (2026-12-25)

- Overlay chỉ 2 nút chính: **▶ Tự chơi (F10)** và **🎓 Học chơi (F4)**; nút phụ chỉ còn phím tắt (F5/F8/F9/F6).
- Học chơi = recorder thuần, **không gửi input** (`autoAct` throw khi `learnActive`). Polling chuột/phím 25ms (`GetAsyncKeyState` + `GetCursorPos`; **không ghi wheel** bản 1 — `summary.wheel="not-recorded-v1"`); toạ độ ghi pixel thật + chuẩn hoá 0–1000 theo rect cửa sổ TFT. Chỉ ghi khi TFT foreground.
- Dữ liệu học ở **`data/history/<id>/learn/`** (không phải data/sessions) để không bị `pruneOldSessions(5 ngày)`/`runMediaGc` xoá. Ảnh: trần 300/ván, giữ ảnh 10 ván học gần nhất (`pruneLearnShots` ở stop + startup + setup-match). `TFT_LEARN_VISION=0` = tắt hẳn vision (chỉ ảnh+input, dừng thủ công).
- Phân tích sau trận: `scripts/analyze-learn.mjs <sessionId> [--placement N]` + `history.mjs result`. Chỉ ván top 4+ (ưu tiên top 1–2) mới ghi playbook; top thấp → lesson lỗi.
- Playbook: `data/playbook/index.json` + `PLAYBOOK.md` (seed từ Ván #3, comp Trickshot 431022). `src/playbook.mjs` validate + cache theo mtime; patch khác KB → bỏ qua. Auto tiêu thụ: mốc lên cấp (`levelRounds`), luật roll (`roll.level/fromRound/floorGold`), `itemOrder` cho ghép/lắp đồ, `augments` +0.08 điểm trong `scoreAugments`.

## F. Bỏ auto-play + Học chơi → quân sư thuần logic (2026-12-27)

- ✅ [2026-12-27, anh ViAn chốt] **Xoá hẳn chế độ ▶ Tự chơi (F10) và 🎓 Học chơi (F4)**; app chỉ còn quân sư: chụp ảnh theo yêu cầu (F8/F9) → AI đọc trận → engine logic gợi ý. Lý do: thao tác inject chuột/phím + đọc UI nhỏ bằng vision quá thiếu ổn định, dễ kẹt/bán nhầm tướng.
- ✅ **Không ghi log bàn phím/chuột**, không inject input, bỏ koffi và input-win/ction-safety/utoplay-*/learn-*/game-layout/item-detect. Chỉ lưu **ảnh thuần** (data/sessions/<trận>/).
- ✅ **Tiết kiệm token:** không polling nền; chỉ gọi vision khi bấm F8/F9; ảnh trùng (sha1) → dùng lại kết quả, bỏ qua vision; không tự soi lobby (bấm F9 thủ công); tắt narrative LLM (engine advice đủ); TFT_OPENROUTER_MAX_TOKENS mặc định 800.
- ✅ **Chụp ảnh đúng thời điểm quan trọng:** user bấm F8 lúc planning (shop+vàng+đồng hồ) / augment / carousel / sau roll; F9 khi mở bàn đối thủ. Overlay hướng dẫn trực tiếp.

## G. Chuyển toàn bộ project sang C# .NET 11 (2026-12-28)

- ✅ [2026-12-28, anh ViAn chốt] Toàn bộ app chuyển sang **C# / .NET 11 (WinForms)**: solution `TftAdvisor.slnx` gồm `TftAdvisor.Core`, `TftAdvisor.App` (overlay WinForms), `TftAdvisor.Cli`, `TftHand.Mcp`, `TftAdvisor.Tests` (test console không NuGet).
- ✅ Hand viết lại C# (P/Invoke `user32.dll`: `SetCursorPos`/`mouse_event`/`keybd_event`/`GetClientRect`/`ClientToScreen`/`EnumWindows`/`RegisterHotKey`), không còn koffi/Electron. Jev Decisions API client + MCP stdio server cũng bằng C#.
- ✅ Giữ nguyên contract/hành vi: toạ độ `(u,v)` client-area, guard, profile calibration, log `data/logs/hand-flow.jsonl` 500 dòng, cache ảnh SHA1, max_tokens 800, không narrative LLM.
- Node/Electron cũ giữ tạm làm tham chiếu, không còn là bản chính thức. Chi tiết `docs/CSHARP.md`.
