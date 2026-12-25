const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tft", {
  sync: () => ipcRenderer.invoke("tft:sync"),
  analyze: () => ipcRenderer.invoke("tft:analyze"),
  scout: () => ipcRenderer.invoke("tft:scout"),
  newGame: () => ipcRenderer.invoke("tft:newGame"),
  cancel: () => ipcRenderer.invoke("tft:cancel"),
  autoplayStart: () => ipcRenderer.invoke("tft:autoplayStart"),
  autoplayStop: () => ipcRenderer.invoke("tft:autoplayStop"),
  learnStart: () => ipcRenderer.invoke("tft:learnStart"),
  learnStop: () => ipcRenderer.invoke("tft:learnStop"),
  setCompact: (compact) => ipcRenderer.invoke("tft:setCompact", compact),
  cancelScout: () => ipcRenderer.invoke("tft:cancelScout"),
  hide: () => ipcRenderer.invoke("tft:hide"),
  quit: () => ipcRenderer.invoke("tft:quit"),
  getState: () => ipcRenderer.invoke("tft:getState"),
  onEvent: (cb) => {
    const h = (_event, payload) => cb(payload);
    ipcRenderer.on("tft:event", h);
    return () => ipcRenderer.removeListener("tft:event", h);
  },
});
