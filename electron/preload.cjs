const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('xteinkDesktop', Object.freeze({
  extractRarArchive: (archive) => ipcRenderer.invoke('archive:extract-rar', archive)
}));
