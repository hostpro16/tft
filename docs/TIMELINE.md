# TIMELINE — Dòng thời gian một ván TFT (Set 19) ★ GỐC CỦA MỌI QUYẾT ĐỊNH

> **Đây là tài liệu gốc.** Game TFT lặp lại theo vòng cố định nên ta tính được ở giây/phút thứ bao nhiêu thì việc gì xảy ra.
> Nguồn: bảng luật Set 19 của MetaTFT (`data/kb/tables.json` → `stages`, `augmentRounds`, `carouselRounds`, `augmentTierDistribution`, `overtimeStats`, `passiveIncome`), patch notes Riot (10.2, 11.9, 18.4, 18.6), đo lường cộng đồng (tftsense.gg), hướng dẫn Set 19 (noxutft.com/guide).
> Quy ước độ tin cậy: **[A]** = lấy từ data game, [B] = patch notes/đo lường, [C] = ước tính/cần đo lại trong game thật.

## 1. Bản đồ vòng Set 19 (chính xác — từ `stages` trong tables) [A]

| Vòng | Loại | Ghi chú |
|---|---|---|
| 1-1 | encounter (PvE) | Vòng mở đầu, không mất máu người chơi |
| 1-2, 1-3, 1-4 | intro1/2/3 (PvE) | Đánh quái nhỏ lấy vàng/đồ; **Set 19 KHÔNG có carousel ở stage 1** |
| 2-1 | **augment** ★ | Augment #1 |
| 2-2, 2-3 | combat (PvP) | |
| 2-4 | **carousel** | Carousel đầu tiên của trận |
| 2-5, 2-6 | combat | |
| 2-7 | krugs (PvE) | Vòng quái cho đồ/vàng |
| 3-1 | combat | |
| 3-2 | **augment** ★ | Augment #2 |
| 3-3 | combat | |
| 3-4 | carousel | |
| 3-5, 3-6 | combat | |
| 3-7 | wolves (PvE) | |
| 4-1 | combat | |
| 4-2 | **augment** ★ | Augment #3 |
| 4-3 | combat | |
| 4-4 | carousel | |
| 4-5, 4-6 | combat | |
| 4-7 | raptors (PvE) | |
| 5-1..5-3 | combat | |
| 5-4 | carousel | |
| 5-5, 5-6 | combat | |
| 5-7 | boss_stage5 (PvE) | |
| 6-x, 7-x, 8-x | như trên | x-4 carousel, x-7 boss (PvE), còn lại combat |

- `augmentRounds` = `["2-1", "3-2", "4-2"]` [A]
- `carouselRounds` = `["2-4", "3-4", "4-4", "5-4", "6-4", "7-4", "8-4"]` [A]
- Từ stage 2 trở đi: **7 vòng/stage**, lặp y hệt: x-1..x-3 PvP → x-4 carousel → x-5..x-6 PvP → x-7 PvE.
- Thứ tự round index của Riot: 1-1 = 1, 1-4 = 4, 2-1 = 5, 2-7 = 11, 3-1 = 12 … công thức: `index = 4 + (stage-2)*7 + round` (với stage ≥ 2).

## 2. Đồng hồ trong một vòng (giây) [B/C]

### Vòng PvP thường (combat)
| Mốc | Thời lượng | Nguồn / độ tin cậy |
|---|---|---|
| t = 0s | Vào Planning: nhận vàng, shop mới, đồng hồ bắt đầu | [B] |
| t = 0 → 30s | **Planning 30 giây** (mua, roll, lên cấp, xếp, scout) | [B] wiki + guide "Four questions, thirty seconds" |
| t ≈ 30 → 31s | Combat Arrival (chuyển vào trận) | [B] 18.4 cắt 1s so với trước; giá trị gốc ước 1–2s [C] |
| t ≈ 31 → 61s | Combat tối đa 30s; nếu chưa phân thắng bại → **overtime**: mỗi giây +10% AS và +10% sát thương cuối, -10% hồi máu/giáp (bảng `overtimeStats`, ramp tới 30s) | [A] cho overtime, [B] cho mốc 30s |
| t ≈ 61 → 62s | Combat Departure + trả kết quả → vòng sau | [B/C] |
| **Tổng** | **~62 giây/vòng** (trung vị đo 110.328 trận Set 18, trước 18.4); sau 18.4 nhanh hơn ~2s/trận đánh (~1 phút/trận) | [B] tftsense.gg |

### Vòng PvE (1-x, x-7)
| Mốc | Thời lượng | Nguồn |
|---|---|---|
| Planning | **20s** (thay vì 30s) | [B] patch 10.2 |
| PvE arrival | ~4s (giá trị 2021) | [C] patch 11.9 |
| Combat | tới ~30s + overtime | [A/B] |

