# DEBUG — Cách debug tool TFT Quân Sư (bắt buộc đọc cho agent phiên sau)

> Mục tiêu: **log trước, đoán sau**. Mọi kiến thức debug quan trọng nằm ở đây để agent phiên sau không phải mò lại.
> Liên quan: `docs/AUTOPLAY.md` (cách chạy), `docs/GOTCHA.md` (bẫy đã gặp), `docs/FLOW.md` (luồng), `docs/SCRIPTS.md` (lệnh), `docs/OPENSKY.md` (nghiên cứu tham chiếu).

## 1. Log nằm ở đâu & đọc gì

| File | Nội dung |
|---|---|
| `data/logs/app.log` | Mọi bước của app: hotkey, sync KB, analyze, scout, **auto-play từng vòng**, lỗi kèm stack. Format: `YYYY-MM-DD HH:mm:ss.mmm \| LEVEL \| [step] fn() \| message \| {json}` |
| `data/sessions/<sessionId>/actions.jsonl` | Từng hành động thật (hoặc DRY-RUN): click/drag/key/stop/scout. Có `ts, step, kind, action, name, why, norm, pixel/from/to, foreground, roundId, level, gold` |
| `data/sessions/<sessionId>/auto-*.jpg` | Ảnh mới nhất gửi model trong auto-play (giữ 10 ảnh) |
| `data/sessions/<sessionId>/shot-*.jpg`, `scout-*.jpg` | Ảnh của chế độ Phân tích / Soi lobby thủ công |
| `data/sessions/<sessionId>.json` | Trạng thái trận đã lưu: `lobby`, `opencodeSessionId`, `lastAdvice`, `history` |

Level trong `app.log`: `STEP` (vào bước), `OK` (xong), `WARN` (bất thường nhưng tiếp tục), `ERROR` (có stack), `INFO`.

**Token saving (2026-12-25):** runner không gọi vision liên tục nữa — giãn nhịp theo màn hình (`smartDelayMs`: combat 6000ms, carousel 2500ms, other 3500ms, planning theo `timeLeftSec`) và **bỏ qua gọi AI khi ảnh hash giống hệt lần trước** ở màn thụ động. Log dấu hiệu: `STEP | [auto #N] tokenSaving() | ảnh không đổi (...) — bỏ qua gọi AI`, `INFO | [auto #N plan] tokenSaving() | chờ thông minh ...`, cuối phiên `INFO | [auto] tokenSaving() | tổng kết token: gọi AI X lần, bỏ qua Y lần`. Env: `TFT_AUTO_COMBAT_WAIT_MS`, `TFT_AUTO_CAROUSEL_WAIT_MS`, `TFT_AUTO_OTHER_WAIT_MS`, `TFT_AUTOPLAY_MAX_MS`.

### Lệnh đọc nhanh (PowerShell, chạy từ `C:\Dev\tft` hoặc đường dẫn tuyệt đối)

```powershell
# 80 dòng cuối / chỉ lỗi cảnh báo
npm run logs
npm run logs:err

# 300 dòng cuối, lọc đúng vòng auto-play
Get-Content C:\Dev\tft\data\logs\app.log -Encoding UTF8 -Tail 300 |
  Select-String -Pattern '\[auto|parseScreen\(\)|planAutoplay|autoAct\(|verifyAction|ERROR|WARN|startAutoplay|stopAutoplay|cancelRun'

# Chỉ các dòng của vòng auto và vài dòng sau
Get-Content C:\Dev\tft\data\logs\app.log -Encoding UTF8 | Select-String -Pattern 'auto #|startAutoplay|stopAutoplay' | Select-Object -Last 60

# actions.jsonl mới nhất
$latest = Get-ChildItem C:\Dev\tft\data\sessions -Recurse -Filter actions.jsonl |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
$latest.FullName
Get-Content -Encoding UTF8 $latest.FullName -Tail 30
```

## 2. Quy trình debug 5 bước (làm đúng thứ tự)

