# OPENSKY — Nghiên cứu tham chiếu cho TFT Advisor

> **Cập nhật 2026-12-25:** anh ViAn đổi hướng sang **auto-play toàn phần** (koffi FFI + SendInput), xem `docs/AUTOPLAY.md` và `docs/superpowers/specs/2026-12-25-tft-autoplay-design.md`. Các mục "không nên bê sang" về input/FFI ở mục 10 chỉ còn giá trị khi tool ở chế độ quân sư; phần còn lại (overlay, capture, epoch/cancel, provider, log, design) vẫn áp dụng.
>
> **Đã áp dụng vào code (2026-12-25):** P0 + P1 an toàn: `sandbox:true`, CSP, `setWindowOpenHandler`/`will-navigate` chặn, `backgroundThrottling:false`, `setContentProtection` win32; `run-guard.mjs` (epoch + AbortSignal) cho analyze/scout + `cancel` toàn cục; chụp window TFT không ẩn overlay / screen fallback 120ms + chọn source an toàn (`capture-plan.mjs`); `window-bounds.mjs` clamp workArea; preload whitelist + test VM; hiện provider nhận ảnh; auto-play loop + koffi input driver (`input-win.mjs`, `autoplay-runner.mjs`, `autoplay-plan.mjs`, `game-layout.mjs`) + log `actions.jsonl`; đã bổ sung xếp bài bench→board, đeo đồ, carousel, scout/leaveScout; overlay thu gọn; lịch sử ván + bài học + media GC (xem `docs/EXPERIENCE.md`).

