// Knowledge base loader + name lookup helpers.
import fs from "node:fs";
import path from "node:path";
import { KB_DIR } from "./config.mjs";
import { log } from "./logger.mjs";

export function normName(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function readJson(dir, name, fallback = null) {
  const p = path.join(dir, name);
  if (!fs.existsSync(p)) return fallback;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

export function kbExists(dir = KB_DIR) {
  return fs.existsSync(path.join(dir, "comps.json")) && fs.existsSync(path.join(dir, "meta.json"));
}

/** Load KB from disk into a query-friendly object. Pure sync (files are a few MB). */
export function loadKb(dir = KB_DIR) {
  const meta = readJson(dir, "meta.json");
  const compsFile = readJson(dir, "comps.json");
  const augFile = readJson(dir, "augments.json", { augments: [] });
  const compAugFile = readJson(dir, "comp-augments.json", { compAugments: {} });
  const unitsFile = readJson(dir, "units.json", { units: {} });
  const traitsFile = readJson(dir, "traits.json", { traits: {} });
  const itemsFile = readJson(dir, "items.json", { items: {} });
  const tables = readJson(dir, "tables.json", {});
  const percentilesFile = readJson(dir, "percentiles.json", { percentiles: {} });
  if (!meta || !compsFile) throw new Error(`KB chưa có trong ${dir}. Chạy "npm run sync" trước.`);

  const comps = compsFile.comps || [];
  const activeComps = comps.filter((c) => !c.situational).slice();

  // Index English + Vietnamese names (the game client of anh ViAn is Vietnamese).
  const addAlias = (map, name, value) => {
    const k = normName(name);
    if (!k) return;
    if (!map.has(k)) map.set(k, []);
    if (!map.get(k).includes(value)) map.get(k).push(value);
  };

  const unitsById = unitsFile.units || {};
  const unitsByName = new Map();
  for (const u of Object.values(unitsById)) {
    addAlias(unitsByName, u.name, u);
    addAlias(unitsByName, u.nameVi, u);
  }

  const traitsById = traitsFile.traits || {};
  const traitsByName = new Map();
  for (const t of Object.values(traitsById)) {
    addAlias(traitsByName, t.name, t);
    addAlias(traitsByName, t.nameVi, t);
  }

  const itemsById = itemsFile.items || {};
  const itemsByName = new Map();
  for (const it of Object.values(itemsById)) {
    addAlias(itemsByName, it.name, it);
    addAlias(itemsByName, it.nameVi, it);
  }

  const augments = augFile.augments || [];
  const augById = Object.fromEntries(augments.map((a) => [a.id, a]));
  const augByName = new Map();
  for (const a of augments) {
    addAlias(augByName, a.name, a);
    addAlias(augByName, a.nameVi, a);
  }
  const compAugments = compAugFile.compAugments || {};

  // Precompute per-comp helper maps (normalized names)
  const compIndex = new Map();
  for (const c of comps) {
    c._unitKeys = new Set((c.units || []).map((u) => normName(u.name)));
    c._traitKeys = new Map((c.traits || []).map((t) => [normName(t.name), t.count || 1]));
    compIndex.set(String(c.id), c);
  }

  const kb = {
    dir,
    meta,
    tables,
    comps,
    activeComps,
    augments,
    augById,
    augByName,
    compAugments,
    unitsById,
    unitsByName,
    traitsById,
    traitsByName,
    itemsById,
    itemsByName,
    percentiles: percentilesFile.percentiles || {},
    compIndex,

    getComp(id) {
      return compIndex.get(String(id)) || null;
    },

    findUnit(name) {
      if (!name) return null;
      const k = normName(name);
      if (unitsByName.has(k)) return unitsByName.get(k)[0];
      // partial match: e.g. "Seraphine Indie" vs "Seraphine"
      for (const [uk, arr] of unitsByName) {
        if (uk && (k === uk || k.startsWith(uk + " ") || uk.startsWith(k + " "))) return arr[0];
      }
      return null;
    },

    findAugment(name) {
      if (!name) return null;
      const k = normName(name);
      if (augByName.has(k)) return augByName.get(k)[0];
      // e.g. "The Drop" vs "The Drop II" or "Bronze for Life II"
      for (const [ak, arr] of augByName) {
        if (!ak) continue;
        if (k === ak || k === ak.replace(/ (i|ii|iii|iv)$/, "") || ak === k.replace(/ (i|ii|iii|iv)$/, "")) return arr[0];
      }
      return null;
    },

    findTrait(name) {
      const arr = traitsByName.get(normName(name));
      return arr ? arr[0] : null;
    },

    findItem(name) {
      const k = normName(name);
      if (itemsByName.has(k)) return itemsByName.get(k)[0];
      for (const [ik, arr] of itemsByName) {
        if (ik && (k === ik || k.startsWith(ik + " ") || ik.startsWith(k + " "))) return arr[0];
      }
      return null;
    },
  };

  // Normalized name lists for prompts
  kb.reference = {
    unitNames: [...new Set(Object.values(unitsById).map((u) => u.name))].sort(),
    augmentNames: [...new Set(augments.map((a) => a.name))].sort(),
    traitNames: [...new Set(Object.values(traitsById).map((t) => t.name))].sort(),
    itemNames: [...new Set(Object.values(itemsById).map((i) => i.name))].sort(),
  };

  log.ok("loadKb()", "KB đã nạp", { dir, set: meta.set, patch: meta.patch, comps: comps.length, active: activeComps.length, augments: augments.length, units: Object.keys(unitsById).length });
  return kb;
}
