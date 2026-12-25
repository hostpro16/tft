# Thiết kế: 2 chế độ — Tự chơi & Học anh ViAn chơi (vòng tròn học)

Ngày: 2026-12-25 · Trạng thái: chờ anh ViAn duyệt trước khi build

## 1. Mục tiêu & lý do

TFT Quân Sư có **2 chế độ** trên cùng overlay:

| Chế độ | Tên | Làm gì |
|---|---|---|
| **1** | **Tự chơi** (Auto-play) | Như hiện tại: tự chụp → vision → advisor/policy → tự click/kéo/phím. Đã có chốt comp sớm 2-2, xếp tank trên – carry góc, ghép/lắp đồ theo hướng dẫn, roll lvl 7 tìm 2★, giữ máu. |
| **2** | **Học anh chơi** (Learn) | **Chỉ ghi, KHÔNG gửi bất kỳ input nào vào game.** Ghi "bức tranh lớn" cả trận: timeline vòng (máu, vàng, cấp, XP, shop, board, bench, đồ, lõi/augment, trait), ảnh chụp màn hình game, toạ độ chuột + nút bấm (click, kéo, wheel, phím) kèm thời gian. |

**Vòng tròn học:** sau trận, nếu top cao (top 4+, sâu hơn với top 1–2) → phân tích **vì sao thắng**: tempo (lên cấp/roll lúc nào, còn bao nhiêu vàng), lõi augment chọn ở mốc nào, đồ gì ghép cho ai, giữ máu ra sao, đi **reroll hay fast 8**, đội hình **lên form lúc nào** (2★/3★), vị trí xếp. Kết quả lưu thành **playbook + bài học**; chế độ 1 đọc playbook để chơi giống hơn → ván sau lại có thêm dữ liệu. Top thấp → phân tích lỗi để tránh.

## 2. Mục tiêu cụ thể (Goals)

1. Overlay có chuyển chế độ rõ ràng: **Tự chơi** (F10 như cũ) và **Học anh chơi** (nút riêng + phím F4).
2. Chế độ Học ghi đủ dữ liệu để trả lời các câu hỏi phân tích ở trên, chạy nền nhẹ, không làm chậm game, không giành focus.
3. Cuối trận: tạo gói dữ liệu `learn/` (inputs, snapshots, shots, summary) + script phân tích sinh bản nháp `analysis.md`; em (agent) đọc và viết playbook/bài học.
4. Chế độ Tự chơi đọc playbook/bài học (nếu có) để điều chỉnh: mốc lên cấp, thời điểm roll, thứ tự ghép/lắp đồ, ưu tiên augment, vị trí. Không có playbook → giữ hành vi hiện tại (không hồi quy).

## 3. Không làm (Non-goals)

- Không đọc bộ nhớ game, không sửa file game, không can thiệp client (giữ nguyên giới hạn an toàn của auto).
- Không upload dữ liệu lên mạng; mọi thứ lưu local trong `data/`.
- Chế độ Học **không** tự quyết/không click; không hiện lời khuyên realtime khi đang ghi (trừ khi anh bấm F8 thủ công như hiện tại).
- Không cố suy luận ý định từng thao tác realtime; phân tích là sau trận.
- Không đọc clipboard, không ghi phím gõ ngoài cửa sổ TFT.

## 4. Chống mục tiêu (Anti-goals — thất bại nếu phạm)

- Chế độ Học gửi input vào game (kể cả click nhầm) → **cấm tuyệt đối**: mọi hàm input trong `autoAct` phải chặn khi `mode === "learn"`.
- Ảnh/dữ liệu phình vô hạn → có trần ảnh mỗi ván + GC.
- Làm game giật/lag hoặc cướp foreground khi anh đang chơi tay → polling nhẹ (50ms), ghi file bất đồng bộ, không gọi SetForegroundWindow trong lúc học (trừ khi chính app đang ở foreground lúc bật? không — chỉ gọi khi bắt đầu bằng nút/hotkey thì không cần focus game).
- Ghi dữ liệu ngoài game (chat, mật khẩu) → chỉ ghi khi foreground là cửa sổ TFT.

## 5. Ràng buộc kỹ thuật hiện có

