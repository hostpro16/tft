# Learn Mode (Học chơi) + Playbook Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a second mode "🎓 Học chơi" that records the user's manual TFT play (screenshots + mouse/keyboard input + periodic game-state snapshots) into `data/history/<id>/learn/`, produces a timeline analysis, and feeds a playbook back into the existing "▶ Tự chơi" auto-play mode.

**Architecture:** Pure logic lives in `src/learn-recorder.mjs` (input state machine, zone mapping, summary/metrics) and `src/learn-store.mjs` (paths, async JSONL writer, shot GC, result file). `src/main.mjs` wires a learn-mode runtime (25ms input polling via `GetAsyncKeyState`, screenshot timer reusing `captureToFile`, sparse `parseScreen` snapshots, auto-stop, `learn()` logging) over IPC/hotkey F4. `scripts/analyze-learn.mjs` renders `analysis.md`. `src/playbook.mjs` loads `data/playbook/index.json` and biases `autoplay-plan.mjs` / `advisor.mjs` (benchmark level, roll timing, item order, augment picks). Overlay shows exactly 2 main buttons.

**Tech Stack:** Electron (main/preload/renderer), Node ESM, koffi/user32 FFI (`user32.GetAsyncKeyState`, `GetCursorPos`), node:test, existing OpenRouter vision (`parseScreen`, `readItemColumn`).

**Spec:** `docs/superpowers/specs/2026-12-25-learn-mode-design.md`

## Global Constraints

- Learn mode MUST NEVER send synthetic input to the game: `autoAct`/`doClick`/`doDrag`/`doKey` refuse when `learnActive`; recorder only reads state.
- Only record input while TFT window is foreground (`gameTitleOk(input.foreground().title)`); never clipboard, never keys typed outside TFT.
- Learn bundle lives under `data/history/<sessionId>/learn/` (not `data/sessions`, which `pruneOldSessions(...,5)` deletes after 5 days and `runMediaGc` GCs).
- Shots: cap `TFT_LEARN_MAX_SHOTS` (default 300) per match; `pruneLearnShots` keeps shots of the 10 newest learned matches only (inputs/snapshots/summary/analysis kept for all).
- Input polling 25ms; no wheel recording in v1 (documented in summary).
- Screen pixel coords stored; normalized `nx,ny` 0–1000 computed against TFT window rect `gameBounds(TFT_WINDOW_RE)` at event time; each event carries `win:{x,y,w,h}`.
- Vision OFF (`TFT_LEARN_VISION=0`): image+input only, no roundId/state, manual stop only. Default ON: snapshots every `TFT_LEARN_SNAP_MS` (5000) / combat `TFT_LEARN_COMBAT_SNAP_MS` (8000).
- Overlay when app opens has exactly 2 main buttons: `▶ Tự chơi` (F10) and `🎓 Học chơi` (F4); secondary buttons stay reachable via hotkeys only (optional `⋯` details).
- No regression: all existing 99 tests must keep passing; playbook absent/invalid/wrong patch → previous behavior.
- All logs Vietnamese text like surrounding code; tags `learn()`.

## Review Focus

- TFT window moved/resized or DPI-scaled when learning: zone mapping and `nx,ny` must stay correct via window-rect normalization; wrong frame would misclassify clicks (shop vs XP vs roll).
- Very fast click (<25ms) or double-click: tracker must still emit click(s) or at least a click on button release; never crash on stale `downAt`.
- Alt-tab to chat mid-learn: recorder must pause input recording and NOT record chat keystrokes/clicks; resume on return.
- Match end / new setup while learning: learn stops cleanly, flushes JSONL, writes summary; `setup-match` keeps learn data of finished match intact.
- `planAutoplay`/`advisor` with malformed or different-patch playbook: must silently fall back to current rules.

---

### Task 1: Input helpers + pure input tracker

**Files:**
- Modify: `src/input-win.mjs` (add `GetAsyncKeyState` binding + exports `keyDown(vk)`, `mouseState()`)
- Create: `src/learn-recorder.mjs`
- Test: `test/learn-recorder.test.mjs`

