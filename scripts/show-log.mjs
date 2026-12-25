// Show recent app logs with step + function tags.
// Usage: node scripts/show-log.mjs [lines=80] [filter=ERROR|WARN|STEP|OK|INFO]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const logFile = path.join(root, "data", "logs", "app.log");
const lines = Number(process.argv[2] || 80);
const filter = (process.argv[3] || "").toUpperCase();
if (!fs.existsSync(logFile)) {
  console.log("Chưa có log:", logFile);
  process.exit(0);
}
let rows = fs.readFileSync(logFile, "utf8").split(/\r?\n/).filter(Boolean);
if (filter) rows = rows.filter((l) => l.includes(`| ${filter.padEnd(5)} |`) || l.includes(`| ${filter} `));
console.log(rows.slice(-lines).join("\n"));
