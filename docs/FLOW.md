# FLOW — Luồng quân sư: Nạp tri thức → Phân tích → Tự soi lobby → Lời khuyên

## 0. Trước khi vào trận: Nạp tri thức (F5 / nút 🔄)

1. Chạy `runSync({force:true})` (in-process, log đẩy lên overlay): tải lại toàn bộ comps, stats, chi tiết comp, comp-augments, augments tier, units, lookups, bảng luật Set 19, percentiles.
2. So sánh KB cũ ↔ KB mới bằng `diffKb()` → báo **có gì mới**: patch mới, set mới, comp mới/rớt, comp tăng/giảm Top4 ≥ 2%, đổi hạng ≥ 3 bậc, augment đổi tier, top 5 comp hiện tại.
3. Hiện **READY** (pill xanh) + dòng KB: `TFTSet19 · patch 19.2b · 52 comp · 373 augment · nạp lúc HH:MM`.
4. Quá 1 giờ chưa nạp lại → pill vàng "READY (cũ)"; ảnh hưởng gì thì tool nhắc trong warnings.

> ⚠️ Chưa nạp KB mà bấm Phân tích → tool báo nhắc bấm "Nạp tri thức" trước.

## 1. Một lần bấm Phân tích (F8 / nút 🎯) — chủ động toàn bộ, 4 bước

```
[BƯỚC 1/4] chụp màn hình (ẩn overlay 180ms → resize 1280px JPEG q82) → đọc ảnh → GameState JSON
[BƯỚC 2/4] advisor.analyze(): TIMELINE → TEMPO → FRAME → AUGMENT (đang ở vòng nào, cần lưu ý gì)
[BƯỚC 3/4] SOI LOBBY: nếu advisor.scout.need == true → tự soi lobby (xem mục 2) → chạy lại advisor;
           nếu không cần (stage 1, 2-1, vừa soi <45s…) → bỏ qua, log rõ "BƯỚC 3/4 — bỏ qua soi lobby"
[BƯỚC 4/4] advisor chốt đội cuối + viết lời khuyên ngắn (narrative) từ FACTS → hiển thị overlay
```

- Ảnh lưu ở `data/sessions/<sessionId>/shot-<ts>.jpg` (giữ 10 ảnh mới nhất). Trạng thái trận lưu `data/sessions/<sessionId>.json`.
- Ảnh đầu trận (stage 1, 2-1) → `scout.need = false` → chỉ bước 1, 2, 4 (~4–6s).
- Các lần bấm sau (từ 2-2, các mốc 3-2/4-1/4-2/5-1) nếu lobby chưa có/đã cũ → bước 3 tự soi lobby.
- Ảnh không phải màn hình đang chơi (vd màn hình kết thúc "TOP 4") → cảnh báo, **bỏ qua bước 3**.
- Log từng bước/hàm: `data/logs/app.log` (`npm run logs` / `npm run logs:err`), xem `docs/GOTCHA.md` mục LOG.

## 2. Tự soi lobby (auto-scout)

Điều kiện `shouldScout()` (trong `advisor.mjs`):
- Stage 1 hoặc 2-1 → **không** soi (mọi người chưa chốt đội).
- Vừa soi < 45s → không soi lại.
- Vòng 3-2 / 4-1 / 4-2 / 5-1 → **cần** (nếu > 45s).
- Stage ≥ 2 và (chưa biết 2 đối thủ trở lên HOẶC lần soi cuối > 90s) → **cần**.

Cách chạy:
1. Overlay hiện banner "👁 Đang tự soi lobby — anh bấm qua bàn 3 đối thủ, em tự chụp" + nút "Dừng soi" (hoặc chờ hết 24s).
2. Cứ ~2.6s: ẩn overlay 140ms → chụp → OpenCode (session mới, archived, timeout 30s) trả `{isScout, playerName, units[], traits[]}`.
3. `isScout=true` & có units → `recordScoutPlayer()`: map units → comp khớp nhất (`mapPlayerToComp`, overlap ≥ 0.33 & ≥ 3 tướng) → lưu `session.lobby[player]`; hiện dòng "✓ P1 → Renegade · Qiyana".
4. Dừng khi đủ 3 đối thủ / hết 5 lần đọc / hết 24s / anh bấm Dừng soi.
5. Chạy lại advisor với lobby mới → chốt lại comp (bị ≥ 2 người tranh → tự pivot) → narrative → hiện lời khuyên cuối.
- **Không tự click vào game** (không inject input). Anh ViAn tự bấm qua bàn đối thủ.
- Nếu ảnh không phải bàn đối thủ (`isScout=false`) → bỏ qua, chờ lần chụp sau.