### Bước 1 — Chắc chắn đang chạy đúng bản & đúng tiến trình
```powershell
Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
  Where-Object { $_.CommandLine -like '*C:\Dev\tft*' -and $_.CommandLine -notmatch '--type=' } |
  Select-Object ProcessId, CommandLine
```
- Log khởi động phải có: `INFO | app | === TFT Quân Sư ready === | {"pid":...,"electron":"45.8.2"}` và `registerHotkeys() | F5..F10 → OK`, `OK | [createWindow()] renderer loaded`.
- Nếu `F7/F8/... → FAIL`: **app cũ vẫn đang chạy giữ hotkey** (hoặc app khác chiếm phím). Tắt đúng main Electron của `C:\Dev\tft` rồi mở lại; không kill nhầm mọi `electron.exe` (VS Code, OpenCode cũng là Electron).
- **Cảnh báo phiên song song:** nếu nhiều agent cùng sửa project, file có thể bị ghi đè lẫn nhau. Kiểm tra `LastWriteTime` của `src/main.mjs`, `src/autoplay*.mjs`, `src/input*.mjs` và xem `main.mjs` đang import file nào (`runAutoplayLoop` từ `autoplay-runner.mjs`/`autoplay.mjs`). Tránh ghi đè mù; nếu thấy file lạ xuất hiện (vd `src/input.mjs`) hãy đọc trước khi xóa/sửa.

### Bước 2 — Đọc `app.log` theo trình tự vòng auto
Một vòng chuẩn thường có:
1. `STEP | [auto ...] ... bắt đầu vòng` / `vào vòng lặp auto-play`
2. `captureToFile()` → `sources` + `đã lưu ảnh ... từ cửa sổ game "TFT  "` (`grabbedFrom: "tft-window"`, `hiddenOverlay: false`) hoặc fallback `"screen"` (có `ẩn overlap tạm` + `hiddenOverlay: true`)
3. `parseScreen()` → `OpenRouter answered in Xms` / `OpenCode answered` + `state đã đọc {screenType, roundId, level, gold, hp, shop, board, augmentsOffered, timeLeft, model}`
4. `[advisor] analyze()` → `topComp`, `finalComp`, `augmentPick`, `scoutNeed`
5. `planAutoplay()` → `kế hoạch: buy:Briar → ...` hoặc `wait`/`stop` kèm `reason`, state rút gọn (`roundId, screenType, level, gold, hp`)
6. `autoAct()` → `click left tại (px,py)` / `drag (x1,y1) → (x2,y2)` + `norm`, `why`, `foreground`, `fromModel`
7. `act()` → kết quả (`mua Briar tại ...`, `kéo ... bench# → board#`)
8. Lượt sau: `verifyAction()` (nếu bản chạy có) → `có hiệu lực` hoặc `KHÔNG thấy hiệu lực (n/4)`; đủ 4 lần liên tiếp thì tự dừng.
9. Kết thúc: `stopAutoplay() | DỪNG auto-play | {was, reason}` và `actions.jsonl` có dòng `kind:"stop"`.

Nếu thiếu bước nào → lỗi nằm ở bước trước nó; đọc dòng `ERROR` ngay sau đó (có `at ...stack`).

### Bước 3 — Đối chiếu `actions.jsonl`
- **Không có dòng click nào** mà policy không phải `wait` → lỗi ở `autoAct`/`inputAllowed` (xem `foreground` trong log) hoặc IPC.
- **Có click nhưng pixel sai** → xem `norm` + `pixel`; với layout chuẩn 2560×1440: shop x≈307/413/516/621/720 × 2.56 → 786/1057/1321/1590/1843; y≈872 × 1.44 → 1256. So với log `click ... tại (...)`.
- `foreground` phải là `TFT` (không phải `TFT Quân Sư`, `tft - File Explorer`, VS Code).

