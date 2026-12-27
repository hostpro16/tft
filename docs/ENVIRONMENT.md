# ENVIRONMENT — Môi trường chạy

Cập nhật lần đầu: 2026-12-25.

## Máy & công cụ

| Thành phần | Giá trị |
|---|---|
| OS | Windows (win32), PowerShell 7.6.11 |
| Thư mục làm việc | `C:\Dev\tft` (chưa phải git repo) |
| Node.js | v24.22.1 (có `fetch` built-in, `node:test`) |
| npm | 11.19.1 |
| Python | 3.12.10 (chưa dùng; tool viết bằng Node/Electron) |
| git | 2.53.0.windows.2 |
| Electron | devDependency `^45.8.2` (cài trong `node_modules`) |
| koffi | dependency `^3.5.1` (FFI gọi `user32.dll` cho auto-play: click/key/focus) |

## Nguồn suy nghĩ: OpenRouter (ưu tiên khi có credit) → OpenCode CLI local (fallback)

- `opencode v2.6.7` (binary: `C:\Users\hostp\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe`).
- Tool gọi `opencode run --format json --model <model> --file <jpg> "<prompt>"` (`src/opencode.mjs`).
- **Cập nhật 2026-12-27:** anh ViAn đã **nạp credit OpenRouter** → đường chính là OpenRouter direct (`src/openrouter.mjs`, `deepseek/deepseek-v4.1-flash-1214`, tắt reasoning), fallback `google/gemini-3.1-flash-lite`; nếu OpenRouter lỗi/hết credit thì fallback cuối là OpenCode CLI `deploy/deepseek-v4.1-flash-1214` (timeout 45s). Đo thực tế ảnh 1280×700 màn 3-5: **1.45s · 1064 token · ~$0.0002/lượt**, đọc đúng round/level/gold/hp/shop/board.
- OpenCode free models (`opencode/*-free`) hay `429 Free usage limit reached` (quota global) → chỉ còn `deploy/deepseek-v4.1-flash-1214`; prompt parse phải ngắn (~992 ký tự) vì prompt dài ~3.4k làm model chậm/timeout >25s.
- Provider `google/*` (Gemini) trong OpenCode trả 403 `Permission denied on the service` → không dùng.

## Biến môi trường (chỉ trạng thái — KHÔNG BAO GIỜ in giá trị)

Kiểm tra ngày 2026-12-25 (các biến này là của harness, **tool không dùng**):

| Biến | Trạng thái | Ghi chú |
|---|---|---|
| `GEMINI_API_KEY` | SET (39 ký tự) | Gọi Google trả 403 → không dùng |
| `OPENROUTER_API_KEY` | SET (73 ký tự) | **Đang dùng** cho đường vision OpenRouter (`deepseek/deepseek-v4.1-flash-1214` ưu tiên, fallback `google/gemini-3.1-flash-lite`; hết credit thì fallback OpenCode CLI). Không bao giờ in giá trị key |
| `DEEPSEEK_API_KEY` | SET (35 ký tự) | Không dùng |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | EMPTY | — |

Quy tắc bảo mật (theo `CLAUDE.md` của anh ViAn):

- Không `cat`/`read` file chứa secret; không chạy `env`/`printenv`/`Get-ChildItem Env:`.
- Cần kiểm tra thì chỉ in SET/EMPTY + độ dài + 8 ký tự hash SHA256.

## Biến môi trường của tool (tùy chọn)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `TFT_VISION_MODEL` | `deploy/deepseek-v4.1-flash-1214` | model OpenCode đọc ảnh/viết lời khuyên (fallback khi OpenRouter lỗi) |
| `TFT_OPENCODE_BIN` | tự tìm `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe` | binary opencode |
| `TFT_USE_NARRATIVE` | `1` | `0` = tắt OpenCode viết lời khuyên |
| `TFT_KB_DIR` | `data/kb` | thư mục kho tri thức |
| `TFT_SMOKE` | — | `1` = Electron tự thoát sau khi load (smoke test) |

## Lưu ý khi chạy

- Shell bị chặn quyền truy cập ngoài `C:\Dev\tft` (permission.rejected). Cần file ngoài thì copy vào workspace trước (ảnh filter đã copy vào `docs/assets/filter-1.png`).
- Game nên để **Borderless / Windowed** để overlay Electron nằm đè lên được (fullscreen exclusive có thể làm overlay biến mất hoặc ảnh chụp bị đen).
- `npm install` có thể thiếu binary Electron → chạy `node node_modules/electron/install.js` (đã tải bù, `node_modules/electron/dist/electron.exe` tồn tại).
- Đã smoke test: `node scripts/smoke-electron.mjs` → exit 0, log `[smoke] renderer loaded; kb=19.2b`.


## Vision OpenRouter mặc định (cập nhật 2026-12-27)

