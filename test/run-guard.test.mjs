import test from "node:test";
import assert from "node:assert/strict";
import { createRunGuard } from "../src/run-guard.mjs";

test("begin returns a current token and cancels the previous run", () => {
  const guard = createRunGuard();
  const first = guard.begin();
  assert.equal(first.isCurrent(), true);
  assert.equal(first.signal.aborted, false);

  const second = guard.begin();
  assert.equal(first.isCurrent(), false);
  assert.equal(first.signal.aborted, true);
  assert.equal(first.signal.reason, "superseded");
  assert.equal(second.isCurrent(), true);
  assert.equal(second.signal.aborted, false);
});

test("cancel aborts the active run and makes its token stale", () => {
  const guard = createRunGuard();
  const run = guard.begin();
  guard.cancel("user-stop");
  assert.equal(run.isCurrent(), false);
  assert.equal(run.signal.aborted, true);
  assert.equal(run.signal.reason, "user-stop");
  assert.equal(guard.isCurrent(run.token), false);
});

test("a newer begin after cancel starts fresh and stays current", () => {
  const guard = createRunGuard();
  const first = guard.begin();
  guard.cancel("stop");
  const second = guard.begin();
  assert.equal(first.isCurrent(), false);
  assert.equal(second.isCurrent(), true);
  assert.equal(guard.isCurrent(second.token), true);
  assert.equal(guard.isCurrent(first.token), false);
  assert.equal(second.signal.aborted, false);
});