### Bước 4 — Xem ảnh mới nhất
- Mở `data/sessions/<sessionId>/auto-*.jpg` mới nhất (hoặc copy vào `docs/assets/ref/` rồi xem bằng tool đọc ảnh có hỗ trợ ảnh). Đối chiếu xem model đọc đúng `screenType`, `roundId`, `level`, `gold`, `shop`, `bench`, `augmentsOffered` không.
- Ảnh game chụp trong trận thật thường 1280×700 (window source 2560×1399) hoặc 1280×720 (screen fallback).
- Cần canh toạ độ: dùng ảnh grid mẫu `docs/assets/ref/full-grid.jpg` (toàn màn hình), `board-bench-grid.jpg`, `left-items.jpg`, `augment-choice.jpg`. Có thể vẽ grid 0-1000 bằng PowerShell System.Drawing (xem lịch sử; vẽ đường mỗi 50/100 normalized + toạ độ).

### Bước 5 — Phân loại & sửa
| Triệu chứng trong log | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `screenType: "other"`, `roundId: null`, plan `wait` lặp lại | **Game đang ở sảnh/lobby/màn hình chính ("BẮT ĐẦU", "XẾP HẠNG"), loading, bảng "Đội của tôi", hoặc màn kết thúc** — không phải lỗi auto | Vào trận thật tới màn planning (có shop/vàng/vòng 1‑2) rồi F10 lại. Sau 5 lần `other` liên tiếp tool tự dừng |
| `Không gửi input: game không ở foreground` / `overlay đang có focus` | Người dùng đang click overlay/VS Code, game bị minimize | Bấm vào cửa sổ game rồi F10 lại; `startAutoplay` cố `focusGame` nhưng Windows có thể từ chối; log `foreground.title` để xác nhận |
| `click ... tại (x,y)` nhưng `verifyAction ... KHÔNG thấy hiệu lực` | Toạ độ lệch (đổi độ phân giải/scale, cửa sổ game lệch, layout calibrate theo 2560×1440 nhưng máy khác) | So `norm`+`pixel` với UI thật trong ảnh `auto-*.jpg`; ghi đè `data/layout.json`; chạy `TFT_AUTOPLAY_DRY=1` để test không click |
| `planAutoplay ... wait` dù đang planning | Shop không có tướng thuộc comp, bench đầy, không đủ vàng (chừa 10 vàng từ stage 3), đang chờ scout cooldown, hoặc level đã đủ mốc | Đọc `reason` trong dòng log; đây thường là hành vi đúng; muốn ép click thì sửa policy `src/autoplay-plan.mjs` |
| Model trả `shop`/`board`/`bench` rỗng hoặc sai | Ảnh mờ/che (bảng đội), prompt bị phình, model lỗi | Xem `auto-*.jpg`; prompt giữ ngắn (`src/prompts.mjs`); tránh thêm field làm model chậm/timeout |
| `parseScreen` toàn `timeout`/`ERROR` | OpenCode CLI 429/quota, OpenRouter lỗi mạng/key | Xem dòng `openRouterChat` / `runOpenCode` ngay trước; thử `npm run smoke:pipeline` |
| `Cancel`/`Dừng` nhưng vẫn thấy click mới | Kiểm tra log sau dòng `stopAutoplay/cancelRun`: phải không còn `autoAct()` nào; nếu còn là bug guard | Đối chiếu `abort`/`epoch`; báo lại kèm đoạn log |
| `F10` không phản hồi | App cũ giữ hotkey F10 hoặc app chưa chạy | Xem Bước 1; `registerHotkeys() F10 → OK`; thử nút ▶ Auto-play trên overlay; xem `ipc | tft:autoplayStart` |
| Overlay chiếm chỗ / che game | Cửa sổ đang mở rộng | Thu gọn bằng nút `▴/▾`; auto-play tự thu còn ~300×126 |
| Toạ độ click vào taskbar/nút sai | `gameBounds` khớp nhầm cửa sổ (overlay `TFT Quân Sư`, `tft - File Explorer`, cửa sổ minimize x=-32000) | `TFT_WINDOW_RE` phân biệt hoa/thường, chỉ `TFT`, `Teamfight Tactics`, `League of Legends`; kiểm tra `node scripts/probe-input.mjs` → `tft bounds` phải là rect game thật (khi game mở: x≈0,y≈0,2560×~1399) |

