# TFT Quân Sư 🎮 (chế độ quân sư thuần)

Tool **quân sư** cho Teamfight Tactics (Set 19) trên Windows: khi anh bấm F8/F9, app **chụp 1 ảnh màn hình game** → AI đọc trận → engine logic đối chiếu kho tri thức MetaTFT → hiển thị gợi ý trên overlay nhỏ gọn.

> App **không tự chơi, không gửi chuột/phím vào game, không ghi log bàn phím/chuột**. Chỉ chụp ảnh khi anh chủ động bấm và lưu ảnh thuần vào `data/sessions/<trận>/`.

## Tính năng

- **🎯 Phân tích (F8):** chụp 1 ảnh tại thời điểm anh muốn (planning, augment, carousel, sau khi roll…) → đọc trận → gợi ý comp, carry, đồ, augment, việc nên làm ngay.
- **👁 Soi lobby (F9):** chụp 1 ảnh bàn đối thủ đang xem → nhận diện comp đối thủ → cập nhật cảnh báo tranh bài.
- **Engine quân sư thuần logic** (`src/advisor.mjs`): không gọi thêm LLM để viết lời khuyên; mọi lời khuyên tính từ state + KB MetaTFT + playbook.
- **Ảnh thuần:** lưu ảnh JPG vào `data/sessions/<trận>/` (giữ 10 ảnh/session, media GC tự dọn ảnh cũ).
- **Tiết kiệm token:**
  - Không polling nền — chỉ gọi vision đúng lúc anh bấm F8/F9.
  - Bấm F8 khi ảnh giống hệt lần trước → dùng lại kết quả, **không gọi vision**.
  - Không tự soi lobby (bấm F9 thủ công từng đối thủ).
  - Không gọi narrative LLM; `max_tokens` vision giảm còn 800.
  - `data/kb/` + playbook đọc local, không tốn token.
- **Kho tri thức MetaTFT** tự đồng bộ: Set 19, patch mới nhất, filter Ranked · Last 3 Days · Diamond+ · Top 4 Rate · bỏ Situational.
- **AI đọc ảnh:** OpenRouter (`deepseek/deepseek-v4.1-flash-1214`, ưu tiên; fallback `google/gemini-3.1-flash-lite`) hoặc OpenCode CLI local (`deploy/deepseek-v4.1-flash-1214`) khi OpenRouter hết credit/lỗi; fallback qua cooldown model.
- **Lịch sử ván + bài học tích luỹ:** `data/history/INDEX.md`, `LESSONS.md`, `data/playbook/`.

## Yêu cầu

- Windows 10/11, Node.js **24+**, Electron 45 (devDependency). Không còn phụ thuộc `koffi`.
- Game TFT để **Borderless / Windowed**.
- Biến môi trường `OPENROUTER_API_KEY` (cần credit) cho đường vision nhanh nhất (~1.5s/lượt); nếu hết credit/lỗi mạng app tự fallback sang OpenCode CLI local.

## Cài đặt & chạy

```powershell
npm install
npm start              # mở overlay, tự nạp KB nếu cần; chờ pill READY (F5 để nạp lại)
```

1. (Tuỳ chọn) Setup ván mới: `npm run match:new` — dọn ảnh cũ, tạo session + marker, in Ván #N + bài học ván trước.
2. Vào trận, tại **thời điểm quan trọng** (planning có shop + vàng + đồng hồ; màn chọn augment; carousel; sau khi roll lớn) bấm **🎯 Phân tích (F8)**.
3. Mở bàn đối thủ → bấm **👁 Soi lobby (F9)** nếu muốn cập nhật lobby.
4. Phím khác: **F5** nạp tri thức · **F6** trận mới · **F7** ẩn/hiện overlay · nút **Dừng** để huỷ chụp/đọc đang chạy.

### Hand mới (MCP + Jev) — nền cho tự chơi sau này

```powershell
node scripts/hand-test.mjs info          # client rect + profile (không gửi input)
node scripts/hand-test.mjs selftest      # self-test toạ độ (u,v) <-> pixel
node scripts/hand-calibrate.mjs          # ghi mẫu kéo-thả thật trong TFT → profile
node scripts/hand-mcp.mjs                # MCP stdio server (click_at/drag/press_key/scroll/jev_decide…)
node scripts/hand-test.mjs log --errors  # đọc 500 dòng cuối data/logs/hand-flow.jsonl
```
Chi tiết: [docs/HAND.md](docs/HAND.md).

### Lịch sử ván & bài học

```powershell
npm run history -- list
npm run history -- show latest
npm run history -- lessons
npm run history -- note "lỗi/cách sửa"
```

## Cấu trúc nhanh

```
src/main.mjs              Electron main: overlay, hotkey, chụp ảnh, IPC, history, media GC
src/renderer/             UI overlay (CSP, compact mode)
src/vision.mjs            vision + provider fallback (parseScreen / parseScout)
src/advisor.mjs           engine quân sư thuần logic (có test)
src/playbook.mjs          playbook từ ván top (advisor dùng)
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
| Cách debug bằng log | [docs/DEBUG.md](docs/DEBUG.md) |
| Setup ván mới, lịch sử ván, bài học | [docs/EXPERIENCE.md](docs/EXPERIENCE.md) |
| Luồng quân sư | [docs/FLOW.md](docs/FLOW.md) |
| Lệnh, script, biến môi trường | [docs/SCRIPTS.md](docs/SCRIPTS.md) |
| Timeline ván TFT Set 19 | [docs/TIMELINE.md](docs/TIMELINE.md) |
| API MetaTFT & schema KB | [docs/DATA.md](docs/DATA.md) |
| Quyết định đã chốt | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Bẫy & lỗi đã gặp | [docs/GOTCHA.md](docs/GOTCHA.md) |
| Môi trường máy | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) |
