# TASKS — Task playbook cho hand TFT (kiểu brain_eye_hand)

> Cập nhật: 2026-12-28. Living document — mỗi task mới hoặc phát hiện mới ghi ngay vào đây.
> Hiện có **Task #01**: Bật LoL → TFT Xếp Hạng → chấp nhận trận → vào trận thành công (adaptive vision loop).

## 0. Nguyên tắc phân loại (học từ `brain_eye_hand/hand/apps/LearnReplay/TASKS.md`)

1. **Engine cố định (task-agnostic):** phần dùng chung cho mọi task → không hardcode app/dữ liệu task #01 vào engine.
2. **Playbook theo task:** app đích, window title/process, state machine màn hình, prompt vision, câu trả lời, chính sách dừng → khai báo riêng theo task.
3. **Đánh dấu `TASK-01-ONLY`:** mọi đoạn code/prompt/heuristic/coordinate chỉ đúng cho task #01 phải ghi rõ `TASK-01-ONLY` trong code và trong file này.

## 1. Engine dùng chung (task-agnostic)

| Thành phần | File | Nhiệm vụ chung |
|---|---|---|
| Hand input + guard + log JSONL | `TftAdvisor.Core/Hand/*` (`HandController`, `Win32Driver`, `Gesture`, `Profile`, `Geometry`, `Logger`) | Click/right/drag/key/scroll theo `(u,v)` client-area, guard foreground + bounds + stale-frame, log 500 dòng cuối |
| MCP server | `TftAdvisor.Core/Hand/McpServer.cs`, `TftHand.Mcp/Program.cs` | 11 tool stdio JSON-RPC (`click_at`, `press_key`, `jev_decide`…) |
| Task runner engine | `TftAdvisor.Cli/TaskRunner.cs` | Vòng lặp adaptive: tìm window visible theo regex → focus (Alt trick + `SetForegroundWindow`) → chụp client area → gọi vision → parse/validate → hand click → log; throttle click; timeout; `--dry` |
| Window/capture | `TaskRunner.cs` (`ListWindows`, `FocusWindow`, `CaptureWindow`) | `EnumWindows` lọc visible/non-minimized + title regex; `GetClientRect`+`ClientToScreen`; `CopyFromScreen`; resize JPEG ≤1280px; lưu `data/tasks/runs/<runId>/step-NNN.jpg` |
| Vision call | `TftAdvisor.Core/Vision.cs` (`OpenRouterChatAsync`) | OpenRouter model `deepseek/deepseek-v4.1-flash-1214` (fallback list), timeout, cache-free; reasoning off |
| CLI | `TftAdvisor.Cli/Program.cs` (`task list`, `task run task-01`) | Chạy task từ dòng lệnh; log console + `data/tasks/run-latest.log` |

## 2. Playbook Task #01 (`TASK-01-ONLY`)

| Hạng mục | Giá trị hiện tại |
|---|---|
| Tên | Bật LoL → TFT Xếp Hạng → chấp nhận trận → vào trận thành công |
| App đích | Riot Client (`Riot Client`) → League of Legends client (`League of Legends`, process `LeagueClientUx`) → TFT client (`TFT`, UnrealWindow) |
| Khởi động | Riot Client click **Play** (hoặc `RiotClientServices.exe --launch-product=league_of_legends --launch-patchline=live`); chờ window `League of Legends`; click **KHỞI ĐỘNG DTCL**; chờ window `TFT` |
| State machine (vision) | `home` → click **CHƠI** · `mode_select` → click ô **XẾP HẠNG** · `ranked_lobby` → click **BẮT ĐẦU** · `queue` → chờ · `match_found` → click **CHẤP NHẬN** ngay · `loading` → chờ · `in_game` → xong · `other` → chờ |
| Prompt/schema vision | `TftAdvisor.Core/Tasks/Task01Playbook.cs` (`VisionPrompt`, `Parse`, `Map`) — **TASK-01-ONLY** |
| Window regex runner TFT | `^(?:TFT|Teamfight Tactics)\b` (truyền qua `TaskRunOptions.WindowRegex`) |
| Hand target env cho bước ngoài TFT | `TFT_HAND_WINDOW_RE` (vd `^Riot Client$`, `^League of Legends$`) |
| Điều kiện dừng | Vision trả `state=in_game` (bàn cờ TFT hiện ra) → `task.run.end ok=true`; hoặc hết `--minutes` |

### 2.1. Coordinate quan sát được (TASK-01-ONLY — tham khảo, hiện runner dùng vision trả uv động)

