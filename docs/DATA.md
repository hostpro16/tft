# DATA — Nguồn tri thức MetaTFT & schema kho tri thức

Khảo sát ngày 2026-12-25. Website là SPA (React) nên **không cào HTML** — gọi thẳng API JSON công khai bên dưới (đã test bằng `fetch`, không cần auth).

## 1. Filter chuẩn (theo ảnh `1.png` của anh ViAn)

- Queue: **Ranked** → `queue=1100`
- Patch: **mới nhất** → không truyền `patch` (API mặc định current patch; xác nhận bằng `tft-stat-api/games?days=3` → patch `["19.2","b"]` = "19.2b" lúc khảo sát)
- Thời gian: **Last 3 Days** → `days=3`
- Rank: **Diamond+** → `rank=CHALLENGER,DIAMOND,GRANDMASTER,MASTER` (phải sort alphabet, join bằng dấu phẩy — đúng như web làm)
- Sort: **Top 4 Rate** (giảm dần)
- **Bỏ Situational** (xem luật ở mục 3)

> ⚠️ **CẦN ANH VIAN QUYẾT ĐỊNH:** có thêm filter server (`VN2`…) không? API `comps_stats` không nhận server (web cũng không gửi) → mặc định: global, không lọc server.

## 2. Endpoints

Base: `https://api-hc.metatft.com` (comps: `/tft-comps-api`, stats: `/tft-stat-api`), lookups: `https://data.metatft.com`.

| Mục đích | Endpoint | Ghi chú |
|---|---|---|
| Cluster hiện tại | `GET /tft-comps-api/latest_cluster_id` | `{cluster_id: 431, tft_set: "TFTSet19"}` |
| Metadata comp | `GET /tft-comps-api/comps_data?queue=1100` | `results.data.cluster_details[clusterId]` + `results.games[clusterId]` = `[{count, avg}]` (all-time/overall) |
| **Stats comp theo filter** | `GET /tft-comps-api/comps_stats?days=3&queue=1100&rank=CHALLENGER,DIAMOND,GRANDMASTER,MASTER&cluster_id=431` | `results[] = {cluster, places[8], count}` — `places[i]` = số lần về hạng i+1. `top4 = (p0+p1+p2+p3)/count`, `win = p0/count`, `avg = Σ(i+1)·p[i]/count` |
| Chi tiết comp | `GET /tft-comps-api/comp_details?comp=<clusterId>&cluster_id=431` | `results`: `levels` (mốc lên cấp), `rerolls`, `early_options` (bộ khung theo level 4/5/6/7!), `options`, `final_levels`, `positioning`, `augments`, `proComps` (title), `traits`, `unit_stats`, `builds` |
| Build đồ | `GET /tft-comps-api/comp_builds` | 5.6MB; đã có sẵn `builds` trong `comps_data` từng cluster → không cần gọi riêng |
| Augment tier theo comp | `GET /tft-comps-api/comp_augment_tiers?cluster_id=431&comp=<clusterId>` | `results[compId] = {augments:[{id, tier}], source_title, distance}` |
| Augment tier toàn cục | `GET /tft-stat-api/augments_tiers` | `content.content.tierList` = S/A/B/C/D + `content.content.tags` |
| Unit stats | `GET /tft-stat-api/units?queue=1100&days=3&rank=...` | `results[] = {unit, places[8]}` |
| Unit detail | `GET /tft-stat-api/unit_detail_overall?queue=...&unit=<apiName>` ; `.../unit_detail_items?...&unit=<apiName>` | theo cấp & số đồ; top items |
| Percentiles board strength | `GET /tft-stat-api/percentiles` | 89KB; board strength/damage theo round |
| Games/patch | `GET /tft-stat-api/games?days=3` | đếm game theo ngày/patch/rank/queue → tìm patch mới nhất |
| Lookup tướng/trait/đồ/augment | `GET https://data.metatft.com/lookups/TFTSet19_latest_en_us.json` | 1.3MB: `units[125]`, `traits[50]`, `items[159]`, `augments[373]`, `augmentTiers`, … (có bản locale khác, vd `vi_vn`?) |
| Bảng luật game | `GET https://data.metatft.com/lookups/latest_TFTSet19_tables.json` | `stages` (lịch vòng!), `augmentRounds`, `carouselRounds`, `augmentTierDistribution`, `overtimeStats`, `shopOdds`, `expPerLevel`, `passiveIncome`, `winStreakIncome`, `shopPool`, `lootTables` |