### Stage 1 (vòng ngắn)
- 1-2 planning ~6s, 1-3 planning ~15s (giá trị 2021, có thể đã đổi) [C]. Vì rất ngắn: **không suy nghĩ nhiều ở stage 1**, mua tướng, xếp mạnh nhất, ghép đồ.
- 1-1 là encounter/intro, không mất máu.

### Vòng carousel (x-4, bắt đầu 2-4)
| Mốc | Thời lượng | Nguồn |
|---|---|---|
| Planning trước carousel | 30s | [B] |
| Cổng chờ thả người | ~10–11s (11.9: 13→11s; 18.6 có giảm nhẹ) | [C] |
| Thời gian chọn | ~6–8s + 3s cho lượt cuối (11.9: 10→8s, tất cả carousel 8→6s) | [C] |
| Tổng vòng carousel | ~50–55s | [C] |

### Vòng augment (2-1, 3-2, 4-2)
- Augment hiện ngay đầu Planning (30s); chọn 1 trong 3. NoxuTFT gọi đây là "20 giây có đòn bẩy cao nhất trận" → đồng hồ chọn thực tế cần đo lại [C].
- Rarity pattern được quyết định từ đầu trận (bảng `augmentTierDistribution`) [A]:
  - Gold→Gold→Gold: 20.2%
  - Gold→Silver→Gold: 16.5%
  - Silver→Gold→Gold: 11.0%; Gold→Gold→Prismatic: 11.0%; Gold→Prismatic→Gold: 9.2%
  - Prismatic→Gold→Gold: 1.8%; Prismatic→Prismatic→Prismatic: 0.9% …
  - Hệ quả: **augment #1 là Prismatic / vàng mạnh → chốt hướng ngay**; Silver → linh hoạt, đợi 3-2/4-2.

## 3. Mốc thời gian tuyệt đối trong trận (ước tính, ~60s/vòng sau 18.4) [C]

| Vòng | Round index | Giờ ước tính (mm:ss) | Việc gì xảy ra |
|---|---|---|---|
| 1-1 | 1 | 0:00 | Bắt đầu, chọn/đánh quái mở đầu |
| 1-4 | 4 | ~3:00 | Hết stage 1, đồ đầu tiên |
| **2-1** | 5 | **~4:00** | ★★★ **AUGMENT #1** |
| 2-4 | 8 | ~7:00 | Carousel #1 |
| 3-1 | 12 | ~11:00 | Vào stage 3, thường đã/ sắp 50 vàng |
| **3-2** | 13 | **~12:00** | ★★★ **AUGMENT #2** (lvl 6) |
| 3-4 | 15 | ~14:00 | Carousel #2 |
| **4-1** | 19 | **~18:00** | ★★★ **QUYẾT ĐỊNH LỚN**: lvl 7/8 + roll |
| **4-2** | 20 | **~19:00** | ★★★ **AUGMENT #3** |
| 4-4 | 22 | ~21:00 | Carousel #3 |
| 5-1 | 26 | ~25:00 | ★★ lvl 8 roll tìm 4-cost |
| 6-1 | 33 | ~32:00 | ★★ lvl 9 / 2-star 4-cost |
| Kết thúc | ~37 | **~37:36** | Trung vị 37.6 phút, vòng cuối trung vị 37 |

> Ghi chú: đây là ước tính trung bình; combat ngắn/dài làm lệch vài giây mỗi vòng. Tool sẽ **đối chiếu đồng hồ trên ảnh chụp** (nếu đọc được) để chốt thời gian còn lại thực tế.

## 4. ★★★ CÁC MỐC QUYẾT ĐỊNH (đánh dấu theo tầm quan trọng)

