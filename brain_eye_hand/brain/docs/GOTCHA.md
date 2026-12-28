# GOTCHA — brain

> Bẫy của tầng quyết định. Thêm mục mới `Gxx` (không tái dùng số cũ trong file này) **ngay lập tức** (living document). Cập nhật lần cuối: 2026-12-28.

Độ tin cậy: `✅` đã kiểm chứng · `🔶` suy luận/kinh nghiệm · `❓` chưa xác minh.

---

### G01 — Mắt truyền sai tham số thì tay làm sai theo
- **Triệu chứng:** hành động thực thi đúng kỹ thuật nhưng kéo nhầm tướng/click nhầm chỗ.
- **Nguyên nhân:** detection sai (false positive, toạ độ lệch) hoặc tham số ngữ nghĩa sai (bench 2 vs bench 4).
- **Xử lý:** kiểm `confidence`, validate chỉ số, và verify sau hành động bằng eye (orb mất chưa, ô đích có tướng chưa). 🔶

### G02 — Dùng frame quá cũ để quyết định
- **Triệu chứng:** click vào chỗ orb đã bị nhặt/đã di chuyển.
- **Nguyên nhân:** observation cũ (độ trễ xử lý, game đã thay đổi) hoặc `frame_id` không đổi.
- **Xử lý:** giới hạn tuổi frame tối đa; hand kiểm `client` size; bắt buộc observation mới sau hành động để verify. 🔶

### G03 — Gọi hành động liên tục không cooldown
- **Triệu chứng:** spam click/kéo, game bỏ qua, rối trạng thái, log ngập.
- **Nguyên nhân:** vòng lặp chạy nhanh hơn thời gian game xử lý animation.
- **Xử lý:** 1 hành động chờ xong mới làm tiếp; cooldown theo loại; retry có giới hạn; chờ animation/verify trước khi quyết lại.

### G04 — Hardcode toạ độ hoặc luật TFT vào lõi
- **Triệu chứng:** đổi độ phân giải/HUD scale/game khác là vỡ; khó test.
- **Nguyên nhân:** đưa pixel/đặc thù game vào logic thay vì dùng toạ độ chuẩn hoá + adapter.
- **Xử lý:** lõi chỉ biết observation chuẩn hoá + tên tool; đặc thù game nằm trong adapter/profile.

### G05 — Giả định hành động luôn thành công
- **Triệu chứng:** chuỗi tiếp tục dù bước trước thất bại (vd chưa mua được tướng đã xoay tướng).
- **Nguyên nhân:** không kiểm `result.ok` và không verify state sau hành động.
- **Xử lý:** mọi action đều có kết quả + kỳ vọng verify; thất bại thì retry/bỏ qua/dừng chuỗi rõ ràng.

### G06 — Test logic bằng dữ liệu thật phụ thuộc game
- **Triệu chứng:** test chậm, flaky, không chạy được khi không mở game.
- **Nguyên nhân:** trộn logic quyết định với I/O mắt/tay.
- **Xử lý:** logic thuần nhận observation giả + JevClient giả (mock)/hand giả; test xUnit không cần game/GUI/mạng.

### G07 — Vòng lặp không dừng khi người dùng bấm dừng khẩn cấp
- **Triệu chứng:** dừng khẩn cấp nhưng brain vẫn gọi action kế tiếp.
- **Nguyên nhân:** cờ dừng chỉ nằm ở hand, brain không kiểm.
- **Xử lý:** brain kiểm cờ dừng mỗi vòng lặp; khi dừng thì không gọi action mới, gọi hand.stop() và thoát sạch.

### G08 — Dùng Jev kiểu chat / chờ JSON tool-call tự do
- **Triệu chứng:** gửi system prompt + tool schema kiểu chat hoặc chờ text giải thích/`{tool,args}` → sai/không dùng được.
- **Nguyên nhân:** Jev là **decision model** (System One), không sinh text tự do/reasoning/tool-call; nó nhận `state` + `questions` typed (Choice/Noul/Score/Box) và trả `answers` typed + probabilities/confidence.
- **Xử lý:** QuestionBuilder tạo câu hỏi đóng với option/criteria từ state thật; code branch trực tiếp trên `choice`/`box`/`score`/`noul`/`confidence`. Cần text tự do → chat/vision model khác. ✅ (nguồn: OpenRouter Jev docs, 2026-12-28)

### G09 — Jev trả confidence thấp hoặc option/id tự bịa
- **Triệu chứng:** hand kéo/click sai chỗ dù answer đúng format.
- **Nguyên nhân:** option/criteria mơ hồ; option là id không có trong observation hiện tại; chưa đặt ngưỡng confidence.
- **Xử lý:** option lấy từ state thật; validate choice ∈ options + id ∈ observation hiện tại; ngưỡng confidence theo mức nguy hiểm của sai sót; thấp → không thực thi; map option/id → `(u,v)` ở brain; hand validate lần nữa. 🔶

### G10 — Gọi Jev mỗi frame / gửi ảnh/state lớn → chậm, tốn tiền
- **Triệu chứng:** chi phí OpenRouter tăng nhanh, latency cao, trả lời kém ổn định.
- **Nguyên nhân:** gọi Decisions API mỗi frame; full screenshot; text > ~32KB hoặc có ảnh → long-context mode chậm/ít chính xác hơn; output free nhưng input tokens bị tính tiền.
- **Xử lý:** JSON-first local loop 5–10 fps; gọi Jev khi state đổi/sự kiện/cooldown; giới hạn calls/phút; batch tool (`roll_shop(times)`) để giảm round-trip; ảnh chỉ `look` on-demand + cache; log `usage.cost`. 🔶