- Model ưu tiên: **`deepseek/deepseek-v4.1-flash-1214`**, fallback **`google/gemini-3.1-flash-lite`**, tắt reasoning mặc định (`TFT_OPENROUTER_REASONING=1` để bật lại).
- Test 27/12/2026 sau khi nạp credit: ảnh 3-5 (1280×700, prompt 992 ký tự) → **1.45s**, prompt 859 + completion 205 token, **$0.00020148/lượt**, đọc đúng `planning · 3-5 · lvl6 · 91 vàng · 30 máu · timeLeft 11 · shop Taric/Olaf/Swain/Gnar/Taric · board Lulu/Seraphine/Seraphine/Jhin`.
- Chi phí đo được trước đó: ~$0.00028/lần; ~1.5–4.6s/lần.
- Hết credit (402): circuit breaker nghỉ **60s** (`OPENROUTER_BLOCK_MS` trong `openrouter.mjs`) rồi tự thử lại; không spam 2 model mỗi lượt. Fallback cuối: OpenCode CLI `deploy/deepseek-v4.1-flash-1214` (timeout 45s). `opencode/*-free` đang 429 quota global; `GEMINI_API_KEY` 403.

## Env chế độ Học chơi + playbook (2026-12-25)

- `TFT_LEARN_SHOT_MS` (6000): chu kỳ chụp ảnh học; `TFT_LEARN_SNAP_MS` (5000): chu kỳ snapshot planning; `TFT_LEARN_COMBAT_SNAP_MS` (8000): combat.
- `TFT_LEARN_MAX_SHOTS` (300): trần ảnh/ván học; `TFT_LEARN_KEEP_SHOT_MATCHES` (10): số ván học gần nhất còn giữ ảnh.
- `TFT_LEARN_VISION` (mặc định 1; `0` = tắt hẳn vision, chỉ ảnh+input, không tự dừng).
- `TFT_PLAYBOOK` (mặc định 1; `0` = tắt đọc playbook); `TFT_PLAYBOOK_DIR` (mặc định `data/playbook`).
- Chi phí vision khi Học: ~1 snapshot/5–8s → ~$0.02–0.05/ván 20 phút (deepseek).

## Chi phí & ảnh thực tế mỗi ván (số liệu Ván #2 & #4, 2026-12-25)

| Chỉ số | 🎓 Học chơi — Ván #4 (37 phút, full trận) | ▶ Tự chơi — Ván #2 (7 phút, dừng sớm) |
|---|---|---|
| Ảnh chụp game | **423** `shot-*` (6s/lần + sau cụm thao tác) | **73** (72 `auto-*` + 1 `scout-*` = 1 ảnh/lượt vision) |
| Ảnh gửi vision | 307 `learn-*` snapshot + ~254 crop cột đồ | 73 ảnh (kèm 73 lượt) |
| Ảnh giữ trên đĩa | **301 ảnh = 51.6 MB** (trần 300/ván) + 10 ảnh sessions 1.5 MB | 10 ảnh = 1.7 MB (GC 10 ảnh/session) |
| Lượt gọi AI có usage | 534 (334 `parseScreen` + 254 `readItemColumn`) | 73 (74 parseScreen + 1 parseScout) |
| **Token** | **714,185** (prompt 659,605 + completion 54,580) | **144,208** (prompt 127,888 + completion 16,320) |
| **Chi phí** | **~$0.043** (deepseek-v4.1-flash) | **~$0.057** (gemini-3.1-flash-lite) |
| Bình quân | ~1,337 tok/lượt · ~19,300 tok/phút · ~$0.0012/phút | ~1,975 tok/lượt · ~20,600 tok/phút · ~$0.0008/lượt |

- **Ước tính ván trung bình:** Học chơi 35–40 phút ≈ **600–750 ảnh tạo ra** (giữ tối đa 300 ảnh ~50 MB), **~700k token**, **~$0.04/ván**; Tự chơi 25–35 phút ≈ **150–300 ảnh**, **~300–600k token**, **~$0.12–0.23/ván** (tùy số lượt gọi; ảnh không đổi được bỏ qua nhờ token-saving).
- **Nơi lưu ảnh:**
  - Học chơi (giữ lâu): `data/history/<sessionId>/learn/shots/shot-*.jpg` — trần 300 ảnh/ván, chỉ giữ ảnh **10 ván học gần nhất**; kèm `shots/index.jsonl`, `snapshots.jsonl`, `inputs.jsonl`, `summary.json`, `analysis.md`, `result.json`.
  - Vision tạm (bị GC): `data/sessions/<sessionId>/` — `learn-*.jpg` (Học), `auto-*.jpg`, `scout-*.jpg` (Tự chơi); media GC giữ 10 ảnh/session, trần 300 ảnh / 200 MB / 7 ngày.
  - Token & cost từng lượt: `data/logs/app.log` (dòng `usage: {prompt_tokens, completion_tokens, total_tokens, cost}`).


## Cập nhật 2026-12-27 tối — quân sư thuần logic

- Bỏ koffi (không inject chuột/phím), bỏ ghi input bàn phím/chuột; app chỉ chụp ảnh khi bấm F8/F9 và lưu ảnh thuần.
- Vision mặc định OPENROUTER.maxTokens = 800; không gọi narrative LLM; cache ảnh trùng (sha1) để tiết kiệm token.
