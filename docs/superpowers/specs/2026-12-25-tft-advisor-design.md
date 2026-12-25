# Thiết kế: TFT Quân Sư (2026-12-25)

## Ý định

Tool quân sư cho anh ViAn chơi TFT: không tự chơi, chỉ đọc màn hình và tư vấn bước tiếp theo, dựa trên kho tri thức chuẩn từ MetaTFT (filter: Ranked · patch mới nhất · Last 3 Days · Diamond+ · Top 4 Rate · bỏ Situational).

## Mục tiêu

1. Trước trận: bấm **Nạp tri thức** → khảo sát lại MetaTFT, báo có gì mới, hiện **READY**.
2. Trong trận (thường bấm đầu trận, hoặc lúc cần): bấm **Phân tích** → app tự:
   - chụp màn hình,
   - đọc đang ở vòng nào + trạng thái (vàng, cấp, máu, shop, board, augment…),
   - biết khoảng vòng này cần lưu ý gì (timeline giây/phút là gốc),
   - tự quyết có cần soi nhà khác không; nếu cần → tự chụp các bàn đối thủ trong lúc anh ViAn bấm qua (không inject input),
   - phân tích rồi đưa lời khuyên: tempo, khung đội, augment (đặc biệt 2-1 = quyết định cả trận), tránh trùng lobby, chốt đội hình cuối.
3. Nguồn suy nghĩ: **OpenCode local** (model free đa phương thức), không dùng API key.

## Không làm (non-goals)

- Không tự click/bấm phím trong game (tránh ToS/ban).
- Không dùng API key riêng / không upload dữ liệu ra ngoài OpenCode local.
- Không đảm bảo đúng 100% khi ảnh mờ/không phải màn hình TFT — có cảnh báo.

## Ràng buộc

- Windows, Node 24, Electron 45, OpenCode CLI v2.6.7.
- MetaTFT là SPA → dùng API JSON công khai (xem `docs/DATA.md`).
- Quyết định quan trọng chưa có câu trả lời → ghi vào `docs/DECISIONS.md` (⚠️) kèm mặc định tạm.

## Các phần & quyết định đã chốt

- `scripts/sync-meta.mjs` → `data/kb/*.json`.
- `src/timeline.mjs` ← `tables.json` (Set 19 stages/augment/carousel/overtime).
- `src/advisor.mjs` (hàm thuần) ← FLOW.md.
- `src/opencode.mjs` + `src/vision.mjs` + `src/prompts.mjs` ← OpenCode đọc ảnh/scout/viết lời khuyên.
- `src/main.mjs` Electron: hotkey F5/F8/F9/F6/F7, chụp màn hình, ẩn overlay khi chụp, auto-scout, sync, IPC.
- Overlay tiếng Việt: `src/renderer/*`.
- Test: `test/*.test.mjs` (node:test).

## Còn để mở (xem DECISIONS.md)

- Auto-click qua bàn đối thủ (inject input) — mặc định không.
- Đổi model OpenCode, hotkey, lưu/xoá ảnh, filter rank/server.
- Hiệu chỉnh bảng giây/phút bằng đo thực tế (nhật ký `TIMELINE.md` mục 6).
