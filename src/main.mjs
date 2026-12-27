// Electron main: overlay quân sư — chụp ảnh theo yêu cầu (F8/F9), đọc trận, gợi ý logic; không gửi input vào game.
// Every step is logged with its step id + function name to data/logs/app.log (see src/logger.mjs).
import { app, BrowserWindow, globalShortcut, desktopCapturer, screen, ipcMain, Menu, nativeImage } from "electron";
import path from "node:path";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ROOT, KB_DIR, SESSIONS_DIR, OPENCODE, HOTKEYS, TOKEN_SAVING } from "./config.mjs";
import { loadKb, kbExists } from "./kb.mjs";
import { analyze as runAdvisor, normalizeState } from "./advisor.mjs";
import { newSession, saveSession, pruneOldSessions } from "./session.mjs";
import { diffKb } from "./kbdiff.mjs";
import { parseScreen, parseScout, routeInfo } from "./vision.mjs";
import { sleep } from "./opencode.mjs";
import { log, traced } from "./logger.mjs";
import { createRunGuard } from "./run-guard.mjs";
import { pickCaptureSource, hideOverlayDelay } from "./capture-plan.mjs";
import { clampToWorkArea } from "./window-bounds.mjs";
import { runMediaGc } from "./media-gc.mjs";
import { startMatch, recordEvent, finalizeMatch, nextMatchNumber, listMatches, countLessons, pruneHistory, maxRoundId, HISTORY_DIR } from "./history.mjs";
import { consumePreparedMatch, readPreparedMatch } from "./match-setup.mjs";
import fsSync from "node:fs";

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
const runGuard = createRunGuard();
let lastShotHash = null; // token saving: skip vision when the exact same screenshot is analyzed again
let lastAnalysis = null; // { hash, state, advice, at }
let matchNumber = null;
let matchStarted = false;
let matchFinalized = true;
let matchStats = null;
let lastMediaGc = 0;

