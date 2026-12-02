'use strict';
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LockManager, readLock } = require('./lock');
const { createStores, atomicWrite } = require('./store');
const { detectExits } = require('./ai');

const PROJECT_EXT = 'ontruiming';
let win = null;
let stores = null;
let locks = null;
let allowClose = false;
let pendingOpenFile = null;

function fileFromArgv(argv) {
  const f = argv.slice(1).find((a) => a.toLowerCase().endsWith('.' + PROJECT_EXT));
  return f && fs.existsSync(f) ? path.resolve(f) : null;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      const f = fileFromArgv(argv);
      if (f) win.webContents.send('app:open-file', f);
    }
  });
}

function userName() {
  const s = stores.settings.read();
  return (s.userName && s.userName.trim()) || os.userInfo().username;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 650,
    title: 'Ontruimingsplattegrond',
    backgroundColor: '#f3f4f6',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
  win.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    win.webContents.send('app:request-close');
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
  });
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    user: userName(),
    computer: os.hostname(),
    userData: app.getPath('userData'),
    pendingFile: pendingOpenFile,
    platform: process.platform,
  }));

  ipcMain.handle('app:confirm-close', () => {
    allowClose = true;
    locks.releaseAll();
    if (win) win.close();
  });

  // ---------- Instellingen en symbolenbibliotheek (lokaal) ----------
  ipcMain.handle('settings:read', () => stores.settings.read());
  ipcMain.handle('settings:write', (_e, v) => {
    stores.settings.write(v);
    locks.userName = userName();
    return true;
  });
  ipcMain.handle('symbols:read', () => stores.symbols.read());
  ipcMain.handle('symbols:write', (_e, v) => { stores.symbols.write(v); return true; });

  // ---------- Projecten ----------
  ipcMain.handle('project:open-dialog', async () => {
    const s = stores.settings.read();
    const r = await dialog.showOpenDialog(win, {
      title: 'Project openen',
      defaultPath: s.lastFolder || undefined,
      filters: [{ name: 'Ontruimingsplattegrond', extensions: [PROJECT_EXT] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    rememberFolder(r.filePaths[0]);
    return r.filePaths[0];
  });

  ipcMain.handle('project:save-dialog', async (_e, defaultName) => {
    const s = stores.settings.read();
    const r = await dialog.showSaveDialog(win, {
      title: 'Project opslaan',
      defaultPath: path.join(s.lastFolder || app.getPath('documents'), (defaultName || 'Nieuw project') + '.' + PROJECT_EXT),
      filters: [{ name: 'Ontruimingsplattegrond', extensions: [PROJECT_EXT] }],
    });
    if (r.canceled || !r.filePath) return null;
    let p = r.filePath;
    if (!p.toLowerCase().endsWith('.' + PROJECT_EXT)) p += '.' + PROJECT_EXT;
    rememberFolder(p);
    return p;
  });

  ipcMain.handle('project:open', (_e, file, opts = {}) => {
    if (!fs.existsSync(file)) return { status: 'error', message: 'Bestand niet gevonden: ' + file };
    let lockResult = { status: 'readonly' };
    if (!opts.readOnly) {
      try {
        lockResult = locks.acquire(file, { force: !!opts.force });
      } catch (err) {
        return { status: 'error', message: 'Kan het project niet vergrendelen: ' + err.message };
      }
      if (lockResult.status !== 'ok') return lockResult; // locked / stale
    }
    try {
      const text = fs.readFileSync(file, 'utf8');
      addRecent(file);
      return { status: opts.readOnly ? 'readonly' : 'ok', text, file };
    } catch (err) {
      if (!opts.readOnly) locks.release(file);
      return { status: 'error', message: 'Kan het project niet lezen: ' + err.message };
    }
  });

  ipcMain.handle('project:lock-info', (_e, file) => readLock(file));

  ipcMain.handle('project:save', (_e, file, text, opts = {}) => {
    try {
      if (opts.newFile) {
        if (!locks.held.has(file)) {
          const r = locks.acquire(file);
          if (r.status !== 'ok') {
            return { status: 'error', message: `Dit bestand is in gebruik door ${r.info.user} (${r.info.computer}). Kies een andere naam.` };
          }
        }
      } else if (!locks.stillHeld(file)) {
        const info = readLock(file);
        return {
          status: 'lost',
          message: info
            ? `Het project is inmiddels overgenomen door ${info.user} (${info.computer}). Sla je werk op onder een andere naam.`
            : 'De vergrendeling van het project is verdwenen. Sla je werk op onder een andere naam.',
        };
      }
      if (fs.existsSync(file)) {
        try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* geen backup mogelijk */ }
      }
      atomicWrite(file, text);
      addRecent(file);
      return { status: 'ok' };
    } catch (err) {
      return { status: 'error', message: 'Opslaan mislukt: ' + err.message };
    }
  });

  ipcMain.handle('project:close', (_e, file) => { if (file) locks.release(file); return true; });
  ipcMain.handle('project:recent', () => (stores.settings.read().recent || []).filter((f) => fs.existsSync(f)));

  // ---------- Bestanden kiezen ----------
  ipcMain.handle('file:pick', async (_e, kind) => {
    const filters = {
      background: [{ name: 'Tekening of foto', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp', 'tif', 'tiff'] }],
      symbol: [{ name: 'Symbool', extensions: ['svg', 'png', 'jpg', 'jpeg'] }],
      logo: [{ name: 'Logo', extensions: ['svg', 'png', 'jpg', 'jpeg'] }],
    }[kind] || [];
    const r = await dialog.showOpenDialog(win, { title: 'Bestand kiezen', filters, properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const f = r.filePaths[0];
    const buf = fs.readFileSync(f);
    return { name: path.basename(f), ext: path.extname(f).slice(1).toLowerCase(), base64: buf.toString('base64') };
  });

  // ---------- AI-herkenning ----------
  ipcMain.handle('ai:detect', (_e, base64) => {
    const s = stores.settings.read();
    return detectExits(s.ai && s.ai.apiKey, base64);
  });

  // ---------- PDF-export ----------
  ipcMain.handle('pdf:export', async (_e, html, opts) => {
    const s = stores.settings.read();
    const r = await dialog.showSaveDialog(win, {
      title: 'PDF exporteren',
      defaultPath: path.join(s.lastFolder || app.getPath('documents'), (opts.defaultName || 'Ontruimingsplattegrond') + '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePath) return { status: 'cancel' };
    const out = r.filePath.toLowerCase().endsWith('.pdf') ? r.filePath : r.filePath + '.pdf';
    try {
      const buf = await htmlToPdf(html, opts);
      fs.writeFileSync(out, buf);
      if (opts.openAfter !== false) shell.openPath(out);
      return { status: 'ok', file: out };
    } catch (err) {
      return { status: 'error', message: 'Exporteren mislukt: ' + err.message };
    }
  });
}

async function htmlToPdf(html, opts) {
  const tmp = path.join(app.getPath('temp'), `ontruiming-export-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await pw.loadFile(tmp);
    // Wacht tot afbeeldingen gedecodeerd zijn.
    await pw.webContents.executeJavaScript(
      'Promise.all([...document.images].map(i=>i.decode?i.decode().catch(()=>0):0)).then(()=>new Promise(r=>setTimeout(r,200)))'
    );
    return await pw.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: opts.pageSize || 'A3',
      landscape: !!opts.landscape,
    });
  } finally {
    pw.destroy();
    fs.unlink(tmp, () => {});
  }
}

function rememberFolder(file) {
  const s = stores.settings.read();
  s.lastFolder = path.dirname(file);
  stores.settings.write(s);
}

function addRecent(file) {
  const s = stores.settings.read();
  s.recent = [file, ...(s.recent || []).filter((f) => f !== file)].slice(0, 8);
  s.lastFolder = path.dirname(file);
  stores.settings.write(s);
}

app.whenReady().then(() => {
  stores = createStores(app.getPath('userData'));
  locks = new LockManager({ userName: userName() });
  locks.onLost = (file, info) => { if (win) win.webContents.send('project:lock-lost', file, info); };
  pendingOpenFile = fileFromArgv(process.argv);
  Menu.setApplicationMenu(null);
  registerIpc();
  createWindow();
});

app.on('before-quit', () => { if (locks) locks.releaseAll(); });
app.on('window-all-closed', () => app.quit());
