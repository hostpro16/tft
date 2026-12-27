# EXPERIENCE — Lịch sử ván & tích luỹ kinh nghiệm qua từng ván

> Mục tiêu: **Ván #1 nhiều lỗi → ván #2 ít lỗi hơn → #3, #4, #5, #6 ngày càng chuẩn hơn.**
> Agent phiên sau: đọc file này + `docs/DEBUG.md` trước khi vào ván mới.

## 1. Trigger: user nói gì thì agent làm gì

Khi anh ViAn nói bất kỳ câu nào kiểu:
- *"setup ván mới đi"*
- *"tôi chuẩn bị vào trận này"*
- *"chuẩn bị vào trận"*, *"ván mới nhé"*, *"bắt đầu ván mới"*

→ Agent **chạy ngay** (không cần hỏi lại):
```powershell
node C:\Dev\tft\scripts\setup-match.mjs "ghi chú nếu có"
# hoặc: npm run match:new
```
Rồi đọc output (tóm tắt ván trước + bài học) và nhắn user:
1. Đã setup **Ván #N**, session mới, KB patch gì, đã dọn bao nhiêu ảnh cũ.
2. Những **bài học từ ván trước** cần nhớ (nếu có).
3. Việc của user: **vào trận, chờ tới màn planning (có shop + vàng + vòng 1‑2) rồi bấm ▶ Auto-play / F10**. App đang mở tự nhận marker, **không cần restart app** (nếu vừa sửa code thì phải restart app trước để code mới có hiệu lực — xem `docs/DEBUG.md` mục 4).

**KHÔNG** tự ý đổi `DECISIONS.md` hay xoá lịch sử cũ. **KHÔNG** chạy F5 Nạp tri thức thay user trừ khi KB bị thiếu/cũ nghiêm trọng (script sẽ cảnh báo nếu KB > 1 giờ).

## 2. `setup-match.mjs` làm gì (tất cả tự động)

1. **Media GC**: dọn ảnh cũ trong `data/sessions/` theo hạn mức (mặc định tối đa **300 ảnh / 200 MB / 7 ngày**; mỗi session giữ 10 ảnh mới nhất) — chống đầy ảnh vô hạn.
2. **Prune history**: chỉ giữ **100 ván** gần nhất trong `data/history/` (bài học trong `lessons.jsonl` giữ vĩnh viễn).
3. **Tạo session mới**: `data/sessions/<sessionId>.json` (lobby trống, history trống…).
4. **Tạo marker** `data/next-match.json`: `{sessionId, matchNumber, requestedAt, note, kbPatch, mediaGc, lessonsCount}`.
5. **Cập nhật** `data/history/INDEX.md`.
6. **In tóm tắt**: Ván #N, KB, số ảnh đã dọn, ván trước kết thúc ở đâu, các bài học mới nhất.

### App tự nhận marker thế nào (không cần restart)
- Trong `src/main.mjs`, `applyPreparedMatchIfAny()` gọi `consumePreparedMatch()` (đọc + xoá marker) ở:
  - `ready-to-show` (khi mở app đã có marker sẵn),
  - đầu `startAutoplay()` (F10 / ▶ Auto-play),
  - đầu `doAnalyze()` (F8 / 🎯 Phân tích),
  - đầu `newGame()` (F6 / 🆕 Trận mới).
- Khi nhận marker: chốt ván cũ (`finishMatch("setup ván mới")`), tạo session mới đúng `sessionId`/`matchNumber`, log `[setup] applyPreparedMatchIfAny() áp dụng SETUP VÁN MỚI`, overlay hiện `🆕 Đã setup Ván #N` + `🆕 Trận mới sẵn sàng` và `Ván #N · chưa bật…`. Lượt auto đầu tiên sẽ tạo `data/history/<sessionId>/match.json` (status `playing`) và đánh số Ván #N.

## 3. Quy trình chuẩn qua từng ván

### Trước ván (khi user nói setup)
1. `node scripts/setup-match.mjs "..."`.
2. Đọc `docs/DEBUG.md` (nếu chưa) + output bài học từ script + `data/history/LESSONS.md`.
3. Liệt kê ngắn gọn cho user 1–3 bài học quan trọng nhất của ván trước + nhắc vào trận bấm F10.
4. Nếu vừa sửa code: khởi động lại app đúng cách (chỉ kill main Electron của `C:\Dev\tft`) trước khi user vào trận; log phải có `TFT Quân Sư ready` mới + `F10 → OK`.

