// Pure policy for auto-play: turn (state + advice + kb + memory) into concrete UI intents.
import { normName } from "./kb.mjs";
import { benchmarkLevel, goldToLevel } from "./timeline.mjs";
import { rollLevelFor } from "./advisor.mjs";

const wait = (ms, reason) => [{ type: "wait", ms, reason }];

export function planAutoplay({ state, advice = {}, kb, memory = {}, now = Date.now() }) {
  const screen = state?.screenType || "other";
  if (state?.gameEnded) return [{ type: "stop", reason: "Trận đã kết thúc." }];
  if (screen === "other") {
    if ((memory.otherStreak || 0) >= 5) return [{ type: "stop", reason: "Màn hình không phải TFT quá nhiều lần liên tiếp (có thể trận đã kết thúc)." }];
    return wait(1500, "Màn hình hiện tại không phải planning/combat — chờ.");
  }

  if (screen === "augment_choice" || (state.augmentsOffered?.length >= 2 && screen !== "combat")) {
    const offered = state.augmentsOffered || [];
    for (const pick of advice.augment?.picks || []) {
      if (pick.verdict !== "pick") continue;
      const idx = offered.findIndex((a) => normName(a.name) === normName(pick.name));
      if (idx >= 0)
        return [{ type: "augment", index: idx, name: offered[idx].name, reason: `Augment #${idx + 1} "${offered[idx].name}" được đề xuất (${pick.why || "hợp nhất"}).` }];
    }
    return wait(1200, "Chưa khớp được augment đề xuất với 3 thẻ trên màn hình.");
  }
  if (screen === "carousel") return [{ type: "carousel", reason: "Carousel — nhờ vision tìm unit/đồ ưu tiên để click." }];
  if (screen === "combat") return wait(1500, "Combat — TFT tự đánh, chờ vòng mới.");
  if (screen === "scout") return [{ type: "leaveScout", reason: "Đang xem bàn đối thủ — quay về bàn mình." }];
  if (screen !== "planning") return wait(1200, `Màn hình ${screen} chưa hỗ trợ.`);

  const level = Number.isFinite(state.level) ? state.level : null;
  const gold = Number.isFinite(state.gold) ? state.gold : 0;
  const hp = Number.isFinite(state.hp) ? state.hp : null;
  const stage = state.stage ?? advice.header?.stage ?? 1;
  const roundId = state.roundId || advice.header?.roundId || null;
  const compId = advice.finalComp?.compId || advice.frame?.candidates?.[0]?.compId || null;
  const comp = compId && kb?.getComp ? kb.getComp(compId) : null;
  const levelling = advice.finalComp?.levelling || comp?.levelling || "Standard";
  const wantedNames = advice.finalComp?.units?.map((u) => u.name) || advice.frame?.candidates?.[0]?.units || comp?.units?.map((u) => u.name) || [];
  const targetUnits = new Set(wantedNames.map(normName));
  const lowHp = hp != null && (hp < 35 || (stage >= 4 && hp < 45));
  const reserveBuy = lowHp ? 0 : stage >= 3 ? 10 : 0;

  const board = state.board || [];
  const bench = state.bench || [];
  const cap = level != null ? Math.min(9, level) : 9;

  // 1) Place wanted units from bench onto the board while under the unit cap.
  if (board.length < cap && bench.length) {
    let benchIndex = bench.findIndex((u) => targetUnits.has(normName(u.name)));
    if (benchIndex < 0 && (stage <= 2 || board.length === 0)) benchIndex = 0;
    if (benchIndex >= 0) {
      const unit = bench[benchIndex];
      return [{
        type: "place",
        benchIndex,
        boardSlot: Math.min(board.length, 15),
        name: unit.name,
        reason: `Đưa ${unit.name} từ bench #${benchIndex + 1} lên sân (board ${board.length}/${cap}).`,
      }];
    }
  }

  // 2) Buy target-comp units from shop (up to 3), respecting bench space and gold reserve.
  const actions = [];
  let remainingGold = gold;
  let benchCount = bench.length;
  const shop = state.shop || [];
  for (let i = 0; i < shop.length && actions.length < 3; i++) {
    const item = shop[i];
    const unit = kb?.findUnit?.(item.name) || null;
    const cost = Number.isFinite(item.cost) ? item.cost : Number.isFinite(unit?.cost) ? unit.cost : 1;
    const inComp = targetUnits.has(normName(item.name));
    const earlyFlex = stage <= 2 && !wantedNames.length && cost <= 2;
    if (!inComp && !earlyFlex) continue;
    if (benchCount >= 9) break;
    if (remainingGold - cost < reserveBuy) continue;
    remainingGold -= cost;
    benchCount += 1;
    actions.push({
      type: "buy",
      shopIndex: i,
      name: item.name,
      cost,
      reason: `Mua ${item.name} (ô shop #${i + 1}, ${cost} vàng) — ${inComp ? "thuộc comp mục tiêu" : "giữ linh hoạt đầu trận"}.`,
    });
  }
  if (actions.length) return actions;

  // 3) Equip an unassigned item onto the carry we placed (if any).
  const items = state.items || [];
  const placements = memory.placements || {};
  if (items.length && Object.keys(placements).length) {
    const carryName = advice.finalComp?.carry?.name || advice.frame?.candidates?.[0]?.carry?.name || null;
    const targetName = carryName && placements[normName(carryName)] != null ? carryName : Object.keys(placements)[0];
    const slot = placements[normName(targetName)];
    if (slot != null) {
      return [{
        type: "equip",
        itemSlot: 0,
        itemName: items[0],
        boardSlot: slot,
        targetName,
        reason: `Đeo đồ "${items[0]}" cho ${targetName} ở ô board #${slot + 1}.`,
      }];
    }
  }

  // 4) Level up to benchmark.
  const targetLevel = roundId ? benchmarkLevel(roundId, levelling) : null;
  if (level != null && targetLevel && level < targetLevel) {
    const need = goldToLevel(level, targetLevel, kb.tables);
    if (Number.isFinite(need) && gold >= Math.max(4, need)) {
      return [{ type: "buyXp", reason: `Lên cấp ${targetLevel} (đang lv ${level}, ${gold} vàng, cần ~${need} vàng) — ${roundId}.` }];
    }
  }

  // 5) Roll: full econ at roll level or low HP.
  const rollLevel = advice.finalComp?.rollLevel || (comp && kb ? rollLevelFor(comp, kb) : null) || 7;
  if (stage >= 4 && level != null && level >= rollLevel && gold >= 50) {
    return [{ type: "reroll", reason: `Có ${gold} vàng, đã lv ${level} (đủ roll lv ${rollLevel}) — roll tìm nâng sao/carry.` }];
  }
  if (lowHp && stage >= 3 && gold >= 10) {
    return [{ type: "reroll", reason: `Máu thấp (${hp}) — roll giữ máu (${gold} vàng, lv ${level ?? "?"}).` }];
  }

  // 6) Scout the lobby once in a while when there is enough planning time.
  const timeLeft = state.planningTimeLeftSec;
  const canScout = advice.scout?.need && stage >= 2 && (timeLeft == null || timeLeft > 10) && (!memory.lastScoutAt || now - memory.lastScoutAt > 45000);
  if (canScout) {
    const opponentIndex = Number.isInteger(memory.nextOpponent) ? memory.nextOpponent % 8 : 0;
    return [{ type: "scout", opponentIndex, reason: `Soi lobby hàng #${opponentIndex + 1} — ${advice.scout.reason || "cần biết đối thủ"}.` }];
  }

  return wait(900, "Chưa có việc kinh tế cần làm ngay — chờ vòng.");
}
