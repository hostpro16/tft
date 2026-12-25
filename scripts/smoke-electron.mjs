// Smoke test: launch Electron overlay briefly, verify renderer loads, then quit.
// Usage: node scripts/smoke-electron.mjs
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const electronBin = path.join(root, "node_modules", "electron", "dist", "electron.exe");
const child = spawn(electronBin, ["."], { cwd: root, env: { ...process.env, TFT_SMOKE: "1" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: false });
let out = "";
let err = "";
child.stdout.on("data", (b) => (out += b.toString()));
child.stderr.on("data", (b) => (err += b.toString()));
const timer = setTimeout(() => {
  console.log("TIMEOUT — killing electron");
  child.kill();
}, 25000);
child.on("close", (code) => {
  clearTimeout(timer);
  console.log("exit code:", code);
  console.log("stdout:", out.trim().split(/\r?\n/).slice(-12).join("\n"));
  if (err.trim()) console.log("stderr:", err.trim().split(/\r?\n/).slice(-8).join("\n"));
  process.exit(code === 0 && /\[smoke\] renderer loaded/.test(out) ? 0 : 1);
});
