import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { xxh3_64Signed } from '../core/xxhash3.js';
import {
  decodeVariant,
  encodeVariant,
  toPlainJS,
  dictGet,
  dictSet,
  dictHas,
  dictDelete,
  type GVariant,
} from '../core/godotVariant.js';
import {
  GOALKEEPER_ATTR_KEYS,
  OUTFIELD_ATTR_KEYS,
  isFlankPosition,
  isValidTrainingPlan,
  normalizePosition,
  resolvePlayerSide,
} from '../core/constants.js';
import {
  STADIUM_SLOTS,
  STADIUM_SUGGESTED_PRICES,
  STADIUM_SUGGESTED_REFERENCE_REPUTATION,
  calculateEffectivePitchWear,
  calculateInstalledSeats,
  calculateSlotSeats,
  calculateSuggestedTicketPrices,
  initialPitchLevel,
} from '../core/stadium.js';
import { BadRequestError, DomainError, NotFoundError, OnlineSaveBlockedError } from '../shared/errors.js';
import {
  allowRevealPath,
  listRegisteredExternalPaths,
  normalizeFsPath,
  registerExternalPathInMap,
  resolveExternalId,
} from './fileRegistry.js';
import { replaceYear, yearOf } from '../core/dates.js';
import type {
  SaveInfo,
  SalarySystem,
  EngineMode,
  LocalSaveEntry,
  ClubSummary,
  ClubDetail,
  ClubPatch,
  ClubStadiumSlot,
  PlayerDetail,
  JuniorDetail,
  PlayerTrait,
  BatchAction,
} from '../core/types.js';

const EXPECTED_APP_ID = 1195791190; // "GFSV"
const COMPRESSION_THRESHOLD = 256;

/** Keys the editor may create when absent from the save (e.g. a player with no traits/energy yet or a junior with no momentum yet). */
const CREATABLE_KEYS = new Set(['caracteristicas', 'energia', 'momento']);

/**
 * Applies a validated patch onto a dictionary variant. Only keys that already exist in
 * the save are written (nested dictionaries included), so the editor never injects
 * fields the game did not create. Returns the list of ignored (missing) fields.
 */
function applyPatch(target: GVariant, patch: Record<string, unknown>): string[] {
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const applied = dictSet(target, key, value, { createMissing: CREATABLE_KEYS.has(key) });
    if (!applied) ignored.push(key);
  }
  return ignored;
}

/** Updates a derived field only when the save already has it. */
function setIfPresent(target: GVariant, key: string, value: unknown): void {
  dictSet(target, key, value, { createMissing: false });
}

function logIgnored(kind: string, id: string, ignored: string[]): void {
  if (ignored.length > 0) {
    console.warn(`[saveRepository] ${kind} ${id}: campos inexistentes no save ignorados: ${ignored.join(', ')}`);
  }
}

export function getDefaultSavesDir(): string {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Godot', 'app_userdata', 'BrasfootRevival', 'saves');
}

export function getPreferredCurrency(): 'BRL' | 'EUR' {
  try {
    const prefsPath = path.join(path.dirname(getDefaultSavesDir()), 'preferences.cfg');
    if (!fs.existsSync(prefsPath)) return 'BRL';
    const text = fs.readFileSync(prefsPath, 'utf8');
    const match = text.match(/\[options\][^\[]*?^currency="([^"]+)"/m);
    if (match && match[1].toUpperCase() === 'EUR') return 'EUR';
    if (match && match[1].toUpperCase() === 'BRL') return 'BRL';
  } catch {
    // ignore
  }
  return 'BRL';
}

export function computeXxHash3Signed(rawBytes: Uint8Array): bigint {
  return xxh3_64Signed(rawBytes, 0n);
}

function decompressPayload(payload: Uint8Array, codec: number, rawSize: number): Uint8Array {
  if (codec === 0) return payload;
  const dec = zlib.brotliDecompressSync(payload);
  if (dec.length !== rawSize) {
    throw new Error(`Decompressed size mismatch: expected ${rawSize}, got ${dec.length}`);
  }
  return new Uint8Array(dec.buffer, dec.byteOffset, dec.byteLength);
}

function compressPayload(raw: Uint8Array): { codec: number; payload: Uint8Array } {
  if (raw.length < COMPRESSION_THRESHOLD) {
    return { codec: 0, payload: raw };
  }
  const compressed = zlib.brotliCompressSync(raw, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 1,
      [zlib.constants.BROTLI_PARAM_LGWIN]: 22,
    },
  });
  if (compressed.length >= raw.length) {
    return { codec: 0, payload: raw };
  }
  return {
    codec: 1,
    payload: new Uint8Array(compressed.buffer, compressed.byteOffset, compressed.byteLength),
  };
}

export function validateSaveDb(db: DatabaseSync): void {
  const appRow = db.prepare('PRAGMA application_id;').get() as { application_id?: number } | undefined;
  if (!appRow || appRow.application_id !== EXPECTED_APP_ID) {
    throw new BadRequestError(
      `Arquivo não é um save válido do GoFoot (application_id=${appRow?.application_id}, esperado=${EXPECTED_APP_ID}).`
    );
  }
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1;")
      .get(tableName)
  );
}

/**
 * Read-only detection of GoFoot Online/Multiplayer saves.
 * Checks both `save_sections` (when present) and `save_items` for `online_accounts`
 * or any `online_*` section (`online_room_rules`, `online_room_code`, `online_npc_coaches`,
 * `online_away_by_choice`, `online_auctions`, etc.).
 *
 * Confirmado em save online real (2026-12-13): `online_accounts`, `online_room_rules` e
 * `online_room_code` presentes em `save_sections` e `save_items`; `multiplayer_saves.cfg`
 * usa o formato `[saves]` / `<save_id>=true`.
 *
 * `competitive_room` também aparece em saves online, mas fica de fora dos marcadores porque
 * não há garantia de que seja exclusivo do modo online (evita falsos positivos offline).
 */
export function detectOnlineSave(db: DatabaseSync): boolean {
  if (tableExists(db, 'save_sections')) {
    const sectionHit = db
      .prepare(
        "SELECT 1 FROM save_sections WHERE name = 'online_accounts' OR name LIKE 'online\\_%' ESCAPE '\\' LIMIT 1;"
      )
      .get();
    if (sectionHit) return true;
  }

  if (tableExists(db, 'save_items')) {
    const itemHit = db
      .prepare(
        "SELECT 1 FROM save_items WHERE section = 'online_accounts' OR section LIKE 'online\\_%' ESCAPE '\\' LIMIT 1;"
      )
      .get();
    if (itemHit) return true;
  }

  return false;
}

function parseConfigKey(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) return null;

  if (trimmed.startsWith('"')) {
    let key = '';
    let i = 1;
    while (i < trimmed.length) {
      const ch = trimmed[i];
      if (ch === '\\' && i + 1 < trimmed.length) {
        key += trimmed[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') {
        const rest = trimmed.slice(i + 1).trimStart();
        return rest.startsWith('=') ? key : null;
      }
      key += ch;
      i++;
    }
    return null;
  }

  const eqIdx = trimmed.indexOf('=');
  if (eqIdx <= 0) return null;
  return trimmed.slice(0, eqIdx).trim();
}