## 3. GameState (OpenCode trả về — `vision.mjs normalizeParsed`)

```jsonc
{
  "screenType": "planning | augment_choice | carousel | combat | scout | other",
  "stage": 3, "round": 2, "roundId": "3-2",
  "planningTimeLeftSec": 18,      // null nếu không thấy
  "level": 6, "gold": 42, "hp": 76, "streak": "win" | "loss" | null,
  "shop":  [{ "name": "Ashe", "cost": 1 }],
  "board": [{ "name": "Annie", "star": 2, "items": ["Crownguard"] }],
  "bench": [{ "name": "Lulu", "star": 1, "items": [] }],
  "items": ["Giant's Belt"],
  "augmentsOffered": [{ "name": "The Drop", "rarity": "Gold" }],
  "augmentsOwned": ["Calculated Loss"],
  "traits": [{ "name": "Juggernaut", "count": 2 }],
  "scoutedPlayer": null   // { name, units[], traits[] } khi đang xem bàn người khác
}
```

Prompt đọc ảnh (`prompts.mjs`) gửi kèm danh sách tên tiếng Anh (tướng, augment, đồ, trait) để model map đúng; tên lạ bị bỏ qua + cảnh báo.

## 4. Các bước bộ não (`advisor.mjs`, hàm thuần, test được)

### Bước 1 — TIMELINE (`timeline.mjs`)
`roundInfo(roundId, tables)`: loại vòng (augment / combat / carousel / krugs / wolves / raptors / boss / intro), round index Riot, giờ trận ước tính `(index-1)*60s`, vòng đặc biệt kế tiếp, planning giây chuẩn (30s PvP, 20s PvE), các mốc ★★★ (`decisionMoments`).

### Bước 2 — TEMPO
So state với bảng chuẩn:
- Cấp chuẩn: 2-1 lv4 · 2-5 lv5 · 3-2 lv6 · 4-1 lv7 · 5-1 lv8 · 6-1 lv9; chỉnh theo `levelling` của comp (lvl 5/6/7, Fast 8, Fast 9).
- Máu: <35 (hoặc <45 từ stage 4) → ưu tiên giữ máu, không giữ 50 vàng.
- Kinh tế: stage ≤ 3, máu ổn → giữ lãi tới 50; vàng dư > 50 dùng lên cấp/roll.
- 4-1/4-2: roll xuống ổn định tìm carry; 5-1: lvl 8 roll 4-cost; ≥6: lvl 9 / 2-sao 4-5 cost.
- Vòng augment/carousel/PvE/stage 1 có lời khuyên riêng.
- Nếu ảnh thấy đồng hồ planning ≤ 8s → cảnh báo "nhanh lên".

### Bước 3 — KHUNG (chấm điểm comp, `scoreComps`)
Với từng comp (đã bỏ situational):
```
unitFit  = Σ(costWeight(u) × vị trí(board 1.0 / bench 0.8 / shop 0.5) × (2★?1.3) × (cost≥4?1.15)) / (tổng costWeight × 0.6)   [0..1]
traitFit = Σ min(1, count_have / count_comp) / số trait comp
itemFit  = số đồ hoàn chỉnh khớp item top của carry / min(3, số item build)
augFit   = trung bình tierVal(augment đang có trong comp-augments) / 5
metaScore= chuẩn hoá Top4 Rate trong tập comp [0..1]
contest  = số đối thủ đã scout chơi comp này → phạt 0 / 0.07 / 0.24+0.05×(n-2)
score = wMeta·meta + wUnit·unit + wTrait·trait + wItem·item + wAug·aug − contest
```
Trọng số theo stage: sớm (≤2) `{meta .14, unit .52, trait .10, item .16, aug .08}` · giữa (3) `{.30,.28,.10,.16,.16}` · muộn (≥4) `{.36,.14,.04,.20,.26}`.
- `compCarry`: lấy unit trong `carryIds` có `unitItems`/builds → build đồ = top 3 item theo count trong comp (`comp_details.itemNames`).
- `earlyFrameFor(comp, level)`: `comp.earlyOptions[level ≤ hiện tại][0].units` (bộ khung sớm theo cấp), fallback tướng rẻ nhất.
- Kết quả: top 3 `frame.candidates` (chưa chốt) + lý do tiếng Việt.