const cancelError = () => Object.assign(new Error("cancelled"), { cancelled: true });
const actionsFileFor = (s = session) => path.join(SESSIONS_DIR, s.id, "actions.jsonl");
const fileHashSync = (file) => {
  try {
    return crypto.createHash("sha1").update(fsSync.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
};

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
  send({ type: "notice", text: `🆕 Đã setup Ván #${matchNumber ?? "?"} — vào trận tới mốc quan trọng rồi bấm 🎯 Phân tích (F8) nha anh.` });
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
  if (busy || syncing) return;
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

// ---------- analyze ----------
async function ensureKb() {
  if (kb) return kb;
  if (kbExists(KB_DIR)) {
    kb = loadKb(KB_DIR);
    return kb;
  }
  throw new Error('Chưa có kho tri thức. Anh bấm "Nạp tri thức" (F5) trước khi vào trận nha.');
}

async function finalizeAndShow(advice, state, k, { signal = null, isCurrent = () => true } = {}) {
  const narrative = null; // thuần logic: lời khuyên 100% từ advisor engine, không gọi thêm LLM (tiết kiệm token)
  const stale = () => signal?.aborted || !isCurrent();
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
      const fin = await finalizeAndShow(advice, scoutState, k, { signal, isCurrent: run.isCurrent });
      return fin.cancelled ? { ok: false, cancelled: true } : { ok: true };
    }

    // ---- BƯỚC 1/4: chụp màn hình + đọc ảnh
    send({ type: "progress", text: "1/4 Đang chụp màn hình & đọc trận…" });
    const shot = await traced("analyze 1/4 captureToFile()", "captureToFile(shot)", {}, () => captureToFile("shot", { signal }));
    if (stale()) return { ok: false, cancelled: true };
    // Token saving: same exact screenshot as last analyze → reuse cached state/advice, skip vision call (still saved ảnh).
    const shotHash = TOKEN_SAVING.cacheSameShot ? fileHashSync(shot) : null;
    if (shotHash && lastAnalysis?.hash === shotHash && lastAnalysis.mode === "analyze" && lastAnalysis.state && lastAnalysis.advice) {
      lastState = lastAnalysis.state;
      log.info("doAnalyze()", "ảnh trùng lần phân tích trước — dùng lại kết quả, bỏ qua gọi vision (tiết kiệm token)", { file: path.basename(shot), roundId: lastAnalysis.state.roundId || null });
      send({ type: "advice", advice: lastAnalysis.advice, narrative: null, partial: false });
      send({ type: "notice", text: "📸 Ảnh không đổi so với lần trước — dùng lại kết quả, không tốn token nha anh." });
      return { ok: true, cached: true };
    }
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

    // ---- BƯỚC 3/4: gợi ý soi lobby thủ công (KHÔNG tự chụp nhiều ảnh — tiết kiệm token); anh bấm F9 khi mở bàn đối thủ.
    if (looksLikeGame && advice.scout?.need && !state.scoutedPlayer && state.screenType !== "scout") {
      log.info("analyze 3/4 soi lobby", "shouldScout()", "cần soi lobby — nhắc anh bấm F9 thủ công (tiết kiệm token)", advice.scout);
      advice.warnings.push("Chưa soi lobby — anh mở bàn đối thủ rồi bấm 👁 Soi lobby (F9) nha (mỗi lần 1 ảnh, tiết kiệm token).");
    }

    // ---- BƯỚC 4/4: chốt lời khuyên + hiển thị
    step = "analyze 4/4 finalizeAndShow()";
    const fin = await finalizeAndShow(advice, state, k, { signal, isCurrent: run.isCurrent });
    if (fin.cancelled) return { ok: false, cancelled: true };
    if (shotHash) lastAnalysis = { hash: shotHash, mode: "analyze", state, advice, at: Date.now() };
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

// ---------- controls ----------
function cancelRun(reason = "người dùng bấm Dừng") {
  const wasBusy = busy;
  runGuard.cancel(reason);
  scoutWatchCancel = true;
  log.info("cancelRun()", "yêu cầu dừng", { reason, busy, wasBusy });
  if (wasBusy) send({ type: "progress", text: "⏹ Đang dừng…" });
  return true;
}

async function newGame() {
  if (busy) return { ok: false };
  if (applyPreparedMatchIfAny()) return { ok: true, prepared: true };
  runGuard.cancel("new-game");
  scoutWatchCancel = true;
  finishMatch("trận mới");
  log.info("newGame()", "trận mới", { oldSession: session.id, oldMatchNumber: matchNumber, oldLobby: Object.keys(session.lobby || {}).length });
  session = newSession();
  lastState = null;
  lastAnalysis = null;
  matchStarted = false;
  matchFinalized = true;
  matchStats = null;
  matchNumber = null;
  await saveSession(session).catch(() => {});
  send({ type: "new-game", kbInfo: kbInfo(), matchNumber: null });
  return { ok: true };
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
  route: routeUi(), compact: compactMode,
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
    setInterval(() => mediaGc("hourly", true).catch(() => {}), 60 * 60 * 1000);
    log.info("history", "lịch sử ván trước", { matches: listMatches().length, lessons: countLessons(), nextMatchNumber: nextMatchNumber(), dir: HISTORY_DIR });
    setTimeout(() => autoSyncIfNeeded("startup").catch((e) => log.fail("autoSyncIfNeeded()", "startup", e)), 1200);
    setInterval(() => autoSyncIfNeeded("hourly").catch((e) => log.fail("autoSyncIfNeeded()", "hourly", e)), 60 * 60 * 1000);
  });

  app.on("will-quit", () => {
    log.info("app", "thoát");
    finishMatch("thoát app");
    runGuard.cancel("quit");
    globalShortcut.unregisterAll();
  });

  app.on("window-all-closed", () => {
    app.quit();
  });
}
