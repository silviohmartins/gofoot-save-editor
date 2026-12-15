import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { decodeVariant, encodeVariant, fromPlainJS, toPlainJS } from '../core/godotVariant.js';
import { BadRequestError, OnlineSaveBlockedError, toDomainError } from '../shared/errors.js';
import { clearExternalRegistry, isAllowedRevealPath, registerExternalPathInMap } from './fileRegistry.js';
import {
  assertOfflineSave,
  batchUpdatePlayers,
  computeXxHash3Signed,
  createManualBackup,
  detectOnlineSave,
  exportSaveToPath,
  getClubData,
  getDefaultSavesDir,
  getPreferredCurrency,
  getSaveOverview,
  listLocalSaves,
  registerExternalSave,
  updateClub,
  updateJunior,
  updatePlayer,
} from './saveRepository.js';
import { STADIUM_SLOTS, calculateSlotSeats, calculateSuggestedTicketPrices } from '../core/stadium.js';

const EXPECTED_APP_ID = 1195791190;
const tempDirs: string[] = [];
const originalAppData = process.env.APPDATA;

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gofoot-repo-test-'));
  tempDirs.push(dir);
  return dir;
}

interface SyntheticSaveOptions {
  saveId?: string;
  includeSaveSections?: boolean;
}

function createSyntheticSave(filePath: string, options: SyntheticSaveOptions = {}): void {
  const { saveId = 's1', includeSaveSections = true } = options;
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
      ${
        includeSaveSections
          ? `CREATE TABLE save_sections (
        name TEXT PRIMARY KEY,
        ord INTEGER NOT NULL,
        kind INTEGER NOT NULL
      );`
          : ''
      }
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
      `INSERT INTO save_info VALUES (1, ?, 'Carreira Teste', 1, 'db1', 'Técnico', 'Clube Teste', 't1', 'br', '', 'Série A', 1, 1, 20, 500000, 'EUR', '2026-01-15', '2026-01-01', '2026-01-15');`
    ).run(saveId);

    if (includeSaveSections) {
      const insertSection = db.prepare('INSERT INTO save_sections (name, ord, kind) VALUES (?, ?, ?);');
      insertSection.run('teams', 0, 1);
      insertSection.run('teams/jogadores', 1, 1);
    }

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

function injectOnlineSection(
  filePath: string,
  sectionName: string,
  where: 'sections' | 'items' | 'both' = 'both'
): void {
  const db = new DatabaseSync(filePath);
  try {
    if (where === 'sections' || where === 'both') {
      db.prepare('INSERT OR REPLACE INTO save_sections (name, ord, kind) VALUES (?, ?, ?);').run(sectionName, 99, 0);
    }
    if (where === 'items' || where === 'both') {
      const raw = encodeVariant(fromPlainJS({}));
      db.prepare(
        'INSERT OR REPLACE INTO save_items (section, item_key, parent, ord, hash, raw_size, codec, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
      ).run(sectionName, '', null, 0, computeXxHash3Signed(raw), raw.length, 0, raw);
    }
  } finally {
    db.close();
  }
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function expectOnlineBlocked(fn: () => unknown): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(OnlineSaveBlockedError);
  expect(toDomainError(caught).code).toBe('ONLINE_SAVE_BLOCKED');
}

