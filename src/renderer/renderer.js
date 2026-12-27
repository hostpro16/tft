/* global window, document */
const $ = (id) => document.getElementById(id);
const els = {
  readyPill: $("readyPill"),
  kbline: $("kbline"),
  btnSync: $("btnSync"),
  btnAnalyze: $("btnAnalyze"),
  btnScout: $("btnScout"),
  btnNew: $("btnNew"),
  btnAuto: $("btnAuto"),
  btnLearn: $("btnLearn"),
  learnStatus: $("learnStatus"),
  btnHide: $("btnHide"),
  btnCollapse: $("btnCollapse"),
  btnCancelScout: $("btnCancelScout"),
  progress: $("progress"),
  progressText: $("progressText"),
  scoutBanner: $("scoutBanner"),
  scoutList: $("scoutList"),
  report: $("report"),
  content: $("content"),
  modelLine: $("modelLine"),
  autoStatus: $("autoStatus"),
};

let currentKb = null;
let lastAdvice = null;
let lastNarrative = null;
let scoutEntries = [];
let scoutActive = false;
let busyNow = false;
let autoplayOn = false;
let learnOn = false;
let routeBase = null;
let lastRoute = null;
let actionsFile = null;
let compactMode = false;
let matchNumber = null;
const matchPrefix = () => (matchNumber ? `Ván #${matchNumber} · ` : "");