### Bước 4 — AUGMENT (`scoreAugments`)
Chỉ khi `augmentsOffered` có tên (3 lá). Từng lá:
```
tierScore  = S5 A4 B3 C2 D1 → /5 (không có tier → 0.45)
compFit    = Σ_trọng số comp top3 × tierVal(comp-augments[compId][augId])/5 (không có → 0)
synergy    = augment nhắc trait/tướng của comp top3 (tên/desc/tags/associatedTraits) → 0..1
phaseAdj:
  2-1: econ +0.12; trait/unit không Prismatic −0.08
  3-2: trait/unit/emblem +0.08; econ −0.06
  4-2: econ −0.25; còn lại +0.05
score = .42·tierScore + .33·compFit + .15·synergy + phaseAdj
```
Kết quả: sort giảm dần → `pick` (nên chọn) / `alt` (dự phòng) / `avoid` (tránh). 2-1/3-2/4-2 → `critical`, có câu nhắc ★★★ (2-1: "quyết định cả trận" + rarity Silver/Vàng/Prismatic). Augment lạ → `known:false`, tránh.

### Bước 5 — LOBBY
- `session.lobby[player] = {player, units, compId, compName, hit, seenAt, roundId}` (ghi đè theo tên; tên không có → "Đối thủ N").
- `contested`: comp nào có ≥ 1 người lobby chơi; `openComps`: top comp chưa bị tranh; `notes`: cảnh báo tranh / pivot / cửa mở.

### Bước 6 — CHỐT ĐỘI HÌNH CUỐI
- Trước 3-2: `finalComp = null` (`frame.provisional = true`).
- Từ 3-2 (hoặc stage ≥ 4): chốt `session.chosenCompId` = comp điểm cao nhất sau trừ contest; nếu bị ≥ 2 người tranh và stage < 5 → tự pivot sang comp cửa mở kế tiếp (score ≥ top − 0.12), ghi `pivotNote`.
- `finalComp`: tên, stats, units (target 2★/3★), carry + đồ, `earlyFrame`, `rollLevel` (cấp có nhiều reroll nhất trong `rerolls`, fallback `levelling`), lý do.
- Giữ hướng qua các lần phân tích sau; chỉ pivot khi bị tranh nặng mới xuất hiện hoặc comp khác mở hơn rõ rệt (≥ +0.12).

## 5. Lời khuyên cuối (narrative — OpenCode "em" viết)

Sau engine, gửi FACTS gọn JSON (round, actions, candidates, augment picks, finalComp, lobby, scout, warnings) vào cùng OpenCode session → nhận JSON:
`{headline, actions[3-5], augment, comp, lobby}` — tiếng Việt, xưng "em" gọi "anh ViAn", câu ngắn. Nếu OpenCode lỗi/timeout → vẫn hiện bản engine (không chặn).

## 6. Màn hình overlay hiển thị gì

1. **Head**: vòng + loại vòng + chips (Lv, vàng, máu, ~phút trận, giây còn lại) + banner mốc ★★★.
2. **Lời khuyên của em** (narrative): headline + hành động + augment/comp/lobby.
3. **Việc nên làm ngay** (engine actions, việc gấp tô vàng).
4. **Augment**: 3 thẻ ✅ nên chọn / Dự phòng / Tránh + tier + lý do + ghi chú ★★★.
5. **Chốt đội** (từ 3-2) hoặc **Khung gợi ý** (top 3 + lý do + carry + khung sớm).
6. **Lobby**: đã soi ai → comp gì; comp đang bị tranh; comp cửa mở; ghi chú.
7. **Cảnh báo**: tên lạ, KB cũ, thiếu lobby, ảnh không phải TFT…
8. **Auto-play**: nút ▶ Auto-play / ⏹ Dừng Auto (`F10`), nút **Dừng** luôn hiện khi đang chạy; bước gần nhất hiện ở thanh progress (vd `Auto #3: 2-1 · planning: mua Briar`).
9. **Nơi nhận ảnh** (cuối overlay): `📤 Gửi ảnh tới: OpenRouter · deepseek/deepseek-v4.1-flash-1214` (ưu tiên) hoặc `OpenCode (local) · deploy/deepseek-v4.1-flash-1214` (fallback khi OpenRouter hết credit/lỗi), đổi theo provider/model vừa trả lời; tooltip ghi đường dẫn log hành động.

