// Pure policy for auto-play: turn (state + advice + kb + memory) into concrete UI intents.
import { normName } from "./kb.mjs";
import { benchmarkLevel, goldToLevel } from "./timeline.mjs";
import { rollLevelFor } from "./advisor.mjs";
import { loadPlaybook, playbookFor, playbookBenchmarkLevel, playbookRollRule } from "./playbook.mjs";

const wait = (ms, reason) => [{ type: "wait", ms, reason }];

/** Quantized orb position key (40/1000 grid) used to remember unreachable orbs. */
export const orbKey = (o) => `${Math.round((o?.x || 0) / 40)}:${Math.round((o?.y || 0) / 40)}`;

/** Loot chest / box sitting on the bench (VN "Rương", EN chest) — must be drag-sold to open and reveal items. */
export const isChestName = (name) => /ruong|chest|hom|loot\s*box|hop\s*do/i.test(String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d"));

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

const TANK_TRAIT_RE = /bodyguard|juggernaut|warden|bastion|guardian|sentinel|vanguard|bruiser/i;
// Board slot indices (see game-layout boardSlots): 9-11 = front row (closest to enemy), 0-2 = back row, 12-13 = back corners.
// Standard comp guide: tanks front-center (top rows), ranged carries back corners (12 = left corner, 13 = right corner),
// then back-row sides, then middle row.
const FRONT_SLOTS = [10, 9, 11, 7, 6, 8, 4, 3, 5];
const BACK_SLOTS = [12, 13, 0, 2, 1, 14, 15, 4, 5];
const FLEX_SLOTS = [13, 12, 2, 0, 1, 4, 3, 5, 14, 15, 7, 6, 8, 10, 9, 11];
const ALL_SLOTS = [10, 9, 11, 7, 6, 8, 4, 3, 5, 1, 0, 2, 12, 13, 14, 15];

export function isItemComponent(kb, name) {
  const it = kb?.findItem?.(name) || null;
  if (!it) return false;
  return (it.composition || []).length === 0 && (it.tags || []).some((t) => /component/i.test(String(t)));
}

/** Role from KB: carry (comp carryIds/carry name), tank (top recommended items carry the Tank category or tank trait), else flex. */
export function unitRole(unitName, { comp = null, kb = null, carryName = null } = {}) {
  const want = normName(unitName);
  if (!want) return "flex";
  const carryList = [carryName, ...(comp?.carryIds || []), ...(comp?.carryId ? [comp.carryId] : [])].filter(Boolean).map(normName);
  if (carryList.includes(want)) return "carry";
  const cu = (comp?.units || []).find((u) => normName(u.name) === want) || null;
  const unit = kb?.findUnit?.(unitName) || null;
  const itemList = (cu && comp?.unitItems?.[cu.id]) || [];
  const top = itemList.slice(0, 2).map((it) => kb?.findItem?.(it.item)).filter(Boolean);
  if (top.some((it) => (it.tags || []).some((tg) => /Category\.Tank/i.test(String(tg))))) return "tank";
  const traits = [...(cu?.traits || []), ...(unit?.traits || [])].map((x) => String(x || ""));
  if (traits.some((x) => TANK_TRAIT_RE.test(x))) return "tank";
  return "flex";
}

const roleLabel = (role) => (role === "tank" ? "tank → hàng trước" : role === "carry" ? "carry → hàng sau" : "linh hoạt");
const roleSlotPreference = (role) => (role === "tank" ? FRONT_SLOTS : role === "carry" ? BACK_SLOTS : FLEX_SLOTS);
const isBackRowSlot = (slot) => slot <= 2 || slot === 12 || slot === 13 || slot === 14 || slot === 15;
const isFrontRowSlot = (slot) => slot === 9 || slot === 10 || slot === 11;

/** Board slots already occupied by units we placed (memory.placements), only counting units still on the board. */
export function usedBoardSlots(memory = {}, board = []) {
  const placements = memory?.placements || {};
  const names = new Set((board || []).map((u) => normName(u?.name)).filter(Boolean));
  const used = new Set();
  for (const [k, slot] of Object.entries(placements)) {
    if (Number.isInteger(slot) && names.has(k)) used.add(slot);
  }
  return used;
}

export function planAutoplay({ state, advice = {}, kb, memory = {}, now = Date.now(), playbook }) {
  const screen = state?.screenType || "other";
  if (state?.gameEnded) return [{ type: "stop", reason: "Trận đã kết thúc." }];
  if (screen === "other") {
    const seenOrbs = liveOrbs(state, memory, now);
    if (seenOrbs.length) {
      const o = seenOrbs[0];
      return [{ type: "move", x: o.x, y: o.y, reason: `Linh thú ra nhặt đồ/vàng tại (${o.x},${o.y})/1000 (còn ${seenOrbs.length} orb).` }];
    }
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

  // 0) Loot orbs dropped on the arena (PvE monsters / events / gold orbs): walk the Little Legend over them FIRST.
  const orbs = liveOrbs(state, memory, now);
  if (orbs.length) {
    const o = orbs[0];
    return [{ type: "move", x: o.x, y: o.y, reason: `Linh thú ra nhặt đồ/vàng tại (${o.x},${o.y})/1000 (còn ${orbs.length} orb).` }];
  }

  const level = Number.isFinite(state.level) ? state.level : null;
  const gold = Number.isFinite(state.gold) ? state.gold : 0;
  const hp = Number.isFinite(state.hp) ? state.hp : null;
  const stage = state.stage ?? advice.header?.stage ?? 1;
  const roundId = state.roundId || advice.header?.roundId || null;
  const compId = advice.finalComp?.compId || advice.frame?.candidates?.[0]?.compId || null;
  const comp = compId && kb?.getComp ? kb.getComp(compId) : null;
  const pb = playbook === undefined ? loadPlaybook({ kbPatch: kb?.meta?.patch || null }) : playbook;
  const pbComp = pb && pb.enabled && compId != null ? playbookFor(pb, compId) : null;
  const levelling = advice.finalComp?.levelling || comp?.levelling || "Standard";
  const wantedNames = advice.finalComp?.units?.map((u) => u.name) || advice.frame?.candidates?.[0]?.units || comp?.units?.map((u) => u.name) || [];
  const targetUnits = new Set(wantedNames.map(normName));
  const carryName = advice.finalComp?.carry?.name || advice.frame?.candidates?.[0]?.carry?.name || null;
  const roleCtx = { comp, kb, carryName };
  const lowHp = hp != null && (hp < 35 || (stage >= 4 && hp < 45));
  const reserveBuy = 0; // user rule: no 50-gold hoarding — spend right away on pairs/comp units/XP

  const board = state.board || [];
  const bench = state.bench || [];
  const cap = level != null ? Math.min(9, level) : 9;

  // 1b) Loot chest on the bench: drag-sell it to open the chest so items/components appear to pick.
  // User rule: "rương nằm trên hàng chờ cần kéo bán thì rương mới hiện ra các vật phẩm lẻ hoặc hoàn chỉnh cho mình chọn lấy".
  {
    const chestIdx = bench.findIndex((u) => isChestName(u?.name ?? u));
    if (chestIdx >= 0) {
      const nm = typeof bench[chestIdx] === "string" ? bench[chestIdx] : bench[chestIdx].name;
      const key = `${chestIdx}:${normName(nm)}`;
      const seen = memory.chestSeen;
      const confirmed = seen && seen.key === key && now - seen.at <= 8000;
      if (!confirmed) {
        // Vision occasionally misreads a champion on the bench as "Rương" — require two frames before selling.
        memory.chestSeen = { key, at: now };
        return wait(700, `Thấy "${nm}" trên hàng chờ (#${chestIdx + 1}) — chờ khung sau xác nhận mới kéo bán (tránh bán nhầm tướng).`);
      }
      return [{
        type: "sellBench",
        benchIndex: chestIdx,
        name: nm,
        reason: `Kéo bán rương đồ trên hàng chờ (#${chestIdx + 1}) để mở rương lấy vật phẩm/đồ chọn lấy.`,
      }];
    }
    memory.chestSeen = null;
  }

  // 2) Items: combine two components into a completed item FIRST (quick drag inside the item column, no board needed).
  // User rule: "ghép đồ đi" / "lắp đồ vào tướng đi".
  const items = state.items || [];
  const placements = memory.placements || {};
  if (items.length) {
    const compIdxs = items.map((n, i) => (isItemComponent(kb, n) ? i : -1)).filter((i) => i >= 0);
    if (compIdxs.length >= 2) {
      const compItemId = (idx) => String(kb?.findItem?.(items[idx])?.id || "");
      // Prefer the component pair that builds one of the carry's guide items (comp.unitItems top builds).
      const guideItems = (() => {
        const out = [];
        const push = (g) => { if (g && (g.composition || []).length === 2 && !out.some((x) => x.id === g.id)) out.push(g); };
        if (pbComp?.itemOrder && carryName) {
          const key = Object.keys(pbComp.itemOrder).find((k) => normName(k) === normName(carryName));
          for (const n of (key ? pbComp.itemOrder[key] : []) || []) push(kb?.findItem?.(n));
        }
        const cu = (comp?.units || []).find((u) => normName(u.name) === normName(carryName)) || null;
        const list = (cu && comp?.unitItems?.[cu.id]) || [];
        for (const it of list.slice(0, 4)) push(kb?.findItem?.(it.item));
        return out;
      })();
      const skip = memory.combineSkip || {};
      const pairOk = (x, y) => !((skip[`${x}-${y}`] || 0) > now);
      let a = null;
      let b = null;
      let guideItem = null;
      outer: for (const g of guideItems) {
        const want = new Set(g.composition);
        for (let x = 0; x < compIdxs.length; x++) {
          for (let y = x + 1; y < compIdxs.length; y++) {
            if (!pairOk(compIdxs[x], compIdxs[y])) continue;
            const ia = compItemId(compIdxs[x]);
            const ib = compItemId(compIdxs[y]);
            if (ia && ib && ia !== ib && want.has(ia) && want.has(ib)) {
              a = compIdxs[x];
              b = compIdxs[y];
              guideItem = g;
              break outer;
            }
          }
        }
      }
      if (a == null) {
        for (let x = 0; x < compIdxs.length && a == null; x++) {
          for (let y = x + 1; y < compIdxs.length; y++) {
            if (pairOk(compIdxs[x], compIdxs[y])) { a = compIdxs[x]; b = compIdxs[y]; break; }
          }
        }
      }
      if (a != null && b != null) return [{
        type: "combine",
        itemSlotA: a,
        itemSlotB: b,
        itemName: items[a],
        otherItemName: items[b],
        guideItem: guideItem ? guideItem.nameVi || guideItem.name : null,
        reason: guideItem
          ? `Ghép đồ "${items[a]}" + "${items[b]}" thành ${guideItem.nameVi || guideItem.name} theo hướng dẫn comp${carryName ? " cho " + carryName : ""}.`
          : `Ghép đồ "${items[a]}" + "${items[b]}" thành đồ hoàn chỉnh (cột đồ bên trái).`,
      }];
    }
  }

  // 4) Equip a completed item (or the first unknown item) onto the carry / a board champion.
  if (items.length) {
    const equipIdx = items.findIndex((n) => n && n !== "?" && !isItemComponent(kb, n));
    const restIdx = items.findIndex((n) => n && n !== "?");
    const chosenIdx = equipIdx >= 0 ? equipIdx : restIdx;
    if (chosenIdx < 0) {
      // All item names are placeholders ("?") — don't drag an unknown item onto a champion; let buying/placing continue.
    } else {
    const chosenItem = items[chosenIdx];
    // Drop placements for units no longer on the board/bench (sold or vision changed) so we never equip onto empty hexes.
    const presentKeys = new Set([...board, ...bench].map((u) => normName(u?.name)).filter(Boolean));
    for (const k of Object.keys(placements)) if (!presentKeys.has(k)) delete placements[k];
    // Guide-aware target: the unit whose comp build lists this item (tank items → Braum/Swain), else the carry.
    let guideOwner = null;
    const chosenKb = kb?.findItem?.(chosenItem) || null;
    if (chosenKb && pbComp?.itemOrder) {
      for (const [owner, names] of Object.entries(pbComp.itemOrder)) {
        if ((names || []).some((n) => { const g = kb.findItem(n); return g && (g.id === chosenKb.id || normName(g.name) === normName(chosenKb.name)); })) { guideOwner = owner; break; }
      }
    }
    if (!guideOwner && chosenKb && comp?.unitItems) {
      for (const u of comp.units || []) {
        const top = comp.unitItems[u.id] || [];
        if (top.slice(0, 3).some((it) => { const g = kb.findItem(it.item); return g && (g.id === chosenKb.id || normName(g.name) === normName(chosenKb.name)); })) { guideOwner = u.name; break; }
      }
    }
    const preferred = guideOwner || carryName;
    const pickKey = (name) => (name && placements[normName(name)] != null ? normName(name) : null);
    const knownKey = pickKey(preferred) || pickKey(carryName) || Object.keys(placements)[0];
    const knownName =
      knownKey == null
        ? null
        : preferred && normName(preferred) === knownKey
          ? preferred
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
        reason: `Lắp đồ "${chosenItem}" cho ${knownName} ở ô board #${slot + 1}${guideOwner ? " (đúng hướng dẫn comp)" : ""}.`,
      }];
    }
    // No remembered placement (units placed by hand / mid-game) → let vision find item + champion.
    const boardTarget =
      preferred && board.some((u) => normName(u.name) === normName(preferred))
        ? preferred
        : carryName && board.some((u) => normName(u.name) === normName(carryName))
          ? carryName
          : board[0]?.name || null;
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
  }

  // 1) Buy from shop (up to 3): pairs/upgrades FIRST — user rule: "mua các tướng giống nhau để tank, máu linh thú rất quan trọng";
  //    then comp units, then cheap early flex. Buying before placing catches pairs during short PvE planning rounds.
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
    const earlyFlex = (stage <= 2 && cost <= 2) || (stage === 3 && cost <= 1);
    // HP protection: keep the board full early — buy any affordable unit (<=3 cost) while below the unit cap.
    const fillBoard = stage <= 3 && board.length < cap && cost <= 3 && gold >= cost;
    if (!inComp && !isPair && !earlyFlex && !fillBoard) continue;
    const role = unitRole(item.name, roleCtx);
    let score = 0;
    if (owned >= 1) score += 60; // upgrade a copy we already hold (board or bench)
    if (totalCopies >= 2) score += 60; // two identical copies (pair in shop or owned + shop)
    if (inShop >= 2) score += 20; // shop shows 2 identical right now
    if (isPair && role === "tank") score += 15; // pairs of frontline tanks protect tactician HP
    if (inComp) score += 40;
    if (earlyFlex) score += 10;
    if (fillBoard && !isPair && !inComp) score += 5;
    score -= cost;
    candidates.push({ i, item, cost, score, owned, inShop, isPair, inComp, earlyFlex, role });
  }
  candidates.sort((a, b) => b.score - a.score || a.i - b.i);
  for (const c of candidates) {
    if (actions.length >= 3) break;
    // Bench full (9/9): only buy copies that can upgrade a unit we already own (a 3rd copy combines and frees a slot).
    if (benchCount >= 9 && c.owned < 1) continue;
    if (remainingGold - c.cost < reserveBuy) continue;
    remainingGold -= c.cost;
    benchCount += 1;
    const why =
      c.owned >= 1
        ? `có sẵn ${c.owned} con cùng loại — ưu tiên lên sao${c.role === "tank" ? " (tank giữ máu linh thú)" : ""}`
        : c.inShop >= 2
          ? `shop có ${c.inShop} con giống nhau — ưu tiên cặp đôi`
          : c.inComp
            ? "thuộc comp mục tiêu"
            : c.earlyFlex
              ? "giữ linh hoạt đầu trận"
              : "lấp đầy sân giữ máu linh thú";
    actions.push({
      type: "buy",
      shopIndex: c.i,
      name: c.item.name,
      cost: c.cost,
      reason: `Mua ${c.item.name} (ô shop #${c.i + 1}, ${c.cost} vàng) — ${why}.`,
    });
  }
  if (actions.length) return actions;

  // 3) Place wanted units from bench onto the board at their RECOMMENDED position (tank → front rows, carry → back rows).
  if (board.length < cap && bench.length) {
    let benchIndex = bench.findIndex((u) => targetUnits.has(normName(u.name)));
    if (benchIndex < 0 && (stage <= 2 || board.length === 0)) benchIndex = 0;
    if (benchIndex >= 0) {
      const unit = bench[benchIndex];
      const role = unitRole(unit.name, roleCtx);
      const used = usedBoardSlots(memory, board);
      const pref = roleSlotPreference(role);
      const slot = pref.find((s) => !used.has(s)) ?? ALL_SLOTS.find((s) => !used.has(s)) ?? Math.min(board.length, 15);
      return [{
        type: "place",
        benchIndex,
        boardSlot: slot,
        name: unit.name,
        role,
        reason: `Đưa ${unit.name} (${roleLabel(role)}) từ bench #${benchIndex + 1} lên sân ô #${slot + 1} (board ${board.length}/${cap}).`,
      }];
    }
  }

  // 3b) Reposition units we placed earlier: tanks that ended up in the back rows go to the front rows,
  //     carries sitting in the front row move back (only when a free recommended slot exists).
  {
    const used = usedBoardSlots(memory, board);
    for (let i = 0; i < board.length; i++) {
      const key = normName(board[i]?.name);
      if (!key || !Number.isInteger(placements[key])) continue;
      const cur = placements[key];
      const role = unitRole(board[i].name, roleCtx);
      const wrong = (role === "tank" && isBackRowSlot(cur)) || (role === "carry" && isFrontRowSlot(cur));
      if (!wrong) continue;
      const target = roleSlotPreference(role).find((s) => !used.has(s));
      if (target == null) continue;
      return [{
        type: "moveUnit",
        name: board[i].name,
        fromSlot: cur,
        toSlot: target,
        role,
        reason: `Xếp lại ${board[i].name} (${roleLabel(role)}) về ô #${target + 1} (đang ở ô #${cur + 1}).`,
      }];
    }
  }

  // 5) Level up to benchmark (Fast 8 / lvl 7 / Standard... per comp levelling) — fast tempo: no waiting for 50 gold.
  const pbLevel = roundId && pbComp ? playbookBenchmarkLevel(pb, compId, roundId) : null;
  const targetLevel = pbLevel ?? (roundId ? benchmarkLevel(roundId, levelling) : null);
  if (level != null && targetLevel && level < targetLevel) {
    const need = goldToLevel(level, targetLevel, kb.tables);
    if (Number.isFinite(need) && gold >= Math.max(4, need)) {
      // Queue every XP click needed (4 gold = 4 XP each) in ONE iteration instead of 1 click per vision loop.
      const clicks = Math.max(1, Math.min(8, Math.ceil(need / 4)));
      const reason = `Lên cấp ${targetLevel} (đang lv ${level}, ${gold} vàng, cần ~${need} vàng = ${clicks} lần mua XP) — ${roundId}.`;
      return Array.from({ length: clicks }, () => ({ type: "buyXp", reason }));
    }
  }

  // 6) Reroll for 2-star units (user rule: "xoay bài để có tướng 2 sao mà tank khỏe đỡ sút máu linh thú"),
  //    but NEVER wait to reach 50 gold — roll as soon as there is spare gold after buys/items/place/XP.
  const pbRoll = pbComp ? playbookRollRule(pb, compId) : null;
  const rk = (rid) => { const m = String(rid || "").match(/^(\d+)-(\d+)$/); return m ? Number(m[1]) * 10 + Number(m[2]) : null; };
  const curRk = rk(roundId);
  const rollOk = pbRoll
    ? curRk != null && rk(pbRoll.fromRound) != null && curRk >= rk(pbRoll.fromRound) && (level == null || level >= pbRoll.level)
    : stage >= 2;
  const rollFloor = pbRoll ? pbRoll.floorGold : lowHp ? 10 : stage >= 3 ? 16 : 20;
  if (rollOk && gold >= rollFloor) {
    return [{ type: "reroll", reason: `Xoay bài tìm tướng 2 sao (${gold} vàng, lv ${level ?? "?"}, ${roundId || "?"})${pbRoll ? " theo playbook" : ""} — tank khỏe, đỡ mất máu linh thú.` }];
  }

  // 7) Scout the lobby once in a while when there is enough planning time.
  const timeLeft = state.planningTimeLeftSec;
  const canScout = advice.scout?.need && stage >= 2 && (timeLeft == null || timeLeft > 10) && (!memory.lastScoutAt || now - memory.lastScoutAt > 45000);
  if (canScout) {
    const opponentIndex = Number.isInteger(memory.nextOpponent) ? memory.nextOpponent % 8 : 0;
    return [{ type: "scout", opponentIndex, reason: `Soi lobby hàng #${opponentIndex + 1} — ${advice.scout.reason || "cần biết đối thủ"}.` }];
  }

  return wait(900, "Chưa có việc kinh tế cần làm ngay — chờ vòng.");
}