Lưu ý gọi API: gửi header `user-agent`, `origin: https://www.metatft.com`, `referer: https://www.metatft.com/`. Dữ liệu public, không cần key. Không spam — cache theo giờ (data đổi mỗi ~10 phút–1 giờ).

## 3. Luật "Situational" (bỏ comp situational như web)

Trích từ code web (`main-C7guarc1.js`): comp bị coi là situational (ẩn mặc định khi `situational_comps=false`) nếu:

1. `name_string` có chứa `"Augment"` (hero augment comp), **HOẶC**
2. Trong `top_itemNames`: có món với `pcnt >= 0.5` mà `items[itemName].type === "emblem"` (cần Emblem).

→ Khi sync: gắn cờ `situational` cho comp; mặc định lọc bỏ. (Kiểm tra lại tên field `type` trong lookup items khi code.)

## 4. Khái niệm & field quan trọng

- `cluster_details[id]`:
  - `units_string` ("DA_Annie19, DA_Ashe19, …") → 8-9 tướng của comp
  - `traits_string` ("DA_Juggernaut19_2, …") → `_N` là breakpoint; strip `_\d+$` → apiName trait
  - `name` = `[{name, type: trait|unit, score}]` → tên comp hiển thị: trait chính + carry chính
  - `levelling`: "lvl 6" | "lvl 7" | "lvl 5" | "Fast 8" | "Fast 9" | "Standard" — chiến lược lên cấp của comp
  - `difficulty`: số -0.13..0.04 (càng thấp càng khó?)
  - `builds`: `[{unit, buildName:[3 item], count, avg, score, place_change}]` — build đồ tốt nhất từng tướng
  - `top_itemNames`: `[{itemNames, count, avg, pcnt}]`
  - `stars`: tướng thường 3-sao; `stars_4`: 4-sao
  - `top_augments`, `trends`, `overall: {count, avg}`
- `comp_details.results`:
  - `early_options`: `{"4": [{unit_list, count, avg, win}], "5":…, "6":…, "7":…}` → **bộ khung sớm theo cấp**
  - `levels`: `[{stage, round, count, level}]` → thời điểm comp thường lên cấp
  - `rerolls`: `{level: {rerolls, matches, count}}` → cấp thường roll (reroll comp)
  - `final_levels`: cấp kết thúc; `levels` có stage/round hay để trống
  - `augments`: `[{aug, count, avg, pcnt}]`; `options`: board theo từng cấp
  - `proComps[0].content.metadata.title`: tên đẹp (vd "ASHE > Lvl 6 reroll")
- Lookups: tên hiển thị tiếng Anh. Ví dụ unit `{apiName, name, cost, traits, traitApiNames, stats, …}`; augment `{apiName, name, desc, tags, rarity?, …}`; trait `{apiName, name, desc, effects:[{minUnits, …}], units}`; item `{apiName, name, desc, type?}`.
- `tables.stages`: mảng `{stage, rounds:[{round, id:"2-1", type:"augment|combat|carousel|krugs|wolves|raptors|boss_stage5|boss_stage6+|encounter|intro1|intro2|intro3"}]}`.
- `tables.shopOdds`: mảng `[level, odds]` rời (ví dụ FourCostOdds: lvl 7 = 0.10, lvl 8 = 0.30).

## 5. Kho tri thức sinh ra (`data/kb/`)

| File | Nội dung |
|---|---|
| `meta.json` | syncedAt, set, clusterId, patch (`19.2b`), filter đã dùng, số comp/unit/augment |
| `comps.json` | danh sách comp đã merge + stats filter + tên đẹp + units/traits/builds/earlyOptions/levelling/difficulty + cờ situational (đã lọc) — sort Top 4 Rate |
| `comp-augments.json` | `{compId: {augmentId: tier}}` |
| `augments.json` | augment lookup + tier toàn cục + tags |
| `units.json` | unit lookup + stats (top4/win/avg) + top items |
| `traits.json`, `items.json` | lookup rút gọn |
| `tables.json` | bảng luật game Set 19 (stages, odds, xp, income, overtime…) |
| `percentiles.json` | board strength theo round (tham khảo tempo) |

## 5b. Field đã kiểm chứng khi code sync (2026-12-25)

