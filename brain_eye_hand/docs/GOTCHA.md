# GOTCHA — brain_eye_hand

> Danh sách bẫy đã biết của toàn hệ thống. Mỗi mục: triệu chứng → nguyên nhân → cách xử lý.
> Khi phát hiện bẫy mới, thêm `Gxx` mới (không tái dùng số cũ) **ngay lập tức** (living document). Cập nhật lần cuối: 2026-12-28.

> Độ tin cậy: `✅` đã kiểm chứng trên máy thật · `🔶` suy luận/kinh nghiệm · `❓` chưa xác minh.

---

### G01 — Toạ độ tay lệch hẳn so với ảnh mắt nhìn thấy khi Windows scale 125%/150%
- **Triệu chứng:** mắt thấy nút ở `(u,v)`, tay bấm ra chỗ khác một khoảng đều; ảnh chụp và `SetCursorPos` không cùng pixel.
- **Nguyên nhân:** một trong hai process không DPI-aware → Windows ảo hoá toạ độ (logical pixel thay vì physical pixel). 🔶
- **Xử lý:** manifest DPI awareness `PerMonitorV2` cho cả eye lẫn hand; dùng pixel vật lý; self-test 3 điểm sau khi khởi động.

### G02 — Chụp màn hình ra ảnh đen hoặc lệch khi game fullscreen exclusive
- **Triệu chứng:** ảnh chụp đen, thiếu hình, hoặc toạ độ không khớp.
- **Nguyên nhân:** fullscreen exclusive không cho capture thông thường / cửa sổ không có client rect như windowed.
- **Xử lý:** chạy game **borderless windowed**; nếu capture đen → trả lỗi rõ ràng cho người dùng. 🔶

### G03 — Toạ độ lệch theo chiều dọc đúng bằng chiều cao title bar
- **Triệu chứng:** click lệch xuống/ lên đều một khoảng cố định so với điểm mắt thấy.
- **Nguyên nhân:** ảnh chụp lấy cả khung cửa sổ (gồm title bar/viền) nhưng toạ độ lại tính theo client rect (hoặc ngược lại). 🔶
- **Xử lý:** luôn crop về đúng client rect; nếu API trả cả cửa sổ thì trừ offset `(clientOrigin - captureOrigin)`.

### G04 — Thu nhỏ ảnh để nhận diện nhanh làm toạ độ lệch tỉ lệ
- **Triệu chứng:** điểm phát hiện đúng nhưng click lệch khoảng 2× hoặc theo tỉ lệ thu nhỏ.
- **Nguyên nhân:** toạ độ lấy trên ảnh downscale nhưng chuẩn hoá theo kích thước client gốc.
- **Xử lý:** ghi `image_scale`, nhân ngược toạ độ/bbox về kích thước client thật trước khi chia `W/H`.

### G05 — Sai số 1 px do làm tròn / lấy góc thay vì tâm pixel
- **Triệu chứng:** lệch nhỏ 1 px khi round-trip normalize ↔ pixel.
- **Nguyên nhân:** dùng `px / W` thay vì `(px + 0.5) / W`; floor/round không thống nhất giữa hai phía.
- **Xử lý:** chốt một công thức trong `GameGeometry`: eye `u=(px+0.5)/W`, hand `x=floor(u*W)`; test round-trip sai số ≤ 0.5 px.

### G06 — Cửa sổ game bị di chuyển/đổi kích thước giữa lúc mắt chụp và tay bấm
- **Triệu chứng:** click trúng chỗ cũ, hoặc bấm nhầm khi user vừa kéo cửa sổ.
- **Nguyên nhân:** frame mắt chụp theo client rect cũ; hand đọc rect mới.
- **Xử lý:** mắt trả kèm `client.width/height` + `captured_at_ms`; hand đối chiếu client size hiện tại, khác thì từ chối (`stale_frame`) và yêu cầu quét lại.

### G07 — Kéo thả nhanh quá game không nhận, hoặc màn 4K thành "quá nhanh"
- **Triệu chứng:** thả tướng không dính; trên màn lớn thao tác nhanh bất thường.
- **Nguyên nhân:** lưu thời gian kéo cố định (ms) thay vì tốc độ; hoặc nhảy thẳng từ điểm A sang B không có mốc trung gian.
- **Xử lý:** lưu `speed_px_per_ms` + số mốc + delay mỗi mốc; lúc phát tính `duration = distance_px / speed`, kẹp min/max; di chuyển qua nhiều mốc và chờ `settle_ms` sau khi thả.

