// Electron main: overlay window, global hotkeys, screen capture, sync KB, analyze + auto-play pipeline.
// Every step is logged with its step id + function name to data/logs/app.log (see src/logger.mjs).
import { app, BrowserWindow, globalShortcut, desktopCapturer, screen, ipcMain, Menu, nativeImage } from "electron";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ROOT, KB_DIR, SESSIONS_DIR, OPENCODE, HOTKEYS } from "./config.mjs";
import { loadKb, kbExists } from "./kb.mjs";
import { analyze as runAdvisor, normalizeState, recordScoutPlayer } from "./advisor.mjs";
import { newSession, saveSession, pruneOldSessions } from "./session.mjs";
import { diffKb } from "./kbdiff.mjs";
import { parseScreen, parseScout, narrate, routeInfo, locateAugments, locateCarouselPick, locateEquip, readItemColumn } from "./vision.mjs";
import { sleep } from "./opencode.mjs";
import { log, traced } from "./logger.mjs";
import { createRunGuard } from "./run-guard.mjs";
import { pickCaptureSource, hideOverlayDelay, TFT_WINDOW_RE } from "./capture-plan.mjs";
import { clampToWorkArea } from "./window-bounds.mjs";
import { loadLayout, shopSlot, augmentSlot, benchSlot, boardSlot, itemSlot, opponentAvatar } from "./game-layout.mjs";
import { runMediaGc } from "./media-gc.mjs";
import { startMatch, recordEvent, finalizeMatch, nextMatchNumber, listMatches, countLessons, pruneHistory, maxRoundId, HISTORY_DIR } from "./history.mjs";
import { consumePreparedMatch, readPreparedMatch } from "./match-setup.mjs";
import { runAutoplayLoop } from "./autoplay-runner.mjs";
import { InputTracker, buildLearnSummary } from "./learn-recorder.mjs";
import { ensureLearnDir, createLearnWriter, pruneLearnShots } from "./learn-store.mjs";
import { detectItemSlotsFromBitmap, mergeItemsWithSlots, itemsFromSlotMap } from "./item-detect.mjs";
import * as input from "./input-win.mjs";
import { inputAllowed, scaleGrid, validateClick, validateDrag, validateKey, gameTitleOk } from "./action-safety.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let win = null;
let kb = null;
let session = newSession();
let lastState = null;
let busy = false; // analyze/scout running
let syncing = false; // KB sync running (does NOT block analyze — "ấn phân tích là chạy luôn")
let scoutWatchCancel = false;
let lastSyncReport = null;
let lastRoute = null; // last AI provider/model that answered (shown on overlay)
let autoplayActive = false;
let lastAutoFocusAt = 0;
let learnActive = false;
let learn = null;
const LEARN_SHOT_MS = Math.max(2000, Number(process.env.TFT_LEARN_SHOT_MS) || 6000);
const LEARN_SNAP_MS = Math.max(2000, Number(process.env.TFT_LEARN_SNAP_MS) || 5000);
const LEARN_COMBAT_SNAP_MS = Math.max(3000, Number(process.env.TFT_LEARN_COMBAT_SNAP_MS) || 8000);
const LEARN_MAX_SHOTS = Math.max(10, Number(process.env.TFT_LEARN_MAX_SHOTS) || 300);
const LEARN_VISION = process.env.TFT_LEARN_VISION !== "0";
const LEARN_TRACKED_VKS = [
  ...Array.from({ length: 10 }, (_, i) => 0x30 + i),
  ...Array.from({ length: 26 }, (_, i) => 0x41 + i),
  0x20, 0x0d, 0x09, 0x1b, 0x25, 0x26, 0x27, 0x28, 0x10, 0x11, 0x12,
];
let autoplayLoopPromise = null;
let lastScoutAvatar = null;
const runGuard = createRunGuard();
const autoGuard = createRunGuard();
const layout = loadLayout();
const DRY = process.env.TFT_AUTOPLAY_DRY === "1";
let matchNumber = null;
let matchStarted = false;
let matchFinalized = true;
let matchStats = null;
let lastMediaGc = 0;

const cancelError = () => Object.assign(new Error("cancelled"), { cancelled: true });
const actionsFileFor = (s = session) => path.join(SESSIONS_DIR, s.id, "actions.jsonl");

function send(payload) {
  try {
    if (win && !win.isDestroyed()) win.webContents.send("tft:event", payload);
  } catch (e) {
    log.warn("send()", "webContents.send lỗi", { type: payload?.type, error: String(e?.message || e) });
  }
}

async function mediaGc(reason = "manual", force = false) {
  const now = Date.now();
  if (!force && reason === "capture" && now - lastMediaGc < 60000) return null;
  lastMediaGc = now;
  try {
    const res = await runMediaGc(SESSIONS_DIR, undefined, { log });
    if (res?.deleted) log.info("mediaGc()", `dọn ảnh cũ (${reason}): xoá ${res.deleted}, còn ${res.keptFiles} ảnh / ${Math.round(res.keptBytes / 1024 / 1024 * 10) / 10}MB`, res);
    return res;
  } catch (e) {
    log.warn("mediaGc()", "dọn ảnh lỗi: " + (e?.message || e), { reason });
    return null;
  }
}

function applyPreparedMatchIfAny() {
  const p = consumePreparedMatch();
  if (!p) return false;
  if (autoplayActive) stopAutoplay("setup ván mới");
  if (learnActive) stopLearn("setup ván mới");
  runGuard.cancel("setup-new-game");
  scoutWatchCancel = true;
  finishMatch("setup ván mới");
  session = newSession(p.requestedAt || Date.now());
  if (p.sessionId) session.id = p.sessionId;
  lastState = null;
  matchStarted = false;
  matchFinalized = true;
  matchStats = null;
  matchNumber = Number.isFinite(Number(p.matchNumber)) ? Number(p.matchNumber) : null;
  saveSession(session).catch(() => {});
  log.step("setup", "applyPreparedMatchIfAny()", "áp dụng SETUP VÁN MỚI từ marker", { matchNumber, sessionId: session.id, requestedAt: p.requestedAt, note: p.note || null, lessonsCount: countLessons() });
  send({ type: "new-game", kbInfo: kbInfo(), matchNumber });
  if (matchNumber) send({ type: "match", matchNumber, matchId: session.id, previousMatches: Math.max(0, matchNumber - 1), lessonsCount: countLessons() });
  send({ type: "notice", text: `🆕 Đã setup Ván #${matchNumber ?? "?"} — vào trận rồi bấm Auto-play / F10 nha anh.` });
  return true;
}

function ensureMatchRecord() {
  if (matchStarted) return null;
  matchStarted = true;
  matchFinalized = false;
  matchStats = { iterations: 0, actions: {}, errors: 0, screens: {} };
  try {
    const n = Number.isFinite(matchNumber) ? matchNumber : nextMatchNumber();
    matchNumber = n;
    const started = { sessionId: session.id, matchNumber: n, startedAt: session.startedAt || Date.now(), kbPatch: kb?.meta?.patch || null };
    startMatch(started).then((m) => {
      log.info("history", "bắt đầu ghi lịch sử ván", { matchNumber: m.matchNumber, matchId: session.id, previousMatches: m.previousMatches, lessonsCount: m.lessonsCount, dir: m.dir, index: m.indexFile });
      send({ type: "match", matchNumber: m.matchNumber, matchId: session.id, previousMatches: m.previousMatches, lessonsCount: m.lessonsCount });
    }).catch((e) => log.warn("history", "không ghi được match.json: " + (e?.message || e)));
    return { matchNumber: n, sessionId: session.id };
  } catch (e) {
    log.warn("history", "ensureMatchRecord lỗi: " + (e?.message || e));
    return { matchNumber: null, sessionId: session.id };
  }
}

function trackState(state, source = "auto") {
  if (!matchStarted) return;
  const st = (matchStats ||= { iterations: 0, actions: {}, errors: 0, screens: {} });
  st.iterations = (st.iterations || 0) + 1;
  st.screens[state.screenType || "other"] = (st.screens[state.screenType || "other"] || 0) + 1;
  st.maxRound = maxRoundId(st.maxRound, state.roundId);
  recordEvent(session.id, {
    type: "state", source, iter: st.iterations, screenType: state.screenType || "other", roundId: state.roundId || null,
    stage: state.stage ?? null, level: state.level ?? null, gold: state.gold ?? null, hp: state.hp ?? null, timeLeft: state.planningTimeLeftSec ?? null,
    shop: (state.shop || []).map((u) => u.name), board: (state.board || []).map((u) => u.name), bench: (state.bench || []).map((u) => u.name),
    items: state.items || [], offered: (state.augmentsOffered || []).map((a) => a.name),
  });
  if ((state.screenType || "other") === "other") st.screens.other = st.screens.other || 0;
}

function finishMatch(reason = "dừng") {
  if (!matchStarted || matchFinalized) return null;
  matchFinalized = true;
  const sid = session.id;
  const stats = matchStats || {};
  const snapshot = lastState;
  try {
    finalizeMatch({ sessionId: sid, reason, state: snapshot, stats, actionsFile: actionsFileFor() })
      .then((m) => {
        if (m) log.ok("history", "chốt lịch sử ván", { matchId: sid, matchNumber: m.matchNumber, reason, index: m.indexFile, stats });
        mediaGc("match-end", true).catch(() => {});
      })
      .catch((e) => log.warn("history", "lỗi chốt lịch sử ván: " + (e?.message || e)));
  } catch (e) {
    log.warn("history", "finishMatch lỗi: " + (e?.message || e));
  }
  return true;
}

async function logAction(entry) {
  const dir = path.join(SESSIONS_DIR, session.id);
  const line = JSON.stringify({ ts: new Date().toISOString(), sessionId: session.id, ...entry }) + "\n";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await fs.mkdir(dir, { recursive: true });
      await fs.appendFile(actionsFileFor(), line);
      return;
    } catch (e) {
      if (attempt === 1) log.warn("logAction()", "không ghi được actions.jsonl", { error: String(e?.message || e), attempt: attempt + 1 });
    }
  }
}

