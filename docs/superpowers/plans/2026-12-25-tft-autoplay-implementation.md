# Kế hoạch thi công: TFT Auto-play (2026-12-25)

> Thực thi tuần tự, TDD, log từng bước.

1. [x] P0 overlay: run-guard (epoch/abort), capture-plan (chọn source + delay), window-bounds (clamp workArea), preload whitelist + test — 45 test xanh.
2. [x] `src/action-safety.mjs`: scaleGrid, validateClick/Drag/Key, gameTitleOk, ALLOWED_KEYS + test.
3. [x] `src/game-layout.mjs`: layout 0-1000 canh từ ảnh thật 2560×1440 (shopSlots 307/413/516/621/720 y872, buyXp 202/840, reroll 202/907, opponents x983, augmentCards 293/512/730 y500) + override data/layout.json + test.
4. [x] `src/autoplay-plan.mjs`: policy theo state + advice + kb + memory (mua shop, lên cấp, roll, augment, chờ, stop) + test.
5. [x] Cài `koffi@3.5.1`; viết `src/input-win.mjs`: move/click/drag/key, foreground, focusGame, cursorPos + `scripts/probe-input.mjs` (chỉ đọc, đã chạy thấy foreground "TFT").
6. [x] `src/vision.mjs`: truyền AbortSignal, trả provider/model, `routeInfo()`, `locateAugments()` (toạ độ thẻ augment từ ảnh), map `timeLeftSec` → `planningTimeLeftSec` + test.
7. [x] `src/autoplay.mjs`: runner vòng lặp có log từng bước, test với fake capture/parse/act (5 test).
8. [x] `src/main.mjs`: nối P0 + autoplay (F10, IPC tft:cancel/autoplayStart/autoplayStop, trạng thái, capture window không ẩn overlay, keepOnScreen), renderer nút Auto/Dừng + dòng nơi nhận ảnh + CSP/sandbox + backgroundThrottling:false.
9. [x] Docs: DECISIONS, AGENTS (root), FLOW, GOTCHA, SCRIPTS, OPENSKY (đã áp dụng), AUTOPLAY.
10. [x] Test 65/65 pass + `npm run check` sạch + smoke Electron (userData tạm, renderer loaded, F10 OK, không lỗi preload).
11. [x] Xếp tướng bench→board (place), đeo đồ item→boardSlot carry (equip, nhớ `memory.placements`), carousel `locateCarouselPick`, scout avatar + parseScout + click lại avatar/leaveScout; layout benchSlots 9, boardSlots 16, itemSlots 10 canh từ ảnh thật; prompt parse nhắc bench trái→phải; test 71/71.
12. [ ] Chạy thật với app mới (tắt app cũ rồi `npm start`): anh ViAn vào trận bấm Auto-play/F10; kiểm tra click shop/Mua XP/Đổi lại/augment/place/equip/carousel/scout trong `data/logs/app.log` + `actions.jsonl`; canh lại toạ độ bench/board/item qua `data/layout.json` nếu lệch.
13. [ ] Tinh chỉnh theo log chạy thật: ưu tiên mua/ghép đồ/xếp bài/carousel, xử lý các chỗ model đọc sai hoặc thiếu.