**Interfaces:**
- Consumes: `koffi.load("user32.dll")` in `api()` of `src/input-win.mjs`; existing `cursorPos()`, `foreground()`, `gameBounds(re)`.
- Produces:
  - `export function keyDown(vk: number): boolean`
  - `export function mouseState(): {left:boolean,right:boolean,middle:boolean,x1:boolean,x2:boolean}`
  - `export function normPoint(x, y, win: {x:number,y:number,width:number,height:number}): {nx:number, ny:number}`
  - `export function keyName(vk: number): string` (A–Z, 0–9, SPACE, ENTER, TAB, ESC, arrows, SHIFT, CTRL, ALT; else `VK_<hex>`)
  - `export class InputTracker { constructor(opts?: {now?: () => number, dragThresholdPx?: number, dragMaxMs?: number}) ; sample(frame: {t:number,x:number,y:number,buttons:{left:boolean,right:boolean,middle:boolean,x1:boolean,x2:boolean},keysDown:number[],win:{x,y,width,height},foreground:boolean}): Array<LearnInputEvent> }`
  - Event shapes: `{t,type:"click",button,x,y,nx,ny,win}`, `{t,type:"drag",button,from:{x,y,nx,ny},to:{x,y,nx,ny},durationMs,win}`, `{t,type:"key",key,vk,mods:{shift:boolean,ctrl:boolean,alt:boolean},win}`

- [ ] **Step 1: Write failing tests** in `test/learn-recorder.test.mjs`:
  - `keyDown(0x01)` is boolean; `mouseState()` has 5 boolean keys; `normPoint(1280, 720, {x:0,y:0,width:2560,height:1440})` → `{nx:500, ny:500}`; `normPoint(100, 0, {x:-8,y:-20,width:2576,height:1408})` → `nx` between 0 and 1000.
  - tracker emits a `click` (with `nx,ny`, `win`, `button:"left"`) when left pressed & released at same spot (<12px, <3s) while `foreground:true`.
  - tracker emits `drag` with from/to when moved ≥12px then released.
  - tracker emits nothing while `foreground:false` (chat alt-tab) and does not leave stuck state.
  - tracker emits `key` only on transition up→down for pressed VK, with `mods` flags (e.g. SHIFT 0x10 held).
- [ ] **Step 2: Run** `node --test test/learn-recorder.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement** `GetAsyncKeyState` in `input-win.mjs` and `InputTracker`/helpers in `src/learn-recorder.mjs` (per-button pending state `{downAt, downPos, lastPos, maxDist}`; on release compute distance; drop stale if `t - downAt > dragMaxMs` as click).
- [ ] **Step 4: Run** `node --test test/learn-recorder.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat: learn mode input tracker (click/drag/key) + user32 GetAsyncKeyState helper`.

---

### Task 2: Zone classification + learn summary metrics

**Files:**
- Modify: `src/learn-recorder.mjs`
- Test: `test/learn-recorder.test.mjs`

**Interfaces:**
- Produces:
  - `export function classifyZone(nx, ny, layout): string` — returns `"shop:0".."shop:4"`, `"buyXp"`, `"reroll"`, `"augment:0..2"`, `"board:<i>"` (nearest boardSlots within 60 norm), `"bench:<i>"` (within 45), `"item:<i>"` (within 40), `"opponent:<i>"` (within 60 of opponents column), else `"arena"`.
  - `export function buildLearnSummary({ sessionId, matchNumber, startedAt, endedAt, inputs, snapshots, shots, result }): LearnSummary`
    - `summary.rounds`: ordered by snapshot roundId → `{roundId, firstTs, lastTs, hpStart, hpEnd, goldStart, goldEnd, levelStart, levelEnd, boardMax, twoStarMax, threeStarMax, compName, carryName}`
    - `summary.metrics`: `{clicks, drags, keys, wheel:0, inputByZone:{}, keyPresses:{}, xpClicks, rerollClicks, goldSpentXpEst, goldSpentRerollEst, levelUps:[{level,round,ts}], firstTwoStarRound, firstThreeStarRound, compLockRound, hpDrops:[{round,from,to}], shots, snapshots, visionCostUsd}`
    - Classification rules: click in `buyXp` zone → xpClicks (+4 gold est); click in `reroll` → rerollClicks (+2 gold est); drag `bench:* → board:*` counts as `place` count; drag `item:* → item:*` as `combine`, `item:* → board:*`/`bench:*` as `equip`; key presses counted from `key` events.
    - `levelUps`: first snapshot where `level` > previous level.
    - `firstTwoStarRound` / `firstThreeStarRound`: first snapshot whose `board` has a unit with `star>=2` / `star>=3` (or ≥2 units same name if star missing).
- [ ] **Step 1: Write failing tests**: zone mapping with real `DEFAULT_LAYOUT` from `src/game-layout.mjs` (norm coords of `shopSlots[2]` → `"shop:2"`, `buyXp` → `"buyXp"`, `reroll` → `"reroll"`, `boardSlots[10]` → `"board:10"`, `benchSlots[0]` → `"bench:0"`, `itemSlots[1]` → `"item:1"`, mid arena → `"arena"`); summary fixture with 3 snapshots across rounds 2-1/2-2 and input list → asserts xpClicks, rerollClicks, levelUps, firstTwoStarRound, hpDrops, inputByZone.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** in `src/learn-recorder.mjs` (pure, no fs).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: learn zone classification and big-picture summary metrics`.

