// Sync MetaTFT knowledge base -> data/kb/*.json
// Filter (per anh ViAn's screenshot 1.png): Ranked, latest patch, Last 3 Days, Diamond+, Top 4 Rate, hide Situational.
// Usage: node scripts/sync-meta.mjs [--force]
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const KB_DIR = path.join(ROOT, "data", "kb");

export const FILTER = Object.freeze({
  queue: "1100",
  days: 3,
  // Must be sorted alphabetically, comma-joined: exactly what the website sends for Diamond+
  ranks: ["CHALLENGER", "DIAMOND", "GRANDMASTER", "MASTER"],
});

const API = "https://api-hc.metatft.com";
const DATA = "https://data.metatft.com";
const HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36",
  origin: "https://www.metatft.com",
  referer: "https://www.metatft.com/",
};

const FRESH_MS = 60 * 60 * 1000;

async function getJson(url) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { headers: HEADERS });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return await r.json();
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export function statsFromPlaces(places, count) {
  // MetaTFT `places` has 9 entries: [1st..8th, totalCount]. Only the first 8 are placements.
  const raw = Array.isArray(places) && places.length ? places : new Array(8).fill(0);
  const p = raw.slice(0, 8);
  const sum = p.reduce((a, b) => a + b, 0);
  const n = Number.isFinite(Number(count)) && Number(count) > 0 ? Number(count) : sum;
  if (!n) return { count: 0, top4Rate: 0, winRate: 0, avgPlace: 8 };
  const top4 = (p[0] + p[1] + p[2] + p[3]) / n;
  const win = p[0] / n;
  const avg = p.reduce((a, v, i) => a + v * (i + 1), 0) / n;
  return { count: n, top4Rate: round4(top4), winRate: round4(win), avgPlace: round4(avg) };
}

function round4(x) {
  return Math.round(x * 10000) / 10000;
}

