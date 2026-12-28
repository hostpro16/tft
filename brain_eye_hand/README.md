# brain_eye_hand

Hệ thống điều khiển game theo kiến trúc **Não – Mắt – Tay (Brain – Eye – Hand)** trên Windows.

| Thư mục | Vai trò | Trạng thái |
|---|---|---|
| [`brain/`](brain/AGENTS.md) | Tầng quyết định: nhận Observation JSON từ eye, hỏi **Jev (decision model) qua OpenRouter Decisions API**, map câu trả lời typed → tool call cho hand | 🚧 Chưa code (đã chốt hướng) |
| [`eye/`](eye/AGENTS.md) | Tầng nhìn: chụp màn hình, nhận diện local → JSON; cung cấp `look` crop ảnh on-demand cho brain/LLM | 🚧 Chưa code |
| [`hand/`](hand/AGENTS.md) | Tầng tay: MCP server, bơm chuột/phím, calibration, an toàn | 🚧 Chưa code |

**Luồng xương sống:** `Game → eye (CV local) → Observation JSON → brain dựng state + câu hỏi typed → Jev qua OpenRouter (/api/v1/decisions: Choice/Noul/Score/Box) → answers + probabilities/confidence → validate/map → hand (MCP + Win32) → Game`; sau hành động eye quét lại để kiểm chứng. Ảnh chỉ gửi kèm state **on-demand** qua `eye.look(region)` khi nhận diện local không đủ chắc.

> **Lưu ý:** Jev là **decision model** (System One), không phải chat model — không trả text tự do, không trò chuyện, không tool-call kiểu chat. Xem [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#5-hợp-đồng-jev-qua-openrouter-decisions-api).

Tài liệu gốc (living documents — phát hiện mới phải cập nhật ngay):

- [`AGENTS.md`](AGENTS.md) — chỉ mục + luật cho agent & lập trình viên
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — kiến trúc tổng thể, hợp đồng toạ độ & hợp đồng Jev
- [`docs/FLOW.md`](docs/FLOW.md) — luồng xương sống và các luồng chính
- [`docs/LOGGING.md`](docs/LOGGING.md) — **hệ thống log bắt buộc** (JSONL, mọi bước flow, 500 dòng cuối)
- [`docs/GOTCHA.md`](docs/GOTCHA.md) — các bẫy đã biết
- [`.env.example`](.env.example) — mẫu cấu hình OpenRouter/Jev (copy → `.env`, không commit)

> Giai đoạn đầu chỉ làm `eye` và `hand` để test thao tác đơn giản trước; `brain` tích hợp Jev/OpenRouter sau khi có nền ổn định.

## App thử nghiệm đã tạo

- [`hand/apps/LearnReplay`](hand/apps/LearnReplay/README.md) — WinForms .NET Framework 4.8: **Học → Phân tích log → Khám phá (replay + chụp ảnh chỗ cần mắt) → Phân tích ảnh → textbox lệnh mới → Thực hiện lệnh**; log JSONL 500 dòng cuối; test tại [`tests/LearnReplay.Tests`](tests/LearnReplay.Tests/Program.cs).
