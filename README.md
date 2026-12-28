# TFT Quân Sư 🎮 (C# .NET 11 — quân sư thuần logic)

Tool **quân sư** cho Teamfight Tactics (Set 19) trên Windows, viết bằng **C# / WinForms (.NET 11)**: bấm **F8 Phân tích** / **F9 Soi lobby** → app chụp **1 ảnh** màn hình game tại thời điểm quan trọng → AI đọc trận (OpenRouter/OpenCode) → engine logic (`Advisor`) đối chiếu kho tri thức MetaTFT → hiển thị gợi ý trên overlay.

> App **không tự chơi, không gửi chuột/phím vào game khi đang quân sư, không ghi log bàn phím/chuột**. Chỉ lưu **ảnh thuần** vào `data/sessions/<trận>/`.
> Có kèm **hand mới (MCP + Jev)** là nền cho tự chơi sau này, tách riêng khỏi luồng quân sư.

## Build & chạy (C#)

Yêu cầu: Windows 10/11, **.NET SDK 11** (đã có `dotnet 11.0.101`), .NET Desktop Runtime (WinForms đi kèm SDK).

```powershell
dotnet build TftAdvisor.slnx
dotnet run --project TftAdvisor.App          # mở overlay quân sư
dotnet run --project TftAdvisor.Tests        # chạy test (core + hand + MCP + Jev)
```

Thao tác trong game:
1. **F5** Nạp tri thức MetaTFT (hoặc tự nạp lần đầu).
2. Tại **thời điểm quan trọng** (planning có shop+vàng+đồng hồ, màn augment, carousel, sau roll lớn) bấm **🎯 Phân tích (F8)**.
3. Mở bàn đối thủ → **👁 Soi lobby (F9)** nếu muốn cập nhật lobby.
4. **F6** Trận mới · **F7** ẩn/hiện overlay · nút **Dừng** huỷ chụp/đọc.

CLI:
```powershell
dotnet run --project TftAdvisor.Cli -- sync --force
dotnet run --project TftAdvisor.Cli -- setup-match "ghi chú"
dotnet run --project TftAdvisor.Cli -- history list
```

MCP hand server (cho LLM/agent gọi tool click/drag/press_key/jev_decide…):
```powershell
dotnet run --project TftHand.Mcp --            # stdio JSON-RPC
dotnet run --project TftHand.Mcp -- --dry      # dry-run, không gửi input
```

## Tiết kiệm token

- Không polling nền — chỉ gọi vision đúng lúc anh bấm F8/F9.
- Bấm F8 khi ảnh **giống hệt lần trước** (SHA1 trùng) → dùng lại kết quả, **không gọi vision**.
- Không tự soi lobby nhiều ảnh nữa (F9 thủ công từng đối thủ).
- Không gọi narrative LLM — lời khuyên 100% từ engine logic.
- `max_tokens` vision = **800**; KB/playbook đọc local.

## Cấu trúc

```
TftAdvisor.slnx
TftAdvisor.Core/     logic: Kb, Timeline, Advisor, Prompts, Vision, MetaSync, History, Hand, Brain(Jev), McpServer
TftAdvisor.App/      WinForms overlay (TftQuanSu.exe): capture, hotkeys, F8/F9, render advice
TftAdvisor.Cli/      CLI: sync / setup-match / history
TftHand.Mcp/         MCP stdio server (tft-hand-mcp)
TftAdvisor.Tests/    test console không cần NuGet
data/kb/             kho tri thức MetaTFT (JSON)
data/logs/           app.log + hand-flow.jsonl
docs/                living docs
```

## Tài liệu

- [docs/CSHARP.md](docs/CSHARP.md) — chi tiết migrate C#, project, lệnh build/test, MCP config
- [docs/HAND.md](docs/HAND.md) — hand mới: toạ độ (u,v) client-area, guard, gesture/profile, log JSONL 500 dòng, MCP tools, Jev Decisions API
- [AGENTS.md](AGENTS.md) — chỉ mục dự án + quy ước agent
- [docs/DECISIONS.md](docs/DECISIONS.md) — quyết định đã chốt
- [docs/DEBUG.md](docs/DEBUG.md), [docs/GOTCHA.md](docs/GOTCHA.md) — debug & bẫy đã gặp