function setCompact(compact) {
  compactMode = !!compact;
  document.body.classList.toggle("compact", compactMode);
  if (els.btnCollapse) els.btnCollapse.textContent = compactMode ? "▾" : "▴";
  if (els.btnCollapse) els.btnCollapse.title = compactMode ? "Mở rộng xem lời khuyên" : "Thu gọn overlay";
  window.tft.setCompact?.(compactMode).catch?.(() => {});
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function renderRoute(route, last) {
  if (route) {
    routeBase = { ...(routeBase || {}), ...route };
    if (route.last) lastRoute = route.last;
  }
  if (last) lastRoute = last;
  const r = routeBase || {};
  const tail = actionsFile ? ` · log: ${actionsFile}` : "";
  els.modelLine.title = "Ảnh chụp lưu tại data/sessions/<trận>/ (tối đa 10 ảnh). Hành động ghi tại data/sessions/<trận>/actions.jsonl" + tail;
  if (lastRoute?.provider && lastRoute?.model) {
    const label = lastRoute.provider === "openrouter" ? "OpenRouter" : "OpenCode (local)";
    const model = String(lastRoute.model).replace(/^openrouter\//, "");
    els.modelLine.textContent = `📤 Gửi ảnh tới: ${label} · ${model}`;
    return;
  }
  if (r.available === "openrouter") {
    els.modelLine.textContent = `📤 Gửi ảnh tới: OpenRouter (ưu tiên) · ${r.openrouterModels?.[0] || "?"}`;
  } else if (r.available === "opencode") {
    els.modelLine.textContent = `📤 Gửi ảnh tới: OpenCode (local) · ${r.opencodeModels?.[0] || "?"}`;
  }
}

function renderRouteFromState(route, model) {
  renderRoute(route);
  if (!routeBase && model) els.modelLine.textContent = `📤 Gửi ảnh tới: OpenCode (local) · ${model}`;
}

function setReady(kbi) {
  currentKb = kbi;
  if (!kbi || !kbi.exists) {
    els.readyPill.textContent = "CHƯA NẠP";
    els.readyPill.className = "pill pill-idle";
    els.kbline.textContent = 'Chưa có kho tri thức — bấm "Nạp tri thức" (F5) trước khi vào trận.';
    if (kbi?.route) renderRoute(kbi.route);
    return;
  }
  els.readyPill.textContent = kbi.stale ? "READY (cũ)" : "READY";
  els.readyPill.className = "pill " + (kbi.stale ? "pill-warn" : "pill-ok");
  const c = kbi.counts || {};
  els.kbline.textContent = `${kbi.set || "?"} · patch ${kbi.patch || "?"} · ${c.comps || 0} comp · ${c.augments || 0} augment · nạp lúc ${fmtTime(kbi.syncedAt)}${kbi.stale ? " (đã cũ, nên nạp lại)" : ""}`;
  if (kbi.route) renderRoute(kbi.route);
}

function renderReport(report, kbi) {
  if (!report) return;
  const lines = (report.lines || []).map((l) => `<li>${esc(l)}</li>`).join("");
  const top = (report.top5 || []).map((t, i) => `<div class="top-row"><span class="rank">#${i + 1}</span><span>${esc(t)}</span></div>`).join("");
  els.report.innerHTML = `
    <div class="report-head">✅ <b>READY</b> — kho tri thức đã nạp xong lúc ${fmtTime(report.syncedAt || kbi?.syncedAt)}</div>
    <ul class="report-lines">${lines}</ul>
    <div class="report-sub">Top 5 comp theo Top 4 Rate:</div>
    <div class="top-list">${top}</div>
  `;
  els.report.classList.remove("hidden");
}

function chips(header) {
  const out = [];
  if (header.level != null) out.push(`Lv ${header.level}`);
  if (header.gold != null) out.push(`${header.gold} vàng`);
  if (header.hp != null) out.push(`${header.hp} máu`);
  if (header.streak) out.push(`chuỗi ${header.streak}`);
  if (header.estClock) out.push(`~${header.estClock} phút trận`);
  if (header.timeLeftSec != null) out.push(`⏳ còn ${header.timeLeftSec}s`);
  return out.map((c) => `<span class="chip">${esc(c)}</span>`).join("");
}

function renderAugment(aug) {
  if (!aug) return "";
  const picks = aug.picks
    .map((p) => {
      const cls = p.verdict === "pick" ? "pick" : p.verdict === "alt" ? "alt" : "avoid";
      const badge = p.verdict === "pick" ? "✅ NÊN CHỌN" : p.verdict === "alt" ? "Dự phòng" : "Tránh";
      return `
        <div class="aug ${cls}">
          <div class="aug-top">
            <span class="aug-badge">${badge}</span>
            <span class="aug-name">${esc(p.name)}</span>
            ${p.tier ? `<span class="tier tier-${esc(p.tier)}">${esc(p.tier)}</span>` : ""}
            ${p.rarity ? `<span class="rarity">${esc(p.rarity)}</span>` : ""}
            <span class="aug-score">${p.score != null ? Number(p.score).toFixed(2) : ""}</span>
          </div>
          <div class="aug-why">${esc(p.why)}</div>
        </div>`;
    })
    .join("");
  return `
    <section class="card card-augment">
      <div class="card-title">🎁 Augment ${aug.critical ? "<span class='star'>★★★</span>" : ""}</div>
      ${aug.note ? `<div class="aug-note">${esc(aug.note)}</div>` : ""}
      <div class="aug-list">${picks}</div>
    </section>`;
}

function renderCompCard(fc) {
  const units = (fc.units || [])
    .map((u) => `<span class="unit cost-${Math.min(5, u.cost || 1)} ${u.target === "3★" ? "unit-3star" : ""}">${esc(u.name)} <small>${u.target || ""}</small></span>`)
    .join("");
  const builds = (fc.carry?.builds || [])
    .map((b) => `<div class="build"><span class="build-items">${esc((b.items || []).join(" + "))}</span> <small>(${b.count || 0} trận)</small></div>`)
    .join("");
  const reasons = (fc.reasons || []).map((r) => `<li>${esc(r)}</li>`).join("");
  return `
    <section class="card card-final">
      <div class="card-title">🏆 Chốt đội hình: <span class="comp-name">${esc(fc.name)}</span></div>
      <div class="chips">
        <span class="chip">Top4 ${(fc.stats.top4Rate * 100).toFixed(1)}%</span>
        <span class="chip">Win ${(fc.stats.winRate * 100).toFixed(1)}%</span>
        <span class="chip">Roll chính ở lv ${fc.rollLevel}</span>
        ${fc.levelling ? `<span class="chip">${esc(fc.levelling)}</span>` : ""}
      </div>
      <div class="units">${units}</div>
      ${fc.carry ? `<div class="carry"><b>Carry: ${esc(fc.carry.name)}</b>${builds}</div>` : ""}
      ${fc.earlyFrame?.length ? `<div class="early"><b>Khung sớm (lv hiện tại):</b> ${esc(fc.earlyFrame.join(", "))}</div>` : ""}
      ${reasons ? `<ul class="reasons">${reasons}</ul>` : ""}
    </section>`;
}

function renderFrame(frame) {
  if (!frame || !frame.candidates?.length) return "";
  const rows = frame.candidates
    .map((c, i) => {
      const pct = Math.max(4, Math.min(100, Math.round((c.score / Math.max(0.01, frame.candidates[0].score)) * 100)));
      return `
        <div class="cand">
          <div class="cand-top">
            <span class="rank">#${i + 1}</span>
            <span class="cand-name">${esc(c.name)}</span>
            <span class="cand-meta">Top4 ${(c.top4Rate * 100).toFixed(1)}%${c.contest ? ` · bị tranh ${c.contest}` : ""}</span>
          </div>
          <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
          <div class="cand-why">${esc((c.reasons || []).join(" · ") || "chưa có tín hiệu rõ")}</div>
          ${c.carry ? `<div class="cand-carry">Carry: ${esc(c.carry.name)}${c.carry.items?.length ? ` — ${esc(c.carry.items.slice(0, 3).join(" + "))}` : ""}</div>` : ""}
          ${c.earlyFrame?.length ? `<div class="cand-early">Khung sớm: ${esc(c.earlyFrame.join(", "))}</div>` : ""}
        </div>`;
    })
    .join("");
  return `
    <section class="card">
      <div class="card-title">🧩 Khung đội gợi ý ${frame.provisional ? '<span class="tag">chưa chốt</span>' : ""}</div>
      <div class="cands">${rows}</div>
    </section>`;
}

function renderLobby(lobby) {
  if (!lobby) return "";
  const scouted = (lobby.scouted || [])
    .map((s) => `<div class="lobby-row"><b>${esc(s.player)}</b>${s.compName ? ` → <span class="comp-name">${esc(s.compName)}</span>` : ""} <small>${esc((s.units || []).slice(0, 6).join(", "))}</small></div>`)
    .join("");
  const contested = (lobby.contested || [])
    .map((c) => `<span class="chip chip-danger">${esc(c.name)} ×${c.players}</span>`)
    .join("");
  const open = (lobby.openComps || []).map((c) => `<span class="chip chip-ok">${esc(c.name)}</span>`).join("");
  const notes = (lobby.notes || []).map((n) => `<li>${esc(n)}</li>`).join("");
  return `
    <section class="card">
      <div class="card-title">👀 Lobby</div>
      ${scouted ? `<div class="lobby-list">${scouted}</div>` : `<div class="muted">Chưa có thông tin đối thủ nào.</div>`}
      ${contested ? `<div class="chip-row"><span class="muted">Đang bị tranh:</span> ${contested}</div>` : ""}
      ${open ? `<div class="chip-row"><span class="muted">Comp cửa mở:</span> ${open}</div>` : ""}
      ${notes ? `<ul class="reasons">${notes}</ul>` : ""}
    </section>`;
}

function renderAdvice(advice, narrative, partial) {
  lastAdvice = advice;
  lastNarrative = narrative;
  const h = advice.header || {};
  const ai = narrative
    ? `
    <section class="card ai-card">
      ${narrative.headline ? `<div class="ai-headline">${esc(narrative.headline)}</div>` : ""}
      ${narrative.actions?.length ? `<ul class="ai-actions">${narrative.actions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
      ${narrative.augment ? `<div class="ai-line"><b>Augment:</b> ${esc(narrative.augment)}</div>` : ""}
      ${narrative.comp ? `<div class="ai-line"><b>Đội hình:</b> ${esc(narrative.comp)}</div>` : ""}
      ${narrative.lobby ? `<div class="ai-line"><b>Lobby:</b> ${esc(narrative.lobby)}</div>` : ""}
    </section>`
    : "";

  const moments = (h.decisionMoments || []).map((m) => `<div class="moment">${esc(m)}</div>`).join("");
  const actions = (advice.actions || [])
    .map((a) => `<li class="${a.urgent ? "urgent" : ""}">${esc(a.text)}</li>`)
    .join("");
  const warnings = (advice.warnings || []).length
    ? `<section class="card card-warn"><div class="card-title">⚠️ Cảnh báo</div><ul class="reasons">${advice.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></section>`
    : "";

  els.content.innerHTML = `
    ${partial ? `<div class="partial">${autoplayOn ? "▶ Auto-play đang chạy…" : "⏳ Đang xử lý…"}</div>` : ""}
    <section class="card card-head">
      <div class="round-line">
        <span class="round-id">${esc(h.roundId || "?")}</span>
        <span class="round-type">${esc(h.roundLabel || "")}</span>
        <span class="screen-type">${esc(h.screenType || "")}</span>
      </div>
      <div class="chips">${chips(h)}</div>
      ${moments}
    </section>
    ${ai}
    ${actions ? `<section class="card"><div class="card-title">⚡ Việc nên làm ngay</div><ul class="actions">${actions}</ul></section>` : ""}
    ${renderAugment(advice.augment)}
    ${advice.finalComp ? renderCompCard(advice.finalComp) : renderFrame(advice.frame)}
    ${renderLobby(advice.lobby)}
    ${warnings}
    <div class="meta-line">KB ${esc(advice.meta?.set || "")} · patch ${esc(advice.meta?.patch || "")}${advice.meta?.syncedAt ? ` · nạp ${fmtTime(advice.meta.syncedAt)}` : ""}</div>
  `;
  els.content.scrollTop = 0;
}

function showProgress(text) {
  els.progressText.textContent = text || "";
  els.progress.classList.remove("hidden");
  updateStopBtn();
}
function hideProgress() {
  els.progress.classList.add("hidden");
  updateStopBtn();
}

function updateStopBtn() {
  const show = busyNow || scoutActive || autoplayOn || learnOn;
  els.btnCancelScout.classList.toggle("hidden", !show);
  els.btnCancelScout.textContent = scoutActive ? "Dừng soi" : learnOn ? "Dừng học" : autoplayOn ? "Dừng Auto" : "Dừng";
}

function renderLearn() {
  if (els.btnLearn) {
    const span = els.btnLearn.querySelector("span");
    if (span) span.textContent = learnOn ? "⏹ Dừng học" : "🎓 Học chơi";
    els.btnLearn.classList.toggle("btn-learn-on", learnOn);
    els.btnLearn.title = learnOn ? "Đang học chơi — chỉ ghi lại, không bấm gì vào game. Bấm để dừng (F4)" : "Học anh chơi: ghi ảnh + toạ độ chuột/phím + trạng thái (F4 bật/tắt)";
    els.btnLearn.disabled = busyNow && !learnOn;
  }
  if (els.learnStatus) {
    const hasText = !!(els.learnStatus.textContent || "").trim();
    els.learnStatus.classList.toggle("hidden", !learnOn && !hasText);
  }
  document.body.classList.toggle("mode-learn", learnOn);
}

function renderAuto() {
  const span = els.btnAuto.querySelector("span");
  if (span) span.textContent = autoplayOn ? "⏹ Dừng tự chơi" : "▶ Tự chơi";
  els.btnAuto.classList.toggle("btn-auto-on", autoplayOn);
  els.btnAuto.title = autoplayOn ? "Đang tự chơi — bấm để dừng khẩn cấp (F10)" : "Tự chơi: tự chụp, tự quyết, tự click (F10 để bật/tắt)";
  if (els.autoStatus && !autoplayOn && !learnOn) els.autoStatus.textContent = matchPrefix() + (busyNow ? "Đang xử lý…" : "Chưa bật — chọn ▶ Tự chơi (F10) hoặc 🎓 Học chơi (F4)");
  els.btnAnalyze.disabled = busyNow || autoplayOn || learnOn;
  els.btnScout.disabled = busyNow || autoplayOn || learnOn;
  els.btnNew.disabled = busyNow || learnOn;
  els.btnSync.disabled = busyNow || learnOn;
  renderLearn();
  updateStopBtn();
}

function setBusy(b) {
  busyNow = b;
  renderAuto();
}

function showNotice(text) {
  showProgress(text);
  clearTimeout(showNotice._t);
  showNotice._t = setTimeout(() => {
    if (!els.progressText.textContent.startsWith("👁") && !autoplayOn) hideProgress();
  }, 5000);
}

function showError(text, where) {
  if (compactMode) setCompact(false);
  hideProgress();
  const div = document.createElement("div");
  div.className = "card card-error";
  div.innerHTML = `<div class="card-title">❌ Lỗi</div><div>${esc(text)}</div>${where ? `<div class="error-where">📍 Ở bước: ${esc(where)} — chi tiết xem log <code>data/logs/app.log</code></div>` : ""}`;
  els.content.prepend(div);
}

function onEvent(p) {
  switch (p.type) {
    case "kb-info":
      setReady(p.kbInfo);
      renderRouteFromState(p.route || p.kbInfo?.route, p.model);
      if (p.lastSyncReport) renderReport(p.lastSyncReport, p.kbInfo);
      break;
    case "progress":
      showProgress(p.text);
      break;
    case "provider":
      renderRoute(null, p.route);
      break;
    case "busy":
      setBusy(true);
      showProgress(p.text ? `⏳ ${p.text}…` : "");
      break;
    case "idle":
      setBusy(false);
      if (!scoutActive && !autoplayOn) hideProgress();
      break;
    case "sync-report":
      setReady(p.kbInfo);
      hideProgress();
      renderReport(p.report, p.kbInfo);
      break;
    case "advice":
      if (!p.partial && !autoplayOn) hideProgress();
      renderAdvice(p.advice, p.narrative, p.partial);
      break;
    case "notice":
      showNotice(p.text);
      break;
    case "error":
      showError(p.text, p.where);
      break;
    case "match":
      matchNumber = p.matchNumber || null;
      if (els.autoStatus) els.autoStatus.textContent = `${matchPrefix()}${autoplayOn ? "Đang tự chơi — em tự chụp, tự quyết, tự click" : "Chưa bật — vào trận rồi bấm Auto-play hoặc F10"}`;
      break;
    case "autoplay":
      autoplayOn = !!p.active;
      if (p.matchNumber) matchNumber = p.matchNumber;
      setCompact(autoplayOn);
      if (p.actionsFile) actionsFile = p.actionsFile;
      renderAuto();
      renderRoute();
      if (els.autoStatus) els.autoStatus.textContent = matchPrefix() + (autoplayOn ? "Đang tự chơi — em tự chụp, tự quyết, tự click" : "Đã dừng — bấm Auto-play hoặc F10 để chạy tiếp");
      if (autoplayOn) showProgress("▶ Auto-play đang bật — em tự chụp, tự quyết, tự click…");
      else if (!busyNow) hideProgress();
      break;
    case "autoplay-step":
      if (els.autoStatus) els.autoStatus.textContent = "Đang tự chơi — em tự chụp, tự quyết, tự click";
      showProgress(p.text);
      break;
    case "learn": {
      learnOn = !!p.active;
      if (p.matchNumber) matchNumber = p.matchNumber;
      if (els.autoStatus) els.autoStatus.textContent = matchPrefix() + (learnOn ? "Đang học chơi — em chỉ ghi lại (ảnh + chuột/phím + trạng thái), không bấm gì vào game" : "Đã dừng học chơi");
      if (els.learnStatus) {
        if (learnOn) els.learnStatus.textContent = "🎓 Đang ghi: " + (p.shots || 0) + " ảnh · " + (p.inputs || 0) + " thao tác · " + (p.snapshots || 0) + " snapshot";
        else if (p.summary) els.learnStatus.textContent = "🎓 Đã lưu " + (p.summary.inputs || 0) + " thao tác · " + (p.summary.shots || 0) + " ảnh · " + (p.summary.snapshots || 0) + " snapshot";
        else els.learnStatus.textContent = "";
      }
      renderAuto();
      if (learnOn) showProgress("🎓 Đang học chơi — em chỉ ghi lại, không bấm gì vào game…");
      else if (!busyNow && !autoplayOn) hideProgress();
      break;
    }
    case "learn-step":
      if (els.learnStatus) { els.learnStatus.textContent = p.text || "🎓 Đang học…"; renderLearn(); }
      break;
    case "autoplay-end":
      showNotice("⏹ Auto-play dừng: " + (p.reason || "xong"));
      break;
    case "scout-start":
      scoutActive = true;
      scoutEntries = [];
      els.scoutList.innerHTML = "";
      els.scoutBanner.classList.remove("hidden");
      updateStopBtn();
      break;
    case "scout-found":
      scoutEntries.push(p.entry);
      els.scoutList.innerHTML = scoutEntries
        .map((e) => `<div class="lobby-row">✓ <b>${esc(e.player)}</b>${e.compName ? ` → <span class="comp-name">${esc(e.compName)}</span>` : ` (${esc((e.units || []).join(", "))})`}</div>`)
        .join("");
      break;
    case "scout-end":
      scoutActive = false;
      updateStopBtn();
      setTimeout(() => els.scoutBanner.classList.add("hidden"), 1200);
      break;
    case "new-game":
      setReady(p.kbInfo);
      lastAdvice = null;
      lastNarrative = null;
      scoutEntries = [];
      els.report.classList.add("hidden");
      matchNumber = p.matchNumber || p.kbInfo?.history?.matchNumber || null;
      if (els.autoStatus) els.autoStatus.textContent = matchPrefix() + "Chưa bật — vào trận rồi bấm Auto-play hoặc F10";
      els.content.innerHTML = `<div class="empty"><div class="empty-title">Trận mới sẵn sàng nè anh 🎮</div><div class="steps">Vào trận rồi bấm <b>▶ Auto-play</b> (<b>F10</b>) để em tự chơi.</div></div>`;
      break;
    default:
      break;
  }
}

els.btnSync.addEventListener("click", () => window.tft.sync());
els.btnAnalyze.addEventListener("click", () => window.tft.analyze());
els.btnScout.addEventListener("click", () => window.tft.scout());
els.btnNew.addEventListener("click", () => window.tft.newGame());
els.btnHide.addEventListener("click", () => window.tft.hide());
els.btnCollapse?.addEventListener("click", () => setCompact(!compactMode));
els.btnCancelScout.addEventListener("click", () => window.tft.cancel?.() ?? window.tft.cancelScout?.());
els.btnAuto.addEventListener("click", async () => {
  try {
    if (autoplayOn) {
      await window.tft.autoplayStop();
    } else {
      if (learnOn) { learnOn = false; await window.tft.learnStop(); }
      const r = await window.tft.autoplayStart();
      if (r && r.ok === false) showError(r.error || "Không bật được Tự chơi", "autoplayStart → IPC");
    }
  } catch (e) {
    showError(String(e?.message || e), "nút Tự chơi → IPC");
  }
});
if (els.btnLearn) els.btnLearn.addEventListener("click", async () => {
  try {
    if (learnOn) {
      await window.tft.learnStop();
    } else {
      if (autoplayOn) { autoplayOn = false; await window.tft.autoplayStop(); }
      const r = await window.tft.learnStart();
      if (r && r.ok === false) showError(r.error || "Không bật được Học chơi", "learnStart → IPC");
    }
  } catch (e) {
    showError(String(e?.message || e), "nút Học chơi → IPC");
  }
});

window.tft.onEvent(onEvent);
window.tft.getState().then((s) => {
  if (s?.kbInfo) setReady(s.kbInfo);
  renderRouteFromState(s?.route, s?.model);
  if (s?.autoplay) { autoplayOn = true; renderAuto(); }
  if (s?.learn?.active || s?.mode === "learn") { learnOn = true; renderAuto(); }
  if (s?.actionsFile) actionsFile = s.actionsFile;
  if (s?.lastSyncReport) renderReport(s.lastSyncReport, s.kbInfo);
});