| Mốc | Giờ ~ | Mức | Vì sao quan trọng | Tool phải trả lời gì |
|---|---|---|---|---|
| **2-1 — Augment #1** | ~4:00 | ★★★ **CẢ TRẬN** | Không thể hoàn tác; định hình cả trận (econ / tempo / trait / hướng carry). Rarity cho biết nên chốt sớm hay linh hoạt | Chọn 1 trong 3: **hợp với tướng + đồ đang có**, theo rarity (Silver → ưu tiên tổng quát; Prismatic → chốt hướng), chốt **khung sơ bộ** + 2 phương án dự phòng |
| **3-2 — Augment #2** | ~12:00 | ★★★ | Augment cuối còn đủ sớm để đổi hướng; nên chốt đội hình; lvl 6 | Chốt hướng, chọn augment "commit", kiểm tra contest với lobby |
| **4-1** | ~18:00 | ★★★ | Stage quyết định: lên lvl 7/8 và roll tìm carry (hoặc reroll 3-sao ở lvl thấp); hết vàng là hết cơ hội | Nên lên cấp hay roll? Roll bao nhiêu? Giữ bao nhiêu? Tướng cần tìm |
| **4-2 — Augment #3** | ~19:00 | ★★★ | Power spike ngay lập tức; augment kinh tế gần như vô dụng | Chọn augment mạnh nhất ngay cho board hiện tại |
| 2-4 Carousel #1 | ~7:00 | ★★☆ | Chọn đồ/tướng định hướng carry | Ưu tiên món đồ nào cho carry nào |
| 3-4, 4-4, 5-4 Carousel | ~14:00, 21:00, 28:00 | ★★☆ | Đồ cho carry / emblem | Món ưu tiên |
| x-7 PvE | ~10:00, 17:00, 24:00 … | ★★☆ | Vòng miễn phí (20s planning), loot đồ/vàng; nên chỉnh board trước đó | Dùng đồ gì, bán/mua gì trước vòng |
| 5-1 / 5-5 / 6-1 | ~25:00 / ~29:00 / ~32:00 | ★★☆ | Lvl 8 roll 4-cost; lvl 9 hoặc 2-sao 4-cost | Roll hay lên 9 |
| Scout trước khi chốt | sau 2-1, trước 3-2, trước 4-1/4-2, trước 5-1 | ★★★ | Tránh trùng đội hình / hết pool | "Lobby đang chơi gì, còn comp nào mở?" |
| 1-1..1-4 | 0:00–3:00 | ★☆☆ | Không mất máu; lấy tướng, ghép đồ, chơi board mạnh nhất | Mua gì, ghép đồ gì |

## 5. Bảng chuẩn lên cấp / kinh tế (từ tables.json) [A]

- Vàng thụ động mỗi vòng theo round index: [0→0, 2→2, 4→3, 5→4, 6+→5] (`passiveIncome`).
- Lãi: 1 vàng / 10 vàng giữ (tối đa 5 ở 50 vàng).
- Chuỗi: 2–3 thắng/thua +1; 4–5 +2? (bảng `winStreakIncome`: 1→0, 2→1, 4→1, 6→3 … kiểm tra trực tiếp `tables.json` khi code).
- Tỉ lệ shop theo cấp: xem `shopOdds` trong `tables.json` (4-cost: lvl 7 = 10%, lvl 8 = 30%).
- XP theo cấp: `expPerLevel` trong `tables.json` (lên cấp tốn 4 vàng mua 4 XP).
- **Encounter Janna "Cheaper Levels"** (Set 19, banner đầu trận: "Janna giảm chi phí của mỗi cấp độ đi 2 XP."): mỗi cấp giảm 2 XP, sàn tối thiểu 2 XP. Mốc chuẩn: 2→3 = 2 (sàn), 3→4 = 4 (thay vì 6), 4→5 = 8 (10), 5→6 = 18 (20), 6→7 = 34 (36), 7→8 = 58 (60), 8→9 = 66 (68), 9→10 = 66 (68). Quan sát Ván #5: lvl 2 hiện `0/2`, lvl 3 hiện `0/4`. → lên cấp sớm hơn ~2 XP/cấp (tiết kiệm ~14 vàng tới lvl 9). Tool hiện chưa đọc encounter này; nếu cần, thêm `encounter` vào snapshot/vision.
- **Encounter Teemo "Reroll Subscription"** (Set 19, banner đầu trận: "Teemo grants you free Shop rerolls every stage."): đầu mỗi stage nhận **reroll shop miễn phí** theo công thức **Stage + 2** (stage 2 = 4, stage 3 = 5, stage 4 = 6, stage 5 = 7, stage 6 = 8, stage 7 = 9); reroll chưa dùng **dồn sang stage sau**; tổng tới hết stage 5 = 22 reroll (~44 vàng), tới hết stage 6 = 30 reroll (~60 vàng). Nên để dành reroll cho mốc lên cấp (lvl 6 tìm 2-cost, lvl 7 tìm 3-cost, lvl 8 tìm 4-cost) thay vì spam sớm.
- Mốc lên cấp tham chiếu (chuẩn, có thể lệch theo comp `levelling`: lvl 5 / lvl 6 / lvl 7 / Fast 8 / Fast 9): 2-1 lvl 4 · 2-5 lvl 5 · 3-2 lvl 6 · 4-1 lvl 7 · 4-5/5-1 lvl 8 · 5-5/6-1 lvl 9.

## 6. Nhật ký hiệu chỉnh thời gian thật (cần đo trong game)

| Ngày | Mốc đo | Giá trị | Ghi chú |
|---|---|---|---|
| — | chưa đo | — | Lần chơi tới: bấm chụp ở 2-1, 3-2, 4-2 ghi lại đồng hồ còn lại trên màn hình |

> ⚠️ **CẦN ANH VIAN QUYẾT ĐỊNH:** có muốn tool ghi lại timestamp mỗi lần bấm (và đồng hồ đọc được trên ảnh) vào `data/sessions/` để tự hiệu chỉnh bảng giây/phút này không? (mặc định: có)