## 7. Nguyên tắc an toàn (cập nhật 2026-12-25 — đổi hướng auto-play)

- **Chế độ quân sư (F8/F9):** chỉ chụp màn hình + gợi ý, không gửi input.
- **Chế độ auto-play (F10 / nút ▶ Auto-play):** được phép gửi chuột/phím vào game qua `src/input-win.mjs` (koffi FFI + user32.dll) để tự chơi một ván — anh ViAn đã xác nhận chấp nhận rủi ro ToS/ban. Vẫn **không đọc bộ nhớ game, không sửa file game**.
- Input chỉ gửi khi: `autoplayActive`, foreground title khớp `TFT_WINDOW_RE` (không phải overlay "TFT Quân Sư"), overlay không focus, toạ độ hợp lệ trong màn hình (`src/action-safety.mjs` — AUTO-1).
- Dừng khẩn cấp: **F10** lần nữa, nút **⏹ Dừng Auto**, nút **Dừng**, hoặc `cancelRun()` → huỷ `AbortController` của request AI đang chạy, tăng `epoch` (kết quả về muộn bị bỏ), không gửi thêm input (AUTO-2).
- Ảnh gửi cho OpenRouter (ưu tiên khi có credit) hoặc OpenCode local (fallback) — overlay luôn hiện dòng **"📤 Gửi ảnh tới: …"** theo provider/model vừa trả lời. Ảnh lưu cục bộ `data/sessions/<trận>/auto-*.jpg` (10 ảnh mới nhất).
- Không bao giờ log API key (tool không cần key của anh).

## 8. Auto-play một ván (F10 / nút ▶ Auto-play)

Chi tiết đầy đủ + bảng toạ độ UI + cách đọc log: `docs/AUTOPLAY.md`.

```
[MỖI VÒNG auto N]
 1) captureToFile("auto")  — ưu tiên window source "TFT" (KHÔNG ẩn overlay, vì window source không chứa overlay);
                             fallback screen source mới ẩn overlay 120ms (setContentProtection win32 cũng bật)
 2) parseScreen({signal})  — đọc state; nếu cancel/timeout cũ (epoch đổi) thì dừng ngay, không ghi gì
 3) advisor.analyze()      — chấm comp/augment/tempo như thường
 4) planAutoplay(state, advice, kb, memory, now) → intent:
      place(benchIndex,boardSlot) | buy(shopIndex,name,cost) | equip(itemSlot,boardSlot,targetName) |
      buyXp | reroll | augment(index,name) | scout(opponentIndex) | leaveScout | carousel | wait | stop
 5) autoAct(action):
      kiểm tra AUTO-1 → đổi grid 0-1000 sang pixel màn hình → validateClick →
      ghi actions.jsonl + log.step → input.click(x,y,{button,count})
      (TFT_AUTOPLAY_DRY=1: chỉ log "DRY-RUN click", không click thật)
 6) lặp lại tới khi stop / gameEnded / màn hình lạ 5 lần / Dừng (F10)
```