### G08 — Đổi độ phân giải / HUD scale / tỉ lệ màn hình làm click UI trượt
- **Triệu chứng:** cùng thao tác đúng trên 16:9 nhưng sai trên 21:9 hoặc khi đổi HUD scale.
- **Nguyên nhân:** bố cục UI neo theo cạnh/tâm màn hình, không chỉ co giãn đều theo tỉ lệ.
- **Xử lý:** profile calibration theo fingerprint `(aspect, hud_scale)`; cùng fingerprint dùng chung mọi độ phân giải; khác thì chạy wizard/profile mới.

### G09 — Toạ độ âm hoặc lệch khi game ở màn hình phụ
- **Triệu chứng:** `SetCursorPos` tới chỗ sai khi cửa sổ game nằm ở monitor thứ 2 (bên trái).
- **Nguyên nhân:** virtual screen có toạ độ âm; chụp nhầm màn hình chính.
- **Xử lý:** luôn lấy `ClientToScreen` theo HWND game; chụp đúng monitor chứa cửa sổ; không giả định gốc `(0,0)` là góc trên-trái màn hình chính.

### G10 — Game/anti-cheat chặn hoặc gắn cờ input mô phỏng
- **Triệu chứng:** `SetCursorPos`/`mouse_event`/`keybd_event` chạy không lỗi nhưng game không phản hồi, hoặc tài khoản bị cảnh báo/ban.
- **Nguyên nhân:** game dùng Raw Input/DirectInput hoặc anti-cheat (vd Riot Vanguard) phát hiện input tổng hợp.
- **Xử lý:** làm bản thử nhỏ ghi–phát 1 thao tác trong game thật trước khi xây lớn; chấp nhận rủi ro là quyết định của chủ dự án; không tìm cách bypass anti-cheat.

### G11 — Mắt nhận diện sai → tay thao tác sai
- **Triệu chứng:** pet đi nhầm chỗ, kéo nhầm tướng dù tay phát input đúng kỹ thuật.
- **Nguyên nhân:** tham số/toạ độ từ mắt sai (false positive, bounding box lệch, orb đã biến mất).
- **Xử lý:** ngưỡng `confidence`, validate toạ độ, và vòng kiểm chứng sau hành động (eye quét lại xem orb còn không); retry có giới hạn + timeout.

### G12 — Nhặt orb đồ trong TFT: chuột phải đúng chỗ nhưng orb vẫn còn
- **Triệu chứng:** đã click phải vào orb nhưng pet chưa kịp tới hoặc orb vẫn nằm đó.
- **Nguyên nhân:** pet cần thời gian đi bộ; orb có thể bị che/khuất; click bị game bỏ qua; orb ngoài khung hình.
- **Xử lý:** chờ đủ lâu rồi quét lại; retry click phải có cooldown; nếu orb ngoài khung hình thì cuộn camera rồi quét lại. 🔶

### G13 — Self-test không tìm thấy con trỏ trong ảnh chụp
- **Triệu chứng:** hand đã `SetCursorPos` tới điểm thử nhưng eye không thấy cursor trong frame.
- **Nguyên nhân:** một số API capture không ghép hardware cursor vào ảnh; hoặc cursor bị ẩn khi game chiếm chuột.
- **Xử lý:** dùng nguồn capture có ghép cursor, hoặc test bằng phương án khác (vd overlay/dấu test, hoặc so sánh với `GetCursorPos`); không kết luận lệch toạ độ chỉ vì thiếu cursor. ❓

### G14 — Ghi mẫu cử chỉ từ người dùng nhưng quên chờ animation của game
- **Triệu chứng:** phát lại nhanh hơn thực tế → hành động sau bị game bỏ qua.
- **Nguyên nhân:** chỉ ghi khoảng cách/thời gian kéo, không ghi thời gian chờ sau thả/ sau click.
- **Xử lý:** mẫu gesture phải có `settle_ms`; các bước liên tiếp trong một chuỗi cần chờ animation hoặc dùng vòng kiểm chứng của mắt.

