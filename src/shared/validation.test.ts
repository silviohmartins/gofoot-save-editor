import { describe, expect, it } from 'vitest';
import {
  ValidationError,
  validateBatchRequest,
  validateClubPatch,
  validateJuniorPatch,
  validatePlayerPatch,
} from './validation.js';

describe('validatePlayerPatch', () => {
  it('accepts valid partial patches including goalkeeper attributes', () => {
    expect(validatePlayerPatch({ nome: '  Fulano  ', OVER: 80 })).toEqual({ nome: 'Fulano', OVER: 80 });
    expect(validatePlayerPatch({ REF: 88, POS: 85, AER: 82, SAI: 80, MEN: 84 })).toEqual({
      REF: 88,
      POS: 85,
      AER: 82,
      SAI: 80,
      MEN: 84,
    });
    expect(validatePlayerPatch({ caracteristicas: [{ id: 'Fin', nivel: 3 }] })).toEqual({
      caracteristicas: [{ id: 'Fin', nivel: 3 }],
    });
    expect(validatePlayerPatch({ lado: '', energia: 100, lesionado: false, injury_days_remaining: 0 })).toEqual({
      lado: '',
      energia: 100,
      lesionado: false,
      injury_days_remaining: 0,
    });
    expect(validatePlayerPatch({ training: '' })).toEqual({ training: '' });
    expect(validatePlayerPatch({ posicao: 'M', training: 'm_maestro' })).toEqual({
      posicao: 'M',
      training: 'm_maestro',
    });
    expect(validatePlayerPatch({ training: 'custom:4,0,2' })).toEqual({ training: 'custom:0,2,4' });
  });

  it.each([
    ['out of range attribute', { OVER: 150 }],
    ['out of range GK attribute', { REF: 100 }],
    ['empty number', { idade: '' }],
    ['non-integer', { numero: 7.5 }],
    ['unknown field', { foo: 1 }],
    ['read-only field', { id: 'x' }],
    ['invalid position', { posicao: 'XX' }],
    ['invalid date', { contract_end: '31/12/2030' }],
    ['trait level', { caracteristicas: [{ id: 'Fin', nivel: 7 }] }],
    ['duplicated trait', { caracteristicas: [{ id: 'Fin', nivel: 1 }, { id: 'Fin', nivel: 2 }] }],
    ['inconsistent contract year', { fimContrato: 2030, contract_end: '2031-01-01' }],
    ['unknown training preset', { training: 'unknown_preset' }],
    ['custom training with too many attrs', { training: 'custom:0,1,2,3' }],
    ['custom training with duplicate attr', { training: 'custom:1,1' }],
    ['custom training with out-of-range attr', { training: 'custom:5' }],
    ['training preset incompatible with position', { posicao: 'G', training: 'ca_killer' }],
    ['non-object body', [1, 2]],
  ])('rejects %s', (_name, body) => {
    expect(() => validatePlayerPatch(body)).toThrow(ValidationError);
  });
});

describe('validateJuniorPatch', () => {
  it('accepts gem flag, potential, pre_contrato, and valid academy ranges', () => {
    expect(
      validateJuniorPatch({ isGem: true, idade: 16, talento: 90, potencial: 99, momento: 3, pre_contrato: '' })
    ).toEqual({
      isGem: true,
      idade: 16,
      talento: 90,
      potencial: 99,
      momento: 3,
      pre_contrato: '',
    });
    expect(validateJuniorPatch({ pre_contrato: 'team_buyer' })).toEqual({ pre_contrato: 'team_buyer' });
  });

  it.each([
    ['wrong bool type', { isGem: 'sim' }],
    ['age above 18', { idade: 19 }],
    ['age below 14', { idade: 13 }],
    ['talent below 35', { talento: 20 }],
    ['potential above 99', { potencial: 100 }],
    ['momentum out of range', { momento: 4 }],
  ])('rejects %s', (_name, body) => {
    expect(() => validateJuniorPatch(body)).toThrow(ValidationError);
  });
});

describe('validateClubPatch', () => {
  it('validates nested groups including stadium slots, pitch, and academy', () => {
    const slots = [
      { id: 'nw', level: 5 },
      { id: 'n1', level: 5 },
      { id: 'n2', level: 5 },
      { id: 'ne', level: 5 },
      { id: 'e', level: 5 },
      { id: 'se', level: 5 },
      { id: 's2', level: 5 },
      { id: 's1', level: 5 },
      { id: 'sw', level: 5 },
      { id: 'w', level: 5 },
    ];
    expect(
      validateClubPatch({
        elo: 950,
        financeiro: { diversos: -10 },
        estadio: {
          capacidade: 40000,
          usar_sugeridos: false,
          preco_geral: 25,
          slots,
          gramado: { nivel: 4, desgaste: 0, padrao: 2 },
        },
        academia: { xp_estrutura: 950, xp_olheiros: 560, xp_peneiras: 280 },
      })
    ).toEqual({
      elo: 950,
      financeiro: { diversos: -10 },
      estadio: {
        capacidade: 40000,
        usar_sugeridos: false,
        preco_geral: 25,
        slots,
        gramado: { nivel: 4, desgaste: 0, padrao: 2 },
      },
      academia: { xp_estrutura: 950, xp_olheiros: 560, xp_peneiras: 280 },
    });
  });

  it('rejects unknown nested fields, invalid strategies, and out-of-range game limits', () => {
    expect(() => validateClubPatch({ financeiro: { hack: 1 } })).toThrow(/financeiro\.hack/);
    expect(() => validateClubPatch({ financeiro: { investimento_estrategia: 'Louca' } })).toThrow(ValidationError);
    expect(() => validateClubPatch({ reputacao: 101 })).toThrow(ValidationError);
    expect(() => validateClubPatch({ elo: 1001 })).toThrow(ValidationError);
    expect(() => validateClubPatch({ estadio: { preco_camarote: 10001 } })).toThrow(ValidationError);
    expect(() => validateClubPatch({ estadio: { slots: [{ id: 'nw', level: 1 }] } })).toThrow(ValidationError);
    expect(() => validateClubPatch({ estadio: { gramado: { nivel: 5 } } })).toThrow(ValidationError);
    expect(() => validateClubPatch({ academia: { xp_estrutura: -1 } })).toThrow(ValidationError);
  });
});

describe('validateBatchRequest', () => {
  it('accepts known actions within limits', () => {
    expect(validateBatchRequest({ action: 'boost_overall', amount: 3 })).toEqual({ action: 'boost_overall', amount: 3 });
    expect(validateBatchRequest({ action: 'heal_squad', amount: 100 })).toEqual({ action: 'heal_squad', amount: 100 });
  });

  it('rejects unknown actions and out of range amounts', () => {
    expect(() => validateBatchRequest({ action: 'drop_all', amount: 1 })).toThrow(/action/);
    expect(() => validateBatchRequest({ action: 'extend_contracts', amount: 50 })).toThrow(/amount/);
  });
});
