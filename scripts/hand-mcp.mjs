// MCP stdio server for the TFT hand layer.
// Usage: node scripts/hand-mcp.mjs [--dry] [--log path] [--profile path] [--trace id]
// Protocol: JSON-RPC 2.0, one message per line on stdin/stdout (MCP tools/list + tools/call).
// All hand actions are logged to data/logs/hand-flow.jsonl; stdout is reserved for MCP messages.
import readline from "node:readline";
import { createHand } from "../src/hand/index.mjs";
import { handleMcpMessage, createMcpContext, MCP_SERVER_INFO } from "../src/hand/mcp.mjs";
import { DEFAULT_FLOW_LOG, makeTraceId } from "../src/hand/logger.mjs";

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] != null ? args[i + 1] : def;
};
const dryRun = args.includes("--dry") || process.env.TFT_HAND_DRY === "1";
const logFile = flag("--log", DEFAULT_FLOW_LOG);
const profileFile = flag("--profile", undefined);
const traceId = flag("--trace", makeTraceId("mcp"));

const hand = createHand({ logFile, dryRun, profileFile, traceId });
const ctx = createMcpContext({ hand, logFile, traceId });
console.error(`[tft-hand][mcp] server ${MCP_SERVER_INFO.name} v${MCP_SERVER_INFO.version} ready — dryRun=${dryRun} log=${logFile} trace=${traceId}`);

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();

rl.on("line", (line) => {
  const text = String(line || "").trim();
  if (!text) return;
  chain = chain.then(async () => {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch (e) {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
      return;
    }
    const messages = Array.isArray(msg) ? msg : [msg];
    for (const m of messages) {
      const res = await handleMcpMessage(m, ctx);
      if (res) process.stdout.write(JSON.stringify(res) + "\n");
    }
  }).catch((e) => {
    try {
      hand.logger.error("mcp.server.error", e);
    } catch {}
    process.stderr.write("[tft-hand][mcp] error: " + (e?.message || e) + "\n");
  });
});

rl.on("close", () => {
  chain.finally(() => {
    try { hand.stop("mcp stdin closed"); } catch {}
    process.exit(0);
  });
});