export function parseUnitsString(s) {
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** MetaTFT joins unit apiNames with "&" in comp_details.early_options / options (e.g. "DA_Annie19&DA_Ashe19"). */
export function parseAmpUnits(s) {
  return String(s || "")
    .split(/[&,]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function parseTraitsString(s) {
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((raw) => {
      const m = raw.match(/^(.*)_(\d+)$/);
      return m ? { id: m[1], count: Number(m[2]) } : { id: raw, count: 1 };
    });
}

/** Website rule (main-C7guarc1.js): situational if name contains "Augment" or a top item with pcnt>=0.5 is an Emblem. */
export function isSituational(cluster, itemsById) {
  if (String(cluster.name_string || "").includes("Augment")) return true;
  for (const t of cluster.top_itemNames || []) {
    if ((t.pcnt ?? 0) < 0.5) continue;
    const it = itemsById[t.itemNames];
    if (it && (it.tags || []).includes("Emblem")) return true;
  }
  return false;
}

async function mapLimit(arr, limit, fn) {
  const out = new Array(arr.length);
  let i = 0;
  const workers = new Array(Math.min(limit, arr.length)).fill(0).map(async () => {
    while (i < arr.length) {
      const idx = i++;
      out[idx] = await fn(arr[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function runSync({ force = false, log = console.log } = {}) {
  const metaPath = path.join(KB_DIR, "meta.json");
  let oldMeta = null;
  if (await exists(metaPath)) {
    try {
      oldMeta = JSON.parse(await fs.readFile(metaPath, "utf8"));
    } catch {
      oldMeta = null;
    }
  }
  if (!force && oldMeta && Date.now() - oldMeta.syncedAt < FRESH_MS && (await exists(path.join(KB_DIR, "comps.json")))) {
    log(`[sync] KB còn mới (${Math.round((Date.now() - oldMeta.syncedAt) / 60000)} phút) — bỏ qua. Dùng --force để sync lại.`);
    return oldMeta;
  }

  log("[sync] 1/8 latest cluster…");
  const clusterInfo = await getJson(`${API}/tft-comps-api/latest_cluster_id`);
  const set = clusterInfo.tft_set;
  const clusterId = clusterInfo.cluster_id;

  const q = `queue=${FILTER.queue}`;
  const ranksParam = FILTER.ranks.join(",");

  log("[sync] 2/8 lookups + game tables + patch…");
  const [lookups, lookupsVi, tablesRaw, games, compsData, compsStats] = await Promise.all([
    getJson(`${DATA}/lookups/${set}_latest_en_us.json`),
    getJson(`${DATA}/lookups/${set}_latest_vi_vn.json`).catch(() => null), // Vietnamese client names (traits/items/augments)
    getJson(`${DATA}/lookups/latest_${set}_tables.json`),
    getJson(`${API}/tft-stat-api/games?days=${FILTER.days}`),
    getJson(`${API}/tft-comps-api/comps_data?${q}`),
    getJson(`${API}/tft-comps-api/comps_stats?days=${FILTER.days}&${q}&rank=${ranksParam}&cluster_id=${clusterId}`),
  ]);

  const patch = detectLatestPatch(games);
  const viName = (list) => Object.fromEntries((list || []).map((x) => [x.apiName, x.name]));
  const vi = {
    units: viName(lookupsVi?.units),
    traits: viName(lookupsVi?.traits),
    items: viName(lookupsVi?.items),
    augments: viName(lookupsVi?.augments),
  };
  const unitById = Object.fromEntries((lookups.units || []).map((u) => [u.apiName, u]));
  const traitById = Object.fromEntries((lookups.traits || []).map((t) => [t.apiName, t]));
  const itemById = Object.fromEntries((lookups.items || []).map((it) => [it.apiName, it]));
  const augmentById = Object.fromEntries((lookups.augments || []).map((a) => [a.apiName, a]));

  const detail = compsData?.results?.data?.cluster_details || {};
  const statsArr = compsStats?.results || [];
  const statsByCluster = {};
  for (const row of statsArr) {
    if (!row || !row.cluster) continue;
    statsByCluster[String(row.cluster)] = row;
  }

  const allClusterIds = Object.keys(detail);
  const totalCount = Object.values(statsByCluster).reduce((a, r) => a + (r.count || 0), 0);
  const gamesCount = totalCount / 8 || 1;

  log(`[sync] 3/8 chi tiết ${allClusterIds.length} comp…`);
  const [compDetails, compAugTiers, augTiersRaw, unitStatsRaw, percentilesRaw] = await Promise.all([
    mapLimit(allClusterIds, 5, async (id) => {
      try {
        const j = await getJson(`${API}/tft-comps-api/comp_details?comp=${id}&cluster_id=${clusterId}`);
        return [id, j.results || {}];
      } catch (e) {
        log(`[sync]   ! comp_details ${id} lỗi: ${e.message}`);
        return [id, {}];
      }
    }),
    getJson(`${API}/tft-comps-api/comp_augment_tiers?cluster_id=${clusterId}`).catch(() => null),
    getJson(`${API}/tft-stat-api/augments_tiers`).catch(() => null),
    getJson(`${API}/tft-stat-api/units?days=${FILTER.days}&${q}&rank=${ranksParam}`).catch(() => null),
    getJson(`${API}/tft-stat-api/percentiles`).catch(() => null),
  ]);
  const detailsById = Object.fromEntries(compDetails);

  // comp_augment_tiers may require ?comp= per comp on some deployments
  let compAugMap = compAugTiers?.results || {};
  if (!Object.keys(compAugMap).length) {
    log("[sync]   comp_augment_tiers trả rỗng — thử gọi từng comp…");
    const rows = await mapLimit(allClusterIds.slice(0, 1), 1, async (id) => {
      const j = await getJson(`${API}/tft-comps-api/comp_augment_tiers?cluster_id=${clusterId}&comp=${id}`);
      return j.results || {};
    });
    compAugMap = rows[0] || {};
  }

  // ---- comps.json ----
  log("[sync] 4/8 ghép comps…");
  const comps = [];
  for (const id of allClusterIds) {
    const c = detail[id];
    const statsRow = statsByCluster[id];
    if (!statsRow || !statsRow.count) continue;
    const d = detailsById[id] || {};
    const units = parseUnitsString(c.units_string).map((uid) => {
      const u = unitById[uid];
      return { id: uid, name: u?.name || uid, nameVi: vi.units[uid] || null, cost: u?.cost ?? 0 };
    });
    const traits = parseTraitsString(c.traits_string).map((t) => ({
      id: t.id,
      name: traitById[t.id]?.name || t.id,
      nameVi: vi.traits[t.id] || null,
      count: t.count,
    }));
    const buildsByUnit = {};
    for (const b of c.builds || []) {
      const arr = (buildsByUnit[b.unit] ||= []);
      arr.push({
        items: (b.buildName || []).map((iid) => itemById[iid]?.name || iid),
        itemIds: b.buildName || [],
        count: b.count || 0,
        avg: b.avg ?? null,
        score: b.score ?? null,
        placeChange: b.place_change ?? null,
      });
    }
    for (const k of Object.keys(buildsByUnit)) buildsByUnit[k].sort((a, b) => b.count - a.count);
    for (const k of Object.keys(buildsByUnit)) buildsByUnit[k] = buildsByUnit[k].slice(0, 3);

    // Per-unit item stats inside this comp (from comp_details.itemNames) — the real "best items for carry".
    const unitItems = {};
    for (const it of d.itemNames || []) {
      for (const urow of it.units || []) {
        const uid = urow.units;
        if (!uid) continue;
        (unitItems[uid] ||= []).push({
          item: itemById[it.itemNames]?.name || it.itemNames,
          itemId: it.itemNames,
          count: urow.count || 0,
          avg: urow.avg ?? null,
          pick: urow.unit_pick ?? null,
        });
      }
    }
    for (const k of Object.keys(unitItems)) {
      unitItems[k].sort((a, b) => b.count - a.count);
      unitItems[k] = unitItems[k].slice(0, 4);
    }

    const earlyOptions = {};
    for (const [lvl, arr] of Object.entries(d.early_options || {})) {
      earlyOptions[lvl] = (arr || [])
        .slice()
        .sort((a, b) => (b.count || 0) - (a.count || 0))
        .slice(0, 4)
        .map((e) => {
          const ids = parseAmpUnits(e.unit_list);
          return {
            units: ids.map((uid) => unitById[uid]?.name || uid),
            unitIds: ids,
            count: e.count || 0,
            avg: e.avg ?? null,
            win: e.win ?? null,
          };
        });
    }

    const title = d.proComps?.[0]?.content?.metadata?.title || null;
    const scoredNames = c.name || [];
    const carryIds = scoredNames.filter((n) => n.type === "unit").map((n) => n.name).filter((uid) => unitById[uid]);
    comps.push({
      id: String(id),
      name: buildDisplayName(c, unitById, traitById),
      title,
      carryIds,
      mainTraitIds: scoredNames.filter((n) => n.type === "trait").map((n) => n.name),
      levelling: c.levelling || "Standard",
      difficulty: c.difficulty ?? null,
      situational: isSituational(c, itemById),
      stats: { ...statsFromPlaces(statsRow.places, statsRow.count), pickRate: round4(statsRow.count / gamesCount) },
      units,
      traits,
      builds: buildsByUnit,
      unitItems,
      topItems: (c.top_itemNames || []).slice(0, 8).map((t) => ({
        id: t.itemNames,
        name: itemById[t.itemNames]?.name || t.itemNames,
        count: t.count || 0,
        avg: t.avg ?? null,
        pcnt: t.pcnt ?? null,
      })),
      stars: (c.stars || []).map((uid) => unitById[uid]?.name || uid),
      stars4: (c.stars_4 || []).map((uid) => unitById[uid]?.name || uid),
      earlyOptions,
      levelPlan: {
        levels: d.levels || [],
        rerolls: d.rerolls || {},
        finalLevels: d.final_levels || [],
        positioning: d.positioning || null,
      },
      topAugments: (c.top_augments || []).slice(0, 8).map((a) => ({
        id: a.aug || a.id || a.name,
        name: augmentById[a.aug || a.id]?.name || a.aug || a.name || null,
        count: a.count ?? null,
        avg: a.avg ?? null,
      })),
    });
  }
  comps.sort((a, b) => b.stats.top4Rate - a.stats.top4Rate);

  // ---- augments.json ----
  log("[sync] 5/8 augments + tier…");
  const globalTiers = {};
  const tierContent = augTiersRaw?.content?.content || {};
  for (const row of tierContent.tierList || []) {
    for (const item of row.content || []) {
      if (item.type && item.type !== "augment") continue;
      globalTiers[item.id] = { tier: row.label, tags: (tierContent.tags?.[item.id] || "").split(",").filter(Boolean) };
    }
  }
  const augmentOverrides = collectAugmentOverrides(tablesRaw);
  const augments = (lookups.augments || []).map((a) => ({
    id: a.apiName,
    name: a.name,
    nameVi: vi.augments[a.apiName] || null,
    desc: a.desc || "",
    rarity: a.rarity || null,
    tags: a.tags || [],
    manualTags: a.manual_tags || [],
    associatedTraits: a.associatedTraits || [],
    tiers: globalTiers[a.apiName]?.tier || null,
    tierTags: globalTiers[a.apiName]?.tags || [],
    ...(augmentOverrides[a.apiName] ? { roundTiers: augmentOverrides[a.apiName] } : {}),
  }));

  // ---- comp-augments.json ----
  const compAugments = {};
  for (const [cid, row] of Object.entries(compAugMap)) {
    const map = {};
    for (const a of row.augments || []) map[a.id] = a.tier;
    compAugments[cid] = map;
  }

  // ---- units.json ----
  log("[sync] 6/8 units + traits + items…");
  const unitStatsByUnit = {};
  for (const r of unitStatsRaw?.results || []) {
    if (r.unit) unitStatsByUnit[r.unit] = statsFromPlaces(r.places);
  }
  const units = {};
  for (const u of lookups.units || []) {
    units[u.apiName] = {
      id: u.apiName,
      name: u.name,
      nameVi: vi.units[u.apiName] || null,
      cost: u.cost ?? 0,
      traits: u.traitApiNames || u.traits || [],
      stats: unitStatsByUnit[u.apiName] || null,
    };
  }
  const traits = {};
  for (const t of lookups.traits || []) {
    traits[t.apiName] = {
      id: t.apiName,
      name: t.name,
      nameVi: vi.traits[t.apiName] || null,
      desc: (t.desc || "").slice(0, 400),
      type: t.type || null,
      effects: (t.effects || []).map((e) => ({ minUnits: e.minUnits, maxUnits: e.maxUnits, variables: e.variables || {} })),
    };
  }
  const items = {};
  for (const it of lookups.items || []) {
    items[it.apiName] = {
      id: it.apiName,
      name: it.name,
      nameVi: vi.items[it.apiName] || null,
      desc: (it.desc || "").slice(0, 600),
      tags: it.tags || [],
      composition: it.composition || [],
      isEmblem: (it.tags || []).includes("Emblem"),
    };
  }

  // ---- tables.json (trimmed to what the advisor needs) ----
  const tables = {
    set,
    patch,
    stages: tablesRaw.stages || [],
    augmentRounds: tablesRaw.augmentRounds || [],
    carouselRounds: tablesRaw.carouselRounds || [],
    augmentTierDistribution: tablesRaw.augmentTierDistribution || null,
    overtimeStats: tablesRaw.overtimeStats || null,
    shopOdds: tablesRaw.shopOdds || null,
    expPerLevel: tablesRaw.expPerLevel || null,
    passiveIncome: tablesRaw.passiveIncome || null,
    winStreakIncome: tablesRaw.winStreakIncome || null,
    lossStreakIncome: tablesRaw.lossStreakIncome || null,
    shopPool: tablesRaw.shopPool || null,
    unitCost: tablesRaw.unitCost || null,
    starMultipliers: tablesRaw.starMultipliers || null,
    threeStarBonuses: tablesRaw.threeStarBonuses || null,
  };

  // ---- percentiles.json (optional tempo reference) ----
  const percentiles = {};
  for (const p of percentilesRaw?.percentiles || []) {
    if (String(p.queue) !== FILTER.queue) continue;
    percentiles[String(p.last_round)] = {
      boardStrength: safeParse(p.board_strength),
      damage: safeParse(p.damage),
    };
  }

  // ---- write ----
  log("[sync] 7/8 ghi file…");
  await fs.mkdir(KB_DIR, { recursive: true });
  const meta = {
    syncedAt: Date.now(),
    set,
    clusterId,
    patch,
    filter: { queue: "1100", queueLabel: "Ranked", days: FILTER.days, daysLabel: "Last 3 Days", ranks: FILTER.ranks, rankLabel: "Diamond+", sort: "Top 4 Rate", hideSituational: true },
    counts: { comps: comps.length, situational: comps.filter((c) => c.situational).length, augments: augments.length, units: Object.keys(units).length },
  };
  const write = (name, data) => fs.writeFile(path.join(KB_DIR, name), JSON.stringify(data));
  await Promise.all([
    write("meta.json", meta),
    write("comps.json", { generatedAt: meta.syncedAt, set, patch, comps }),
    write("augments.json", { generatedAt: meta.syncedAt, augments }),
    write("comp-augments.json", { generatedAt: meta.syncedAt, compAugments }),
    write("units.json", { generatedAt: meta.syncedAt, units }),
    write("traits.json", { generatedAt: meta.syncedAt, traits }),
    write("items.json", { generatedAt: meta.syncedAt, items }),
    write("tables.json", tables),
    write("percentiles.json", { generatedAt: meta.syncedAt, percentiles }),
  ]);
  log(`[sync] 8/8 xong: set ${set}, patch ${patch}, ${comps.length} comp (ẩn ${meta.counts.situational} situational), ${augments.length} augment, ${meta.counts.units} unit → ${KB_DIR}`);
  return meta;
}

export function detectLatestPatch(gamesJson) {
  const rows = gamesJson?.games || [];
  // day 0 = most recent day in the payload; compare patches within that day for ranked queue
  const ranked = rows.filter((r) => r.srq && r.srq[2] === FILTER.queue);
  if (!ranked.length) return null;
  const minDay = Math.min(...ranked.map((r) => r.day));
  const totals = {};
  for (const r of ranked) {
    if (r.day !== minDay) continue;
    const p = (r.patch || []).join("");
    totals[p] = (totals[p] || 0) + (r.count || 0);
  }
  const best = Object.entries(totals).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

function collectAugmentOverrides(tablesRaw) {
  // optional: some sets expose augment tier by round in tables.mechanics; keep flexible
  const out = {};
  const src = tablesRaw?.augmentTierDistribution;
  if (src?.byRound && typeof src.byRound === "object") return src.byRound;
  return out;
}

function safeParse(v) {
  if (typeof v !== "string") return v ?? null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

export function buildDisplayName(cluster, unitById, traitById) {
  const scored = cluster.name || [];
  const traits = scored.filter((n) => n.type === "trait").slice(0, 2).map((n) => traitById[n.name]?.name || n.name);
  const units = scored.filter((n) => n.type === "unit").slice(0, 2).map((n) => unitById[n.name]?.name || n.name);
  const parts = [...traits, ...units].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  return parseUnitsString(cluster.name_string).map((id) => unitById[id]?.name || id).slice(0, 3).join(" · ");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const force = process.argv.includes("--force");
  runSync({ force }).catch((e) => {
    console.error("[sync] LỖI:", e.message);
    process.exit(1);
  });
}