| Bước | Window / client | Nút | (u,v) |
|---|---|---|---|
| Riot Client Play | `Riot Client` client 1536×864 | Play | (0.1393, 0.8715) |
| LoL client mở TFT | `League of Legends` client 1280×720 | KHỞI ĐỘNG DTCL | (0.729, 0.904) |
| TFT home | `TFT` client 2560×1369 | CHƠI | (0.894, 0.931) |
| Popup chọn chế độ | TFT | XẾP HẠNG (ĐẤU THƯỜNG = 0.432, 0.374) | (0.5656, 0.374) |
| Phòng chờ xếp hạng | TFT | BẮT ĐẦU | (0.892, 0.937) |
| Match found | TFT | CHẤP NHẬN | vision trả uv (fallback: góc dưới phải) |

### 2.2. Timeline & Task #02–05 (TASK-02-ONLY / TASK-05-ONLY)

> Nguồn timeline: [`docs/TIMELINE.md`](TIMELINE.md). Mọi task mua/roll/XP **chỉ hành động khi phase = `planning`** (vision xác nhận từ ảnh: bàn cờ yên, shop 5 ô hiện, có đồng hồ). Nếu `phase` là `combat` / `carousel` / `augment` / `loading` / `other` → runner log `task.wait` lý do `not_planning_phase` và chờ tới planning (không click bừa).

| Task | Tên | Hành động hand | Điều kiện timeline |
|---|---|---|---|
| **#02** | Mua tướng ở lần lượt 5 vị trí shop | click trái tuần tự 5 tâm ô shop (vision trả `shop_slots[5]`, fallback TFT 16:9: u=0.306/0.399/0.493/0.589/0.689, v=0.911) | chỉ `planning` |
| **#03** | Xoay shop (reroll) | click nút "Đổi lại" (`reroll`, fallback u=0.201, v=0.949) | chỉ `planning` (giá 2 vàng) |
| **#04** | Mua kinh nghiệm nâng cấp | click nút "Mua XP" (`buy_xp`, fallback u=0.201, v=0.874) | chỉ `planning` (giá 4 vàng) |
| **#05** | Điều khiển linh thú lấy vật phẩm | chuột phải vào tâm orb vật phẩm trên sân (`orbs[]` vision), lặp lại tới khi hết orb (tối đa 10 lượt) | orb thường xuất hiện sau PvE / encounter; planning/đầu vòng |

- Playbook parse/fallback/timeline gate: `TftAdvisor.Core/Tasks/InGamePlaybook.cs`.
- Runner thực thi: `TftAdvisor.Cli/TaskRunner.cs` → `RunGameActionAsync` (dùng chung hand + focus + log `task.decision`/`task.action`/`task.wait`/`task.run.end`).
- Timeline nhắc lại: planning 30s vòng PvP thường (20s PvE), carousel x-4 (~50s, không có shop), augment 2-1/3-2/4-2 (chọn lõi trước khi mua), stage 1 ngắn; luôn đối chiếu ảnh (round, phase, gold) trước khi bấm.
- Task 5 lưu ý: linh thú đi tới điểm chuột phải (di chuyển ~1–2s) → runner chờ ~1.5s rồi chụp/vision lại, lặp tới khi `orbs=[]`; nếu không có orb → kết thúc `no_orbs` (không click bừa).

### 2.3. Kiến thức/bẫy đã gặp (2026-12-28)

- **Hand guard `window_not_foreground`:** phải focus đúng cửa sổ đích trước khi click (Alt-key trick + `SetForegroundWindow`); click thiếu focus bị chặn, không bấm bừa. Runner tự focus trước mỗi lần chụp/click.
- **Chụp màn hình phải focus window đích:** `CopyFromScreen` chụp theo toạ độ màn hình nên nếu VS Code/chat che lên sẽ chụp sai nội dung → runner `FocusWindow` rồi mới capture.
- **Toạ độ `(u,v)` theo client area của từng window:** Riot Client 1536×864 khác LoL client 1280×720 khác TFT 2560×1369; `TFT` window có client rect lệch top +11 trên màn 2560×1440 (borderless). Hand tự tính lại theo `GetClientRect` + `ClientToScreen` mỗi lần click.
- **Nhiều window `League of Legends`:** LeagueClientUx tạo nhiều helper window title giống nhau nhưng `IsWindowVisible=false`; chỉ 1 window visible 1280×720. `Win32Driver.FindGameWindow` chỉ xét visible nên regex `^League of Legends$` ổn.
- **Riot Client bị minimize sau khi bấm Play** (rect về -32000): cần `ShowWindow(SW_RESTORE=9)` khi focus lại.
- **Màn hình tự quay về home sau một lúc đứng yên:** popup chọn chế độ/lobby có thể tự đóng nếu để lâu → automation phải **adaptive theo màn hình hiện tại** (không giả định cứng thứ tự bước); runner đọc state mỗi vòng.
- **`TFT_HAND_WINDOW_RE`:** env override regex window cho hand (mặc định `^(?:TFT|Teamfight Tactics|League of Legends)\b`); dùng cho bước Riot Client (`^Riot Client$`) hoặc LoL client (`^League of Legends$`).
- **Vision state detect:** ảnh resize 1280px, prompt trả JSON duy nhất `{state,button_text,u,v,confidence,note}`, latency ~1.2–2.3s/lượt; `match_found` phải bấm ngay nên ưu tiên poll nhanh (throttle accept 650ms, state khác 2200ms để tránh bấm lặp/cancel queue).
- **Build:** `TftAdvisor.Cli` target `net11.0-windows` + `UseWindowsForms=true` để dùng `System.Drawing` cho capture (Core vẫn `net11.0` thuần).

