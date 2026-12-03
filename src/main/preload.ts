import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { GofootDesktopBridge, UpdateStatus } from '../shared/ipcTypes.js';
import type { LocalSaveEntry } from '../core/types.js';

const desktopBridge: GofootDesktopBridge = {
  listSaves: () => ipcRenderer.invoke('saves:list'),
  openExternalDialog: () => ipcRenderer.invoke('saves:openDialog'),
  registerExternalPath: (filePath) => ipcRenderer.invoke('saves:registerExternal', filePath),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  consumePendingOpen: () => ipcRenderer.invoke('saves:consumePendingOpen'),
  onExternalSaveOpened: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, entry: LocalSaveEntry) => cb(entry);
    ipcRenderer.on('saves:externalOpened', listener);
    return () => {
      ipcRenderer.removeListener('saves:externalOpened', listener);
    };
  },
  getOverview: (saveKey) => ipcRenderer.invoke('saves:overview', saveKey),
  exportSaveAs: (saveKey) => ipcRenderer.invoke('saves:exportAs', saveKey),
  createBackup: (saveKey) => ipcRenderer.invoke('saves:backup', saveKey),
  getClub: (saveKey, teamId) => ipcRenderer.invoke('club:get', saveKey, teamId),
  updateClub: (saveKey, teamId, patch) => ipcRenderer.invoke('club:update', saveKey, teamId, patch),
  batchUpdatePlayers: (saveKey, teamId, action, amount) =>
    ipcRenderer.invoke('club:batchPlayers', saveKey, teamId, action, amount),
  updatePlayer: (saveKey, playerId, patch) => ipcRenderer.invoke('player:update', saveKey, playerId, patch),
  updateJunior: (saveKey, juniorId, patch) => ipcRenderer.invoke('junior:update', saveKey, juniorId, patch),
  openSavesDir: () => ipcRenderer.invoke('shell:openSavesDir'),
  revealFile: (targetPath) => ipcRenderer.invoke('shell:revealFile', targetPath),
  setDirtyState: (dirty) => {
    ipcRenderer.send('app:setDirtyState', Boolean(dirty));
  },
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  getUpdateStatus: () => ipcRenderer.invoke('update:getStatus'),
  onUpdateStatus: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, next: UpdateStatus) => cb(next);
    ipcRenderer.on('update:status', listener);
    return () => {
      ipcRenderer.removeListener('update:status', listener);
    };
  },
  applyUpdate: () => ipcRenderer.invoke('update:apply'),
};

contextBridge.exposeInMainWorld('gofootDesktop', desktopBridge);
