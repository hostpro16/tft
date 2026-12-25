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

## Nguồn suy nghĩ: OpenCode CLI local (+ OpenRouter fallback)

- `opencode v2.6.7` (binary: `C:\Users\hostp\AppData\Roaming\npm\node_modules\@opencode\cli\bin\opencode.exe`).
- Tool gọi `opencode run --format json --model <model> --file <jpg> "<prompt>"` (`src/opencode.mjs`).
- Thực tế đo 25/12/2026: model free OpenCode hay bị `429 Free usage limit reached`; `deploy/deepseek-v4.1-flash-1214` (chính em) lúc nhanh (~6s) lúc treo >25s. Vì vậy khi có `OPENROUTER_API_KEY` (biến **Machine-level**, SET sẵn trên máy) tool gọi thẳng OpenRouter `google/gemini-3.1-flash-lite` (~1.2–1.6s, ~$0.0005/lượt) làm đường chính; OpenCode CLI models là fallback (cooldown model lỗi). Không cần anh ViAn tự tạo key nào.
- Provider `google/*` (Gemini) trong OpenCode trả 403 `Permission denied on the service` → không dùng.

## Biến môi trường (chỉ trạng thái — KHÔNG BAO GIỜ in giá trị)

Kiểm tra ngày 2026-12-25 (các biến này là của harness, **tool không dùng**):

| Biến | Trạng thái | Ghi chú |
|---|---|---|
| `GEMINI_API_KEY` | SET (39 ký tự) | Gọi Google trả 403 → không dùng |
| `OPENROUTER_API_KEY` | SET (73 ký tự) | **Đang dùng** cho đường vision OpenRouter (`google/gemini-3.1-flash-lite`, ưu tiên; fallback OpenCode CLI). Không bao giờ in giá trị key |
| `DEEPSEEK_API_KEY` | SET (35 ký tự) | Không dùng |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | EMPTY | — |

Quy tắc bảo mật (theo `CLAUDE.md` của anh ViAn):

- Không `cat`/`read` file chứa secret; không chạy `env`/`printenv`/`Get-ChildItem Env:`.
- Cần kiểm tra thì chỉ in SET/EMPTY + độ dài + 8 ký tự hash SHA256.

## Biến môi trường của tool (tùy chọn)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `TFT_VISION_MODEL` | `opencode/deepseek-v4.1-flash-free` | model OpenCode đọc ảnh/viết lời khuyên |
| `TFT_OPENCODE_BIN` | tự tìm `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe` | binary opencode |
| `TFT_USE_NARRATIVE` | `1` | `0` = tắt OpenCode viết lời khuyên |
| `TFT_KB_DIR` | `data/kb` | thư mục kho tri thức |
| `TFT_SMOKE` | — | `1` = Electron tự thoát sau khi load (smoke test) |

## Lưu ý khi chạy

- Shell bị chặn quyền truy cập ngoài `C:\Dev\tft` (permission.rejected). Cần file ngoài thì copy vào workspace trước (ảnh filter đã copy vào `docs/assets/filter-1.png`).
- Game nên để **Borderless / Windowed** để overlay Electron nằm đè lên được (fullscreen exclusive có thể làm overlay biến mất hoặc ảnh chụp bị đen).
- `npm install` có thể thiếu binary Electron → chạy `node node_modules/electron/install.js` (đã tải bù, `node_modules/electron/dist/electron.exe` tồn tại).
- Đã smoke test: `node scripts/smoke-electron.mjs` → exit 0, log `[smoke] renderer loaded; kb=19.2b`.


## Vision OpenRouter mặc định (20:10)

- Model: `deepseek/deepseek-v4.1-flash-1214` (fallback `google/gemini-3.1-flash-lite`), tắt reasoning mặc định (`TFT_OPENROUTER_REASONING=1` để bật lại).
- Chi phí đo được: ~$0.00028/lần đọc ảnh; ~1.5–4.6s/lần.
- OpenCode CLI (`deploy/deepseek-v4.1-flash-1214` timeout 30s; `opencode/*-free` 429) và `GEMINI_API_KEY` (403) hiện không dùng được — chỉ còn OpenRouter.

## Env chế độ Học chơi + playbook (2026-12-25)

- `TFT_LEARN_SHOT_MS` (6000): chu kỳ chụp ảnh học; `TFT_LEARN_SNAP_MS` (5000): chu kỳ snapshot planning; `TFT_LEARN_COMBAT_SNAP_MS` (8000): combat.
- `TFT_LEARN_MAX_SHOTS` (300): trần ảnh/ván học; `TFT_LEARN_KEEP_SHOT_MATCHES` (10): số ván học gần nhất còn giữ ảnh.
- `TFT_LEARN_VISION` (mặc định 1; `0` = tắt hẳn vision, chỉ ảnh+input, không tự dừng).
- `TFT_PLAYBOOK` (mặc định 1; `0` = tắt đọc playbook); `TFT_PLAYBOOK_DIR` (mặc định `data/playbook`).
- Chi phí vision khi Học: ~1 snapshot/5–8s → ~$0.02–0.05/ván 20 phút (deepseek).