## 3. Danh sách task

| Task | Tên | Trạng thái | Ghi chú |
|---|---|---|---|
| **#01** | Bật LoL → vào trận TFT (Xếp Hạng) thành công | ✅ Đã chạy thử live (adaptive loop) | Playbook ở `TftAdvisor.Core/Tasks/Task01Playbook.cs` + `TftAdvisor.Cli/TaskRunner.cs` |
| **#02** | Mua tướng lần lượt 5 vị trí shop | ✅ Đã triển khai (timeline-aware) | `InGamePlaybook.cs` + `RunGameActionAsync` |
| **#03** | Xoay shop (reroll) | ✅ Đã triển khai (timeline-aware) | chỉ planning |
| **#04** | Mua XP nâng cấp | ✅ Đã triển khai (timeline-aware) | chỉ planning |
| **#05** | Điều khiển linh thú lấy vật phẩm | ✅ Đã triển khai (vision orb + right-click) | `orbs[]` vision, chuột phải |

## 4. Lệnh chuẩn

```powershell
dotnet build TftAdvisor.slnx
dotnet run --project TftAdvisor.Tests

# Chạy Task #01 (adaptive): tự focus TFT, nhận diện màn hình, bấm CHƠI/XẾP HẠNG/BẮT ĐẦU/CHẤP NHẬN
dotnet run --project TftAdvisor.Cli -- task list
dotnet run --project TftAdvisor.Cli -- task run task-01 --minutes 12
dotnet run --project TftAdvisor.Cli -- task run task-01 --dry   # chỉ log, không click
dotnet run --project TftAdvisor.Cli -- task run task-02 --minutes 5   # chờ planning rồi mua 5 slot shop
dotnet run --project TftAdvisor.Cli -- task run task-03 --minutes 5   # chờ planning rồi reroll
dotnet run --project TftAdvisor.Cli -- task run task-04 --minutes 5   # chờ planning rồi mua XP
dotnet run --project TftAdvisor.Cli -- task run task-05 --minutes 5   # linh thú nhặt orb vật phẩm

# Từng bước thủ công ngoài TFT (đổi env regex cho hand):
$env:TFT_HAND_WINDOW_RE='^Riot Client$'   # hoặc '^League of Legends$', hoặc bỏ env để mặc định TFT
dotnet run --project TftHand.Mcp -- --dry
```

Log & bằng chứng: `data/logs/hand-flow.jsonl` (500 dòng cuối; events `task.run.start`, `task.decision`, `task.action`, `task.run.end`, `hand.*`), `data/tasks/runs/<runId>/step-*.jpg`, `data/tasks/run-latest.log`.

## 5. Roadmap tổng quát hoá Task #01 (chưa làm ngay)

- [ ] Chạy Task #01 từ trạng thái tắt hẳn LoL (multi-window loop: Riot Client → League client → TFT) thay vì chỉ loop window TFT.
- [ ] Đưa prompt/state/schema task #01 ra file playbook JSON (`data/tasks/task-01.json` hoặc `tasks/task-01-*.md`) thay vì hằng số C#.
- [ ] Thêm strategy vision/locator khác (UIA/OCR/template) cho UI không có vision.
- [ ] `match_found` ưu tiên local diff/template để bấm accept nhanh <500ms trước khi gọi vision.
- [ ] Test E2E cho `TaskRunner` (fake window/vision) ngoài test logic thuần `Task01Playbook`.