### G11 — API key OpenRouter bị lộ trong log/commit
- **Triệu chứng:** key xuất hiện trong log request/response, file `.env` bị commit, URL lỗi.
- **Nguyên nhân:** in nguyên header/request khi debug; thiếu `.gitignore`.
- **Xử lý:** key chỉ từ env `OPENROUTER_API_KEY`; redact header khi log; `.env` đã ignore, chỉ commit `.env.example` không chứa key; lộ thì báo ngay + xoay key. ✅

### G12 — Jev trả về sau khi frame đã cũ
- **Triệu chứng:** Jev chọn `orb-1` nhưng orb-1 đã biến mất/di chuyển; hand báo `stale_frame`.
- **Nguyên nhân:** thời gian chờ mạng/model lâu; brain map id theo observation cũ.
- **Xử lý:** trước khi gọi hand, kiểm `frame_id`/`captured_at_ms`/client size; nếu cũ thì quét observation mới, tìm lại id; không còn thì không thực thi/gửi request Jev mới; hand kiểm `stale_frame` lần cuối. 🔶

### G13 — Answer thiếu/sai schema hoặc low confidence
- **Triệu chứng:** parse lỗi, bot đứng hoặc thao tác sai.
- **Nguyên nhân:** response lỗi mạng, thiếu field, confidence thấp, option không khớp.
- **Xử lý:** validate schema từng primitive; kiểm confidence/ngưỡng; retry tối đa 1 lần nếu hợp lý; quá giới hạn → chờ quan sát/sự kiện mới; không throw ra vòng lặp chính. 🔶

### G14 — Hỏi nhiều câu phụ thuộc nhau trong cùng request Jev
- **Triệu chứng:** câu hỏi target dựa vào action nhưng Jev không biết action đã chọn gì.
- **Nguyên nhân:** các câu hỏi trong 1 request trả lời song song, độc lập, không thấy answer của nhau.
- **Xử lý:** chỉ gộp câu hỏi độc lập; cần phụ thuộc → gửi request Jev tiếp theo sau khi có answer trước. ✅ (nguồn: OpenRouter Jev docs)

### G15 — Box không có "not found" và đơn vị là phân số ảnh
- **Triệu chứng:** Box trả 4 cạnh ở chỗ trống; hoặc click lệch vì dùng box như pixel màn hình.
- **Nguyên nhân:** Box luôn trả `box{top,bottom,left,right}` (fractions theo chiều rộng/cao ảnh, gốc trên-trái); không có câu trả lời không tồn tại.
- **Xử lý:** hỏi kèm Noul kiểm tra tồn tại; đổi box theo đúng kích thước ảnh đã gửi → cộng offset crop → chuẩn hoá frame gốc; chỉ dùng khi Noul + confidence đủ ngưỡng. ✅ (nguồn: OpenRouter Jev docs)

### G16 — Đổi version/alias Jev hoặc dùng ảnh early feature
- **Triệu chứng:** ngưỡng confidence cũ không còn đúng; format ảnh/box có thể đổi giữa release.
- **Nguyên nhân:** alias `~typesafe/jev-latest` tự trỏ bản mới; ảnh/Box là early feature có thể đổi request/answer/limits.
- **Xử lý:** pin `typesafe/jev-1.16` khi cần ổn định; ghi version vào log; đổi model/version → tune lại ngưỡng; test lại Box/ảnh sau khi cập nhật. ✅ (nguồn: OpenRouter Jev docs)

### G17 — Ảnh quá nhỏ gửi Jev Box bị HTTP 400
- **Triệu chứng:** `eye.look` crop nhỏ (vd 64×64) gửi Jev Decisions API → `HTTP 400 Invalid image dimensions`.
- **Nguyên nhân:** Jev/TypeSafe yêu cầu kích thước ảnh tối thiểu; 64×64 bị từ chối (test 2026-12-28), 512×512 OK.
- **Xử lý:** brain yêu cầu crop đủ lớn hoặc pad nền trước khi gửi Jev; kiểm lỗi 400 và log rõ; eye/hand nên có ngưỡng kích thước tối thiểu cho `look`. ✅ (test thực tế 2026-12-28)

### G18 — DeepSeek V4.1 Flash 1214 (vision fallback) ăn hết token vào reasoning
- **Triệu chứng:** `/chat/completions` trả `content: null`, `finish_reason: "length"` dù model nhận ảnh.
- **Nguyên nhân:** model reasoning mặc định; `max_tokens` nhỏ (64/1024) bị `reasoning_tokens` dùng hết.
- **Xử lý:** dùng `max_tokens` lớn (test 4096) + `reasoning: { effort: "low" }` → trả content đúng (~2.0 s, ~$0.000063/call thực đo). Với tìm vật trong ảnh ưu tiên Jev Box (~0.25 s, ~$0.000023). ✅ (test thực tế 2026-12-28)

### G19 — Kết quả kiểm chứng Jev Decisions API (2026-12-28)
- Text Choice/Noul/Score OK (~300–430 ms, ~$0.000011/call; model snapshot `typesafe/jev-1.16-20261216`).
- Ảnh 512×512 Box + Noul OK (~255–379 ms, ~$0.000023/call; box phân số khớp vùng đỏ); ảnh 64×64 lỗi 400 (xem G17).
