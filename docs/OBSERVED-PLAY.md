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

### Ván #4 — Thao tác ở các mốc đánh quái (PvE)

| Vòng PvE | Input ghi được | Thao tác chính |
|---|---|---|
| 1-1 (đi chợ) | 0 | Recorder bắt đầu ghi từ 1-2 (game vừa load) |
| 1-2 | 7 | 3 kéo xếp lại tướng trên sân, 3 click sân, 1 khác — không mua/bán |
| 1-3 | 15 | Mua 3 tướng (shop), đặt 1 bench→sân, 3 lần đổi vị trí trên sân, cầm/lắp đồ (máu 100, vàng 2→0) |
| 1-4 | 7 | 2 lần đổi vị trí + click item rồi click tướng (board:8/board:15) để lắp đồ (Nước Mắt Nữ Thần, Giáp Lưới, Đai Khổng Lồ) |
| 2-7 | 6 | Chỉ dàn đội: 3 lần đổi vị trí trên sân, 1 kéo bench, 1 click sân; KHÔNG tiêu vàng (vàng 27→31) |
| 3-7 | 22 | Lắp 4 món đồ (3 món vào board:12) rồi **bấm Mua XP 7 nhát liên tiếp lúc 21:20:13–15Z (~28 vàng)** ngay sau combat PvE để lên 8 sớm ở 4-1; ~47 input/phút |
| 4-7 | 18 | Mua 1 tướng, lắp 1 đồ cho carry góc sau (item→board:13), 1 kéo bench, 9 click sân; KHÔNG XP/roll — giữ tiền (vàng 23→26) |
| 5-7 (đầu 6-x) | 24 trong 35s + 43 cuối (vision mất kết nối) | Equip 3–4 món cho carry (board:13, board:4), mua 2 tướng, bán 1 (bench:3→shop:1), 1 roll; sau đó là 6-1/6-2: dốc vàng roll tìm 2★ 4-cost sau khi nhà Cổ Điển kia bị loại, dọn bench/bán tướng rác, dồn vị trí |

**Nhận xét nhanh:** PvE là "nhịp làm việc" chứ không nghỉ — 1-2→1-4 mua tướng/xếp board/lắp đồ; 2-7 chỉ reposition; **3-7 là cú đẩy tempo (Mua XP 7 nhát sau quái → lv8 @ 4-1)**; 4-7 chỉ nhặt/lắp đồ thưởng + giữ tiền; 5-7→6-x dốc tiền roll sau khi nhà tranh bị loại. Mật độ: 3-7 ≈ 47 input/phút, 4-7 ≈ 26/phút — cao hơn hẳn nhịp PvP cùng giai đoạn (3-1 ≈ 6.5/phút, 5-2 ≈ 3.9/phút).

**Tool fix kèm theo:** `classifyInputPoint()` chỉ tính thẻ augment khi `screenType === "augment_choice"` (trước đó click/kéo giữa bàn bị đếm nhầm thành `augment:*`) → lắp đồ 36→42 lần, vùng click chuẩn hơn; test 125/125 pass.

## Ván #5 — Học chơi HẠNG 6 (Cổ Điển · Jhin, 2026-12-27)

- Session `g1798399136949` · ~29 phút · 260 ảnh · 59 snapshot · 180 click · 132 kéo · 0 phím · **hạng 6** (loại ~5-4).
- **Encounter đầu trận:** **Janna – Cheaper Levels** ("Janna giảm chi phí của mỗi cấp độ đi 2 XP.") — xác nhận thực tế: lvl 2 `0/2`, lvl 3 `0/4` (lvl 3→4 giảm từ 6 còn 4 XP). Xem `docs/TIMELINE.md` mục 5 + `docs/DATA.md` mục 5b.
- **Kinh tế/tempo:** giữ máu rất tốt stage 2–3 (100→84 máu tới 4-1, đúng kế hoạch không roll sớm); lv7 @4-2, lv8 @4-5; 18 lần mua XP (~72 vàng), 17 lần roll (~34 vàng). Không có lõi kinh tế mạnh kiểu Bừa Bộn/Kỷ Nguyên như Ván #4; augment 2-1 (Phân Nhánh / Xây Dựng Đội Hình / Mã Gian Lận), 3-2 (Tụ Điện II / Hình Nhân Hiến Tế / Ăn Trộm–Piñata).
- **Contest 3 nhà:** ngoài mình còn **morzen** (lên 9 nhờ augment kinh tế chuẩn) và **VIT SETBUKO** (lên 2★ Jhin + Thresh) cùng chơi Cổ Điển/Jhin → pool 4-cost bị chia 3. Dốc vàng lên 8 @4-5 (40→8→1 vàng) xoay 17 lần vẫn không ra Jhin; không còn tiền nâng cấp board.
- **Diễn biến máu:** 84 máu tới 4-1 → 74 @4-2 → 62 @4-5 → 52 → 36 @4-7 → 22 @5-2 → 7 @5-2 (thua morzen lv9 mất 29 máu) → loại ~5-4, hạng 6 (lúc đó VIT 69, Hi Im 47, mình 22, Gottmann 21, morzen 19).
- **Đồ:** chỉ ghép 1 lần, lắp 23 lần; nhiều mảnh lẻ tồn bench qua stage 4 (BF, Tear, Rod, Bow, Belt, Cloak, Vest) — thiếu món damage chuẩn cho carry; đồ tank/chống chịu đắp tương đối nhiều.
- **Bài học chính:**
  1. **3-way contest → bỏ kế hoạch 4-cost 2★ ngay từ 3-2/4-1**, pivot sang hướng ít tranh dùng chung đồ AD (Trickshot Draven/Kai'Sa 53.4%, Juggernaut Ashe 53.9%, Gu Feng Xayah 50.2%) hoặc chốt carry Mel/Vladimir trong khung Cổ Điển. Không dốc vàng đuổi Jhin/Thresh khi 2 nhà khác cùng hướng (khác Ván #4 chỉ 1 nhà contest máu thấp).
  2. **Không lên 8 khi chỉ có ~40 vàng**: lên 8 @4-5 ngốn gần hết vàng → board yếu dần, mất 12–16 máu/vòng. Chỉ lên 8 khi còn ≥30–40 vàng roll (hoặc có augment kinh tế); nếu máu 30–40 thì roll chốt board đủ mạnh giữ top 4.
  3. **Ghép đồ sớm**: ưu tiên 1–2 món tank cho frontline 2★ + món damage chuẩn cho carry; đừng để 6–8 mảnh lẻ tồn bench qua stage 4.
- **Vision noise (vẫn còn):** `analyze-learn` ghi comp là "Jazz · Bard" gần như cả trận, board/2★ = 0, round 4-7 lệch — số liệu máu/cấp/click dùng được, còn comp/board phải đối chiếu ảnh shot.
