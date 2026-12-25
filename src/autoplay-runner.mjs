// Auto-play loop runner (coordination layer).
// Pure policy: autoplay-plan.mjs (planAutoplay). Input execution: main.mjs autoAct() -> input-win.mjs (koffi/user32).
// Each iteration: capture TFT window -> parse state -> advisor -> plan -> act -> delay.
// Stops when plan says stop (game ended / too many non-TFT screens), on abort signal (F10), or after too many consecutive errors.
import { planAutoplay } from "./autoplay-plan.mjs";
import { normName } from "./kb.mjs";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} ctx
 * @param {AbortSignal} ctx.signal
 * @param {() => boolean} [ctx.isCurrent]
 * @param {object} ctx.kb
 * @param {(o:{signal:AbortSignal}) => Promise<string>} ctx.capture -> imagePath
 * @param {(shot:string, o:{signal:AbortSignal, step:string}) => Promise<{state:object, advice:object}>} ctx.analyze
 * @param {(shot:string, names:string[], o:{signal:AbortSignal}) => Promise<Array<{index:number,name?:string,x:number,y:number}>>} ctx.locateAugment
 * @param {(action:object, o:object) => Promise<{ok?:boolean, detail?:string, delayMs?:number, placement?:{name:string,boardSlot:number}}>} ctx.act
 * @param {(text:string)=>void} [ctx.onProgress]
 * @param {(ev:object)=>void} [ctx.onEvent]
 * @param {(ms:number)=>Promise<void>} [ctx.sleep]
 * @param {object} ctx.log
 */