### Trong ván (user chơi / báo lỗi)
1. Mỗi lần user báo "lỗi X" hoặc "chạy rồi": đọc log theo **`docs/DEBUG.md`** (app.log lọc `[auto|ERROR|planAutoplay|autoAct|verifyAction|\[setup|history`, `actions.jsonl`, ảnh `auto-*.jpg`).
2. Sửa đúng nguyên nhân, `node --check`, restart app nếu sửa code.
3. **Ghi bài học ngay** khi user sửa/chỉ dẫn (để ván sau không lặp lại):
   ```powershell
   node scripts/history.mjs note "Mô tả lỗi + cách sửa/cách làm đúng" --kind user-fix
   # tự gắn vào ván gần nhất (matchId + matchNumber); thêm --match <id> nếu muốn ván khác
   ```
   Hoặc nếu lỗi do tool tự phát hiện (vd `verifyAction` fail 4 lần, model đọc sai shop, toạ độ lệch): cũng ghi note tương tự.

### Sau ván (user báo xong ván / bấm Trận mới / setup ván kế)
1. `node scripts/history.mjs list` → xem ván vừa rồi (`status: finished`, stopReason, final round/level/gold/hp, số lượt, actions).
2. `node scripts/history.mjs show latest` → xem `match.json` + 15 event cuối.
3. Rút ra **bài học** (2–5 dòng ngắn, cụ thể, có số liệu/toạ độ/lệnh) và ghi bằng `history note` nếu chưa ghi.
4. Cập nhật `docs/GOTCHA.md`/`docs/DEBUG.md`/`src/game-layout.mjs`/`data/layout.json` nếu phát hiện bẫy mới.
5. Ván kế: user nói "setup ván mới đi" → lặp lại mục Trước ván; script sẽ tự in ván trước + bài học để nhắc.

## 4. Cấu trúc dữ liệu lịch sử (`data/history/`)

```
data/history/
  INDEX.md                 # bảng tóm tắt mọi ván + bài học gần nhất (tự sinh)
  LESSONS.md               # bài học tích luỹ, dễ đọc cho agent/user (tự sinh)
  lessons.jsonl            # {ts, kind, matchId, matchNumber, text, evidence}
  <sessionId>/
    match.json             # {id, matchNumber, status: playing|finished, startedAt, endedAt, durationMs, kbPatch, stopReason, final:{roundId,stage,level,gold,hp,screenType}, stats:{iterations,actions,screens}}
    events.jsonl           # match-start, state (mỗi lượt đọc trận), action, autoplay-stop, autoplay-end, match-end
    actions.jsonl          # copy actions thật của ván (click/drag/key/stop/scout)
```
- `match.json` được tạo khi bắt đầu auto/analyze lần đầu của ván; chốt (`status: finished`) khi: F6 Trận mới / setup ván mới / auto dừng do hết trận-màn hình lạ-hành động vô hiệu-quá thời gian / thoát app.
- `events.jsonl` mỗi dòng JSON có `ts` + `type`; `state` ghi `roundId, screenType, level, gold, hp, timeLeft, shop, board, bench, items, offered`.
- Ảnh không lưu trong history (tiết kiệm ổ); ảnh nằm ở `data/sessions/<sessionId>/auto-*.jpg` (10 ảnh gần nhất) và tự bị GC.

## 5. Lệnh lịch sử (CLI)

```powershell
node scripts/history.mjs list                 # danh sách ván (#N, trạng thái, kết thúc, lượt)
node scripts/history.mjs show latest          # chi tiết ván gần nhất + event cuối
node scripts/history.mjs show <id|number>     # ván cụ thể
node scripts/history.mjs lessons              # mọi bài học
node scripts/history.mjs note "nội dung"      # ghi bài học (tự gắn ván gần nhất)
node scripts/history.mjs note "nội dung" --match <id> --number 2 --kind user-fix --evidence "..."
```

## 6. Chống đầy ảnh vô hạn (media GC)

