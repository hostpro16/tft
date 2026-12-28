import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createJevClient, validateQuestions, validateJevAnswers, acceptAnswer } from "../src/brain/jev.mjs";
import { handleMcpMessage, HAND_TOOLS } from "../src/hand/mcp.mjs";
import { createHand } from "../src/hand/index.mjs";
import { createFlowLogger, readFlowLog } from "../src/hand/logger.mjs";

const tmpFile = (prefix) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), prefix)), "flow.jsonl");
const CLIENT = { left: 100, top: 50, width: 1000, height: 500 };

function fakeDriver() {
  const calls = [];
  return {
    calls,
    ensureDpiAware: () => true,
    delay: async () => {},
    gameGeometry: () => ({ found: true, hwnd: "0x1", hwndStr: "0x1", title: "TFT", foreground: { title: "TFT", isGame: true, hwnd: "0x1" }, client: CLIENT, window: null }),
    cursorPos: () => ({ x: 0, y: 0 }),
    moveCursor: (x, y) => calls.push(["move", x, y]),
    mouseDown: (b) => calls.push(["down", b]),
    mouseUp: (b) => calls.push(["up", b]),
    wheel: (d) => calls.push(["wheel", d]),
    keyDown: (vk) => calls.push(["keydown", vk]),
    keyUp: (vk) => calls.push(["keyup", vk]),
    keyToVK: (k) => (k === "space" ? 0x20 : 0x41),
  };
}

const questions = {
  next_action: {
    type: "choice",
    instructions: "Chọn hành động tiếp theo",
    criteria: { pick_orb: "có orb", wait: "chưa cần làm gì" },
  },
  has_orb: {
    type: "noul",
    instructions: "Có orb cần nhặt không?",
    criteria: { true: "có", false: "không" },
  },
};

test("jev validation: questions schema and typed answers (choice/noul/score/box) + confidence accept", () => {
  assert.equal(validateQuestions(questions).ok, true);
  assert.equal(validateQuestions({ q: { type: "choice", instructions: "x", criteria: {} } }).ok, false);
  assert.equal(validateQuestions({ q: { type: "noul", instructions: "x", criteria: { true: "a" } } }).ok, false);
  assert.equal(validateQuestions({ q: { type: "box", instructions: "x" } }).ok, true);
  const good = validateJevAnswers({
    next_action: { type: "choice", choice: "pick_orb", confidence: 0.95, probabilities: { pick_orb: 0.95, wait: 0.05 } },
    has_orb: { type: "noul", noul: 0.99 },
  }, questions);
  assert.equal(good.ok, true);
  const bad = validateJevAnswers({
    next_action: { type: "choice", choice: "roll_shop", confidence: 1.2 },
    has_orb: { type: "noul", noul: 2 },
  }, questions);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => /not in options/.test(e)));
  assert.ok(bad.errors.some((e) => /noul/.test(e)));
  const boxOk = validateJevAnswers({ pos: { type: "box", box: { top: 0.1, bottom: 0.3, left: 0.2, right: 0.4 }, confidence: 0.9 } }, { pos: { type: "box", instructions: "find" } });
  assert.equal(boxOk.ok, true);
  const boxBad = validateJevAnswers({ pos: { type: "box", box: { top: 0.5, bottom: 0.2, left: 0.2, right: 0.4 }, confidence: 0.9 } }, { pos: { type: "box", instructions: "find" } });
  assert.equal(boxBad.ok, false);
  assert.equal(acceptAnswer({ type: "choice", choice: "pick_orb", confidence: 0.5 }, { minConfidence: 0.6 }).accepted, false);
  assert.equal(acceptAnswer({ type: "noul", noul: 0.9 }).accepted, true);
  assert.deepEqual(acceptAnswer({ type: "score", score: 3 }).score, 3);
});

