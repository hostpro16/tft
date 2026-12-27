// Prompts sent to OpenCode (the thinking source).
// Keep prompts COMPACT: big reference lists made free models take >20s on real 1280x720 TFT screenshots;
// the KB matches both English and Vietnamese names (client of anh ViAn is Vietnamese).

// NOTE: keep this prompt SHORT (~900 chars). Tested on real 1280x720 TFT screenshots:
// short prompt answers in ~6s; the old 2.6k-12k char schema prompt timed out (>30-60s) on free/deploy models.
export function buildParsePrompt(kb) {
  return `Read this TFT screenshot. Return ONLY valid JSON, no markdown:
{"screenType":"planning|augment_choice|carousel|combat|scout|other","roundId":"x-y","level":0,"gold":0,"hp":0,"timeLeftSec":0,"shop":["5 shop units left-to-right, null if empty"],"board":["my units on board"],"bench":["bench units left-to-right; chest=Rương"],"items":["unassigned items in left item column top-down"],"augmentsOffered":[{"name":"","rarity":""}],"augmentsOwned":[],"traits":[],"scoutedPlayer":null,"orbs":[{"x":0,"y":0}]}
Rules: screenType=planning if shop+timer+units idle (including PvE 1-x); combat only if really fighting (damage numbers/banner Giao Tranh). Units in English as shown. shop exactly 5 slots left-to-right with null. augmentsOffered only on 3-card augment choice. scout=viewing other board; carousel=units in a ring, no shop -> board/bench []; game over -> {"screenType":"other"}. orbs=all loot orbs on arena (not UI), center coords 0-1000 (x=px/1.28, y=py/0.7). Never invent; unsure -> null/[].`;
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
