const { contextBridge, ipcRenderer, webUtils } = require("electron");

const api = Object.freeze({
  isDesktop: true,
  getState: () => ipcRenderer.invoke("desktop:get-state"),
  toggleFullscreen: () => ipcRenderer.invoke("desktop:toggle-fullscreen"),
  setFullscreen: (value) => ipcRenderer.invoke("desktop:set-fullscreen", Boolean(value)),
  minimize: () => ipcRenderer.invoke("desktop:minimize"),
  quit: () => ipcRenderer.invoke("desktop:quit"),
  checkForUpdates: () => ipcRenderer.invoke("desktop:check-for-updates"),
  getMediaBridgeState: () => ipcRenderer.invoke("media-bridge:get-state"),
  configureMediaBridge: (token) => ipcRenderer.invoke("media-bridge:configure", String(token || "")),
  dropPersonalMedia: (files) => ipcRenderer.invoke("personal-media:drop", Array.from(files).map(file => webUtils.getPathForFile(file))),
  choosePersonalMedia: (folder) => ipcRenderer.invoke("personal-media:choose", Boolean(folder)),
  refreshPersonalMedia: () => ipcRenderer.invoke("personal-media:refresh"),
  playNative: (request) => ipcRenderer.invoke("native-player:play", request),
  stopNative: () => ipcRenderer.invoke("native-player:stop"),
  onStateChanged: (listener) => {
    if (typeof listener !== "function") return () => {};
    const handler = (_event, state) => listener(state);
    ipcRenderer.on("desktop:state-changed", handler);
    return () => ipcRenderer.removeListener("desktop:state-changed", handler);
  },
  onMediaBridgeStateChanged: (listener) => {
    if (typeof listener !== "function") return () => {};
    const handler = (_event, state) => listener(state);
    ipcRenderer.on("media-bridge:state-changed", handler);
    return () => ipcRenderer.removeListener("media-bridge:state-changed", handler);
  }
});

contextBridge.exposeInMainWorld("saliDesktop", api);

window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.classList.add("sali-desktop");
  document.documentElement.dataset.saliRuntime = "electron";
});
