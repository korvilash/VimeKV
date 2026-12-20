const { app, BrowserWindow, dialog, ipcMain, protocol } = require('electron');
const path = require('node:path');
const { start } = require('../server/http');

let service;
let busy = false;

async function launch() {
  if (app.isPackaged && process.platform === 'win32') {
    process.env.SIMPLESTREAM_MEDIA_DIR = path.join(process.resourcesPath, 'tools');
  }
  service = await start();
  const win = new BrowserWindow({
    width: 1160, height: 800, minWidth: 850, minHeight: 610,
    backgroundColor: '#10151d', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.on('close', event => {
    if (busy) {
      event.preventDefault();
      dialog.showErrorBox('Importando', 'Espera a que termine la importación antes de cerrar.');
    }
  });
  // Las imágenes se solicitan por ID sin exponer directorios al renderizador.
  protocol.handle('cover', async request => {
    const id = new URL(request.url).hostname;
    if (!service.library.get(id)) return new Response(null, { status: 404 });
    return new Response(await require('node:fs/promises').readFile(path.join(service.library.root, id, '600.jpg')), { headers: { 'Content-Type': 'image/jpeg' } });
  });
  ipcMain.handle('network', (event, action, value) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw new Error('Ventana no autorizada.');
    return service.control(action, value);
  });
  ipcMain.handle('catalog', () => ({ url: service.url, videos: service.library.list() }));
  ipcMain.handle('import', async (event, item) => {
    if (event.senderFrame !== win.webContents.mainFrame || busy) return 'Importación no disponible.';
    busy = true;
    try {
      await service.library.add(item);
      return null;
    } catch (error) {
      return error.message;
    } finally {
      busy = false;
    }
  });
  await win.loadFile(path.join(__dirname, 'index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(launch).catch(error => {
  dialog.showErrorBox('SimpleStream', error.code === 'EADDRINUSE'
    ? 'El puerto 4789 está ocupado. Cierra el otro servidor e inténtalo de nuevo.' : error.message);
  app.quit();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => service?.close());