---

### Task 3: Learn storage + shot GC

**Files:**
- Create: `src/learn-store.mjs`
- Test: `test/learn-store.test.mjs`

**Interfaces:**
- Consumes: `HISTORY_DIR`, `matchDir` from `src/history.mjs`; `IMAGE_RE` from `src/media-gc.mjs`; `fsp` from `node:fs/promises`.
- Produces:
  - `export function learnDirFor(sessionId, dir = HISTORY_DIR): string` → `<dir>/<sessionId>/learn`
  - `export async function ensureLearnDir(sessionId, meta, dir = HISTORY_DIR): Promise<string>` (mkdir `learn/` + `learn/shots/`, writes `meta.json` merging `{sessionId, startedAt, ...meta}`)
  - `export function createLearnWriter(sessionId, dir = HISTORY_DIR): {dir, appendInput(ev), appendSnapshot(snap), writeSummary(obj), flush(): Promise<void>}` — chained async appends to `inputs.jsonl` / `snapshots.jsonl` / `summary.json`; errors swallowed + `onError(err)` callback optional.
  - `export async function pruneLearnShots({ historyDir = HISTORY_DIR, keepMatches = Number(process.env.TFT_LEARN_KEEP_SHOT_MATCHES) || 10, maxShotsPerMatch = Number(process.env.TFT_LEARN_MAX_SHOTS) || 300 } = {}): Promise<{deleted:number, keptMatches:number, keptShots:number}>`
  - `export async function writeLearnResult(sessionId, result, dir = HISTORY_DIR): Promise<string>` (writes `learn/result.json`)
- [ ] **Step 1: Write failing tests** with temp dir (`fs.mkdtemp(path.join(os.tmpdir(), "tft-learn-"))`):
  - `ensureLearnDir("s1", {matchNumber:1})` creates `learn/`, `learn/shots/`, `meta.json` readable with sessionId.
  - writer: append 2 inputs + 1 snapshot, `await flush()`, files have 2 and 1 JSON lines; `writeSummary` round-trips.
  - `pruneLearnShots`: create 12 fake match dirs each with `learn/shots/a.jpg..` (and different mtimes); keeps shots only in 10 newest; within a match with 5 shots & `maxShotsPerMatch:3` deletes 2 oldest; returns counts.
  - `writeLearnResult` writes valid JSON.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `src/learn-store.mjs`.
- [ ] **Step 4: Run** → PASS; `git add`.
- [ ] **Step 5: Commit** `feat: learn storage under data/history with shot GC`.

---

### Task 4: Learn mode runtime in main process (IPC, F4 hotkey, loops, auto-stop, logging)

**Files:**
- Modify: `src/config.mjs` (HOTKEYS add `learn: "F4"`)
- Modify: `src/preload.cjs` (expose `learnStart`, `learnStop`)
- Modify: `src/main.mjs`
- Test: `test/preload.test.mjs` (existing; extend assertion for new preload methods if pattern exists)

