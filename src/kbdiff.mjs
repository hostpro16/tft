// Knowledge-base diff for the "Nạp tri thức" report: what changed between two syncs.
import { log } from "./logger.mjs";

export function diffKb(oldKb, newKb) {
  const o = summarize(oldKb);
  const n = summarize(newKb);
  const oldIds = new Set(o.comps.map((c) => c.id));
  const newIds = new Set(n.comps.map((c) => c.id));

  const addedComps = n.comps.filter((c) => !oldIds.has(c.id)).map((c) => c.name);
  const removedComps = o.comps.filter((c) => !newIds.has(c.id)).map((c) => c.name);
  const oldById = new Map(o.comps.map((c) => [c.id, c]));
  const newById = new Map(n.comps.map((c) => [c.id, c]));

  const movedUp = [];
  const movedDown = [];
  let top4Changed = 0;
  for (const c of n.comps) {
    const prev = oldById.get(c.id);
    if (!prev) continue;
    const delta = (c.top4Rate ?? 0) - (prev.top4Rate ?? 0);
    if (Math.abs(delta) >= 0.01) top4Changed++;
    if (delta >= 0.02) movedUp.push({ name: c.name, delta });
    if (delta <= -0.02) movedDown.push({ name: c.name, delta });
  }
  movedUp.sort((a, b) => b.delta - a.delta);
  movedDown.sort((a, b) => a.delta - b.delta);

  const oldRank = rankMap(o.comps);
  const newRank = rankMap(n.comps);
  const rankChanges = [];
  for (const c of n.comps) {
    if (!oldRank.has(c.id)) continue;
    const d = oldRank.get(c.id) - newRank.get(c.id); // positive = moved up
    if (Math.abs(d) >= 3) rankChanges.push({ name: c.name, from: oldRank.get(c.id), to: newRank.get(c.id) });
  }
  rankChanges.sort((a, b) => Math.abs(b.from - b.to) - Math.abs(a.from - a.to));

  const augmentTierChanges = diffMaps(o.augmentTiers, n.augmentTiers);

  const patchChanged = oldKb?.meta?.patch !== newKb?.meta?.patch;
  const setChanged = oldKb?.meta?.set !== newKb?.meta?.set;
  const firstSync = !oldKb?.meta?.syncedAt;

  const top5New = n.comps.slice(0, 5).map((c) => `${c.name} (${(c.top4Rate * 100).toFixed(1)}%)`);

  const lines = [];
  if (firstSync) {
    lines.push(`Lần đầu nạp: ${n.comps.length} comp${n.situational ? ` (ẩn ${n.situational} situational)` : ""}, ${n.augmentCount} augment, patch ${n.patch || "?"}.`);
  } else {
    if (setChanged) lines.push(`Đổi set: ${oldKb.meta.set} → ${newKb.meta.set}`);
    if (patchChanged) lines.push(`Patch mới: ${oldKb.meta.patch} → ${newKb.meta.patch}`);
    if (!patchChanged && !setChanged && !addedComps.length && !removedComps.length && !top4Changed && !augmentTierChanges.length) {
      lines.push("Không có gì mới đáng kể — kho tri thức vẫn khớp meta hiện tại.");
    }
    if (addedComps.length) lines.push(`Comp mới (${addedComps.length}): ${addedComps.slice(0, 5).join(", ")}`);
    if (removedComps.length) lines.push(`Comp rớt khỏi meta (${removedComps.length}): ${removedComps.slice(0, 5).join(", ")}`);
    if (top4Changed) lines.push(`${top4Changed} comp đổi Top4 Rate ≥ 1%.`);
    if (movedUp.length) lines.push(`Tăng mạnh: ${movedUp.slice(0, 4).map((x) => `${x.name} (+${(x.delta * 100).toFixed(1)}%)`).join(", ")}`);
    if (movedDown.length) lines.push(`Giảm mạnh: ${movedDown.slice(0, 4).map((x) => `${x.name} (${(x.delta * 100).toFixed(1)}%)`).join(", ")}`);
    if (rankChanges.length) lines.push(`Đổi hạng (≥3 bậc): ${rankChanges.slice(0, 5).map((x) => `${x.name} #${x.from}→#${x.to}`).join(", ")}`);
    if (augmentTierChanges.length) lines.push(`${augmentTierChanges.length} augment đổi tier: ${augmentTierChanges.slice(0, 5).map((x) => `${x.name} ${x.from}→${x.to}`).join(", ")}`);
  }

  log.ok("diffKb()", "so sánh KB xong", { firstSync, patchChanged, setChanged, added: addedComps.length, removed: removedComps.length, augmentTierChanges: augmentTierChanges.length });
  return {
    firstSync,
    setChanged,
    patchChanged,
    oldPatch: oldKb?.meta?.patch || null,
    newPatch: newKb?.meta?.patch || null,
    addedComps,
    removedComps,
    movedUp: movedUp.slice(0, 8),
    movedDown: movedDown.slice(0, 8),
    rankChanges: rankChanges.slice(0, 8),
    augmentTierChanges: augmentTierChanges.slice(0, 20),
    top5: top5New,
    lines,
    counts: { comps: n.comps.length, situational: n.situational, augments: n.augmentCount, units: n.unitCount },
  };
}

function summarize(kb) {
  if (!kb) return { comps: [], augmentTiers: new Map(), situational: 0, augmentCount: 0, unitCount: 0, patch: null };
  const comps = (kb.activeComps || kb.comps || []).map((c) => ({ id: String(c.id), name: c.name, top4Rate: c.stats?.top4Rate ?? 0 }));
  const augmentTiers = new Map();
  for (const a of kb.augments || []) {
    if (a.tiers) augmentTiers.set(a.id, { name: a.name, tier: a.tiers });
  }
  const all = kb.comps || [];
  return {
    comps,
    augmentTiers,
    situational: all.filter((c) => c.situational).length,
    augmentCount: (kb.augments || []).length,
    unitCount: Object.keys(kb.unitsById || {}).length,
    patch: kb.meta?.patch || null,
  };
}

function rankMap(comps) {
  const m = new Map();
  [...comps].sort((a, b) => b.top4Rate - a.top4Rate).forEach((c, i) => m.set(c.id, i + 1));
  return m;
}

function diffMaps(oldMap, newMap) {
  const out = [];
  for (const [id, nv] of newMap) {
    const ov = oldMap.get(id);
    if (ov && ov.tier !== nv.tier) out.push({ id, name: nv.name, from: ov.tier, to: nv.tier });
  }
  return out;
}