- Module `src/media-gc.mjs`; gọi tự động: sau mỗi lần chụp (tối đa mỗi 60s), lúc khởi động, mỗi giờ, lúc chốt ván, lúc setup ván mới.
- Phạm vi quét: toàn bộ ảnh `.jpg/.jpeg/.png/.webp` trong `data/sessions/**` (mọi session cũ).
- Hạn mức mặc định: **300 ảnh · 200 MB · 7 ngày** (xoá ảnh cũ nhất trước; luôn giữ ảnh mới nhất). Ngoài ra `pruneShots(dir, 10)` giữ tối đa 10 ảnh/session.
- Đổi bằng env: `TFT_MEDIA_MAX_FILES=300`, `TFT_MEDIA_MAX_MB=200`, `TFT_MEDIA_MAX_AGE_DAYS=7`.
- Log: `mediaGc()` / `runMediaGc()` ghi số ảnh đã xoá + còn lại vào `data/logs/app.log`.
- Lưu ý: `docs/assets/ref/*` là ảnh canh toạ độ thủ công (không bị GC); `data/history/**` chỉ chứa JSON/MD.

## 7. Ví dụ một vòng học thật (Ván #1 → #2)

1. Ván #1: user nói "setup ván mới đi" → `setup-match.mjs` tạo Ván #1, in "chưa có bài học nào".
2. Chơi: auto lệch click shop → log `verifyAction ... KHÔNG thấy hiệu lực`; user chỉ "toạ độ shop y phải 897". Agent sửa `game-layout`/`data/layout.json`, rồi:
   `node scripts/history.mjs note "Shop window 2560x1399 nên y chuẩn hoá = 897 (không phải 872)" --kind user-fix`
3. Hết ván, user nói "setup ván mới đi": script tạo Ván #2, in "Ván trước #1: finished ... · Bài học: [Ván #1] Shop y=897". Agent nhắc user bài học đó rồi user vào trận bấm F10 — ván #2 ít lỗi hơn.
4. Lặp lại cho #3, #4, #5, #6: `data/history/INDEX.md` + `LESSONS.md` là bộ nhớ tích luỹ; agent mới đọc là biết ngay ván trước hỏng gì và đã sửa gì.

## 8. Bàn giao phiên (HANDOFF) — ĐỌC ĐẦU TIÊN sau khi compact

> Trạng thái chốt ngày **2026-12-25** (trước khi anh ViAn compact phiên để vào trận thật).

### Đang ở đâu
- **Git:** `origin` = `https://github.com/hostpro16/tft.git`, branch `main`; đã push `first commit` + các commit sau (`git log --oneline -5` để xem mới nhất). Sau mỗi lần sửa code/docs: `git add -A && git commit -m "..." && git push`.
- **App:** Electron đang chạy bản mới nhất (restart sau commit cuối); hotkey F5–F10 OK; KB **TFTSet19 · patch 19.2b** READY.
- **History hiện có:** **#1** là lần test auto-play khi game còn ở **màn hình sảnh/lobby** (`screenType: other` ×5, **0 click**, `status: finished`, lý do “Màn hình không phải TFT quá nhiều lần liên tiếp”). ⇒ **Ván thật đầu tiên sẽ là Ván #2** khi chạy `setup-match.mjs`.
- **Không còn marker** `data/next-match.json` (đã consume/không có). `docs/opensky/` đã xoá; tóm tắt nghiên cứu ở `docs/OPENSKY.md`.
- **Đã có:** auto-play (place/buy/equip/buyXp/reroll/augment/scout/carousel/wait/stop), `verifyAction` (dừng sau 4 hành động vô hiệu), **token-saving** (combat chờ 6s, carousel 2.5s, other 3.5s, planning theo `timeLeftSec`, bỏ qua gọi AI nếu hash ảnh không đổi), media GC (300 ảnh/200MB/7 ngày), history + lessons, setup ván mới bằng marker, overlay thu gọn 300×126 khi auto.

### Khi user nói "setup ván mới đi, tôi chuẩn bị vào trận này" (hoặc tương tự)
1. Chạy ngay: `node scripts/setup-match.mjs` (hoặc `npm run match:new`). Output sẽ là **Ván #2**, kèm bài học (hiện chưa có bài học nào) + ván trước #1.
2. Kiểm tra app còn chạy bản mới không: log `data/logs/app.log` dòng cuối có `TFT Quân Sư ready` gần đây + `F10 → OK`; nếu vừa sửa code thì restart app đúng cách (xem `docs/DEBUG.md` mục 4). Nếu không sửa code: **không cần restart**, app tự consume marker ở F10/F8/F6/ready-to-show.
3. Nhắn user ngắn gọn: đã setup Ván #2, bài học cũ (nếu có), và *"vào trận, chờ tới màn planning có shop + vàng + vòng 1-2 rồi bấm ▶ Auto-play / F10"*.

