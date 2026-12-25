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
