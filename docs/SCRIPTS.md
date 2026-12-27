# SCRIPTS — Lệnh chạy & script

## Lệnh chính

| Lệnh | Việc |
|---|---|
| `npm run sync` | Đồng bộ kho tri thức MetaTFT → `data/kb/` (bỏ qua nếu < 60 phút) |
| `npm run sync:force` | Ép đồng bộ lại ngay (dùng khi bấm "Nạp tri thức") |
| `npm test` | Chạy toàn bộ test (`node --test`, 32 test) |
| `npm run logs` | 80 dòng cuối `data/logs/app.log` (có step + tên hàm) |
| `npm run logs:err` | Lọc ERROR trong log (lỗi ở bước/hàm nào) |
| `node scripts/show-log.mjs 120 STEP` | Lọc log theo level (STEP/OK/WARN/ERROR/INFO) |
| `npm start` | Mở overlay Electron (`electron .`) |
| `npm run check` | `node --check` các file chính (kiểm tra cú pháp) |
| `npm run match:new` / `node scripts/setup-match.mjs "ghi chú"` | **Setup ván mới**: dọn ảnh cũ (GC), prune history, tạo session + marker `data/next-match.json`, in Ván #N + ván trước + bài học từ `LESSONS.md`. App đang mở tự nhận (không cần restart) |
| `node scripts/history.mjs list` | Danh sách lịch sử các ván (`data/history/INDEX.md`) |
| `node scripts/history.mjs show latest` | Chi tiết ván gần nhất (`match.json` + 15 event cuối) |
| `node scripts/history.mjs lessons` | Xem toàn bộ bài học tích luỹ |
| `node scripts/history.mjs note "nội dung"` | Ghi bài học mới (tự gắn ván gần nhất; `--match <id> --number <n> --kind <kind> --evidence "..."`) |
| `node scripts/smoke-electron.mjs` | Smoke test overlay: mở Electron, chờ renderer load, tự thoát |
| `node scripts/smoke-pipeline.mjs` | Smoke test OpenCode: parse ảnh + advisor + narrative (tốn ~15s, gọi model free) |

## Hotkey (globalShortcut)

| Phím | Hành động |
|---|---|
| `F5` | 🔄 Nạp tri thức — khảo sát lại toàn bộ MetaTFT, báo diff, hiện READY |
| `F8` | 🎯 Phân tích — chụp màn hình → OpenCode đọc trận → tự soi lobby nếu cần → lời khuyên |
| `F9` | 👁 Soi lobby — đọc bàn đối thủ đang xem (1 lần) |
| `F6` | 🆕 Trận mới — xoá bộ nhớ trận |
| `F7` | Ẩn/hiện overlay |
| `F10` | Bật/tắt **Auto-play** (tự chụp → tự quyết → tự click chơi một ván). Bấm lần nữa để dừng khẩn cấp; nút **Dừng** trên overlay cũng huỷ phân tích/soi lobby/auto. |

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `TFT_VISION_MODEL` | `deploy/deepseek-v4.1-flash-1214` | model OpenCode CLI đọc ảnh/viết lời khuyên (fallback) |
| `TFT_OPENCODE_BIN` | `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe` | đường dẫn binary opencode |
| `TFT_USE_NARRATIVE` | `1` | `0` = tắt bước OpenCode viết lời khuyên (chỉ hiện engine) |
| `TFT_SCOUT_WATCH_MS` | `24000` | thời gian tối đa tự soi lobby |
| `TFT_SCOUT_INTERVAL_MS` | `2600` | khoảng cách giữa các lần chụp khi tự soi |
| `TFT_SCOUT_MAX_PARSES` | `5` | số lần gọi OpenCode tối đa khi tự soi |
| `TFT_VISION_MODELS` | `deploy/deepseek-v4.1-flash-1214` | danh sách model OpenCode CLI (fallback khi OpenRouter không khả dụng) |
| `TFT_OPENROUTER_MODELS` | `deepseek/deepseek-v4.1-flash-1214,google/gemini-3.1-flash-lite` | model OpenRouter ưu tiên (dùng `OPENROUTER_API_KEY` + credit) |
| `TFT_OPENROUTER_TIMEOUT_MS` | `25000` | timeout mỗi model OpenRouter |
| `TFT_OPENROUTER_REASONING` | (trống → tắt reasoning) | `1` = bật reasoning OpenRouter (không khuyến nghị: dễ tốn max_tokens, trả rỗng) |
| `TFT_PARSE_TIMEOUT_MS` | `45000` | timeout mỗi model OpenCode khi đọc ảnh |
| `TFT_NARRATIVE_TIMEOUT_MS` | `25000` | timeout mỗi model OpenCode khi viết lời khuyên |
| `TFT_MODEL_TIMEOUT_COOLDOWN_MS` | `20000` | thời gian nghỉ model OpenCode sau timeout (mọi model cooldown vẫn thử lại model chính) |
| `TFT_MODEL_QUOTA_COOLDOWN_MS` | `600000` | thời gian nghỉ model OpenCode sau 429/quota |
| `TFT_LOG_DIR` | `data/logs` | thư mục log (`app.log`) |
| `TFT_AUTOPLAY_DRY` | (trống) | `1` = auto-play chỉ log `DRY-RUN click` + toạ độ, **không** gửi chuột/phím thật |
| `TFT_MEDIA_MAX_FILES` | `300` | Tổng số ảnh tối đa trong `data/sessions/**` (GC tự xoá ảnh cũ nhất) |
| `TFT_MEDIA_MAX_MB` | `200` | Tổng dung lượng ảnh tối đa (MB) trước khi GC xoá bớt |
| `TFT_MEDIA_MAX_AGE_DAYS` | `7` | Ảnh cũ hơn số ngày này bị xoá |
| `TFT_HISTORY_DIR` | `data/history` | Thư mục lưu lịch sử ván + bài học |
| `TFT_HISTORY_KEEP` | `100` | Số ván tối đa giữ trong lịch sử (bài học vẫn giữ mãi) |
| `TFT_AUTO_COMBAT_WAIT_MS` | `6000` | Thời gian chờ giữa 2 lần gọi vision khi đang combat (tiết kiệm token) |
| `TFT_AUTO_CAROUSEL_WAIT_MS` | `2500` | Chờ khi đang carousel |
| `TFT_AUTO_OTHER_WAIT_MS` | `3500` | Chờ khi màn hình `other` (sảnh/loading/kết thúc) |
| `TFT_AUTOPLAY_MAX_MS` | `2700000` (45 phút) | Thời gian tối đa một phiên auto-play |

