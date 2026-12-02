const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("saliPlayer", Object.freeze({
  getStatus: () => ipcRenderer.invoke("native-player-overlay:get-status"),
  reportProgress: (payload) => ipcRenderer.invoke("native-player-overlay:report-progress", payload || {}),
  getStoryboard: () => ipcRenderer.invoke("native-player-overlay:get-storyboard"),
  prepareStoryboard: (duration) => ipcRenderer.invoke(
    "native-player-overlay:prepare-storyboard",
    Math.max(0, Number(duration) || 0)
  ),
  importSubtitle: () => ipcRenderer.invoke("native-player-overlay:import-subtitle"),
  command: (action, value) => ipcRenderer.invoke(
    "native-player-overlay:command",
    String(action || ""),
    value
  )
}));