function noteProvider(res, stage) {
  if (!res?.provider || res.provider === "none" || !res?.model) return;
  lastRoute = { provider: res.provider, model: res.model, stage, at: Date.now() };
  send({ type: "provider", route: { ...lastRoute } });
}

function routeUi() {
  return { ...routeInfo(), last: lastRoute };
}

function kbInfo() {
  if (!kb) return { exists: false, ready: false, route: routeUi() };
  const ageMs = Date.now() - (kb.meta?.syncedAt || 0);
  return {
    exists: true,
    ready: true,
    stale: ageMs > 60 * 60 * 1000,
    ageMin: Math.round(ageMs / 60000),
    set: kb.meta?.set || null,
    patch: kb.meta?.patch || null,
    syncedAt: kb.meta?.syncedAt || null,
    counts: kb.meta?.counts || null,
    filter: kb.meta?.filter || null,
    models: OPENCODE.visionModels,
    route: routeUi(),
  };
}

function keepOnScreen() {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.getBounds();
    const display = screen.getDisplayMatching(bounds) || screen.getPrimaryDisplay();
    const next = clampToWorkArea(bounds, display.workArea || display.bounds);
    if (["x", "y", "width", "height"].some((k) => next[k] !== bounds[k])) {
      log.info("keepOnScreen()", "clamp cửa sổ vào workArea", { from: bounds, to: next });
      win.setBounds(next);
    }
  } catch (e) {
    log.warn("keepOnScreen()", String(e?.message || e));
  }
}

let compactMode = false;
function applyWindowSize(compact) {
  compactMode = !!compact;
  if (!win || win.isDestroyed()) return { ok: false };
  const bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds) || screen.getPrimaryDisplay();
  const wa = display.workArea || display.bounds;
  const width = compact ? 300 : 360;
  const height = compact ? 152 : Math.min(660, Math.max(380, wa.height - 48));
  const next = clampToWorkArea({ x: bounds.x + bounds.width - width, y: compact ? bounds.y : bounds.y, width, height }, wa);
  win.setBounds(next);
  log.info("applyWindowSize()", compact ? "thu gọn overlay" : "mở rộng overlay", { compact, bounds: next });
  return { ok: true, bounds: next };
}

