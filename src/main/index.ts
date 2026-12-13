import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { registerIpcHandlers } from './ipc.js';
import { registerExternalSave } from '../server/saveRepository.js';
import { toDomainError } from '../shared/errors.js';
import { applyUpdate, getUpdateStatus, initAutoUpdater } from './updater.js';

let mainWindow: BrowserWindow | null = null;
let isWindowDirty = false;
let forceClose = false;

function extractSaveArg(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    if (arg.toLowerCase().endsWith('.gfsqlite') && fs.existsSync(arg)) {
      return path.resolve(arg);
    }
  }
  return null;
}

let pendingOpenPath: string | null = extractSaveArg(process.argv);

function resolveIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'build', 'icon.ico'),
    path.join(process.resourcesPath, 'icon.ico'),
    path.resolve('build/icon.ico'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b1015',
    darkTheme: true,
    title: 'GoFoot Save Editor',
    icon: resolveIconPath(),
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  // Block external navigations and popups inside the Electron renderer.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && targetUrl.startsWith(devUrl)) return;
    if (targetUrl.startsWith('file://')) return;
    event.preventDefault();
  });

  // DevTools shortcut in development builds only.
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (_event, input) => {
      const toggle =
        input.key === 'F12' ||
        (input.control && input.shift && input.key.toLowerCase() === 'i');
      if (toggle && input.type === 'keyDown') {
        win.webContents.toggleDevTools();
      }
    });
  }

  win.on('close', (event) => {
    if (!isWindowDirty || forceClose) return;
    event.preventDefault();
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        buttons: ['Descartar alterações e sair', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: 'Alterações não salvas',
        message: 'Existem alterações não salvas no editor.',
        detail: 'Se você fechar agora, as edições atuais no formulário serão perdidas.',
      })
      .then(({ response }) => {
        if (response === 0) {
          forceClose = true;
          win.close();
        }
      });
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) {
    void win.loadURL(rendererUrl);
  } else {
    void win.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  }

  return win;
}

/** Asks before restarting into the installer when the form has unsaved edits. */
async function confirmQuitForUpdate(): Promise<boolean> {
  if (isWindowDirty && mainWindow) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Descartar alterações e atualizar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'Alterações não salvas',
      message: 'Existem alterações não salvas no editor.',
      detail: 'Para instalar a atualização o editor será reiniciado e as edições atuais no formulário serão perdidas.',
    });
    if (response !== 0) return false;
  }
  forceClose = true;
  return true;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const saveArg = extractSaveArg(commandLine);
    if (saveArg && mainWindow) {
      try {
        const entry = registerExternalSave(saveArg);
        mainWindow.webContents.send('saves:externalOpened', entry);
      } catch (err) {
        const domainErr = toDomainError(err);
        const isOnlineBlocked = domainErr.code === 'ONLINE_SAVE_BLOCKED';
        void dialog.showMessageBox(mainWindow, {
          type: isOnlineBlocked ? 'warning' : 'error',
          title: isOnlineBlocked ? 'Save Online bloqueado' : 'Erro ao abrir save',
          message: isOnlineBlocked
            ? 'Saves do modo Online/Multiplayer não podem ser abertos.'
            : 'Não foi possível abrir o arquivo .gfsqlite.',
          detail: domainErr.message,
        });
      }
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    ipcMain.on('app:setDirtyState', (_event, dirty: unknown) => {
      isWindowDirty = Boolean(dirty);
    });

    registerIpcHandlers(
      () => mainWindow,
      () => {
        const p = pendingOpenPath;
        pendingOpenPath = null;
        return p;
      }
    );

    ipcMain.handle('app:getVersion', () => app.getVersion());
    ipcMain.handle('update:getStatus', () => getUpdateStatus());
    ipcMain.handle('update:apply', () => applyUpdate(confirmQuitForUpdate));

    mainWindow = createMainWindow();
    initAutoUpdater(() => mainWindow);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