- `comps_stats.results[].places` có **9 phần tử**: `[hạng 1..8, tổng]`; `places[8] == count`. Chỉ dùng 8 phần tử đầu.
- `comp_details.itemNames[] = {itemNames, count, avg, pcnt, units:[{units: unitId, count, avg, unit_pick, item_pick}]}` → đồ tốt nhất **theo từng tướng trong comp** (sync lưu `comp.unitItems[unitId]`).
- `comps_data.cluster_details[].builds` thưa (có comp chỉ 1 build) → chỉ dùng fallback.
- `comp_details.early_options[level][].unit_list` nối bằng `&`.
- `cluster.name = [{name, type:'trait'|'unit', score}]` → sync lưu `carryIds` (unit) + `mainTraitIds` (trait) để chọn carry.
- `tables.stages` Set 19: 1-1 encounter, 1-2..1-4 intro (PvE); từ 2-x: x-1..x-3 combat (trừ 2-1/3-2/4-2 augment), x-4 carousel, x-5..x-6 combat, x-7 PvE; 8-7 vẫn boss.
- **Set 19 Opening Encounters (đầu trận, banner ở 1-1) KHÔNG có trong KB MetaTFT** — 1 encounter random mỗi ván, ảnh hưởng luật cả lobby. Danh sách tham khảo: tftraits.com/encounters, mobalytics.gg/tft/encounters. Đáng nhớ nhất: **Janna – Cheaper Levels**: "Janna giảm chi phí của mỗi cấp độ đi 2 XP." → mỗi cấp giảm 2 XP, sàn 2 XP (2→3=2, 3→4=4, 4→5=8, 5→6=18, 6→7=34, 7→8=58, 8→9=66, 9→10=66; chuẩn 2/6/10/20/36/60/68/68 → tiết kiệm ~14 vàng tới lvl 9). Đã xác nhận thực tế Ván #5 (2026-12-27): banner Janna, lvl 2 `0/2`, lvl 3 `0/4`. Cần đọc banner encounter đầu trận trước khi chốt tempo lên cấp. **Teemo – Reroll Subscription** (Ván #6): đầu mỗi stage nhận reroll miễn phí = Stage + 2 (stage 2=4, 3=5, 4=6, 5=7, 6=8, 7=9), dồn sang stage sau; tới hết stage 5 = 22 reroll (~44 vàng) → thích hợp reroll comp / tìm 2★ sớm ở lvl 6–8.
- `augmentTiers` toàn cục: `tft-stat-api/augments_tiers` → `content.content.tierList[].label` (S/A/B/C/D) + `content.content.tags`.
- `comp_augment_tiers?cluster_id=431` trả về JSON cho nhiều comp cùng lúc (không cần `comp=`).
- Patch: `games?days=3` → rows `{day, srq:[server, rank, queue], patch:[ver, letter], count}`; day 0 là mới nhất → "19.2"+"b" = `19.2b`.

## 6. Ghi chú đồng bộ

- `scripts/sync-meta.mjs` gọi lần lượt các endpoint trên, ghi đè `data/kb/`.
- Cache: nếu `meta.json.syncedAt` < 60 phút thì bỏ qua (trừ `--force`).
- Tự phát hiện set/patch mới: đọc `latest_cluster_id` (`tft_set`) → lookups/tables theo `tft_set` (lookup viết theo set hiện tại, từ `latest_cluster_id`).
- Patch mới: `games?days=3` → lấy patch nhiều game nhất trong ngày gần nhất.
- Tên comp: ghép từ `name` (trait trước, unit sau) + `levelling` → ví dụ "Juggernaut Ashe · lvl 6". Nếu `proComps` có title thì dùng title làm phụ.

## 7. Ảnh & token runtime (2026-12-25)

- **Ảnh Học chơi (giữ lâu):** `data/history/<sessionId>/learn/shots/shot-*.jpg` — Ván #4: 301 ảnh / 51.6 MB; trần 300 ảnh/ván, prune chỉ giữ ảnh 10 ván học gần nhất (`pruneLearnShots`); metadata `shots/index.jsonl`.
- **Ảnh vision tạm:** `data/sessions/<sessionId>/learn-*.jpg` (snapshot Học), `auto-*.jpg`, `scout-*.jpg` (Tự chơi) — media GC 10 ảnh/session, 300 ảnh / 200 MB / 7 ngày.
- **Dữ liệu học khác:** `data/history/<id>/learn/{meta.json,inputs.jsonl,snapshots.jsonl,summary.json,analysis.md,result.json}`.
- **Token/cost:** đọc từ `data/logs/app.log` dòng `usage` (model, prompt_tokens, completion_tokens, total_tokens, cost).
- **Số liệu thật:** Ván #4 Học chơi 37 phút — 423 ảnh shot + 307 ảnh snapshot + ~254 crop đồ; 534 lượt AI; 714,185 token; $0.043. Ván #2 Tự chơi 7 phút — 73 ảnh/lượt; 144,208 token; $0.0565. Chi tiết bảng: `docs/ENVIRONMENT.md` mục "Chi phí & ảnh thực tế".
