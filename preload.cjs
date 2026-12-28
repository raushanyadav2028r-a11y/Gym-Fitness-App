const { contextBridge, ipcRenderer } = require("electron");
ipcRenderer.on("excel-status", (_, detail) =>
  window.dispatchEvent(new CustomEvent("excel-status", { detail })),
);
ipcRenderer.on("ag24-resume", () =>
  window.dispatchEvent(new Event("ag24-resume")),
);
contextBridge.exposeInMainWorld("gym", (action, data, revision) =>
  ipcRenderer.invoke("gym", action, data, revision),
);
