# Quan sát anh ViAn chơi Ván #3 (2026-12-25) — học theo

- **Kết quả:** hạng 8, kết thúc ở **5-1**, −44 LP, Vàng II. Stage 3-3 → 5-1 kéo dài ~12 phút, em chỉ chụp ảnh (PrintWindow TFT) không bấm gì.
- **Comp:** Trickshot · Draven · Kai'Sa (lvl 7, Easy) — Avg Place 4.24 · Pick Rate 0.49 · Win Rate 16.8% · Top 4 53.8%.
- **Hướng dẫn comp (anh gửi):**
  - 3★ targets: Draven, Kai'Sa, Braum, Swain (KB cũng có stars: Draven, Kai'Sa, Braum, Swain, Renekton).
  - Draven: Infinity Edge, Spear of Shojin, Striker's Flail.
  - Kai'Sa: Guinsoo's Rageblade (Cuồng Đao Guinsoo), IllBeats Emblem, Kraken's Fury.
  - Braum: Crownguard, Gargoyle Stoneplate, Spirit Visage.
  - Swain: Gargoyle Stoneplate, Protector's Vow, Warmog's Armor.
  - Thêm: Vayne, Illaoi, Olaf.
- **Diễn biến (screenshot):**
  - 3-3: lv7, 46-48 vàng, 60 HP, board 7 — Hát Chính 2 / Heartsteel / True Damage 2.
  - 3-4 (đấu trường chung): 50 HP → mất máu dần.
  - 3-5: 56 vàng → 39 vàng (roll), chưa nâng cấp.
  - 3-6: 38 HP, 41 vàng, bán tướng lẻ; 3-7: 28 HP, roll lvl 7 lên 2★ (Draven 2★ có đồ, Kai'Sa cầm Cung Gỗ).
  - 4-1: 28 HP, 40 vàng → roll xuống 34.
  - 4-2: augment "You Spin Me Round (Like An Axe)" (chọn thay vì Thép Mạ Vàng / Arcane Viktor-y / Hào Quang Nhân Vật Chính); roll cạn 40 → 7 → 0 vàng.
  - 4-4 (đấu trường chung), 4-5: 18 HP; 4-6: 18 HP, 1 vàng; 5-1: 4 HP, thua combat → hạng 8.
- **Bài học cụ thể:**
  1. **Roll lvl 7 tìm 2★ khi máu thấp** (không chờ 50 vàng) — đúng hướng đã sửa trong `autoplay-plan.mjs` (reroll floor 10/16/20 vàng).
  2. **Đi chợ/chọn đồ ưu tiên mảnh ghép cho món kế tiếp của carry**: Cuồng Đao Guinsoo = Cung Gỗ + Gậy Quá Khổ; Spear of Shojin = B.F. Sword + Tear. (Auto hiện chưa ưu tiên component theo build — TODO.)
  3. **Vị trí:** tank (Braum, Swain, Illaoi, Olaf) hàng trên cùng giữa; carry tầm xa (Draven, Kai'Sa, Vayne) góc sau trái/phải — khớp role-based placement mới (FRONT_SLOTS 10/9/11, BACK_SLOTS góc 12/13).
  4. **Bàn ghép đồ:** vision chính trả items [] nhưng crop-read đã đọc đúng: Áo Choàng Bạc, Giáp Lưới, Gậy Quá Khổ, Đai Khổng Lồ (Ván #3).
  5. **Quản lý bench:** giữ nhiều bản sao cho 3★; khi bench đầy phải bán tướng rác (auto chưa có sell — TODO).
  6. **Tempo:** từ 3-4 mất máu nhanh (50→38→28→18→4); nên ổn định 2★ + ghép đồ sớm hơn, không để roll cạn vàng mà board không lên sao.

## Ván #4 — Học chơi HẠNG 1 (Cổ Điển · Jhin, 2026-12-25)

- Session `g1798232434105` · 37 phút · 422 ảnh · 280 snapshot · 267 click · 229 kéo · 9 phím · kết thúc ở 6-2 còn 24 máu (vision ghi nhầm 5-7), **hạng 1**.
- **Đầu game:** lấy lõi Vàng **Bừa Bộn** (Cluttered Mind) — lấp đầy hàng chờ 9/9 trước cuối player combat để **+3 XP mỗi vòng** (fast 8 miễn phí); shop ra tướng **Cổ Điển** → chốt hướng **Cổ Điển** ngay, không pivot.
- **Tempo:** lv2@1-3 · lv3@1-4 · lv4@2-1 · lv5@2-4 · lv6@3-2 · lv7@3-6 · **lv8@4-1** · **lv9@5-5**; ~25 click mua XP (~100 vàng), 13 click xoay bài (~26 vàng).
- **Kinh tế/HP:** tích 56 vàng ở 4-1 → dốc roll xuống 6; chấp nhận 100→52 máu trong stage 3; giữ 52 máu suốt 4-1→5-2; 5-5 lên 9 roll hoàn thiện; kết 6-2 còn 24 máu.
- **Tranh tướng:** nhà khác chơi Cổ Điển cướp Thresh 2★ → cuối trận **giữ tiền**, đợi nhà đó máu thấp bị loại → Thresh trả lại pool/chợ → lúc đó mới xoay bài tìm tướng.
- **Đội hình cuối:** Cổ Điển 4–6 + Jazz 3 (Galio/Lucian/Bard/Smeech) + Encore 2 (Jhin/Lucian) + Hát Chính 2 (Thresh/Galio) + Pháp Sư 2 (Mel/Vladimir) + Vệ Sĩ 2 (Nasus/K'Sante). Đồ: Jhin = Infinity Edge + Last Whisper + Deathblade/Giant Slayer; Thresh = Gargoyle Stoneplate + Spirit Visage + Crownguard; Mel = Morellonomicon + Spear of Shojin + Void Staff; Vladimir = Blue Buff + Morellonomicon.
- **Playbook:** đã thêm comp `431004` Classical · Thresh vào `data/playbook/index.json` + `PLAYBOOK.md`.
- **Tool fixes:** `analyze-learn.mjs` import đúng + tự tính lại metrics; `toLayoutNorm()` quy đổi toạ độ window→layout (xpClicks 0→25); race `stopLearn` (learnMaybeShot/Snapshot) đã vá; `history.mjs result` tự finalizeMatch.

- **Sau khi nhà tranh bị loại (bổ sung từ anh ViAn):** tướng 4 vàng của họ (Thresh, Jhin…) trả lại pool → lúc đó xoay bài rất dễ lên 2★ 4-cost, hoàn thiện board và chốt trận.