**Interfaces:**
- Consumes: Tasks 1–3 (`InputTracker`, `buildLearnSummary`, `ensureLearnDir`, `createLearnWriter`, `pruneLearnShots`, `writeLearnResult`), existing `captureToFile(tag, {signal})` (must support `{dir}` override so learn shots go to `learn/shots/shot-<ts>.jpg`), `parseScreen`, `detectItemSlotsFromBitmap`, `readItemColumn`, `autoAnalyze` item logic, `ensureMatchRecord()`, `applyPreparedMatchIfAny()`, `finishMatch(reason)`, `input.keyDown/mouseState/cursorPos/gameBounds/foreground`.
- Produces:
  - Main state: `let learnActive = false; let learn = null;` `learn = { sessionId, matchNumber, startedAt, writer, tracker, timer, shotTimer?, inputs, shots, snapshots, lastShotAt, lastSnapshotAt, lastRoundId, lastScreenType, otherStreak, visionCost, timers:[...] }`
  - `function startLearn(): {ok:boolean, started?:boolean, already?:boolean, error?:string}`
  - `function stopLearn(reason = "người dùng bấm Dừng học"): {ok:boolean, was:boolean}`
  - IPC: `tft:learnStart`, `tft:learnStop`; `tft:getState` adds `mode` (`"learn"|"auto"|"idle"`), `learn: {active, sessionId, matchNumber, startedAt, inputs, shots, snapshots}`; events `send({type:"learn", active, ...})`; update `send({type:"learn-step", text})` at most every 1s.
  - Hotkey: `bind(HOTKEYS.learn, () => { if (learnActive) stopLearn("hotkey " + HOTKEYS.learn); else startLearn(); }, "learn")`.
  - Block input: at top of `autoAct(...)`: `if (learnActive) throw new Error("Đang ở chế độ Học chơi — không gửi input");`
- Runtime behavior:
  - `startLearn()`: if `autoplayActive` → `stopAutoplay("học anh chơi")`; if `busy || syncing` → `{ok:false, error}`; `applyPreparedMatchIfAny()`; `ensureMatchRecord()`; `const ldir = await ensureLearnDir(session.id, {matchNumber, kbPatch: kb?.meta?.patch, startedAt}, HISTORY_DIR)`; writer = `createLearnWriter`; tracker = `new InputTracker()`; log `learn()` "bắt đầu ghi"; send `{type:"learn", active:true,...}`; start intervals:
    - 25ms input: read `fg = input.foreground()`; `ok = gameTitleOk(fg.title)`; `win = ok ? input.gameBounds(TFT_WINDOW_RE) : null`; when `ok && win`: `cur = input.cursorPos()`, `buttons = input.mouseState()`, `keysDown = TRACKED_VKS.filter(input.keyDown)`; `events = tracker.sample({...})`; each event appended + inputs++ (when `!ok`, call `tracker.sample({...foreground:false})` with dummy pos to reset pending states). If events length: `lastInputAt = now`.
    - Screenshot: every `TFT_LEARN_SHOT_MS` (6000) or after input cluster (`now - lastInputAt >= 400 && lastInputAt > lastShotAt && now - lastShotAt >= 2000`) → `captureToFile("shot", { dir: learnShotsDir })`; add `shots/index.jsonl` line `{ts, file, trigger, roundId}`; shots++; enforce `TFT_LEARN_MAX_SHOTS` deleting oldest; log every 10th shot.
    - Snapshot (if `TFT_LEARN_VISION !== "0"`): first at 1s then every `TFT_LEARN_SNAP_MS`/`COMBAT_SNAP_MS`, plus immediately when previous snapshot's roundId/screenType changed? (next tick checks). Capture via `captureToFile("snap", { dir: os.tmpdir()-like or SESSIONS temp })`? Reuse auto shot path: capture to session dir normally (GC'd) then `parseScreen`, item pixel detect + `readItemColumn` crop when `state.items` missing (factor existing `autoAnalyze` item block into `applyItemDetection(shot, state, signal)` helper), append snapshot `{t, roundId, stage, screenType, level, gold, hp, shop:names, board:bed, bench, items, augmentsOffered, augmentsOwned, traits, orbs, timeLeft, advice:{compName, carryName}}`, snapshots++, visionCost += cost; log `learn()` every snapshot (INFO, not every error noisy), catch errors → `log.warn("learn()", ...)` and continue.
    - Auto-stop: snapshot `state.gameEnded === true` or `screenType === "other"` 6 consecutive snapshots → `stopLearn("hết trận (tự phát hiện)")`. If VISION=0 no auto-stop.
  - `stopLearn(reason)`: clear timers; flush writer; build summary via `buildLearnSummary` from in-memory arrays; write `summary.json` (meta + `{wheel: "not-recorded-v1"}`), call `pruneLearnShots()`, log totals `learn()`; `send({type:"learn", active:false, summary})`; if match started via learn and reason indicates end/bấm dừng → do NOT auto-finalize match (em/agent finalizes after result), but record event `{type:"learn-end", reason}`.
  - Also `stopLearn` when `applyPreparedMatchIfAny()`/`newGame()`/`startAutoplay()` called.
  - `captureToFile(tag, { signal, dir })`: when `dir` passed → write `path.join(dir, \`${tag}-${Date.now()}.jpg\`)` and skip `pruneShots(session dir)`/`mediaGc` for dims; keep existing behavior default.
  - `learn()` debug logs: start (`sessionId, matchNumber, dir, shotMs, snapMs, vision`), every snapshot (round, screen, gold, hp, level, items count, ms, cost), every 10s summary via `setInterval` (`inputs, shots, snapshots, clicks/drags/keys, foreground`), shot errors, stop totals.
