import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { BadRequestError, NotFoundError, toDomainError } from '../shared/errors.js';
import type { IpcResult } from '../shared/ipcTypes.js';
import {
  validateBatchRequest,
  validateClubPatch,
  validateJuniorPatch,
  validatePlayerPatch,
} from '../shared/validation.js';
import { isAllowedRevealPath } from '../server/fileRegistry.js';
import {
  batchUpdatePlayers,
  createManualBackup,
  exportSaveToPath,
  getClubData,
  getDefaultSavesDir,
  getSaveOverview,
  listLocalSaves,
  registerExternalSave,
  resolveSavePath,
  updateClub,
  updateJunior,
  updatePlayer,
  verifyOfflineSavePath,
} from '../server/saveRepository.js';

function handleIpc<Args extends unknown[], R>(
  channel: string,
  handler: (...args: Args) => Promise<R> | R
): void {
  ipcMain.handle(channel, async (_event, ...rawArgs): Promise<IpcResult<R>> => {
    try {
      const data = await handler(...(rawArgs as Args));
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: toDomainError(err) };
    }
  });
}

export function registerIpcHandlers(
  getMainWindow: () => BrowserWindow | null,
  consumePendingOpenPath: () => string | null
): void {
  handleIpc('saves:list', () => listLocalSaves());

  handleIpc('saves:openDialog', async () => {
    const win = getMainWindow();
    const options: Electron.OpenDialogOptions = {
      title: 'Abrir save do GoFoot',
      defaultPath: fs.existsSync(getDefaultSavesDir()) ? getDefaultSavesDir() : undefined,
      filters: [{ name: 'Save do GoFoot (.gfsqlite)', extensions: ['gfsqlite'] }],
      properties: ['openFile'],
    };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (res.canceled || res.filePaths.length === 0) return null;
    return registerExternalSave(res.filePaths[0]);
  });

  handleIpc('saves:registerExternal', (filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      throw new BadRequestError('Caminho do arquivo inválido.');
    }
    return registerExternalSave(filePath);
  });

  handleIpc('saves:consumePendingOpen', () => {
    const pending = consumePendingOpenPath();
    if (!pending) return null;
    return registerExternalSave(pending);
  });

  handleIpc('saves:overview', (saveKey: unknown) => {
    if (typeof saveKey !== 'string') throw new BadRequestError('Identificador de save inválido.');
    return getSaveOverview(saveKey);
  });

  handleIpc('saves:exportAs', async (saveKey: unknown) => {
    if (typeof saveKey !== 'string') throw new BadRequestError('Identificador de save inválido.');
    const { fullPath, fileName } = resolveSavePath(saveKey);
    verifyOfflineSavePath(fullPath);
    const win = getMainWindow();
    const options: Electron.SaveDialogOptions = {
      title: 'Exportar save editado',
      defaultPath: fileName,
      filters: [{ name: 'Save do GoFoot (.gfsqlite)', extensions: ['gfsqlite'] }],
    };
    const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return null;
    return exportSaveToPath(saveKey, res.filePath);
  });

  handleIpc('saves:backup', (saveKey: unknown) => {
    if (typeof saveKey !== 'string') throw new BadRequestError('Identificador de save inválido.');
    const backupPath = createManualBackup(saveKey);
    return { ok: true, backupPath };
  });

  handleIpc('club:get', (saveKey: unknown, teamId: unknown) => {
    if (typeof saveKey !== 'string' || typeof teamId !== 'string') {
      throw new BadRequestError('Parâmetros inválidos.');
    }
    return getClubData(saveKey, teamId);
  });

  handleIpc('club:update', (saveKey: unknown, teamId: unknown, patch: unknown) => {
    if (typeof saveKey !== 'string' || typeof teamId !== 'string') {
      throw new BadRequestError('Parâmetros inválidos.');
    }
    const validated = validateClubPatch(patch);
    const result = updateClub(saveKey, teamId, validated);
    return { ok: true, ...result };
  });

  handleIpc('club:batchPlayers', (saveKey: unknown, teamId: unknown, action: unknown, amount: unknown) => {
    if (typeof saveKey !== 'string' || typeof teamId !== 'string') {
      throw new BadRequestError('Parâmetros inválidos.');
    }
    const validated = validateBatchRequest({ action, amount });
    const result = batchUpdatePlayers(saveKey, teamId, validated.action, validated.amount);
    return { ok: true, ...result };
  });

  handleIpc('player:update', (saveKey: unknown, playerId: unknown, patch: unknown) => {
    if (typeof saveKey !== 'string' || typeof playerId !== 'string') {
      throw new BadRequestError('Parâmetros inválidos.');
    }
    const validated = validatePlayerPatch(patch);
    const result = updatePlayer(saveKey, playerId, validated);
    return { ok: true, ...result };
  });

  handleIpc('junior:update', (saveKey: unknown, juniorId: unknown, patch: unknown) => {
    if (typeof saveKey !== 'string' || typeof juniorId !== 'string') {
      throw new BadRequestError('Parâmetros inválidos.');
    }
    const validated = validateJuniorPatch(patch);
    const result = updateJunior(saveKey, juniorId, validated);
    return { ok: true, ...result };
  });

  handleIpc('shell:openSavesDir', async () => {
    const savesDir = getDefaultSavesDir();
    const target = fs.existsSync(savesDir) ? savesDir : path.dirname(savesDir);
    if (!fs.existsSync(target)) {
      throw new NotFoundError('Pasta de saves do GoFoot ainda não existe neste computador.');
    }
    const err = await shell.openPath(target);
    if (err) throw new Error(err);
  });

  handleIpc('shell:revealFile', (targetPath: unknown) => {
    if (typeof targetPath !== 'string' || !isAllowedRevealPath(targetPath)) {
      throw new BadRequestError('Caminho não permitido para exibição no Explorer.');
    }
    const resolved = path.resolve(targetPath);
    if (!fs.existsSync(resolved)) {
      throw new NotFoundError('Arquivo não encontrado no disco.');
    }
    shell.showItemInFolder(resolved);
  });
}