afterEach(() => {
  if (originalAppData === undefined) {
    delete process.env.APPDATA;
  } else {
    process.env.APPDATA = originalAppData;
  }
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

  it('handles GoFoot 0.5.0 sided positions, missing shirt_number, pitch wear decay, injuries, dev counters, and expired contracts', () => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'v050_career.gfsqlite');
    createSyntheticSave(savePath);

    // Enrich synthetic save with GoFoot 0.5.0 structures
    const db = new DatabaseSync(savePath);
    try {
      const insertItem = db.prepare(
        'INSERT OR REPLACE INTO save_items (section, item_key, parent, ord, hash, raw_size, codec, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
      );
      const put = (section: string, key: string, parent: string | null, ord: number, value: unknown) => {
        const raw = encodeVariant(fromPlainJS(value));
        insertItem.run(section, key, parent, ord, computeXxHash3Signed(raw), raw.length, 0, raw);
      };

      put('salary_system', '', null, 0, 'monthly');
      put('human_team_ids', '', null, 0, ['t1', 't2']);

      // Second human club with decayed pitch wear + rain games
      put('teams', 't2', null, 1, {
        id: 't2',
        nome: 'Clube B',
        country_id: 'br',
        estado: 'RJ',
        dinheiro: 100000,
        reputacao: 75,
        elo: 600,
        coach_confidence: 80,
        estadio: {
          nome: 'Estádio B',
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
          gramado: {
            nivel: 4,
            desgaste: 0.5,
            desgaste_data: '2026-01-05', // 10 days before game_date 2026-01-15
            chuva_jogos: 2,
          },
        },
      });

      // Player with sided position "LE", no shirt_number/numero, injured, expired contract, and PackedFloat64Array development counters
      const leDict = fromPlainJS({
        id: 'le1',
        team_id: 't1',
        nome: 'Lateral Base',
        idade: 18,
        nacionalidade: 'br',
        posicao: 'LE',
        lado: 'E',
        pe: 'E',
        OVER: 65,
        TAL: 85,
        ATA: 62,
        TEC: 66,
        DEF: 68,
        FIS: 70,
        MEN: 60,
        fase: 55,
        energia: 40,
        lesionado: true,
        injury_name: 'Entorse no tornozelo',
        injury_tip: 'Descanse',
        injury_days_remaining: 14,
        energy_recovery_blocked_until: '2026-01-20',
        salario: 2000,
        valor: 300000,
        contract_start: '2024-01-01',
        contract_end: '2026-01-10',
        contract_unavailable: true,
        contract_attention: true,
        contract_renewal_checked: true,
        contract_market_date: '2026-01-16',
        overall_anterior: 65,
        OVER_delta: 0,
      });
      if (leDict.type === 'dict') {
        leDict.entries.push({
          key: { type: 'string', value: 'player_development' },
          value: {
            type: 'dict',
            flags: 0,
            sharedFlag: false,
            entries: [
              { key: { type: 'string', value: 'version' }, value: { type: 'int', value: 1, is64: false } },
              {
                key: { type: 'string', value: 'counters' },
                value: {
                  type: 'packed_float64',
                  value: [0, 0, 0, 0, 0, 0, 0, 0, 0, 2026, 65, 0, 0, 0, 0],
                },
              },
            ],
          },
        });
      }
      const rawLe = encodeVariant(leDict);
      insertItem.run('teams/jogadores', 'le1', 't1', 2, computeXxHash3Signed(rawLe), rawLe.length, 0, rawLe);

      // Junior without `momento` key
      put('teams/juniores', 'j1', 't1', 0, {
        id: 'j1',
        team_id: 't1',
        nome: 'Promessa Base',
        idade: 16,
        posicao: 'P',
        nacionalidade: 'br',
        pe: 'D',
        lado: 'E',
        talento: 85,
        potencial: 90,
        desenvolvimento: 50,
        isGem: false,
        salario: 1000,
        valorEstimado: 500000,
        multa_rescisoria: 2000000,
      });
    } finally {
      db.close();
    }

    const entry = registerExternalSave(savePath);
    const overview = getSaveOverview(entry.id);
    expect(overview.salarySystem).toBe('monthly');
    expect(overview.clubs.filter((c) => c.isHumanTeam).map((c) => c.id)).toEqual(['t1', 't2']);

    // Decayed pitch wear is calculated against game_date (10 days at level 4 recovery 0.03/day)
    const club2Before = getClubData(entry.id, 't2').club;
    expect(club2Before.estadio.gramado.desgaste).toBeCloseTo(0.5 * Math.exp(-0.03 * 10), 5);

    const readPlainItem = (section: string, key: string): Record<string, unknown> => {
      const checkDb = new DatabaseSync(savePath, { readOnly: true });
      try {
        const row = checkDb
          .prepare('SELECT codec, payload FROM save_items WHERE section = ? AND item_key = ?;')
          .get(section, key) as { codec: number; payload: Uint8Array };
        const raw = row.codec === 1 ? new Uint8Array(zlib.brotliDecompressSync(row.payload)) : new Uint8Array(row.payload);
        return toPlainJS(decodeVariant(raw)) as Record<string, unknown>;
      } finally {
        checkDb.close();
      }
    };

    // Zeroing wear updates desgaste_data and clears chuva_jogos
    updateClub(entry.id, 't2', { estadio: { gramado: { desgaste: 0 } } });
    const plainTeam = readPlainItem('teams', 't2') as {
      estadio: { gramado: Record<string, unknown> };
    };
    expect(plainTeam.estadio.gramado.desgaste).toBe(0);
    expect(plainTeam.estadio.gramado.desgaste_data).toBe('2026-01-15');
    expect(plainTeam.estadio.gramado.chuva_jogos).toBeUndefined();

    // Sided position "LE" is normalized to L + side E on read
    const leBefore = getClubData(entry.id, 't1').players.find((p) => p.id === 'le1')!;
    expect(leBefore.posicao).toBe('L');
    expect(leBefore.lado).toBe('E');
    expect(leBefore.numero).toBe(0);
    expect(leBefore.lesionado).toBe(true);
    expect(leBefore.contract_unavailable).toBe(true);

    // Update: assign shirt_number (created), change position L->Z (deletes lado), bump OVER (syncs counters[10]),
    // heal injury, and extend expired contract (clears contract_unavailable/attention/renewal_checked/market_date)
    const updRes = updatePlayer(entry.id, 'le1', {
      numero: 22,
      posicao: 'Z',
      lado: '',
      OVER: 82,
      energia: 100,
      lesionado: false,
      injury_days_remaining: 0,
      fimContrato: 2029,
      contract_end: '2029-01-10',
    });
    expect(updRes.ignoredFields).toEqual([]);

    const rawLe = readPlainItem('teams/jogadores', 'le1');
    expect(rawLe.shirt_number).toBe(22);
    expect(rawLe.posicao).toBe('Z');
    expect(rawLe.lado).toBeUndefined();
    expect(rawLe.lesionado).toBe(false);
    expect(rawLe.injury_days_remaining).toBe(0);
    expect(rawLe.injury_name).toBe('');
    expect(rawLe.energy_recovery_blocked_until).toBeUndefined();
    expect(rawLe.contract_unavailable).toBe(false);
    expect(rawLe.contract_attention).toBe(false);
    expect(rawLe.contract_renewal_checked).toBe(false);
    expect(rawLe.contract_market_date).toBeUndefined();
    expect((rawLe.player_development as { counters: number[] }).counters[10]).toBe(82);

    // Switching back from Z (no lado) to P creates lado properly
    const flankRes = updatePlayer(entry.id, 'le1', { posicao: 'P', lado: 'D' });
    expect(flankRes.ignoredFields).toEqual([]);
    const leFlank = getClubData(entry.id, 't1').players.find((p) => p.id === 'le1')!;
    expect(leFlank.posicao).toBe('P');
    expect(leFlank.lado).toBe('D');

    // Batch heal_squad restores energy and clears injuries for entire club
    const healRes = batchUpdatePlayers(entry.id, 't1', 'heal_squad', 100);
    expect(healRes.updatedCount).toBe(3);

    // Junior momento creation works even when key was absent
    const jrRes = updateJunior(entry.id, 'j1', { momento: 3 });
    expect(jrRes.ignoredFields).toEqual([]);
    expect(getClubData(entry.id, 't1').juniors.find((j) => j.id === 'j1')!.momento).toBe(3);
  });

  it('handles GoFoot 0.6.0 reputation-scaled suggested ticket prices and club idols sync', () => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'v060_career.gfsqlite');
    createSyntheticSave(savePath);

    // Add GoFoot 0.6.0 club idols snapshot on team t1
    const db = new DatabaseSync(savePath);
    try {
      const row = db
        .prepare("SELECT payload FROM save_items WHERE section = 'teams' AND item_key = 't1';")
        .get() as { payload: Uint8Array };
      const teamPlain = toPlainJS(decodeVariant(new Uint8Array(row.payload))) as Record<string, unknown>;
      teamPlain.idols = [
        { id: 'st1', nome: 'Atacante Titular', posicao: 'CA', lado: '', year: 2026 },
        { id: 'retired1', nome: 'Lenda Antiga', posicao: 'M', lado: '', year: 2020 },
      ];
      const raw = encodeVariant(fromPlainJS(teamPlain));
      db.prepare(
        "UPDATE save_items SET hash = ?, raw_size = ?, codec = 0, payload = ? WHERE section = 'teams' AND item_key = 't1';"
      ).run(computeXxHash3Signed(raw), raw.length, raw);
    } finally {
      db.close();
    }

    const entry = registerExternalSave(savePath);

    const readPlainItem = (section: string, key: string): Record<string, unknown> => {
      const checkDb = new DatabaseSync(savePath, { readOnly: true });
      try {
        const row = checkDb
          .prepare('SELECT codec, payload FROM save_items WHERE section = ? AND item_key = ?;')
          .get(section, key) as { codec: number; payload: Uint8Array };
        const raw =
          row.codec === 1 ? new Uint8Array(zlib.brotliDecompressSync(row.payload)) : new Uint8Array(row.payload);
        return toPlainJS(decodeVariant(raw)) as Record<string, unknown>;
      } finally {
        checkDb.close();
      }
    };

    // On read, usar_sugeridos=true returns effective prices scaled by reputacao (72.5), not stale stored [2,10,15,30]
    const initial = getClubData(entry.id, 't1').club;
    expect(initial.estadio.usar_sugeridos).toBe(true);
    expect({
      preco_geral: initial.estadio.preco_geral,
      preco_arquibancada: initial.estadio.preco_arquibancada,
      preco_cadeira: initial.estadio.preco_cadeira,
      preco_camarote: initial.estadio.preco_camarote,
    }).toEqual(calculateSuggestedTicketPrices(72.5));

    // Updating reputacao while usar_sugeridos=true syncs stored preco_* in the save
    updateClub(entry.id, 't1', { reputacao: 90 });
    const expectedAt90 = calculateSuggestedTicketPrices(90);
    const rawAfterRep = readPlainItem('teams', 't1') as { estadio: Record<string, unknown> };
    expect(rawAfterRep.estadio.usar_sugeridos).toBe(true);
    expect(rawAfterRep.estadio.preco_geral).toBe(expectedAt90.preco_geral);
    expect(rawAfterRep.estadio.preco_arquibancada).toBe(expectedAt90.preco_arquibancada);
    expect(rawAfterRep.estadio.preco_cadeira).toBe(expectedAt90.preco_cadeira);
    expect(rawAfterRep.estadio.preco_camarote).toBe(expectedAt90.preco_camarote);

    // Custom price disables usar_sugeridos, then re-enabling writes reputation-scaled prices
    updateClub(entry.id, 't1', { estadio: { preco_geral: 25 } });
    expect(getClubData(entry.id, 't1').club.estadio.usar_sugeridos).toBe(false);
    expect(getClubData(entry.id, 't1').club.estadio.preco_geral).toBe(25);

    updateClub(entry.id, 't1', { estadio: { usar_sugeridos: true } });
    const rawReenabled = readPlainItem('teams', 't1') as { estadio: Record<string, unknown> };
    expect(rawReenabled.estadio.usar_sugeridos).toBe(true);
    expect(rawReenabled.estadio.preco_geral).toBe(expectedAt90.preco_geral);
    expect(rawReenabled.estadio.preco_camarote).toBe(expectedAt90.preco_camarote);

    // Renaming and changing position/side of a club idol updates team.idols snapshot while preserving other idols
    updatePlayer(entry.id, 'st1', { nome: 'Ídolo Renomeado', posicao: 'P', lado: 'E' });
    const rawTeam = readPlainItem('teams', 't1') as { idols: Array<Record<string, unknown>> };
    expect(rawTeam.idols).toEqual([
      { id: 'st1', nome: 'Ídolo Renomeado', posicao: 'P', lado: 'E', year: 2026 },
      { id: 'retired1', nome: 'Lenda Antiga', posicao: 'M', lado: '', year: 2020 },
    ]);
  });

  it('handles GoFoot 0.6.4 engine_arcade, player training plans, junior pre_contrato, unemployed saves, and preferences sections', () => {
    const appData = createTempDir();
    process.env.APPDATA = appData;
    const savesDir = getDefaultSavesDir();
    fs.mkdirSync(savesDir, { recursive: true });

    // Preferences parser must stop at [editor] section and not leak editor currency into [options]
    const prefsPath = path.join(path.dirname(savesDir), 'preferences.cfg');
    fs.writeFileSync(
      prefsPath,
      ['[options]', 'host_carousel=true', '', '[editor]', 'currency="EUR"'].join('\n'),
      'utf8'
    );
    expect(getPreferredCurrency()).toBe('BRL');
    fs.writeFileSync(
      prefsPath,
      ['[options]', 'currency="EUR"', 'host_carousel=false', '', '[editor]', 'currency="BRL"'].join('\n'),
      'utf8'
    );
    expect(getPreferredCurrency()).toBe('EUR');

    const savePath = path.join(savesDir, 'v064_career.gfsqlite');
    createSyntheticSave(savePath, { saveId: 'v064_1' });

    const db = new DatabaseSync(savePath);
    try {
      const insertSection = db.prepare('INSERT OR REPLACE INTO save_sections (name, ord, kind) VALUES (?, ?, ?);');
      const insertItem = db.prepare(
        'INSERT OR REPLACE INTO save_items (section, item_key, parent, ord, hash, raw_size, codec, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
      );
      const put = (section: string, key: string, parent: string | null, ord: number, value: unknown) => {
        const raw = encodeVariant(fromPlainJS(value));
        insertItem.run(section, key, parent, ord, computeXxHash3Signed(raw), raw.length, 0, raw);
      };

      // Enable Arcade engine mode (GoFoot 0.6.4 EngineMode.Key)
      insertSection.run('engine_arcade', 20, 0);
      put('engine_arcade', '', null, 0, true);

      // Junior with pre_contrato signed by another club
      put('teams/juniores', 'jr_pre', 't1', 0, {
        id: 'jr_pre',
        team_id: 't1',
        nome: 'Jovem Pré-Contrato',
        idade: 18,
        posicao: 'M',
        nacionalidade: 'br',
        pe: 'D',
        lado: 'D',
        talento: 88,
        potencial: 92,
        desenvolvimento: 75,
        isGem: false,
        salario: 1500,
        valorEstimado: 800000,
        multa_rescisoria: 3000000,
        pre_contrato: 't_buyer',
      });
    } finally {
      db.close();
    }

    const readPlainItem = (section: string, key: string): Record<string, unknown> => {
      const checkDb = new DatabaseSync(savePath, { readOnly: true });
      try {
        const row = checkDb
          .prepare('SELECT codec, payload FROM save_items WHERE section = ? AND item_key = ?;')
          .get(section, key) as { codec: number; payload: Uint8Array };
        const raw =
          row.codec === 1 ? new Uint8Array(zlib.brotliDecompressSync(row.payload)) : new Uint8Array(row.payload);
        return toPlainJS(decodeVariant(raw)) as Record<string, unknown>;
      } finally {
        checkDb.close();
      }
    };

    const saveKey = 'local:v064_career.gfsqlite';
    const overview = getSaveOverview(saveKey);
    expect(overview.engineMode).toBe('arcade');

    // Training defaults to '' when absent
    const initialData = getClubData(saveKey, 't1');
    expect(initialData.players.find((p) => p.id === 'st1')?.training).toBe('');
    expect(initialData.juniors.find((j) => j.id === 'jr_pre')?.pre_contrato).toBe('t_buyer');

    // Setting a valid preset writes `training`; incompatible preset is rejected
    expect(() => updatePlayer(saveKey, 'st1', { training: 'g_wall' })).toThrow(BadRequestError);
    expect(updatePlayer(saveKey, 'st1', { training: 'ca_killer' }).ignoredFields).toEqual([]);
    expect(readPlainItem('teams/jogadores', 'st1').training).toBe('ca_killer');
    expect(getClubData(saveKey, 't1').players.find((p) => p.id === 'st1')?.training).toBe('ca_killer');

    // Changing position clears an incompatible preset automatically
    updatePlayer(saveKey, 'st1', { posicao: 'M' });
    expect(readPlainItem('teams/jogadores', 'st1').training).toBeUndefined();

    // Custom outfield plan survives outfield->outfield position change, but clears on outfield->GK switch
    updatePlayer(saveKey, 'st1', { training: 'custom:0,1' });
    expect(readPlainItem('teams/jogadores', 'st1').training).toBe('custom:0,1');
    updatePlayer(saveKey, 'st1', { posicao: 'P', lado: 'D' });
    expect(readPlainItem('teams/jogadores', 'st1').training).toBe('custom:0,1');
    updatePlayer(saveKey, 'st1', { posicao: 'G' });
    expect(readPlainItem('teams/jogadores', 'st1').training).toBeUndefined();

    // Setting training to '' removes the key (matching PlayerTrainingService.TrySet)
    updatePlayer(saveKey, 'gk1', { training: 'g_sweeper' });
    expect(readPlainItem('teams/jogadores', 'gk1').training).toBe('g_sweeper');
    updatePlayer(saveKey, 'gk1', { training: '' });
    expect(readPlainItem('teams/jogadores', 'gk1').training).toBeUndefined();

    // Clearing junior pre_contrato must DELETE the key (ScoutService.HasPreContract checks HasFast)
    expect(updateJunior(saveKey, 'jr_pre', { pre_contrato: '' }).ignoredFields).toEqual([]);
    expect('pre_contrato' in readPlainItem('teams/juniores', 'jr_pre')).toBe(false);
    expect(getClubData(saveKey, 't1').juniors.find((j) => j.id === 'jr_pre')?.pre_contrato).toBe('');

    // Unemployed coach save (GoFoot 0.6.4): empty team_id/team_name in save_info
    const freeCoachPath = path.join(savesDir, 'free_coach.gfsqlite');
    createSyntheticSave(freeCoachPath, { saveId: 'free_1' });
    const fcDb = new DatabaseSync(freeCoachPath);
    try {
      fcDb
        .prepare("UPDATE save_info SET team_id = '', team_name = '', division_name = '', team_position = 0, total_teams = 0, money = 0 WHERE singleton = 1;")
        .run();
    } finally {
      fcDb.close();
    }
    const freeOverview = getSaveOverview('local:free_coach.gfsqlite');
    expect(freeOverview.info.teamId).toBe('');
    expect(freeOverview.engineMode).toBe('realistic');
    expect(freeOverview.clubs).toHaveLength(1);
    expect(freeOverview.clubs[0].isHumanTeam).toBe(false);
    // Editing a club when unemployed must not overwrite save_info money/team_name
    updateClub('local:free_coach.gfsqlite', 't1', { dinheiro: 9_000_000, nome: 'Outro Nome' });
    const freeAfter = getSaveOverview('local:free_coach.gfsqlite');
    expect(freeAfter.info.money).toBe(0);
    expect(freeAfter.info.teamName).toBe('');
  });
});

