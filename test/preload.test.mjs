import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadPreload() {
  const exposed = {};
  const calls = [];
  const ipcRenderer = {
    invoke: (...args) => { calls.push(["invoke", ...args]); return Promise.resolve("ok"); },
    on: (...args) => calls.push(["on", ...args]),
    removeListener: (...args) => calls.push(["removeListener", ...args]),
  };
  const filename = join(root, "src", "preload.cjs");
  vm.runInNewContext(
    readFileSync(filename, "utf8"),
    {
      require: (name) => {
        assert.equal(name, "electron");
        return { contextBridge: { exposeInMainWorld: (key, value) => (exposed[key] = value) }, ipcRenderer };
      },
      Promise,
    },
    { filename },
  );
  return { api: exposed.tft, calls };
}

test("preload exposes only the whitelisted TFT bridge methods", () => {
  const { api } = loadPreload();
  assert.deepEqual(Object.keys(api).sort(), [
    "analyze", "autoplayStart", "autoplayStop", "cancel", "cancelScout", "getState", "hide", "learnStart", "learnStop", "newGame", "onEvent", "quit", "scout", "setCompact", "sync",
  ].sort());
});

test("preload maps each method to its fixed IPC channel and strips the Electron event", () => {
  const { api, calls } = loadPreload();
  api.sync(); api.analyze(); api.scout(); api.newGame(); api.cancel(); api.cancelScout(); api.hide(); api.quit(); api.getState(); api.autoplayStart(); api.autoplayStop(); api.learnStart(); api.learnStop();
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [
    ["invoke", "tft:sync"], ["invoke", "tft:analyze"], ["invoke", "tft:scout"], ["invoke", "tft:newGame"],
    ["invoke", "tft:cancel"], ["invoke", "tft:cancelScout"], ["invoke", "tft:hide"], ["invoke", "tft:quit"], ["invoke", "tft:getState"], ["invoke", "tft:autoplayStart"], ["invoke", "tft:autoplayStop"], ["invoke", "tft:learnStart"], ["invoke", "tft:learnStop"],
  ]);

  let received = null;
  const off = api.onEvent((payload) => { received = payload; });
  assert.equal(calls.at(-1)[0], "on");
  assert.equal(calls.at(-1)[1], "tft:event");
  calls.at(-1)[2]({ sender: "fake" }, { type: "progress", text: "hi" });
  assert.deepEqual(received, { type: "progress", text: "hi" });
  off();
  assert.equal(calls.at(-1)[0], "removeListener");
});