### G15 — Bấm nhầm vào cửa sổ của chính app điều khiển
- **Triệu chứng:** lúc phát lại, click rơi vào app tool thay vì game.
- **Nguyên nhân:** app tool che game hoặc đang foreground lúc phát.
- **Xử lý:** guard kiểm foreground đúng HWND game trước mọi thao tác; từ chối nếu không phải game; wizard/overlay nên nằm ngoài vùng client game hoặc tự ẩn khi phát.

### G16 — `mouse_event(MOVE|ABSOLUTE)` làm toạ độ lệch 1 px
- **Triệu chứng:** click lệch 1 px (vd 114 → 113, 500 → 499).
- **Nguyên nhân:** chuột tuyệt đối chỉ có 65536 mức và Windows làm tròn xuống (bài học từ AutoTask — G12/G13 bên đó).
- **Xử lý:** chỉ dùng `SetCursorPos` để đặt vị trí; `mouse_event` chỉ dùng cho nút nhấn/thả.

### G17 — Tưởng Jev là chat model / chờ tool-call JSON tự do
- **Triệu chứng:** thiết kế kiểu gửi system prompt + tool schema, chờ JSON `{tool,args}` hoặc text giải thích → không nhận được gì/không đúng.
- **Nguyên nhân:** Jev là **System One decision model**, không sinh text tự do/tool-call/reasoning; nó nhận `state` + `questions` typed và trả `answers` typed + probabilities/confidence (OpenRouter Decisions API `POST /api/v1/decisions`).
- **Xử lý:** brain định nghĩa câu hỏi đóng Choice/Noul/Score/Box với option/criteria rõ ràng; code branch trực tiếp trên `choice`, `box`, `score`, `noul`, `confidence`. Cần text tự do/giải thích → dùng chat model khác. ✅ (nguồn: OpenRouter Jev docs, 2026-12-28)

### G18 — Jev trả low confidence / option không có thật → thực thi sai
- **Triệu chứng:** pet đi nhầm orb, kéo nhầm tướng dù answer đúng format.
- **Nguyên nhân:** chọn option/id không có trong observation hiện tại; confidence thấp chưa đủ ngưỡng; option criteria mơ hồ.
- **Xử lý:** brain chỉ đưa option lấy từ state thật (id `orb-1`…); validate choice ∈ options + id ∈ observation hiện tại; đặt ngưỡng confidence theo mức nguy hiểm của sai sót; thấp → `wait`/không thao tác; verify sau hành động. 🔶

### G19 — Gửi ảnh/Jev mỗi frame hoặc state quá lớn → chậm, tốn tiền, kém chính xác
- **Triệu chứng:** latency cao, `usage.cost` tăng nhanh, câu trả lời kém ổn định.
- **Nguyên nhân:** gọi Decisions API mỗi frame; ảnh full screenshot; state > ~32,000 bytes hoặc có ảnh → long-context mode chậm/ít chính xác hơn; output tokens free nhưng input tokens bị tính tiền.
- **Xử lý:** JSON-first local CV 5–10 fps; gọi Jev khi state đổi/sự kiện/cooldown; `eye.look` crop nhỏ on-demand + cache; batch tool (`roll_shop(times)`); log `usage.cost`; giới hạn số lần gọi/phút. 🔶

### G20 — API key OpenRouter bị lộ
- **Triệu chứng:** key nằm trong commit/log/URL/chat.
- **Nguyên nhân:** hardcode hoặc in cả request/response/header khi debug.
- **Xử lý:** key chỉ trong biến môi trường `OPENROUTER_API_KEY` (file `.env` đã ignore, `.env.example` để trống/không key); không log/print key; nếu lỡ lộ thì báo ngay và xoay key. ✅ (quy tắc bảo mật)

### G21 — Box luôn trả 4 cạnh dù mục tiêu không tồn tại
- **Triệu chứng:** Jev Box báo một hộp ở chỗ trống; tưởng có orb/item nhưng không có.
- **Nguyên nhân:** primitive Box không có câu trả lời "not found" — luôn trả `box{top,bottom,left,right}` + confidence (Jev 1.14+; là early feature).
- **Xử lý:** hỏi kèm **Noul** "mục tiêu có trong ảnh không?" trong cùng request; chỉ dùng box khi Noul đủ cao + confidence đủ ngưỡng; verify bằng eye sau hành động. ✅ (nguồn: OpenRouter Jev docs, 2026-12-28)