- Electron main (`src/main.mjs`), preload (`src/preload.cjs`), overlay (`src/renderer/{index.html,renderer.js,styles.css}`).
- `captureToFile(tag)` chụp cửa sổ TFT kể cả khi bị che; `parseScreen()` đọc state (OpenRouter deepseek, ~1–3s, ~$0.0003/lần); `detectItemSlotsFromBitmap` + `readItemColumn` đọc cột đồ bằng pixel/crop.
- `input-win.mjs`: koffi/user32 (`cursorPos()`, `foreground()`, `findGameWindow()`, `focusGame()`, `key()`, `click()`, `drag()`).
- Lưu trữ: `data/sessions/<id>/` (actions.jsonl, ảnh auto-*.jpg), `data/history/<id>/match.json`, `data/history/LESSONS.md`, `data/history/INDEX.md`.
- Bàn phím tắt toàn cục hiện có: F5 sync, F6 new game, F7 hide, F8 analyze, F9 scout, F10 auto. → **F4 = Học anh chơi** (bật/tắt).
- Layout chuẩn hoá 0–1000 trong `game-layout.mjs` (shop 307/413/516/621/720 y=872; buyXp 202,840; reroll 202,907; bench 224+60i y=690; board 16 hex; itemSlots x=15 y=271+49i; augment 293/512/730 y=500; opponents x=983).

## 6. Thiết kế

### 6.1 Chuyển chế độ (UI + IPC + state)

- Overlay **chỉ có 2 nút chính** khi mở app: **`▶ Tự chơi`** (F10) và **`🎓 Học chơi`** (F4). Chế độ đang chạy tô sáng + đổi nhãn thành `⏹ Dừng tự chơi` / `⏹ Dừng học`; trạng thái ngắn gọn bên dưới (vd "Đang ghi ván #4 · 12:34 · 34 ảnh · 210 thao tác"). Thu gọn vẫn thấy badge chế độ (AUTO / HỌC).
- Các nút phụ hiện có (Nạp tri thức, Phân tích F8, Soi F9, Trận mới F6) **ẩn khỏi mặt chính** — vẫn dùng được qua phím tắt toàn cục (và có thể gom vào menu `⋯` nhỏ nếu cần). Nút ẩn/thu gọn vẫn giữ như cũ.
- Bấm **🎓 Học chơi** xong anh ViAn sẽ nhắn em để em debug trực tiếp: chế độ Học phải log đầy đủ từng bước vào `data/logs/app.log` với tag `learn()` (bắt đầu/dừng, mỗi snapshot: round/vàng/máu/cấp, số input theo loại, ảnh chụp, lỗi capture/vision, trạng thái foreground) để em theo dõi và sửa ngay khi anh báo.
- IPC mới: `tft:learnStart`, `tft:learnStop`; `tft:getState` thêm `mode: "idle" | "auto" | "learn"` và `learn: { active, sessionId, inputs, shots, snapshots, startedAt }`.
- Bắt đầu Học: nếu auto đang chạy → dừng auto trước; tiêu thụ marker `next-match.json` nếu có (như F10) hoặc dùng session hiện tại; gọi `startMatch` nếu session chưa có trong history; tạo `learn/` và ghi meta; bật recorder. **Không** gọi `focusGame`.
- Bắt đầu Auto khi đang Học → dừng Học (flush dữ liệu) rồi chạy Auto như cũ.
- Dừng Học: nút/F4, "setup ván mới", hoặc tự dừng khi phát hiện hết trận (snapshot `gameEnded` hoặc `screenType === "other"` liên tiếp ≥ 6 lần ≈ 30s). Khi dừng: flush queue, tổng hợp `summary.json`, chạy nháp `analysis.md`, log OK.
- Chặn input: trong `main.mjs` mọi `autoAct`/`doClick`/`doDrag`/`doKey` kiểm tra `learnMode` → throw; `input.click/key/drag` không được gọi từ recorder.

### 6.2 Recorder (main process, module mới `src/learn-recorder.mjs`)

**Input polling 50ms** (chỉ khi `gameTitleOk(foreground().title)`):
- Chuột: `cursorPos()` + `GetAsyncKeyState` cho L/R/M/X1/X2. Phân biệt:
  - `click`: xuống + lên < 3s, di chuyển < 12px → `{t, type:"click", button, x, y, nx, ny}` (pixel + norm 0–1000).
  - `drag`: xuống, di chuyển ≥ 12px, lên < 3s → `{t, type:"drag", button, from:{x,y,nx,ny}, to:{...}, durationMs, path?}` (path rút gọn: điểm giữa).
  - `wheel`: gộp mỗi 100ms → `{t, type:"wheel", delta, x, y}`.
