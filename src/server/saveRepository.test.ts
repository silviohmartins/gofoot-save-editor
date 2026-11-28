import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeVariant, fromPlainJS } from '../core/godotVariant.js';
import { BadRequestError, toDomainError } from '../shared/errors.js';
import { clearExternalRegistry, isAllowedRevealPath } from './fileRegistry.js';
import {
  batchUpdatePlayers,
  computeXxHash3Signed,
  exportSaveToPath,
  getClubData,
  getSaveOverview,
  listLocalSaves,
  registerExternalSave,
  updateClub,
  updatePlayer,
} from './saveRepository.js';
import { STADIUM_SLOTS, calculateSlotSeats } from '../core/stadium.js';

const EXPECTED_APP_ID = 1195791190;
const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gofoot-repo-test-'));
  tempDirs.push(dir);
  return dir;
}

function createSyntheticSave(filePath: string): void {
  const db = new DatabaseSync(filePath);
  try {
    db.exec(`
      PRAGMA application_id = ${EXPECTED_APP_ID};
      PRAGMA user_version = 1;
      PRAGMA journal_mode = WAL;
      CREATE TABLE save_info (
        singleton INTEGER PRIMARY KEY,
        save_id TEXT,
        save_name TEXT,
        save_version INTEGER,
        database_id TEXT,
        coach_name TEXT,
        team_name TEXT,
        team_id TEXT,
        country_id TEXT,
        badge_file TEXT,
        division_name TEXT,
        current_round INTEGER,
        team_position INTEGER,
        total_teams INTEGER,
        money INTEGER,
        currency TEXT,
        game_date TEXT,
        created_at TEXT,
        last_played TEXT
      );
      CREATE TABLE save_items (
        section TEXT NOT NULL,
        item_key TEXT NOT NULL,
        parent TEXT,
        ord INTEGER NOT NULL DEFAULT 0,
        hash INTEGER NOT NULL,
        raw_size INTEGER NOT NULL,
        codec INTEGER NOT NULL,
        payload BLOB NOT NULL,
        PRIMARY KEY (section, item_key)
      );
    `);

    db.prepare(
      `INSERT INTO save_info VALUES (1, 's1', 'Carreira Teste', 1, 'db1', 'Técnico', 'Clube Teste', 't1', 'br', '', 'Série A', 1, 1, 20, 500000, 'EUR', '2026-01-15', '2026-01-01', '2026-01-15');`
    ).run();

    const insertItem = db.prepare(
      'INSERT INTO save_items (section, item_key, parent, ord, hash, raw_size, codec, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
    );
    const put = (section: string, key: string, parent: string | null, ord: number, value: unknown) => {
      const raw = encodeVariant(fromPlainJS(value));
      insertItem.run(section, key, parent, ord, computeXxHash3Signed(raw), raw.length, 0, raw);
    };

    // SaveSnapshot.ShapeKey ("\0", ord = -1) metadata row must be ignored by getSaveOverview
    put('teams', '\0', null, -1, []);

    put('teams', 't1', null, 0, {
      id: 't1',
      nome: 'Clube Teste',
      country_id: 'br',
      estado: 'SP',
      dinheiro: 500000,
      reputacao: 72.5,
      elo: 750,
      coach_confidence: 80,
      estadio: {
        nome: 'Arena Teste',
        capacidade: 30000,
        layout_version: 2,
        em_obras: false,
        usar_sugeridos: true,
        preco_geral: 2,
        preco_arquibancada: 10,
        preco_cadeira: 15,
        preco_camarote: 30,
        geral: 1600,
        arquibancada: 21300,
        cadeira: 5680,
        camarote: 1420,
        obras: [],
        slots: STADIUM_SLOTS.map((s, idx) => ({
          id: s.id,
          color: '#aeb8c2',
          level: 3,
          ...calculateSlotSeats(idx, 3),
        })),
      },
    });

    // Goalkeeper without ATA/TEC/DEF/FIS and without fimContrato (academy graduate style)
    put('teams/jogadores', 'gk1', 't1', 0, {
      id: 'gk1',
      team_id: 't1',
      nome: 'Goleiro Base',
      idade: 19,
      nacionalidade: 'br',
      posicao: 'G',
      pe: 'D',
      shirt_number: 1,
      OVER: 70,
      TAL: 80,
      REF: 72,
      POS: 70,
      AER: 68,
      SAI: 66,
      MEN: 74,
      fase: 50,
      salario: 5000,
      valor: 500000,
      contract_start: '2026-01-01',
      contract_end: '2028-04-15',
    });

    // Outfield player with both fimContrato and contract_end
    put('teams/jogadores', 'st1', 't1', 1, {
      id: 'st1',
      team_id: 't1',
      nome: 'Atacante Titular',
      idade: 24,
      nacionalidade: 'br',
      posicao: 'CA',
      pe: 'D',
      shirt_number: 9,
      OVER: 78,
      TAL: 82,
      ATA: 82,
      TEC: 75,
      DEF: 40,
      FIS: 78,
      MEN: 76,
      fase: 60,
      salario: 12000,
      valor: 2000000,
      fimContrato: 2027,
      contract_start: '2025-01-01',
      contract_end: '2027-12-31',
    });
  } finally {
    db.close();
  }
}

