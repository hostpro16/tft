# Kế hoạch thi công: TFT Quân Sư (2026-12-25)

1. [x] Khảo sát MetaTFT API (comps_data/comps_stats/comp_details/comp_details.itemNames/comp_augment_tiers/augments_tiers/units/lookups/tables) → `docs/DATA.md`.
2. [x] Tìm & ghi bảng thời gian ván đấu (Set 19 stages, planning 30s/PvE 20s, combat 30s+overtime, carousel, augment 2-1/3-2/4-2, ước tính phút) → `docs/TIMELINE.md`, `src/timeline.mjs`.
3. [x] `scripts/sync-meta.mjs` → `data/kb/*.json`; sửa bẫy places 9 phần tử, early_options '&', builds thưa → unitItems.
4. [x] `src/kb.mjs` (load + tìm tên), `src/kbdiff.mjs` (báo cáo nạp tri thức).
5. [x] `src/advisor.mjs` theo FLOW.md: timeline → tempo → khung → augment → lobby → chốt đội + auto-scout decision.
6. [x] `src/opencode.mjs` (spawn stdin ignore, parse JSON lines, extractJson), `src/prompts.mjs`, `src/vision.mjs` (parseScreen, parseScout, narrate).
7. [x] `src/session.mjs`, `src/config.mjs`.
8. [x] `src/main.mjs` + `src/preload.cjs` + `src/renderer/*`: overlay, hotkey, chụp màn hình ẩn overlay, Nạp tri thức + READY, Phân tích, tự soi lobby, narrative.
9. [x] Test 33 test (`npm test`) + smoke Electron + smoke pipeline OpenCode.
10. [x] Docs: AGENTS.md index, ENVIRONMENT, TIMELINE, FLOW, DATA, DECISIONS, SCRIPTS, GOTCHA, spec, plan.
11. [ ] Chơi thật 1–2 trận: hiệu chỉnh đồng hồ (`TIMELINE.md` mục 6), kiểm tra độ chính xác đọc ảnh (shop/board/augment), chỉnh prompt nếu sai.
12. [ ] (Sau khi anh ViAn chốt) các mục ⚠️ trong DECISIONS.md.