test("jev client: success logs brain.jev.request/response with usage, key redacted; no key fails safely", async () => {
  const file = tmpFile("tft-jev-");
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        id: "dec-1", model: "typesafe/jev-1.16", provider: "typesafe",
        answers: {
          next_action: { type: "choice", choice: "pick_orb", confidence: 0.93, probabilities: { pick_orb: 0.93, wait: 0.07 } },
          has_orb: { type: "noul", noul: 0.97 },
        },
        usage: { input_tokens: 525, output_tokens: 12, cost: 0.000011 },
      }),
    };
  };
  const jev = createJevClient({ fetchImpl, apiKey: "sk-test-secret", logFile: file, traceId: "brain-test-1", endpoint: "https://example.test/api/v1/decisions" });
  const res = await jev.ask({ state: { gold: 32, level: 6, orbs: [{ id: "orb-1" }] }, questions, minConfidence: 0.6 });
  assert.equal(res.ok, true);
  assert.equal(res.accepted.next_action.choice, "pick_orb");
  assert.equal(res.accepted.has_orb.bool, true);
  assert.equal(res.usage.cost, 0.000011);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.test/api/v1/decisions");
  assert.equal(calls[0].init.headers.Authorization, "Bearer sk-test-secret");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, "typesafe/jev-1.16");
  assert.deepEqual(body.questions, questions);
  const raw = fs.readFileSync(file, "utf8");
  assert.ok(!raw.includes("sk-test-secret"));
  const rows = readFlowLog({ file, traceId: "brain-test-1" });
  const req = rows.find((r) => r.event === "brain.jev.request");
  assert.equal(req.data.OPENROUTER_API_KEY, "SET");
  const resp = rows.find((r) => r.event === "brain.jev.response" && r.phase === "ok");
  assert.equal(resp.data.usage.cost, 0.000011);
  assert.equal(resp.data.answers.has_orb.noul, 0.97);

  const noKey = createJevClient({ fetchImpl, apiKey: "", logFile: file, traceId: "brain-test-2" });
  const r2 = await noKey.ask({ state: {}, questions });
  assert.equal(r2.ok, false);
  assert.equal(r2.error.code, "missing_api_key");
  const rows2 = readFlowLog({ file, traceId: "brain-test-2", onlyErrors: true });
  assert.equal(rows2.find((r) => r.event === "brain.jev.error").data.OPENROUTER_API_KEY, "EMPTY");
});

test("jev client: HTTP error and invalid answers are logged with error schema, no throw", async () => {
  const file = tmpFile("tft-jev-err-");
  const fetch401 = async () => ({ ok: false, status: 401, text: async () => "unauthorized" });
  const jev = createJevClient({ fetchImpl: fetch401, apiKey: "sk-x", logFile: file, traceId: "brain-err-1" });
  const r = await jev.ask({ state: {}, questions });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, "jev_auth_error");
  const rows = readFlowLog({ file, traceId: "brain-err-1", onlyErrors: true });
  assert.equal(rows.at(-1).event, "brain.jev.response");
  assert.equal(rows.at(-1).error.code, "jev_auth_error");
  assert.equal(rows.at(-1).data.http_status, 401);

  const fetchBad = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ answers: { next_action: { type: "choice", choice: "nope", confidence: 0.9 }, has_orb: { type: "noul", noul: 0.9 } } }) });
  const jev2 = createJevClient({ fetchImpl: fetchBad, apiKey: "sk-x", logFile: file, traceId: "brain-bad-1" });
  const r2 = await jev2.ask({ state: {}, questions });
  assert.equal(r2.ok, false);
  assert.equal(r2.error.code, "jev_invalid_answers");
  assert.ok(r2.validation.errors.some((e) => /not in options/.test(e)));

  const fetchLow = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ answers: { next_action: { type: "choice", choice: "wait", confidence: 0.3 }, has_orb: { type: "noul", noul: 0.9 } } }) });
  const jev3 = createJevClient({ fetchImpl: fetchLow, apiKey: "sk-x", logFile: file, traceId: "brain-low-1" });
  const r3 = await jev3.ask({ state: {}, questions, minConfidence: 0.6 });
  assert.equal(r3.ok, true);
  assert.equal(r3.rejected.next_action.reason, "low_confidence");
  assert.equal(r3.accepted.has_orb.bool, true);
});

