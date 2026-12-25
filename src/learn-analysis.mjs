// Post-match learn analysis: turn the big-picture summary into a readable markdown report.
import { classifyZone, toLayoutNorm } from "./learn-recorder.mjs";
import { DEFAULT_LAYOUT } from "./game-layout.mjs";

const num = (v, d = "?") => (v == null || Number.isNaN(Number(v)) ? d : String(v));
const unique = (arr) => [...new Set((arr || []).filter(Boolean))];

export function renderLearnAnalysis({ summary = {}, snapshots = [], inputs = [], result = null, kb = null, layout = DEFAULT_LAYOUT } = {}) {
  const s = summary || {};
  const m = s.metrics || {};
  const placement = result?.placement ?? s.placement ?? null;
  const lp = result?.lp ?? s.lp ?? null;
  const lines = [];
  lines.push("# Phân tích Học chơi — Ván #" + num(s.matchNumber) + " (" + (s.sessionId || "?") + ")");
  lines.push("");
  lines.push("- Thời lượng: " + (s.durationMs != null ? Math.round(s.durationMs / 1000) + "s (~" + Math.round(s.durationMs / 60000) + " phút)" : "?"));
  lines.push("- Hạng: " + num(placement) + (lp != null ? " · LP: " + lp : ""));
  lines.push("- Nguồn: " + (s.shots ?? m.shots ?? 0) + " ảnh · " + (s.snapshots ?? m.snapshots ?? 0) + " snapshot · " + (m.clicks || 0) + " click · " + (m.drags || 0) + " kéo · " + (m.keys || 0) + " phím");
  lines.push("- Ghi chú: wheel " + (s.wheel || "not-recorded-v1") + (s.reason ? " · dừng vì: " + s.reason : ""));
  lines.push("");

  // --- rounds table
  lines.push("## Timeline theo vòng");
  lines.push("");
  lines.push("| Vòng | Máu | Vàng | Cấp | Sân (2★/3★) | Comp |");
  lines.push("|---|---|---|---|---|---|");
  for (const r of s.rounds || []) {
    const dHp = r.hpStart != null && r.hpEnd != null ? r.hpEnd - r.hpStart : null;
    const hp = r.hpStart != null || r.hpEnd != null ? num(r.hpStart) + " → " + num(r.hpEnd) + (dHp != null ? " (" + (dHp > 0 ? "+" : "") + dHp + ")" : "") : "?";
    const gold = r.goldStart != null || r.goldEnd != null ? num(r.goldStart) + " → " + num(r.goldEnd) : "?";
    const lv = r.levelStart != null || r.levelEnd != null ? num(r.levelStart) + " → " + num(r.levelEnd) : "?";
    lines.push("| " + (r.roundId || "?") + " | " + hp + " | " + gold + " | " + lv + " | " + (r.boardMax || 0) + " (2★ " + (r.twoStarMax || 0) + "/3★ " + (r.threeStarMax || 0) + ") | " + (r.compName || "?") + " |");
  }
  lines.push("");

  // --- tempo
  lines.push("## Tempo & lên cấp");
  lines.push("");
  const levelUps = (m.levelUps || []).map((u) => "lv " + u.level + " @ " + (u.round || "?")).join(" · ") || "chưa lên cấp nào";
  lines.push("- Lên cấp: " + levelUps);
  lines.push("- Mua XP: " + (m.xpClicks || 0) + " lần mua XP (~" + (m.goldSpentXpEst || 0) + " vàng)");
  lines.push("- Xoay bài: " + (m.rerollClicks || 0) + " lần xoay bài (~" + (m.goldSpentRerollEst || 0) + " vàng)");
  const lvls = (m.levelUps || []).map((u) => Number(u.level));
  const reached8 = lvls.includes(8) || lvls.includes(9);
  const style = (m.rerollClicks || 0) >= 5 && !reached8 ? "REROLL / giữ máu (xoay bài nhiều, chưa lên 8)" : reached8 ? "Fast 8/9 (có lên cấp 8+)" : "Standard (cân bằng lên cấp + mua tướng)";
  lines.push("- Phong cách: " + style);
  lines.push("");

  // --- form timing
  lines.push("## Đội hình lên form");
  lines.push("");
  lines.push("- Chốt comp: " + (m.compLockRound || "chưa rõ"));
  lines.push("- 2★ đầu tiên: " + (m.firstTwoStarRound || "chưa có"));
  lines.push("- 3★ đầu tiên: " + (m.firstThreeStarRound || "chưa có"));
  lines.push("");

  // --- HP
  lines.push("## Quản lý máu");
  lines.push("");
  const drops = m.hpDrops || [];
  if (drops.length) {
    for (const d of drops) lines.push("- " + (d.round || "?") + ": " + d.from + " → " + d.to + " (-" + (d.from - d.to) + ")");
  } else lines.push("- Không tụt máu (hoặc không có snapshot máu).");
  const hpEnds = (s.rounds || []).map((r) => ({ round: r.roundId, hp: r.hpEnd })).filter((x) => x.hp != null);
  if (hpEnds.length) {
    const low = hpEnds.reduce((a, b) => (b.hp < a.hp ? b : a));
    lines.push("- Máu thấp nhất: " + low.hp + " @ " + low.round);
  }
  lines.push("");

  // --- items
  lines.push("## Đồ");
  lines.push("");
  const byRoundItems = [];
  for (const sn of snapshots || []) {
    const its = unique(sn.items || []);
    if (its.length) byRoundItems.push("- " + (sn.roundId || "?") + ": " + its.join(", "));
  }
  lines.push(...(byRoundItems.length ? unique(byRoundItems) : ["- (không có snapshot đồ)"]));
  lines.push("- Ghép đồ: " + (m.combines || 0) + " lần · Lắp đồ: " + (m.equips || 0) + " lần");
  const itemKb = unique((snapshots || []).flatMap((sn) => sn.items || []));
  if (kb && itemKb.length) {
    const recipes = itemKb.map((n) => { const it = kb.findItem?.(n); return it && (it.composition || []).length ? it.name + " = " + it.composition.map((c) => c.replace(/^DA_Component_/, "")).join(" + ") : null; }).filter(Boolean);
    if (recipes.length) lines.push("- Công thức: " + unique(recipes).join(" ; "));
  }
  lines.push("");

  // --- augments
  lines.push("## Lõi augment");
  lines.push("");
  const owned = unique((snapshots || []).flatMap((sn) => sn.augmentsOwned || []));
  lines.push("- Đã có: " + (owned.length ? owned.join(", ") : "?"));
  const offeredRounds = [];
  for (const sn of snapshots || []) {
    const off = unique(sn.augmentsOffered || []);
    if (off.length) offeredRounds.push("- " + (sn.roundId || "?") + ": " + off.join(" | "));
  }
  if (offeredRounds.length) lines.push(...unique(offeredRounds));
  lines.push("");

  // --- positioning (from drags bench->board)
  lines.push("## Vị trí xếp tướng (kéo bench → sân)");
  lines.push("");
  const posCount = { front: 0, "back-corner": 0, "back-row": 0, mid: 0, other: 0 };
  let placing = 0;
  for (const ev of inputs || []) {
    if (!ev || ev.type !== "drag" || !ev.from || !ev.to) continue;
    const pf = toLayoutNorm(ev.from.nx, ev.from.ny, ev.win);
    const pt = toLayoutNorm(ev.to.nx, ev.to.ny, ev.win);
    const zf = classifyZone(pf.x, pf.y, layout);
    const zt = classifyZone(pt.x, pt.y, layout);
    if (!zf.startsWith("bench:") || !zt.startsWith("board:")) continue;
    placing += 1;
    const slot = Number(zt.split(":")[1]);
    if (slot >= 9 && slot <= 11) posCount.front += 1;
    else if (slot === 12 || slot === 13) posCount["back-corner"] += 1;
    else if (slot >= 0 && slot <= 2) posCount["back-row"] += 1;
    else if ((slot >= 3 && slot <= 5) || (slot >= 6 && slot <= 8)) posCount.mid += 1;
    else posCount.other += 1;
  }
  lines.push("- Đặt tướng (" + placing + " lần): front: " + posCount.front + " · back-corner: " + posCount["back-corner"] + " · back-row: " + posCount["back-row"] + " · mid: " + posCount.mid + (posCount.other ? " · other: " + posCount.other : ""));
  lines.push("");

  // --- inputs
  lines.push("## Thao tác");
  lines.push("");
  const zoneTop = Object.entries(m.inputByZone || {}).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + "×" + v).join(" · ") || "-";
  const keyTop = Object.entries(m.keyPresses || {}).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + "×" + v).join(" · ") || "-";
  lines.push("- Vùng click: " + zoneTop);
  lines.push("- Phím: " + keyTop);
  lines.push("");

  // --- verdict
  if (placement == null) {
    lines.push("## Kết luận");
    lines.push("");
    lines.push("- Chưa có kết quả trận — chạy `node scripts/history.mjs result " + (s.sessionId || "<sessionId>") + " <hạng>` rồi phân tích lại.");
    return lines.join("\n") + "\n";
  }
  const good = Number(placement) <= 4;
  lines.push(good ? "## WIN PATTERN (copy vào playbook)" : "## MISTAKE PATTERN (bài học cần tránh)");
  lines.push("");
  const bullets = [];
  if (good) {
    bullets.push("Tempo: " + style + " — " + levelUps + "; XP ~" + (m.xpClicks || 0) + " lần, xoay bài ~" + (m.rerollClicks || 0) + " lần.");
    bullets.push("Lên form: 2★ đầu tiên " + (m.firstTwoStarRound || "?") + ", 3★ đầu tiên " + (m.firstThreeStarRound || "?") + ", chốt comp " + (m.compLockRound || "?") + ".");
    bullets.push("Máu: giữ đến hết trận, các lần tụt: " + (drops.length ? drops.map((d) => d.round + " " + d.from + "→" + d.to).join(", ") : "không tụt") + ".");
    bullets.push("Đồ: ghép " + (m.combines || 0) + " lần, lắp " + (m.equips || 0) + " lần; đồ chính: " + (itemKb.slice(0, 6).join(", ") || "?") + ".");
    bullets.push("Lõi: " + (owned.join(", ") || "?") + ".");
    bullets.push("Vị trí: front " + posCount.front + " · back-corner " + posCount["back-corner"] + " · back-row " + posCount["back-row"] + ".");
  } else {
    const worst = drops.length ? drops.reduce((a, b) => ((b.from - b.to) > (a.from - a.to) ? b : a)) : null;
    bullets.push("Máu: " + (worst ? "tụt mạnh nhất " + worst.round + " (" + worst.from + " → " + worst.to + ")" : "không rõ") + "; máu thấp nhất " + (hpEnds.length ? hpEnds.reduce((a, b) => (b.hp < a.hp ? b : a)).hp + " @ " + hpEnds.reduce((a, b) => (b.hp < a.hp ? b : a)).round : "?") + ".");
    bullets.push("Tempo: " + style + " — " + levelUps + "; XP ~" + (m.xpClicks || 0) + " lần, xoay bài ~" + (m.rerollClicks || 0) + " lần.");
    bullets.push("Lên form: 2★ đầu tiên " + (m.firstTwoStarRound || "?") + " (nên có từ stage 2), 3★ đầu tiên " + (m.firstThreeStarRound || "chưa có") + ".");
    bullets.push("Đồ: ghép " + (m.combines || 0) + " lần, lắp " + (m.equips || 0) + " lần — thiếu đồ sớm dễ mất máu.");
    bullets.push("Lõi: " + (owned.join(", ") || "?") + ".");
  }
  for (const b of bullets) lines.push("- " + b);
  return lines.join("\n") + "\n";
}
