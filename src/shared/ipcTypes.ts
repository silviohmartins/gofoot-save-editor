import type {
  BatchAction,
  ClubDetail,
  ClubPatch,
  ClubSummary,
  EngineMode,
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

/** Update channel: NSIS installs download and apply in place; portable builds only get notified. */
export type UpdateMode = 'installer' | 'portable';

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'available'; mode: UpdateMode; version: string }
  | { state: 'downloading'; mode: 'installer'; version: string; percent: number }
  | { state: 'ready'; mode: 'installer'; version: string }
  | { state: 'error'; message: string };

export interface GofootDesktopBridge {
  listSaves(): Promise<IpcResult<SaveListResponse>>;
  openExternalDialog(): Promise<IpcResult<LocalSaveEntry | null>>;
  registerExternalPath(filePath: string): Promise<IpcResult<LocalSaveEntry>>;
  getPathForFile(file: File): string;
  consumePendingOpen(): Promise<IpcResult<LocalSaveEntry | null>>;
  onExternalSaveOpened(cb: (entry: LocalSaveEntry) => void): () => void;
  getOverview(
    saveKey: string
  ): Promise<IpcResult<{ info: SaveInfo; clubs: ClubSummary[]; salarySystem: SalarySystem; engineMode: EngineMode }>>;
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
  getAppVersion(): Promise<string>;
  getUpdateStatus(): Promise<UpdateStatus>;
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void;
  /** Installer: quits and installs the downloaded update. Portable: opens the download in the browser. */
  applyUpdate(): Promise<void>;
}

declare global {
  interface Window {
    gofootDesktop?: GofootDesktopBridge;
  }
}