### G22 — Hỏi nhiều câu phụ thuộc nhau trong cùng một request Jev
- **Triệu chứng:** câu hỏi B muốn dựa vào câu trả lời A nhưng Jev không biết A chọn gì.
- **Nguyên nhân:** các câu hỏi trong một request được trả lời song song, độc lập, không thấy câu trả lời của nhau.
- **Xử lý:** chỉ gộp các câu hỏi độc lập; cần chuỗi phụ thuộc → gửi request Jev tiếp theo sau khi có answer A. ✅ (nguồn: OpenRouter Jev docs)

### G23 — Box/choice của Jev map sai toạ độ do hiểu nhầm đơn vị
- **Triệu chứng:** click lệch sau khi Jev trả box phân số hoặc choice kèm toạ độ.
- **Nguyên nhân:** box là **phân số** theo chiều rộng/cao của **ảnh trong state** (gốc trên-trái), không phải pixel màn hình; ảnh có thể là crop/downscale từ `look`.
- **Xử lý:** đổi box phân số theo đúng kích thước ảnh đã gửi → cộng offset region crop → chuẩn hoá theo frame gốc → hand đổi pixel màn hình; kiểm biên + self-test với ảnh mẫu. 🔶

### G24 — Đổi version/alias Jev làm ngưỡng confidence sai
- **Triệu chứng:** cùng ngưỡng cũ nhưng hành vi chọn option khác đi sau khi đổi model.
- **Nguyên nhân:** `~typesafe/jev-latest` tự trỏ bản mới; xác suất/confidence khác nhau giữa các model/version.
- **Xử lý:** pin `typesafe/jev-1.16` (hoặc version cụ thể) khi cần ổn định; đổi model/version → tune lại ngưỡng trên mẫu; ghi version vào log. ✅ (nguồn: OpenRouter Jev docs)

### G25 — Lưu profile/ảnh chụp thật hoặc dữ liệu tài khoản vào repo
- **Triệu chứng:** commit chứa ảnh màn hình game, log phiên chơi, profile máy cá nhân.
- **Nguyên nhân:** bật debug overlay/lưu capture mà quên ignore.
- **Xử lý:** `.gitignore` đã chặn `.env`, `captures/`, `*.log`; chỉ commit `.env.example`; kiểm `git status` trước khi commit; không lưu dữ liệu tài khoản. 🔶

### G26 — Ảnh quá nhỏ gửi Jev Box bị HTTP 400 "Invalid image dimensions"
- **Triệu chứng:** gửi ảnh 64×64 vào Jev Decisions API (Box/Noul) → `HTTP 400: Invalid image dimensions` (đo thực tế 2026-12-28).
- **Nguyên nhân:** Jev/TypeSafe có giới hạn kích thước ảnh tối thiểu; 64×64 quá nhỏ.
- **Xử lý:** ảnh 512×512 chạy OK (Box trả đúng vùng đỏ ~0.29–0.70). Eye/hand cần đảm bảo crop đủ lớn hoặc pad thêm nền trước khi gửi Jev; test lại ngưỡng tối thiểu nếu gặp lỗi. ✅ (test thực tế 2026-12-28)

### G27 — DeepSeek V4.1 Flash 1214 (vision fallback) là reasoning model: token bị "reasoning" ăn hết
- **Triệu chứng 1:** gọi `/chat/completions` với `max_tokens` nhỏ (64, 1024) → `content: null`, `finish_reason: "length"`, toàn bộ completion tokens là `reasoning_tokens`.
- **Triệu chứng 2 (2026-12-28, LearnReplay Phân tích log 11 action):** `max_tokens=4096` → `finish_reason:"length"`, `completion_tokens=4096` với `reasoning_tokens=3527`, `content_length=1690` bị cắt giữa JSON → `ExtractJsonObject` báo "JSON không đóng ngoặc đầy đủ". ✅ (log 17:39:52–17:40:13)
- **Nguyên nhân:** model này bật reasoning mặc định; `max_tokens` là tổng completion gồm cả reasoning; flow dài làm reasoning ăn gần hết 4096 token, content không đủ chỗ đóng JSON.
- **Xử lý:** `reasoning: { "effort": "low" }` + `max_tokens` đủ lớn; LearnReplay nâng mặc định lên **8192** và tự **retry 1 lần** lên gấp đôi (tối đa **16384**) khi `finish_reason=="length"` (`brain.llm.retry`), vẫn còn `length` → lỗi rõ `LLM trả JSON bị cắt vì hết token` thay vì lỗi parse JSON khó hiểu. Test policy trong `tests/LearnReplay.Tests` (57/57 pass). ✅ (2026-12-28)
- **Lưu ý chi phí:** đo thực tế ~2.0 s, cost ~$0.000063 cho ảnh nhỏ (240 prompt + 365 completion, 347 reasoning tokens) — chậm và đắt hơn Jev Box (~0.25 s, ~$0.000023); flow 11 action bị cắt tốn ~$0.00189 cho lần gọi 4096 token. ✅