## 3. Case study thật (2026-12-25 19:03) — "Auto chạy mà không click gì"

Log ghi:
```
19:03:17 startAutoplay() trả focus về game
19:03:17 runAutoplayLoop() vào vòng lặp auto-play
19:03:22 parseScreen() OpenRouter answered → state: screenType:"other", roundId:null, level:null, gold:null, hp:null, shop:[], board:[]
19:03:22 planAutoplay() kế hoạch: wait | reason "Màn hình hiện tại không phải planning/combat — chờ."
19:03:29 parseScreen() → other ... planAutoplay wait
19:03:35 parseScreen() → other ... planAutoplay wait
19:03:40 stopAutoplay() DỪNG auto-play | {"was":true,"reason":"nút Dừng Auto"}
19:03:41 runAutoplayLoop() kết thúc auto-play | {"stopped":false,"iterations":4,"reason":"aborted"}
```
Kết luận: **không phải bug auto-play**. Ảnh chụp là màn hình chính/lobby TFT ("XẾP HẠNG" / nút "BẮT ĐẦU"), không phải trận đang chơi → vision trả `other`, policy đúng đắn `wait`, **0 click được gửi**, `actions.jsonl` chỉ có 1 dòng `kind:"stop"`.
Bài học: khi user báo "auto không làm gì", **việc đầu tiên là xem `screenType` trong log + ảnh `auto-*.jpg`**, đừng vội sửa policy. Nếu `other` → nhắc user vào trận thật rồi F10 lại.

## 4. Chạy an toàn để debug (không làm hỏng trận của user)

- **Dry-run**: `$env:TFT_AUTOPLAY_DRY='1'; npm start` → log ghi `DRY-RUN click/drag ...` + toạ độ pixel, **không gửi chuột/phím thật**; KHÔNG gọi `focusGame`, KHÔNG click scout thật.
- **Smoke Electron với profile riêng** (không đụng app user đang mở):
  ```powershell
  $env:TFT_SMOKE='1'; & 'C:\Dev\tft\node_modules\electron\dist\electron.exe' '--user-data-dir=C:\Users\hostp\AppData\Local\Temp\opencode\tft-smoke' 'C:\Dev\tft'; Remove-Item Env:TFT_SMOKE
  ```
  Chụp thử ảnh game hiện tại (kể cả khi game đang bị che): dùng `TFT_SMOKE_CAPTURE='1'` với userData tạm; ảnh lưu `data/sessions/<id>/smoke-*.jpg`.
- **Restart app đúng cách** (chỉ kill tiến trình main của project, không kill hết electron):
  ```powershell
  $main = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*C:\Dev\tft*' -and $_.CommandLine -notmatch '--type=' }
  $main | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep 2
  Start-Process 'C:\Dev\tft\node_modules\electron\dist\electron.exe' 'C:\Dev\tft' -WorkingDirectory 'C:\Dev\tft'
  ```
- **Probe input (chỉ đọc)**: `node scripts/probe-input.mjs` → screen metrics, cursor, foreground title, TFT bounds. Kiểm tra `tft bounds.title` đúng `"TFT"` (không phải `TFT Quân Sư`), rect không phải `-32000` (game đang minimize).
- Trước khi báo user bấm F10: app mới chạy đúng pid, `F10 → OK`, KB `READY` (19.2b), game ở planning (có shop/vàng), overlay đang thu gọn.
- Sau khi user bấm: đợi ~10–15s rồi đọc log theo checklist mục 2; tóm tắt cho user bằng tiếng Việt: đã làm gì, có lỗi gì, cần user làm gì tiếp.

## 5. Những thứ dễ vỡ khi sửa code (review nhanh)

