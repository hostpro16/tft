# AUTOPLAY — Tự click, tự chơi TFT (Windows)

> Đổi hướng 2026-12-25 theo xác nhận của anh ViAn (chấp nhận rủi ro ToS/ban của Riot).
> Thiết kế: `docs/superpowers/specs/2026-12-25-tft-autoplay-design.md` · Kế hoạch: `docs/superpowers/plans/2026-12-25-tft-autoplay-implementation.md`
> Luật an toàn: **AUTO-1…AUTO-5** trong file thiết kế.

## Bật/tắt

1. Mở app (`npm start`), bấm **Nạp tri thức (F5)** tới khi hiện **READY**.
2. Vào trận TFT (để **Borderless / Windowed** vì overlay + input dùng toạ độ màn hình chính 2560×1440).
3. Bấm **▶ Auto-play** trên overlay hoặc **F10**.
   - App tự trả focus về cửa sổ `TFT` trước khi click.
   - Mỗi vòng: chụp ảnh → đọc trận → advisor + policy → click → lặp lại.
4. **Dừng khẩn cấp:** bấm **F10** lần nữa, nút **⏹ Dừng Auto**, nút **Dừng**, hoặc phím **Esc** (khi đang phân tích/soi). Huỷ ngay request AI đang chạy và không gửi thêm input.

## Hiện tại tự làm được gì

| Tình huống | Hành động |
|---|---|
| Planning, shop có tướng thuộc comp mục tiêu (top 3 advisor) | Click mua tối đa 3 ô/lượt (chừa bench 9 ô, chừa 10 vàng từ stage 3 nếu máu ổn) |
| Dưới mốc cấp chuẩn (2-5 lv5, 3-2 lv6, 4-1 lv7…) & đủ vàng | Click **Mua XP** |
| Stage ≥ 4, đủ cấp roll & ≥ 50 vàng, hoặc máu thấp | Click **Đổi lại** |
| Màn hình chọn Augment (2-1 / 3-2 / 4-2) | Chọn thẻ được advisor đề xuất: ưu tiên toạ độ model trả về, fallback bản đồ đã canh (`augmentCards`) |
| Planning, bench có tướng thuộc comp & sân chưa đủ cấp | Kéo tướng từ **bench → board** (hex trung tâm, theo thứ tự đã canh) |
| Có đồ chưa gắn & carry đã được xếp lên sân | Kéo đồ từ **cột đồ bên trái → ô của carry** (2 mảnh ghép tự thành đồ hoàn chỉnh) |
| Planning có thời gian (>10s) & advisor cần scout | Click **avatar lobby** hàng kế tiếp → chờ 0.9s → chụp + đọc bàn đối thủ + ghi lobby → click lại avatar đó để về bàn mình (cooldown 45s) |
| Đang ở màn hình xem bàn đối thủ (scout) | Click lại avatar vừa xem (hoặc Space) để về bàn mình |
| Combat | Chờ (TFT tự đánh) |
| Carousel | Gọi vision tìm tâm tướng ưu tiên trên vòng xoay rồi click; không thấy thì chờ lượt sau |
| Trận kết thúc / màn hình lạ 5 lần liên tiếp | Tự dừng và báo trên overlay |

**Vẫn còn cần canh thật khi chơi:** toạ độ hex sân/bench/đồ là ước lượng từ ảnh 2560×1440 (có thể lệch vài chục pixel; chỉnh qua `data/layout.json`); thứ tự `bench` do model trả về phải đúng trái→phải (đã nhắc trong prompt); carousel dùng vision nên có thể chậm/nhầm unit. Log `autoAct()` + `actions.jsonl` ghi rõ từng drag/click để chỉnh nhanh.

## Bản đồ UI (`src/game-layout.mjs`, chuẩn hoá 0-1000)

Canh từ ảnh thật 2560×1440 (`docs/assets/ref/full-grid.jpg`, `seq/f32-182614.jpg` là màn hình chọn augment):