- [ ] **Step 1:** extend `test/preload.test.mjs` expecting `learnStart`/`learnStop` functions in exposed API; run → FAIL.
- [ ] **Step 2:** update `preload.cjs`, `config.mjs`; implement main changes; `npm run check`.
- [ ] **Step 3:** run `npm test` (all previous + new pass) and manual smoke `TFT_SMOKE=1` not required; verify `node --check src/main.mjs`.
- [ ] **Step 4: Commit** `feat: learn mode runtime (F4) - 25ms input polling, screenshots, snapshots, auto-stop, learn() logs`.

---

### Task 5: Overlay UI — exactly 2 main buttons + mode badges

**Files:**
- Modify: `src/renderer/index.html`, `src/renderer/renderer.js`, `src/renderer/styles.css`
- Test: `test/preload.test.mjs` (DOM not tested; add a tiny static HTML test in `test/learn-ui.test.mjs` reading `index.html` string to assert exactly 2 main `.btn-main` buttons with ids `btnAuto` and `btnLearn` and secondary buttons are inside `<details class="manual">`).

**Interfaces:**
- Consumes: IPC `learnStart/learnStop`, events `{type:"learn"|"learn-step"}`, `getState().learn/mode`.
- Produces: UI elements `#btnAuto` (label `▶ Tự chơi`, running `⏹ Dừng tự chơi`), `#btnLearn` (label `🎓 Học chơi`, running `⏹ Dừng học`), `#learnStatus` line (`Đang ghi ván #N · mm:ss · X ảnh · Y thao tác`), body classes `mode-learn`; compact view still shows header + 2 buttons.
- Behavior: clicking `btnLearn` → if learnOn then `learnStop()` else `autoplayStop()` (if auto) then `learnStart()`; clicking `btnAuto` → if autoplayOn `autoplayStop()` else (if learnOn `learnStop()`) `autoplayStart()`; `renderAuto`/new `renderLearn` disable conflicting states; `getState` on load restores `learnActive`; collapsed/compact shows badge `AUTO`/`HỌC`.
- Remove/hide secondary buttons from main panel: move `btnSync/btnAnalyze/btnScout/btnNew` into `<details class="manual">` (already there) with CSS collapsed by default; keep `btnCollapse/btnHide`; footer text `F10 tự chơi · F4 học chơi · F7 ẩn`.

- [ ] **Step 1:** write `test/learn-ui.test.mjs` (reads `src/renderer/index.html` + `renderer.js` strings; asserts ids, 2 main buttons, labels, F4 mention, `learnStart` calls) → FAIL.
- [ ] **Step 2:** implement HTML/CSS/JS.
- [ ] **Step 3:** `npm test` → PASS.
- [ ] **Step 4: Commit** `feat: overlay with exactly 2 main mode buttons (Tu choi / Hoc choi)`.