function isListedInMultiplayerIndex(saveId: string): boolean {
  const normalizedId = saveId.trim();
  if (!normalizedId) return false;
  try {
    const indexPath = path.join(path.dirname(getDefaultSavesDir()), 'multiplayer_saves.cfg');
    if (!fs.existsSync(indexPath)) return false;
    const text = fs.readFileSync(indexPath, 'utf8').replace(/^\uFEFF/, '');
    let inSavesSection = false;
    for (const rawLine of text.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        inSavesSection = trimmed.slice(1, -1).trim() === 'saves';
        continue;
      }
      if (!inSavesSection) continue;
      const key = parseConfigKey(rawLine);
      if (key === normalizedId) return true;
    }
  } catch {
    // Missing or unreadable index must never block or throw
  }
  return false;
}

function readSaveId(db: DatabaseSync): string | null {
  if (!tableExists(db, 'save_info')) return null;
  const row = db.prepare('SELECT save_id FROM save_info WHERE singleton = 1;').get() as
    | { save_id?: unknown }
    | undefined;
  if (row?.save_id == null) return null;
  return String(row.save_id);
}

function fileIdFromPath(fullPath?: string): string | null {
  if (!fullPath) return null;
  const stem = path.basename(fullPath, '.gfsqlite').trim();
  return stem || null;
}

function isOnlineSave(db: DatabaseSync, saveId?: string | null, fullPath?: string): boolean {
  if (detectOnlineSave(db)) return true;
  const resolvedId = saveId !== undefined ? saveId : readSaveId(db);
  if (resolvedId && isListedInMultiplayerIndex(resolvedId)) return true;
  const fileId = fileIdFromPath(fullPath);
  if (fileId && fileId !== resolvedId && isListedInMultiplayerIndex(fileId)) return true;
  return false;
}

export function assertOfflineSave(db: DatabaseSync, fullPath?: string): void {
  if (isOnlineSave(db, undefined, fullPath)) {
    throw new OnlineSaveBlockedError();
  }
}

export function verifyOfflineSavePath(fullPath: string): void {
  const db = openDb(fullPath, true);
  try {
    validateSaveDb(db);
    assertOfflineSave(db, fullPath);
  } finally {
    db.close();
  }
}

export function readSaveInfo(db: DatabaseSync): SaveInfo {
  const row = db
    .prepare(
      `SELECT save_id, save_name, save_version, database_id, coach_name, team_name, team_id,
              country_id, badge_file, division_name, current_round, team_position, total_teams,
              money, currency, game_date, created_at, last_played
       FROM save_info WHERE singleton = 1;`
    )
    .get() as Record<string, unknown> | undefined;

  if (!row) throw new BadRequestError('Arquivo não é um save válido do GoFoot (tabela save_info vazia).');

  return {
    saveId: String(row.save_id),
    saveName: String(row.save_name),
    saveVersion: Number(row.save_version),
    databaseId: String(row.database_id),
    coachName: String(row.coach_name),
    teamName: String(row.team_name),
    teamId: String(row.team_id),
    countryId: String(row.country_id),
    badgeFile: String(row.badge_file),
    divisionName: String(row.division_name),
    currentRound: Number(row.current_round),
    teamPosition: Number(row.team_position),
    totalTeams: Number(row.total_teams),
    money: Number(row.money),
    currency: String(row.currency),
    gameDate: String(row.game_date),
    createdAt: String(row.created_at),
    lastPlayed: String(row.last_played),
  };
}

export function listLocalSaves(): {
  savesDir: string;
  preferredCurrency: 'BRL' | 'EUR';
  saves: LocalSaveEntry[];
} {
  const savesDir = getDefaultSavesDir();
  const preferredCurrency = getPreferredCurrency();
  const saves: LocalSaveEntry[] = [];

  if (fs.existsSync(savesDir)) {
    for (const fileName of fs.readdirSync(savesDir)) {
      if (!fileName.endsWith('.gfsqlite')) continue;
      const fullPath = path.join(savesDir, fileName);
      try {
        const stat = fs.statSync(fullPath);
        const db = openDb(fullPath, true);
        try {
          validateSaveDb(db);
          const info = readSaveInfo(db);
          const blocked = isOnlineSave(db, info.saveId, fullPath);
          saves.push({
            id: `local:${fileName}`,
            fileName,
            source: 'local',
            sizeBytes: stat.size,
            lastModified: stat.mtime.toISOString(),
            info,
            ...(blocked ? { blockedReason: 'online' as const } : {}),
          });
        } finally {
          db.close();
        }
      } catch {
        // Ignore non-valid files
      }
    }
  }

  for (const { id, fullPath } of listRegisteredExternalPaths()) {
    if (!fs.existsSync(fullPath)) continue;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      const db = openDb(fullPath, true);
      try {
        validateSaveDb(db);
        const info = readSaveInfo(db);
        const blocked = isOnlineSave(db, info.saveId, fullPath);
        saves.push({
          id: `external:${id}`,
          fileName: path.basename(fullPath),
          source: 'external',
          sizeBytes: stat.size,
          lastModified: stat.mtime.toISOString(),
          info,
          ...(blocked ? { blockedReason: 'online' as const } : {}),
        });
      } finally {
        db.close();
      }
    } catch {
      // Ignore invalid or moved external files
    }
  }

  saves.sort((a, b) => b.info.lastPlayed.localeCompare(a.info.lastPlayed));
  return { savesDir, preferredCurrency, saves };
}

/**
 * Validates and registers an external `.gfsqlite` save path for in-place desktop editing.
 * If the file already lives inside `getDefaultSavesDir()`, returns its `local:` entry.
 */
export function registerExternalSave(rawPath: string): LocalSaveEntry {
  if (!rawPath || typeof rawPath !== 'string') {
    throw new BadRequestError('Caminho do arquivo inválido.');
  }
  const fullPath = path.resolve(rawPath.trim());
  if (!fullPath.toLowerCase().endsWith('.gfsqlite')) {
    throw new BadRequestError('Selecione um arquivo com extensão .gfsqlite.');
  }
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Arquivo de save não encontrado.');
  }
  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) {
    throw new BadRequestError('O caminho selecionado não é um arquivo válido.');
  }

  let info: SaveInfo;
  try {
    const db = openDb(fullPath, true);
    try {
      validateSaveDb(db);
      assertOfflineSave(db, fullPath);
      info = readSaveInfo(db);
    } finally {
      db.close();
    }
  } catch (err) {
    if (err instanceof DomainError) throw err;
    throw new BadRequestError('Arquivo não é um save válido do GoFoot.');
  }

  const fileName = path.basename(fullPath);
  if (normalizeFsPath(path.dirname(fullPath)) === normalizeFsPath(getDefaultSavesDir())) {
    allowRevealPath(fullPath);
    return {
      id: `local:${fileName}`,
      fileName,
      source: 'local',
      sizeBytes: stat.size,
      lastModified: stat.mtime.toISOString(),
      info,
    };
  }

  const id = registerExternalPathInMap(fullPath);
  return {
    id,
    fileName,
    source: 'external',
    sizeBytes: stat.size,
    lastModified: stat.mtime.toISOString(),
    info,
  };
}