| Vùng | Toạ độ chuẩn hoá | Ghi chú |
|---|---|---|
| 5 ô shop | x = 307, 413, 516, 621, 720 · y = 872 | tâm thẻ |
| Mua XP | (202, 840) | nút dưới-trái |
| Đổi lại | (202, 907) | nút dưới-trái |
| Avatar lobby | x = 983 · y = 188, 257, 326, 395, 465, 535, 604, 674 | 8 hàng bên phải (chưa dùng) |
| 3 thẻ augment | (293, 500), (512, 500), (730, 500) | trái → giữa → phải |
| 9 ghế dự bị | x = 230, 292, 354, 416, 478, 540, 602, 664, 726 · y = 690 | trái → phải |
| Hex trên sân (16 ô đặt trước) | (428,555) (489,555) (550,555) (436,475) (494,475) (552,475) (442,395) (497,395) (552,395) (448,315) (500,315) (552,315) + 4 ô ngoài | hàng dưới → trên |
| Cột đồ bên trái | x = 13 · y = 268, 308, 348, 388, 428, 468, 508, 548, 588, 628 | trên → dưới |

Ghi đè khi cần mà không sửa code: tạo `data/layout.json`, ví dụ:
```json
{ "buyXp": { "x": 205, "y": 840 }, "reroll": { "x": 205, "y": 907 } }
```
File sai/thiếu sẽ tự quay về bản mặc định.

## Chế độ dry-run (không click thật)

```powershell
$env:TFT_AUTOPLAY_DRY = '1'; npm start
```
Mọi bước vẫn chụp ảnh, vẫn gọi AI, vẫn tính policy và log `DRY-RUN click ...` + toạ độ pixel, nhưng **không gọi `input.click`**. Dùng để kiểm tra toạ độ/log trước khi bật click thật.

## Log để debug (rất quan trọng)

- `data/logs/app.log` — mọi bước, mỗi dòng có `step + tên hàm + message + JSON + ms`:
  - `STEP | [auto 3] autoplayLoop() | bắt đầu vòng | {"iter":3,...}`
  - `OK   | [auto 3] parseScreen() | auto đọc trận: planning 2-1 lv4 vàng0 máu100 | {shop,bench,offered,model,provider,ms,...}`
  - `OK   | [auto 3] planAutoplay() | planning 2-1 lv4 gold0 hp100 → buy, buy | {actions:[{type,shopIndex,name,cost,reason}]}`
  - `STEP | [auto 3] autoAct() | click left tại (785,1255) | {type:"buy",name:"Briar",norm:{x:307,y:872},why:"...",foreground:"TFT"}`
  - `OK   | [auto 3] act() | buy Briar → mua Briar tại (785,1255) | {...}`
  - `INFO | [auto] stopAutoplay() | DỪNG auto-play | {"was":true,"reason":"..."}`
