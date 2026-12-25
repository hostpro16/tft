# Thiết kế: TFT Auto-play (2026-12-25)

## Ý định

Anh ViAn đổi hướng: tool không chỉ là quân sư mà phải **tự click, tự chơi được một ván TFT** trên Windows.
Anh đã xác nhận chấp nhận rủi ro ToS/ban của Riot và chọn gửi input bằng **koffi FFI + user32.dll (SendInput/mouse_event/keybd_event)**.

## Mục tiêu

1. Bật/tắt auto-play bằng nút trên overlay hoặc hotkey `F10`; **dừng khẩn cấp luôn 1 bước** (F10 / nút Dừng / Esc).
2. Vòng lặp tự chơi: chụp màn hình game → đọc trạng thái (vision) → advisor + policy quyết định → gửi click/phím → kiểm tra lại.
3. Phạm vi một ván: kinh tế (mua tướng trong shop theo comp, lên cấp, roll), chọn augment (click 1 trong 3 thẻ), scout lobby (click avatar đối thủ nếu kịp), chờ combat/carousel; mở rộng dần kéo thả xếp bài/đồ khi đã canh toạ độ.
4. **Log cực kỳ chi tiết** để debug: mọi bước ghi `data/logs/app.log` qua `logger` (step + function + JSON + ms), mỗi hành động ghi thêm `data/sessions/<trận>/actions.jsonl`; overlay hiện tiến độ từng bước.

## Không làm (an toàn)

- Không đọc bộ nhớ game, không sửa file game, không auto-aim combat (TFT combat tự đánh).
- Không gửi input khi game không phải cửa sổ foreground hoặc người dùng đã bấm Dừng.
- Không retry click/gõ tự động khi lỗi; không click ngoài màn hình.
- Không tự bấm nếu cửa sổ overlay đang có focus (tránh click nhầm vào overlay).

## Ràng buộc

- Windows 10/11, Node 24, Electron 45, ESM; koffi là dependency mới duy nhất.
- Toạ độ UI chuẩn hoá 0-1000 theo màn hình game; đổi sang pixel bằng kích thước display (2560×1440 → ×2.56/×1.44).
- Bản đồ UI mặc định canh từ ảnh thật 2560×1440 (`docs/assets/ref/full-grid.jpg`, `live-grid.jpg`), có thể ghi đè qua `data/layout.json` để tự hiệu chỉnh.
- Mọi thay đổi hành vi cập nhật `docs/FLOW.md`, `docs/GOTCHA.md`, `docs/DECISIONS.md`.

## Kiến trúc

- `src/action-safety.mjs` (thuần, có test): đổi grid→pixel, validate click/drag/key, kiểm tra title game foreground, whitelist phím.
- `src/game-layout.mjs` (thuần, có test): toạ độ chuẩn hoá các vùng UI (shop 5 ô, Mua XP, Đổi lại, avatar đối thủ, thẻ augment, bench/board sau này) + ghi đè `data/layout.json`.
- `src/autoplay-plan.mjs` (thuần, có test): từ state + advice + kb + layout + bộ nhớ phiên → danh sách hành động trừu tượng (`buy`, `buyXp`, `reroll`, `augment`, `scout`, `wait`, `stop`), kèm lý do tiếng Việt để log/hiện UI.
- `src/input-win.mjs`: driver koffi (move, click, drag, key, foreground title, focus game); chỉ nạp user32 khi Windows.
- `src/autoplay.mjs`: runner vòng lặp (tiêm capture/parse/act để test được), log từng bước, tôn trọng AbortSignal/epoch, dừng khi game kết thúc.
- `src/main.mjs`: nối runner với capture/vision/input/overlay, hotkey F10, IPC `tft:autoplayStart/Stop`, trạng thái `autoplay`.
- `src/renderer/*`: nút Auto-play/Dừng, dòng "Gửi ảnh tới", log bước gần nhất.

## Luật an toàn (AUTO)

- **AUTO-1**: Mọi input chỉ gửi khi `autoplayActive === true`, game foreground khớp `TFT_WINDOW_RE`, overlay không focused, toạ độ hợp lệ trong màn hình.
- **AUTO-2**: Stop/F10/Esc/cancel phải huỷ ngay vòng lặp, abort request AI đang chạy và không gửi thêm input.
- **AUTO-3**: Một hành động mỗi lần, không retry tự động; nếu ảnh không đổi/rơi vào trạng thái lạ thì chờ và log.
- **AUTO-4**: Mỗi quyết định log rõ state (round, level, gold, hp, shop, bench), action, toạ độ pixel, lý do, kết quả.
- **AUTO-5**: Không bao giờ tự bấm vào overlay của mình; khi bắt đầu auto phải trả focus về cửa sổ game.