afterEach(() => {
  clearExternalRegistry();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('saveRepository external saves and desktop helpers', () => {
  it('rejects non-.gfsqlite files and invalid SQLite files', () => {
    const dir = createTempDir();
    const txtFile = path.join(dir, 'not-a-save.txt');
    fs.writeFileSync(txtFile, 'hello');
    expect(() => registerExternalSave(txtFile)).toThrow(BadRequestError);

    const fakeSave = path.join(dir, 'fake.gfsqlite');
    const db = new DatabaseSync(fakeSave);
    db.exec('CREATE TABLE t (x INT);');
    db.close();
    expect(() => registerExternalSave(fakeSave)).toThrow(BadRequestError);
  });

  it('registers an external save, edits in-place with automatic backup, and exports safely', () => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'external_career.gfsqlite');
    createSyntheticSave(savePath);

    const entry = registerExternalSave(savePath);
    expect(entry.id).toMatch(/^external:[a-f0-9]{16}$/);
    expect(entry.source).toBe('external');
    expect(entry.info.saveName).toBe('Carreira Teste');

    const listed = listLocalSaves();
    expect(listed.saves.some((s) => s.id === entry.id)).toBe(true);

    const overview = getSaveOverview(entry.id);
    expect(overview.clubs).toHaveLength(1);
    expect(overview.clubs[0].dinheiro).toBe(500000);

    // First write creates automatic backup in _editor_backups
    const res1 = updateClub(entry.id, 't1', { dinheiro: 1_500_000 });
    expect(res1.backupPath).toBeTruthy();
    expect(fs.existsSync(res1.backupPath!)).toBe(true);
    expect(path.basename(path.dirname(res1.backupPath!))).toBe('_editor_backups');
    expect(isAllowedRevealPath(res1.backupPath!)).toBe(true);

    // Second write in the same session reuses session guard (no duplicate backup)
    const res2 = updateClub(entry.id, 't1', { dinheiro: 2_500_000 });
    expect(res2.backupPath).toBeNull();
    expect(getClubData(entry.id, 't1').club.dinheiro).toBe(2_500_000);

    // Export blocks overwriting the open save itself
    expect(() => exportSaveToPath(entry.id, savePath)).toThrow(BadRequestError);

    // Export creates a new file and also supports overwriting an existing export target
    const exportPath = path.join(dir, 'exported_career.gfsqlite');
    const exp1 = exportSaveToPath(entry.id, exportPath);
    expect(exp1.savedPath).toBe(exportPath);
    expect(fs.existsSync(exportPath)).toBe(true);
    expect(isAllowedRevealPath(exportPath)).toBe(true);

    const exp2 = exportSaveToPath(entry.id, exportPath);
    expect(exp2.savedPath).toBe(exportPath);

    const exportedEntry = registerExternalSave(exportPath);
    expect(getClubData(exportedEntry.id, 't1').club.dinheiro).toBe(2_500_000);
  });

  it('maps SQLite busy errors to SQLITE_BUSY domain errors', () => {
    const busyErr = Object.assign(new Error('SQLITE_BUSY: database is locked'), { errcode: 5 });
    const mapped = toDomainError(busyErr);
    expect(mapped.code).toBe('SQLITE_BUSY');
    expect(mapped.message).toContain('GoFoot');
  });

  it('handles GoFoot 0.4.4 stadium slots, pitch, academy, GK attributes, and contract_end-only players', () => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'v044_career.gfsqlite');
    createSyntheticSave(savePath);
    const entry = registerExternalSave(savePath);

    // ShapeKey ("\0") row is excluded
    const overview = getSaveOverview(entry.id);
    expect(overview.clubs.map((c) => c.id)).toEqual(['t1']);

    // Initial read derives fimContrato from contract_end for academy graduate GK and reads GK attrs
    const initial = getClubData(entry.id, 't1');
    const gk = initial.players.find((p) => p.id === 'gk1')!;
    expect(gk.REF).toBe(72);
    expect(gk.POS).toBe(70);
    expect(gk.AER).toBe(68);
    expect(gk.SAI).toBe(66);
    expect(gk.fimContrato).toBe(2028);

    // Edit GK attributes + contract year (without fimContrato key in DB -> no false ignoredFields)
    const gkRes = updatePlayer(entry.id, 'gk1', {
      REF: 90,
      POS: 88,
      fimContrato: 2030,
      contract_end: '2030-04-15',
    });
    expect(gkRes.ignoredFields).toEqual([]);

    // Batch boost_overall boosts GK's REF/POS/AER/SAI/MEN and outfield's ATA/TEC/DEF/FIS/MEN
    const boostRes = batchUpdatePlayers(entry.id, 't1', 'boost_overall', 3);
    expect(boostRes.updatedCount).toBe(2);

    // Batch extend_contracts extends BOTH players (including GK without fimContrato)
    const extRes = batchUpdatePlayers(entry.id, 't1', 'extend_contracts', 2);
    expect(extRes.updatedCount).toBe(2);

    const afterPlayers = getClubData(entry.id, 't1').players;
    const gkAfter = afterPlayers.find((p) => p.id === 'gk1')!;
    const stAfter = afterPlayers.find((p) => p.id === 'st1')!;
    expect(gkAfter.REF).toBe(93);
    expect(gkAfter.POS).toBe(91);
    expect(gkAfter.AER).toBe(71);
    expect(gkAfter.SAI).toBe(69);
    expect(gkAfter.MEN).toBe(77);
    expect(gkAfter.contract_end).toBe('2032-04-15');
    expect(gkAfter.fimContrato).toBe(2032);
    expect(stAfter.ATA).toBe(85);
    expect(stAfter.contract_end).toBe('2029-12-31');
    expect(stAfter.fimContrato).toBe(2029);

    // Edit stadium sectors to level 5 (120,000), custom ticket price (auto-disables usar_sugeridos),
    // create gramado & academia blocks
    const clubRes = updateClub(entry.id, 't1', {
      estadio: {
        preco_geral: 20,
        slots: STADIUM_SLOTS.map((s) => ({ id: s.id, level: 5 })),
        gramado: { nivel: 4, desgaste: 0, padrao: 3 },
      },
      academia: { xp_estrutura: 950, xp_olheiros: 560, xp_peneiras: 280 },
    });
    expect(clubRes.ignoredFields).toEqual([]);

    const clubAfter = getClubData(entry.id, 't1').club;
    expect(clubAfter.estadio.capacidade).toBe(120000);
    expect(clubAfter.estadio.geral).toBe(1600);
    expect(clubAfter.estadio.slots.every((s) => s.level === 5)).toBe(true);
    expect(clubAfter.estadio.preco_geral).toBe(20);
    expect(clubAfter.estadio.usar_sugeridos).toBe(false);
    expect(clubAfter.estadio.gramado).toEqual({ nivel: 4, desgaste: 0, padrao: 3 });
    expect(clubAfter.academia).toEqual({ xp_estrutura: 950, xp_olheiros: 560, xp_peneiras: 280 });
  });
});