- `src/capture-plan.mjs`: `TFT_WINDOW_RE` **phân biệt hoa/thường** (`/^(?:TFT|Teamfight Tactics|League of Legends)\b/`) vì File Explorer project tên `tft - File Explorer` và overlay tên `TFT Quân Sư`; `OUR_WINDOW_RE` loại overlay. `hideOverlayDelay("tft-window") = 0` (window source không chứa overlay), `"screen" = 120ms`.
- `src/input-win.mjs`: `findGameWindow` loại overlay; `gameBounds` trả rect screen-pixel, trả `null` nếu cửa sổ minimize (`x ≤ -30000`); `focusGame` dùng `SW_RESTORE (9)`; `click(x,y,{button,count})` dùng `SetCursorPos + mouse_event`; `drag` nội suy 380ms.
- `src/action-safety.mjs`: `inputAllowed` chỉ cho gửi input khi active + game title khớp + overlay không focus; `ALLOWED_KEYS` whitelist.
- `src/game-layout.mjs`: toạ độ chuẩn hoá 0‑1000; override qua `data/layout.json`; `mergeLayout` ném lỗi nếu sai độ dài/điểm. Bản đồ hiện tại canh trên 2560×1440: shop x=307/413/516/621/720 y=872; Mua XP (202,840); Đổi lại (202,907); augment (293/512/730, y=500); bench 9 ô x=230..726 bước 62, y=690; board 16 hex; item 10 ô x=13, y=268..628.
- `src/autoplay-plan.mjs`: policy thuần (không import Electron); thứ tự ưu tiên place → buy → equip → buyXp → reroll/lowHp → scout → wait; nhắc lại test `test/autoplay-plan.test.mjs` khi đổi.
- `src/autoplay-runner.mjs` / `src/autoplay.mjs`: `autoplay.mjs` có thể chỉ là re-export hoặc planner tùy phiên; `main.mjs` phải import đúng `runAutoplayLoop`. Đọc file trước khi sửa nếu có phiên song song.
- `src/preload.cjs`: whitelist kênh IPC cố định; thêm hàm phải thêm vào test `test/preload.test.mjs` + preload thật.
- `src/logger.mjs`: nhớ `log.step(step, fn, msg, dataObj)` — truyền **object** làm tham số 4 (nếu truyền object vào tham số 3 sẽ in `[object Object]` như log cũ 19:03); `traced(step, fn, data, fn)` ghi cả thời gian.

## 5b. Lịch sử ván, bài học & setup ván mới (xem thêm `docs/EXPERIENCE.md`)

- **Setup ván mới:** user nói "setup ván mới đi" → chạy `node scripts/setup-match.mjs` (hoặc `npm run match:new`). Script dọn ảnh cũ (media GC), prune history (giữ 100 ván), tạo `data/sessions/<id>.json` + marker `data/next-match.json`, in Ván #N + ván trước + bài học. App tự consume marker ở `ready-to-show` / `startAutoplay` / `doAnalyze` / `newGame` — log có `[setup] applyPreparedMatchIfAny() áp dụng SETUP VÁN MỚI`.
- **Trong/sau ván:** `data/history/INDEX.md` (bảng mọi ván), `LESSONS.md` (bài học), `lessons.jsonl`, `data/history/<id>/{match.json,events.jsonl,actions.jsonl}`. Log `app.log` có `history | bắt đầu ghi lịch sử ván`, `history | chốt lịch sử ván`, `mediaGc()`.
- **Ghi bài học:** `node scripts/history.mjs note "lỗi + cách sửa"` (tự gắn ván gần nhất, có `--match`, `--kind`, `--number`, `--evidence`). Xem: `history.mjs list | show latest | lessons`.
- **Chống đầy ảnh vô hạn:** `src/media-gc.mjs` tự dọn ảnh trong `data/sessions/**` (mặc định 300 ảnh / 200MB / 7 ngày; env `TFT_MEDIA_MAX_FILES`, `TFT_MEDIA_MAX_MB`, `TFT_MEDIA_MAX_AGE_DAYS`), mỗi session giữ 10 ảnh mới nhất. Ảnh trong `docs/assets/ref` không bị đụng.
- **Khi user báo lỗi giữa ván:** đọc log → sửa → `node --check` → restart app nếu sửa code (chỉ kill main Electron của `C:\Dev\tft`) → báo user bấm F10 lại → ghi `history note` nếu là bài học mới.