- `data/sessions/<sessionId>/actions.jsonl` — mỗi hành động 1 dòng JSON: `ts, step, kind, action, name, why, norm, pixel, opts, foreground, roundId, level, gold` (và `kind:"stop"` khi dừng).
- `data/sessions/<sessionId>/auto-*.jpg` — ảnh đã gửi cho AI (giữ 10 ảnh gần nhất mỗi trận; toàn bộ ảnh còn bị GC theo hạn mức 300 ảnh / 200MB / 7 ngày — xem `docs/EXPERIENCE.md`).
- `data/history/INDEX.md` + `LESSONS.md` — lịch sử từng ván (#1, #2…) + bài học tích luỹ cho agent phiên sau; setup ván mới bằng `node scripts/setup-match.mjs`.
- `npm run logs` / `npm run logs:err` để xem nhanh. Lỗi ở bước nào sẽ hiện `[step] fn()` + stack.

## Tiết kiệm token (không gọi vision liên tục)

- `smartDelayMs()` trong `src/autoplay-runner.mjs`: combat chờ **6000ms**, carousel **2500ms**, màn `other` **3500ms**, planning theo `planningTimeLeftSec` (>12s: 2200ms, >6s: 1400ms, gấp: 700ms).
- **Bỏ qua gọi AI nếu ảnh không đổi**: runner băm SHA1 ảnh chụp; nếu giống hệt lần trước và đang ở màn thụ động (combat/carousel/other/scout) → không gọi vision, chỉ chờ + log `tokenSaving()`.
- Sau mỗi click/drag vẫn đọc lại ngay (delay ngắn) để verify hiệu lực; cuối phiên log ghi tổng số lần gọi AI / số lần bỏ qua.
- Chỉnh thời gian chờ qua env `TFT_AUTO_COMBAT_WAIT_MS`, `TFT_AUTO_CAROUSEL_WAIT_MS`, `TFT_AUTO_OTHER_WAIT_MS`.

## Kiểm tra nhanh input (không click)

```powershell
node scripts/probe-input.mjs   # đọc màn hình, con trỏ, foreground title, cửa sổ TFT — không di chuyển/click gì
```

## Giới hạn & lưu ý

- Toạ độ pixel = `norm/1000 × kích thước màn hình chính` (2560×1440). Đổi độ phân giải/scale thì cần canh lại `game-layout.mjs` / `data/layout.json`.
- App chỉ gửi input khi: `autoplayActive`, game `TFT` ở foreground, overlay không focus, toạ độ hợp lệ (AUTO-1). Nếu anh click vào overlay hoặc tab khác, auto sẽ báo lỗi "Không gửi input: game không ở foreground" và chờ vòng sau.
- Không retry click lỗi (AUTO-3). Không hỗ trợ fullscreen exclusive (overlay có thể mất / ảnh đen).
- Nhớ đóng bảng "Đội của tôi" (team planner) trong game vì nó che màn hình và vision có thể đọc nhầm.


## Ván #2 fixes (2026-12-25) — đồ, carousel, orb, augment, bố cục

- **Pixel-detect cột đồ (`src/item-detect.mjs`):** `detectItemSlotsFromBitmap()` đo độ sáng trung bình 10 ô đồ trái (x=15, y=271..712 bước ~49); ô sáng (lum>40) = có đồ. `autoAnalyze()` ghép kết quả pixel với `state.items` (bù placeholder "?" nếu vision trả thiếu) → policy luôn biết có đồ để ghép/lắp. Log dấu hiệu: `WARN | itemDetect() | vision bỏ sót đồ — bổ sung theo pixel cột đồ`.
- **Ghép đồ + lắp đồ:** policy ưu tiên `combine` 2 component (nhận diện qua KB `tags` có "component") → thành đồ hoàn chỉnh; đồ hoàn chỉnh/không rõ được lắp bằng `equipLocated` (vision `locateEquip`) hoặc `equip` nếu nhớ vị trí tướng. Verify: items giảm.
- **Orb guard:** `liveOrbs()` lọc orb bị blacklist; runner đếm số lần click `move` cùng ô 40/1000 — 3 lần không giảm orb → blacklist vị trí 60s (`orbGuard()` log WARN). Orb giảm thì reset bộ đếm.
- **Augment:** khớp VN↔EN bằng KB `nameVi` + token overlap; không khớp nữa → fallback chọn thẻ #1 (`augment` index 0) để không bỏ lỡ màn; `smartDelayMs("augment_choice") = 2500ms`; ảnh augment không đổi → skip AI (passive).
- **Carousel:** prompt phân biệt carousel (vòng tròn tướng quanh giữa sàn, không shop → `screenType:"carousel"`, board/bench []); autoAct click `locateCarouselPick`; verify carousel fail không tính failedStreak → vòng sau tự click lại.
- **Layout re-measured:** `itemSlots` x=15, y=271/320/369/418/467/516/565/614/663/712; `benchSlots` x=224..704 bước 60, y=690.

## 2 chế độ: Tự chơi & Học chơi (2026-12-25)

Overlay khi mở app **chỉ có 2 nút chính**: **▶ Tự chơi** (F10) và **🎓 Học chơi** (F4). Nút phụ (F5/F8/F9/F6) ẩn trong mục "Thủ công".

| Chế độ | Làm gì | Dữ liệu |
|---|---|---|
| **Tự chơi** (F10) | Như cũ + đọc **playbook** (data/playbook/index.json): mốc lên cấp, luật roll, thứ tự ghép/lắp đồ, ưu tiên lõi | data/sessions, data/history |
| **Học chơi** (F4) | **Chỉ ghi, KHÔNG gửi input** (autoAct bị chặn khi learnActive). Ghi: ảnh chụp TFT (6s/lần + sau cụm thao tác, trần 300 ảnh/ván), toạ độ chuột + click/kéo/phím (polling 25ms, chỉ khi TFT foreground), snapshot trạng thái (vision mỗi 5s / combat 8s: vòng, máu, vàng, cấp, shop, board, bench, đồ, augment, trait, comp đề xuất). Tự dừng khi hết trận (gameEnded / other×6) hoặc bấm F4/Dừng/setup ván mới. | **data/history/`<id>`/learn/** (không bị pruneOldSessions 5 ngày / mediaGc sessions) |

- Learn files: `learn/{meta.json,inputs.jsonl,snapshots.jsonl,shots/shot-*.jpg,shots/index.jsonl,summary.json,analysis.md,result.json}`.
- GC ảnh học: trần 300 ảnh/ván; `pruneLearnShots` chỉ giữ ảnh **10 ván học gần nhất** (log/summary/analysis giữ theo 100 ván).
- Kết quả trận: `node scripts/history.mjs result <sessionId> <hạng> [--lp N]` → `learn/result.json`.
- Phân tích: `node scripts/analyze-learn.mjs <sessionId> [--placement N]` → `learn/analysis.md` (timeline theo vòng, tempo lên cấp/roll, 2★/3★ đầu tiên, tụt máu, đồ, lõi, vị trí front/back-corner, WIN/MISTAKE PATTERN).
- Vòng tròn học: sau trận em đọc analysis → ghi bài học (`history.mjs note`) + cập nhật `data/playbook/index.json` + `PLAYBOOK.md` (chỉ từ ván top 4+; top 1–2 ưu tiên) → ván tự chơi sau đọc playbook.
- Playbook schema (`data/playbook/index.json`): `{patch, comps:{"<compId>":{levelRounds:{"4":"2-1",...}, roll:{level,fromRound,floorGold}, itemOrder:{Carry:[...], Tank:[...]}, augments:[...], placement, evidence:[...]}}}`. `loadPlaybook()` bỏ qua nếu JSON lỗi / patch khác KB / comp không hợp lệ; `TFT_PLAYBOOK=0` để tắt.
- Env: `TFT_LEARN_SHOT_MS=6000`, `TFT_LEARN_SNAP_MS=5000`, `TFT_LEARN_COMBAT_SNAP_MS=8000`, `TFT_LEARN_MAX_SHOTS=300`, `TFT_LEARN_KEEP_SHOT_MATCHES=10`, `TFT_LEARN_VISION=1` (0 = tắt hẳn vision, chỉ ảnh+input, dừng thủ công), `TFT_PLAYBOOK=1`.
- Log chế độ Học: tag `learn()` — start/dừng, mỗi snapshot (round/máu/vàng/cấp/items/ms), tiến độ 5s (click/kéo/phím/ảnh/snapshot), ảnh chụp (mỗi 10 ảnh), lỗi capture/vision, tổng kết khi dừng.

### Nhặt đồ quái rơi & mở rương trên hàng chờ (2026-12-25)

- **Đồ quái rơi (xanh dương/xám):** `planAutoplay` ưu tiên `move` linh thú tới mọi orb trên sân (trước combine/equip/buy/XP/roll); prompt vision nhắc rõ orb xanh dương/xám + orb trên sân/hàng chờ; orb guard bỏ qua orb ảo sau 3 lần.
- **Rương đồ trên hàng chờ (bench):** prompt vision ghi `"Rương"` vào `bench` đúng vị trí; `isChestName()` nhận diện Rương/chest/hòm; `planAutoplay` trả action `sellBench` (ưu tiên ngay sau orb, trước ghép/lắp đồ) → `autoAct` kéo `benchSlot → shop` để bán rương, mở ra vật phẩm lẻ/hoàn chỉnh; `verifyAction` ok khi bench giảm / items tăng / hết rương.
- **TODO:** màn **chọn vật phẩm sau khi mở rương** (loot choice) chưa có parse/click tự động — cần ảnh thật khi gặp để canh toạ độ & thêm screenType.
