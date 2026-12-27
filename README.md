# TFT Quân Sư 🎮

Tool **auto-play + quân sư** cho Teamfight Tactics (Set 19) trên Windows: tự chụp màn hình game → AI đọc trận → đối chiếu kho tri thức MetaTFT → **tự click, tự chơi một ván** và hiển thị lời khuyên trên overlay nhỏ gọn.

> ⚠️ **Cảnh báo:** tự động gửi chuột/phím vào TFT có thể vi phạm điều khoản sử dụng của Riot Games và có rủi ro khoá tài khoản. Dùng cho mục đích cá nhân/học tập, tự chịu rủi ro. Tool không đọc bộ nhớ game, không sửa file game.

## Tính năng

- **Auto-play một ván** (F10 / ▶ Auto-play): mua tướng theo comp, Mua XP theo mốc cấp, Đổi lại, chọn Augment theo advisor, kéo tướng bench → board, đeo đồ cho carry, chọn unit carousel, tự soi lobby rồi quay về. Combat TFT tự đánh.
- **Dừng khẩn cấp 1 bước:** F10 lần nữa hoặc nút ⏹ Dừng Auto / Dừng.
- **Overlay nhỏ gọn:** mặc định 340px, tự thu còn ~300×126px khi auto-play; nút ▾ mở rộng xem lời khuyên; nút ẩn F7.
- **Kho tri thức MetaTFT** tự đồng bộ: Set 19, patch mới nhất, filter Ranked · Last 3 Days · Diamond+ · Top 4 Rate · bỏ Situational.
- **AI đọc ảnh:** OpenRouter (`deepseek/deepseek-v4.1-flash-1214`, ưu tiên; fallback `google/gemini-3.1-flash-lite`) hoặc OpenCode CLI local (`deploy/deepseek-v4.1-flash-1214`) khi OpenRouter hết credit/lỗi; fallback lẫn nhau qua cooldown model.
- **Log & debug cực chi tiết:** `data/logs/app.log`, `data/sessions/<trận>/actions.jsonl`, ảnh `auto-*.jpg`.
- **Lịch sử ván + bài học tích luỹ:** mỗi ván (#1, #2…) có `match.json`, `events.jsonl`, `INDEX.md`, `LESSONS.md`; setup ván mới bằng 1 lệnh.
- **Chống đầy ảnh vô hạn:** media GC tự xoá ảnh cũ (mặc định 300 ảnh / 200MB / 7 ngày).
- **Tiết kiệm token:** giãn nhịp gọi vision theo màn hình (combat 6s, carousel 2.5s, other 3.5s, planning theo đồng hồ) và bỏ qua gọi AI nếu ảnh không đổi.

## Yêu cầu

- Windows 10/11, Node.js **24+**, Electron 45 (devDependency).
- Game TFT để **Borderless / Windowed** (overlay + toạ độ click chuẩn hoá trên màn hình chính; bảng toạ độ canh cho 2560×1440 — đổi được qua `data/layout.json`).
- Biến môi trường `OPENROUTER_API_KEY` (cần credit) cho đường vision nhanh nhất (~1.5s/lượt); nếu hết credit/lỗi mạng app tự fallback sang OpenCode CLI local (`deploy/deepseek-v4.1-flash-1214`).

## Cài đặt & chạy

```powershell
npm install            # hoặc npm ci --ignore-scripts rồi node node_modules/electron/install.js nếu thiếu binary Electron
npm start              # mở overlay, tự nạp KB nếu cần; chờ pill READY (F5 để nạp lại)
```

1. **Setup ván mới** (trước khi vào trận — hoặc nói với agent *"setup ván mới đi"*):
   ```powershell
   npm run match:new
   # hoặc node scripts/setup-match.mjs "ghi chú"
   ```
   → dọn ảnh cũ, tạo session + marker, in Ván #N + bài học ván trước. App đang mở tự nhận, không cần restart.
2. Vào trận, chờ màn **planning** (có shop + vàng + vòng 1-2) rồi bấm **F10 / ▶ Auto-play**.
3. Dừng: **F10** lần nữa hoặc nút **Dừng**.
4. Thủ công (F5 Nạp tri thức · F8 Phân tích · F9 Soi lobby · F6 Trận mới · F7 Ẩn/hiện) nằm trong mục "Thủ công" ẩn.

### Chạy thử không click thật (dry-run)

```powershell
$env:TFT_AUTOPLAY_DRY = '1'; npm start
```

### Lịch sử ván & bài học

```powershell
npm run history -- list
npm run history -- show latest
npm run history -- lessons
npm run history -- note "lỗi/cách sửa"
```

## Cấu trúc nhanh

```
src/main.mjs              Electron main: overlay, hotkey, chụp ảnh, IPC, auto-play, history, media GC
src/renderer/             UI overlay (CSP, compact mode)
src/vision.mjs            vision + provider fallback + locateAugments/Carousel/Equip
src/advisor.mjs           engine quân sư (thuần, có test)
src/autoplay-plan.mjs     policy auto-play (thuần, có test)
src/autoplay-runner.mjs   vòng lặp auto-play (verifyAction, memory placements)
src/input-win.mjs         koffi FFI user32 (click/drag/key/focus/gameBounds)
src/game-layout.mjs       toạ độ UI chuẩn hoá 0-1000 + override data/layout.json
src/history.mjs           lịch sử ván + bài học
src/media-gc.mjs          chống đầy ảnh vô hạn
src/match-setup.mjs       prepare/consume marker data/next-match.json
scripts/sync-meta.mjs     đồng bộ KB MetaTFT → data/kb
scripts/setup-match.mjs   setup ván mới
scripts/history.mjs       CLI lịch sử/bài học
data/kb/                  kho tri thức JSON (commit)
```

## Tài liệu (living docs)

| Muốn biết | Đọc |
|---|---|
| Chỉ mục dự án + quy ước agent | [AGENTS.md](AGENTS.md) |
| Cách debug auto-play bằng log (bắt buộc khi có lỗi) | [docs/DEBUG.md](docs/DEBUG.md) |
| Setup ván mới, lịch sử ván, bài học tích luỹ | [docs/EXPERIENCE.md](docs/EXPERIENCE.md) |
| Chạy auto-play, bản đồ toạ độ UI, dry-run | [docs/AUTOPLAY.md](docs/AUTOPLAY.md) |
| Luồng quân sư + auto-play + lịch sử | [docs/FLOW.md](docs/FLOW.md) |
| Lệnh, script, biến môi trường | [docs/SCRIPTS.md](docs/SCRIPTS.md) |
| Timeline ván TFT Set 19 | [docs/TIMELINE.md](docs/TIMELINE.md) |
| API MetaTFT & schema KB | [docs/DATA.md](docs/DATA.md) |
| Quyết định đã chốt / còn chờ | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Bẫy & lỗi đã gặp | [docs/GOTCHA.md](docs/GOTCHA.md) |
| Nghiên cứu tham chiếu Opensky | [docs/OPENSKY.md](docs/OPENSKY.md) |
| Môi trường máy | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) |
