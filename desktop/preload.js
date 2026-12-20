const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Solo se aceptan archivos elegidos o arrastrados desde el sistema.
contextBridge.exposeInMainWorld('stream', {
  network: (action, value) => ipcRenderer.invoke('network', action, value),
  catalog: () => ipcRenderer.invoke('catalog'),
  add: (video, poster, fields) => ipcRenderer.invoke('import', {
    title: fields.title, description: fields.description, convert: fields.convert,
    subtitles: fields.subtitles.map(file => webUtils.getPathForFile(file)),
    file: webUtils.getPathForFile(video),
    poster: poster ? webUtils.getPathForFile(poster) : undefined
  })
});