- Phím: các VK game-relevant (A–Z, 0–9, Space, Enter, Tab, Esc, mũi tên, Shift/Ctrl/Alt là cờ `mods`) → chỉ ghi lúc **nhấn xuống**: `{t, type:"key", key:"D", vk, mods}`.
- Mỗi event kèm `roundId` gần nhất (từ snapshot) + `screenType` gần nhất.
- Ghi nối vào `data/history/<id>/learn/inputs.jsonl` qua hàng đợi async (không block vòng poll).

**Ảnh chụp (`learn/shots/shot-<ts>.jpg`)**:
- Dùng capture TFT window 1280×700 JPEG (như auto). Chụp: lúc bắt đầu; mỗi **6 giây** (`TFT_LEARN_SHOT_MS`); thêm 1 ảnh sau mỗi cụm input (cụm kết thúc ≥ 400ms, cách ảnh trước ≥ 2s).
- Trần `TFT_LEARN_MAX_SHOTS=300` (~50MB/ván); vượt → xoá ảnh cũ nhất. GC ảnh học ở lúc dừng + `setup-match` (chỉ giữ ảnh 10 ván học gần nhất; xem §7b).
- Kèm `shots/index.jsonl` (ts, file, roundId, trigger).

**State snapshot (`learn/snapshots.jsonl`)**:
- Mỗi **5 giây** (`TFT_LEARN_SNAP_MS`; combat 8s) + khi roundId/screenType đổi + đầu/cuối. Tái dùng capture + `parseScreen()` + pixel item detect/crop read. Không gọi advisor narrative; có thể gọi advisor nhẹ để lưu `advice.finalComp.carry/compId` và `planAutoplay` gợi ý (chỉ ghi, không thực thi) để so sánh "auto sẽ làm gì" vs "anh làm gì".
- Bản ghi: `{t, roundId, stage, round, screenType, level, gold, hp, xp?, shop[5], board[], bench[], items[], augmentsOffered[], augmentsOwned[], traits[], orbs, timeLeft, advice:{compName, carryName, planTypes[]}}`.
- Có cờ `TFT_LEARN_VISION=0` để tắt vision (chỉ ảnh + input + pixel item; rẻ hơn nhưng thiếu vàng/máu/cấp).

**Kết quả trận**: `learn/result.json` do anh cho biết sau trận (placement, LP, tier) qua `node scripts/history.mjs result` hoặc em ghi khi anh báo; script phân tích nhận `--placement N` nếu chưa có file.

