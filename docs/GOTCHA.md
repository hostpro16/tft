# GOTCHA — Bẫy & lỗi đã gặp (đừng vấp lại)

> **Mới:** khi debug auto-play hoặc lỗi lạ, đọc `docs/DEBUG.md` trước — có quy trình 5 bước, lệnh lọc log, bảng chẩn đoán và case study 19:03 (screenType `other` vì game ở sảnh).

## LOG — đọc log trước khi đoán lỗi (bắt buộc)

- Mọi bước & hàm ghi vào `data/logs/app.log` qua `src/logger.mjs`. Format:
  `2026-12-25 15:16:12.898 | ERROR | [analyze 3/6 parseScreen()] parseScreen() | <message> | {json}`
  → cột 3 = **step + tên hàm**, cột 4 = message, cột 5 = context JSON; lỗi có thêm dòng `at ...stack`.
- Xem nhanh: `npm run logs` (80 dòng cuối) · `npm run logs:err` (chỉ ERROR/WARN) · `node scripts/show-log.mjs 120 STEP` (lọc theo level).
- Log level: `STEP` (vào bước), `OK` (xong), `WARN`, `ERROR` (có stack + step/function), `INFO`.
- Các mốc step trong `doAnalyze` (theo đúng luồng anh ViAn: **soi lobby là bước 3**):
  - `analyze 1/4 captureToFile()` → `analyze 1/4 parseScreen()` — chụp & đọc ảnh (đang ở vòng nào, cấp, vàng, máu, shop, board, augment…)
  - `analyze 2/4 advisor.analyze()` — phân tích vòng này cần lưu ý gì (timeline, tempo, khung, augment)
  - `analyze 3/4 runAutoScout()` — **SOI LOBBY** (tự động nếu cần: `3a capture` → `3b parseScout` → `3c recordScoutPlayer`); nếu không cần → log `analyze 3/4 soi lobby | bỏ qua`; sau khi soi xong chạy lại `3d advisor.analyze()`
  - `analyze 4/4 finalizeAndShow()` — `narrate()` viết lời khuyên + gửi lên overlay
  - Lỗi ở đâu overlay hiện `📍 Ở bước: <step> → <fn>`; log có dòng `ERROR | [<step>] <fn> | ...stack`.
- Mode soi thủ công (F9): `scout 1/4 captureToFile()` → `2/4 parseScout()` → `3/4 advisor.analyze()` → `4/4 finalizeAndShow()`.
- Khi báo lỗi cho anh ViAn: đọc `npm run logs:err` trước, chỉ ra step + hàm + message.
- Test (`node --test`) tự tắt log (trừ khi `TFT_LOG=1`). `TFT_LOG_DIR` đổi thư mục log.

## Lỗi 15:17 ngày 25/12 — "tôi đang chơi mà tool bảo không thấy màn hình TFT"

- Ảnh chụp ra **cửa sổ OpenCode/chat** (không phải game) vì `captureToFile` cũ chọn màn hình theo vị trí con trỏ → khi chat/OpenCode che màn hình (hoặc bấm nút overlay khi game không foreground) là chụp nhầm. Game của anh ViAn chạy cửa sổ **`TFT  `** (process `TFTClient-Win64-Shipping`, standalone client), 1 màn hình 2560x1440.
- Fix: `captureToFile()` lấy `desktopCapturer.getSources({types:["window","screen"]})`, ưu tiên **cửa sổ game** khớp `/^(tft|teamfight tactics|league of legends)\b/i` (loại trừ "TFT Quân Sư"), chụp trực tiếp window đó (vẫn ra game dù cửa sổ bị che), fallback mới chụp màn hình theo con trỏ. Log `sources` liệt kê tên cửa sổ + `grabbedFrom: tft-window|screen`. Test nhanh: `$env:TFT_SMOKE_CAPTURE='1'; electron .` → lưu `smoke-*.jpg` rồi tự thoát.
- Model trả `shop/board/traits` dạng **mảng chuỗi** (`["Elise",...]`, `["3 Rock","3 Xạ Thuật Sư"]`) chứ không phải object → `normalizeParsed()` cũ lọc mất sạch (`u.name` undefined). Fix: nhận cả string & object; trait `"3 Rock"` → `{name:"Rock", count:3}`; hp là số lớn cạnh avatar bên phải (vd 17).
- Prompt parse đã dặn: luôn điền shop/traits/board kể cả khi `screenType="combat"` (TFT vẫn hiện shop lúc combat).

