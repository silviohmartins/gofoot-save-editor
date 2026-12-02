import type {
  BatchAction,
  ClubDetail,
  ClubPatch,
  ClubSummary,
  JuniorDetail,
  LocalSaveEntry,
  PlayerDetail,
  SalarySystem,
  SaveInfo,
  UpdateResult,
} from '../core/types.js';
import type { DomainErrorCode } from './errors.js';

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: DomainErrorCode; message: string } };

export interface SaveListResponse {
  savesDir: string;
  preferredCurrency: 'BRL' | 'EUR';
  saves: LocalSaveEntry[];
}

export interface GofootDesktopBridge {
  listSaves(): Promise<IpcResult<SaveListResponse>>;
  openExternalDialog(): Promise<IpcResult<LocalSaveEntry | null>>;
  registerExternalPath(filePath: string): Promise<IpcResult<LocalSaveEntry>>;
  getPathForFile(file: File): string;
  consumePendingOpen(): Promise<IpcResult<LocalSaveEntry | null>>;
  onExternalSaveOpened(cb: (entry: LocalSaveEntry) => void): () => void;
  getOverview(saveKey: string): Promise<IpcResult<{ info: SaveInfo; clubs: ClubSummary[]; salarySystem: SalarySystem }>>;
  exportSaveAs(saveKey: string): Promise<IpcResult<{ savedPath: string } | null>>;
  createBackup(saveKey: string): Promise<IpcResult<{ ok: boolean; backupPath: string }>>;
  getClub(
    saveKey: string,
    teamId: string
  ): Promise<IpcResult<{ club: ClubDetail; players: PlayerDetail[]; juniors: JuniorDetail[] }>>;
  updateClub(saveKey: string, teamId: string, patch: ClubPatch): Promise<IpcResult<UpdateResult>>;
  batchUpdatePlayers(
    saveKey: string,
    teamId: string,
    action: BatchAction,
    amount: number
  ): Promise<IpcResult<{ ok: boolean; updatedCount: number; backupPath: string | null }>>;
  updatePlayer(
    saveKey: string,
    playerId: string,
    patch: Partial<PlayerDetail>
  ): Promise<IpcResult<UpdateResult>>;
  updateJunior(
    saveKey: string,
    juniorId: string,
    patch: Partial<JuniorDetail>
  ): Promise<IpcResult<UpdateResult>>;
  openSavesDir(): Promise<IpcResult<void>>;
  revealFile(targetPath: string): Promise<IpcResult<void>>;
  setDirtyState(dirty: boolean): void;
}

declare global {
  interface Window {
    gofootDesktop?: GofootDesktopBridge;
  }
}