test("MCP: initialize, tools/list, tools/call click_at + stop + jev_decide + errors", async () => {
  const file = tmpFile("tft-mcp-");
  const logger = createFlowLogger({ file, traceId: "mcp-test-1", module: "hand" });
  const hand = createHand({ driver: fakeDriver(), logFile: file, traceId: "mcp-test-1" });
  const fakeJev = { ask: async ({ questions: q }) => ({ ok: true, answers: { next_action: { type: "choice", choice: "pick_orb", confidence: 0.95 }, has_orb: { type: "noul", noul: 0.99 } }, accepted: { next_action: { accepted: true, choice: "pick_orb" }, has_orb: { accepted: true, bool: true } }, usage: { input_tokens: 10, output_tokens: 1, cost: 0.00001 }, validation: { ok: true, errors: [] }, latency_ms: 12, model: "typesafe/jev-1.16" }) };
  const ctx = { hand, jev: fakeJev, logger };
  const init = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } }, ctx);
  assert.equal(init.result.protocolVersion, "2024-11-05");
  assert.equal(init.result.serverInfo.name, "tft-hand");
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  assert.equal(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, ctx), null);
  const list = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, ctx);
  const names = list.result.tools.map((t) => t.name);
  for (const n of ["click_at", "right_click_at", "drag", "move_to", "press_key", "scroll", "get_geometry", "selftest", "stop", "reset", "jev_decide"]) assert.ok(names.includes(n), n);
  const click = await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "click_at", arguments: { u: 0.5, v: 0.5 } } }, ctx);
  assert.equal(click.result.isError, false);
  const parsed = JSON.parse(click.result.content[0].text);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.clicked_screen, [600, 300]);
  const bad = await handleMcpMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "click_at", arguments: { u: "nope", v: 0.5 } } }, ctx);
  assert.equal(bad.result.isError, true);
  assert.equal(JSON.parse(bad.result.content[0].text).error.code, "invalid_arguments");
  const stop = await handleMcpMessage({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "stop", arguments: { reason: "test" } } }, ctx);
  assert.equal(stop.result.isError, false);
  const blocked = await handleMcpMessage({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "right_click_at", arguments: { u: 0.5, v: 0.5 } } }, ctx);
  assert.equal(blocked.result.isError, true);
  const jd = await handleMcpMessage({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "jev_decide", arguments: { state: { gold: 10 }, questions } } }, ctx);
  assert.equal(jd.result.isError, false);
  assert.equal(JSON.parse(jd.result.content[0].text).accepted.next_action.choice, "pick_orb");
  const unknown = await handleMcpMessage({ jsonrpc: "2.0", id: 8, method: "bogus" }, ctx);
  assert.equal(unknown.error.code, -32601);
  const rows = readFlowLog({ file, traceId: "mcp-test-1" });
  assert.ok(rows.some((r) => r.event === "mcp.tool.call" && r.data.tool === "click_at"));
  assert.ok(rows.some((r) => r.event === "mcp.tool.result" && r.phase === "error" && r.data.tool === "click_at"));
});

test("MCP stdio script: initialize + tools/list round-trip, stdout only JSON-RPC", async () => {
  const file = tmpFile("tft-mcp-stdio-");
  const child = spawn(process.execPath, ["scripts/hand-mcp.mjs", "--dry", "--log", file, "--trace", "mcp-e2e-1"], { cwd: path.resolve("."), stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (b) => (out += b.toString()));
  child.stderr.on("data", (b) => (err += b.toString()));
  const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout — stdout: " + out + " stderr: " + err)), 8000);
    const iv = setInterval(() => {
      if (out.includes('"id":2') || out.includes('"id": 2')) {
        clearTimeout(t);
        clearInterval(iv);
        resolve();
      }
    }, 50);
  });
  child.kill();
  const lines = out.trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, 2);
  const init = JSON.parse(lines[0]);
  const list = JSON.parse(lines[1]);
  assert.equal(init.id, 1);
  assert.equal(init.result.serverInfo.name, "tft-hand");
  assert.equal(list.id, 2);
  assert.ok(list.result.tools.some((t) => t.name === "drag"));
  const rows = readFlowLog({ file, traceId: "mcp-e2e-1" });
  assert.ok(rows.some((r) => r.event === "mcp.server.start"));
});
