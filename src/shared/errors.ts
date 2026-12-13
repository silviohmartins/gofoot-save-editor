export type DomainErrorCode =
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'ONLINE_SAVE_BLOCKED'
  | 'SQLITE_BUSY'
  | 'INTERNAL';

export const ONLINE_SAVE_BLOCKED_MESSAGE =
  'Este save é de uma carreira Online/Multiplayer. Para manter o jogo justo para todos, o GoFoot Save Editor não abre nem edita saves online.';

/** Transport-agnostic domain error shared across Electron IPC and the local HTTP server. */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends DomainError {
  constructor(message: string) {
    super('VALIDATION', message);
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string) {
    super('NOT_FOUND', message);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string) {
    super('CONFLICT', message);
  }
}

export class OnlineSaveBlockedError extends DomainError {
  constructor(message = ONLINE_SAVE_BLOCKED_MESSAGE) {
    super('ONLINE_SAVE_BLOCKED', message);
  }
}

/** True when SQLite reported the database as busy/locked (e.g. the game is writing to it). */
export function isSqliteBusy(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { errcode?: number }).errcode;
  // SQLITE_BUSY = 5, SQLITE_LOCKED = 6 (extended codes keep the primary code in the low byte)
  if (typeof code === 'number' && ((code & 0xff) === 5 || (code & 0xff) === 6)) return true;
  return /database is locked|database table is locked|SQLITE_BUSY/i.test(err.message);
}

/** Maps any thrown value to a structured domain error code + user-facing message. */
export function toDomainError(err: unknown): { code: DomainErrorCode; message: string } {
  if (err instanceof DomainError) {
    return { code: err.code, message: err.message };
  }
  if (isSqliteBusy(err)) {
    return {
      code: 'SQLITE_BUSY',
      message: 'O save está em uso por outro programa (provavelmente o GoFoot). Feche o jogo e tente novamente.',
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { code: 'INTERNAL', message: `Erro inesperado: ${message}` };
}