> **Lưu ý (living doc):** bản clone `docs/opensky/` đã được anh ViAn xoá khỏi repo cho nhẹ; file này giữ lại toàn bộ tóm tắt nghiên cứu. Muốn xem mã gốc: [github.com/saadkamal/opensky](https://github.com/saadkamal/opensky).
>
> Tài liệu nghiên cứu repo [Opensky](https://github.com/saadkamal/opensky) (bản clone cũ ở `docs/opensky/`)
> (commit `de21044`, `v0.9.15-8-gde21044`, 2026-12-26; license MIT; Electron `^45.7.0`; Node ≥ 22.13).
> Mục đích: rút kinh nghiệm cho Electron overlay + pipeline AI của TFT Advisor (`src/main.mjs`, `src/renderer/`),
> **không** thay đổi quyết định "quân sư, không inject input" trong `DECISIONS.md`.
>
> Quy mô tham khảo: `app/` 120 file (~34k dòng JS/CSS/HTML), `test/` 103 file `.test.js` (~42k dòng), `docs/` 169 file.
> Lưu ý: dự án Opensky đang trong giai đoạn ưu tiên sửa bug tới 31/12/2026 (xem `ROADMAP.md`).

## 0. TL;DR — 10 thứ đáng học nhất

1. **Overlay không dùng `setOpacity(0)` làm cách chính.** Họ `park()` (ẩn cửa sổ) trước khi chụp rồi `restore()` sau ~600ms, và trên Windows 11 dùng `setContentProtection(true)` để cửa sổ không lọt vào ảnh chụp (có fallback cho Win10).
2. **Chụp màn hình bằng stream `getDisplayMedia` trong renderer** (1 luồng sống, lấy frame qua canvas, chờ frame mới bằng `requestVideoFrameCallback`), thay vì gọi `desktopCapturer.getSources()` lặp lại mỗi lần — nhanh hơn và ổn định hơn khi chụp liên tục lúc auto-scout.
3. **`sandbox: true` + preload whitelist kênh IPC** (không expose `ipcRenderer` chung), CSP trong HTML, chặn `window.open` / `will-navigate`. TFT đang `sandbox: false` và chưa có CSP.
4. **Chống kết quả cũ (stale result) bằng bộ đếm `epoch`/`displayVersion`**: mọi kết quả chụp/parse về muộn đều bị bỏ nếu phiên đã đổi. TFT hiện chỉ có cờ `scoutWatchCancel` và không kiểm tra lại sau `await parseScout()`.
5. **Focus không bị cướp**: `showInactive()`, nhớ cửa sổ trước đó (`noteWindow`), trả focus (`letGo`/`lastApp.restore`), và trên Windows phân biệt "Electron nói có focus" với "Windows thật sự cho focus".
6. **Cửa sổ nổi trên Windows dùng level `"pop-up-menu"`** (không phải `"screen-saver"`), kèm `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` để nằm trên taskbar và cửa sổ full-screen.
7. **Hotkey có lớp bọc `Hotkey`**: parse hợp lệ, kiểm tra trùng shortcut hệ thống trên macOS, thử lần lượt danh sách dự phòng, tạm gỡ khi đang ghi phím mới; báo rõ phím nào đăng ký thất bại.
8. **Thiết kế là mã nguồn**: `design/tokens.json` → sinh `app/tokens.css` + ảnh chụp từng màn + `SCREENS.md`; test tự fail nếu thêm màu/cỡ chữ/bo góc "raw", nếu màn hình thiếu ảnh/lý do/flow, hoặc contrast < ngưỡng.
9. **Tài liệu có luật đánh số** (`ASK-3`, `RUN-2`, `VOICE-7`…) và test kiểm tra tài liệu khớp code/màn hình. `PRODUCT.md` là "nguồn sự thật" cho tính năng.
10. **An toàn dữ liệu được tài liệu hoá thành bảng "cái gì rời máy, tới ai"** (`SECURITY.md`), kèm quy tắc không tự đổi provider. TFT đang fallback OpenCode → OpenRouter: nên hiện rõ tên nơi nhận ảnh/lời nhắn trên overlay (luật 7 của Opensky, và `DECISIONS.md` A2).

---

## 1. Sản phẩm & triết lý

Opensky là app điều khiển desktop bằng giọng nói/chữ: nói → chụp màn hình → AI trả lời hoặc đề xuất chuỗi thao tác (tối đa 8 bước) → app kiểm tra cục bộ rồi mới click/gõ. Điểm cốt lõi:

- **Người dùng luôn nắm quyền**: Stop luôn trong 1 bước; có câu hỏi xác nhận trước hành động tốn kém (gửi/trả tiền/xoá/ghi hình).
- **Không đoán bừa**: đối tượng thao tác phải còn đúng như ảnh chụp trước đó, nếu không thì dừng.
- **Nói rõ dữ liệu đi đâu**: voice/screen/key rời máy thì nêu tên công ty nhận.
- **Mặc định tốt, ít lựa chọn**: 1 gợi ý "Suggested", lựa chọn khác ẩn 1 tầng xuống.
- **Không tự đổi AI**: `AI-5` — không bao giờ âm thầm chuyển sang provider khác.

Với TFT Advisor, triết lý gần nhất là: **engine cục bộ tính FACTS trước, AI chỉ viết narrative** (TFT đã làm), **không bao giờ để kết quả cũ ghi đè trạng thái mới**, **luôn nói ảnh đang gửi đi đâu**.

---

## 2. Bản đồ code Opensky

| File / nhóm | Vai trò |
|---|---|
| `app/main.js` (~4.3k dòng) | Vòng đời cửa sổ, focus, screen share, điều phối request, thực thi action, IPC |
| `app/bar.js` / `bar.html` / `bar.css` | Cửa sổ bar chính (renderer): nhập liệu, thu âm, `getDisplayMedia`, vẽ frame, câu hỏi/settings |
| `app/overlay.js` / `overlay.html` / `label.js` | Cửa sổ trong suốt full-screen, `focusable: false`, `setIgnoreMouseEvents(true)` để vẽ pointer/label/box |
| `app/preload.js` | Cầu IPC duy nhất: chỉ expose các kênh trong whitelist (`on`, `send`, `invoke`) |
| `app/visibility.js` | `Visibility.park/restore/review`, `everywhere()`, `onTop()`, `letGo()`, `watchActiveWindow()`, `trueFocus()` |
| `app/share.js` | Chọn màn hình chia sẻ (`WorkScreen`), khớp source `desktopCapturer` ↔ display (kể cả fallback Windows không DirectX) |
| `app/bar-bounds.js` | Giữ bar trong workArea, neo khi đổi kích thước/kéo, sửa lỗi chiều cao tối thiểu trên Windows (`trim`) |
| `app/hotkey.js` | `Hotkey`: validate/parse shortcut, fallback, conflict macOS, pause/resume |
| `app/presence.js` | Tray/menu bar/taskbar/Dock; menu chỉ hiện hành động hợp lệ ngay lúc đó |
| `app/native.js` | Driver input qua `koffi` (FFI) trên Windows/macOS; đọc display, focus, window, WDA |
| `app/gnome.js`, `app/linux.js`, `app/wayland.js` | Driver Linux/X11/Wayland, portal chia sẻ màn hình |
| `app/ai.js`, `providers.js`, `connections.js` | Danh mục provider/model, lưu key (safeStorage), kiểm tra key trước khi lưu |
| `app/chat-stream.js`, `gemini.js`, `realtime.js`, `codex.js`, `local-vision.js`, `on-device.js` | Client từng loại AI (chat thường, streaming, realtime voice, Codex/ChatGPT, local model) |
| `app/download.js`, `proxy.js`, `certificates.js` | Tải model/connector có kiểm tra kích thước + hash; theo proxy hệ thống; tin certificate của OS |
| `app/setup-window.js`, `setup.js`, `coach.js` | Onboarding nhiều cửa sổ (setup, helper kéo vào System Settings, coach luyện tập) |
| `app/controls/review.js` | Cửa sổ xác nhận riêng: không focusable, nhận phím tắt toàn cục, tự timeout 24s, chống click giả (`isTrusted`) |
| `app/i18n.js` | Toàn bộ chuỗi UI qua `tr()`; tiếng Anh + Hàn + Trung giản/phồn |
| `design/` | `tokens.json`, `prototype.html` (mọi màn hình chạy được), `FLOWS.md`, `COMPONENTS.md`, `SCREENS.md`, `screens/*.jpg` |
| `scripts/` | `design.js`, `design-screens.js`, `smoke*.js`, `check-*.js`, benchmark harness, `verify-*.ps1/sh` |
| `test/` | 103 file `node:test` + harness Python/PowerShell cho Windows/X11/GNOME |

Điểm đáng chú ý về code style: **CommonJS thuần, không bundler, không framework UI** (HTML/CSS/JS + `h()` builder trong `ui.js`), test bằng `node:test`, Prettier. `main.js` rất lớn (4.3k dòng) nhưng các phần logic thuần được tách ra file nhỏ có test riêng (`visibility.js`, `share.js`, `bar-bounds.js`, `hotkey.js`, `commands.js`…).

---

## 3. Cửa sổ overlay & quản lý cửa sổ (phần TFT nên học nhất)

### 3.1 Cấu hình cửa sổ nổi

`windowFor()` trong `app/main.js` (khoảng dòng 4078-4103) dùng chung cho `bar` và `overlay`:

```js
const win = new BrowserWindow({
  frame: false,
  transparent: true,
  resizable: false,
  hasShadow: false,
  show: false,
  alwaysOnTop: true,
  skipTaskbar: true,
  ...(type && { type }),          // macOS: "panel"; GNOME: utility/toolbar
  webPreferences: {
    preload: path.join(__dirname, "preload.js"),
    sandbox: true,
    contextIsolation: true,
    backgroundThrottling: false,
  },
  ...options,
});
onTop(win);
everywhere(win);
win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
win.webContents.on("will-navigate", (e) => e.preventDefault());
```

- `onTop(win)` gọi `setAlwaysOnTop(true, platform === "win32" ? "pop-up-menu" : "floating")`. Lý do ghi trong comment (`visibility.js`): *"Windows puts the usual level right behind the taskbar, which a full-screen window pushes down"*.
- `everywhere(win)` gọi `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })`.
- `backgroundThrottling: false` để timer/animation trong renderer không bị Chromium hạ tần suất khi cửa sổ ẩn hoặc bị che.
- Overlay dùng thêm `focusable: false` + `overlay.setIgnoreMouseEvents(true)` → click xuyên qua, không cướp focus của app/game bên dưới.
- `bar` trên Windows có thêm `trimBar` (xem 3.4) và đồng bộ focus thật (`trueFocus`).

### 3.2 Ẩn bar khi chụp màn hình / hiện câu hỏi

`Visibility` (`app/visibility.js`):

- `park()`: nếu bar đang visible và **không** focused → nhớ `parked = true`, `hide()`. Nếu bar đang có focus thì **không ẩn** (người dùng đang gõ).
- `restore(recover = true)`: chỉ hiện lại bar nếu chính app đã park nó (không đè lên thao tác ẩn của người dùng).
- `review(visible)`: dùng cho cửa sổ xác nhận — tạm hiện/ẩn bar quanh lúc hỏi, tránh ẩn nhầm bar người dùng đang dùng.
- `leaving(callback)` báo cho phần chụp biết bar có nằm trong vùng ảnh sắp chụp không (để chờ bar biến mất khỏi frame, hoặc vẫn chấp nhận nếu bar vừa hiện quá ngắn).

Luồng trong `app/main.js` (khoảng 3135-3195):

- Trước khi gọi AI (lúc chuẩn bị chụp ảnh): `visibility.park()`, chờ **55ms** (`named ? 200 : 55` cho Hyprland) cho bar biến mất.
- Trong lúc AI đang nghĩ (> **600ms**), bar được hiện lại (`showStop()`) để người dùng luôn có nút Stop trong tầm tay; trước bước kế tiếp (cần ảnh mới) lại `park()`.
- Nếu người dùng click vào bar trong lúc đó → request bị pause/cancel (`guard`, `barFocusVersion`).

### 3.3 Không để overlay lọt vào ảnh chụp (content protection)

Trong `app/main.js` (~4175-4188) và `app/pointer.js`:

- Overlay được tạo với `focusable: false`, `setIgnoreMouseEvents(true)`.
- Trên Windows: thử `overlay.setContentProtection(true)` rồi kiểm tra bằng FFI `GetWindowDisplayAffinity` xem Windows có trả về `0x11` (`WDA_EXCLUDEFROMCAPTURE`) không; nếu không (Windows 10 với cửa sổ transparent) thì dùng lớp `Unseen`: tạm `win.setOpacity(0)`, chờ **120ms** (vì share stream ~24 fps), chụp, rồi trả opacity về 1.
- Trên macOS/Win11: con trỏ riêng của Opensky cũng bị loại khỏi ảnh chụp nhờ content protection, nên bước "kiểm tra màn hình có đổi không" không bị chính con trỏ của app làm nhiễu.

### 3.4 Vị trí, DPI, đa màn hình

`app/bar-bounds.js` + `app/share.js` + `app/native.js`:

- `BarBounds.fit()`/`place()`: giữ bar trong `workArea`, neo theo **tâm trên**; khi bar phình to gần mép màn hình thì dịch vào, khi thu lại thì trả về vị trí cũ; nhớ `dragged` để không tự di chuyển bar người dùng đã kéo.
- Phát hiện màn hình bị tháo/rời (`screen.on("display-removed")`) → dừng task đang chạy (`Display changed. Ask again.`), tránh thao tác nhầm màn hình.
- `trim()`: trên Windows, cửa sổ không thể thấp hơn title bar ở màn hình chính; nếu Electron trả bounds lớn hơn yêu cầu thì gọi `SetWindowPos` với `SWP_NOSENDCHANGING` (0x400, cờ 0x416) để ép đúng kích thước pixel. Lưu ý: Electron làm tròn DIP, còn toạ độ input phải dùng pixel thật (`monitorPixels`, `screenNumber`).
- `watchDisplays()`: lọc các sự kiện `display-metrics-changed` vô hại (taskbar/Dock đổi workArea) để không dựng lại layout thừa, đặc biệt trên macOS HDR.
- `share.js` `WorkScreen`: chọn màn hình đang dùng; khớp `desktopCapturer` source theo `display_id`; fallback khi Windows không dùng DirectX (Electron đặt tên `screen:<n>:0`, phải dò `EnumDisplayDevicesW` để biết số hiệu màn hình chính, và kiểm tra lại hình chữ nhật vật lý trước khi chấp nhận). Không đoán khi có > 1 nguồn khớp.

### 3.5 Focus & bàn giao phím

- `show()` gọi `bar.show(); bar.focus()` (người dùng chủ động mở); phần còn lại dùng `showInactive()` để không cướp focus.
- `noteWindow()`: trước khi mở bar, ghi nhớ cửa sổ foreground hiện tại (bỏ qua taskbar/Start/Search đang "passing"); khi cần gõ/click, `letGo()` trả focus về cửa sổ đó (`bar.blur(); focus(target)`), nếu Windows vẫn giữ focus ở bar thì `hide(); showInactive(); focus(target)` lần nữa.
- `trueFocus(bar, () => driver.active())`: trên Windows, `bar.isFocused()` có thể trả true dù Windows Start đang mở và thực tế không gõ được; họ bọc lại để so handle native với cửa sổ foreground thật.
- `watchActiveWindow(bar, ...)`: poll 200ms, nếu bar mất focus thì ghi nhớ cửa sổ đích.
- macOS: `LastApp.restore()` đưa app trước đó lên lại sau khi ẩn bar (vì Electron kích hoạt app khi click bar).
- `app.requestSingleInstanceLock()` + `second-instance`: mở instance thứ hai sẽ đánh thức instance cũ (`open()` / `--stop` / `--settings`).

### 3.6 So sánh với TFT Advisor hiện tại (`src/main.mjs`)

| Điểm | TFT hiện tại | Opensky | Gợi ý |
|---|---|---|---|
| Cửa sổ | `frame:false`, `alwaysOnTop`, level `"screen-saver"`, `resizable:true`, `skipTaskbar:false` | `frame:false`, `transparent`, `resizable:false`, `skipTaskbar:true`, level `"pop-up-menu"` | Giữ `screen-saver` nếu cần nổi trên game fullscreen; cân nhắc `skipTaskbar` hoặc tray; bật `backgroundThrottling:false` |
| Bảo mật renderer | `sandbox:false`, không CSP, có `setWindowOpenHandler`/`will-navigate` chưa? (chưa thấy) | `sandbox:true`, CSP meta, chặn mọi `window.open`/navigate, preload whitelist | Bật `sandbox:true`, thêm CSP `<meta>`, chặn navigate; preload đã whitelist hàm nên tương thích |
| Ẩn khi chụp | `win.setOpacity(0)` + chờ 180ms (140ms khi scout) | `park()` (hide) + 55ms; hoặc content protection Win11; fallback opacity + 120ms | Khi chụp **window source** của game, overlay không nằm trong ảnh → có thể bỏ bước ẩn (tiết kiệm 180ms/lần); chỉ ẩn khi fallback chụp screen |
| Chống ảnh cũ | Không có; `desktopCapturer` trả thumbnail mới mỗi lần | `displayVersion`/`captureEpoch` tăng mỗi lần nhả stream; kết quả cũ bị ném lỗi `Cancelled` | Thêm `epoch`/`sessionId` cho cả analyze + scout; kiểm tra lại sau mỗi `await` |
| Kết quả về muộn | `scoutWatchCancel` chỉ được kiểm tra ở đầu vòng lặp, **không** kiểm tra sau `await parseScout()` trước `recordScoutPlayer()` | Mọi bước kiểm tra `token !== epoch` sau `await`, kể cả trong `runBatch` | Sửa: sau `parseScout()` kiểm tra `scoutWatchCancel`/epoch trước khi ghi lobby và trước `send("scout-found")` |
| Dừng giữa chừng | Chỉ scout có nút "Dừng soi"; analyze không huỷ được | Stop luôn trong 1 bước; huỷ cả request đang chờ | Thêm nút/hotkey huỷ analyze (abort controller) và hiện Stop khi `busy` |
| Focus | `showInactive()` khi toggle, `focus()` ở second-instance | `showInactive()` hầu hết, chỉ `focus()` khi người dùng gọi; trả focus về cửa sổ trước | Khi đóng overlay (F7) nên trả focus về game (game đang fullscreen thường tự lấy lại, nhưng nên kiểm tra) |
| Màn hình | Chọn theo con trỏ cho `screen` fallback; khớp `display_id` | `WorkScreen` chọn theo cửa sổ đang dùng, fallback số hiệu màn hình Windows | Ổn với 1 màn hình; nếu gặp đa màn hình/scale khác nhau nên copy cách `share.js` |

---

## 4. Chụp màn hình & screen share

### 4.1 Hai con đường chụp

1. **Chia sẻ màn hình sống (`getDisplayMedia`)** — dùng cho mọi ảnh gửi AI và ghi hình:
   - Trong `main.js`, `session.defaultSession.setDisplayMediaRequestHandler` chỉ chấp nhận yêu cầu từ đúng `bar.webContents.mainFrame`, rồi trả về source do `createShare(...)` chọn (từ `desktopCapturer.getSources({ types: ["screen"], thumbnailSize: {0,0} })`).
   - `bar.js` gọi `navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })`, gán vào `<video>` ẩn; các lần lấy ảnh sau chỉ `drawImage(video, ...)` lên canvas rồi `toDataURL("image/jpeg", q)`.
   - Kích thước: cạnh dài tối đa **1440px**, JPEG **q=0.78**; ảnh close-up (zoom) **q=0.92** (`screen-sample.js`).
   - `noteSample()`: lấy mẫu ~1 lần/giây; nếu phát hiện nhiều frame mới trong 0.8-1.5s (dấu hiệu màn hình đang cuộn) thì lần chụp kế tiếp chờ frame mới bằng `video.requestVideoFrameCallback` (tối đa 120ms) để không dính frame cũ.
   - `displayVersion`/`captureEpoch`: `releaseDisplay()` tăng version, dừng track, đóng video; mọi callback đến muộn thấy version khác thì ném `Cancelled`.
   - Cửa sổ "one window only": `getDisplayMedia` với `displaySurface === "window"`, chỉ dùng khi người dùng chủ động chọn (gõ `use this window`), kiểm tra track là window chứ không phải monitor.

2. **Chụp trực tiếp từ driver** (GNOME portal / X11 compositor): `capture()` gọi `driver.monitor()` rồi `driver.screenshot()` để lấy bitmap native, không đi qua renderer.

### 4.2 Chọn màn hình chia sẻ

- `share.js` `createShare`: giữ `session` counter; nếu người dùng nói câu mới/Stop trong lúc đang tìm màn hình thì `answer()` trả `null` (huỷ yêu cầu cũ, không gán nhầm stream).
- `WorkScreen.follow(id)`: khi ở chế độ tự động, đổi màn hình theo cửa sổ người dùng đang dùng (không đổi theo con trỏ một mình giữa phiên live). Màn hình đã chọn bị rút thì báo lỗi chứ không tự chuyển sang màn hình khác.
- `primarySource`: ưu tiên khớp chính xác `display_id`; nếu Windows không trả `display_id`, dùng `screenNumber()` (dựa vào `EnumDisplayDevicesW`) và kiểm tra hình chữ nhật vật lý; trùng lặp/không rõ → trả `null`, không đoán.

### 4.3 Gợi ý cho TFT

- Hiện TFT ưu tiên `desktopCapturer.getSources({ types: ["window", "screen"] })` và chụp trực tiếp window TFT (tốt: vẫn chụp được khi game bị che). `thumbnail` của window source **không chứa overlay** → bỏ `withOverlayHidden` khi `grabbedFrom === "tft-window"` (tiết kiệm 140-180ms mỗi ảnh, đặc biệt 5 lần scout = gần 1 giây).
- Khi fallback sang chụp screen: dùng `setContentProtection(true)` trên Windows 11 thay vì opacity; kiểm tra `GetWindowDisplayAffinity === 0x11` nếu muốn chắc; fallback opacity + chờ ≥ 120ms (stream 24fps) chứ không phải 180ms cố định.
- Nếu sau này cần chụp liên tục nhanh hơn (scout 2.6s/lần), cân nhắc stream `getDisplayMedia` 1 lần cho mỗi phiên scout, chứ không gọi `getSources` mỗi vòng (mỗi lần enumerate window + tạo thumbnail toàn màn hình 2560×1440 khá tốn).
- Thêm guard chống kết quả cũ cho `runAutoScout`/`doAnalyze` (xem 3.6).

---

## 5. Hotkey, tray và cửa sổ phụ

### 5.1 `app/hotkey.js`

- `parse(value, platform)`: chỉ nhận tổ hợp có ít nhất 1 modifier + phím hợp lệ (Space/Enter/Tab/mũi tên/A-Z/0-9/F1-F24); từ chối Shift đơn với phím thường; Windows/macOS cấm `Super`/`Command` trừ F-key.
- `conflict()` (macOS): chạy `defaults export com.apple.symbolichotkeys | plutil -convert json` để tránh đăng ký shortcut hệ thống đã chiếm (macOS vẫn báo đăng ký thành công nhưng không bao giờ giao phím).
- `Hotkey.start(saved)`: thử shortcut người dùng chọn trước, nếu fail thì thử `["Control+Space", "Alt+Space", "Control+Alt+Space"]`; ghi `lost = true` nếu phải tự đổi để UI báo.
- `pause()`/`resume()`: khi người dùng đang bấm phím mới thì gỡ phím cũ để không vô tình ẩn bar.
- `change(value, save)`: kiểm tra hợp lệ/trùng → đăng ký → mới lưu; nếu lưu lỗi thì gỡ phím mới, khôi phục phím cũ.
- Esc: `watchEscape()` đăng ký `Escape` toàn cục **chỉ khi** đang có việc; bấm lần 1 dừng, lần 2 trong 1 giây thì ẩn bar; tự gỡ sau ~1s nhàn rỗi.

### 5.2 `app/presence.js`

- Menu tray/menu bar được sinh theo state (`entries({ busy, listening, fix, ... })`): chỉ hiện "Stop" khi đang bận, "Start listening" khi rảnh, ưu tiên mục "cần sửa" lên đầu.
- `pick(id)` chỉ chấp nhận id có trong menu hiện tại (renderer không thể gọi bừa).
- Trên Windows giữ một cửa sổ 1×1 ẩn (minimized, opacity 0) để có nút trên taskbar mà không mở cửa sổ thật; đóng nó = chọn quit.
- `before-quit`: đánh dấu `quitting` để không bị cửa sổ nào chặn thoát.

### 5.3 Gợi ý cho TFT

- `registerHotkeys()` hiện chỉ log FAIL và gửi notice; nên log + hiện cảnh báo rõ trên overlay (đã có notice) và gợi ý đổi phím; có thể thêm fallback như Opensky.
- Nên thêm tray icon (ẩn/hiện, phân tích, thoát) để khi overlay bị ẩn (F7) hoặc game che vẫn điều khiển được.

---

## 6. Hệ thống thiết kế & ngôn ngữ (Opensky làm rất bài bản)

### 6.1 Pipeline thiết kế

```
design/tokens.json  ──npm run design──▶  app/tokens.css
        │                                 design/SCREENS.md (từ SCREENS trong prototype.html)
        │                                 design/prototype.html (inject tokens)
        ▼
design/prototype.html (mọi màn hình chạy được, gồm cả "không", "lỗi", "hết hạn")
        │
        └─ npm run design:screens [tên...] ─▶ design/screens/<id>.jpg  (+ kiểm tra chữ tràn)
```

- `tokens.json`: màu, cỡ chữ, khoảng cách (bội 4), bo góc (có biến thể `.win` cho Windows/Linux), motion, ease, và bảng cặp contrast tối thiểu.
- `DESIGN.md`: 12 luật (1 nút chính mỗi màn, không dead-end, nói rõ chọn gì, chỉ hỏi khi tốn kém, Stop 1 bước, nói dữ liệu đi đâu, bar 240×42, không raw value, chữ ≥ 13px & contrast ≥ 4.5:1, native feel…), hướng dẫn văn phong (câu ngắn, không "oops", không emoji, câu hỏi giữ dấu ?).
- `design/FLOWS.md`: liệt kê mọi bước, kể cả khi "no"/lỗi; `COMPONENTS.md`: đo đạc/trạng thái từng component.
- **Test kiểm tra thiết kế** (`test/design.test.js`):
  - `tokens.css`, `prototype.html`, `SCREENS.md` khớp nguồn (bắt buộc chạy `npm run design`).
  - Mỗi screen id duy nhất, có title + lý do + hàm `run`, có file ảnh `.jpg`, có tên trong `FLOWS.md`.
  - `COMPONENTS.md` nhắc selector phải tồn tại trong prototype.
  - `PRODUCT.md` chứa ảnh của mọi screen; tên luật (`[A-Z]+-\d+`) không trùng.
  - Link trong các file thiết kế phải trỏ tới file tồn tại.
  - Tính contrast từ token trên nền trắng/đen, fail nếu dưới ngưỡng; cỡ chữ ≥ 13px.
  - `legacy.json`: đếm "raw value" (màu hex, rgba, font-size px, border-radius) trong các file style cũ; **chỉ được giảm**, tăng là fail. File mới phải 0 raw value.
- `ui.js`: builder `h()`, `btn()`, `round()`, `toggles()`, `choose()`, `segments()`… luôn chèn text bằng `textContent` (không `innerHTML` nội dung động) để tránh injection.
- i18n: mọi chuỗi qua `tr()`; YAGNI thêm ngôn ngữ mới phải chừa chỗ dài hơn 40%.

### 6.2 Gợi ý cho TFT

- TFT có `styles.css` 11KB với nhiều giá trị màu/cỡ chữ lặp lại; có thể tách `design/tokens.json` nhỏ (màu nền, màu cảnh báo, accent, cỡ chữ 13/14/15/17) + script sinh CSS, thêm test chặn raw value cho file mới. Không cần dựng cả `prototype.html` nếu chi phí cao — bắt đầu bằng tokens + 1 test contrast/raw-value là đủ.
- Viết `docs/DESIGN.md` ngắn với luật đánh số cho TFT (ví dụ `UI-1`: mọi lời khuyên phải có mốc vòng; `UI-2`: khi KB cũ > 1h pill vàng; `UI-3`: hiện tên provider nhận ảnh; `UI-4`: Stop luôn có khi `busy`), rồi tham chiếu `UI-3` trong code review/bug report như Opensky làm với `ASK-3`.

---

## 7. Hợp đồng AI & an toàn

### 7.1 Cách Opensky giao việc cho AI

- Chỉ **1 tool** tên `desktop`, 14 action giới hạn: `open, move, click, double_click, right_click, scroll, press, type, label, box, line, copy_region, record, wait`.
- Toạ độ chuẩn hoá **0-1000** (gốc trên-trái) cho mọi độ phân giải; `gridPoint()` đổi về pixel khi vẽ.
- Mỗi batch **1-8 bước**, tất cả được `validate(steps)` (`commands.js:457`) kiểm tra **trước khi chạy bước đầu**: action hợp lệ, toạ độ trong màn hình, `scroll` là số nguyên -3000..3000, `type` ≤ 5000 ký tự, `record` 1-15s, bắt buộc có `effect` (`pay/delete/send/move/run/agree/nothing`).
- Có thể cho AI sửa 1 lần/batch nếu batch không hợp lệ (trừ live conversation); batch bị loại không chạy bước nào.
- `RUN-5`: giới hạn 20 vòng với API key; phát hiện lặp (cùng click/type lần 6 → dừng; cho phép 12 lần đối với click cùng nút/type cùng ô).
- `RUN-6`: đóng kết nối AI sau 90 giây kể từ request cuối khi không còn nghe.
- Hỏi trước (`ASK`): chỉ hỏi khi bước có `effect` tốn kém; câu hỏi tự timeout **24 giây**; hỏi ở **cửa sổ riêng, không focusable**; click phải `isTrusted`; phải cuộn hết nội dung dài mới bật Allow; câu trả lời bằng giọng nói chỉ chấp nhận từ sau khi câu hỏi hiện ra; trả tiền/xoá/lệnh chạy phải click hoặc phím (`Ctrl+Shift+Enter`).
- Kết quả thao tác: sau mỗi batch, chụp ảnh màn hình mới và so sánh vùng mục tiêu (`controls/review.js`: `patchMatches`, `movement`, `leftText`) để biết có thay đổi thật không; không tự retry click/gõ.
- Provider: key lưu mã hoá bằng `safeStorage`; key kiểm tra bằng 1 request nhỏ trước khi lưu; không tự fallback sang provider khác (`AI-5`); HTTP chỉ cho loopback/private IP/`.local`; theo proxy hệ thống; tin certificate OS.
- Prompt/vision: gửi kèm ảnh chụp (resize hợp lý), ảnh detail khi cần; với màn hình không đổi thì gửi ghi chú "unchanged" thay vì ảnh trùng để tiết kiệm; tọa độ 0-1000.

### 7.2 Liên hệ với TFT Advisor

- TFT đã tách **engine FACTS** và **narrative AI** — rất giống triết lý "local trước, AI sau" của Opensky (scroll chạy local không cần model). Tiếp tục giữ engine quyết định phần lớn, narrative chỉ diễn đạt lại; đã có fallback hiển thị bản engine khi narrative lỗi.
- **Nói rõ dữ liệu đi đâu**: Opensky luôn nói tên công ty nhận voice/screen/key (`VOICE-1`, luật 7). TFT đang gửi ảnh + text tới OpenCode CLI hoặc OpenRouter (fallback `DECISIONS.md` A2). Nên thêm dòng nhỏ trên overlay: "Ảnh & trạng thái gửi tới: OpenRouter (google/gemini-3.1-flash-lite)" / "OpenCode local" theo provider đang dùng thực tế, đổi động khi fallback xảy ra. Điều này không mâu thuẫn A2 miễn là hiển thị rõ.
- **Stale guard**: thêm `let runEpoch = 0` trong `main.mjs`; mỗi `doAnalyze`/`runAutoScout`/`newGame`/`cancelScout` tăng epoch; sau mỗi `await` (chụp, `parseScreen`, `parseScout`, `advisor.analyze`, `narrate`) kiểm tra `if (token !== runEpoch) return {ok:false, cancelled:true}` trước khi ghi `session`, `recordScoutPlayer`, `send`.
- **Stop 1 bước**: khi `busy`, overlay nên có nút "Dừng" (hiện ở vị trí cố định) để huỷ cả analyze lẫn scout; truyền `AbortSignal` xuống `parseScreen`/`parseScout`/`narrate` (kill tiến trình OpenCode, abort fetch OpenRouter) thay vì chỉ cờ boolean.
- **Không inject input**: giữ nguyên quyết định của anh ViAn — mọi cơ chế `native.js`, `input-guard.js`, `pointer.js`, `controls/` của Opensky chỉ để tham khảo kiến trúc, không bê sang.

---

## 8. Testing & CI

- **Test thuần + fake driver**: `node:test` + `assert/strict`. Ví dụ `test/window-lifecycle.test.js` tạo `fakeWindow()` với `isDestroyed/isVisible/isFocused/getBounds/hide/showInactive/destroy` để test `Visibility.park/restore/review`; `test/share.test.js` chạy code Windows với `process.platform = "win32"` và giả `user32.dll` qua `require.cache` của `koffi`.
- **Test preload bằng `node:vm`** (`test/preload.test.js`): nạp đúng file `preload.js` với transport ghi lại call, khẳng định kênh lạ bị chặn và callback không nhận được object `event` của Electron. Rất nên copy cách này — TFT hiện chưa có test nào cho `main.mjs`/`preload.cjs`.
- **Test thiết kế** (`design.test.js`, 160 dòng) kiểm tra token, prototype, ảnh màn hình, contrast, raw values.
- **Test tài liệu**: link trong `DESIGN.md`, `AGENTS.md`, `PRODUCT.md`, `FLOWS.md`, `COMPONENTS.md` phải tồn tại; `PRODUCT.md` phải có đủ ảnh mọi màn hình; mã luật không trùng.
- **`scripts/check-lockfile.js`**: chạy trước `npm ci --ignore-scripts`, kiểm tra URL registry, SHA-512, install hooks. CI pin action theo full commit SHA, `permissions: contents: read`, `cancel-in-progress`.
- **Ma trận CI**: `ubuntu-22.04`, `macos-latest`, `windows-latest`; `npm run check` (prettier + tests), `audit:deps` (advisory ≥ moderate fail + verify signatures), `smoke` trong profile tạm, test X11/GNOME bằng Xvfb, test input Windows trên runner chính thức (chỉ PR tin cậy), test 2 màn hình bằng Xorg giả, build thử `npm run pack -- --publish never`.
- **Benchmark có số liệu**: `scripts/pointing.js`, `desktop-bench.js`, `check-understanding.js`, `check-voice.js`; công bố raw data + median; biết tự sửa lỗi chấm điểm (checkbox bị đo lệch 30px, giữ nguyên kết quả gốc, chấm lại riêng).
- **Smoke test không gọi mạng/không chạm desktop thật**: dùng ảnh tổng hợp, cửa sổ Chromium riêng, profile tạm.

### 8.1 Gợi ý cho TFT

- Thêm test cho `main.mjs` bằng cách tách logic thuần (chọn source TFT từ danh sách `sources[]`, quyết định có ẩn overlay không, guard epoch, xếp thứ tự bước analyze/scout) ra các hàm export như `share.js`/`bar-bounds.js` của Opensky.
- Thêm `test/preload.test.mjs` kiểu VM: đảm bảo `window.tft` chỉ có các hàm trong whitelist.
- Thêm script `check-lockfile` + `audit` nếu dự án phình thêm dependency (hiện chỉ có Electron).

---

## 9. Tài liệu & quy trình làm việc

- `AGENTS.md`: chỉ mục ngắn + quy tắc review (Desktop control, Consent, Isolation, Data, Build & release) + lệnh xác minh. CLAUDE.md/GEMINI.md chỉ `@AGENTS.md` để mọi agent đọc cùng một nguồn.
- `PRODUCT.md` (~134KB): giải thích từng tính năng theo cùng cấu trúc **mở đầu → Rules (mã `XXX-N`) → Screens (ảnh + tên) → Code and tests (đường dẫn file)**. Feature nào đổi thì cập nhật guide trong cùng PR.
- `SECURITY.md`: có hẳn bảng "What leaves your computer?" theo từng provider; danh sách những gì lưu trong `preferences.json`/`userData`; checklist review theo vùng (input, renderer, provider/capture, dependency/CI).
- `ROADMAP.md`: ưu tiên rõ ràng, kể cả đang "focus bug fixes tới 31/12/2026"; ghi kết quả cần test trên máy thật kèm issue.
- `CONTRIBUTING.md`: hướng dẫn rất cụ thể cách chạy local, test từng OS, packaging, quy trình PR; nhắc kiểm tra diff cả script/workflow.
- `GOVERNANCE.md`: ai quyết định gì (dự án của Saad Kamal, MIT).
- `i18n.js`: chuỗi tiếng Anh làm khoá, bản dịch Hàn/Trung giản/phồn; thêm ngôn ngữ mới = thêm object.

### Gợi ý cho TFT

- TFT đã có `AGENTS.md` chỉ mục + `docs/*.md` khá giống tinh thần Opensky. Có thể bổ sung:
  - Mã luật cho các bất biến của tool: `TIME-1` (timeline là gốc), `CAP-1` (không chụp khi thiếu KB?), `SCOUT-1` (stage 1/2-1 không scout), `AI-1` (narrative không thêm FACTS ngoài engine), `UI-1` (hiện provider nhận dữ liệu). Dùng mã này trong review/bug report.
  - Test link markdown trong `docs/` (khá rẻ, tránh link chết khi đổi tên file).
- TFT đang có 4 file test (advisor, timeline, kbdiff, sync). Nên thêm test cho các guard mới (epoch, chọn source chụp, hotkey) — mỗi bug fix nên có test tái hiện trước khi sửa như Opensky yêu cầu.

---

## 10. Áp dụng cho TFT Advisor — danh sách ưu tiên

### P0 — nên làm sớm (rủi ro thấp, lợi rõ)

1. **Siết renderer**: `sandbox: true` (preload hiện chỉ dùng `contextBridge`/`ipcRenderer`, tương thích), thêm `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:">`, thêm `setWindowOpenHandler(() => ({action:"deny"}))` + `will-navigate` preventDefault trên `win.webContents`. Bỏ `Menu.setApplicationMenu(null)` vẫn ổn.
2. **`backgroundThrottling: false`** trong `webPreferences` (đang thiếu) để tiến trình/log/UI không bị throttle khi ẩn (F7) hoặc bị game che.
3. **Guard chống kết quả cũ**: thêm `epoch` cho `doAnalyze`/`runAutoScout`/`newGame`; kiểm tra sau mọi `await` trước khi `recordScoutPlayer`, `saveSession`, `send("advice")`; đặc biệt sửa `runAutoScout` kiểm tra `scoutWatchCancel` ngay sau `parseScout()` và trước khi gửi `scout-found`.
4. **Nút/hotkey Dừng khi `busy`**: huỷ analyze + scout; `AbortController` truyền xuống `opencode.mjs`/`openrouter.mjs` (kill process, abort fetch). Ẩn/hiện nút ở vị trí cố định, đúng tinh thần "Stop luôn 1 bước".
5. **Hiện nơi nhận dữ liệu**: dòng nhỏ trên overlay ghi provider + model thực tế đang dùng (OpenCode local hay OpenRouter), cập nhật khi fallback; nếu ảnh được lưu vào `data/sessions/` thì ghi rõ thư mục cục bộ.

### P1 — cải thiện chất lượng/độ trễ

6. **Chụp ảnh**:
   - Khi `grabbedFrom === "tft-window"`: bỏ `withOverlayHidden` (window source không chứa overlay) → nhanh hơn 140-180ms/lần.
   - Khi fallback chụp screen: dùng `setContentProtection(true)` trước (Win11 loại overlay khỏi ảnh), kiểm tra bằng `GetWindowDisplayAffinity` nếu muốn; nếu không được thì opacity + chờ ≥ 120ms.
   - Cân nhắc cache/stream hoá nếu scout nhiều lần (getDisplayMedia 1 phiên cho mỗi đợt scout), hoặc giảm `thumbnailSize` nếu không cần full 2560×1440.
   - Đọc thêm `share.js`/`native.js` nếu phát sinh lỗi đa màn hình, khác scale, hoặc Windows không trả `display_id`.
7. **Cửa sổ & focus**:
   - Thử `skipTaskbar: true` + tray icon (menu: Hiện/Ẩn, Phân tích, Soi lobby, Trận mới, Thoát) để luôn điều khiển được.
   - Cân nhắc `type: "panel"` chỉ trên macOS (không cần cho TFT Windows); giữ `"screen-saver"` cho game fullscreen nhưng thử `"pop-up-menu"` xem có ổn định trên game của anh không (Opensky dùng `pop-up-menu` để nằm trên taskbar + cửa sổ full-screen).
   - Khi `F7` ẩn overlay, đảm bảo trả focus về game; khi hiện lại dùng `showInactive()` như hiện tại.
   - `BarBounds`-nhẹ: clamp vị trí overlay trong `workArea` khi đổi màn hình/độ phân giải; nghe `display-metrics-changed`/`display-removed`.
8. **Hotkey**: test `registerHotkeys` cho phím bị chiếm, báo tên phím fail (đã có notice, nên đưa lên đầu overlay), có thể thử danh sách dự phòng cho F6-F9 nếu trùng.
9. **Log/UI**: thống nhất một thông điệp lỗi thân thiện + `where: step → fn` (đã có), thêm nút "Mở log" hoặc copy log ngắn.

### P2 — nền tảng lâu dài

10. **Design tokens + test chặn raw value** (bắt đầu nhỏ: màu + cỡ chữ + radius; test contrast) và tinh chỉnh văn phong/chuỗi UI (bỏ icon emoji nếu muốn theo hướng Opensky; giữ persona "em – anh ViAn" theo `DECISIONS.md` A10).
11. **Tách logic thuần khỏi `main.mjs`** để test (chọn source ảnh, quyết định scout, guard epoch, format advice) — hiện `main.mjs` 508 dòng, còn gọn, nhưng sẽ lớn dần.
12. **Test preload VM** + test cho `captureToFile` (với `sources[]` giả) + test epoch/cancel.
13. **Mã luật trong docs** (`CAP-*`, `SCOUT-*`, `AI-*`, `UI-*`) + test link docs; `check-lockfile`/`audit` khi thêm dependency.

### Không nên bê sang TFT

- Toàn bộ input injection/FFI Windows/macOS (`native.js`, `input-guard.js`, `pointer.js`, `controls/`, `linux.js`) — TFT là quân sư, không inject input (quyết định đã chốt).
- Cơ chế tải model local/Codex/setup nhiều bước, auto-update, browser window riêng — phức tạp không cần cho TFT.
- License: Opensky là **MIT** — nếu copy đoạn code nào thì giữ nguyên copyright notice của tác giả và ghi nguồn trong file/commit.

---

## 11. Nguồn tham khảo chính (trong `docs/opensky/`)

| Chủ đề | Đường dẫn |
|---|---|
| Cấu hình cửa sổ, focus, screen share | `app/main.js` (tìm `windowFor`, `setDisplayMediaRequestHandler`, `prepare`, `showStop`) |
| `Visibility`, `onTop`, `everywhere`, `letGo`, `trueFocus` | `app/visibility.js` |
| Chọn màn hình chia sẻ + fallback Windows | `app/share.js`, `app/native.js` (`primaryScreen`, `screenNumber`, `leftOut`) |
| Stream chụp ảnh trong renderer | `app/bar.js` (`capture`, `waitForMonitor`, `media`), `app/screen-sample.js` |
| Content protection / Unseen | `app/pointer.js`, `app/main.js` (khối `overlay.setContentProtection`) |
| Giới hạn vị trí & DPI | `app/bar-bounds.js` |
| Hotkey & tray | `app/hotkey.js`, `app/presence.js` |
| Preload whitelist & test VM | `app/preload.js`, `test/preload.test.js` |
| Hợp đồng tool + validate batch | `app/commands.js` (`validate`, `validateModel`, `maxSteps`), `app/controls/cost.js` |
| Cửa sổ xác nhận | `app/controls/review.js` |
| Thiết kế & test thiết kế | `DESIGN.md`, `design/tokens.json`, `scripts/design.js`, `scripts/design-screens.js`, `test/design.test.js` |
| Product guide + rule IDs | `PRODUCT.md` |
| Bảo mật & dữ liệu rời máy | `SECURITY.md` |
| Quy trình đóng góp / CI | `CONTRIBUTING.md`, `ROADMAP.md`, `.github/workflows/ci.yml` |
| Bài học hiệu năng / đo lường | `docs/inside-opensky/README.md` |
| Chụp màn hình: luồng `getDisplayMedia` | `app/main.js` (`createShare`, `setDisplayMediaRequestHandler`), `app/bar.js` (~dòng 545-760) |