## 6. Checklist gửi agent phiên sau

1. Đọc `AGENTS.md` (root) → `docs/DEBUG.md` → `docs/AUTOPLAY.md` → `docs/FLOW.md` trước khi sửa.
2. Đọc `docs/GOTCHA.md` để tránh bẫy cũ (places 9 phần tử, prompt phình, opencode stdin pipe, Regex cửa sổ, app cũ giữ hotkey...).
3. Khi user báo lỗi: lấy 200–300 dòng cuối `app.log` lọc `[auto|ERROR|WARN|planAutoplay|autoAct` + `actions.jsonl` + ảnh `auto-*.jpg` mới nhất → phân loại → chỉ sửa đúng chỗ.
4. Sau khi sửa: `node --check` các file vừa sửa, khởi động lại app đúng pid, tự chạy thử nếu được (dry-run trước), rồi báo user bấm F10 trong trận thật và đọc log tiếp.


## 3b. Case study Ván #2 (2026-12-25 19:21–19:36) — 73 vision call, nhiều kỹ năng chưa chạy

Triệu chứng → nguyên nhân → đã vá:

| Triệu chứng trong log | Nguyên nhân | Đã vá |
|---|---|---|
| `collectOwned items=0` suốt ván dù cột đồ có 5–9 món | vision trả `items: []` (61/70 lần), prompt cũ không tả cột đồ trái | prompt tả rõ cột đồ VN; **pixel-detect** 10 ô (`itemDetect()`) bù placeholder |
| `kế hoạch: wait ... Chưa khớp được augment` ×3 mỗi màn | tên augment VN ("Quà Sinh Nhật") khác KB EN ("Birthday Present") | match theo KB `nameVi` + token overlap + fallback thẻ #1; wait 2500ms + skip AI nếu ảnh không đổi |
| carousel 2-4 không click; carousel 3-4 bị đọc thành `combat` | chưa chạy tới `locateCarouselPick`; prompt không phân biệt vòng carousel | prompt carousel rõ ràng; verify carousel fail chỉ log rồi click lại |
| `move` lặp cùng toạ độ (vd 245,285) 3–4 lần, `orbs` không giảm | vision báo orb trang trí/ảo, không có giới hạn | `orbGuard()`: 3 lần cùng ô 40/1000 → blacklist 60s |
| `bench:["Kennen"×6]`, `board:[]` ↔ 9 units, `gold 7↔63`, `orbs 5→2→4` | model lite hallucinate ở màn chuyển cảnh / arena sự kiện | ghi nhận; policy mua/ghép/lắp giờ dựa thêm pixel đồ; cần thêm verify ảnh |
| `place` chỉ 1 lần dù bench đầy; kéo có thể trượt | board.length từ vision loạn + toạ độ tĩnh | item/bench re-measured; board 28 hex & ưu tiên ô trống vẫn là TODO |
| `Không nhận ra tướng "Corki"` ×40 | KB units.json thiếu Corki | TODO (chỉ cảnh báo, không chặn) |

**Checklist khi auto không nhặt/không ghép đồ:** đọc `itemDetect()` trong log (slots 1/0 + lum) → xem `data/layout.json` override có đè `itemSlots` cũ không → xem ảnh mới nhất crop cột trái.

## 3c. Debug chế độ Học chơi (khi anh nhắn "đang học")

