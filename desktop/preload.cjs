const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("toolkit", {
  snapshot: () => ipcRenderer.invoke("toolkit:snapshot"),
  refresh: () => ipcRenderer.invoke("toolkit:refresh"),
  setTheme: (theme) => ipcRenderer.invoke("toolkit:theme",theme),
  openSettings: (id) => ipcRenderer.invoke("toolkit:open-settings",id),
  settingsContext: () => ipcRenderer.invoke("toolkit:settings-context"),
  closeSettings: () => ipcRenderer.invoke("toolkit:close-settings"),
  start: (id, options) => ipcRenderer.invoke("toolkit:start", id, options),
  stop: () => ipcRenderer.invoke("toolkit:stop"),
  openGoal: (id) => ipcRenderer.invoke("toolkit:open-goal", id),
  copyGoalLink: (id) => ipcRenderer.invoke("toolkit:copy-goal-link", id),
  quit: () => ipcRenderer.invoke("toolkit:quit"),
  onConfirm: (callback) => {
    const listener = (_event, kind) => callback(kind);
    ipcRenderer.on("toolkit:confirm", listener);
    return () => ipcRenderer.removeListener("toolkit:confirm", listener);
  },
  subscribe: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on("toolkit:update", listener);
    return () => ipcRenderer.removeListener("toolkit:update", listener);
  }
});