describe('saveRepository online/multiplayer save blocking', () => {
  it('allows offline hotseat saves with multiple human_team_ids and human_coach_ids', () => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'hotseat_offline.gfsqlite');
    createSyntheticSave(savePath, { saveId: 'hotseat_1' });

    const db = new DatabaseSync(savePath);
    try {
      const insertSection = db.prepare('INSERT OR REPLACE INTO save_sections (name, ord, kind) VALUES (?, ?, ?);');
      const insertItem = db.prepare(
        'INSERT OR REPLACE INTO save_items (section, item_key, parent, ord, hash, raw_size, codec, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
      );
      const put = (section: string, ord: number, value: unknown) => {
        insertSection.run(section, ord, 0);
        const raw = encodeVariant(fromPlainJS(value));
        insertItem.run(section, '', null, 0, computeXxHash3Signed(raw), raw.length, 0, raw);
      };
      put('human_team_ids', 10, ['t1', 't2']);
      put('human_coach_ids', 11, ['coach_1', 'coach_2']);
      // Ensure LIKE 'online\_%' does not treat '_' as a wildcard matching arbitrary characters
      put('onlinex_unrelated', 12, true);
      expect(detectOnlineSave(db)).toBe(false);
    } finally {
      db.close();
    }

    const entry = registerExternalSave(savePath);
    expect(entry.blockedReason).toBeUndefined();
    expect(getSaveOverview(entry.id).clubs).toHaveLength(1);
    expect(getClubData(entry.id, 't1').club.dinheiro).toBe(500000);
    expect(updateClub(entry.id, 't1', { dinheiro: 900_000 }).backupPath).toBeTruthy();
    const manualBackup = createManualBackup(entry.id);
    expect(fs.existsSync(manualBackup)).toBe(true);
    const exported = exportSaveToPath(entry.id, path.join(dir, 'hotseat_export.gfsqlite'));
    expect(fs.existsSync(exported.savedPath)).toBe(true);
  });

  it.each([
    { label: 'online_accounts only in save_sections', section: 'online_accounts', where: 'sections' as const },
    { label: 'online_accounts only in save_items', section: 'online_accounts', where: 'items' as const },
    { label: 'online_room_rules in both tables', section: 'online_room_rules', where: 'both' as const },
    { label: 'online_auctions in save_sections', section: 'online_auctions', where: 'sections' as const },
  ])('blocks all read/write/export/backup/register operations when $label', ({ section, where }) => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'online_career.gfsqlite');
    createSyntheticSave(savePath, { saveId: 'online_1' });

    // Add a junior so updateJunior targets a real record
    const setupDb = new DatabaseSync(savePath);
    try {
      const rawJr = encodeVariant(fromPlainJS({ id: 'j1', team_id: 't1', nome: 'Base', idade: 16, talento: 70 }));
      setupDb
        .prepare(
          'INSERT INTO save_items (section, item_key, parent, ord, hash, raw_size, codec, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?);'
        )
        .run('teams/juniores', 'j1', 't1', 0, computeXxHash3Signed(rawJr), rawJr.length, 0, rawJr);
    } finally {
      setupDb.close();
    }

    injectOnlineSection(savePath, section, where);

    expectOnlineBlocked(() => registerExternalSave(savePath));

    // Simulate direct IPC / already-known saveKey bypassing registerExternalSave
    const directKey = registerExternalPathInMap(savePath);
    const hashBefore = sha256File(savePath);
    const backupDir = path.join(dir, '_editor_backups');
    const exportDest = path.join(dir, 'should_not_exist.gfsqlite');

    expectOnlineBlocked(() => getSaveOverview(directKey));
    expectOnlineBlocked(() => getClubData(directKey, 't1'));
    expectOnlineBlocked(() => updateClub(directKey, 't1', { dinheiro: 9_999_999 }));
    expectOnlineBlocked(() => updatePlayer(directKey, 'st1', { OVER: 99 }));
    expectOnlineBlocked(() => batchUpdatePlayers(directKey, 't1', 'boost_overall', 5));
    expectOnlineBlocked(() => updateJunior(directKey, 'j1', { talento: 99 }));
    expectOnlineBlocked(() => exportSaveToPath(directKey, exportDest));
    expectOnlineBlocked(() => createManualBackup(directKey));

    expect(fs.existsSync(backupDir)).toBe(false);
    expect(fs.existsSync(exportDest)).toBe(false);
    expect(sha256File(savePath)).toBe(hashBefore);
  });

  it('lists local and registered external online saves with blockedReason="online"', () => {
    const appData = createTempDir();
    process.env.APPDATA = appData;
    const savesDir = getDefaultSavesDir();
    fs.mkdirSync(savesDir, { recursive: true });

    const localOfflinePath = path.join(savesDir, 'offline_local.gfsqlite');
    createSyntheticSave(localOfflinePath, { saveId: 'local_off' });

    const localOnlinePath = path.join(savesDir, 'online_local.gfsqlite');
    createSyntheticSave(localOnlinePath, { saveId: 'local_on' });
    injectOnlineSection(localOnlinePath, 'online_accounts', 'sections');

    const externalDir = createTempDir();
    const externalOnlinePath = path.join(externalDir, 'online_ext.gfsqlite');
    createSyntheticSave(externalOnlinePath, { saveId: 'ext_on' });
    injectOnlineSection(externalOnlinePath, 'online_room_code', 'items');
    const externalKey = registerExternalPathInMap(externalOnlinePath);

    const listed = listLocalSaves();
    const byId = new Map(listed.saves.map((s) => [s.id, s]));

    expect(byId.get('local:offline_local.gfsqlite')?.blockedReason).toBeUndefined();
    expect(byId.get('local:online_local.gfsqlite')?.blockedReason).toBe('online');
    expect(byId.get(externalKey)?.blockedReason).toBe('online');

    expectOnlineBlocked(() => getSaveOverview('local:online_local.gfsqlite'));
  });

  it('blocks saves listed in multiplayer_saves.cfg even without online_* tables', () => {
    const appData = createTempDir();
    process.env.APPDATA = appData;
    const savesDir = getDefaultSavesDir();
    fs.mkdirSync(savesDir, { recursive: true });

    const indexedOnlinePath = path.join(savesDir, 'indexed_online.gfsqlite');
    createSyntheticSave(indexedOnlinePath, { saveId: 'mp_quoted_id' });

    const indexedUnquotedPath = path.join(savesDir, 'indexed_unquoted.gfsqlite');
    createSyntheticSave(indexedUnquotedPath, { saveId: 'mp_plain_id' });

    // Also match by filename stem (GoFoot SaveStorage marks Path.GetFileNameWithoutExtension)
    const indexedByFileStemPath = path.join(savesDir, 'mp_file_stem.gfsqlite');
    createSyntheticSave(indexedByFileStemPath, { saveId: 'different_internal_id' });

    const offlinePath = path.join(savesDir, 'normal_offline.gfsqlite');
    createSyntheticSave(offlinePath, { saveId: 'offline_id' });

    const cfgPath = path.join(path.dirname(savesDir), 'multiplayer_saves.cfg');
    fs.writeFileSync(
      cfgPath,
      [
        '; Godot ConfigFile',
        '[other]',
        '"offline_id"=true',
        '',
        '[saves]',
        '"mp_quoted_id"=true',
        'mp_plain_id={ "host": true }',
        'mp_file_stem=true',
      ].join('\n'),
      'utf8'
    );

    expectOnlineBlocked(() => registerExternalSave(indexedOnlinePath));
    expectOnlineBlocked(() => getSaveOverview('local:indexed_online.gfsqlite'));
    expectOnlineBlocked(() => updateClub('local:indexed_online.gfsqlite', 't1', { dinheiro: 1 }));
    expectOnlineBlocked(() => registerExternalSave(indexedUnquotedPath));
    expectOnlineBlocked(() => getSaveOverview('local:indexed_unquoted.gfsqlite'));
    expectOnlineBlocked(() => registerExternalSave(indexedByFileStemPath));
    expectOnlineBlocked(() => getSaveOverview('local:mp_file_stem.gfsqlite'));

    // Offline save in [other] section must remain allowed
    expect(registerExternalSave(offlinePath).blockedReason).toBeUndefined();
    expect(getSaveOverview('local:normal_offline.gfsqlite').clubs).toHaveLength(1);

    const listed = listLocalSaves();
    const byId = new Map(listed.saves.map((s) => [s.id, s]));
    expect(byId.get('local:indexed_online.gfsqlite')?.blockedReason).toBe('online');
    expect(byId.get('local:indexed_unquoted.gfsqlite')?.blockedReason).toBe('online');
    expect(byId.get('local:mp_file_stem.gfsqlite')?.blockedReason).toBe('online');
    expect(byId.get('local:normal_offline.gfsqlite')?.blockedReason).toBeUndefined();
  });

  it('tolerates saves missing the save_sections table', () => {
    const dir = createTempDir();
    const savePath = path.join(dir, 'legacy_no_sections.gfsqlite');
    createSyntheticSave(savePath, { saveId: 'legacy_1', includeSaveSections: false });

    const db = new DatabaseSync(savePath, { readOnly: true });
    try {
      expect(detectOnlineSave(db)).toBe(false);
      expect(() => assertOfflineSave(db)).not.toThrow();
    } finally {
      db.close();
    }

    const entry = registerExternalSave(savePath);
    expect(getSaveOverview(entry.id).clubs).toHaveLength(1);

    // Even without save_sections, an online_* entry in save_items still triggers detection
    injectOnlineSection(savePath, 'online_accounts', 'items');
    const db2 = new DatabaseSync(savePath, { readOnly: true });
    try {
      expect(detectOnlineSave(db2)).toBe(true);
      expectOnlineBlocked(() => assertOfflineSave(db2));
    } finally {
      db2.close();
    }
  });
});