### G29 — Code mới quên log hoặc log không đủ thông tin để biết lỗi ở đâu
- **Triệu chứng:** flow sai nhưng log trống/thiếu bước; đọc log không biết lỗi ở eye, brain hay hand; không có frame_id/action_id để nối chuỗi.
- **Nguyên nhân:** viết function quan trọng không log, hoặc log kiểu `Console.WriteLine` rời rạc, thiếu input/output/latency/error.
- **Xử lý:** LUẬT LOG (root AGENTS + docs/LOGGING.md): mọi function quan trọng/điểm vào-ra phải log đủ context hoặc caller log đủ context; checklist trước khi coi là xong; không merge code thiếu log. 🔶

### G30 — Log tăng vô hạn / trim sai làm mất dòng hoặc hỏng JSON
- **Triệu chứng:** file log phình to, đầy đĩa; hoặc cắt giữa dòng JSON, mất dòng khi nhiều module ghi cùng lúc.
- **Nguyên nhân:** append không giới hạn; trim không lock/không atomic; cắt theo byte thay vì dòng.
- **Xử lý:** logger dùng chung: lock đa tiến trình → append → giữ đúng 500 dòng cuối → ghi file tạm + atomic replace; test append 600 dòng còn 500, đúng thứ tự, 2 writer đồng thời; không tạo file log phụ vô hạn. 🔶

### G31 — Log làm nhấn chìm 500 dòng / lộ secret / quá nặng
- **Triệu chứng:** 500 dòng cuối toàn log từng pixel di chuột hoặc base64 ảnh; không thấy lỗi thật; lộ API key.
- **Nguyên nhân:** log quá chi tiết ở micro-step; log nguyên request/response/header; log nguyên ảnh.
- **Xử lý:** log gesture tổng hợp (không từng pixel); ảnh chỉ log meta/hash/size; key chỉ SET/EMPTY, redact Authorization; giữ 1 dòng/sự kiện đủ ngữ cảnh, payload lớn cắt kèm `truncated:true` + hash/path. 🔶

### G32 — JavaScriptSerializer trả mảng JSON dạng object[]/ArrayList không phải List&lt;object&gt;
- **Triệu chứng:** `JsonUtil.GetList` trả null; response LLM parse ra `choices=null`, `content=null` dù HTTP 200 và usage có token.
- **Nguyên nhân:** `JavaScriptSerializer.DeserializeObject` trả mảng JSON dưới dạng `object[]`/`ArrayList` (không phải `List<object>`) → cast `as List<object>` fail.
- **Xử lý:** `JsonUtil.GetList` xử lý `IList` và copy sang `List<object>`; test thêm `JsonUtil.GetList reads JSON array (object[])` trong `tests/LearnReplay.Tests`. ✅ (bắt được khi integration test app LearnReplay 2026-12-28)

### G33 — LLM tự đặt tên tham số khác nhau (search_term / ma_hang / tu_khoa)
- **Triệu chứng:** code/test hardcode tên `search_term` nhưng LLM trả `ma_hang` hoặc `tu_khoa` tuỳ lần gọi.
- **Nguyên nhân:** tên tham số do LLM sinh từ prompt; không có schema cố định tên.
- **Xử lý:** không hardcode tên tham số; luôn đọc từ `flow.Parameters` và `plan.Parameters` theo key do LLM trả (hoặc chuẩn hoá tên sau); test kiểm theo giá trị (có chứa `456789`) thay vì tên key. App LearnReplay đã làm vậy. ✅ (2026-12-28)