export async function runAutoplayLoop(ctx) {
  const { signal, isCurrent, kb, capture, analyze, locateAugment, act, onProgress, onEvent, log } = ctx;
  const sleep = ctx.sleep || defaultSleep;
  const memory = { otherStreak: 0, placements: {}, lastScoutAt: 0, nextOpponent: 0 };
  const startedAt = Date.now();
  const MAX_MS = Number(process.env.TFT_AUTOPLAY_MAX_MS || 45 * 60 * 1000);
  let iterations = 0;
  let consecutiveErrors = 0;
  const aborted = () => !!signal?.aborted || (isCurrent && !isCurrent());
  const alive = () => !aborted();

  log.step("auto", "runAutoplayLoop()", "vào vòng lặp auto-play", { maxMs: MAX_MS, kbPatch: kb?.meta?.patch || null });

  while (alive()) {
    if (Date.now() - startedAt > MAX_MS) return { stopped: true, reason: "quá thời gian tối đa", iterations };
    iterations++;
    const tag = `auto #${iterations}`;
    try {
      onProgress?.(`▶ Auto-play · lượt ${iterations} — đang chụp màn hình game…`);
      const shot = await capture({ signal });
      if (aborted()) {
        log.info(tag, "runAutoplayLoop()", "đã dừng ngay sau capture (không analyze/không input)", { iterations });
        return { stopped: false, reason: "aborted", iterations };
      }

      onProgress?.(`▶ Auto-play · lượt ${iterations} — em đang đọc trận & quyết định…`);
      const { state, advice } = await analyze(shot, { signal, step: `${tag} analyze` });
      if (aborted()) {
        log.info(tag, "runAutoplayLoop()", "đã dừng sau analyze (không input)", { iterations });
        return { stopped: false, reason: "aborted", iterations };
      }

      memory.otherStreak = state.screenType === "other" ? (memory.otherStreak || 0) + 1 : 0;
      if (state.scoutedPlayer) memory.lastScoutAt = Date.now();

      const actions = planAutoplay({ state, advice, kb, memory, now: Date.now() });
      const first = actions[0];
      log.step(`${tag} plan`, "planAutoplay()", `kế hoạch: ${actions.map((a) => a.type + (a.name ? ":" + a.name : "")).join(" → ") || "(rỗng)"}`, {
        roundId: state.roundId, screenType: state.screenType, level: state.level, gold: state.gold, hp: state.hp,
        reason: first?.reason || null,
      });
      if (first?.reason) onProgress?.(`▶ Lượt ${iterations} · ${state.roundId || "?"} · lv${state.level ?? "?"} · ${state.gold ?? "?"} vàng · ${state.hp ?? "?"} máu — ${first.reason}`);
      onEvent?.({
        type: "autoplay-step",
        iteration: iterations,
        text: `▶ Lượt ${iterations} · ${state.roundId || "?"} · lv${state.level ?? "?"} · ${state.gold ?? "?"} vàng · ${state.hp ?? "?"} máu — ${first?.reason || first?.type || ""}`,
      });

      for (const rawAction of actions) {
        if (aborted()) return { stopped: false, reason: "aborted", iterations };
        const action = { ...rawAction };
        if (action.type === "stop") {
          log.info(`${tag} plan`, "planAutoplay()", "STOP: " + action.reason);
          return { stopped: true, reason: action.reason, iterations };
        }
        if (action.type === "wait") {
          await sleep(Math.min(action.ms || 900, 4500));
          break;
        }
        if (action.type === "augment") {
          const names = (state.augmentsOffered || []).map((a) => a.name);
          try {
            const cards = await locateAugment(shot, names, { signal });
            if (aborted()) return { stopped: false, reason: "aborted", iterations };
            const card = (cards || []).find((c) => c.index === action.index || (c.name && normName(c.name) === normName(action.name)));
            if (card && Number.isFinite(card.x) && Number.isFinite(card.y)) {
              action.x = card.x;
              action.y = card.y;
              log.ok(`${tag} locateAugment`, "locateAugment()", `thẻ "${action.name}" tại (${Math.round(card.x)},${Math.round(card.y)})/1000`, { cards });
            } else {
              log.warn(`${tag} locateAugment`, "locateAugment()", "không định vị được thẻ — dùng layout đã canh", { cards });
            }
          } catch (e) {
            if (e?.cancelled || aborted()) return { stopped: false, reason: "aborted", iterations };
            log.warn(`${tag} locateAugment`, "locateAugment()", "lỗi — dùng layout đã canh: " + (e?.message || e));
          }
        }
        const res = await act(action, { signal, step: `${tag} act(${action.type})`, shot, state, advice });
        if (aborted()) {
          log.info(tag, "runAutoplayLoop()", "đã dừng ngay sau act", { iterations, type: action.type });
          return { stopped: false, reason: "aborted", iterations };
        }
        if (res?.placement?.name != null) memory.placements[normName(res.placement.name)] = res.placement.boardSlot;
        if (action.type === "scout") {
          memory.lastScoutAt = Date.now();
          memory.nextOpponent = ((action.opponentIndex ?? 0) + 1) % 8;
        }
        log.ok(`${tag} act`, `autoAct(${action.type})`, `${res?.ok === false ? "✗" : "✓"} ${res?.detail || action.type}`, { delayMs: res?.delayMs });
        if (res?.detail) onProgress?.(`▶ Lượt ${iterations} · ${res.detail}`);
        onEvent?.({ type: "autoplay-step", iteration: iterations, text: `▶ Lượt ${iterations} · ${res?.detail || action.type}` });
        await sleep(res?.delayMs ?? 350);
      }
      consecutiveErrors = 0;
      await sleep(220);
    } catch (e) {
      if (e?.cancelled || aborted()) {
        log.info(tag, "runAutoplayLoop()", "đã dừng theo yêu cầu", { iterations });
        return { stopped: false, reason: "aborted", iterations };
      }
      consecutiveErrors++;
      log.fail(tag, "runAutoplayLoop()", e, { iterations, consecutiveErrors });
      if (consecutiveErrors >= 6) return { stopped: true, reason: `quá nhiều lỗi liên tiếp (${consecutiveErrors}): ${e?.message || e}`, iterations };
      await sleep(1500);
    }
  }
  return { stopped: false, reason: "aborted", iterations };
}