Không cần API key nào. KHÔNG in giá trị secret.

## Script & module

```
scripts/
  sync-meta.mjs        sync MetaTFT → data/kb (export: runSync, statsFromPlaces, parseUnitsString,
                       parseAmpUnits, parseTraitsString, isSituational, detectLatestPatch, buildDisplayName)
  smoke-electron.mjs   smoke test Electron
  smoke-pipeline.mjs   smoke test pipeline OpenCode + advisor
src/
  config.mjs           filter, hotkey, model, đường dẫn
  kb.mjs               loadKb() + tìm tướng/augment/trait/item theo tên (normName)
  timeline.mjs         roundInfo(), benchmarkLevel(), goldToLevel(), decisionMoments()
  advisor.mjs          analyze() + scoreComps/scoreAugments/mapPlayerToComp/shouldScout/earlyFrameFor/rollLevelFor
  kbdiff.mjs           diffKb() cho báo cáo "Nạp tri thức"
  session.mjs          newSession(), saveSession(), pruneOldSessions()
  opencode.mjs         runOpenCode(), extractJson() — cầu nối OpenCode CLI
  prompts.mjs          prompt đọc ảnh / scout / lời khuyên
  vision.mjs           parseScreen(), parseScout(), narrate()
  main.mjs             Electron main + pipeline + nối auto-play (F10, IPC, log)
  preload.cjs          IPC bridge (window.tft.*) — whitelist cố định
  renderer/            index.html (có CSP), styles.css, renderer.js (overlay UI, nút Auto/Dừng, dòng nơi nhận ảnh)
  run-guard.mjs        epoch + AbortController cho mỗi lượt analyze/scout (kết quả cũ bị bỏ)
  capture-plan.mjs     chọn source chụp (window TFT vs screen) + delay ẩn overlay
  window-bounds.mjs    clamp cửa sổ vào workArea khi đổi màn hình
  action-safety.mjs    scaleGrid 0-1000→pixel, validateClick/Key, inputAllowed (AUTO-1)
  game-layout.mjs      toạ độ UI chuẩn hoá + ghi đè data/layout.json
  input-win.mjs        koffi FFI (user32.dll): click, drag, key, foreground, focusGame
  autoplay-plan.mjs    policy thuần: state+advice+kb → intent buy/buyXp/reroll/augment/wait/stop
  autoplay.mjs         vòng lặp auto-play (capture→analyze→plan→act), test được bằng fake
  scripts/probe-input.mjs  đọc screen/cursor/foreground (koffi), KHÔNG click
```

- Auto-play + cách đọc log chi tiết: `docs/AUTOPLAY.md`. **Debug auto-play theo log: `docs/DEBUG.md` (bắt buộc đọc cho agent phiên sau).**
- Log hành động auto: `data/sessions/<trận>/actions.jsonl`; ảnh auto giữ 10 ảnh mới nhất `data/sessions/<trận>/auto-*.jpg`.
- Dependency mới: `koffi` (FFI gọi user32.dll cho chuột/phím).

## Luồng dữ liệu

- Ảnh chụp: `data/sessions/<sessionId>/shot-<ts>.png` / `scout-<ts>.png` (giữ 10 ảnh mới nhất mỗi trận; tự xoá session cũ > 5 ngày).
- Trạng thái trận: `data/sessions/<sessionId>.json`.
- Kho tri thức: `data/kb/*.json` (xem `docs/DATA.md` mục 5).