### G34 — Khám phá replay click desktop launch sai vị trí (app đã mở/cửa sổ che icon) → sai luôn cả flow
- **Triệu chứng:** học bằng cách double-click shortcut trên desktop để mở app; lúc Khám phá bước click desktop (vd `Program Manager`, toạ độ `(434,1117)`) rơi vào cửa sổ đang che icon/không còn là desktop → app không mở/focus đúng, các bước sau click/type sai chỗ nhưng vẫn chạy tiếp.
- **Nguyên nhân:** replay cũ blind hoàn toàn theo toạ độ tuyệt đối, không biết app đích là gì/đường dẫn nào/title gì, không guard foreground/cửa sổ tại điểm click; click desktop icon vẫn chạy dù app đã mở sẵn và icon bị cửa sổ che; không dừng khi bước đầu sai nên sai lan cả flow. ✅ (log 16:12:33–16:12:42 cho thấy `click 434,1117` không guard, `explore.done` vẫn ok dù flow sai)
- **Xử lý:** Học ghi `process_name`/`process_path`/`window_title`/`window_class` cho từng action + `FlowData.TargetApp`; replay: app đã mở → focus + skip click desktop (`hand.replay.launch_skip`); chưa mở + có exe path → chạy theo path + chờ cửa sổ + focus (`hand.replay.launch_by_path`); trước mỗi bước guard foreground + cửa sổ tại điểm click (`hand.replay.guard`), lệch → dừng với lỗi rõ (`foreground_mismatch`, `click_point_mismatch`, `launch_point_blocked`, `launch_point_own_app`); minimize main form khi replay; preview form click-through. Tests trong `tests/LearnReplay.Tests` (ReplayLogic), build + 43/43 pass. ✅ (2026-12-28)

### G35 — Cùng một exe có nhiều cửa sổ (vd `Đăng nhập` vs cửa sổ chính) → launch/guard nhận nhầm cửa sổ phụ
- **Triệu chứng:** sau khi app tự mở theo đường dẫn, replay báo `Bước 5: điểm click (...) không thuộc cửa sổ đích ... tại điểm là 'Program Manager' (class=Progman, app=explorer.exe)`; trước đó bước 4 vẫn click vào cửa sổ `Đăng nhập` của cùng app mà guard không chặn. Log 17:30:25–17:30:32 (LearnReplay): `launch_by_path` tìm thấy cửa sổ `hwnd=0x27E0A5C title="Đăng nhập" pid=13572 process_path=...\DOI_GIA.exe` (trùng exe, khác title); `guard` bước 4 `ok:true` dù foreground root_title là `Đăng nhập` thay vì `PRAHA ĐỔI GIÁ v24.10.14.3`; tới bước 5 điểm `(1397,128)` nằm ngoài cửa sổ login nhỏ hơn nên rơi xuống desktop và guard dừng.
- **Nguyên nhân:** `WindowProbe.MatchesTarget`/`MatchesStepWindow` coi trùng `ProcessPath` là khớp ngay, bỏ qua `WindowTitle`; `PrepareReplay` chỉ chờ "cửa sổ đầu tiên của exe" chứ không chờ đúng cửa sổ khớp title đã học; timeout còn fallback replay click desktop mù.
- **Xử lý:** `MatchesTarget`/`MatchesStepWindow` BẮT BUỘC khớp title trước (theo `TitleMatches` + app prefix), sau đó mới kiểm process; `PrepareReplay` chỉ nhận cửa sổ khớp title+exe; nếu thấy cửa sổ cùng exe nhưng khác title (hoặc launch quá 6s không ra cửa sổ đích) → dừng với lỗi rõ (`target_window_not_found` / `launch_window_not_found`) kèm danh sách `visible_windows`, KHÔNG mở thêm instance và KHÔNG replay click desktop. Test: `WindowProbe target/step rejects same-exe wrong-title window` (49/49 pass). ✅ (2026-12-28)