- Log `data/logs/app.log` lọc `learn()`:
  - `BẮT ĐẦU HỌC CHƠI` {sessionId, matchNumber, dir, shotMs, snapMs, combatSnapMs, maxShots, vision}
  - `snapshot` {n, roundId, screen, gold, hp, level, items, ms} — nếu lặp `vision không đọc được` → kiểm tra OpenRouter/key/foreground.
  - `tiến độ` {inputs, clicks, drags, keys, shots, snapshots, roundId} — inputs=0 dù anh bấm → kiểm tra TFT có foreground không (chỉ ghi khi TFT foreground), hoặc `GetAsyncKeyState` lỗi (xem WARN).
  - `ảnh chụp` {shots, trigger, file, roundId}; `chụp ảnh lỗi` → overlay/foreground.
  - `DỪNG HỌC CHƠI` {reason, durationMs, inputs, clicks, drags, keys, xpClicks, rerollClicks, shots, snapshots, dir}.
- Kiểm tra nhanh sau khi dừng: `node scripts/analyze-learn.mjs <sessionId> [--placement N]` → mở `data/history/<id>/learn/analysis.md`.
- Checklist khi Học không ghi:
  1. Overlay báo "Đang học chơi" + 2 nút đổi thành "⏹ Dừng học"/"⏹ Dừng tự chơi"?
  2. Cửa sổ TFT đang foreground? (alt-tab sang chat thì recorder tạm ngưng ghi input — đúng thiết kế)
  3. `data/history/<id>/learn/inputs.jsonl` tăng dòng khi bấm trong game?
  4. `shots/` có file `shot-*.jpg` mới mỗi ~6s?
  5. `snapshots.jsonl` có dòng mới mỗi 5s (planning) / 8s (combat)? Nếu không: kiểm tra OpenRouter + `TFT_LEARN_VISION`.
  6. Hết trận: tự dừng khi `state.gameEnded` hoặc screenType=other 6 lần; nếu không, bấm F4/Dừng rồi ghi result.

## 4b. Auto-play đứng yên / lỗi liên tiếp (bài học Ván #6–#10, 2026-12-27)

Thứ tự kiểm tra khi auto "xoay mãi" hoặc đứng yên:
1. **`game chua ? foreground - t?m ch?`** → cửa sổ TFT không foreground (anh đang gõ chat/bấm overlay). Click giữa màn game TFT; không tính lỗi. Đừng click overlay nhỏ góc trên phải.
2. **`overlay đang có focus` dù foreground là TFT** → bug `win.isFocused()` ảo với overlay always-on-top; đã fix trong `guardInput()` (chỉ tin foreground thật). Nếu vẫn thấy lỗi này ở bản cũ → restart app bản mới.
3. **`parseScreen` timeout / `readItemColumn` timeout** → xem `openrouterChat` ngay trước đó:
   - `OpenRouter answered in ~1.5s` = đường chính OK (cần `OPENROUTER_API_KEY` + credit).
   - `402 requires more credits` = hết credit → circuit breaker nghỉ 60s (`openrouter.mjs`), fallback OpenCode CLI `deploy/deepseek-v4.1-flash-1214` timeout 45s. Prompt parse phải ~992 ký tự (`src/prompts.mjs`); prompt dài ~3.4k làm model chậm/timeout >25s.
   - `429 Free usage limit reached` = quota `opencode/*-free` cạn (global) → chỉ còn model chính; cooldown 600s.
   - `timeout` deploy + mọi model cooldown → `candidateModels()` vẫn thử lại model chính (fix), timeout cooldown 20s.
4. **Auto chỉ `wait`/đi orb, không mua/place** → vision đọc nhầm `planning` thành `combat`; prompt đã thêm luật (planning = shop+timer+quân đứng chờ, kể cả PvE 1-x). Đối chiếu ảnh `auto-*.jpg` để xác nhận màn thật.
5. **Chat của em (assistant) dùng chung model chính với app** → mỗi lần anh nhắn tin/em gọi tool liên tục, call của app có thể xếp hàng và timeout. Khi để auto chạy một mình (ưu tiên OpenRouter ~1.5s) sẽ ổn định hơn nhiều.
6. **`maxMs` / `otherStreak` / `failedStreak`** → auto tự dừng (45 phút, 5 lần màn other, 4 hành động vô hiệu). Đọc dòng `STOP:`/`DỪNG auto` trong log.
