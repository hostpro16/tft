# TFT Advisor — Chỉ mục dự án (AGENTS.md)

> Đây là file chỉ mục. Mọi kiến thức của dự án nằm trong `docs/`.
> Agent đọc file này trước, rồi mở đúng file docs cần dùng. Khi phát hiện kiến thức mới (API, luật game, lỗi, cách chạy) thì **ghi vào docs tương ứng**, không để trong đầu.

## Dự án là gì

Tool **TFT Quân Sư** cho Windows — **C# .NET 11 / WinForms (chuyển từ Electron 2026-12-28)**, chế độ quân sư thuần logic: anh ViAn bấm **F8 Phân tích** / **F9 Soi lobby** → app chụp **1 ảnh** tại thời điểm quan trọng → AI đọc trận (OpenRouter/OpenCode, có fallback) → engine logic (`TftAdvisor.Core/Advisor.cs`) đối chiếu kho tri thức MetaTFT (Set 19, filter: Ranked · patch mới nhất · Last 3 Days · Diamond+ · Top 4 Rate · bỏ Situational) → hiển thị lời khuyên trên overlay WinForms.

- **Solution C#:** `TftAdvisor.slnx` gồm `TftAdvisor.Core`, `TftAdvisor.App` (WinForms `TftQuanSu.exe`), `TftAdvisor.Cli`, `TftHand.Mcp`, `TftAdvisor.Tests` (test console không NuGet). Build: `dotnet build TftAdvisor.slnx`; chạy: `dotnet run --project TftAdvisor.App`; test: `dotnet run --project TftAdvisor.Tests`. Chi tiết `docs/CSHARP.md`.
- Node/Electron cũ (`src/*.mjs`, `scripts/*.mjs`, `package.json`) đã xoá khỏi repo (còn trong git history); bản chính thức là C#. Test fixture còn ở `test/fixtures/parsed-sample.json`.

- **ĐÃ XOÁ auto-play & Học chơi (2026-12-27):** không inject chuột/phím, không đọc/log bàn phím/chuột, không koffi. Chỉ **lưu ảnh thuần** (`data/sessions/<trận>/*.jpg`) do người dùng chủ động chụp. Không gọi narrative LLM; engine quân sư thuần logic.
- **Tiết kiệm token:** không polling nền; ảnh trùng lần phân tích trước → cache, không gọi lại vision; không tự soi lobby (F9 thủ công); `max_tokens` vision 800.
- Ngôn ngữ giao tiếp với anh ViAn: tiếng Việt (xưng "em", gọi "anh ViAn"). Code, tên biến, log: tiếng Anh.
- Triết lý quyết định: **timeline trận đấu (giây/phút) là gốc** → tempo vòng → khung đội → augment → scout lobby tránh trùng → chốt đội hình cuối.
- Mục tiêu chất lượng qua từng ván: **Ván #1 sửa nhiều lỗi → #2 ít lỗi hơn → #3, #4, #5, #6 mượt dần** nhờ lịch sử ván + bài học tích luỹ.

## Bản đồ tài liệu (`docs/`)