### Khi user vào trận thật & bấm F10 — theo dõi gì đầu tiên
1. `git -C C:\Dev\tft status` sạch, app đúng pid, log có:
   - `STEP | [setup] applyPreparedMatchIfAny() | áp dụng SETUP VÁN MỚI từ marker` (nếu setup trước đó),
   - `INFO | [history] bắt đầu ghi lịch sử ván | {matchNumber, matchId, ...}`,
   - `STEP | [auto] startAutoplay() | BẮT ĐẦU AUTO-PLAY | {...}` (chú ý log chuẩn có JSON object, không phải `[object Object]` — nếu thấy `[object Object]` là bản runner/main cũ, restart lại).
2. Ảnh chụp phải là **`grabbedFrom: "tft-window"`, `sourceName: "TFT  "`** (không phải VS Code/Chrome/File Explorer/overlay).
3. `parseScreen()` phải ra `screenType: "planning"`, có `roundId` (vd `1-2`), `level`, `gold`, `hp`, `shop`. Nếu ra `other` → mở ảnh `data/sessions/<id>/auto-*.jpg` mới nhất xem có phải sảnh/loading/"Đội của tôi"/màn kết thúc không (xem `docs/DEBUG.md` case study 19:03).
4. `planAutoplay()` ra hành động (`place/buy/buyXp/augment/...`), `autoAct()` log toạ độ **norm + pixel**, `actions.jsonl` có dòng click/drag tương ứng. Lượt sau `verifyAction()` báo `có hiệu lực` hay `KHÔNG thấy hiệu lực (n/4)`.
5. Nếu `verifyAction` fail liên tiếp: xem pixel có lệch UI thật không → sửa `data/layout.json` hoặc `src/game-layout.mjs` (nhớ toạ độ chuẩn hoá 0-1000 theo màn hình chính; window TFT thật 2560×1399 nằm trong màn hình 2560×1440); kiểm tra bằng `TFT_AUTOPLAY_DRY=1` nếu cần.
6. Khi user sửa/chỉ dẫn hoặc tool phát hiện lỗi: ghi ngay `node scripts/history.mjs note "lỗi + cách sửa"` (tự gắn Ván # hiện tại) → `LESSONS.md`.
7. Sau khi sửa code/docs: `npm run check` (+ `npm test` khi sửa logic thuần) → restart app nếu sửa code → báo user bấm F10 lại → `git add -A && git commit && git push`.

### Điểm cần canh kỹ trong ván thật đầu tiên
- **Toạ độ:** shop `(307/413/516/621/720, y=872)`, Mua XP `(202,840)`, Đổi lại `(202,907)`, augment `(293/512/730, y=500)`, bench 9 ô `x=230..726 y=690`, board 16 hex, item 10 ô `x=13 y=268..628` (canh từ ảnh 2560×1440; xem `docs/AUTOPLAY.md`).
- **Thứ tự `bench`** model trả về phải trái→phải (prompt đã nhắc); nếu `place` kéo sai ô → kiểm tra `autoAct` log + ảnh.
- **Scout:** click avatar hàng kế tiếp → chụp/đọc → click lại avatar để về; nếu kẹt màn scout, planner trả `leaveScout` (click avatar vừa xem hoặc Space).
- **Carousel:** vision `locateCarouselPick` chọn tâm tướng ưu tiên rồi click; không thấy thì chờ.
- **Token:** khi plan `wait` sẽ `sleep` thông minh (combat 6s, other 3.5s, planning theo `timeLeftSec`) và bỏ qua gọi AI nếu ảnh hash không đổi; log `tokenSaving()` cuối phiên tổng kết `gọi AI X lần, bỏ qua Y lần` — dùng số này báo user khi cần.
- **Không commit** log/session/history/ảnh runtime (đã có `.gitignore`); chỉ commit code + docs + `data/kb` + `docs/assets/ref`.



### Cập nhật sau khi kết thúc Ván #2 (2026-12-25 19:41)

- Ván #2 đã `finished` trong `data/history/INDEX.md` (kết thúc do người dùng dừng game/đóng TFT; auto đã tắt thủ công trước đó). **Bài học: 3** (xem `data/history/LESSONS.md`). **Ván kế tiếp = Ván #3**.
- Ván #2 thực thi thật: buy 11 (ưu tiên cặp đôi), move orb 19, place 1, scout 1. Chưa từng chạy: buyXp, augment (lỗi tên VN), carousel (lỗi parse/foreground), combine/equip (vision items=[]).
- Đã vá ngay sau Ván #2 (test 24/24 pass): pixel-detect cột đồ, combine+equip, orb guard, augment nameVi/fallback/skip-AI, carousel prompt+retry, re-measure itemSlots/benchSlots.
- **Việc cần canh trong Ván #3:** `itemDetect()` xuất hiện đúng lúc cột đồ có icon; `combine` → `equipLocated` chạy thật & verify;`carousel` không bị đọc thành combat; `orbGuard()` chặn orb ảo; `augment` khớp "Quà Sinh Nhật" → index 0 và click được.
- Còn TODO: bán tướng khi bench đầy, board 28 hex + ưu tiên ô trống từ ảnh, verify ảnh sau place/equip, KB thiếu Corki, 28-32 ảnh/phiên (media GC hiện giữ 10 ảnh/phiên nên khó soi lại).


## Học từ Ván #3 (quan sát anh ViAn chơi tay, 2026-12-25)

- Chi tiết: `docs/OBSERVED-PLAY.md`. Kết quả hạng 8 ở 5-1 (−44 LP, Vàng II), comp Trickshot · Draven · Kai'Sa lvl 7.
- Đã ghi 5 bài học vào `data/history/LESSONS.md` (kind observed-play) và finalize Ván #3.
- Auto đã áp: item crop-read, combine → equip → buy → place → moveUnit (tank trên / carry góc) → buyXp (batch) → reroll không chờ 50 vàng, tempo nhanh (planning 300–1200ms, combat 3000ms).
- TODO học tiếp: ưu tiên component theo build trong carousel/chọn đồ; auto-sell tướng rác khi bench đầy; ưu tiên lắp đồ đúng carry theo `unitItems` của comp.

## Chế độ Học chơi + playbook (2026-12-25)

- Đã build đủ 2 chế độ theo spec `docs/superpowers/specs/2026-12-25-learn-mode-design.md` + plan `docs/superpowers/plans/2026-12-25-learn-mode.md` (commit từ `63b2e31` đến Task 7).
- Overlay 2 nút chính (▶ Tự chơi / 🎓 Học chơi), F4 bật/tắt Học, log `learn()` để debug realtime khi anh nhắn "đang học".
- Sau 1 ván Học: `node scripts/history.mjs result <sessionId> <hạng>` → `node scripts/analyze-learn.mjs <sessionId>` → em đọc `learn/analysis.md`, ghi bài học + cập nhật `data/playbook/index.json`/`PLAYBOOK.md`.
- Việc tiếp theo: chạy thử 1 ván Học thật (anh chơi tay, bấm 🎓 Học chơi rồi nhắn em), kiểm tra inputs/shots/snapshots/analysis, rồi 1 ván Tự chơi xác nhận playbook (logging `playbook()`).

## Chốt phiên 2026-12-25 22:00 (sẵn sàng compact)

- App Electron bản mới nhất đang chạy: **pid 20328**, F4/F5–F10 OK, KB 19.2b.
- **Ván #4 đã setup:** session `g1798232434105`, marker `data/next-match.json` chờ sẵn — anh vào trận tới màn planning rồi bấm **▶ Tự chơi / F10** hoặc **🎓 Học chơi / F4**.
- Ván #3 finished hạng 8 (5-1), 8 bài học; spec `docs/superpowers/specs/2026-12-25-learn-mode-design.md`, plan `docs/superpowers/plans/2026-12-25-learn-mode.md`.
- Luồng học: `history.mjs result` → `analyze-learn.mjs` → `learn/analysis.md` → lessons + `data/playbook/`.
- Test 123/123 pass, `npm run check` OK; chi tiết handoff trong `AGENTS.md` mục "Chốt phiên 2026-12-25 22:00".

## Ván #4 Học chơi hạng 1 — Cổ Điển · Jhin (2026-12-25)

- Chi tiết: `docs/OBSERVED-PLAY.md` mục Ván #4 + `data/history/g1798232434105/learn/analysis.md`. Kết quả: **hạng 1** (6-2, 24 máu), 37 phút, 422 ảnh · 280 snapshot · 267 click · 229 kéo.
- Chốt hướng từ đầu: lõi **Bừa Bộn (Cluttered Mind)** lấp bench 9/9 → +3 XP/vòng (fast 8) + tướng Cổ Điển đầu game → chốt **Cổ Điển**. Tempo Fast 8 @ 4-1, lv9 @ 5-5, giữ HP 52 suốt stage 4; tranh Thresh với nhà Cổ Điển khác → giữ tiền đợi họ bị loại rồi mới roll.
- Đã thêm 8 bài học vào `data/history/LESSONS.md` (7 win-pattern + 1 tool-fix... chi tiết trong lessons.jsonl) và comp `431004` vào `data/playbook/`.
- Tool đã vá sau ván: `scripts/analyze-learn.mjs` import HISTORY_DIR + recompute metrics; `toLayoutNorm()` trong `src/learn-recorder.mjs` (window→layout); `src/main.mjs` race stopLearn; `history.mjs result` finalize match. Test 124/124 pass.

- **Sau khi nhà tranh bị loại (bổ sung từ anh ViAn):** tướng 4 vàng của họ (Thresh, Jhin…) trả lại pool → lúc đó xoay bài rất dễ lên 2★ 4-cost, hoàn thiện board và chốt trận.

## Tổng kết phiên 2026-12-25 + kế hoạch mai (Học chơi tiếp)

- **Ván #4 (Học chơi, anh ViAn tự đánh): HẠNG 1** — kết thúc 6-2 còn 24 máu, 37 phút; hướng **Cổ Điển · Jhin** nhờ lõi **Bừa Bộn (Cluttered Mind)** lấp bench 9/9 +3 XP/vòng + tướng Cổ Điển đầu game → chốt Cổ Điển; Fast 8 @ 4-1, lv9 @ 5-5; tranh Thresh với nhà Cổ Điển khác → giữ tiền đợi họ bị loại (pool 4-cost sạch) rồi mới roll.
- **Kiến thức đã lưu:** **20 bài học** trong `data/history/LESSONS.md`; playbook `data/playbook/index.json` có 2 comp: `431004` Classical · Thresh (Fast 8) và `431022` Trickshot · Draven · Kai'Sa; chi tiết `docs/OBSERVED-PLAY.md` (Ván #4 + thao tác PvE).
- **Rule auto-play mới:** nhặt orb/đồ quái rơi (xanh dương/xám) trước tiên; **rương trên hàng chờ** → `sellBench` kéo bench→shop để mở rương; prompt vision ghi "Rương" vào bench. (TODO: màn chọn vật phẩm sau khi mở rương chưa tự động — cần ảnh thật.)
- **Tool đã vá trong phiên:** `toLayoutNorm()` quy đổi toạ độ window→layout; `classifyInputPoint()` chỉ tính thẻ augment khi `augment_choice`; `analyze-learn.mjs` recompute metrics; race `stopLearn` (learnMaybeShot/Snapshot); `history.mjs result` finalizeMatch; auto `sellBench`. **Test 128/128 pass**, `npm run check` OK.
- **Chi phí/ảnh (số thật):** Học chơi Ván #4 ~730 ảnh tạo ra (giữ 301 ảnh/51.6 MB), 534 lượt AI, 714k token, ~$0.043; Tự chơi Ván #2: 73 ảnh, 144k token, ~$0.057 (chi tiết `docs/ENVIRONMENT.md`).
- **Mai làm gì:** khi anh ViAn vào trận mới → `node scripts/setup-match.mjs` (Ván #5) → bấm **🎓 Học chơi (F4)** → em canh log `learn()` (`docs/DEBUG.md` §3c) → hết trận anh báo hạng → `node scripts/history.mjs result <sessionId> <hạng>` → `node scripts/analyze-learn.mjs <sessionId>` → đọc `analysis.md` + ảnh → ghi lessons + cập nhật playbook (top 4+).
- **App hiện tại:** Electron pid **26824** (bản mới nhất, F4/F10 OK). Không có marker `data/next-match.json`; ván kế tiếp = **Ván #5**.

## Chốt phiên 2026-12-27 (Học chơi Ván #5 + sửa auto-play)

- **Ván #5 (Học chơi, anh ViAn chơi tay): HẠNG 6** (~29 phút, loại ~5-4). Session `g1798399136949` đã `finished`; chi tiết `docs/OBSERVED-PLAY.md` mục Ván #5 + `data/history/g1798399136949/learn/analysis.md`. Encounter **Janna – Cheaper Levels** (giảm 2 XP/cấp). Bài học lớn: **3-way contest** Cổ Điển/Jhin (mình + morzen + VIT SETBUKO) → không dốc vàng đuổi 4-cost; không lên 8 khi chỉ có ~40 vàng; ghép đồ sớm; khi ≥2 nhà khác cùng hướng thì bỏ kế hoạch 2★ 4-cost, pivot sang comp ít tranh dùng chung đồ AD (Trickshot Draven/Kai'Sa, Juggernaut Ashe, Gu Feng Xayah) hoặc chốt Mel/Vladimir. **Đã ghi 11 bài học** vào `data/history/LESSONS.md` (tổng 39).
- **Encounter đã ghi docs:** Janna Cheaper Levels + **Teemo Reroll Subscription** (Ván #6: đầu mỗi stage nhận reroll miễn phí = Stage+2, dồn stage sau) ở `docs/TIMELINE.md` mục 5 + `docs/DATA.md` mục 5b.
- **Ván #6–#10 (test auto-play, chưa chốt kết quả):** gặp nhiều lỗi hạ tầng, đã fix hết:
  1. `win.isFocused()` ảo → guard báo `overlay đang có focus` sai dù TFT foreground → `guardInput()` chỉ tin OS foreground.
  2. OpenRouter hết credit 402 → circuit breaker (nạp credit xong đã **khôi phục OpenRouter ưu tiên**, model `deepseek/deepseek-v4.1-flash-1214` ~1.45s/$0.0002/lượt, fallback `google/gemini-3.1-flash-lite`; OpenCode CLI `deploy/deepseek-v4.1-flash-1214` fallback cuối).
  3. Prompt parse 3.4k ký tự làm model chậm/timeout → rút còn **992 ký tự**; OpenRouter timeout 25s, OpenCode parse timeout 45s.
  4. `applyItemDetection` gọi crop cột đồ mọi màn → chỉ đọc khi `planning`, lỗi nghỉ 20s.
  5. Tất cả model cooldown → `candidateModels()` luôn thử lại model chính; timeout cooldown 20s; `opencode/*-free` 429 quota global.
  6. Lưu ý: chat của em (assistant) dùng chung model deploy với app → khi đang chat nhiều app có thể chậm; để auto chạy một mình (ưu tiên OpenRouter) ổn định hơn.
- **Test:** 128/128 pass; `docs/GOTCHA.md` mục "Auto-play — các bẫy Ván #6–#10"; `docs/DEBUG.md` mục 4b. Git: `origin/main`, commit mới nhất sau khi push.
- **App:** Electron main pid **24392** (bản mới nhất, có OpenRouter ưu tiên). History hiện có các record test auto #6–#10 trạng thái `playing` (do bấm thử khi chưa có game/chưa xong) — không phải ván tính rank; khi anh ViAn muốn chơi ván thật → `node scripts/setup-match.mjs` để tạo marker ván mới rồi mở game, bấm **▶ Tự chơi / F10** (nhớ để TFT foreground, không chat liên tục khi đang auto).
- **TODO còn mở:** auto-sell bench đầy; board 28 hex; KB thiếu Corki/Darius/Riven/Tahm Kench/Caitlyn; vision noise (comp/board/2★); carousel ưu tiên mảnh ghép theo build; màn chọn vật phẩm sau khi mở rương; giảm token/skip vision khi combat.


## Chốt phiên 2026-12-27 tối — bỏ auto-play/Học chơi, quân sư thuần logic

- App chỉ còn **quân sư thuần logic**: bấm **F8 Phân tích** / **F9 Soi lobby** tại thời điểm quan trọng → chụp 1 ảnh, đọc trận, engine gợi ý. Không auto-play, không ghi/log bàn phím-chuột, không koffi, chỉ lưu ảnh thuần.
- Tiết kiệm token: cache ảnh trùng, không tự soi lobby, không narrative LLM, max_tokens 800.
- Test 53/53; docs/DECISIONS.md mục F; README/AGENTS đã cập nhật.
