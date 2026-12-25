import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import fss from "node:fs";
import os from "node:os";
import path from "node:path";
import { learnDirFor, ensureLearnDir, createLearnWriter, pruneLearnShots, writeLearnResult } from "../src/learn-store.mjs";

const tmpDir = () => fs.mkdtemp(path.join(os.tmpdir(), "tft-learn-"));

test("learnDirFor/ensureLearnDir create learn dir + shots + meta.json", async () => {
  const dir = await tmpDir();
  assert.equal(learnDirFor("s1", dir), path.join(dir, "s1", "learn"));
  const ldir = await ensureLearnDir("s1", { matchNumber: 4, startedAt: 123 }, dir);
  assert.equal(ldir, path.join(dir, "s1", "learn"));
  assert.ok(fss.existsSync(path.join(ldir, "shots")));
  const meta = JSON.parse(await fs.readFile(path.join(ldir, "meta.json"), "utf8"));
  assert.equal(meta.sessionId, "s1");
  assert.equal(meta.matchNumber, 4);
});

test("createLearnWriter appends inputs/snapshots as JSONL and writes summary.json", async () => {
  const dir = await tmpDir();
  await ensureLearnDir("s2", {}, dir);
  const w = createLearnWriter("s2", dir);
  w.appendInput({ t: 1, type: "click", nx: 10, ny: 20 });
  w.appendInput({ t: 2, type: "key", key: "D" });
  w.appendSnapshot({ t: 3, roundId: "2-1", gold: 10 });
  await w.writeSummary({ sessionId: "s2", rounds: [] });
  await w.flush();
  const inputs = (await fs.readFile(path.join(w.dir, "inputs.jsonl"), "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(inputs.length, 2);
  assert.equal(inputs[1].key, "D");
  const snaps = (await fs.readFile(path.join(w.dir, "snapshots.jsonl"), "utf8")).trim().split("\n").map(JSON.parse);
  assert.equal(snaps[0].roundId, "2-1");
  const sum = JSON.parse(await fs.readFile(path.join(w.dir, "summary.json"), "utf8"));
  assert.equal(sum.sessionId, "s2");
});

test("pruneLearnShots keeps shots of the 10 newest learned matches and caps shots per match", async () => {
  const dir = await tmpDir();
  const now = Date.now();
  for (let mi = 0; mi < 12; mi++) {
    const sid = "m" + String(mi).padStart(2, "0");
    const ldir = await ensureLearnDir(sid, { startedAt: now - (12 - mi) * 60000 }, dir);
    const shots = path.join(ldir, "shots");
    const count = mi === 11 ? 5 : 2;
    for (let k = 0; k < count; k++) {
      const p = path.join(shots, "shot-" + k + ".jpg");
      await fs.writeFile(p, "x");
      const t = new Date(now - (count - k) * 1000);
      await fs.utimes(p, t, t);
    }
  }
  const res = await pruneLearnShots({ historyDir: dir, keepMatches: 10, maxShotsPerMatch: 3 });
  assert.equal(res.deleted, 6);
  assert.equal(res.keptMatches, 10);
  assert.equal(res.keptShots, 21);
  assert.equal(fss.readdirSync(path.join(learnDirFor("m00", dir), "shots")).length, 0);
  assert.equal(fss.readdirSync(path.join(learnDirFor("m01", dir), "shots")).length, 0);
  assert.equal(fss.readdirSync(path.join(learnDirFor("m02", dir), "shots")).length, 2);
  assert.equal(fss.readdirSync(path.join(learnDirFor("m11", dir), "shots")).length, 3);
});

test("writeLearnResult stores result.json", async () => {
  const dir = await tmpDir();
  const p = await writeLearnResult("s3", { placement: 1, lp: 42 }, dir);
  const j = JSON.parse(await fs.readFile(p, "utf8"));
  assert.equal(j.placement, 1);
  assert.equal(j.lp, 42);
  assert.ok(j.recordedAt);
});
