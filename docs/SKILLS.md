# SKILLS — Học kĩ năng (mỗi task = 1 kĩ năng) từ brain_eye_hand

> Cập nhật: 2026-12-28. Đã copy nguyên project `C:\Dev\brain_eye_hand\` vào `C:\Dev\tft\brain_eye_hand\` (commit gốc `81ebce8`; bỏ `.git`, `bin`, `obj`) và nối flow **Học** của LearnReplay vào app TFT.

## 1. Cách dùng (chỉ cần gõ tên kĩ năng + bấm Học)

1. Mở app: `C:\Dev\tft\brain_eye_hand\hand\apps\LearnReplay\bin\Release\net48\LearnReplay.exe` (hoặc `bin\Debug\net48\LearnReplay.exe`).
2. Gõ tên kĩ năng vào textbox **"Kĩ năng / lệnh mới:"** — ví dụ `mua tướng` (mỗi task mới = 1 kĩ năng mới).
3. Bấm **Học** → chuyển sang app đích (TFT/game) làm thao tác như bình thường → bấm **Dừng học (F9)**.
4. Bấm **Phân tích** (LLM) → flow được phân tích như bản gốc **và tự lưu thành kĩ năng** cho app TFT tại:
   `C:\Dev\tft\data\skills\<slug>\flow.json` + `meta.json` (+ `learn.json` thô).
   Ví dụ "mua tướng" → `data/skills/mua-tuong/`.
5. Các bước còn lại giữ **i xì bản gốc**: **Khám phá** (replay + chụp ảnh chỗ cần mắt) → **Phân tích** (phân tích ảnh, cập nhật lại kĩ năng) → gõ lệnh mới trong textbox → **Thực hiện lệnh**. F9 = dừng khẩn cấp.

Xem kĩ năng đã học trong app TFT:
```powershell
dotnet run --project TftAdvisor.Cli -- skill list
dotnet run --project TftAdvisor.Cli -- skill show mua-tuong
```

## 2. Thay đổi so với bản gốc `brain_eye_hand`

- `Models.cs`: `LearnSession.SkillName`; `FlowData.SkillName`, `FlowData.SkillSlug`.
- `DataStore.cs`: `AppPaths.FindTftRoot()` (tìm `TftAdvisor.slnx`/`data/kb`, override env `TFT_ROOT`), `AppPaths.SkillsDir = <tft>\data\skills`; `SkillStore.Slugify` (bỏ dấu tiếng Việt, `mua tướng` → `mua-tuong`); `SkillStore.SaveSkill(flow, session)` ghi `flow.json`, `meta.json`, `learn.json`.
- `MainForm.cs`: textbox đổi nhãn **"Kĩ năng / lệnh mới:"**, luôn gõ được khi không bận/không ghi; bấm **Học** lấy textbox làm tên kĩ năng (`_pendingSkillName`), không xoá textbox khi reset; dừng học gán `session.SkillName`; log `hand.skill.learn.start`; sau Phân tích lưu kĩ năng + log `hand.skill.saved`, in đường dẫn; Phân tích ảnh cập nhật lại kĩ năng.
- `FlowAnalyzer.cs`: `BuildFlowFromSession` điền `SkillName/SkillSlug`; sau lưu flow gọi `SkillStore.SaveSkill(flow, session)`.
- `OpenRouterClient.cs`: nếu thiếu `OPENROUTER_VISION_MODEL` thì fallback `OPENROUTER_MODEL` → `deepseek/deepseek-v4.1-flash-1214` (máy anh ViAn key nằm ở env `OPENROUTER_API_KEY`, model env chưa set).
- Test bổ sung `TestSkillStore` (slugify, ghi `flow.json`/`meta.json`, meta có slug + steps): `RESULT passed=86 failed=0`.
- Build Debug + Release: 0 warning, 0 error.

## 3. Ghi chú bảo mật / dữ liệu

- Kĩ năng runtime nằm ở `data/skills/` (đã gitignore) — có thể chứa thao tác/text đã gõ; không commit.
- Log LearnReplay: `%LOCALAPPDATA%\brain_eye_hand\logs\flow.jsonl` (500 dòng cuối); dữ liệu học/flow/explore: `%LOCALAPPDATA%\brain_eye_hand\`.
- Không log API key; `OPENROUTER_API_KEY` chỉ SET/EMPTY.
