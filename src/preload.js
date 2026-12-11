// preload.js — 最小暴露面，contextIsolation 开启。
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("sidebarAPI", {
  sidebarReady: (payload) => ipcRenderer.send("sidebar:ready", payload),
  panelReady: () => ipcRenderer.send("panel:ready"),
  rendererError: (payload) => ipcRenderer.send("renderer:error", payload),
  getConfig: () => ipcRenderer.invoke("config:get"),
  getEditableConfig: () => ipcRenderer.invoke("config:getFull"),
  configReady: () => ipcRenderer.send("config:ready"),
  openConfig: () => ipcRenderer.send("config:open"),
  closeConfig: () => ipcRenderer.send("config:close"),
  testConnection: (db) => ipcRenderer.invoke("config:test", db),
  pickSqliteFile: () => ipcRenderer.invoke("db:pickFile"),
  saveConfig: (cfg) => ipcRenderer.invoke("config:save", cfg),
  onConfigForm: (cb) => ipcRenderer.on("config:form", (_e, v) => cb(v)),
  getCounts: () => ipcRenderer.invoke("counts:get"),
  refreshCounts: () => ipcRenderer.invoke("counts:refresh"),
  getItemList: (id) => ipcRenderer.invoke("item:list", id),
  onCountsUpdated: (cb) => ipcRenderer.on("counts:updated", (_e, v) => cb(v)),
  onConfigUpdated: (cb) => ipcRenderer.on("config:updated", (_e, v) => cb(v)),
  onPanelData: (cb) => ipcRenderer.on("panel:data", (_e, v) => cb(v)),
  showPanel: (payload) => ipcRenderer.send("panel:show", payload),
  hidePanel: () => ipcRenderer.send("panel:hide"),
  openUrl: (url) => ipcRenderer.send("url:open", url),
  moveBy: (dx, dy) => ipcRenderer.send("window:moveBy", dx, dy),
  dragStart: () => ipcRenderer.send("window:dragStart"),
  dragEnd: () => ipcRenderer.send("window:dragEnd"),
  moveConfigBy: (dx, dy) => ipcRenderer.send("window:moveByConfig", dx, dy),
  capture: () => ipcRenderer.invoke("app:capture"),
  quit: () => ipcRenderer.send("app:quit")
});