**Log debug (`data/logs/app.log`)**: mọi bước của chế độ Học ghi tag `learn()`: bật/dừng (lý do, sessionId, ván #), snapshot mỗi lần (roundId, screenType, vàng/máu/cấp, số item đọc được, ms vision, cost), đếm input mỗi 10s (click/drag/key/wheel, foreground), ảnh chụp (file, trigger, tổng số), lỗi capture/vision (không làm dừng recorder), tổng kết khi dừng (thời lượng, tổng input, tổng ảnh, tổng snapshot, chi phí vision). Khi anh nhắn "đang học" em đọc log này để debug realtime.

### 6.3 Phân tích sau trận

**Script `scripts/analyze-learn.mjs <sessionId> [--placement N]`** (thuần local, không tốn token):
- Bảng timeline theo vòng: HP (đầu/cuối, Δ), vàng, cấp/XP, số tướng board, số 2★/3★, đồ chưa gắn/đã gắn, augment, trait, comp đề xuất.
- Input ↔ vùng game (dùng layout): click shop slot → mua; click buyXp (202,840) → mua XP; click reroll (202,907) → roll; drag bench→board (vị trí nào) → đặt tướng; drag item→item (combine) / item→board (equip); click opponents → soi; click augment card.
- Chỉ số tempo: các mốc lên cấp (lv4→5→6→7→8 ở vòng nào), tổng vàng ước tính đổ vào XP vs roll (đếm click buyXp/reroll × 4/2 vàng), thời điểm board lên 2★ đầu tiên / 3★ đầu tiên, thời điểm chốt comp (khi board khớp ≥ 4 tướng của 1 comp).
- Quản lý máu: các vòng tụt máu mạnh, chuỗi thắng/thua, máu trung bình từng stage.
- Đồ: timeline ghép/lắp theo tên món (KB), ai nhận.
- Lõi augment: các thẻ xuất hiện (từ snapshot) + thẻ chọn (suy từ click card/vị trí).
- Xuất `learn/analysis.md` (bảng + nhận xét heuristic "đúng/sai so với khuyến nghị KB") và in tóm tắt ra terminal.

**Em (agent) sau trận**:
- Đọc `analysis.md` + KB + ảnh chọn lọc → viết `data/playbook/PLAYBOOK.md` (diễn giải cho người) và cập nhật `data/playbook/index.json` (máy đọc):
  ```json
  { "updatedAt": "...", "patch": "19.2b", "comps": { "431xxx": {
      "name": "Trickshot · Draven · Kai'Sa",
      "levelRounds": { "4": "2-1", "5": "3-1", "6": "3-2", "7": "4-1", "8": "5-1" },
      "roll": { "level": 7, "fromRound": "4-1", "floorGold": 10, "note": "roll lên 2★ khi máu thấp, không chờ 50" },
      "itemOrder": { "Draven": ["Infinity Edge","Spear of Shojin","Striker's Flail"], "Kai'Sa": ["Guinsoo's Rageblade","IllBeats Emblem","Kraken's Fury"], "Braum": ["Crownguard","Gargoyle Stoneplate","Spirit Visage"], "Swain": ["Gargoyle Stoneplate","Protector's Vow","Warmog's Armor"] },
      "components": ["Recurve Bow","Needlessly Large Rod","B.F. Sword","Tear of the Goddess"],
      "augments": ["..."],
      "placement": "tank hàng trên giữa, carry góc sau",
      "evidence": [{ "sessionId": "...", "placement": 1, "hpAt4_1": 62 }] } } }
  ```
- `recordLesson` các bài học mới (kind `learn-analysis`), `INDEX.md`/`LESSONS.md` cập nhật.
- Chỉ ghi playbook từ ván **top 4 trở lên** (top 1–2 ưu tiên cao nhất); ván top thấp → chỉ thêm lesson "lỗi cần tránh".

### 6.4 Chế độ Tự chơi đọc playbook (`src/playbook.mjs`)

- `loadPlaybook()` đọc `data/playbook/index.json` (cache, chấp nhận schema, bỏ qua nếu lỗi/patch khác).
- Dùng trong:
  - `autoplay-plan.mjs`: mốc lên cấp (override `benchmarkLevel` theo `levelRounds` nếu patch khớp), luật roll (dùng `roll.level`, `fromRound`, `floorGold`), thứ tự ghép/lắp đồ (mở rộng `guideItems`/ưu tiên món đầu theo `itemOrder`), vị trí (giữ role-based, ghi chú playbook).
  - `advisor.mjs`: ưu tiên augment theo `augments` của comp trong playbook (cộng điểm nhẹ khi chấm augment).
- Fallback: không có playbook → đúng hành vi hiện tại. Có cờ `TFT_PLAYBOOK=0` để tắt.
- Mỗi lần áp playbook ghi log `playbook()` để còn kiểm chứng.

### 6.5 Lưu trữ, chi phí, quyền riêng tư

- Thư mục: `data/history/<id>/learn/{inputs.jsonl,snapshots.jsonl,shots/,shots/index.jsonl,summary.json,analysis.md,result.json}`.
- GC: ảnh learn nằm trong `data/history` (miễn nhiễm `runMediaGc` của sessions); cap 300 ảnh/ván; giữ ảnh 10 ván học gần nhất; các file log/summary/analysis giữ theo `pruneHistory` (100 ván).
- Chi phí vision ở chế độ Học: ~1 snapshot/5–8s → 1 ván ~20 phút ≈ 60–100 lần ≈ **$0.02–0.05** (deepseek). Có `TFT_LEARN_VISION=0` để tắt.
- Chỉ ghi input khi TFT foreground; không clipboard; ảnh chỉ cửa sổ game.
- Env: `TFT_LEARN_SHOT_MS` (6000), `TFT_LEARN_SNAP_MS` (5000), `TFT_LEARN_COMBAT_SNAP_MS` (8000), `TFT_LEARN_MAX_SHOTS` (300), `TFT_LEARN_VISION` (1), `TFT_PLAYBOOK` (1).

## 7. Kiểm thử

- Unit test `src/learn-recorder.mjs` (thuần, không cần game): máy trạng thái click/drag/wheel/key; lọc input khi không phải foreground; map toạ độ → vùng (shop/buyXp/reroll/board/bench/item/augment); tổng hợp summary (round timeline, đếm XP/roll clicks, form timing); cap ảnh.
- Test `playbook.mjs`: đọc playbook hợp lệ/lỗi/patch khác → fallback; `planAutoplay` + `advisor` dùng playbook mà không vỡ 99 test hiện có.
- Test mode: bật Học thì dừng Auto; `autoAct` bị chặn khi Học; IPC state `mode` đúng.
- Chạy thử thật: 1 ván học (anh chơi tay) → kiểm tra `inputs.jsonl`/`shots`/`snapshots`/`analysis.md` đọc được, rồi 1 ván Tự chơi xác nhận dùng playbook.

## 7b. Chốt sau builder check (2026-12-25)

1. **Cơ chế ghi input:** dùng polling tần số cao **25ms** bằng `cursorPos()` + `GetAsyncKeyState` (L/R/M/X1/X2 + phím game) làm nguồn chính — đơn giản, ổn định trong Electron main, không cần native hook/message-loop callback. Ghi chú rõ trong `summary.json` nếu không bắt được `wheel` (GetAsyncKeyState không trả delta lăn) — **không ghi wheel ở bản 1**; nếu thực tế thấy mất click ngắn thì mới nâng cấp lên `WH_MOUSE_LL`/`WH_KEYBOARD_LL` ở bản sau. Chấp nhận: click người thật thường 60–120ms nên 25ms bắt đủ.
2. **Nơi lưu & vòng đời dữ liệu học:** chuyển toàn bộ bundle sang **`data/history/<sessionId>/learn/`** (cùng chỗ với `match.json`, sống theo `pruneHistory` 100 ván, không bị `pruneOldSessions(SESSIONS_DIR, 5 ngày)` xoá và không tính vào quota `runMediaGc` của sessions). Ảnh học có GC riêng: trần **300 ảnh/ván**; giữ ảnh của **10 ván học gần nhất**, ván cũ hơn chỉ giữ `inputs.jsonl`, `snapshots.jsonl`, `summary.json`, `analysis.md`, `result.json`. `runMediaGc` phải bỏ qua thư mục `data/history`.
3. **`TFT_LEARN_VISION=0`:** nghĩa là **tắt hẳn vision** — chỉ ghi ảnh + input, không có `roundId`/`screenType`/vàng/máu/cấp, không auto-detect hết trận; anh dừng bằng nút/F4. Mặc định `=1` (như thiết kế chính).
4. **Khung toạ độ chuột:** luôn ghi **pixel màn hình thật** `(x, y)`; `(nx, ny)` 0–1000 tính theo **rect cửa sổ TFT lúc đó** (`gameBounds(TFT_WINDOW_RE)`), và lưu kèm `win:{x,y,w,h}` trong mỗi event (hoặc header khi rect đổi). Nhờ vậy dời/đổi cỡ cửa sổ hay DPI khác vẫn map đúng vùng layout (shop/buyXp/reroll/board/bench/item). Không chặn/không cảnh báo cứng khi cửa sổ lệch chuẩn, chỉ log WARN `learn()` nếu rect khác 2560×1440 lần đầu.

## 8. Việc còn lại cho builder (decision của em — anh có thể bỏ qua hoặc đổi)

- Bảng mã VK → tên phím hiển thị; gộp bao nhiêu pixel giao động chuột.
- Bố cục 2 nút chế độ trong overlay (kể cả chế độ thu gọn) và màu trạng thái.
- Heuristic phát hiện hết trận (other streak ≥ 6) và thời điểm ghi `result.json`.
- Cân bằng tần suất chụp ảnh/snapshot để không nặng máy.
- Schema playbook mở rộng thêm nếu dữ liệu ván sau cho thấy cần.