### G36 — LearnReplay click trượt vì cửa sổ app mở ở vị trí khác lúc học (AutoTask G16)
- **Triệu chứng:** học flow `KIEM_KE_CUOI_NAM.exe`: bước 3 click `(703,274)` trên cửa sổ `Cài đặt` mở `Danh sách kiểm kê`; khi Khám phá click đúng toạ độ đó nhưng foreground vẫn `Cài đặt`, bước 4 guard báo `foreground_mismatch` mong đợi `Danh sách kiểm kê`. Log `hand.replay.guard` bước 3 cho thấy tại `(703,274)` lúc replay là EDIT control `select ID ...` (ô SQL) của `Cài đặt`, không phải nút checkmark đã click lúc học.
- **Nguyên nhân:** `LearnReplay` ghi/ phát toạ độ **tuyệt đối** theo màn hình; form `Cài đặt` (WinForms mặc định `WindowsDefaultLocation`) mở ở vị trí khác giữa 2 lần chạy nên cùng toạ độ rơi vào control khác. Đúng bài học production AutoTask **G16** ("vị trí hộp thoại/cửa sổ đổi giữa các lần — toạ độ tuyệt đối sẽ trượt", tham khảo `d:\DEV\Google Drive\C Sharp\2026\autotask\docs\gotchas.md`). Ngoài ra raw event click cuối (foreground `0x0`) bị mất window identity → bị coi nhầm là click desktop.
- **Xử lý:** ghi kèm `WindowLeft/Top/Width/Height` của top-level foreground tại lúc học; `LearnAction`/`FlowStep` có `RelX/RelY/HasWindowOffset`; replay tính điểm click = `rect cửa sổ hiện tại + (RelX,RelY)` (`ReplayLogic.ResolveClickPoint`), click desktop/flow cũ không có offset vẫn dùng toạ độ tuyệt đối; guard log `recorded_x/y`, `resolved_x/y`, `used_window_offset`, `relative_x/y`; `InputRecorder.AddMouseEvent` fallback `WindowFromPoint` khi `GetForegroundWindow()==0`. Test: 65/65 pass. ✅ (2026-12-28)

### G37 — Double-click bị tách thành 2 click + chèn chụp ảnh/chờ ở giữa → mất double-click, thành edit dòng
- **Triệu chứng:** học flow `KIEM_KE_CUOI_NAM.exe`, double-click dòng kết quả `(835,729)` mở form `Tìm Hàng Chi Tiết`; khi Khám phá, bước 8 và 9 là 2 step vision riêng nên giữa 2 click bị chụp ảnh + chờ 350ms → khoảng cách 2 cú click ~893ms (> ngưỡng double-click Windows ~500ms) → app coi là 2 single click (chọn/edit dòng), không mở form chi tiết → bước 10 guard báo `foreground_mismatch` mong đợi `Tìm Hàng Chi Tiết`, thực tế `KIỂM KÊ CUỐI NĂM PRAHA 2026`. ✅ (log 17:58:17–17:58:22: down1→down2 lúc học = 218ms; lúc replay = ~893ms)
- **Nguyên nhân:** `ActionBuilder` tạo mỗi `mouse_down` thành 1 click action; không nhận diện cặp click nhanh cùng điểm là double-click; Explore/Command chèn screenshot + delay giữa 2 click; LLM cũng mark cả 2 step là `vision_needed`.
- **Xử lý:** `ActionBuilder` gộp 2 click cùng điểm/cùng cửa sổ cách nhau ≤ **500ms** (dung sai 4px) thành 1 action `ClickCount=2`, `Describe()` ghi `double click ...`; prompt LLM giữ 1 step double-click; `InputSender.Click(..., clickCount)` gửi 2 click cách ~110ms (**tham khảo AutoTask G11 `DoubleClickDelayMs=200` cho khoảng chờ sau double-click**); Explore/Command chỉ chụp 1 ảnh trước khi double-click và không chờ giữa 2 cú; log `click_count`/`count`. Test: 71/71 pass. ✅ (2026-12-28)

