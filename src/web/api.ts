import type {
  LocalSaveEntry,
  SaveInfo,
  SalarySystem,
  EngineMode,
  ClubSummary,
  ClubDetail,
  ClubPatch,
  PlayerDetail,
  JuniorDetail,
  BatchAction,
  UpdateResult,
} from '../core/types';
import { DomainError } from '../shared/errors';
import type { GofootDesktopBridge, IpcResult } from '../shared/ipcTypes';

function getBridge(): GofootDesktopBridge {
  if (typeof window === 'undefined' || !window.gofootDesktop) {
    throw new Error('Bridge desktop indisponível. Execute o GoFoot Save Editor pelo aplicativo Electron.');
  }
  return window.gofootDesktop;
}

async function unwrapIpc<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const res = await promise;
  if (!res.ok) {
    throw new DomainError(res.error.code, res.error.message);
  }
  return res.data;
}

export const api = {
  listSaves(): Promise<{ savesDir: string; preferredCurrency: 'BRL' | 'EUR'; saves: LocalSaveEntry[] }> {
    return unwrapIpc(getBridge().listSaves());
  },

  openExternalDialog(): Promise<LocalSaveEntry | null> {
    return unwrapIpc(getBridge().openExternalDialog());
  },

  registerDroppedFile(file: File): Promise<LocalSaveEntry> {
    const bridge = getBridge();
    const filePath = bridge.getPathForFile(file);
    if (!filePath) {
      return Promise.reject(new Error('Não foi possível obter o caminho do arquivo arrastado.'));
    }
    return unwrapIpc(bridge.registerExternalPath(filePath));
  },

  consumePendingOpen(): Promise<LocalSaveEntry | null> {
    return unwrapIpc(getBridge().consumePendingOpen());
  },

  onExternalSaveOpened(cb: (entry: LocalSaveEntry) => void): () => void {
    return getBridge().onExternalSaveOpened(cb);
  },

  getOverview(
    saveKey: string
  ): Promise<{ info: SaveInfo; clubs: ClubSummary[]; salarySystem: SalarySystem; engineMode: EngineMode }> {
    return unwrapIpc(getBridge().getOverview(saveKey));
  },

  getClub(
    saveKey: string,
    teamId: string
  ): Promise<{ club: ClubDetail; players: PlayerDetail[]; juniors: JuniorDetail[] }> {
    return unwrapIpc(getBridge().getClub(saveKey, teamId));
  },

  updateClub(saveKey: string, teamId: string, patch: ClubPatch): Promise<UpdateResult> {
    return unwrapIpc(getBridge().updateClub(saveKey, teamId, patch));
  },

  updatePlayer(
    saveKey: string,
    playerId: string,
    patch: Partial<PlayerDetail>
  ): Promise<UpdateResult> {
    return unwrapIpc(getBridge().updatePlayer(saveKey, playerId, patch));
  },

  batchUpdatePlayers(
    saveKey: string,
    teamId: string,
    action: BatchAction,
    amount: number
  ): Promise<{ ok: boolean; updatedCount: number; backupPath: string | null }> {
    return unwrapIpc(getBridge().batchUpdatePlayers(saveKey, teamId, action, amount));
  },

  updateJunior(
    saveKey: string,
    juniorId: string,
    patch: Partial<JuniorDetail>
  ): Promise<UpdateResult> {
    return unwrapIpc(getBridge().updateJunior(saveKey, juniorId, patch));
  },

  createBackup(saveKey: string): Promise<{ ok: boolean; backupPath: string }> {
    return unwrapIpc(getBridge().createBackup(saveKey));
  },

  exportSaveAs(saveKey: string): Promise<{ savedPath: string } | null> {
    return unwrapIpc(getBridge().exportSaveAs(saveKey));
  },

  openSavesDir(): Promise<void> {
    return unwrapIpc(getBridge().openSavesDir());
  },

  revealFile(targetPath: string): Promise<void> {
    return unwrapIpc(getBridge().revealFile(targetPath));
  },

  setDirtyState(dirty: boolean): void {
    window.gofootDesktop?.setDirtyState(dirty);
  },

  getAppVersion(): Promise<string> {
    return window.gofootDesktop ? window.gofootDesktop.getAppVersion() : Promise.resolve('');
  },
};
