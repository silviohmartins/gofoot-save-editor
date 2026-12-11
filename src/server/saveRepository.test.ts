import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { decodeVariant, encodeVariant, fromPlainJS, toPlainJS } from '../core/godotVariant.js';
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
  updateJunior,
  updatePlayer,
} from './saveRepository.js';
import { STADIUM_SLOTS, calculateSlotSeats, calculateSuggestedTicketPrices } from '../core/stadium.js';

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
});
