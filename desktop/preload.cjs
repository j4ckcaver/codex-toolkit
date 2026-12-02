const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("toolkit", {
  snapshot: () => ipcRenderer.invoke("toolkit:snapshot"),
  refresh: () => ipcRenderer.invoke("toolkit:refresh"),
  start: (id) => ipcRenderer.invoke("toolkit:start", id),
  stop: () => ipcRenderer.invoke("toolkit:stop"),
  subscribe: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on("toolkit:update", listener);
    return () => ipcRenderer.removeListener("toolkit:update", listener);
  }
});