---

### Task 6: Post-match analysis script

**Files:**
- Create: `scripts/analyze-learn.mjs`
- Modify: `scripts/setup-match.mjs` (call `pruneLearnShots()` after `prepareNewMatch`; print learn summary lines)
- Modify: `src/history.mjs` CLI? no — `scripts/history.mjs` add `result <sessionId> <placement>` subcommand calling `writeLearnResult`.
- Test: `test/learn-analysis.test.mjs`

**Interfaces:**
- Consumes: `learn/{inputs.jsonl,snapshots.jsonl,summary.json,result.json,shots/index.jsonl}`, `summary` from `buildLearnSummary`, KB `loadKb()`.
- Produces:
  - `export function renderLearnAnalysis({ summary, snapshots, inputs, result, kb }): string` (pure, in `scripts/analyze-learn.mjs`? export from `src/learn-analysis.mjs` for testability — prefer `src/learn-analysis.mjs` exported + thin CLI script)
  - CLI: `node scripts/analyze-learn.mjs <sessionId> [--placement N]` reads `data/history/<id>/learn/*`, writes `analysis.md`:
    - Header: ván #, placement, LP, duration, comp(s) (from snapshots advice + board traits).
    - Table per round: round, hp (start→end, Δ), gold, level, board units (2★/3★ counts), key actions (buys/places/rolls/xp clicks in that round window), items.
    - Metrics sections: Tempo (level-up rounds vs KB `benchmarkLevel`, XP clicks/gold est, reroll clicks/gold est, whether fast 8/reroll), Form timing (first 2★ / 3★ round, comp-lock round), HP (drops, lowest hp round), Items (combine/equip events from item-zone drags + snapshot items), Augments (offered/owned timeline + chosen guess via click on augment zone), Positioning (drag bench→board slot rows: front rows 9-11 vs back corners 12,13).
    - Heuristic verdict lines: if `placement<=4` → "WIN PATTERN" bullets (what to copy into playbook); else "MISTAKE PATTERN" bullets (where hp fell, late level, etc.).
  - `scripts/history.mjs result <sessionId> <placement> [--lp N]`: writes `learn/result.json` `{placement, lp, recordedAt}`.
- [ ] **Step 1:** write failing tests for `renderLearnAnalysis` with a fixture summary/snapshots/inputs: asserts table contains `2-1`, hp delta, "first 2★" round text, win vs lose verdict switch, and `--placement 1` header.
- [ ] **Step 2:** implement `src/learn-analysis.mjs` + `scripts/analyze-learn.mjs` + history result subcommand + setup-match hook.
- [ ] **Step 3:** run tests + `node scripts/analyze-learn.mjs` on a temp fixture dir.
- [ ] **Step 4: Commit** `feat: learn-match analysis script (timeline, tempo, HP, items, form timing, verdict)`.

---

### Task 7: Playbook loader + integrate into auto-play & advisor

