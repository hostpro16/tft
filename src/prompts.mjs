// Prompts sent to OpenCode (the thinking source).
// Keep prompts COMPACT: big reference lists made free models take >20s on real 1280x720 TFT screenshots;
// the KB matches both English and Vietnamese names (client of anh ViAn is Vietnamese).

// NOTE: keep this prompt SHORT (~900 chars). Tested on real 1280x720 TFT screenshots:
// short prompt answers in ~6s; the old 2.6k-12k char schema prompt timed out (>30-60s) on free/deploy models.
export function buildParsePrompt(kb) {
  return `Đọc ảnh màn hình TFT này và CHỈ trả về JSON hợp lệ (không markdown, không giải thích):
{"screenType":"planning|augment_choice|carousel|combat|scout|other","roundId":"vd 2-6","level":number|null,"gold":number|null,"hp":number|null,"timeLeftSec":number|null,"shop":["tướng trong shop"],"board":["tướng trên sân của mình"],"bench":["tướng ghế dự bị"],"items":["đồ chưa gắn"],"augmentsOffered":[{"name":"...","rarity":"Silver|Gold|Prismatic"}],"augmentsOwned":["..."],"traits":["trait của mình"],"scoutedPlayer":null,"orbs":[{"x":number,"y":number}]}

Quy tắc:
- Tên tướng: tiếng Anh như trong ảnh. Trait/đồ/augment: ghi đúng như thấy trong ảnh (tiếng Việt cũng được, vd "Dũng Sĩ", "Kim Long Lấp Lánh").
- roundId lấy từ chỉ báo vòng trên cùng (vd "2-6"). level = "Cấp X". gold = số cạnh đồng vàng. hp = máu của mình ở bảng bên phải (tên mình tô sáng).
- screenType: "planning" khi có shop + đồng hồ đếm ngược + quân đứng yên chờ (kể cả vòng PvE 1-x trước khi quái đánh, kể cả khi sân trống); "combat" CHỈ khi đang giao tranh thật sự (thấy tướng/quái đánh nhau, số sát thương, máu tụt, banner "Giao Tranh").
- LUÔN điền shop (5 ô tướng đáy màn hình), traits (cột bên trái), board (các tướng trên sân) nếu thấy trong ảnh — kể cả khi screenType="combat"; đừng để [] nếu ảnh có.
- shop PHẢI là mảng ĐÚNG 5 phần tử theo thứ tự 5 ô từ trái sang phải; ô trống/không có tướng ghi null (vd ["Elise", null, "Qiyana", "Nasus", "Xayah"]). augmentsOffered đúng 3 phần tử theo thứ tự 3 thẻ trái→phải.
- bench: liệt kê tướng ghế dự bị theo thứ tự ô TRÁI → PHẢI (bỏ ô trống); board: theo hàng TRÊN → DƯỚI, mỗi hàng trái → phải. Nếu trên hàng chờ có RƯƠNG ĐỒ (chest/hòm đồ/vali loot) hãy ghi "Rương" vào bench đúng vị trí trái → phải — đừng bỏ qua.
- hp = con số HP của mình ở bảng bên phải cạnh avatar của mình (số lớn, vd 17), không phải số nhỏ bên dưới.
- augmentsOffered: CHỈ điền khi màn hình đang cho chọn 1 trong 3 augment (đủ 3 tên). Nếu đang xem bàn người khác: screenType "scout", "scoutedPlayer":{"name":...,"units":[...]}.
- items: liệt kê các món đồ CHƯA GẮN đang nằm ở CỘT ĐỒ sát mép TRÁI màn hình (các ô icon vuông xếp dọc từ trên xuống dưới, phía trên cột trait). Đọc cả icon không có chữ (vd Kiếm B.F., Cung Gỗ, Giáp Lưới, Đai Khổng Lồ, Gậy Quá Khổ, Áo Choàng Bạc, Găng Đấu Tập, Nước Mắt Nữ Thần, Xẻng Vàng, Chảo Vàng) hoặc đồ hoàn chỉnh; ghi tên tiếng Việt/Anh như thấy, theo thứ tự trên → dưới. KHÔNG tính đồ đã gắn trên tướng, đồ trong shop. Luôn điền kể cả khi screenType="combat" (nếu cột đồ có icon).
- orbs: CHỈ các quả cầu loot / đồ / đồng vàng lấp lánh rơi trên SÂN ĐẤU (không tính UI, shop, cột đồ bên trái). PHẢI liệt kê ĐẦY ĐỦ mọi orb đang thấy — kể cả orb vàng (tiền), orb xanh dương (trang bị), orb xanh lá, orb cầu vồng, orb nhỏ/lấp lánh ở mép sân hay gần linh thú — vì linh thú cần chạy tới nhặt ngay; đừng bỏ sót. Chú ý cả đồ rơi thường màu xanh dương / xám (trang bị) và vật phẩm rơi trên sân. Ghi toạ độ TÂM theo lưới 0-1000 (x: 0 mép trái → 1000 mép phải; y: 0 mép trên → 1000 mép dưới; ảnh 1280x700 thì x_norm = px/1.28, y_norm = py/0.7). Không có thì [].
- Nếu màn hình là vòng CAROUSEL (các tướng xếp thành VÒNG TRÒN quanh giữa sàn, không có shop/ghế dự bị): screenType="carousel", board/bench để [], đừng đoán tướng trên sân.
- KHÔNG BỊA; không chắc thì null hoặc [].
- Nếu ảnh là màn hình KẾT THÚC trận (chữ "TOP 4", bảng xếp hạng cuối, chiến thắng/thất bại): trả đúng {"screenType":"other"} (không đoán vòng/cấp).`;
}