### G38 — Vision LLM trả toạ độ lệch dòng trên bảng dày → double-click nhầm hàng
- **Triệu chứng:** lệnh "làm tương tự với mặt hàng 1062861…" nhập đúng 1062861, app đã highlight xanh dòng `106 1062861` (hàng 2), nhưng `LocateTargetAsync` trả `x_norm=0.12, y_norm=0.213` → click vào hàng 4 (`712 7025677`) nên mở chi tiết sai hàng; `seen_text` cũng đọc nhầm `1022861`. ✅ (log 20:11:46–20:11:50, ảnh `command-step7-20261228-201146-427.png`)
- **Nguyên nhân:** vision model chỉ trả toạ độ tương đối trên ảnh full-screen 2560×1440 đã downscale 1280×720; bảng nhiều dòng chữ nhỏ nên toạ độ lệch ~3 dòng dù text gần đúng.
- **Xử lý:** `RowLocator.TryFindSelectedRow` quét pixel màu highlight chọn dòng (`#0078D7`, dải xanh rộng ≥30% vùng cửa sổ) trong ảnh chụp cửa sổ foreground; với bước double-click (`ClickCount>=2`) thì double-click **tâm dòng đang được app tự select** (sau Enter tìm mã hàng) thay vì tin toạ độ LLM; fallback mới dùng `LocateTargetAsync`. Thêm kiểm tra sau khi đọc ảnh chi tiết: `ma_hang` đọc được phải khớp tham số lệnh, lệch → dừng với `detail_code_mismatch` (không trả lời cho hàng sai). Test `RowLocator` 5 case; tổng 81/81. ✅ (2026-12-28)

### G39 — Lệnh hỏi thông tin chi tiết nhưng app chỉ replay rồi đóng cửa sổ, không đọc ảnh chi tiết
- **Triệu chứng:** lệnh "làm tương tự với mặt hàng 1062861 kiểm kê những lần nào và tổng bao nhiêu kus?" → LLM hiểu lệnh trả lời "flow chỉ tìm kiếm, mở chi tiết rồi đóng, không thể trả lời"; app không chụp/đọc form `Tìm Hàng Chi Tiết` nên không có câu trả lời.
- **Nguyên nhân:** `CommandPlan`/replay chưa có bước observe ảnh sau khi vision mở cửa sổ mới; `InterpretCommandAsync` chưa có field yêu cầu đọc chi tiết.
- **Xử lý:** `CommandPlan` thêm `analyze_detail` + `detail_question` (prompt LLM + fallback heuristic câu hỏi); sau bước vision click, trước khi bước kế tiếp đóng cửa sổ, `FlowRunner` chụp **crop cửa sổ chi tiết** (`ScreenCapture.CaptureRegionToPng`, ảnh gốc 1335×893 không downscale → JPEG maxWidth 1600) → `OpenRouterClient.AnalyzeDetailImageAsync` (`purpose=analyze_detail`, schema JSON answer/tong_dong/tong_kus/lan_kiem_ke) → in câu trả lời ra output + lưu vào `last-command-run.json`/log; ảnh chi tiết hiện trong preview. Test thật với ảnh `2.PNG`: `ma_hang=1062861, tong_dong=16, tong_kus=2282` + liệt kê các lần kiểm kê/ID/giờ. ✅ (2026-12-28)
- **Xác nhận e2e 20:28–20:29 (LearnReplay Debug, flow `KIEM_KE_CUOI_NAM.exe`):** lệnh `"6015475 giúp tôi tìm hiêu chi tiết kiêm kê bao nhiêu lần bao nhiêu kus tổng"` → `RowLocator` chọn đúng dòng 6015475 (không nhờ toạ độ LLM) → mở `Tìm Hàng Chi Tiết` → chụp/đọc ảnh chi tiết trả lời đúng: **3 lần** — 17.12.2026 15:50:32 ID 21427 (49 kus), 21.12.2026 12:40:53 ID 21503 (-49 kus), 24.12.2026 12:41:02 ID 21585 (43 kus), **tổng 43 kus** (49 − 49 + 43). Anh ViAn xác nhận "perfect". ✅

### Ghi nhận kiểm chứng Jev Decisions API (2026-12-28)
- Text Choice/Noul/Score với `typesafe/jev-1.16` → OK (~300–430 ms, cost ~$0.000011/call, model trả snapshot `typesafe/jev-1.16-20261216`).
- Image Box + Noul với ảnh 512×512 → OK (~255–379 ms, cost ~$0.000023/call); Box trả phân số đúng vùng hình vuông đỏ.
- DeepSeek V4.1 Flash 1214 image chat → OK sau khi tăng `max_tokens` + `reasoning.effort=low` (~2.0 s, ~$0.000063/call).
- Ảnh 64×64 với Jev → HTTP 400 Invalid image dimensions (xem G26).