// Pure policy for auto-play: turn (state + advice + kb + memory) into concrete UI intents.
import { normName } from "./kb.mjs";
import { benchmarkLevel, goldToLevel } from "./timeline.mjs";
import { rollLevelFor } from "./advisor.mjs";

const wait = (ms, reason) => [{ type: "wait", ms, reason }];

/** Quantized orb position key (40/1000 grid) used to remember unreachable orbs. */
export const orbKey = (o) => `${Math.round((o?.x || 0) / 40)}:${Math.round((o?.y || 0) / 40)}`;

/** Orbs not temporarily blacklisted after repeated failed pickup attempts. */
export function liveOrbs(state, memory = {}, now = Date.now()) {
  const bl = memory?.orbBlacklist || {};
  return (state?.orbs || []).filter((o) => {
    const exp = bl[orbKey(o)];
    return !(exp && exp > now);
  });
}

const stripAccents = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const augTokens = (s) => stripAccents(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !/^(i|ii|iii|iv|v)$/.test(t));

/** Match advised augment picks (KB English names) to the cards on screen (VN client names: exact KB nameVi or token overlap). */
export function matchOfferedAugment(offered = [], picks = [], kb = null) {
  const namesOf = (pick) => {
    const a = kb?.findAugment?.(pick.name) || null;
    return [pick.name, pick.nameVi, a?.name, a?.nameVi].filter(Boolean);
  };
  for (const pick of picks || []) {
    if (pick.verdict !== "pick") continue;
    const names = namesOf(pick);
    const idx = offered.findIndex((a) => names.some((n) => normName(n) === normName(a.name)));
    if (idx >= 0) return idx;
  }
  let best = -1;
  let bestScore = 0;
  for (const pick of picks || []) {
    const want = [...new Set(namesOf(pick).flatMap((n) => augTokens(n)))];
    if (!want.length) continue;
    const weight = pick.verdict === "pick" ? 2 : 1;
    offered.forEach((a, i) => {
      const have = new Set(augTokens(a.name));
      const overlap = want.filter((t) => have.has(t)).length;
      const score = overlap * weight;
      if (overlap > 0 && score > bestScore) {
        best = i;
        bestScore = score;
      }
    });
  }
  return best;
}