export function resolveSavePath(saveKey: string): {
  fullPath: string;
  source: 'local' | 'external';
  fileName: string;
} {
  const idx = saveKey.indexOf(':');
  if (idx === -1) throw new BadRequestError('Identificador de save inválido.');
  const prefix = saveKey.slice(0, idx);
  const rawSuffix = saveKey.slice(idx + 1);
  if (prefix === 'external') {
    if (!/^[a-f0-9]{16}$/i.test(rawSuffix)) {
      throw new BadRequestError('Identificador de save externo inválido.');
    }
    const fullPath = resolveExternalId(rawSuffix);
    if (!fullPath || !fs.existsSync(fullPath)) {
      throw new NotFoundError('Save externo não encontrado (pode ter sido movido ou removido).');
    }
    return { fullPath, source: 'external', fileName: path.basename(fullPath) };
  }
  const fileName = path.basename(rawSuffix);
  if (!fileName.endsWith('.gfsqlite') || fileName.includes('..')) {
    throw new BadRequestError('Nome de arquivo inválido.');
  }
  if (prefix === 'local') {
    const fullPath = path.join(getDefaultSavesDir(), fileName);
    if (!fs.existsSync(fullPath)) throw new NotFoundError('Save local não encontrado.');
    return { fullPath, source: 'local', fileName };
  }
  throw new BadRequestError('Origem de save desconhecida.');
}

/** How long a write waits for a lock held by another process (e.g. the game) before failing. */
const BUSY_TIMEOUT_MS = 3000;

function openDb(fullPath: string, readOnly: boolean): DatabaseSync {
  const db = new DatabaseSync(fullPath, { readOnly });
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
  return db;
}

/**
 * Writes a consistent snapshot of the save to `destPath` using `VACUUM INTO`.
 * Unlike a raw file copy, this includes changes still pending in the `-wal` file
 * (saves use journal_mode=WAL).
 */
function snapshotDatabase(fullPath: string, destPath: string): void {
  const db = openDb(fullPath, true);
  try {
    db.prepare('VACUUM INTO ?;').run(destPath);
  } finally {
    db.close();
  }
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('Z', '');
}