| File | Nội dung |
|---|---|
| `README.md` (root) | Giới thiệu, cài đặt, lệnh nhanh, cảnh báo ToS, liên kết docs |
| `docs/TIMELINE.md` | ★ Dòng thời gian 1 ván theo giây/phút + mốc quyết định ★★★ |
| `docs/FLOW.md` | Luồng quân sư + auto-play + cancel/epoch + lịch sử/setup |
| `docs/DATA.md` | API MetaTFT, filter, schema kho tri thức |
| `docs/DECISIONS.md` | Quyết định đã chốt + các chỗ còn chờ anh ViAn |
| `docs/SCRIPTS.md` | Lệnh chạy, script, biến môi trường, module |
| `docs/DEBUG.md` | **Cách đọc log & debug auto-play (BẮT BUỘC đọc khi có lỗi)** |
| `docs/EXPERIENCE.md` | **Quy trình setup ván mới + lịch sử ván + bài học tích luỹ** |
| `docs/AUTOPLAY.md` | (đã xoá — chế độ auto-play bị bỏ 2026-12-27; app chỉ còn quân sư) |
| `docs/GOTCHA.md` | Bẫy/lỗi đã gặp, cách tránh |
| `docs/ENVIRONMENT.md` | Máy, phiên bản, biến môi trường (KHÔNG bao giờ in giá trị key) |
| `docs/HAND.md` | ★ Hand mới (Windows input + guard + profile + log JSONL 500 dòng) + MCP tools + Jev Decisions API |
| `docs/CSHARP.md` | ★ Solution C# .NET 11 (Core/App/Cli/Mcp/Tests), lệnh build/test/chạy, MCP config |
| `docs/TASKS.md` | ★ Task playbook cho hand (Task #01: Bật LoL → TFT Xếp Hạng → accept → vào trận), phân loại engine task-agnostic vs TASK-01-ONLY, lệnh `tft-cli task run task-01` |
| `docs/SKILLS.md` | ★ Học kĩ năng kiểu brain_eye_hand: copy `brain_eye_hand/` vào repo, gõ tên kĩ năng ("mua tướng") + bấm Học → Phân tích tự lưu `data/skills/<slug>/flow.json` + `meta.json`; xem bằng `tft-cli skill list` |
| `docs/OPENSKY.md` | Tóm tắt nghiên cứu repo Opensky (repo gốc đã xoá khỏi docs cho nhẹ) |
| `docs/superpowers/specs/` | Bản thiết kế (advisor, auto-play) |
| `docs/superpowers/plans/` | Kế hoạch thi công |

## Bản đồ thư mục

```
AGENTS.md              ← file này (chỉ mục)
README.md              ← giới thiệu + quick start
docs/                  ← living documents (xem bảng trên)
scripts/
  sync-meta.mjs        ← đồng bộ kho tri thức MetaTFT → data/kb/
  setup-match.mjs      ← setup ván mới (GC ảnh, tạo session + marker, in bài học)
  history.mjs          ← CLI lịch sử ván & bài học (list/show/lessons/note)
  probe-input.mjs      ← đọc screen/cursor/foreground/TFT bounds (KHÔNG click)
  test-input.mjs       ← test input cô lập
  smoke-electron.mjs / smoke-pipeline.mjs / show-log.mjs
src/
  main.mjs             ← Electron main: overlay, hotkey, chụp ảnh, IPC, auto-play, history/setup, media GC
  preload.cjs          ← cầu IPC whitelist (window.tft.*)
  renderer/            ← overlay UI (index.html có CSP, styles.css, renderer.js)
  vision.mjs           ← parseScreen/parseScout/narrate/locate* (AbortSignal, provider/model)
  opencode.mjs         ← cầu OpenCode CLI (spawn, abort, parse JSON lines)
  openrouter.mjs       ← fallback OpenRouter direct (vision)
  advisor.mjs          ← bộ não quân sư: state + KB → Advice (hàm thuần, có test)
  autoplay-plan.mjs    ← policy thuần: state+advice+kb+memory → intent (place/buy/equip/buyXp/reroll/augment/scout/carousel/wait/stop)
  autoplay-runner.mjs  ← vòng lặp auto-play (autoplay.mjs re-export runAutoplayLoop)
  action-safety.mjs    ← scaleGrid, validateClick/Drag/Key, inputAllowed (AUTO-1)
  input-win.mjs        ← koffi FFI user32: click, drag, key, foreground, focusGame, gameBounds
  game-layout.mjs      ← toạ độ UI chuẩn hoá 0-1000 (shop/xp/reroll/augment/bench/board/item/lobby) + data/layout.json
  capture-plan.mjs     ← chọn source chụp (window TFT vs screen) + delay ẩn overlay
  run-guard.mjs        ← epoch + AbortController cho analyze/scout
  window-bounds.mjs    ← clamp cửa sổ vào workArea
  history.mjs          ← lịch sử ván + bài học (data/history/INDEX.md, LESSONS.md, match.json, events.jsonl)
  media-gc.mjs         ← chống đầy ảnh vô hạn (300 ảnh / 200MB / 7 ngày)
  match-setup.mjs      ← prepare/read/consume marker data/next-match.json
  kb.mjs, timeline.mjs, kbdiff.mjs, prompts.mjs, session.mjs, config.mjs, logger.mjs
data/
  kb/                  ← kho tri thức JSON (commit/giữ lại, ~2MB)
  sessions/            ← ảnh + actions.jsonl từng trận (gitignore; tự dọn)
  history/             ← lịch sử ván + lessons (gitignore; runtime)
  logs/                ← app.log (gitignore)
test/                  ← test node:test
```

## Lệnh nhanh

```powershell
npm start                 # mở overlay (Electron)
npm run match:new         # setup ván mới (hoặc: node scripts/setup-match.mjs "ghi chú")
npm run history -- list   # xem lịch sử ván; show latest; lessons; note "..."
npm run sync              # đồng bộ MetaTFT → data/kb (bỏ qua nếu còn mới)
npm run sync:force        # ép đồng bộ lại
npm test                  # chạy test node:test
npm run check             # node --check các file chính
npm run logs              # 80 dòng cuối data/logs/app.log
npm run logs:err          # lọc ERROR/WARN
node scripts/probe-input.mjs  # đọc screen/cursor/foreground/TFT bounds (không click)
```

## Quy trình sử dụng (cho anh ViAn)

1. Trước ván: nói **"setup ván mới đi, tôi chuẩn bị vào trận này"** → agent chạy `node scripts/setup-match.mjs` (tự dọn ảnh cũ, tạo session + marker, in Ván #N + bài học ván trước; app đang mở tự nhận marker, **không cần restart** trừ khi vừa sửa code).
2. Vào trận (game để **Borderless/Windowed**, 2560×1440 hoặc chỉnh `data/layout.json`), chờ màn planning (có shop + vàng + vòng 1-2) rồi bấm **F10 / ▶ Auto-play**. Overlay tự thu gọn ~300×126px; bấm **▾** để mở rộng.
3. **Dừng khẩn cấp:** **F10** lần nữa hoặc nút **⏹ Dừng Auto / Dừng**.
4. Thủ công khi cần (trong mục "Thủ công" ẩn): F5 Nạp tri thức · F8 Phân tích · F9 Soi lobby · F6 Trận mới · F7 Ẩn/hiện.

## Quy ước cho agent

1. **Thứ tự đọc:** `AGENTS.md` → `docs/DEBUG.md` → `docs/EXPERIENCE.md` → `docs/AUTOPLAY.md` → `docs/FLOW.md` → `docs/GOTCHA.md` (đọc `TIMELINE.md` khi sửa logic quân sư).
2. Mọi kiến thức mới (endpoint, công thức, luật vòng, lỗi, cách chạy, toạ độ) phải cập nhật vào `docs/` tương ứng (living document).
3. Quyết định nào của anh ViAn chưa có → ghi `docs/DECISIONS.md` kèm mặc định tạm, đánh dấu ⚠️. Quyết định trong game quan trọng → ★★★ trong `docs/TIMELINE.md`.
4. Không bao giờ đọc/in giá trị secret (`.env`, key). Chỉ kiểm tra SET/EMPTY, độ dài, hash. Không commit file secret/log/session.
5. **Auto-play:** được phép inject chuột/phím (koffi + user32) theo xác nhận của anh ViAn; vẫn không đọc bộ nhớ game, không sửa file game; giữ input guard AUTO-1..AUTO-5 (chỉ gửi khi active + game foreground + overlay không focus + toạ độ hợp lệ), Dừng khẩn cấp, log từng bước.
6. Trước khi nói xong: `node --check` các file vừa sửa (và `npm test` khi sửa logic thuần). **Chạy thật > test giả:** ưu tiên kiểm chứng trong trận thật, dùng `TFT_AUTOPLAY_DRY=1` để thử không click.
7. **Nhiều phiên/agent cùng sửa:** kiểm tra `LastWriteTime` các file và import của `src/main.mjs` trước khi ghi; tránh ghi đè file phiên khác (`autoplay.mjs`, `autoplay-runner.mjs`, `input-win.mjs`, `main.mjs`, `vision.mjs`).

## Debug (bắt buộc — cực kỳ quan trọng)

- Khi có lỗi hoặc cần kiểm tra auto-play: đọc **`docs/DEBUG.md`** TRƯỚC khi sửa code. Log: `data/logs/app.log` (STEP/OK/WARN/ERROR + step + fn + JSON), hành động: `data/sessions/<trận>/actions.jsonl`, ảnh: `data/sessions/<trận>/auto-*.jpg`.
- Quy trình: (1) chắc chắn app mới đang chạy + F10 OK, (2) lọc 200–300 dòng cuối `app.log`, (3) đối chiếu `actions.jsonl` (toạ độ norm + pixel + foreground), (4) xem ảnh `auto-*.jpg` mới nhất, (5) phân loại & sửa đúng chỗ.
- Khi user báo lỗi: **xem `screenType` trước** — `other` = sảnh/lobby/loading/"Đội của tôi"/kết thúc, không phải lỗi auto.
- Restart app: chỉ kill tiến trình main Electron của `C:\Dev\tft` (CommandLine chứa đường dẫn project, không có `--type=`), rồi `Start-Process electron.exe 'C:\Dev\tft' -WorkingDirectory 'C:\Dev\tft'`. Smoke dùng `--user-data-dir` riêng.
- Log của `scripts/setup-match.mjs`: `STEP | [setup] prepareNewMatch() | SETUP VÁN MỚI | {...}`; app nhận marker: `STEP | [setup] applyPreparedMatchIfAny() | áp dụng SETUP VÁN MỚI từ marker`.

## Ván mới & tích luỹ kinh nghiệm (bắt buộc)

- **Trigger:** user nói "setup ván mới đi", "tôi chuẩn bị vào trận này", "chuẩn bị vào trận", "ván mới nhé"… → agent chạy ngay `node scripts/setup-match.mjs "ghi chú nếu có"` (hoặc `npm run match:new`), KHÔNG hỏi lại.
- Script tự: dọn ảnh cũ (media GC — **300 ảnh / 200MB / 7 ngày**), prune lịch sử (giữ 100 ván, lessons giữ mãi), tạo session + marker `data/next-match.json`, cập nhật `data/history/INDEX.md`, in Ván #N + ván trước + bài học. App đang mở tự consume marker ở ready-to-show / F10 / F8 / F6.
- Sau khi chạy: nhắc user bài học quan trọng + "vào trận, chờ màn planning rồi bấm ▶ Auto-play / F10".
- **Ghi bài học** khi user sửa/chỉ dẫn hoặc tool phát hiện lỗi: `node scripts/history.mjs note "lỗi + cách sửa"` (tự gắn ván gần nhất) → `data/history/lessons.jsonl` + `LESSONS.md`.
- Xem lịch sử: `node scripts/history.mjs list | show latest | lessons`. Chi tiết: `docs/EXPERIENCE.md`.

## Trạng thái hiện tại

- [x] Khảo sát MetaTFT API + bảng luật Set 19 (`docs/DATA.md`), timeline (`docs/TIMELINE.md`)
- [x] Đồng bộ KB (`scripts/sync-meta.mjs`) → `data/kb/` (TFTSet19 · patch 19.2b · 68 comp · 373 augment · 125 unit)
- [x] Engine quân sư + luồng Phân tích/Soi lobby/narrative (OpenCode local + OpenRouter fallback)
- [x] Overlay Electron nhỏ gọn (340px, tự thu 300×126 khi auto), hotkey F5–F10, khung thủ công ẩn, dòng "Gửi ảnh tới"
- [x] Bảo mật: sandbox, CSP, chặn window.open/navigate, preload whitelist, content protection, epoch/AbortSignal cancel
- [x] Auto-play: koffi FFI input, chụp window TFT/an toàn, policy place/buy/equip/buyXp/reroll/augment/scout/carousel, verifyAction, bảng toạ độ UI canh từ ảnh thật, dry-run
- [x] Debug: log từng bước `data/logs/app.log` + `actions.jsonl`; `docs/DEBUG.md`
- [x] Lịch sử ván + bài học tích luỹ (`data/history/INDEX.md`, `LESSONS.md`), setup ván mới bằng `scripts/setup-match.mjs` + marker `data/next-match.json`
- [x] Chống đầy ảnh vô hạn: `src/media-gc.mjs` (300 ảnh / 200MB / 7 ngày; per-session 10 ảnh)
- [x] **Tiết kiệm token**: smartDelayMs (combat 6s, carousel 2.5s, other 3.5s, planning theo timeLeftSec) + bỏ qua gọi vision nếu hash ảnh không đổi ở màn thụ động; verifyAction dừng sau 4 hành động vô hiệu liên tiếp
- [x] **Git**: origin https://github.com/hostpro16/tft.git · branch main · commit + push sau mỗi thay đổi code/docs
- [ ] Chạy thật nhiều ván (#1 → #6): đối chiếu đọc ảnh, canh toạ độ shop/bench/board/item/carousel, đo đồng hồ `TIMELINE.md` mục 6, ghi bài học sau mỗi ván

## Bàn giao phiên (HANDOFF) — sau khi compact

- **Đọc `docs/EXPERIENCE.md` mục 8 "Bàn giao phiên" TRƯỚC KHI làm gì.** Tóm tắt trạng thái chốt 2026-12-25:
  - App Electron bản mới nhất đang chạy (F5–F10 OK, KB TFTSet19 · patch 19.2b READY). Nếu vừa sửa code phải restart app đúng cách (`docs/DEBUG.md` mục 4).
  - History: **Ván #1** là lần test khi game ở sảnh (`screenType: other` ×5, 0 click) → **ván thật đầu tiên là Ván #2** khi chạy `setup-match.mjs`.
  - Không còn marker `data/next-match.json`. `docs/opensky/` đã xoá; tóm tắt ở `docs/OPENSKY.md`.
  - Git: origin = https://github.com/hostpro16/tft.git, branch main; luôn `git add -A && git commit && git push` sau khi sửa code/docs (không commit log/session/history/secret — đã có `.gitignore`).
- **User nói "setup ván mới đi, tôi chuẩn bị vào trận này"** → chạy ngay `node scripts/setup-match.mjs` (in Ván #2 + bài học), kiểm tra app đúng bản, nhắc user vào trận tới màn planning (shop + vàng + vòng 1-2) rồi bấm **▶ Auto-play / F10**.
- **Khi user bấm F10 chơi thật:** theo dõi log theo checklist trong `docs/EXPERIENCE.md` mục 8 + `docs/DEBUG.md`: capture phải là `TFT  ` window source (không phải VS Code), parse ra `screenType: planning` có round/shop/vàng, plan + autoAct + verifyAction; sửa lỗi xong `node --check`/`npm test` → restart app nếu sửa code → ghi bài học `node scripts/history.mjs note "..."` → commit/push.


## Cập nhật sau Ván #2 (2026-12-25 19:41)

- History: Ván #1, #2 đều `finished`; **ván kế tiếp là Ván #3** (setup bằng `node scripts/setup-match.mjs`).
- Đã vá + test 24/24: pixel-detect cột đồ (`src/item-detect.mjs`), ghép+lắp đồ, orb guard, augment VN nameVi + fallback, carousel prompt/retry, layout itemSlots/benchSlots đo lại.
- Chi tiết lỗi Ván #2: `docs/DEBUG.md` §3b, `docs/AUTOPLAY.md` mục "Ván #2 fixes", `data/history/LESSONS.md`.
- App phải restart lại sau khi vá (xem `docs/DEBUG.md` mục 4) trước khi vào Ván #3.

## Chế độ Học chơi (2026-12-25)

- App có 2 chế độ: **▶ Tự chơi (F10)** và **🎓 Học chơi (F4)** — overlay chỉ 2 nút chính.
- Học chơi ghi vào `data/history/<id>/learn/` (inputs.jsonl, snapshots.jsonl, shots/, summary.json); xem `docs/AUTOPLAY.md` §2 chế độ, `docs/DEBUG.md` §3c khi anh nhắn "đang học".
- Sau trận học: `node scripts/history.mjs result <id> <hạng>` rồi `node scripts/analyze-learn.mjs <id>`; cập nhật `data/playbook/index.json` + `PLAYBOOK.md` từ ván top cao để Tự chơi dùng.
- Test: 123/123 pass; spec `docs/superpowers/specs/2026-12-25-learn-mode-design.md`, plan `docs/superpowers/plans/2026-12-25-learn-mode.md`.

## Chốt phiên 2026-12-25 22:00 (sẵn sàng compact)

- **App đang chạy bản mới nhất:** Electron main pid **20328** (F4/F5–F10 → OK, KB TFTSet19 · patch 19.2b). Nếu sửa code phải restart đúng cách (kill main pid chứa `C:\Dev\tft` không có `--type=`, rồi `Start-Process electron.exe 'C:\Dev\tft'`).
- **Ván #4 đã setup sẵn:** session `g1798232434105`, marker `data/next-match.json` đang chờ; anh vào trận, tới màn planning (shop + vàng + vòng 1-2) rồi bấm **▶ Tự chơi / F10** (hoặc **🎓 Học chơi / F4** nếu muốn ghi trận chơi tay).
- **Ván #3 finished:** hạng 8 (5-1), 8 bài học trong `data/history/LESSONS.md`. Ván kế tiếp = Ván #4.
- **2 chế độ:** ▶ Tự chơi (F10) và 🎓 Học chơi (F4) — overlay chỉ 2 nút chính; phụ chỉ qua hotkey (F5 sync, F8 analyze, F9 scout, F6 newGame, F7 toggle).
- **Khi anh nhắn "đang học":** lọc `data/logs/app.log` tag `learn()` + checklist `docs/DEBUG.md` §3c.
- **Sau trận học:** `node scripts/history.mjs result <sessionId> <hạng>` → `node scripts/analyze-learn.mjs <sessionId>` → đọc `data/history/<id>/learn/analysis.md` → ghi bài học + cập nhật `data/playbook/index.json` + `PLAYBOOK.md` (chỉ ván top 4+, ưu tiên top 1–2).
- **Playbook seed:** comp `431022` Trickshot · Draven · Kai'Sa (lên cấp 4@2-1/5@3-1/6@3-2/7@4-1/8@5-1; roll lvl 7 từ 4-1 sàn 10 vàng; đồ Draven/Kai'Sa/Braum/Swain; tank trên giữa – carry góc sau).
- **Test:** 123/123 pass, `npm run check` OK. Git: `origin/main` (commit mới nhất sau khi push).
- **TODO còn lại:** auto-sell tướng rác khi bench 9/9; board 28 hex; KB thiếu Corki/Darius/Riven/Tahm Kench/Caitlyn; trait bị đọc nhầm thành augment; carousel ưu tiên mảnh ghép theo build carry; bỏ qua vision khi combat để tiết kiệm; ghi bánh xe cuộn cho Học chơi (v2).

## Cập nhật sau Ván #4 — Học chơi HẠNG 1 (2026-12-25 22:45)

- **Ván #4 hoàn tất: HẠNG 1** (6-2, 24 máu) — anh ViAn tự chơi tay, bật Học chơi (F4), session `g1798232434105` đã `finished` (`history.mjs result` tự finalizeMatch).
- Hướng chơi thắng: lõi **Bừa Bộn (Cluttered Mind)** lấp bench 9/9 → +3 XP/vòng + tướng Cổ Điển đầu game → chốt **Cổ Điển**; Fast 8 @ 4-1 (56 vàng → 6), lv9 @ 5-5, giữ HP 52 suốt stage 4; bị nhà Cổ Điển khác cướp Thresh 2★ → giữ tiền đợi họ bị loại rồi mới roll.
- **Playbook:** đã thêm comp `431004` Classical · Thresh (levelRounds 4@2-1/5@2-4/6@3-2/7@3-6/8@4-1/9@5-5; roll lvl 8 từ 4-1 sàn 10; itemOrder Jhin/Thresh/Mel/Vladimir/Galio/Nasus; augments Bừa Bộn/Kỷ Nguyên/Cổ Điển; contested note). Xem `docs/OBSERVED-PLAY.md` mục Ván #4.
- **Đã vá tool sau ván:** `analyze-learn.mjs` (import HISTORY_DIR + tự recompute metrics từ raw inputs), `toLayoutNorm()` quy đổi toạ độ window→layout (xpClicks đúng 25), race `stopLearn` ở `learnMaybeShot/learnMaybeSnapshot`, `history.mjs result` finalize match. Test 124/124 pass; app đã restart bản mới.
- **Ván kế tiếp = Ván #5** (chưa setup): khi anh nói setup ván mới → `node scripts/setup-match.mjs`; chơi xong học → `history.mjs result <id> <hạng>` → `analyze-learn.mjs <id>` → lessons + playbook.
- **Còn TODO:** auto-sell bench đầy; board 28 hex; KB thiếu Corki/Darius/Riven/Tahm Kench/Caitlyn; trait bị đọc nhầm thành augment; carousel ưu tiên mảnh ghép theo build; bỏ qua vision combat; vision noise (round sai 6-2→5-7, board ảo, 2★/3★ luôn 0 — cần lọc/đối chiếu ảnh).

- **Sau khi nhà tranh bị loại (bổ sung từ anh ViAn):** tướng 4 vàng của họ (Thresh, Jhin…) trả lại pool → lúc đó xoay bài rất dễ lên 2★ 4-cost, hoàn thiện board và chốt trận.

## Bổ sung rule: nhặt đồ quái & mở rương (2026-12-25)

- Auto-play: orb/đồ quái rơi (xanh dương/xám) → `move` nhặt ngay; **rương trên hàng chờ** → `sellBench` kéo bench→shop để mở rương lấy đồ. `isChestName()` + `sellBench` trong `autoplay-plan.mjs`/`main.mjs`/`autoplay-runner.mjs`; prompt `prompts.mjs` ghi "Rương" vào bench. Test 128/128 pass. TODO: màn chọn vật phẩm sau khi mở rương cần ảnh thật để canh.

## Bàn giao mai 26/12 — Học chơi tiếp (sau phiên 25/12)

- **Trạng thái:** Ván #4 đã `finished` — **HẠNG 1** (Cổ Điển · Jhin, 6-2 còn 24 máu). **20 bài học** trong `data/history/LESSONS.md`. Playbook: `431004` Classical · Thresh + `431022` Trickshot · Draven · Kai'Sa. Ván kế tiếp = **Ván #5** (chưa có marker `data/next-match.json`).
- **App đang chạy:** Electron main pid **26824** (F4/F10 OK, KB 19.2b). Nếu sửa code phải restart đúng cách (kill main pid chứa `C:\Dev\tft` không có `--type=`; `Start-Process electron.exe 'C:\Dev\tft'`).
- **Mai vào trận mới:** khi anh ViAn nói chuẩn bị vào trận → chạy `node scripts/setup-match.mjs "Chuẩn bị Ván #5"` → nhắc anh bấm **🎓 Học chơi (F4)** (hoặc ▶ Tự chơi F10). Khi anh nhắn "đang học": lọc `data/logs/app.log` tag `learn()` + checklist `docs/DEBUG.md` §3c (input 25ms chỉ ghi khi TFT foreground; snapshots 5s/8s; ảnh 6s + sau cụm thao tác).
- **Sau trận học:** `node scripts/history.mjs result <sessionId> <hạng>` (tự finalizeMatch) → `node scripts/analyze-learn.mjs <sessionId> --placement <hạng>` → đọc `data/history/<id>/learn/analysis.md` + đối chiếu ảnh (vision có thể đọc nhầm vòng/board) → `history.mjs note` + cập nhật `data/playbook/index.json` & `PLAYBOOK.md` (top 4+).
- **Kiến thức mới cần nhớ:** chi phí/ảnh mỗi ván ở `docs/ENVIRONMENT.md` (Học chơi ~730 ảnh tạo ra/giữ 300 ảnh ~50 MB, ~714k token, ~$0.04; Tự chơi ~1 ảnh/lượt); rương trên bench → auto `sellBench` kéo bench→shop (test 128/128); PvE actions chi tiết trong `docs/OBSERVED-PLAY.md`; tool fixes `toLayoutNorm`, `classifyInputPoint`, `analyze-learn` recompute, race `stopLearn`, `history result` finalizeMatch.
- **TODO còn mở:** màn chọn vật phẩm sau khi mở rương (cần ảnh thật); auto-sell bench đầy; board 28 hex; KB thiếu Corki/Darius/Riven/Tahm Kench/Caitlyn; trait bị đọc nhầm thành augment; carousel ưu tiên mảnh ghép theo build carry; giảm vision noise (round sai 6-2→5-7, board ảo, 2★/3★ luôn 0); ghi bánh xe cuộn cho Học chơi (v2).
- **Git:** origin `https://github.com/hostpro16/tft.git`, branch `main`; phiên hôm nay đã push tới commit `df8da55` (docs mới sẽ ở commit kế tiếp). Nhớ không commit `data/kb/*` đang thay đổi runtime, log/session/history/secret.

## Cập nhật 2026-12-27 (Ván #5 hạng 6 + sửa auto-play + OpenRouter)

- **Ván #5 (Học chơi): HẠNG 6** — session `g1798399136949` đã finished; chi tiết `docs/OBSERVED-PLAY.md` mục Ván #5, `data/history/g1798399136949/learn/analysis.md`; 11 bài học mới (tổng 39) trong `data/history/LESSONS.md`. Encounter Janna Cheaper Levels + Teemo Reroll Subscription đã ghi `docs/TIMELINE.md` §5 + `docs/DATA.md` §5b.
- **Vision hiện tại:** **OpenRouter ưu tiên** `deepseek/deepseek-v4.1-flash-1214` (~1.45s, ~$0.0002/lượt, tắt reasoning) → fallback `google/gemini-3.1-flash-lite` → fallback cuối OpenCode CLI `deploy/deepseek-v4.1-flash-1214` (timeout 45s). Anh ViAn đã nạp credit OpenRouter 27/12. Prompt parse rút còn **992 ký tự** (`src/prompts.mjs`), `openrouter.mjs` breaker 402 nghỉ 60s, `MODEL_COOLDOWN.timeoutMs` 20s, `candidateModels()` luôn thử lại model chính khi mọi model cooldown. Chi tiết `docs/GOTCHA.md` mục "Auto-play — các bẫy Ván #6–#10" + `docs/DEBUG.md` §4b + `docs/ENVIRONMENT.md`.
- **Fix auto-play khác:** `guardInput()` bỏ qua `win.isFocused()` ảo khi OS foreground là game TFT; `applyItemDetection()` chỉ đọc crop cột đồ khi `planning` (lỗi nghỉ 20s).
- **Test:** 128/128 pass. App Electron main pid **24392** (bản mới nhất, restart sau commit). Lưu ý chat assistant dùng chung model deploy với app → đang chat nhiều có thể làm app chậm; để auto chạy một mình (ưu tiên OpenRouter) ổn định hơn.
- **History:** #6–#10 là record test auto (trạng thái `playing`, do bấm thử khi chưa có game/chưa xong) — không tính rank; khi chơi ván mới thật → `node scripts/setup-match.mjs` rồi bấm **▶ Tự chơi (F10)** với game TFT foreground, tránh chat liên tục giữa chừng. Bàn giao chi tiết: `docs/EXPERIENCE.md` mục "Chốt phiên 2026-12-27".


## Chốt 2026-12-27 tối — chuyển sang QUÂN SƯ THUẦN LOGIC (bỏ hẳn auto-play + Học chơi)

- **Đã xoá khỏi code:** autoplay-plan/runner/autoplay.mjs, input-win.mjs, action-safety.mjs, learn-recorder/store/analysis.mjs, item-detect.mjs, game-layout.mjs, scripts analyze-learn/probe-input/focus-watcher; bỏ dependency koffi; bỏ hotkey F10/F4 và IPC autoplay/learn. App **không gửi chuột/phím, không đọc/log bàn phím/chuột**.
- **Còn lại:** overlay quân sư với 2 nút chính **🎯 Phân tích (F8)** và **👁 Soi lobby (F9)**; thủ công F5 nạp tri thức, F6 trận mới, F7 ẩn/hiện. Ảnh chụp **thuần** lưu data/sessions/<trận>/*.jpg (10 ảnh/session).
- **Tiết kiệm token:** chỉ gọi vision khi bấm F8/F9; ảnh trùng sha1 → cache kết quả; không tự soi lobby (F9 thủ công); không gọi narrative LLM; max_tokens vision = 800. KB/playbook local.
- **Thời điểm chụp:** anh ViAn bấm F8 lúc planning/augment/carousel/sau roll (mốc quan trọng); F9 khi mở bàn đối thủ.
- **Test:** npm test 53/53 pass; npm run check OK. App đã restart bản mới.


## Task #01 cho hand (2026-12-28) — học từ brain_eye_hand commit 81ebce8

- Đọc `docs/TASKS.md` trước khi làm task mới cho hand. Nguyên tắc: engine task-agnostic (`TftAdvisor.Cli/TaskRunner.cs`, `Hand/*`, `Vision.cs`) tách khỏi playbook từng task (`TftAdvisor.Core/Tasks/Task01Playbook.cs`, đánh dấu `TASK-01-ONLY`).
- **Task #01** = bật LoL → TFT Xếp Hạng → chấp nhận trận → vào trận thành công. Chạy: `dotnet run --project TftAdvisor.Cli -- task run task-01 --minutes 12` (adaptive: tự chụp màn hình TFT, vision trả JSON state + uv nút, hand focus rồi click; queue thì chờ; match_found thì bấm CHẤP NHẬN).
- Kiến thức chuẩn: hand cần window foreground trước khi click (guard `window_not_foreground`); chụp `CopyFromScreen` cũng cần focus đúng window; env `TFT_HAND_WINDOW_RE` đổi regex window đích (`^Riot Client$`, `^League of Legends$`, mặc định TFT); toạ độ (u,v) theo client area từng window; Riot Client bị minimize sau khi bấm Play → `ShowWindow(SW_RESTORE)`.
- Log task: `data/tasks/runs/<runId>/step-*.jpg`, `data/tasks/run-latest.log`, `data/logs/hand-flow.jsonl` (events `task.run.start|decision|action|run.end`). Test: `Task01Playbook` trong `TftAdvisor.Tests`.
- Lần chạy thật 2026-12-28: `task run task-01` tự bấm BẮT ĐẦU (bước 1), chờ queue (2–13), bấm CHẤP NHẬN (14–22), loading (23–30), `in_game` vòng 1-1 (31) → thành công.