- **Augment:** model `locateAugments()` trả tâm 3 thẻ (0-1000); nếu lỗi/thiếu thì fallback toạ độ đã canh trong `src/game-layout.mjs` (`augmentCards` = 293/512/730, y=500).
- **Policy hiện tại (`src/autoplay-plan.mjs`):** xếp tướng từ bench lên sân khi `board.length < level` (ưu tiên tướng thuộc comp) → mua tướng thuộc comp trong shop (tối đa 3/lượt, chừa bench 9 ô, chừa 10 vàng từ stage 3 nếu máu ổn) → đeo đồ còn lại (`state.items`) cho carry đã xếp (nhớ `memory.placements` theo `normName` → boardSlot; kéo từ cột đồ trái → ô hex) → lên cấp theo mốc chuẩn khi đủ vàng → roll khi stage ≥ 4 đủ cấp & ≥ 50 vàng hoặc máu thấp (stage ≥ 3, ≥ 10 vàng) → scout avatar lobby khi advisor cần, còn > 10s planning & quá cooldown 45s (click avatar → chụp/đọc/ghi lobby → click lại avatar để về) → chọn augment theo `advice.augment.picks` → chờ.
- **Carousel:** `locateCarouselPick()` gọi vision tìm tâm tướng ưu tiên trên vòng xoay rồi click (không thấy thì chờ lượt sau). **Scout screen:** `leaveScout` click lại avatar vừa xem hoặc gửi Space.
- **Ghi chú toạ độ:** bench/board/item đã canh từ ảnh 2560×1440 (`board-bench-grid.jpg`, `left-items.jpg`), chỉnh qua `data/layout.json` nếu lệch khi chạy thật. Model parse trả `bench` theo thứ tự trái→phải để map đúng ô.
- **Tiết kiệm token (không gọi vision liên tục):** runner (`src/autoplay-runner.mjs`) có `smartDelayMs()` giãn nhịp theo loại màn hình: **combat chờ 6000ms**, **carousel 2500ms**, **other 3500ms**, planning theo `planningTimeLeftSec` (>12s → 2200ms, >6s → 1400ms, còn ít → 700ms); đồng thời **so hash ảnh với ảnh trước** — nếu ảnh giống hệt ở màn thụ động (combat/carousel/other/scout) thì **bỏ qua hẳn lời gọi AI**, chỉ chờ + log `tokenSaving()`. Env: `TFT_AUTO_COMBAT_WAIT_MS`, `TFT_AUTO_CAROUSEL_WAIT_MS`, `TFT_AUTO_OTHER_WAIT_MS`, `TFT_AUTOPLAY_MAX_MS`. Cuối phiên log tổng kết `tokenSaving(): gọi AI X lần, bỏ qua Y lần`. Khi có click/drag vẫn đọc lại ngay (delay ngắn) để kiểm tra hiệu lực.
- **Log:** `data/logs/app.log` (`[auto N] autoplayLoop()/parseScreen()/planAutoplay()/autoAct()/act()`, `tokenSaving()`, `[auto] startAutoplay()/stopAutoplay()`) + `data/sessions/<trận>/actions.jsonl` (từng click: toạ độ chuẩn hoá + pixel + lý do + foreground + round/level/gold).

## 9. Setup ván mới, lịch sử ván, bài học & media GC (2026-12-25)

- **Setup ván mới** (`scripts/setup-match.mjs` / `npm run match:new`, hoặc nói "setup ván mới đi" với agent):
  1. `runMediaGc()` dọn ảnh cũ trong `data/sessions/**` (mặc định 300 ảnh / 200MB / 7 ngày; mỗi session giữ 10 ảnh mới nhất).
  2. `pruneHistory()` giữ tối đa 100 ván (`TFT_HISTORY_KEEP`), lessons giữ vĩnh viễn.
  3. Tạo `data/sessions/<sessionId>.json` mới + marker `data/next-match.json` `{sessionId, matchNumber, requestedAt, note, kbPatch, lessonsCount}`.
  4. Cập nhật `data/history/INDEX.md`; in tóm tắt Ván #N + ván trước + bài học mới nhất.
  5. App đang mở tự gọi `applyPreparedMatchIfAny()` (`consumePreparedMatch()`) ở `ready-to-show`, `startAutoplay()`, `doAnalyze()`, `newGame()` → chốt ván cũ (`finishMatch`), sang session mới, hiện `🆕 Đã setup Ván #N`; **không cần restart** (trừ khi vừa sửa code).
- **Trong ván:** mỗi lượt auto `ensureMatchRecord()` tạo `data/history/<id>/match.json` (status `playing`, `matchNumber`), `trackState()` ghi event `state` (round/screen/vàng/máu/shop/board/bench/items/offered), mỗi action ghi event `action`.
- **Chốt ván** (`finishMatch`): khi F6 Trận mới, setup ván mới, auto dừng do hết trận/màn hình lạ/hành động vô hiệu/quá thời gian, hoặc thoát app → `finalizeMatch()` ghi `status:"finished"`, `stopReason`, `final:{roundId,level,gold,hp,screenType}`, `stats:{iterations,actions,screens}`, copy `actions.jsonl`, cập nhật `INDEX.md`.
- **Bài học:** `node scripts/history.mjs note "lỗi + cách sửa"` → `data/history/lessons.jsonl` + `LESSONS.md` + `INDEX.md` (tự gắn ván gần nhất; `--match`, `--number`, `--kind`, `--evidence`). `history.mjs list|show latest|lessons` để xem.
- **Quy trình agent qua từng ván (Ván #1 → #6):** xem `docs/EXPERIENCE.md`; debug log: `docs/DEBUG.md`.
- **Media GC:** module `src/media-gc.mjs`, tự gọi sau mỗi capture (≤60s/lần), startup, hourly, chốt ván, setup; log `mediaGc()`.