function createBackup(fullPath: string, label: string): string {
  const backupDir = path.join(path.dirname(fullPath), '_editor_backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const base = path.basename(fullPath, '.gfsqlite');
  const backupPath = path.join(backupDir, `${base}_${label}${timestamp()}.gfsqlite`);
  snapshotDatabase(fullPath, backupPath);
  allowRevealPath(backupPath);
  return backupPath;
}

const backedUpInSession = new Set<string>();

/** Creates an automatic backup before the first write of the session to a given save. */
export function ensureBackup(fullPath: string): string | null {
  if (backedUpInSession.has(fullPath)) return null;
  const backupPath = createBackup(fullPath, '');
  backedUpInSession.add(fullPath);
  return backupPath;
}

export function createManualBackup(saveKey: string): string {
  const { fullPath } = resolveSavePath(saveKey);
  verifyOfflineSavePath(fullPath);
  return createBackup(fullPath, 'manual_');
}

/**
 * Exports a consistent snapshot (`VACUUM INTO`) directly to `destPath`, safely supporting
 * overwriting an existing target via a sibling temp file + atomic rename.
 */
export function exportSaveToPath(saveKey: string, destPath: string): { savedPath: string } {
  if (!destPath || typeof destPath !== 'string') {
    throw new BadRequestError('Caminho de destino inválido.');
  }
  const { fullPath } = resolveSavePath(saveKey);
  verifyOfflineSavePath(fullPath);
  const resolvedDest = path.resolve(destPath.trim());
  const target = resolvedDest.toLowerCase().endsWith('.gfsqlite')
    ? resolvedDest
    : `${resolvedDest}.gfsqlite`;

  if (normalizeFsPath(target) === normalizeFsPath(fullPath)) {
    throw new BadRequestError('Não é possível exportar sobre o próprio arquivo de save aberto.');
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmpPath = path.join(
    path.dirname(target),
    `${path.basename(target)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  try {
    snapshotDatabase(fullPath, tmpPath);
    fs.renameSync(tmpPath, target);
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    throw err;
  }
  allowRevealPath(target);
  return { savedPath: target };
}

/**
 * Runs `fn` inside a write transaction on the save, creating the automatic backup
 * before the first write of the session. Reads done inside `fn` see the locked, current state.
 */
function writeSave<T extends object>(saveKey: string, fn: (db: DatabaseSync) => T): T & { backupPath: string | null } {
  const { fullPath } = resolveSavePath(saveKey);
  verifyOfflineSavePath(fullPath);
  const backupPath = ensureBackup(fullPath);
  const db = openDb(fullPath, false);
  try {
    validateSaveDb(db);
    assertOfflineSave(db, fullPath);
    db.exec('BEGIN IMMEDIATE;');
    let result: T;
    try {
      result = fn(db);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
    return { ...result, backupPath };
  } finally {
    db.close();
  }
}

function readDecodedItem(
  db: DatabaseSync,
  section: string,
  itemKey: string
): { variant: GVariant; plain: Record<string, unknown> } | null {
  const row = db
    .prepare('SELECT raw_size, codec, payload FROM save_items WHERE section = ? AND item_key = ?;')
    .get(section, itemKey) as { raw_size: number; codec: number; payload: Uint8Array } | undefined;
  if (!row) return null;
  const raw = decompressPayload(row.payload, row.codec, row.raw_size);
  const variant = decodeVariant(raw);
  return { variant, plain: toPlainJS(variant) as Record<string, unknown> };
}

function writeEncodedItem(db: DatabaseSync, section: string, itemKey: string, variant: GVariant): void {
  const raw = encodeVariant(variant);
  const hash = computeXxHash3Signed(raw);
  const { codec, payload } = compressPayload(raw);
  const stmt = db.prepare(
    'UPDATE save_items SET hash = ?, raw_size = ?, codec = ?, payload = ? WHERE section = ? AND item_key = ?;'
  );
  const res = stmt.run(hash, raw.length, codec, payload, section, itemKey);
  if (res.changes !== 1) {
    throw new Error(`Item não encontrado para atualização: ${section}/${itemKey}`);
  }
}

function readSectionValue(db: DatabaseSync, section: string): unknown {
  const row = db
    .prepare("SELECT raw_size, codec, payload FROM save_items WHERE section = ? AND item_key = '' LIMIT 1;")
    .get(section) as { raw_size: number; codec: number; payload: Uint8Array } | undefined;
  if (!row) return undefined;
  return toPlainJS(decodeVariant(decompressPayload(row.payload, row.codec, row.raw_size)));
}

function readSalarySystem(db: DatabaseSync): SalarySystem {
  const raw = readSectionValue(db, 'salary_system');
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'monthly') return 'monthly';
  return 'weekly';
}

function readEngineMode(db: DatabaseSync): EngineMode {
  return readSectionValue(db, 'engine_arcade') === true ? 'arcade' : 'realistic';
}

function readHumanTeamIds(db: DatabaseSync, primaryTeamId: string): Set<string> {
  const ids = new Set<string>();
  if (primaryTeamId) ids.add(primaryTeamId);
  const raw = readSectionValue(db, 'human_team_ids');
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) ids.add(item);
    }
  }
  return ids;
}

export function getSaveOverview(saveKey: string): {
  info: SaveInfo;
  clubs: ClubSummary[];
  salarySystem: SalarySystem;
  engineMode: EngineMode;
} {
  const { fullPath } = resolveSavePath(saveKey);
  const db = openDb(fullPath, true);
  try {
    validateSaveDb(db);
    assertOfflineSave(db, fullPath);
    const info = readSaveInfo(db);
    const salarySystem = readSalarySystem(db);
    const engineMode = readEngineMode(db);
    const humanTeamIds = readHumanTeamIds(db, info.teamId);

    const playerCounts = new Map<string, number>();
    for (const r of db
      .prepare("SELECT parent, COUNT(*) as cnt FROM save_items WHERE section = 'teams/jogadores' GROUP BY parent;")
      .all() as Array<{ parent: string; cnt: number }>) {
      playerCounts.set(r.parent, Number(r.cnt));
    }

    const juniorCounts = new Map<string, number>();
    for (const r of db
      .prepare("SELECT parent, COUNT(*) as cnt FROM save_items WHERE section = 'teams/juniores' GROUP BY parent;")
      .all() as Array<{ parent: string; cnt: number }>) {
      juniorCounts.set(r.parent, Number(r.cnt));
    }

    const clubs: ClubSummary[] = [];
    // Exclude SaveSnapshot.ShapeKey ("\0", ord = -1) metadata rows emitted for split arrays.
    const teamRows = db
      .prepare("SELECT item_key, raw_size, codec, payload FROM save_items WHERE section = 'teams' AND ord >= 0 AND item_key != char(0);")
      .all() as Array<{ item_key: string; raw_size: number; codec: number; payload: Uint8Array }>;

    for (const r of teamRows) {
      const raw = decompressPayload(r.payload, r.codec, r.raw_size);
      const variant = decodeVariant(raw);
      if (variant.type !== 'dict') continue;
      const data = toPlainJS(variant) as Record<string, unknown>;
      const id = String(data.id ?? r.item_key);
      clubs.push({
        id,
        nome: String(data.nome ?? id),
        countryId: String(data.country_id ?? ''),
        estado: String(data.estado ?? ''),
        corPrimaria: String(data.corPrimaria ?? '#10b981'),
        corSecundaria: String(data.corSecundaria ?? '#ffffff'),
        dinheiro: Number(data.dinheiro ?? 0),
        reputacao: Number(data.reputacao ?? 0),
        elo: Number(data.elo ?? 0),
        playerCount: playerCounts.get(id) ?? 0,
        juniorCount: juniorCounts.get(id) ?? 0,
        isHumanTeam: humanTeamIds.has(id),
      });
    }

    clubs.sort((a, b) => {
      if (a.isHumanTeam !== b.isHumanTeam) return a.isHumanTeam ? -1 : 1;
      if (a.id === info.teamId) return -1;
      if (b.id === info.teamId) return 1;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });

    return { info, clubs, salarySystem, engineMode };
  } finally {
    db.close();
  }
}

export function getClubData(
  saveKey: string,
  teamId: string
): { club: ClubDetail; players: PlayerDetail[]; juniors: JuniorDetail[] } {
  const { fullPath } = resolveSavePath(saveKey);
  const db = openDb(fullPath, true);
  try {
    validateSaveDb(db);
    assertOfflineSave(db, fullPath);
    const info = readSaveInfo(db);
    const teamItem = readDecodedItem(db, 'teams', teamId);
    if (!teamItem) throw new NotFoundError(`Clube não encontrado: ${teamId}`);
    const d = teamItem.plain;
    const fin = (d.financeiro as Record<string, unknown>) ?? {};
    const est = (d.estadio as Record<string, unknown>) ?? {};
    const gram = (est.gramado as Record<string, unknown>) ?? {};
    const acad = (d.academia as Record<string, unknown>) ?? {};
    const reputacao = Number(d.reputacao ?? 0);
    const pitchLevel = Number(gram.nivel ?? initialPitchLevel(reputacao));
    const effectiveWear = calculateEffectivePitchWear(
      Number(gram.desgaste ?? 0),
      pitchLevel,
      typeof gram.desgaste_data === 'string' ? gram.desgaste_data : undefined,
      info.gameDate
    );

    const rawSlots = Array.isArray(est.slots) ? (est.slots as Array<Record<string, unknown>>) : [];
    const slots: ClubStadiumSlot[] = rawSlots.map((s, idx) => ({
      id: String(s.id ?? STADIUM_SLOTS[idx]?.id ?? `slot_${idx}`),
      level: Number(s.level ?? 0),
    }));

    const rawObras = Array.isArray(est.obras) ? (est.obras as Array<Record<string, unknown>>) : [];
    const activeWorkSlots = rawObras
      .map((o) => Number(o.obra_slot ?? -1))
      .filter((idx) => Number.isInteger(idx) && idx >= 0);

    const usarSugeridos = Boolean(est.usar_sugeridos ?? false);
    const effectiveTicketPrices = usarSugeridos
      ? calculateSuggestedTicketPrices(reputacao)
      : {
          preco_geral: Number(est.preco_geral ?? STADIUM_SUGGESTED_PRICES.preco_geral),
          preco_arquibancada: Number(est.preco_arquibancada ?? STADIUM_SUGGESTED_PRICES.preco_arquibancada),
          preco_cadeira: Number(est.preco_cadeira ?? STADIUM_SUGGESTED_PRICES.preco_cadeira),
          preco_camarote: Number(est.preco_camarote ?? STADIUM_SUGGESTED_PRICES.preco_camarote),
        };

    const club: ClubDetail = {
      id: String(d.id ?? teamId),
      nome: String(d.nome ?? teamId),
      country_id: String(d.country_id ?? ''),
      estado: String(d.estado ?? ''),
      corPrimaria: String(d.corPrimaria ?? '#10b981'),
      corSecundaria: String(d.corSecundaria ?? '#ffffff'),
      dinheiro: Number(d.dinheiro ?? 0),
      reputacao,
      elo: Number(d.elo ?? 0),
      coach_confidence: Number(d.coach_confidence ?? 50),
      fan_support_state: String(d.fan_support_state ?? 'neutral'),
      board_support_state: String(d.board_support_state ?? 'neutral'),
      financeiro: {
        ingressos: Number(fin.ingressos ?? 0),
        vendas_jogadores: Number(fin.vendas_jogadores ?? 0),
        premios: Number(fin.premios ?? 0),
        patrocinio: Number(fin.patrocinio ?? 0),
        cotas_tv: Number(fin.cotas_tv ?? 0),
        multas_outros: Number(fin.multas_outros ?? 0),
        rendimentos: Number(fin.rendimentos ?? 0),
        investimento_estrategia: String(fin.investimento_estrategia ?? 'Equilibrada'),
        compras_jogadores: Number(fin.compras_jogadores ?? 0),
        estadio_custos: Number(fin.estadio_custos ?? 0),
        salarios_pagos: Number(fin.salarios_pagos ?? 0),
        juros_pagos: Number(fin.juros_pagos ?? 0),
        multa_rescisao: Number(fin.multa_rescisao ?? 0),
        diversos: Number(fin.diversos ?? 0),
        emprestimo_valor: Number(fin.emprestimo_valor ?? 0),
      },
      estadio: {
        nome: String(est.nome ?? ''),
        capacidade: Number(est.capacidade ?? 0),
        layout_version: Number(est.layout_version ?? 0),
        em_obras: Boolean(est.em_obras ?? false),
        usar_sugeridos: usarSugeridos,
        ...effectiveTicketPrices,
        geral: Number(est.geral ?? 0),
        arquibancada: Number(est.arquibancada ?? 0),
        cadeira: Number(est.cadeira ?? 0),
        camarote: Number(est.camarote ?? 0),
        slots,
        activeWorkSlots,
        gramado: {
          nivel: pitchLevel,
          desgaste: effectiveWear,
          ...(gram.padrao !== undefined ? { padrao: Number(gram.padrao) } : {}),
        },
      },
      academia: {
        xp_estrutura: Number(acad.xp_estrutura ?? 0),
        xp_olheiros: Number(acad.xp_olheiros ?? 0),
        xp_peneiras: Number(acad.xp_peneiras ?? 0),
      },
    };

    // Fallback for players without contract data: the current season year of the save
    const seasonYear = yearOf(info.gameDate) ?? new Date().getFullYear();
    const players = readTeamItems(db, 'teams/jogadores', teamId).map(({ itemKey, plain }) =>
      mapPlayer(plain, itemKey, teamId, seasonYear)
    );
    const juniors = readTeamItems(db, 'teams/juniores', teamId).map(({ itemKey, plain }) =>
      mapJunior(plain, itemKey, teamId)
    );

    return { club, players, juniors };
  } finally {
    db.close();
  }
}

function getOrCreateDict(parent: GVariant, key: string): GVariant {
  const existing = dictGet(parent, key);
  if (existing?.type === 'dict') return existing;
  dictSet(parent, key, {}, { createMissing: true });
  return dictGet(parent, key)!;
}

function setFloatKey(dict: GVariant, key: string, value: number): void {
  if (dict.type !== 'dict') return;
  const existing = dict.entries.find((e) => e.key.type === 'string' && e.key.value === key);
  if (existing) {
    if (existing.value.type === 'float') {
      if (existing.value.value !== value) {
        existing.value = { type: 'float', value, is64: existing.value.is64 };
      }
      return;
    }
    existing.value = { type: 'float', value, is64: false };
    return;
  }
  dict.entries.push({
    key: { type: 'string', value: key },
    value: { type: 'float', value, is64: false },
  });
}

function writeSuggestedTicketPrices(estadio: GVariant, reputation: number): void {
  const suggested = calculateSuggestedTicketPrices(reputation);
  dictSet(estadio, 'preco_geral', suggested.preco_geral, { createMissing: true });
  dictSet(estadio, 'preco_arquibancada', suggested.preco_arquibancada, { createMissing: true });
  dictSet(estadio, 'preco_cadeira', suggested.preco_cadeira, { createMissing: true });
  dictSet(estadio, 'preco_camarote', suggested.preco_camarote, { createMissing: true });
}

function applyStadiumPatch(
  teamVariant: GVariant,
  teamPlain: Record<string, unknown>,
  estPatch: NonNullable<ClubPatch['estadio']>,
  gameDate: string,
  effectiveReputation: number
): string[] {
  const estadio = dictGet(teamVariant, 'estadio');
  if (!estadio || estadio.type !== 'dict') return ['estadio'];

  const ignored: string[] = [];
  const { slots, gramado, usar_sugeridos, ...scalarFields } = estPatch;

  const hasCustomPrice =
    scalarFields.preco_geral !== undefined ||
    scalarFields.preco_arquibancada !== undefined ||
    scalarFields.preco_cadeira !== undefined ||
    scalarFields.preco_camarote !== undefined;

  if (Object.keys(scalarFields).length > 0) {
    ignored.push(...applyPatch(estadio, scalarFields));
  }

  if (usar_sugeridos !== undefined) {
    dictSet(estadio, 'usar_sugeridos', usar_sugeridos, { createMissing: true });
    if (usar_sugeridos) {
      writeSuggestedTicketPrices(estadio, effectiveReputation);
    }
  } else if (hasCustomPrice) {
    const curSuggested = dictGet(estadio, 'usar_sugeridos');
    if (curSuggested?.type === 'bool' && curSuggested.value) {
      dictSet(estadio, 'usar_sugeridos', false, { createMissing: true });
    }
  }

  if (slots !== undefined) {
    const slotsVar = dictGet(estadio, 'slots');
    if (!slotsVar || slotsVar.type !== 'array') {
      ignored.push('estadio.slots');
    } else {
      const levelById = new Map(slots.map((s) => [s.id, s.level]));
      const nextLevels: number[] = [];
      for (let i = 0; i < slotsVar.items.length; i++) {
        const slotItem = slotsVar.items[i];
        if (slotItem.type !== 'dict') {
          nextLevels.push(0);
          continue;
        }
        const idVar = dictGet(slotItem, 'id');
        const slotId = idVar?.type === 'string' ? idVar.value : STADIUM_SLOTS[i]?.id ?? '';
        const nextLevel = levelById.get(slotId) ?? slots[i]?.level ?? 0;
        nextLevels.push(nextLevel);
        dictSet(slotItem, 'level', nextLevel, { createMissing: true });
        const seats = calculateSlotSeats(i, nextLevel);
        dictSet(slotItem, 'geral', seats.geral, { createMissing: true });
        dictSet(slotItem, 'arquibancada', seats.arquibancada, { createMissing: true });
        dictSet(slotItem, 'cadeira', seats.cadeira, { createMissing: true });
        dictSet(slotItem, 'camarote', seats.camarote, { createMissing: true });
      }
      const installed = calculateInstalledSeats(nextLevels);
      dictSet(estadio, 'geral', installed.geral, { createMissing: true });
      dictSet(estadio, 'arquibancada', installed.arquibancada, { createMissing: true });
      dictSet(estadio, 'cadeira', installed.cadeira, { createMissing: true });
      dictSet(estadio, 'camarote', installed.camarote, { createMissing: true });
      dictSet(estadio, 'capacidade', installed.capacidade, { createMissing: true });
    }
  }

  if (gramado !== undefined) {
    const existingPitch = dictGet(estadio, 'gramado');
    const pitchDict = getOrCreateDict(estadio, 'gramado');
    if (!existingPitch && gramado.nivel === undefined) {
      dictSet(pitchDict, 'nivel', initialPitchLevel(Number(teamPlain.reputacao ?? 30)), { createMissing: true });
    }
    if (gramado.nivel !== undefined) {
      dictSet(pitchDict, 'nivel', gramado.nivel, { createMissing: true });
    }
    if (gramado.desgaste !== undefined) {
      setFloatKey(pitchDict, 'desgaste', gramado.desgaste);
      if (/^\d{4}-\d{2}-\d{2}$/.test(gameDate)) {
        dictSet(pitchDict, 'desgaste_data', gameDate, { createMissing: true });
      }
      if (gramado.desgaste === 0) {
        dictDelete(pitchDict, 'chuva_jogos');
      }
    }
    if (gramado.padrao !== undefined) {
      dictSet(pitchDict, 'padrao', gramado.padrao, { createMissing: true });
    }
  }

  return ignored;
}

function applyAcademyPatch(
  teamVariant: GVariant,
  acadPatch: NonNullable<ClubPatch['academia']>
): void {
  const acadDict = getOrCreateDict(teamVariant, 'academia');
  if (acadPatch.xp_estrutura !== undefined) {
    dictSet(acadDict, 'xp_estrutura', acadPatch.xp_estrutura, { createMissing: true });
  }
  if (acadPatch.xp_olheiros !== undefined) {
    dictSet(acadDict, 'xp_olheiros', acadPatch.xp_olheiros, { createMissing: true });
  }
  if (acadPatch.xp_peneiras !== undefined) {
    dictSet(acadDict, 'xp_peneiras', acadPatch.xp_peneiras, { createMissing: true });
  }
}

export function updateClub(
  saveKey: string,
  teamId: string,
  patch: ClubPatch
): { backupPath: string | null; ignoredFields: string[] } {
  return writeSave(saveKey, (db) => {
    const info = readSaveInfo(db);
    const item = readDecodedItem(db, 'teams', teamId);
    if (!item) throw new NotFoundError(`Clube não encontrado: ${teamId}`);

    const v = item.variant;
    const editable: Record<string, unknown> = {
      dinheiro: patch.dinheiro,
      reputacao: patch.reputacao,
      elo: patch.elo,
      coach_confidence: patch.coach_confidence,
      nome: patch.nome,
      financeiro: patch.financeiro,
    };
    const ignoredFields = applyPatch(v, editable);
    const effectiveReputation =
      patch.reputacao ?? Number(item.plain.reputacao ?? STADIUM_SUGGESTED_REFERENCE_REPUTATION);
    if (patch.estadio !== undefined) {
      ignoredFields.push(...applyStadiumPatch(v, item.plain, patch.estadio, info.gameDate, effectiveReputation));
    }
    if (patch.reputacao !== undefined) {
      const estadio = dictGet(v, 'estadio');
      const curSuggested = estadio?.type === 'dict' ? dictGet(estadio, 'usar_sugeridos') : undefined;
      if (estadio?.type === 'dict' && curSuggested?.type === 'bool' && curSuggested.value) {
        writeSuggestedTicketPrices(estadio, effectiveReputation);
      }
    }
    if (patch.academia !== undefined) {
      applyAcademyPatch(v, patch.academia);
    }
    logIgnored('Clube', teamId, ignoredFields);

    writeEncodedItem(db, 'teams', teamId, v);
    // Sync save_info card when editing the human club (empty teamId when coach has no club in 0.6.4+)
    if (info.teamId && teamId === info.teamId) {
      if (patch.dinheiro !== undefined && !ignoredFields.includes('dinheiro')) {
        db.prepare('UPDATE save_info SET money = ? WHERE singleton = 1;').run(Math.round(patch.dinheiro));
      }
      if (patch.nome !== undefined && !ignoredFields.includes('nome')) {
        db.prepare('UPDATE save_info SET team_name = ? WHERE singleton = 1;').run(patch.nome);
      }
    }
    return { ignoredFields };
  });
}

/** `numero`, `lado`, `lesionado`, `injury_days_remaining` and `training` are handled explicitly in `updatePlayer`. */
const PLAYER_FIELDS: Array<keyof PlayerDetail> = [
  'nome', 'idade', 'nacionalidade', 'posicao', 'pe',
  'OVER', 'TAL', 'ATA', 'TEC', 'DEF', 'FIS', 'MEN', 'REF', 'POS', 'AER', 'SAI', 'fase', 'energia',
  'salario', 'valor', 'fimContrato', 'contract_start', 'contract_end', 'caracteristicas',
];

/** `pre_contrato` is handled explicitly in `updateJunior` (empty string must delete the key). */
const JUNIOR_FIELDS: Array<keyof JuniorDetail> = [
  'nome', 'idade', 'posicao', 'nacionalidade', 'pe', 'lado',
  'talento', 'potencial', 'desenvolvimento', 'isGem',
  'salario', 'valorEstimado', 'multa_rescisoria', 'momento', 'caracteristicas',
];

function pick<T extends object>(patch: Partial<T>, fields: Array<keyof T>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (patch[f] !== undefined) out[f as string] = patch[f];
  }
  return out;
}

/** Sets the contract end year keeping the original month/day (and `fimContrato` in sync). */
function setContractYear(v: GVariant, plain: Record<string, unknown>, year: number): void {
  setIfPresent(v, 'fimContrato', year);
  const currentEnd = typeof plain.contract_end === 'string' ? plain.contract_end : undefined;
  setIfPresent(v, 'contract_end', replaceYear(currentEnd, year));
}

/**
 * Shirt number as the game reads it. Since the `shirt_numbers_version` migration the game
 * uses `shirt_number`; `numero` is a legacy key that is often stale or absent.
 */
function shirtNumberOf(p: Record<string, unknown>): number {
  return Number(p.shirt_number ?? p.numero ?? 0);
}

/**
 * Writes the shirt number to `shirt_number` (creating it if absent, e.g. academy graduates)
 * and keeps legacy `numero` in sync when present, refusing numbers already used by a teammate.
 */
function applyShirtNumber(
  db: DatabaseSync,
  v: GVariant,
  plain: Record<string, unknown>,
  playerId: string,
  numero: number
): string[] {
  const row = db
    .prepare("SELECT parent FROM save_items WHERE section = 'teams/jogadores' AND item_key = ?;")
    .get(playerId) as { parent: string | null } | undefined;
  const teamId = row?.parent ?? (typeof plain.team_id === 'string' ? plain.team_id : null);
  if (teamId) {
    const clash = readTeamItems(db, 'teams/jogadores', teamId).find(
      (t) => t.itemKey !== playerId && shirtNumberOf(t.plain) === numero
    );
    if (clash) {
      throw new BadRequestError(
        `Camisa ${numero} já pertence a ${String(clash.plain.nome ?? clash.itemKey)} neste clube.`
      );
    }
  }

  dictSet(v, 'shirt_number', numero, { createMissing: true });
  if (dictHas(v, 'numero')) setIfPresent(v, 'numero', numero);
  return [];
}

/**
 * Marks a new overall as the baseline so the game does not show a spurious delta
 * and keeps `player_development.counters[10]` (`StartOverall`) synchronized.
 */
function resetOverallBaseline(v: GVariant, over: number): void {
  const rounded = Math.trunc(over);
  setIfPresent(v, 'overall_anterior', rounded);
  setIfPresent(v, 'OVER_delta', 0);
  const dev = dictGet(v, 'player_development');
  const counters = dev?.type === 'dict' ? dictGet(dev, 'counters') : undefined;
  if (counters?.type === 'packed_float64' && counters.value.length > 10) {
    counters.value[10] = rounded;
  } else if (counters?.type === 'array' && counters.items.length > 10) {
    counters.items[10] = { type: 'float', value: rounded, is64: true };
  }
}

/** Clears expired-contract lock flags when a player's contract end is moved into the future. */
function clearExpiredContractFlagsIfActive(v: GVariant, contractEnd: string | undefined, gameDate: string): void {
  if (
    !contractEnd ||
    !/^\d{4}-\d{2}-\d{2}$/.test(contractEnd) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(gameDate) ||
    contractEnd <= gameDate
  ) {
    return;
  }
  setIfPresent(v, 'contract_unavailable', false);
  setIfPresent(v, 'contract_attention', false);
  setIfPresent(v, 'contract_renewal_checked', false);
  dictDelete(v, 'contract_market_date');
}

/** Exact port of `PlayerInjuryService.AdvanceRecovery` completion + clears energy recovery block. */
function clearPlayerInjury(v: GVariant): void {
  setIfPresent(v, 'lesionado', false);
  setIfPresent(v, 'injury_days_remaining', 0);
  setIfPresent(v, 'injury_name', '');
  setIfPresent(v, 'injury_tip', '');
  dictDelete(v, 'energy_recovery_blocked_until');
}

/**
 * Keeps the club's `idols` snapshot (`PlayerIdolService.TryHonour`: `{ id, nome, posicao, lado, year }`)
 * synchronized when an idol's identity or position/side is edited in GoFoot 0.6.0+.
 */
function syncClubIdolSnapshot(
  db: DatabaseSync,
  playerId: string,
  plain: Record<string, unknown>,
  nextName: string,
  nextPos: string,
  nextSide: string
): void {
  const row = db
    .prepare("SELECT parent FROM save_items WHERE section = 'teams/jogadores' AND item_key = ?;")
    .get(playerId) as { parent: string | null } | undefined;
  const teamId = row?.parent ?? (typeof plain.team_id === 'string' ? plain.team_id : null);
  if (!teamId) return;

  const teamItem = readDecodedItem(db, 'teams', teamId);
  if (!teamItem) return;
  const idols = dictGet(teamItem.variant, 'idols');
  if (!idols || idols.type !== 'array') return;

  let changed = false;
  for (const entry of idols.items) {
    if (entry.type !== 'dict') continue;
    const idVar = dictGet(entry, 'id');
    if (idVar?.type !== 'string' || idVar.value !== playerId) continue;

    const curName = dictGet(entry, 'nome');
    if (curName?.type !== 'string' || curName.value !== nextName) {
      dictSet(entry, 'nome', nextName, { createMissing: true });
      changed = true;
    }
    const curPos = dictGet(entry, 'posicao');
    if (curPos?.type !== 'string' || curPos.value !== nextPos) {
      dictSet(entry, 'posicao', nextPos, { createMissing: true });
      changed = true;
    }
    const curSide = dictGet(entry, 'lado');
    if (curSide?.type !== 'string' || curSide.value !== nextSide) {
      dictSet(entry, 'lado', nextSide, { createMissing: true });
      changed = true;
    }
  }

  if (changed) {
    writeEncodedItem(db, 'teams', teamId, teamItem.variant);
  }
}

export function updatePlayer(
  saveKey: string,
  playerId: string,
  patch: Partial<PlayerDetail>
): { backupPath: string | null; ignoredFields: string[] } {
  return writeSave(saveKey, (db) => {
    const info = readSaveInfo(db);
    const item = readDecodedItem(db, 'teams/jogadores', playerId);
    if (!item) throw new NotFoundError(`Jogador não encontrado: ${playerId}`);

    const v = item.variant;

    // When switching between goalkeeper ("G") and outfield, swap the 4 position-specific attribute keys
    // just like GoFoot's EditorPlayerOps.SetPosition.
    const rawPrevPos = String(item.plain.posicao ?? 'M');
    const prevNormPos = normalizePosition(rawPrevPos);
    const nextNormPos = patch.posicao !== undefined ? normalizePosition(patch.posicao) : prevNormPos;
    const prevIsGk = prevNormPos === 'G';
    const nextIsGk = nextNormPos === 'G';
    if (prevIsGk !== nextIsGk) {
      const oldKeys = prevIsGk ? GOALKEEPER_ATTR_KEYS : OUTFIELD_ATTR_KEYS;
      const newKeys = nextIsGk ? GOALKEEPER_ATTR_KEYS : OUTFIELD_ATTR_KEYS;
      const fallback = Math.round(Number(patch.OVER ?? item.plain.OVER ?? 50));
      for (const k of oldKeys) {
        if (k !== 'MEN') dictDelete(v, k);
      }
      for (const k of newKeys) {
        if (!dictHas(v, k)) {
          dictSet(v, k, patch[k] ?? fallback, { createMissing: true });
        }
      }
    }

    const ignoredFields = applyPatch(v, pick(patch, PLAYER_FIELDS));
    if (patch.numero !== undefined) {
      ignoredFields.push(...applyShirtNumber(db, v, item.plain, playerId, patch.numero));
    }

    // Enforce GoFoot 0.5+ PlayerData.EnsureSide: only L/P carry `lado`; non-flank positions delete `lado`.
    const nextPe = patch.pe ?? String(item.plain.pe ?? 'D');
    const resolvedSide = resolvePlayerSide(
      nextNormPos,
      patch.lado !== undefined
        ? patch.lado
        : typeof item.plain.lado === 'string'
          ? item.plain.lado
          : undefined,
      nextPe
    );
    if (patch.posicao !== undefined || patch.lado !== undefined) {
      if (patch.posicao === undefined && rawPrevPos !== nextNormPos) {
        setIfPresent(v, 'posicao', nextNormPos);
      }
      if (isFlankPosition(nextNormPos)) {
        dictSet(v, 'lado', resolvedSide, { createMissing: true });
      } else {
        dictDelete(v, 'lado');
      }
    }

    // GoFoot 0.6.4 PlayerTrainingService: validate explicit training plan or clear stale plan on position change.
    if (patch.training !== undefined) {
      if (patch.training === '') {
        dictDelete(v, 'training');
      } else {
        if (!isValidTrainingPlan(nextNormPos, patch.training)) {
          throw new BadRequestError(`Plano de treino "${patch.training}" incompatível com a posição ${nextNormPos}.`);
        }
        dictSet(v, 'training', patch.training, { createMissing: true });
      }
    } else if (patch.posicao !== undefined && typeof item.plain.training === 'string' && item.plain.training) {
      if (prevIsGk !== nextIsGk || !isValidTrainingPlan(nextNormPos, item.plain.training)) {
        dictDelete(v, 'training');
      }
    }

    if (patch.lesionado === false || patch.injury_days_remaining === 0) {
      clearPlayerInjury(v);
    } else if (patch.injury_days_remaining !== undefined && patch.injury_days_remaining > 0) {
      dictSet(v, 'injury_days_remaining', patch.injury_days_remaining, { createMissing: true });
      dictSet(v, 'lesionado', true, { createMissing: true });
    } else if (patch.lesionado === true) {
      dictSet(v, 'lesionado', true, { createMissing: true });
    }

    // Keep fimContrato and contract_end consistent when only one of them changed.
    // Note: in GoFoot 0.4.x–0.6.x many players (e.g. academy graduates) only store contract_end without fimContrato.
    if (patch.fimContrato !== undefined && patch.contract_end === undefined) {
      setContractYear(v, item.plain, patch.fimContrato);
    } else if (patch.contract_end !== undefined && patch.fimContrato === undefined) {
      const year = yearOf(patch.contract_end);
      if (year !== null) setIfPresent(v, 'fimContrato', year);
    }
    if (dictHas(v, 'contract_end')) {
      const fimIdx = ignoredFields.indexOf('fimContrato');
      if (fimIdx !== -1) ignoredFields.splice(fimIdx, 1);
    }
    if (patch.fimContrato !== undefined || patch.contract_end !== undefined) {
      const endVar = dictGet(v, 'contract_end');
      const nextEnd = endVar?.type === 'string' ? endVar.value : undefined;
      clearExpiredContractFlagsIfActive(v, nextEnd, info.gameDate);
    }

    logIgnored('Jogador', playerId, ignoredFields);

    if (patch.OVER !== undefined) resetOverallBaseline(v, patch.OVER);

    writeEncodedItem(db, 'teams/jogadores', playerId, v);
    if (patch.nome !== undefined || patch.posicao !== undefined || patch.lado !== undefined) {
      syncClubIdolSnapshot(
        db,
        playerId,
        item.plain,
        patch.nome ?? String(item.plain.nome ?? ''),
        nextNormPos,
        resolvedSide
      );
    }
    return { ignoredFields };
  });
}

export function batchUpdatePlayers(
  saveKey: string,
  teamId: string,
  action: BatchAction,
  amount: number
): { updatedCount: number; backupPath: string | null } {
  return writeSave(saveKey, (db) => {
    const info = readSaveInfo(db);
    const rows = db
      .prepare("SELECT item_key, raw_size, codec, payload FROM save_items WHERE section = 'teams/jogadores' AND parent = ?;")
      .all(teamId) as Array<{ item_key: string; raw_size: number; codec: number; payload: Uint8Array }>;
    if (rows.length === 0 && !readDecodedItem(db, 'teams', teamId)) {
      throw new NotFoundError(`Clube não encontrado: ${teamId}`);
    }

    let updatedCount = 0;
    for (const r of rows) {
      const raw = decompressPayload(r.payload, r.codec, r.raw_size);
      const v = decodeVariant(raw);
      const plain = toPlainJS(v) as Record<string, unknown>;

      if (action === 'heal_form') {
        setIfPresent(v, 'fase', Math.min(100, Math.max(0, Math.round(amount))));
      } else if (action === 'heal_squad') {
        dictSet(v, 'energia', Math.min(100, Math.max(0, Math.round(amount))), { createMissing: true });
        clearPlayerInjury(v);
      } else if (action === 'boost_overall') {
        const clamp = (n: number) => Math.min(99, Math.max(1, Math.round(n + amount)));
        const newOver = clamp(Number(plain.OVER ?? 50));
        setIfPresent(v, 'OVER', newOver);
        resetOverallBaseline(v, newOver);
        const isGk = normalizePosition(String(plain.posicao ?? 'M')) === 'G';
        const attrKeys = isGk ? GOALKEEPER_ATTR_KEYS : OUTFIELD_ATTR_KEYS;
        for (const attr of attrKeys) {
          if (typeof plain[attr] === 'number') setIfPresent(v, attr, clamp(plain[attr] as number));
        }
        setIfPresent(v, 'TAL', Math.max(newOver, clamp(Number(plain.TAL ?? 50))));
      } else if (action === 'extend_contracts') {
        const currentYear =
          typeof plain.fimContrato === 'number'
            ? plain.fimContrato
            : typeof plain.contract_end === 'string'
              ? yearOf(plain.contract_end)
              : null;
        if (currentYear === null) continue;
        setContractYear(v, plain, currentYear + Math.round(amount));
        const endVar = dictGet(v, 'contract_end');
        const nextEnd = endVar?.type === 'string' ? endVar.value : undefined;
        clearExpiredContractFlagsIfActive(v, nextEnd, info.gameDate);
      } else {
        throw new BadRequestError(`Ação em massa desconhecida: ${String(action)}`);
      }

      writeEncodedItem(db, 'teams/jogadores', r.item_key, v);
      updatedCount++;
    }
    return { updatedCount };
  });
}

export function updateJunior(
  saveKey: string,
  juniorId: string,
  patch: Partial<JuniorDetail>
): { backupPath: string | null; ignoredFields: string[] } {
  return writeSave(saveKey, (db) => {
    const item = readDecodedItem(db, 'teams/juniores', juniorId);
    if (!item) throw new NotFoundError(`Júnior não encontrado: ${juniorId}`);

    const v = item.variant;
    const ignoredFields = applyPatch(v, pick(patch, JUNIOR_FIELDS));
    // GoFoot 0.6.4 ScoutService.HasPreContract checks HasFast("pre_contrato"), so clearing must delete the key.
    if (patch.pre_contrato !== undefined) {
      if (patch.pre_contrato === '') {
        dictDelete(v, 'pre_contrato');
      } else {
        dictSet(v, 'pre_contrato', patch.pre_contrato, { createMissing: true });
      }
    }
    logIgnored('Júnior', juniorId, ignoredFields);

    writeEncodedItem(db, 'teams/juniores', juniorId, v);
    return { ignoredFields };
  });
}

// --- Mapping of decoded save items to the editor DTOs ---

function readTeamItems(
  db: DatabaseSync,
  section: 'teams/jogadores' | 'teams/juniores',
  teamId: string
): Array<{ itemKey: string; plain: Record<string, unknown> }> {
  const rows = db
    .prepare('SELECT item_key, raw_size, codec, payload FROM save_items WHERE section = ? AND parent = ? ORDER BY ord;')
    .all(section, teamId) as Array<{ item_key: string; raw_size: number; codec: number; payload: Uint8Array }>;
  return rows.map((r) => ({
    itemKey: r.item_key,
    plain: toPlainJS(decodeVariant(decompressPayload(r.payload, r.codec, r.raw_size))) as Record<string, unknown>,
  }));
}

function mapTraits(value: unknown): PlayerTrait[] {
  if (!Array.isArray(value)) return [];
  return (value as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id ?? ''),
    nivel: Number(c.nivel ?? 1),
  }));
}

function mapPlayer(p: Record<string, unknown>, itemKey: string, teamId: string, seasonYear: number): PlayerDetail {
  const contractEnd = String(p.contract_end ?? '');
  const rawPos = String(p.posicao ?? 'M');
  const posicao = normalizePosition(rawPos);
  const pe = String(p.pe ?? 'D');
  const lado = resolvePlayerSide(rawPos, typeof p.lado === 'string' ? p.lado : undefined, pe);
  return {
    id: String(p.id ?? itemKey),
    team_id: String(p.team_id ?? teamId),
    nome: String(p.nome ?? ''),
    idade: Number(p.idade ?? 20),
    nacionalidade: String(p.nacionalidade ?? 'br'),
    posicao,
    lado,
    pe,
    numero: shirtNumberOf(p),
    OVER: Number(p.OVER ?? 50),
    TAL: Number(p.TAL ?? 50),
    ATA: Number(p.ATA ?? 50),
    TEC: Number(p.TEC ?? 50),
    DEF: Number(p.DEF ?? 50),
    FIS: Number(p.FIS ?? 50),
    MEN: Number(p.MEN ?? 50),
    REF: Number(p.REF ?? 50),
    POS: Number(p.POS ?? 50),
    AER: Number(p.AER ?? 50),
    SAI: Number(p.SAI ?? 50),
    fase: Number(p.fase ?? 50),
    energia: Number(p.energia ?? 100),
    lesionado: Boolean(p.lesionado ?? false),
    injury_name: String(p.injury_name ?? ''),
    injury_days_remaining: Number(p.injury_days_remaining ?? 0),
    salario: Number(p.salario ?? 0),
    valor: Number(p.valor ?? 0),
    fimContrato: Number(p.fimContrato ?? yearOf(contractEnd) ?? seasonYear),
    contract_start: String(p.contract_start ?? ''),
    contract_end: contractEnd,
    contract_unavailable: Boolean(p.contract_unavailable ?? false),
    training: typeof p.training === 'string' ? p.training : '',
    caracteristicas: mapTraits(p.caracteristicas),
  };
}

function mapJunior(j: Record<string, unknown>, itemKey: string, teamId: string): JuniorDetail {
  return {
    id: String(j.id ?? itemKey),
    team_id: String(j.team_id ?? teamId),
    nome: String(j.nome ?? ''),
    idade: Number(j.idade ?? 16),
    posicao: String(j.posicao ?? 'M'),
    nacionalidade: String(j.nacionalidade ?? 'br'),
    pe: String(j.pe ?? 'D'),
    lado: String(j.lado ?? 'D'),
    talento: Number(j.talento ?? 50),
    potencial: Number(j.potencial ?? 50),
    desenvolvimento: Number(j.desenvolvimento ?? 50),
    isGem: Boolean(j.isGem ?? false),
    salario: Number(j.salario ?? 0),
    valorEstimado: Number(j.valorEstimado ?? 0),
    multa_rescisoria: Number(j.multa_rescisoria ?? 0),
    momento: Number(j.momento ?? 0),
    pre_contrato: typeof j.pre_contrato === 'string' ? j.pre_contrato : '',
    caracteristicas: mapTraits(j.caracteristicas),
  };
}