**Files:**
- Create: `src/playbook.mjs`
- Create: `data/playbook/index.json` (initial empty `{updatedAt:null, patch:"19.2b", comps:{}}`) + `data/playbook/PLAYBOOK.md` (seed from Ván #3 lessons: Trickshot Draven Kai'Sa levelRounds/roll/itemOrder/components/positioning from `docs/OBSERVED-PLAY.md`)
- Modify: `src/autoplay-plan.mjs` (`benchmarkLevel` override, reroll floor/fromRound, combine `itemOrder` first, equip owner order), `src/advisor.mjs` (augment pick bonus for comp playbook `augments`)
- Test: `test/playbook.test.mjs`

**Interfaces:**
- Consumes: `HISTORY_DIR`? playbook dir = `path.join(ROOT, "data", "playbook")`; `benchmarkLevel` from timeline; `loadKb` comp ids.
- Produces:
  - `export function loadPlaybook({ dir = PLAYBOOK_DIR, kbPatch = null } = {}): {enabled:boolean, comps:Record<string, PlaybookComp>, patch:string|null}` — `TFT_PLAYBOOK=0` → disabled; malformed JSON → disabled + log WARN; comp entry validated (levelRounds values `^\d+-\d+$`, roll.level 1..10, itemOrder arrays of strings).
  - `export function playbookFor(playbook, compId): PlaybookComp|null`
  - `export function playbookBenchmarkLevel(pb, compId, roundId, fallbackLevelling): number|null` — if comp has `levelRounds`: derive target level for the current round from the latest entry whose round ≤ current round (round compare via `roundInfo` order or simple sort key `stage*10+round`).
  - `export function playbookRollRule(pb, compId): {level:number, fromRound:string, floorGold:number}|null`
- Integration in `autoplay-plan.mjs`:
  - `planAutoplay({ state, advice, kb, memory, now, playbook })` optional param (default `loadPlaybook()` cached by mtime; tests pass explicit).
  - `targetLevel = playbook ? playbookBenchmarkLevel(pb, compId, roundId, levelling) ?? benchmarkLevel(roundId, levelling)`.
  - Reroll: if rule exists → `fromRoundKey(roundId) >= fromRoundKey(rule.fromRound)` and `gold >= rule.floorGold` (still never waits 50); else existing rule.
  - Combine: guide items list = playbook `itemOrder[carry]` names first, then `comp.unitItems`.
  - Equip: owner search order = playbook `itemOrder` owners first, then comp.unitItems.
- Integration in `advisor.mjs` `scoreAugments`: if playbook comp lists `augments` (names), named augments get `+8` score in `pick` ordering (small tie-break, does not override tier S logic).
- [ ] **Step 1:** failing tests in `test/playbook.test.mjs`: load invalid → disabled; valid fixture with comp `431010` `levelRounds {"4":"2-1","6":"3-2","7":"4-1"}` → `playbookBenchmarkLevel(pb,"431010","3-1")`=6, `"4-1"`=7, `"2-1"`=4; `planAutoplay` with playbook roll `{level:7,fromRound:"4-1",floorGold:10}` at 4-1 gold 20 board full no shop → reroll, gold 8 → no reroll; combine uses playbook itemOrder (items B.F.+Recurve Bow+Gargoyle components with carry Draven itemOrder IE first → BF+Gloves not available → falls back).
- [ ] **Step 2:** run → FAIL; implement `src/playbook.mjs` + integrations; seed `data/playbook/index.json` & `PLAYBOOK.md`.
- [ ] **Step 3:** `npm test` → all pass (old 99 + new).
- [ ] **Step 4: Commit** `feat: playbook loader from learned matches; auto-play & advisor consume level/roll/item/augment guidance`.

---

### Task 8: Docs, full verification, app restart

**Files:**
- Modify: `docs/AUTOPLAY.md` (§ 2 chế độ + learn bundle + playbook), `docs/DEBUG.md` (learn-mode debug checklist & log lines), `docs/DECISIONS.md` (§G), `docs/ENVIRONMENT.md` (new env vars), `docs/EXPERIENCE.md`, `AGENTS.md` handoff, `docs/OBSERVED-PLAY.md` cross-link.
- [ ] **Step 1:** update docs.
- [ ] **Step 2:** `npm --prefix C:\Dev\tft test` (expect all pass) + `npm run check`.
- [ ] **Step 3:** restart Electron app (kill + start), verify startup log: `registerHotkeys F4 (learn) → OK`, `tft:getState` mode idle, no errors.
- [ ] **Step 4:** commit + push (`git -C C:\Dev\tft add -A && commit -m "docs: learn mode, playbook loop, 2-button overlay"; push origin main`).

---

## Self-review notes

- Spec §6.1 overlay 2 buttons → Task 5. §6.2 recorder → Tasks 1–4. §6.3 analysis → Task 6 (+ agent writes playbook per spec). §6.4 playbook into auto → Task 7. §6.5 storage/GC → Tasks 3, 6. §7 tests → each task. §7b decisions (25ms polling, history path, vision-off, TFT-rect normalization) → Tasks 1–4.
- Out of scope of this plan (agent workflow after first real learn match): writing new playbook entries from an actual analysed match (done by em after user reports result).