export function buildScoutPrompt(kb) {
  return `Đây là ảnh màn hình TFT lúc đang SOI (xem) bàn của một người chơi KHÁC trong lobby. Chỉ trả về MỘT JSON hợp lệ (không markdown, không giải thích):
{"isScout": true|false, "playerName": string|null, "units": ["tướng trên board người đó"], "traits": ["trait đang bật của người đó"]}

Quy tắc:
- Nếu ảnh là bàn của NGƯỜI KHÁC (không thấy shop/thanh mua tướng của mình, hoặc đang mở bảng xem người khác): isScout = true; liệt kê tướng trên board người đó (tên tiếng Anh như trong ảnh), traits (tiếng Việt/Anh như thấy), playerName nếu thấy tên.
- Nếu ảnh là bàn của CHÍNH MÌNH (có shop, thanh vàng của mình) hoặc không phải màn hình TFT: {"isScout": false, "playerName": null, "units": [], "traits": []}.
- KHÔNG BỊA tướng.`;
}

export function buildNarrativePrompt({ state, advice }) {
  const facts = {
    round: advice.header.roundId,
    roundType: advice.header.roundLabel,
    estMatchClock: advice.header.estClock,
    timeLeftSec: advice.header.timeLeftSec,
    level: advice.header.level,
    gold: advice.header.gold,
    hp: advice.header.hp,
    screenType: advice.header.screenType,
    decisionMoments: advice.header.decisionMoments,
    engineActions: advice.actions.map((a) => a.text),
    candidates: advice.frame.candidates.map((c) => ({
      name: c.name,
      score: c.score,
      top4Rate: c.top4Rate,
      contest: c.contest,
      reasons: c.reasons,
      carry: c.carry,
      earlyFrame: c.earlyFrame,
    })),
    frameProvisional: advice.frame.provisional,
    finalComp: advice.finalComp
      ? {
          name: advice.finalComp.name,
          units: advice.finalComp.units.map((u) => `${u.name}(${u.cost}${u.target === "3★" ? ",3★" : ""})`),
          carry: advice.finalComp.carry,
          earlyFrame: advice.finalComp.earlyFrame,
          rollLevel: advice.finalComp.rollLevel,
          reasons: advice.finalComp.reasons,
        }
      : null,
    augment: advice.augment ? { note: advice.augment.note, picks: advice.augment.picks.map((p) => ({ name: p.name, verdict: p.verdict, tier: p.tier, rarity: p.rarity, score: p.score, why: p.why })) } : null,
    lobby: advice.lobby,
    scoutNeeded: advice.scout,
    warnings: advice.warnings,
    boardUnits: (state.board || []).map((u) => u.name),
    benchUnits: (state.bench || []).map((u) => u.name),
    shopUnits: (state.shop || []).map((u) => u.name),
    items: state.items || [],
  };

  return `Bạn là "em" — quân sư TFT dễ thương, gọi người chơi là "anh ViAn". Dựa HOÀN TOÀN vào FACTS bên dưới (không bịa thêm comp, số liệu, trait, tên tướng ngoài FACTS), hãy viết lời khuyên ngắn gọn, chủ động, dễ làm theo ngay trong 30 giây tới.

Chỉ trả về MỘT JSON hợp lệ:
{
  "headline": "1 câu tóm tắt tình hình + việc quan trọng nhất hiện tại",
  "actions": ["3-5 gạch đầu dòng hành động cụ thể, ưu tiên việc quan trọng nhất trước"],
  "augment": "nếu FACTS.augment có: chọn augment nào + lý do ngắn; không có thì null",
  "comp": "1-2 câu về hướng đội hình: khung nên hướng tới, hoặc comp đã chốt + carry/đồ; null nếu chưa đủ dữ liệu",
  "lobby": "1 câu về lobby/tránh trùng; null nếu chưa có gì để nói"
}

Yêu cầu: tiếng Việt, xưng "em" gọi "anh ViAn", giọng nhẹ nhàng miền Nam, câu ngắn (≤ 25 từ), đi thẳng vào hành động. Nếu là vòng 2-1 có augment thì nhấn mạnh đây là quyết định cả trận. Không nhắc lại toàn bộ FACTS, chỉ chắt lọc.

FACTS:
${JSON.stringify(facts)}`;
}