export function planAutoplay({ state, advice = {}, kb, memory = {}, now = Date.now() }) {
  const screen = state?.screenType || "other";
  if (state?.gameEnded) return [{ type: "stop", reason: "Trận đã kết thúc." }];
  if (screen === "other") {
    if ((memory.otherStreak || 0) >= 5) return [{ type: "stop", reason: "Màn hình không phải TFT quá nhiều lần liên tiếp (có thể trận đã kết thúc)." }];
    return wait(1500, "Màn hình hiện tại không phải planning/combat — chờ.");
  }

  if (screen === "augment_choice" || (state.augmentsOffered?.length >= 2 && screen !== "combat")) {
    const offered = state.augmentsOffered || [];
    const idx = matchOfferedAugment(offered, advice.augment?.picks || [], kb);
    if (idx >= 0) {
      const pick = (advice.augment?.picks || []).find((p) => normName(p.name) === normName(offered[idx].name));
      return [{ type: "augment", index: idx, name: offered[idx].name, reason: `Augment #${idx + 1} "${offered[idx].name}" được đề xuất (${pick?.why || "khớp điểm cao nhất"}).` }];
    }
    if (offered.length >= 1) {
      return [{ type: "augment", index: 0, name: offered[0].name, reason: `Không khớp tên augment — chọn thẻ #1 "${offered[0].name}" để không bỏ lỡ màn augment.` }];
    }
    return wait(2500, "Chưa khớp được augment đề xuất với 3 thẻ trên màn hình.");
  }
  if (screen === "carousel") return [{ type: "carousel", reason: "Carousel — nhờ vision tìm unit/đồ ưu tiên để click." }];
  if (screen === "combat") {
    const orbs = liveOrbs(state, memory, now);
    if (orbs.length) {
      const o = orbs[0];
      return [{ type: "move", x: o.x, y: o.y, reason: `Combat — điều khiển linh thú tới orb/đồ rơi tại (${o.x},${o.y})/1000 (còn ${orbs.length} orb).` }];
    }
    return wait(1500, "Combat — TFT tự đánh, chờ vòng mới.");
  }
  if (screen === "scout") return [{ type: "leaveScout", reason: "Đang xem bàn đối thủ — quay về bàn mình." }];
  if (screen !== "planning") return wait(1200, `Màn hình ${screen} chưa hỗ trợ.`);

  // 0) Loot orbs dropped on the arena (PvE monsters / events): walk the Little Legend over them first.
  const orbs = liveOrbs(state, memory, now);
  if (orbs.length) {
    const o = orbs[0];
    return [{ type: "move", x: o.x, y: o.y, reason: `Linh thú ra nhặt đồ/orb rơi tại (${o.x},${o.y})/1000 (còn ${orbs.length} orb).` }];
  }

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

  // 2) Buy from shop (up to 3), pairs/upgrades first, then comp units, then cheap early flex.
  // User rule: "phải ấn chọn tướng đi chứ, ưu tiên hai con giống nhau".
  const actions = [];
  let remainingGold = gold;
  let benchCount = bench.length;
  const shop = state.shop || [];
  const ownedCount = {};
  for (const u of [...board, ...bench]) {
    const k = normName(u.name);
    ownedCount[k] = (ownedCount[k] || 0) + 1;
  }
  const shopCount = {};
  for (const it of shop) {
    const k = normName(it?.name);
    if (k) shopCount[k] = (shopCount[k] || 0) + 1;
  }
  const candidates = [];
  for (let i = 0; i < shop.length; i++) {
    const item = shop[i];
    if (!item?.name) continue;
    const unit = kb?.findUnit?.(item.name) || null;
    const cost = Number.isFinite(item.cost) ? item.cost : Number.isFinite(unit?.cost) ? unit.cost : 1;
    const key = normName(item.name);
    const owned = ownedCount[key] || 0;
    const inShop = shopCount[key] || 0;
    const totalCopies = owned + inShop;
    const inComp = targetUnits.has(key);
    const isPair = owned >= 1 || inShop >= 2;
    const earlyFlex = stage <= 2 && cost <= 2;
    if (!inComp && !isPair && !earlyFlex) continue;
    let score = 0;
    if (owned >= 1) score += 60; // upgrade a copy we already hold
    if (totalCopies >= 2) score += 60; // two identical copies (pair in shop or owned + shop)
    if (inShop >= 2) score += 20; // shop shows 2 identical right now
    if (inComp) score += 40;
    if (earlyFlex) score += 10;
    score -= cost;
    candidates.push({ i, item, cost, score, owned, inShop, isPair, inComp, earlyFlex });
  }
  candidates.sort((a, b) => b.score - a.score || a.i - b.i);
  for (const c of candidates) {
    if (actions.length >= 3 || benchCount >= 9) break;
    if (remainingGold - c.cost < reserveBuy) continue;
    remainingGold -= c.cost;
    benchCount += 1;
    const why =
      c.owned >= 1
        ? `có sẵn ${c.owned} con cùng loại — ưu tiên lên sao`
        : c.inShop >= 2
          ? `shop có ${c.inShop} con giống nhau — ưu tiên cặp đôi`
          : c.inComp
            ? "thuộc comp mục tiêu"
            : "giữ linh hoạt đầu trận";
    actions.push({
      type: "buy",
      shopIndex: c.i,
      name: c.item.name,
      cost: c.cost,
      reason: `Mua ${c.item.name} (ô shop #${c.i + 1}, ${c.cost} vàng) — ${why}.`,
    });
  }
  if (actions.length) return actions;

  // 3) Items: combine two components into a completed item first, then equip onto a board champion.
  // User rule: "ghép đồ đi" / "lắp đồ vào tướng đi".
  const items = state.items || [];
  const placements = memory.placements || {};
  const isComponent = (n) => {
    const it = kb?.findItem?.(n) || null;
    if (!it) return false;
    return (it.composition || []).length === 0 && (it.tags || []).some((t) => /component/i.test(String(t)));
  };
  if (items.length) {
    const compIdxs = items.map((n, i) => (isComponent(n) ? i : -1)).filter((i) => i >= 0);
    if (compIdxs.length >= 2) {
      const a = compIdxs[0];
      const b = compIdxs[1];
      return [{
        type: "combine",
        itemSlotA: a,
        itemSlotB: b,
        itemName: items[a],
        otherItemName: items[b],
        reason: `Ghép đồ "${items[a]}" + "${items[b]}" thành đồ hoàn chỉnh (cột đồ bên trái).`,
      }];
    }
    const equipIdx = items.findIndex((n) => !isComponent(n));
    const chosenIdx = equipIdx >= 0 ? equipIdx : 0;
    const chosenItem = items[chosenIdx];
    const carryName = advice.finalComp?.carry?.name || advice.frame?.candidates?.[0]?.carry?.name || null;
    const knownKey = carryName && placements[normName(carryName)] != null ? normName(carryName) : Object.keys(placements)[0];
    const knownName =
      knownKey == null
        ? null
        : carryName && normName(carryName) === knownKey
          ? carryName
          : [...board, ...bench].find((u) => normName(u.name) === knownKey)?.name || knownKey;
    const slot = knownKey != null ? placements[knownKey] : null;
    if (knownName != null && slot != null) {
      return [{
        type: "equip",
        itemSlot: chosenIdx,
        itemName: chosenItem,
        boardSlot: slot,
        targetName: knownName,
        reason: `Lắp đồ "${chosenItem}" cho ${knownName} ở ô board #${slot + 1}.`,
      }];
    }
    // No remembered placement (units placed by hand / mid-game) → let vision find item + champion.
    const boardTarget = carryName && board.some((u) => normName(u.name) === normName(carryName)) ? carryName : board[0]?.name || null;
    if (boardTarget) {
      return [{
        type: "equipLocated",
        items: [chosenItem],
        itemName: chosenItem,
        targetName: boardTarget,
        reason: `Lắp/ghép đồ "${chosenItem}" lên ${boardTarget} trên sân (nhờ vision định vị đồ + tướng).`,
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