function createWindow() {
  const display = screen.getPrimaryDisplay();
  const wa = display.workArea || display.bounds;
  const width = 340;
  const height = Math.min(560, Math.max(360, wa.height - 48));
  win = new BrowserWindow({
    width,
    height,
    x: wa.x + wa.width - width - 14,
    y: wa.y + 20,
    minWidth: 280,
    minHeight: 100,
    frame: false,
    backgroundColor: "#0e1116",
    alwaysOnTop: true,
    skipTaskbar: false,
    resizable: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (process.platform === "win32") win.setContentProtection(true);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.webContents.on("did-finish-load", () => log.ok("createWindow()", "renderer loaded", { kb: kb ? kb.meta?.patch : "none" }));
  win.webContents.on("render-process-gone", (_e, details) => log.fail("renderer", "webContents", new Error("render-process-gone"), details));
  win.webContents.on("preload-error", (_e, preloadPath, error) => log.fail("renderer", "preload", error, { preloadPath }));
  win.once("ready-to-show", () => {
    win.showInactive();
    applyPreparedMatchIfAny();
    send({ type: "kb-info", kbInfo: kbInfo(), hotkeys: HOTKEYS, model: OPENCODE.visionModel, route: routeUi(), lastSyncReport });
  });
  screen.on("display-metrics-changed", keepOnScreen);
  screen.on("display-removed", keepOnScreen);
  if (process.env.TFT_SMOKE === "1" || process.env.TFT_SMOKE_CAPTURE === "1") {
    win.webContents.once("did-finish-load", () => {
      console.log("[smoke] renderer loaded; kb=" + (kb ? kb.meta?.patch : "none"));
      if (process.env.TFT_SMOKE_CAPTURE === "1") {
        captureToFile("smoke")
          .then((f) => console.log("[smoke] captured " + f))
          .catch((e) => console.log("[smoke] capture error " + e.message))
          .finally(() => setTimeout(() => app.quit(), 300));
      } else {
        setTimeout(() => {
          console.log("[smoke] hotkeys registered, quitting");
          app.quit();
        }, 1800);
      }
    });
  }
}

// ---------- capture ----------
async function pruneShots(dir, keep = 10) {
  try {
    const files = (await fs.readdir(dir)).filter((f) => /\.(png|jpg)$/i.test(f)).sort();
    while (files.length > keep) {
      const f = files.shift();
      await fs.unlink(path.join(dir, f)).catch(() => {});
    }
  } catch {}
}

async function withOverlayHidden(fn, delayMs = 120) {
  if (!win || win.isDestroyed()) return fn();
  let prev = 1;
  try {
    prev = win.getOpacity();
    win.setOpacity(0);
  } catch {}
  await sleep(delayMs);
  try {
    return await fn();
  } finally {
    try {
      win.setOpacity(prev > 0 ? prev : 1);
    } catch {}
  }
}

// Capture TFT window directly (works when the game is behind another window).
// Window sources never include our overlay, so we skip hiding it. Only the screen
// fallback hides the overlay briefly (content protection is also on for win32).
async function captureToFile(tag, { signal, outDir } = {}) {
  if (signal?.aborted) throw cancelError();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) || screen.getPrimaryDisplay();
  const sf = display.scaleFactor || 1;
  const big = { width: Math.round(display.size.width * sf), height: Math.round(display.size.height * sf) };
  const getSources = () => desktopCapturer.getSources({ types: ["window", "screen"], thumbnailSize: big, fetchWindowIcons: false });
  let sources = await getSources();
  if (signal?.aborted) throw cancelError();
  const windowNames = sources.filter((s) => s.id.startsWith("window:")).map((s) => s.name);
  log.info("captureToFile()", "sources", { windows: windowNames.slice(0, 20), screens: sources.filter((s) => s.id.startsWith("screen:")).length, cursorDisplay: display.id });
  let plan = pickCaptureSource(sources, { displayId: display.id });
  if (!plan.source) throw new Error("Không chụp được màn hình — thử để game ở Borderless/Windowed nha anh.");
  let { source: src, grabbedFrom } = plan;
  if (grabbedFrom === "screen") {
    const delayMs = hideOverlayDelay("screen");
    log.info("captureToFile()", "ẩn overlay tạm để chụp màn hình", { delayMs });
    sources = await withOverlayHidden(() => getSources(), delayMs);
    if (signal?.aborted) throw cancelError();
    const again = pickCaptureSource(sources, { displayId: display.id });
    if (again.source) ({ source: src, grabbedFrom } = again);
  }
  if (!src?.thumbnail || src.thumbnail.isEmpty()) throw new Error("Không chụp được màn hình — thử để game ở Borderless/Windowed nha anh.");
  const img = src.thumbnail;
  const origSize = img.getSize();
  const targetW = Math.min(1280, origSize.width || 1280);
  const resized = targetW < origSize.width ? img.resize({ width: targetW, quality: "good" }) : img;
  const jpg = resized.toJPEG(82);
  const dir = outDir || path.join(SESSIONS_DIR, session.id);
  await fs.mkdir(dir, { recursive: true });
  if (signal?.aborted) throw cancelError();
  const file = path.join(dir, `${tag}-${Date.now()}.jpg`);
  await fs.writeFile(file, jpg);
  if (!outDir) {
    await pruneShots(dir, 10);
    mediaGc("capture").catch(() => {});
  }
  log.ok(tag === "scout" ? "capture" : "capture", "captureToFile()", `đã lưu ảnh ${Math.round(jpg.length / 1024)}KB (${resized.getSize().width}x${resized.getSize().height}) từ ${grabbedFrom === "tft-window" ? `cửa sổ game "${src.name}"` : "màn hình"}`, {
    file, source: src.id, sourceName: src.name, grabbedFrom, orig: `${origSize.width}x${origSize.height}`, displayId: display.id, scale: sf, hiddenOverlay: grabbedFrom === "screen",
  });
  return file;
}

// ---------- auto sync at startup / hourly ----------
async function autoSyncIfNeeded(reason) {
  if (busy || syncing || autoplayActive) return;
  const ageMs = kb?.meta?.syncedAt ? Date.now() - kb.meta.syncedAt : Infinity;
  const limit = reason === "startup" ? 10 * 60 * 1000 : 60 * 60 * 1000;
  if (ageMs < limit) {
    log.info("autoSyncIfNeeded()", `bỏ qua (${reason}) — KB còn mới`, { ageMin: Math.round(ageMs / 60000) });
    return;
  }
  log.step(reason === "startup" ? "auto-sync startup" : "auto-sync hourly", "autoSyncIfNeeded()", "tự nạp tri thức sẵn", { reason, ageMin: ageMs === Infinity ? null : Math.round(ageMs / 60000) });
  await doSync();
}

// ---------- sync knowledge ----------
async function doSync() {
  if (syncing) return { ok: false, error: "Đang nạp tri thức rồi, chờ xíu nha." };
  syncing = true;
  send({ type: "sync-start" });
  let step = "sync 1/4 loadKb()";
  try {
    log.step(step, "doSync()", "bắt đầu nạp tri thức", { oldPatch: kb?.meta?.patch || null, busyAnalyze: busy });
    const oldKb = kb;
    send({ type: "progress", text: "🔄 Đang khảo sát lại MetaTFT: comps, augments, units, bảng luật…" });
    const { runSync } = await import("../scripts/sync-meta.mjs");
    const meta = await traced(step, "runSync()", { force: true }, () =>
      runSync({
        force: true,
        log: (m) => {
          log.info("runSync()", m);
          send({ type: "progress", text: m });
        },
      })
    );
    step = "sync 3/4 loadKb()";
    const newKb = await traced(step, "loadKb()", { dir: KB_DIR }, async () => loadKb(KB_DIR));
    step = "sync 4/4 diffKb()";
    const report = await traced(step, "diffKb()", { old: oldKb?.meta?.patch, new: newKb.meta?.patch }, async () => diffKb(oldKb, newKb));
    kb = newKb;
    report.syncedAt = meta.syncedAt;
    lastSyncReport = report;
    log.ok("sync", "doSync()", "xong", { patch: kb.meta?.patch, lines: report.lines });
    send({ type: "sync-report", report, kbInfo: kbInfo() });
    return { ok: true, report };
  } catch (e) {
    log.fail(step, "doSync()", e);
    send({ type: "error", text: "Nạp tri thức lỗi: " + (e?.message || e), where: `${step} → doSync()` });
    return { ok: false, error: String(e?.message || e) };
  } finally {
    syncing = false;
  }
}

// ---------- auto scouting ----------
async function runAutoScout({ maxParses = OPENCODE.scoutMaxParses, durationMs = OPENCODE.scoutWatchMs, signal = null, isCurrent = () => !signal?.aborted } = {}) {
  const start = Date.now();
  let parses = 0;
  let scoutedNow = 0;
  scoutWatchCancel = false;
  const stale = () => scoutWatchCancel || signal?.aborted || !isCurrent();
  log.step("auto-scout", "runAutoScout()", "bắt đầu tự soi lobby", { maxParses, durationMs, lobbyBefore: Object.keys(session.lobby || {}).length });
  send({ type: "scout-start", durationMs, maxParses });
  try {
    while (Date.now() - start < durationMs && parses < maxParses && !stale()) {
      await sleep(parses === 0 ? 700 : OPENCODE.scoutIntervalMs);
      if (stale() || Date.now() - start >= durationMs) break;
      const left = Math.max(0, Math.ceil((durationMs - (Date.now() - start)) / 1000));
      send({ type: "progress", text: `👁 Tự soi lobby (${Math.min(parses + 1, maxParses)}/${maxParses}) — anh bấm qua bàn đối thủ, em tự chụp… còn ~${left}s` });
      let file;
      try {
        file = await traced("step 3a capture", "captureToFile(scout)", {}, () => captureToFile("scout", { signal }));
      } catch (e) {
        if (stale() || e?.cancelled) break;
        log.warn("runAutoScout()", "chụp lỗi, thử lại", { error: String(e?.message || e) });
        continue;
      }
      if (stale()) break;
      parses++;
      const res = await parseScout({ imagePath: file, kb, opencodeSessionId: null, signal });
      noteProvider(res, "scout");
      if (res.cancelled || res.error === "cancelled") break;
      if (stale()) break;
      log.ok("step 3b parseScout", "parseScout()", `attempt ${parses}/${maxParses}: ${res.scout?.isScout ? `isScout=true [${res.scout.units.join(", ")}]` : "isScout=false"}`, { ms: res.ms, error: res.error });
      const sc = res.scout;
      if (!sc || !sc.isScout || !sc.units?.length) continue;
      if (stale()) break;
      const entry = recordScoutPlayer(
        session,
        { name: sc.playerName || undefined, units: sc.units, traits: sc.traits },
        kb,
        Date.now(),
        lastState?.roundId || null
      );
      await logAction({ kind: "scout", player: entry?.player || sc.playerName || null, compName: entry?.compName || null, units: sc.units, roundId: lastState?.roundId || null });
      if (entry) log.ok("step 3c recordScoutPlayer", "recordScoutPlayer()", `${entry.player} → ${entry.compName || "?"}`);
      if (entry) {
        scoutedNow++;
        send({ type: "scout-found", entry });
      }
      if (Object.keys(session.lobby || {}).length >= 3) break;
    }
  } catch (e) {
    if (stale() || e?.cancelled) log.info("auto-scout", "runAutoScout()", "dừng giữa chừng theo yêu cầu");
    else log.fail("auto-scout", "runAutoScout()", e);
  } finally {
    send({ type: "scout-end" });
  }
  if (isCurrent() && !signal?.aborted) await saveSession(session).catch(() => {});
  log.ok("auto-scout", "runAutoScout()", "kết thúc", { parses, scoutedNow, lobby: Object.values(session.lobby || {}).map((p) => `${p.player}:${p.compName || "?"}`) });
  return { scoutedNow, parses };
}

// ---------- analyze ----------
async function ensureKb() {
  if (kb) return kb;
  if (kbExists(KB_DIR)) {
    kb = loadKb(KB_DIR);
    return kb;
  }
  throw new Error('Chưa có kho tri thức. Anh bấm "Nạp tri thức" (F5) trước khi vào trận nha.');
}

async function finalizeAndShow(advice, state, k, { skipNarrative = false, signal = null, isCurrent = () => true } = {}) {
  let narrative = null;
  const stale = () => signal?.aborted || !isCurrent();
  if (!skipNarrative && OPENCODE.useNarrative) {
    send({ type: "progress", text: "4/4 Em đang chốt lời khuyên cho anh…" });
    const r = await narrate({ state, advice, opencodeSessionId: session.opencodeSessionId, signal });
    noteProvider(r, "narrate");
    if (stale() || r.cancelled || r.error === "cancelled") return { cancelled: true };
    if (r.sessionId) session.opencodeSessionId = r.sessionId;
    if (r.narrative) narrative = r.narrative;
    else {
      log.warn("finalizeAndShow()", "narrative lỗi — vẫn hiện bản engine", { error: r.error });
      if (r.error) advice.warnings.push("OpenCode chưa viết được lời khuyên (" + r.error + ") — hiển thị bản phân tích gốc.");
    }
  }
  if (stale()) return { cancelled: true };
  session.lastAdvice = {
    at: Date.now(),
    roundId: advice.header.roundId,
    top: advice.frame.candidates[0]?.name || null,
    finalComp: advice.finalComp?.name || null,
  };
  await saveSession(session).catch(() => {});
  if (stale()) return { cancelled: true };
  send({ type: "advice", advice, narrative, partial: false });
  log.ok("finalizeAndShow()", "đã gửi advice lên overlay", { roundId: advice.header.roundId, hasNarrative: !!narrative, warnings: advice.warnings });
  return { ok: true };
}

async function doAnalyze(mode = "analyze") {
  if (autoplayActive) return { ok: false, error: "Auto-play đang chạy — bấm Dừng (F10) trước nha anh." };
  if (busy) return { ok: false, error: "Đang xử lý lượt trước, anh đợi xíu nha." };
  applyPreparedMatchIfAny();
  const op = mode === "scout" ? "scout" : "analyze";
  const run = runGuard.begin();
  const { signal } = run;
  const stale = () => signal.aborted || !run.isCurrent();
  log.step(op, "doAnalyze()", `bắt đầu (mode=${mode}, token=${run.token})`, { sessionId: session.id, opencodeSessionId: session.opencodeSessionId });
  busy = true;
  let step = mode === "scout" ? "scout 1/4 ensureKb()" : "analyze 1/4 ensureKb()";
  try {
    const k = await ensureKb();
    if (stale()) return { ok: false, cancelled: true };
    send({ type: "busy", text: mode === "scout" ? "Soi lobby" : "Phân tích" });

    if (mode === "scout") {
      step = "scout 1/4 captureToFile()";
      send({ type: "progress", text: "1/4 Đang chụp bàn đối thủ…" });
      const shot = await traced(step, "captureToFile(scout)", {}, () => captureToFile("scout", { signal }));
      if (stale()) return { ok: false, cancelled: true };
      step = "scout 2/4 parseScout()";
      send({ type: "progress", text: "2/4 Em đang đọc bàn đối thủ (OpenCode)…" });
      const res = await parseScout({ imagePath: shot, kb: k, opencodeSessionId: null, timeoutMs: 40000, archived: true, signal });
      noteProvider(res, "scout");
      if (stale() || res.cancelled || res.error === "cancelled") return { ok: false, cancelled: true };
      if (res.error) throw new Error("OpenCode: " + res.error);
      const sc = res.scout || {};
      if (!sc.isScout || !sc.units?.length) {
        log.warn("parseScout()", "ảnh không phải bàn đối thủ", sc);
        send({ type: "notice", text: "Ảnh này không phải bàn đối thủ (hoặc chưa thấy tướng). Anh mở bàn người khác rồi bấm F9 lại nhé." });
        return { ok: false };
      }
      const scoutState = normalizeState({
        screenType: "scout",
        stage: lastState?.stage,
        round: lastState?.round,
        roundId: lastState?.roundId,
        scoutedPlayer: { name: sc.playerName || undefined, units: sc.units, traits: sc.traits },
      });
      step = "scout 3/4 advisor.analyze()";
      const advice = await traced(step, "advisor.analyze()", { roundId: scoutState.roundId }, async () => runAdvisor({ state: scoutState, kb: k, session, now: Date.now() }));
      if (stale()) return { ok: false, cancelled: true };
      step = "scout 4/4 finalizeAndShow()";
      const fin = await finalizeAndShow(advice, scoutState, k, { skipNarrative: true, signal, isCurrent: run.isCurrent });
      return fin.cancelled ? { ok: false, cancelled: true } : { ok: true };
    }

    // ---- BƯỚC 1/4: chụp màn hình + đọc ảnh
    send({ type: "progress", text: "1/4 Đang chụp màn hình & đọc trận…" });
    const shot = await traced("analyze 1/4 captureToFile()", "captureToFile(shot)", {}, () => captureToFile("shot", { signal }));
    if (stale()) return { ok: false, cancelled: true };
    step = "analyze 1/4 parseScreen()";
    const res = await parseScreen({ imagePath: shot, kb: k, opencodeSessionId: session.opencodeSessionId, signal });
    noteProvider(res, "analyze");
    if (stale() || res.cancelled || res.error === "cancelled") return { ok: false, cancelled: true };
    if (res.sessionId) session.opencodeSessionId = res.sessionId;
    if (res.error || !res.state) throw new Error("Đọc ảnh lỗi: " + (res.error || "không có JSON"));
    const state = normalizeState(res.state);
    lastState = state;
    ensureMatchRecord();
    trackState(state, "manual");

    // ---- BƯỚC 2/4: phân tích vòng hiện tại
    step = "analyze 2/4 advisor.analyze()";
    send({ type: "progress", text: "2/4 Em đang phân tích vòng & việc cần lưu ý…" });
    let advice = await traced(step, "advisor.analyze()", { roundId: state.roundId }, async () => runAdvisor({ state, kb: k, session, now: Date.now() }));
    if (stale()) return { ok: false, cancelled: true };

    const looksLikeGame = state.screenType !== "other" && !!state.roundId && !state.gameEnded;
    if (!looksLikeGame) {
      log.warn("doAnalyze()", "ảnh không giống màn hình TFT đang chơi — bỏ qua soi lobby (bước 3)", { screenType: state.screenType, roundId: state.roundId });
      advice.warnings.unshift("Ảnh này không giống màn hình TFT đang chơi (có thể là màn hình kết thúc TOP 4) — anh vào trận rồi bấm Phân tích lại nhé.");
    }

    // ---- BƯỚC 3/4: SOI LOBBY (tự động nếu advisor thấy cần)
    if (looksLikeGame && advice.scout?.need && !state.scoutedPlayer && state.screenType !== "scout") {
      step = "analyze 3/4 runAutoScout()";
      log.step(step, "runAutoScout()", "BƯỚC 3/4 — advisor yêu cầu soi lobby", advice.scout);
      send({ type: "progress", text: `3/4 Soi lobby: ${advice.scout.reason} Anh bấm qua bàn đối thủ, em tự chụp nha.` });
      send({ type: "advice", advice, narrative: null, partial: true });
      const { scoutedNow } = await runAutoScout({ signal, isCurrent: () => !stale() });
      if (stale()) return { ok: false, cancelled: true };
      if (scoutedNow > 0) {
        step = "analyze 3d advisor.analyze() (sau soi lobby)";
        advice = await traced(step, "advisor.analyze()", { scoutedNow, lobby: Object.keys(session.lobby).length }, async () =>
          runAdvisor({ state: { ...state, scoutedPlayer: null }, kb: k, session, now: Date.now() })
        );
      } else {
        log.warn("runAutoScout()", "không soi được ai", { parses: 0 });
        advice.warnings.push("Chưa soi được bàn đối thủ nào — anh mở bàn đối thủ rồi bấm F9 nhé.");
      }
    } else if (looksLikeGame) {
      log.ok("analyze 3/4 soi lobby", "shouldScout()", "BƯỚC 3/4 — bỏ qua soi lobby", { need: advice.scout?.need, reason: advice.scout?.reason });
    }

    // ---- BƯỚC 4/4: chốt lời khuyên + hiển thị
    step = "analyze 4/4 finalizeAndShow()";
    const fin = await finalizeAndShow(advice, state, k, { signal, isCurrent: run.isCurrent });
    if (fin.cancelled) return { ok: false, cancelled: true };
    log.ok("analyze", "doAnalyze()", "xong", { roundId: advice.header.roundId, top: advice.frame.candidates[0]?.name, finalComp: advice.finalComp?.name || null, augmentPick: advice.augment?.picks?.[0]?.name || null });
    return { ok: true };
  } catch (e) {
    if (stale() || e?.cancelled) {
      log.info(step, "doAnalyze()", "đã dừng giữa chừng theo yêu cầu", { mode, token: run.token });
      return { ok: false, cancelled: true };
    }
    log.fail(step, "doAnalyze()", e, { mode, sessionId: session.id });
    send({ type: "error", text: String(e?.message || e), where: `${step} → doAnalyze()` });
    return { ok: false, error: String(e?.message || e) };
  } finally {
    busy = false;
    send({ type: "idle" });
  }
}

// ---------- auto-play ----------
function guardInput() {
  const fg = input.foreground();
  // Overlay luôn on-top: win.isFocused() có thể trả true "ma" dù OS foreground đã là cửa sổ game.
  // Chỉ coi overlay đang focus khi foreground thực tế KHÔNG phải cửa sổ game (khi đó gameTitleOk sẽ chặn).
  const gameForeground = gameTitleOk(fg?.title || "");
  const overlayFocused = win?.isFocused?.() === true && !gameForeground;
  const check = inputAllowed({ active: autoplayActive, gameTitle: fg.title, overlayFocused });
  if (!check.ok) throw Object.assign(new Error("Không gửi input: " + check.reason), { cancelled: !autoplayActive });
  const metrics = input.screenMetrics();
  if (!metrics.width || !metrics.height) throw new Error("Không đọc được kích thước màn hình");
  return { fg, metrics };
}

async function autoAct(action, { signal, step, shot, state, advice } = {}) {
  if (learnActive) throw new Error("Đang ở chế độ Học chơi — không gửi input vào game");
  if (!autoplayActive || signal?.aborted) throw cancelError();
  const guard = DRY ? { fg: { title: "(dry-run)" }, metrics: input.screenMetrics() } : guardInput();
  const { fg, metrics } = guard;
  const doClick = async (norm, opts, why, { fromModel = false } = {}) => {
    if (!autoplayActive || signal?.aborted) throw cancelError();
    const gb = fromModel ? input.gameBounds(TFT_WINDOW_RE) : null;
    const p = gb
      ? { x: Math.max(0, Math.min(metrics.width - 1, Math.round(gb.x + (norm.x * gb.width) / 1000))), y: Math.max(0, Math.min(metrics.height - 1, Math.round(gb.y + (norm.y * gb.height) / 1000))) }
      : scaleGrid(norm.x, norm.y, metrics.width, metrics.height);
    validateClick(p, { width: metrics.width, height: metrics.height, ...opts });
    await logAction({ step, kind: "click", action: action.type, name: action.name || null, why, norm, pixel: p, opts: opts || {}, foreground: fg.title, roundId: lastState?.roundId || null, level: lastState?.level ?? null, gold: lastState?.gold ?? null });
    log.step(step, "autoAct()", `${DRY ? "DRY-RUN click" : "click"} ${opts?.button || "left"} tại (${p.x},${p.y})`, { type: action.type, name: action.name || null, norm, why, foreground: fg.title, fromModel: !!fromModel });
    if (DRY) return p;
    await input.click(p.x, p.y, opts);
    return p;
  };
  if (action.type === "buy") {
    const p = await doClick(shopSlot(layout, action.shopIndex), { button: "left", count: 1 }, action.reason);
    return { ok: true, detail: `mua ${action.name} tại (${p.x},${p.y})`, delayMs: 170 };
  }
  if (action.type === "buyXp") {
    const p = await doClick(layout.buyXp, { button: "left", count: 1 }, action.reason);
    return { ok: true, detail: `Mua XP tại (${p.x},${p.y})`, delayMs: 160 };
  }
  if (action.type === "reroll") {
    const p = await doClick(layout.reroll, { button: "left", count: 1 }, action.reason);
    return { ok: true, detail: `Đổi lại tại (${p.x},${p.y})`, delayMs: 320 };
  }
  if (action.type === "augment") {
    const calibrated = augmentSlot(layout, action.index);
    const fromModel = !Number.isFinite(calibrated.x) || !Number.isFinite(calibrated.y);
    const norm = fromModel ? { x: action.x, y: action.y } : calibrated;
    const p = await doClick(norm, { button: "left", count: 1 }, action.reason, { fromModel });
    return { ok: true, detail: `chọn augment ${action.name} tại (${p.x},${p.y})`, delayMs: 450 };
  }
  const doDrag = async (fromNorm, toNorm, why) => {
    if (!autoplayActive || signal?.aborted) throw cancelError();
    const from = scaleGrid(fromNorm.x, fromNorm.y, metrics.width, metrics.height);
    const to = scaleGrid(toNorm.x, toNorm.y, metrics.width, metrics.height);
    validateDrag(from, to, { width: metrics.width, height: metrics.height });
    await logAction({ step, kind: "drag", action: action.type, name: action.name || action.targetName || null, why, fromNorm, toNorm, from, to, foreground: fg.title, roundId: state?.roundId || lastState?.roundId || null, level: state?.level ?? lastState?.level ?? null, gold: state?.gold ?? lastState?.gold ?? null });
    log.step(step, "autoAct()", `${DRY ? "DRY-RUN drag" : "drag"} (${from.x},${from.y}) → (${to.x},${to.y})`, { type: action.type, name: action.name || action.targetName || null, fromNorm, toNorm, why, foreground: fg.title });
    if (!DRY) await input.drag(from, to, { durationMs: 380 });
    return { from, to };
  };
  const doKey = async (keyName, why) => {
    if (!autoplayActive || signal?.aborted) throw cancelError();
    const { vk } = validateKey(keyName);
    await logAction({ step, kind: "key", action: action.type, key: keyName, why, foreground: fg.title });
    log.step(step, "autoAct()", `${DRY ? "DRY-RUN key" : "key"} ${keyName} (vk=${vk})`, { type: action.type, why, foreground: fg.title });
    if (!DRY) await input.key(vk);
  };
  if (action.type === "place") {
    const from = benchSlot(layout, action.benchIndex);
    const to = boardSlot(layout, action.boardSlot);
    const p = await doDrag(from, to, action.reason);
    return { ok: true, detail: `kéo ${action.name} bench#${action.benchIndex + 1} → board#${action.boardSlot + 1} (${p.from.x},${p.from.y})→(${p.to.x},${p.to.y})`, delayMs: 380, placement: { name: action.name, boardSlot: action.boardSlot } };
  }
  if (action.type === "moveUnit") {
    const from = boardSlot(layout, action.fromSlot);
    const to = boardSlot(layout, action.toSlot);
    const p = await doDrag(from, to, action.reason);
    return { ok: true, detail: `xếp lại ${action.name}: board#${action.fromSlot + 1} → board#${action.toSlot + 1} (${p.from.x},${p.from.y})→(${p.to.x},${p.to.y})`, delayMs: 380, placement: { name: action.name, boardSlot: action.toSlot } };
  }
  if (action.type === "equip") {
    const from = itemSlot(layout, action.itemSlot);
    const to = boardSlot(layout, action.boardSlot);
    const p = await doDrag(from, to, action.reason);
    return { ok: true, detail: `đeo "${action.itemName || "đồ"}" cho ${action.targetName} (${p.from.x},${p.from.y})→(${p.to.x},${p.to.y})`, delayMs: 420 };
  }
  if (action.type === "carousel") {
    let pick = null;
    try {
      const priorityUnits = advice?.finalComp?.units?.map((u) => u.name) || advice?.frame?.candidates?.[0]?.units || [];
      const r = await locateCarouselPick({ imagePath: shot, priorityUnits, signal });
      if (r.provider && r.model) noteProvider(r, "locateCarouselPick");
      if (r.cancelled || signal?.aborted) throw cancelError();
      pick = r.pick;
      if (!pick) log.warn(step, "locateCarouselPick()", r.error || "không có điểm chọn", { provider: r.provider });
    } catch (e) {
      if (e?.cancelled || signal?.aborted) throw cancelError();
      log.warn(step, "locateCarouselPick()", "lỗi: " + (e?.message || e));
    }
    if (!pick) return { ok: false, detail: "chưa thấy điểm chọn carousel — chờ vòng sau", delayMs: 900 };
    const p = await doClick({ x: pick.x, y: pick.y }, { button: "left", count: 1 }, action.reason, { fromModel: true });
    return { ok: true, detail: `carousel: click ${pick.name || "unit"} tại (${p.x},${p.y})`, delayMs: 650 };
  }
  if (action.type === "scout") {
    const href = opponentAvatar(layout, action.opponentIndex);
    const p = await doClick(href, { button: "left", count: 1 }, action.reason);
    lastScoutAvatar = action.opponentIndex;
    await sleep(900);
    if (signal?.aborted) throw cancelError();
    try {
      const shotScout = await captureToFile("scout", { signal });
      const res = await parseScout({ imagePath: shotScout, kb, opencodeSessionId: null, timeoutMs: 20000, archived: true, signal });
      noteProvider(res, "scout");
      if (res.cancelled || signal?.aborted) throw cancelError();
      const sc = res.scout;
      let entry = null;
      if (sc?.isScout && sc.units?.length) entry = recordScoutPlayer(session, { name: sc.playerName || undefined, units: sc.units, traits: sc.traits }, kb, Date.now(), state?.roundId || lastState?.roundId || null);
      if (entry) send({ type: "scout-found", entry });
      await logAction({ step, kind: "scout", opponentIndex: action.opponentIndex, pixel: p, player: entry?.player || sc?.playerName || null, compName: entry?.compName || null, units: sc?.units || [], isScout: !!sc?.isScout, roundId: state?.roundId || null });
      log.ok(step, "autoAct(scout)", `soi hàng #${action.opponentIndex + 1}: ${entry ? entry.player + " → " + (entry.compName || "?") : sc?.isScout ? "không map được comp" : "ảnh không phải bàn đối thủ"}`, { entry, provider: res.provider, model: res.model });
    } finally {
      if (DRY) {
        log.info(step, "autoAct(scout)", "DRY-RUN click lại avatar để quay về bàn mình", { pixel: p });
      } else if (!signal?.aborted && autoplayActive) {
        try {
          await input.click(p.x, p.y, { button: "left", count: 1 });
          log.info(step, "autoAct(scout)", "click lại avatar để quay về bàn mình", { pixel: p });
        } catch (e) {
          log.warn(step, "autoAct(scout)", "không click lại được avatar: " + (e?.message || e));
        }
      }
    }
    await sleep(700);
    return { ok: true, detail: `soi lobby hàng #${action.opponentIndex + 1} tại (${p.x},${p.y}) rồi quay về`, delayMs: 700 };
  }
  if (action.type === "leaveScout") {
    let detail;
    if (lastScoutAvatar != null) {
      const href = opponentAvatar(layout, lastScoutAvatar);
      const p = await doClick(href, { button: "left", count: 1 }, "click lại avatar vừa soi để về bàn mình");
      detail = `rời màn scout bằng avatar hàng #${lastScoutAvatar + 1} tại (${p.x},${p.y})`;
    } else {
      await doKey("space", "về bàn mình");
      detail = "rời màn scout bằng Space";
    }
    return { ok: true, detail, delayMs: 600 };
  }
  if (action.type === "combine") {
    const from = itemSlot(layout, action.itemSlotA ?? 0);
    const to = itemSlot(layout, action.itemSlotB ?? 1);
    const p = await doDrag(from, to, action.reason);
    return { ok: true, detail: `ghép đồ "${action.itemName || "?"}" + "${action.otherItemName || "?"}" (${p.from.x},${p.from.y})→(${p.to.x},${p.to.y})`, delayMs: 340 };
  }
  if (action.type === "sellBench") {
    const from = benchSlot(layout, action.benchIndex);
    const to = shopSlot(layout, 2);
    const p = await doDrag(from, to, action.reason);
    return { ok: true, detail: `kéo bán ${action.name || "rương"} bench#${action.benchIndex + 1} → shop (${p.from.x},${p.from.y})→(${p.to.x},${p.to.y}) — mở rương/giải phóng chỗ`, delayMs: 520 };
  }
  if (action.type === "move") {
    const p = await doClick({ x: action.x, y: action.y }, { button: "right", count: 1 }, action.reason, { fromModel: true });
    return { ok: true, detail: `linh thú → (${p.x},${p.y}) nhặt orb/đồ`, delayMs: 320 };
  }
  if (action.type === "equipLocated") {
    // optional model-located drag (kept for future tuning)
    try {
      const r = await locateEquip({ imagePath: shot, items: action.items || [], targetName: action.targetName, signal });
      if (r.cancelled || signal?.aborted) throw cancelError();
      if (r.drag) {
        await doDrag(r.drag.from, r.drag.to, action.reason);
        return { ok: true, detail: `đeo đồ (model) cho ${action.targetName}`, delayMs: 600 };
      }
    } catch (e) {
      if (e?.cancelled || signal?.aborted) throw cancelError();
      log.warn(step, "locateEquip()", "lỗi: " + (e?.message || e));
    }
    return { ok: false, detail: "model không định vị được đồ/tướng", delayMs: 800 };
  }
  throw new Error(`Hành động auto chưa hỗ trợ: ${action.type}`);
}

// Sau khi đọc crop cột đồ thất bại, tạm nghỉ 20s để không gọi vision lặp lại mỗi lượt (tránh chậm/spam lỗi).
let itemCropCooldownUntil = 0;

/** Pixel item-column detection + crop name reading (shared by auto-play analyze and learn snapshots). */
async function applyItemDetection(shot, state, signal) {
  // Vision often returns items: [] even when the left item column is full → count bright item icons from pixels,
  // then read the item names from a zoomed crop of the item column (deepseek reads the crop reliably).
  try {
    const img = nativeImage.createFromPath(shot);
    const size = img.getSize();
    if (size.width > 0 && size.height > 0) {
      const slots = detectItemSlotsFromBitmap(img.getBitmap(), size.width, size.height, layout.itemSlots);
      const occupiedIdx = slots.filter((s) => s.occupied).map((s) => s.index);
      const before = state.items.length;
      // Chỉ đọc tên đồ bằng crop khi đang planning (lúc cần combine/equip); màn combat/augment/other không cần
      // → tiết kiệm 1 lượt vision (~4–9s) mỗi lần đọc ảnh, tránh trễ timer augment/planning.
      const needNames = occupiedIdx.length > 0 && (before < occupiedIdx.length || state.items.some((n) => !n || n === "?"));
      const mustRead = needNames && state.screenType === "planning" && Date.now() >= itemCropCooldownUntil;
      if (mustRead && !signal?.aborted && kb) {
        try {
          const crop = img.crop({ x: 0, y: Math.round(size.height * 0.245), width: Math.round(size.width * 0.05), height: Math.round(size.height * 0.515) });
          const cs = crop.getSize();
          const big = crop.resize({ width: Math.max(1, Math.round(cs.width * 4)), height: Math.max(1, Math.round(cs.height * 4)), quality: "best" });
          const cropDir = path.join(ROOT, "data", "tmpcrops");
          await fs.mkdir(cropDir, { recursive: true });
          const cropPath = path.join(cropDir, `items-${Date.now()}.jpg`);
          await fs.writeFile(cropPath, big.toJPEG(88));
          const rr = await readItemColumn({ imagePath: cropPath, occupied: occupiedIdx, signal });
          if (rr.cancelled || signal?.aborted) throw cancelError();
          if (rr.slots && Object.keys(rr.slots).length) {
            const resolved = {};
            for (const [idx, raw] of Object.entries(rr.slots)) {
              const found = kb.findItem ? kb.findItem(raw) : null;
              if (found) resolved[idx] = found.nameVi || found.name;
            }
            const named = Object.keys(resolved).length;
            state.items = itemsFromSlotMap(resolved, occupiedIdx);
            log.ok("itemRead()", "đọc tên đồ từ crop cột đồ", { occupied: occupiedIdx, read: rr.slots, names: state.items, named, ms: rr.ms, model: rr.model, cost: rr.cost });
          } else {
            itemCropCooldownUntil = Date.now() + 20000;
            state.items = mergeItemsWithSlots(state.items, occupiedIdx.length);
            log.warn("itemRead()", "crop không đọc được tên đồ — dùng placeholder", { occupied: occupiedIdx, err: rr.error || null });
          }
        } catch (e) {
          if (e?.cancelled || signal?.aborted) throw cancelError();
          itemCropCooldownUntil = Date.now() + 20000;
          state.items = mergeItemsWithSlots(state.items, occupiedIdx.length);
          log.warn("itemRead()", "đọc crop cột đồ lỗi — dùng placeholder: " + (e?.message || e));
        }
      } else {
        state.items = mergeItemsWithSlots(state.items, occupiedIdx.length);
      }
      if (state.items.length !== before) {
        log.warn("itemDetect()", "vision bỏ sót đồ — bổ sung theo cột đồ", { occupied: occupiedIdx.length, visionItems: before, merged: state.items.length, slots: slots.map((s) => (s.occupied ? "1" : "0") + ":" + s.lum).join(" ") });
      }
    }
  } catch (e) {
    log.warn("itemDetect()", "không đọc được pixel ảnh: " + (e?.message || e));
  }
}

async function autoAnalyze(shot, { signal, step }) {
  const k = await ensureKb();
  if (signal?.aborted) throw cancelError();
  const res = await parseScreen({ imagePath: shot, kb: k, opencodeSessionId: session.opencodeSessionId, signal });
  noteProvider(res, "auto");
  if (signal?.aborted || res.cancelled || res.error === "cancelled") throw cancelError();
  if (res.sessionId) session.opencodeSessionId = res.sessionId;
  if (res.error || !res.state) throw new Error("Đọc ảnh lỗi: " + (res.error || "không có JSON"));
  const state = normalizeState(res.state);
  await applyItemDetection(shot, state, signal);
  lastState = state;
  ensureMatchRecord();
  trackState(state, "auto");
  log.ok(step, "parseScreen()", `auto đọc trận: ${state.screenType} ${state.roundId || "?"} lv${state.level ?? "?"} vàng${state.gold ?? "?"} máu${state.hp ?? "?"}`, {
    screenType: state.screenType, roundId: state.roundId, level: state.level, gold: state.gold, hp: state.hp,
    shop: state.shop.map((u) => u.name), board: state.board.map((u) => u.name), bench: state.bench.map((u) => u.name),
    offered: state.augmentsOffered.map((a) => a.name), orbs: state.orbs?.length || 0, timeLeft: state.planningTimeLeftSec, model: res.model, provider: res.provider, ms: res.ms,
  });
  const advice = runAdvisor({ state, kb: k, session, now: Date.now() });
  send({ type: "advice", advice, narrative: null, partial: true });
  return { state, advice };
}

async function autoLocate(_shot, names) {
  // Calibrated from the real 2560x1440 augment screen (docs/assets/ref/augment-choice.jpg):
  // deterministic card centers are more precise and faster than asking the vision model.
  return names.map((name, index) => ({ index, name, ...augmentSlot(layout, index) }));
}

function startAutoplay() {
  if (autoplayActive) return { ok: true, already: true };
  if (learnActive) stopLearn("chuyển sang Tự chơi");
  if (busy || syncing) return { ok: false, error: "Đang phân tích/nạp tri thức — đợi xong hoặc bấm Dừng trước nha anh." };
  if (!kb) return { ok: false, error: "Chưa có kho tri thức — bấm Nạp tri thức (F5) trước đã." };
  if (!input.available()) return { ok: false, error: "Auto-play chỉ hỗ trợ Windows." };
  autoplayActive = true;
  scoutWatchCancel = false;
  const run = autoGuard.begin();
  const { signal } = run;
  try {
    win?.blur?.();
  } catch {}
  applyPreparedMatchIfAny();
  const fg = input.foreground();
  let focus = null;
  if (!gameTitleOk(fg.title) && !DRY) {
    focus = input.focusGame(TFT_WINDOW_RE);
    log.info("startAutoplay()", "trả focus về game", focus);
  }
  const mh = ensureMatchRecord();
  const historySummary = { matches: listMatches().length, lessons: countLessons(), nextMatchNumber: nextMatchNumber(), dir: HISTORY_DIR };
  log.step("auto", "startAutoplay()", "BẮT ĐẦU AUTO-PLAY", { sessionId: session.id, matchNumber: matchNumber ?? mh?.matchNumber ?? null, kbPatch: kb?.meta?.patch || null, foreground: fg.title, focus, layout: Object.keys(layout), actionsFile: actionsFileFor(), dryRun: DRY, historySummary });
  if (historySummary.lessons) log.info("startAutoplay()", `có ${historySummary.lessons} bài học từ ván trước — đọc data/history/LESSONS.md`, historySummary);
  send({ type: "autoplay", active: true, actionsFile: actionsFileFor(), matchNumber: matchNumber ?? null });
  if (matchNumber) send({ type: "match", matchNumber, matchId: session.id, previousMatches: historySummary.matches, lessonsCount: historySummary.lessons });
  send({ type: "progress", text: "▶ Auto-play đã bật — em tự chụp, tự quyết, tự click. Bấm F10 hoặc Dừng để dừng khẩn cấp." });
  autoplayLoopPromise = runAutoplayLoop({
    signal,
    isCurrent: () => run.isCurrent() && autoplayActive,
    kb,
    capture: ({ signal: s }) => captureToFile("auto", { signal: s }),
    analyze: (shot, { signal: s, step }) => autoAnalyze(shot, { signal: s, step }),
    locateAugment: (shot, names, { signal: s }) => autoLocate(shot, names, { signal: s }),
    canAct: () => {
      if (DRY) return true;
      if (gameTitleOk(input.foreground().title)) return true;
      // HP is precious: never sit idle when TFT loses foreground — pull the game window back ourselves (throttled).
      const now = Date.now();
      if (now - lastAutoFocusAt > 1500) {
        lastAutoFocusAt = now;
        try {
          const r = input.focusGame(TFT_WINDOW_RE);
          if (r?.ok && gameTitleOk(input.foreground().title)) {
            log.info("auto", "canAct()", "game mất foreground — tự đưa TFT trở lại foreground", { title: r.title || null });
            return true;
          }
        } catch {}
      }
      return false;
    },
    act: async (action, ctx) => {
      const res = await autoAct(action, ctx);
      if (res?.ok !== false && matchStarted) {
        const st = (matchStats ||= { iterations: 0, actions: {}, errors: 0, screens: {} });
        st.actions[action.type] = (st.actions[action.type] || 0) + 1;
        recordEvent(session.id, { type: "action", action: action.type, name: action.name || action.targetName || null, detail: res?.detail || null, roundId: ctx?.state?.roundId || null });
      }
      return res;
    },
    onProgress: (text) => send({ type: "progress", text }),
    onEvent: (ev) => send(ev),
    log,
  })
    .then((res) => {
      log.ok("auto", "runAutoplayLoop()", "kết thúc auto-play", { stopped: res.stopped, iterations: res.iterations, reason: res.reason || null });
      recordEvent(session.id, { type: "autoplay-end", stopped: !!res.stopped, reason: res.reason || res.error || null, iterations: res.iterations ?? null });
      if (res.stopped && /kết thúc|màn hình|hiệu lực|thời gian|trận/i.test(String(res.reason || ""))) finishMatch(res.reason);
      if (res.stopped) send({ type: "notice", text: `⏹ Auto-play dừng: ${res.reason || "xong"}` });
      return res;
    })
    .catch((e) => {
      log.fail("auto", "runAutoplayLoop()", e);
      send({ type: "error", text: "Auto-play lỗi: " + (e?.message || e), where: "autoplay → runAutoplayLoop()" });
      return { stopped: false, error: String(e?.message || e) };
    })
    .finally(() => {
      autoplayActive = false;
      autoplayLoopPromise = null;
      send({ type: "autoplay", active: false });
      saveSession(session).catch(() => {});
    });
  return { ok: true, started: true };
}

function stopAutoplay(reason = "người dùng bấm Dừng") {
  const was = autoplayActive;
  autoplayActive = false;
  autoGuard.cancel(reason);
  log.info("stopAutoplay()", "DỪNG auto-play", { was, reason });
  if (was) {
    send({ type: "autoplay", active: false });
    send({ type: "progress", text: "⏹ Đã dừng auto-play." });
    logAction({ kind: "stop", reason });
    if (matchStarted) recordEvent(session.id, { type: "autoplay-stop", reason, roundId: lastState?.roundId || null });
  }
  return { ok: true, was };
}

function cancelRun(reason = "người dùng bấm Dừng") {
  const wasBusy = busy || autoplayActive;
  runGuard.cancel(reason);
  scoutWatchCancel = true;
  if (autoplayActive) stopAutoplay(reason);
  autoGuard.cancel(reason);
  log.info("cancelRun()", "yêu cầu dừng", { reason, busy, autoplayActive, wasBusy });
  if (wasBusy) send({ type: "progress", text: "⏹ Đang dừng…" });
  return true;
}

async function newGame() {
  if (busy) return { ok: false };
  if (applyPreparedMatchIfAny()) return { ok: true, prepared: true };
  if (autoplayActive) stopAutoplay("trận mới");
  if (learnActive) stopLearn("trận mới");
  runGuard.cancel("new-game");
  scoutWatchCancel = true;
  finishMatch("trận mới");
  log.info("newGame()", "trận mới", { oldSession: session.id, oldMatchNumber: matchNumber, oldLobby: Object.keys(session.lobby || {}).length });
  session = newSession();
  lastState = null;
  matchStarted = false;
  matchFinalized = true;
  matchStats = null;
  matchNumber = null;
  await saveSession(session).catch(() => {});
  send({ type: "new-game", kbInfo: kbInfo(), matchNumber: null });
  return { ok: true };
}

function learnStatus() {
  return learn
    ? { active: learnActive, sessionId: learn.sessionId, matchNumber: learn.matchNumber, startedAt: learn.startedAt, inputs: learn.inputs, shots: learn.shots, snapshots: learn.snapshots }
    : { active: false };
}
function sendLearnState() {
  send({ type: "learn", ...learnStatus() });
}
function learnStep(text) {
  if (learn) send({ type: "learn-step", text });
}
function learnShotsDir() {
  return learn ? path.join(learn.writer.dir, "shots") : null;
}

function learnPollInputs() {
  if (!learnActive || !learn) return;
  const now = Date.now();
  let fg = { title: "" };
  try { fg = input.foreground(); } catch {}
  const ok = gameTitleOk(fg && fg.title);
  let win = null;
  if (ok) { try { win = input.gameBounds(TFT_WINDOW_RE); } catch {} }
  let x = 0;
  let y = 0;
  let buttons = {};
  let keysDown = [];
  if (ok && win) {
    try { const p = input.cursorPos(); x = p.x; y = p.y; } catch {}
    try { buttons = input.mouseState() || {}; } catch {}
    try { keysDown = LEARN_TRACKED_VKS.filter((vk) => input.keyDown(vk)); } catch {}
  }
  let events = [];
  try {
    events = learn.tracker.sample({ t: now, x, y, buttons, keysDown, win, foreground: !!(ok && win) });
  } catch (e) { return; }
  if (!events.length) return;
  learn.lastInputAt = now;
  for (const ev of events) {
    if (ev.type === "key" && (ev.vk === 0x10 || ev.vk === 0x11 || ev.vk === 0x12)) continue;
    const e2 = { ...ev, ts: new Date(now).toISOString(), roundId: learn.lastRoundId, screenType: learn.lastScreenType };
    learn.writer.appendInput(e2);
    learn.inputsList.push(e2);
    learn.inputs += 1;
    learn.counts[ev.type] = (learn.counts[ev.type] || 0) + 1;
  }
}

async function learnMaybeShot(trigger) {
  const L = learn;
  if (!learnActive || !L || L.shotBusy) return;
  if (!gameTitleOk(input.foreground()?.title || "")) return;
  const now = Date.now();
  const cluster = L.lastInputAt > L.lastShotAt && now - L.lastInputAt >= 400 && now - L.lastShotAt >= 2000;
  const due = !L.lastShotAt || now - L.lastShotAt >= LEARN_SHOT_MS;
  if (!due && !cluster) return;
  L.shotBusy = true;
  try {
    L.lastShotAt = now;
    const file = await captureToFile("shot", { outDir: path.join(L.writer.dir, "shots") });
    if (learn !== L || !learnActive) return;
    L.shots += 1;
    const meta = { ts: new Date(now).toISOString(), file: path.basename(file), trigger: due ? "timer" : "input", roundId: L.lastRoundId };
    L.writer.appendShot(meta);
    L.shotsList.push(meta);
    if (L.shotsList.length > LEARN_MAX_SHOTS) {
      const old = L.shotsList.shift();
      if (old && old.file) fs.unlink(path.join(L.writer.dir, "shots", old.file)).catch(() => {});
    }
    if (L.shots === 1 || L.shots % 10 === 0) log.info("learn()", "ảnh chụp", { shots: L.shots, trigger: meta.trigger, file: meta.file, roundId: L.lastRoundId });
    sendLearnState();
  } catch (e) {
    log.warn("learn()", "chụp ảnh lỗi (vẫn tiếp tục ghi): " + (e?.message || e));
  } finally {
    L.shotBusy = false;
  }
}

async function learnMaybeSnapshot() {
  const L = learn;
  if (!learnActive || !L || !LEARN_VISION || L.snapBusy) return;
  if (!gameTitleOk(input.foreground()?.title || "")) return;
  const now = Date.now();
  if (L.lastSnapshotAt && now - L.lastSnapshotAt < L.snapshotInterval) return;
  L.snapBusy = true;
  try {
    L.lastSnapshotAt = now;
    const shot = await captureToFile("learn", {});
    const k = await ensureKb();
    const res = await parseScreen({ imagePath: shot, kb: k, opencodeSessionId: session.opencodeSessionId });
    noteProvider(res, "learn");
    if (!res || res.error || !res.state) {
      log.warn("learn()", "vision không đọc được (bỏ qua snapshot): " + (res?.error || "no JSON"));
      return;
    }
    if (res.sessionId) session.opencodeSessionId = res.sessionId;
    const state = normalizeState(res.state);
    await applyItemDetection(shot, state);
    if (learn !== L || !learnActive) return;
    let advice = null;
    try { advice = runAdvisor({ state, kb: k, session, now: Date.now() }); } catch (e) { log.warn("learn()", "advisor lỗi (bỏ qua): " + (e?.message || e)); }
    const snap = {
      t: Date.now(), ts: new Date().toISOString(), roundId: state.roundId || null, stage: state.stage ?? null, screenType: state.screenType || "other",
      level: state.level ?? null, gold: state.gold ?? null, hp: state.hp ?? null, timeLeft: state.planningTimeLeftSec ?? null,
      shop: (state.shop || []).map((u) => u.name),
      board: (state.board || []).map((u) => ({ name: u.name, star: u.star ?? 1, items: u.items || [] })),
      bench: (state.bench || []).map((u) => u.name),
      items: state.items || [],
      augmentsOffered: (state.augmentsOffered || []).map((a) => a.name),
      augmentsOwned: state.augmentsOwned || [],
      traits: (state.traits || []).map((tr) => tr.name + " " + tr.count),
      orbs: state.orbs ? state.orbs.length : 0,
      advice: advice ? { compName: advice.finalComp?.name || advice.frame?.candidates?.[0]?.name || null, carryName: advice.finalComp?.carry?.name || advice.frame?.candidates?.[0]?.carry?.name || null } : null,
      ms: res.ms ?? null, model: res.model || null, costUsd: res.costUsd ?? null,
    };
    L.writer.appendSnapshot(snap);
    L.snapshotsList.push(snap);
    L.snapshots += 1;
    L.visionCost += Number(snap.costUsd) || 0;
    if (snap.roundId) L.lastRoundId = snap.roundId;
    L.lastScreenType = snap.screenType;
    L.snapshotInterval = snap.screenType === "combat" ? LEARN_COMBAT_SNAP_MS : LEARN_SNAP_MS;
    log.info("learn()", "snapshot", { n: L.snapshots, roundId: snap.roundId, screen: snap.screenType, gold: snap.gold, hp: snap.hp, level: snap.level, items: snap.items.length, ms: snap.ms });
    learnStep("🎓 Học · " + (snap.roundId || "?") + " · " + (snap.hp ?? "?") + " máu · " + (snap.gold ?? "?") + " vàng · lv" + (snap.level ?? "?") + " · " + L.shots + " ảnh · " + L.inputs + " thao tác");
    sendLearnState();
    if (state.gameEnded === true) { log.info("learn()", "state.gameEnded — tự dừng học"); stopLearn("hết trận (gameEnded)"); return; }
    L.otherStreak = snap.screenType === "other" ? L.otherStreak + 1 : 0;
    if (L.otherStreak >= 6) { log.info("learn()", "màn hình không phải TFT 6 lần liên tiếp — tự dừng học"); stopLearn("hết trận (other x6)"); }
  } catch (e) {
    log.warn("learn()", "snapshot lỗi (vẫn tiếp tục ghi): " + (e?.message || e));
  } finally {
    L.snapBusy = false;
  }
}

function learnStatsTick() {
  if (!learnActive || !learn) return;
  const c = learn.counts || {};
  const changed = learn.inputs !== learn.lastLoggedInputs || learn.shots !== learn.lastLoggedShots || learn.snapshots !== learn.lastLoggedSnaps;
  if (!changed) return;
  learn.lastLoggedInputs = learn.inputs;
  learn.lastLoggedShots = learn.shots;
  learn.lastLoggedSnaps = learn.snapshots;
  log.info("learn()", "tiến độ", { inputs: learn.inputs, clicks: c.click || 0, drags: c.drag || 0, keys: c.key || 0, shots: learn.shots, snapshots: learn.snapshots, roundId: learn.lastRoundId });
  learnStep("🎓 Đang học · " + learn.inputs + " thao tác · " + learn.shots + " ảnh · " + learn.snapshots + " snapshot" + (learn.lastRoundId ? " · " + learn.lastRoundId : ""));
}

async function startLearn() {
  if (learnActive) return { ok: true, already: true };
  if (busy || syncing) return { ok: false, error: "Đang phân tích/nạp tri thức — đợi xong hoặc bấm Dừng trước nha anh." };
  if (!input.available()) return { ok: false, error: "Học chơi chỉ hỗ trợ Windows." };
  if (autoplayActive) stopAutoplay("chuyển sang Học chơi");
  try {
    // applyPreparedMatchIfAny() may call stopLearn("setup ván mới") — keep learnActive false until the marker is applied.
    applyPreparedMatchIfAny();
    const mh = ensureMatchRecord();
    learnActive = true;
    const startedAt = Date.now();
    const ldir = await ensureLearnDir(session.id, { matchNumber: matchNumber ?? mh?.matchNumber ?? null, kbPatch: kb?.meta?.patch || null, startedAt }, HISTORY_DIR);
    const writer = createLearnWriter(session.id, HISTORY_DIR);
    learn = {
      sessionId: session.id, matchNumber: matchNumber ?? mh?.matchNumber ?? null, startedAt, writer, tracker: new InputTracker(),
      inputs: 0, snapshots: 0, shots: 0, inputsList: [], snapshotsList: [], shotsList: [], counts: { click: 0, drag: 0, key: 0 },
      lastShotAt: 0, lastInputAt: 0, lastSnapshotAt: 0, snapshotInterval: LEARN_SNAP_MS,
      lastRoundId: null, lastScreenType: null, otherStreak: 0, visionCost: 0, shotBusy: false, snapBusy: false,
      lastLoggedInputs: 0, lastLoggedShots: 0, lastLoggedSnaps: 0, timers: [],
    };
    log.step("learn()", "startLearn()", "BẮT ĐẦU HỌC CHƠI", { sessionId: learn.sessionId, matchNumber: learn.matchNumber, dir: ldir, shotMs: LEARN_SHOT_MS, snapMs: LEARN_SNAP_MS, combatSnapMs: LEARN_COMBAT_SNAP_MS, maxShots: LEARN_MAX_SHOTS, vision: LEARN_VISION });
    recordEvent(session.id, { type: "learn-start", source: "learn" }).catch(() => {});
    sendLearnState();
    send({ type: "progress", text: "🎓 Đang học chơi — em chỉ ghi lại (ảnh + chuột/phím + trạng thái), không bấm gì vào game. Ván #" + (learn.matchNumber ?? "?") + "." });
    learn.timers.push(setInterval(learnPollInputs, 25));
    learn.timers.push(setInterval(() => { learnMaybeShot("timer").catch(() => {}); }, 1000));
    learn.timers.push(setInterval(() => { learnMaybeSnapshot().catch(() => {}); }, 1000));
    learn.timers.push(setInterval(learnStatsTick, 5000));
    return { ok: true, started: true, sessionId: learn.sessionId, matchNumber: learn.matchNumber };
  } catch (e) {
    learnActive = false;
    learn = null;
    log.fail("learn()", "startLearn()", e);
    return { ok: false, error: String(e?.message || e) };
  }
}

function stopLearn(reason = "người dùng bấm Dừng học") {
  const was = learnActive;
  learnActive = false;
  const L = learn;
  learn = null;
  if (!was || !L) return { ok: true, was };
  try { for (const tm of L.timers || []) clearInterval(tm); } catch {}
  const endedAt = Date.now();
  (async () => {
    try {
      await L.writer.flush();
      await pruneLearnShots({ historyDir: HISTORY_DIR });
      let result = null;
      try { result = JSON.parse(await fs.readFile(path.join(L.writer.dir, "result.json"), "utf8")); } catch {}
      const summary = buildLearnSummary({ sessionId: L.sessionId, matchNumber: L.matchNumber, startedAt: L.startedAt, endedAt, inputs: L.inputsList, snapshots: L.snapshotsList, shots: L.shots, result, layout });
      summary.reason = reason;
      summary.wheel = "not-recorded-v1";
      await L.writer.writeSummary(summary);
      await L.writer.flush();
      const c = summary.metrics || {};
      log.ok("learn()", "DỪNG HỌC CHƠI", { reason, sessionId: L.sessionId, matchNumber: L.matchNumber, durationMs: endedAt - L.startedAt, inputs: L.inputs, clicks: c.clicks || 0, drags: c.drags || 0, keys: c.keys || 0, xpClicks: c.xpClicks || 0, rerollClicks: c.rerollClicks || 0, shots: L.shots, snapshots: L.snapshots, dir: L.writer.dir });
      recordEvent(L.sessionId, { type: "learn-end", reason, inputs: L.inputs, shots: L.shots, snapshots: L.snapshots }).catch(() => {});
      send({ type: "learn", active: false, sessionId: L.sessionId, matchNumber: L.matchNumber, summary: { inputs: L.inputs, shots: L.shots, snapshots: L.snapshots, dir: L.writer.dir, durationMs: endedAt - L.startedAt } });
      send({ type: "notice", text: "🎓 Đã dừng học chơi (" + reason + ") — ghi " + L.inputs + " thao tác, " + L.shots + " ảnh, " + L.snapshots + " snapshot." });
    } catch (e) {
      log.warn("learn()", "lỗi khi chốt dữ liệu học: " + (e?.message || e));
    }
  })();
  return { ok: true, was };
}

function registerHotkeys() {
  const failed = [];
  const bind = (accel, fn, name) => {
    try {
      const ok = globalShortcut.register(accel, () => {
        log.info("hotkey", `bấm ${accel} (${name})`);
        fn();
      });
      if (!ok) failed.push(accel);
      log.info("registerHotkeys()", `${accel} (${name}) → ${ok ? "OK" : "FAIL"}`);
    } catch (e) {
      failed.push(accel);
      log.fail("registerHotkeys()", `bind(${accel})`, e);
    }
  };
  bind(HOTKEYS.sync, () => doSync(), "sync");
  bind(HOTKEYS.analyze, () => doAnalyze("analyze"), "analyze");
  bind(HOTKEYS.scout, () => doAnalyze("scout"), "scout");
  bind(HOTKEYS.newGame, () => newGame(), "newGame");
  bind(HOTKEYS.toggle, () => {
    if (!win) return;
    if (win.isVisible()) win.hide();
    else win.showInactive();
  }, "toggle");
  bind(HOTKEYS.autoPlay, () => {
    if (autoplayActive) stopAutoplay("hotkey " + HOTKEYS.autoPlay);
    else startAutoplay();
  }, "autoPlay");
  bind(HOTKEYS.learn, () => {
    if (learnActive) stopLearn("hotkey " + HOTKEYS.learn);
    else startLearn().catch((e) => log.fail("learn()", "hotkey", e));
  }, "learn");
  if (failed.length) send({ type: "notice", text: `Không đăng ký được hotkey: ${failed.join(", ")} — dùng nút trên overlay.` });
}

// ---------- IPC ----------
ipcMain.handle("tft:sync", () => doSync());
ipcMain.handle("tft:analyze", () => {
  log.info("ipc", "tft:analyze (nút bấm)");
  return doAnalyze("analyze");
});
ipcMain.handle("tft:scout", () => {
  log.info("ipc", "tft:scout (nút bấm)");
  return doAnalyze("scout");
});
ipcMain.handle("tft:newGame", () => newGame());
ipcMain.handle("tft:cancel", () => {
  log.info("ipc", "tft:cancel (nút Dừng)");
  return cancelRun("nút Dừng");
});
ipcMain.handle("tft:cancelScout", () => {
  log.info("ipc", "tft:cancelScout (nút Dừng soi)");
  return cancelRun("nút Dừng soi");
});
ipcMain.handle("tft:autoplayStart", () => {
  log.info("ipc", "tft:autoplayStart (nút bấm)");
  return startAutoplay();
});
ipcMain.handle("tft:autoplayStop", () => {
  log.info("ipc", "tft:autoplayStop (nút bấm)");
  return stopAutoplay("nút Dừng Auto");
});
ipcMain.handle("tft:learnStart", async () => {
  log.info("ipc", "tft:learnStart (nút bấm)");
  return startLearn();
});
ipcMain.handle("tft:learnStop", () => {
  log.info("ipc", "tft:learnStop (nút bấm)");
  return stopLearn("nút Dừng học");
});
ipcMain.handle("tft:setCompact", (_event, compact) => applyWindowSize(!!compact));
ipcMain.handle("tft:hide", () => {
  if (win) win.hide();
  return true;
});
ipcMain.handle("tft:quit", () => {
  app.quit();
  return true;
});
ipcMain.handle("tft:getState", () => ({
  kbInfo: kbInfo(), hotkeys: HOTKEYS, model: OPENCODE.visionModel, models: OPENCODE.visionModels, lastSyncReport,
  route: routeUi(), autoplay: autoplayActive, mode: learnActive ? "learn" : autoplayActive ? "auto" : "idle", learn: learnStatus(), actionsFile: actionsFileFor(), layout, compact: compactMode,
  history: { matches: listMatches().length, lessons: countLessons(), nextMatchNumber: nextMatchNumber(), dir: HISTORY_DIR, prepared: readPreparedMatch(), matchNumber },
}));

process.on("uncaughtException", (err) => log.fail("process", "uncaughtException()", err));
process.on("unhandledRejection", (err) => log.fail("process", "unhandledRejection()", err instanceof Error ? err : new Error(String(err))));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      win.showInactive();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    log.startup("TFT Quân Sư ready");
    log.info("app", "config", { models: OPENCODE.visionModels, hotkeys: HOTKEYS, logFile: log.file, kbDir: KB_DIR });
    Menu.setApplicationMenu(null);
    try {
      kb = kbExists(KB_DIR) ? loadKb(KB_DIR) : null;
    } catch (e) {
      kb = null;
      log.fail("app.whenReady()", "loadKb()", e);
    }
    createWindow();
    registerHotkeys();
    pruneOldSessions(SESSIONS_DIR, 5).catch(() => {});
    mediaGc("startup", true).catch(() => {});
    pruneHistory().then((r) => log.info("history", "dọn lịch sử ván", { dir: HISTORY_DIR, ...r })).catch(() => {});
    pruneLearnShots({ historyDir: HISTORY_DIR }).then((r) => { if (r.deleted) log.info("learn()", "dọn ảnh học cũ", r); }).catch(() => {});
    setInterval(() => mediaGc("hourly", true).catch(() => {}), 60 * 60 * 1000);
    log.info("history", "lịch sử ván trước", { matches: listMatches().length, lessons: countLessons(), nextMatchNumber: nextMatchNumber(), dir: HISTORY_DIR });
    setTimeout(() => autoSyncIfNeeded("startup").catch((e) => log.fail("autoSyncIfNeeded()", "startup", e)), 1200);
    setInterval(() => autoSyncIfNeeded("hourly").catch((e) => log.fail("autoSyncIfNeeded()", "hourly", e)), 60 * 60 * 1000);
  });

  app.on("will-quit", () => {
    log.info("app", "thoát");
    finishMatch("thoát app");
    if (autoplayActive) stopAutoplay("thoát app");
    runGuard.cancel("quit");
    autoGuard.cancel("quit");
    globalShortcut.unregisterAll();
  });

  app.on("window-all-closed", () => {
    app.quit();
  });
}