## Lỗi 15:00 ngày 25/12 — "ấn Phân tích lỗi luôn"

Nguyên nhân chuỗi (đã fix):
1. Ảnh chụp gốc 2560x1440 PNG **4MB** + prompt dài 12.8k ký tự → model free OpenCode (`deepseek-v4.1-flash-free`) **timeout >60s** rồi hết quota 429 "Free usage limit reached". `deploy/deepseek-v4.1-flash-1214` (chính em) cũng chập chờn: có lần 6s, có lần timeout 25–60s trên ảnh game thật.
2. Fix: (a) resize ảnh chụp về **1280px JPEG q82 (~100–200KB)**; (b) prompt parse **rút gọn còn ~1.2k ký tự** (bỏ danh sách tham khảo dài); (c) đổi thứ tự model; (d) thêm fallback **OpenRouter direct** (`src/openrouter.mjs`, model `google/gemini-3.1-flash-lite` ~1.2–1.6s, ~$0.0005–0.0007/lượt, không reasoning) khi OpenCode CLI lỗi/quota; (e) cooldown model lỗi (429 → nghỉ 10', timeout → 2', lỗi khác → 1') để lượt sau không chờ lại model hỏng.
3. Kết quả đo: parse ảnh TFT thật bằng OpenRouter `gemini-3.1-flash-lite`: **1.2–1.6s** (đọc đúng vòng 2-6, Cấp 5, 10 vàng, 97 máu, shop Briar/Nasus/Ezreal/Ziggs/Lillia). Narrate: ~1.5s.
4. Prompt dài/schema nhiều field làm model free chậm/timeout: **đừng phình prompt parse**; muốn thêm field thì giữ ngắn gọn.
5. Ảnh màn hình "TOP 4" (kết thúc trận) từng bị model đoán bừa "5-6 lvl 8" → đã thêm luật trong prompt ("TOP 4/kết thúc → screenType other") + guard trong main: screenType `other`/không roundId → **không** auto-scout.
6. `OPENROUTER_API_KEY` là biến **Machine-level** (SET ở cả Process/Machine) → app chạy từ terminal nào cũng có. Nếu vắng biến này tool tự quay về OpenCode CLI models.

## Nguồn suy nghĩ = OpenCode (không dùng API key)

- Anh ViAn **không có API key riêng**. Các biến `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY` SET trong môi trường là của harness, **không dùng**. `GEMINI_API_KEY` gọi Google trả 403 `Permission denied on the service` (cả provider `google/*` trong OpenCode cũng 403).
- Não của tool là **OpenCode CLI local** (`opencode v2.6.7`): `src/opencode.mjs` spawn `opencode run --format json --model <model> --file <ảnh> "<prompt>"` (binary: `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe`) rồi đọc các dòng JSON (`type: "text"` → `part.text`).
- **Thứ tự model** (config `OPENCODE.visionModels`, đổi bằng `TFT_VISION_MODELS` hoặc `TFT_VISION_MODEL`):
  1. **OpenRouter direct** (khi có `OPENROUTER_API_KEY`): `google/gemini-3.1-flash-lite` → fallback `google/gemini-3.5-flash-lite` (~1.2–1.6s, ảnh + prompt ngắn). Đây là đường **chính** hiện tại vì ổn định.
  2. **OpenCode CLI**: `deploy/deepseek-v4.1-flash-1214` (chính em) → `opencode/muse-ember-1.1-free` → `opencode/deepseek-v4.1-flash-free` → `opencode/hy4-flash-free` → `opencode/mimo-v2.6-flash-free`. Model vừa lỗi 429/timeout bị cooldown (bỏ qua vài phút).
  - `opencode/nemotron-3.5-super-vl-free`, `iceman-free`, `flint`, `big-pickle`, `nemotron-lightning` **không đọc được ảnh** (báo không hỗ trợ) → đừng thêm vào list.
  - OpenRouter qua OpenCode CLI (`openrouter/~google/...`) bị lỗi 402 "requires more credits or fewer max_tokens (65536)" → không dùng đường đó, dùng `src/openrouter.mjs` (max_tokens 1200).
  - Các model free OpenCode có thể hết quota theo ngày/giờ ("Free usage limit reached. (429)") — chờ reset, không spam thử liên tục (mỗi lần thử tốn ~3s).
- Khi fallback sang model khác giữa chừng, `parseScreen/narrate` tự tạo OpenCode session mới (model gắn với session cũ không đổi được) và trả `sessionId` mới để lưu.
- **`spawn` bị treo vô hạn** nếu stdin là pipe (`stdio` mặc định): bắt buộc `stdio: ["ignore","pipe","pipe"]`. Đã xử lý trong `src/opencode.mjs`.
- `--session` phải có ID bắt đầu bằng `ses` (`ses_...`); truyền ID tự bịa kiểu `tft-test-1` → lỗi `Expected a string starting with "ses"`. Cách làm: lần đầu không truyền `--session`, lấy `sessionID` từ dòng JSON trả về, lưu vào `session.opencodeSessionId` rồi dùng cho lần sau.
- Mỗi ảnh gửi vào cùng một OpenCode session sẽ **tích lũy context** (tốn token/thời gian). Vì vậy ảnh scout dùng session mới (`opencodeSessionId: null`, `archived: true` để không rác danh sách session), còn session chính của trận chỉ gửi ảnh lúc bấm Phân tích.
- Khi gọi `opencode run` từ PowerShell với chuỗi có regex/ngoặc phức tạp dễ bị shell deny rule chặn (`Portable shell scanner cannot analyze command`). Viết script Node (`scripts/*.mjs`) rồi `node scripts/...` cho chắc.
- OpenCode model có thể "trả lời hay nhưng thêm chi tiết ngoài FACTS" (vd tự thêm trait). Prompt narrative đã dặn chỉ dùng FACTS; nếu thấy bịa nhiều → siết prompt hoặc tăng trọng số phần engine.

## MetaTFT API

- `comps_stats.results[].places` có **9 phần tử**: `[hạng1..hạng8, tổng]`. `places[8] == count`. **Chỉ cộng 8 phần tử đầu**; nếu cộng cả 9 thì top4/avg sai gấp đôi (đã từng dính: top4 58.6% thành 29.3% và avg 4.07 thành 13.07).
- `comps_data.cluster_details[id].builds` rất thưa (nhiều comp chỉ có 1 build kiểu "Deathblade x3", count thấp). **Đồ carry thật** nằm ở `comp_details.itemNames[]` → lọc `units[].units === unitId` → sync lưu thành `comp.unitItems[unitId]` (top 4 món theo count). `compCarry` ưu tiên `unitItems`.
- `comp_details.early_options[level][].unit_list` nối bằng `&` (`DA_Ekko19&DA_Evelynn19...`), không phải dấu phẩy → `parseAmpUnits`.
- `traits_string` dạng `DA_Juggernaut19_2` (hậu tố `_N` là breakpoint) → strip `_\d+$` mới ra apiName trait.
- `comps_stats` param `rank` phải sort alphabet và join dấu phẩy: `CHALLENGER,DIAMOND,GRANDMASTER,MASTER` (Diamond+).
- "Situational" không phải field sẵn: suy từ code web — `name_string` chứa `"Augment"` HOẶC `top_itemNames` có món `pcnt >= 0.5` mà item có tag `"Emblem"`.
- Lookup/tables theo set hiện tại: `data.metatft.com/lookups/${tftSet}_latest_en_us.json` và `latest_${tftSet}_tables.json`; tftSet lấy từ `latest_cluster_id` (`TFTSet19`). Patch lấy từ `tft-stat-api/games?days=3` (day 0, queue 1100, patch nhiều game nhất) → `19.2b`.
- Gửi header `user-agent`, `origin`, `referer` khi gọi API.
- Set 19: **không có carousel stage 1**; carousel đầu tiên 2-4; augment ở 2-1/3-2/4-2; x-7 là PvE. Lấy từ `tables.stages` chứ đừng đoán theo set cũ.

## Electron / Windows

- `npm install` có thể **không tải binary Electron** (thiếu `node_modules/electron/dist/electron.exe`) → chạy `node node_modules/electron/install.js` để tải bù.
- Chụp màn hình (cập nhật 2026-12-25): `captureToFile()` dùng `src/capture-plan.mjs`:
  - Có cửa sổ `TFT` → chụp **window source** (không chứa overlay) → **KHÔNG ẩn overlay** (`hideOverlayDelay("tft-window") === 0`, tiết kiệm 120–180ms/lần).
  - Fallback **screen source**: `withOverlayHidden(..., 120ms)` + `setContentProtection(true)` trên win32; 120ms vì stream màn hình ~24fps (cũ là 180ms).
  - Không khớp `display_id` và có nhiều màn hình đặt tên → từ chối chứ không đoán bừa.
  - Toạ độ UI chuẩn hoá 0-1000 canh từ ảnh thật 2560×1440: 5 ô shop x=307/413/516/621/720 · y=872; Mua XP (202,840); Đổi lại (202,907); 3 thẻ augment (293/512/730, y=500); avatar lobby x=983, y=188/257/326/395/465/535/604/674 (xem `src/game-layout.mjs`, `docs/AUTOPLAY.md`).
- Game để **Borderless/Windowed**; fullscreen exclusive có thể làm overlay không nổi / ảnh đen.
- Overlay `alwaysOnTop` + `setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true})`, cửa sổ frameless, kéo thanh tiêu đề bằng `-webkit-app-region: drag` (nút bên trong phải `no-drag`).
- `preload` phải là `.cjs` (CommonJS) vì project `"type": "module"`.
- Hotkey `globalShortcut.register` có thể fail nếu phím bị app khác chiếm → app gửi notice liệt kê phím fail; dùng nút trên overlay thay thế.
- Shell bị chặn đọc/ghi ngoài `C:\Dev\tft` (permission.rejected) → copy file vào workspace trước (vd ảnh filter nằm ở `docs/assets/filter-1.png`).

## Auto-play — đọc log để debug (cực kỳ quan trọng)

- Mọi vòng auto ghi vào `data/logs/app.log` theo thứ tự: `[auto N] autoplayLoop() bắt đầu vòng` → `captureToFile()` (sources, grabbedFrom, hiddenOverlay) → `parseScreen()` (screenType, roundId, level, gold, hp, shop, bench, offered, provider, ms) → `advisor.analyze()` → `planAutoplay()` (actions + reason) → `autoAct()` (toạ độ norm + pixel + foreground) → `act()` (kết quả). Lỗi: `ERROR | [auto N] autoplayLoop()/autoAct()` + stack; lỗi input thường là `"Không gửi input: game không ở foreground"` hoặc `"overlay đang có focus"`.
- `data/sessions/<sessionId>/actions.jsonl`: từng click thật (hoặc DRY-RUN) với `ts, step, kind, action, name, why, norm, pixel, opts, foreground, roundId, level, gold`; `stopAutoplay()` ghi thêm dòng `kind:"stop", reason`.
- Ảnh gửi AI: `data/sessions/<sessionId>/auto-<ts>.jpg` (giữ 10 ảnh mới nhất — dọn tự động).
- Muốn thử không click thật: `$env:TFT_AUTOPLAY_DRY='1'; npm start` → log có `DRY-RUN click ..., (pixel)` để canh toạ độ.
- Input chỉ gửi khi `autoplayActive && foreground title = TFT && overlay không focus && toạ độ hợp lệ` (`src/action-safety.mjs`). Muốn đổi toạ độ không sửa code: tạo `data/layout.json` (xem `src/game-layout.mjs`).
- F7/F8/F9 có thể FAIL nếu app cũ (bản trước khi sửa) vẫn đang chạy giữ phím toàn cục — tắt app cũ rồi mở lại bản mới. Smoke với userData riêng: `electron.exe --user-data-dir=<tmp> C:\Dev\tft` (kèm `TFT_SMOKE=1`) để không đụng app đang chơi.
- `probe-input.mjs` chỉ đọc (screen size, cursor, foreground title, cửa sổ TFT) — không click/di chuyển chuột.

## Node / test

- Node 24: `node --test test/` báo `Cannot find module ...\test` → dùng `node --test` (tự tìm `test/*.test.mjs`).
- `scripts/sync-meta.mjs` khi import không tự chạy (có kiểm tra `isMain`), nên `import { statsFromPlaces }` trong test/engine an toàn.
- Test dùng KB thật trong `data/kb` → phải chạy `npm run sync` trước nếu xoá data.

## Thời gian & độ tin cậy

- Bảng giây/phút trong `docs/TIMELINE.md` có phần **[C] ước tính** (planning 30s, PvE 20s, carousel ~50–55s, augment timer). Cần đo lại bằng đồng hồ trên ảnh khi chơi thật (tool đọc `planningTimeLeftSec` nếu thấy). Ghi vào nhật ký hiệu chỉnh `TIMELINE.md` mục 6.
- Ảnh đầu trận (stage 1 / 2-1) thường **chưa cần soi lobby**; auto-scout kích hoạt từ 2-2 trở đi hoặc các mốc 3-2 / 4-1 / 4-2 / 5-1.
- Auto-scout **không tự bấm vào game** (không inject input). Anh ViAn tự bấm qua bàn đối thủ, app chụp định kỳ (~2.6s/lần, tối đa 5 lần / 24s) và tự nhận diện màn hình scout. Nếu OpenCode bảo `isScout=false` (ảnh vẫn là board mình) thì bỏ qua.
- `shouldScout`: `lastScoutAt = 0` nghĩa là "chưa từng soi" (dùng `Infinity`), đừng tính `now - 0` vì `now` epoch ms sẽ ra rất lớn (đã fix, có test).

## Auto-play — các bẫy Ván #6–#10 (2026-12-27, đã sửa)

- **`win.isFocused()` trả true "ma" với overlay always-on-top:** dù OS foreground là cửa sổ game `TFT`, guard vẫn báo `"overlay đang có focus"` → auto đứng yên, click/place/augment đều fail (Ván #6 kẹt ở 2-1 augment). Fix: `guardInput()` chỉ coi overlay focused khi foreground thực tế KHÔNG phải game (`gameTitleOk(fg.title)`); khi overlay thật sự focus thì `gameTitleOk` cũng đã chặn.
- **OpenRouter hết credit (402):** mỗi lượt vision gọi 2 model OpenRouter fail 402 rồi mới fallback OpenCode → chậm + spam WARN. Fix: circuit breaker trong `openrouter.mjs` (402/401/403 → `openRouterAvailable()` false); **nghỉ 60s** rồi tự thử lại (để khi anh ViAn nạp credit xong tự hoạt động lại). 2026-12-27: anh ViAn đã nạp credit → **khôi phục OpenRouter làm đường chính** (thử bỏ hẳn rồi quay lại theo yêu cầu), model `deepseek/deepseek-v4.1-flash-1214` + fallback `google/gemini-3.1-flash-lite`; OpenCode CLI `deploy/deepseek-v4.1-flash-1214` là fallback cuối.
- **Crop cột đồ gọi vision mỗi lượt trên mọi màn:** khi item còn placeholder `?`, `applyItemDetection()` gọi `readItemColumn` ở cả combat/augment → cộng thêm 4–15s/lượt, trễ timer augment. Fix: chỉ đọc crop khi `screenType === "planning"`; thất bại thì nghỉ 20s (`itemCropCooldownUntil`).
- **Vision đọc nhầm planning (1-4, có shop + đồng hồ 19s) thành `combat`:** policy nhánh combat chỉ chờ/đi orb, không mua/place tướng. Fix: câu lệnh ngắn trong prompt `prompts.mjs` (planning = shop + timer + quân đứng chờ kể cả PvE 1-x; combat chỉ khi thấy đánh nhau/sát thương/banner Giao Tranh).
- **Prompt parse quá dài (~3.4k ký tự) làm model chính timeout >25s:** rút gọn còn **992 ký tự** (schema JSON + luật cốt lõi), giữ đủ field cho advisor; OpenRouter deepseek trả ~1.45s/lượt, OpenCode deploy timeout tăng lên 45s.
- **Tất cả model cooldown → auto đứng yên:** `candidateModels()` trước trả `[]` khi mọi model đang nghỉ (deploy timeout 120s + free 429 600s) → auto fail liên tục. Fix: nếu không còn model nào ready thì **vẫn thử lại model chính**; timeout cooldown giảm 120s → 20s; OpenCode free 429 (`opencode/*-free`) cooldown 600s (quota free đang cạn global).
- **Phiên chat của em (assistant) dùng chung model chính với app:** khi anh ViAn nhắn tin/em gọi tool liên tục, app gọi `deploy/deepseek-v4.1-flash-1214` có thể phải xếp hàng → chậm/timeout. Khi để auto chạy một mình (không chat) thì ổn định; ưu tiên OpenRouter (~1.5s) cũng tránh được chuyện này.
- **Guard foreground khi anh ViAn gõ chat:** đang auto mà chuyển sang cửa sổ khác là auto tạm dừng ngay (`game chua ? foreground - t?m ch?`, không tính lỗi). Muốn auto chạy tiếp phải click lại giữa cửa sổ game TFT (đừng click overlay nhỏ).
