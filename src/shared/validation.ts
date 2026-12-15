import {
  ALL_TRAINING_PRESET_IDS,
  POSITIONS,
  FEET,
  SIDES,
  INVESTMENT_STRATEGIES,
  formatCustomTrainingPlan,
  isCustomTrainingPlan,
  isValidTrainingPlan,
  parseCustomTrainingIndices,
} from '../core/constants.js';
import { STADIUM_MAX_LEVEL, STADIUM_MAX_PRICE_EUR, STADIUM_SLOT_IDS } from '../core/stadium.js';
import type { BatchAction, ClubPatch, ClubStadiumSlot, JuniorDetail, PlayerDetail, PlayerTrait } from '../core/types.js';
import { BadRequestError } from './errors.js';
import { yearOf } from '../core/dates.js';

/**
 * Backend validation of edit payloads. Every rule checks type and range and
 * returns the normalized value; unknown keys are rejected so nothing unexpected
 * is ever written into the save.
 */

export class ValidationError extends BadRequestError {}

type Rule = (value: unknown, path: string) => unknown;

function fail(path: string, message: string): never {
  throw new ValidationError(`Campo "${path}" inválido: ${message}.`);
}

function int(min: number, max: number): Rule {
  return (v, path) => {
    if (typeof v !== 'number' || !Number.isInteger(v)) fail(path, 'esperado número inteiro');
    if (v < min || v > max) fail(path, `deve estar entre ${min} e ${max}`);
    return v;
  };
}

function num(min: number, max: number): Rule {
  return (v, path) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'esperado número');
    if (v < min || v > max) fail(path, `deve estar entre ${min} e ${max}`);
    return v;
  };
}

function str(minLen: number, maxLen: number, pattern?: RegExp, patternHint?: string): Rule {
  return (v, path) => {
    if (typeof v !== 'string') fail(path, 'esperado texto');
    const s = v.trim();
    if (s.length < minLen || s.length > maxLen) fail(path, `tamanho deve estar entre ${minLen} e ${maxLen}`);
    if (pattern && !pattern.test(s)) fail(path, patternHint ?? 'formato inválido');
    return s;
  };
}

function oneOf(values: readonly string[]): Rule {
  return (v, path) => {
    if (typeof v !== 'string' || !values.includes(v)) fail(path, `valores aceitos: ${values.join(', ')}`);
    return v;
  };
}

const bool: Rule = (v, path) => {
  if (typeof v !== 'boolean') fail(path, 'esperado verdadeiro/falso');
  return v;
};

const traits: Rule = (v, path) => {
  if (!Array.isArray(v)) fail(path, 'esperada lista');
  if (v.length > 30) fail(path, 'no máximo 30 características');
  const seen = new Set<string>();
  return v.map((item, i): PlayerTrait => {
    const p = `${path}[${i}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(p, 'esperado objeto');
    const obj = item as Record<string, unknown>;
    const id = str(1, 16)(obj.id, `${p}.id`) as string;
    if (seen.has(id)) fail(p, `característica duplicada "${id}"`);
    seen.add(id);
    const nivel = int(1, 3)(obj.nivel, `${p}.nivel`) as number;
    return { id, nivel };
  });
};

function object(shape: Record<string, Rule>): Rule {
  return (v, path) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail(path || 'corpo', 'esperado objeto');
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
      const rule = shape[key];
      const keyPath = path ? `${path}.${key}` : key;
      if (!rule) fail(keyPath, 'campo não editável');
      if (value === undefined) continue;
      out[key] = rule(value, keyPath);
    }
    return out;
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_HINT = 'formato esperado AAAA-MM-DD';
const MONEY_MAX = 1e15;

const positionCodes = POSITIONS.map((p) => p.code);
const footCodes = FEET.map((f) => f.code);
const sideCodes = SIDES.map((s) => s.code);
const playerSideCodes = [...sideCodes, ''];
const attribute = int(1, 99);
const money = int(0, MONEY_MAX);

const stadiumSlots: Rule = (v, path) => {
  if (!Array.isArray(v)) fail(path, 'esperada lista');
  if (v.length !== STADIUM_SLOT_IDS.length) {
    fail(path, `esperados exatamente ${STADIUM_SLOT_IDS.length} setores`);
  }
  const seen = new Set<string>();
  return v.map((item, i): ClubStadiumSlot => {
    const p = `${path}[${i}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(p, 'esperado objeto');
    const obj = item as Record<string, unknown>;
    const id = oneOf(STADIUM_SLOT_IDS)(obj.id, `${p}.id`) as string;
    if (seen.has(id)) fail(p, `setor duplicado "${id}"`);
    seen.add(id);
    const level = int(0, STADIUM_MAX_LEVEL)(obj.level, `${p}.level`) as number;
    return { id, level };
  });
};

const trainingPlan: Rule = (v, path) => {
  if (typeof v !== 'string') fail(path, 'esperado texto');
  const trimmed = v.trim();
  if (trimmed === '') return '';
  if (isCustomTrainingPlan(trimmed)) {
    const indices = parseCustomTrainingIndices(trimmed);
    if (!indices) fail(path, 'treino personalizado deve conter de 1 a 3 atributos únicos (0–4)');
    return formatCustomTrainingPlan(indices);
  }
  if (!ALL_TRAINING_PRESET_IDS.has(trimmed)) {
    fail(path, `plano de treino desconhecido "${trimmed}"`);
  }
  return trimmed;
};

const playerRules = object({
  nome: str(1, 80),
  idade: int(14, 50),
  nacionalidade: str(2, 8),
  posicao: oneOf(positionCodes),
  lado: oneOf(playerSideCodes),
  pe: oneOf(footCodes),
  numero: int(1, 99),
  OVER: attribute,
  TAL: attribute,
  ATA: attribute,
  TEC: attribute,
  DEF: attribute,
  FIS: attribute,
  MEN: attribute,
  REF: attribute,
  POS: attribute,
  AER: attribute,
  SAI: attribute,
  fase: int(0, 100),
  energia: int(0, 100),
  lesionado: bool,
  injury_days_remaining: int(0, 1000),
  salario: money,
  valor: money,
  fimContrato: int(2000, 2100),
  contract_start: str(10, 10, DATE, DATE_HINT),
  contract_end: str(10, 10, DATE, DATE_HINT),
  training: trainingPlan,
  caracteristicas: traits,
});

const juniorRules = object({
  nome: str(1, 80),
  idade: int(14, 18),
  posicao: oneOf(positionCodes),
  nacionalidade: str(2, 8),
  pe: oneOf(footCodes),
  lado: oneOf(sideCodes),
  talento: int(35, 99),
  potencial: int(35, 99),
  desenvolvimento: int(0, 100),
  isGem: bool,
  salario: money,
  valorEstimado: money,
  multa_rescisoria: money,
  momento: int(-3, 3),
  pre_contrato: str(0, 80),
  caracteristicas: traits,
});

const ticketPrice = int(0, STADIUM_MAX_PRICE_EUR);

const clubRules = object({
  nome: str(1, 80),
  dinheiro: int(-MONEY_MAX, MONEY_MAX),
  reputacao: num(0, 100),
  elo: num(0, 1000),
  coach_confidence: num(0, 100),
  financeiro: object({
    ingressos: int(-MONEY_MAX, MONEY_MAX),
    vendas_jogadores: int(-MONEY_MAX, MONEY_MAX),
    premios: int(-MONEY_MAX, MONEY_MAX),
    patrocinio: int(-MONEY_MAX, MONEY_MAX),
    cotas_tv: int(-MONEY_MAX, MONEY_MAX),
    multas_outros: int(-MONEY_MAX, MONEY_MAX),
    rendimentos: int(-MONEY_MAX, MONEY_MAX),
    investimento_estrategia: oneOf(INVESTMENT_STRATEGIES),
    compras_jogadores: int(-MONEY_MAX, MONEY_MAX),
    estadio_custos: int(-MONEY_MAX, MONEY_MAX),
    salarios_pagos: int(-MONEY_MAX, MONEY_MAX),
    juros_pagos: int(-MONEY_MAX, MONEY_MAX),
    multa_rescisao: int(-MONEY_MAX, MONEY_MAX),
    diversos: int(-MONEY_MAX, MONEY_MAX),
    emprestimo_valor: money,
  }),
  estadio: object({
    nome: str(1, 80),
    capacidade: int(0, 500_000),
    em_obras: bool,
    usar_sugeridos: bool,
    preco_geral: ticketPrice,
    preco_arquibancada: ticketPrice,
    preco_cadeira: ticketPrice,
    preco_camarote: ticketPrice,
    geral: int(0, 500_000),
    arquibancada: int(0, 500_000),
    cadeira: int(0, 500_000),
    camarote: int(0, 500_000),
    slots: stadiumSlots,
    gramado: object({
      nivel: int(1, 4),
      desgaste: num(0, 1),
      padrao: int(0, 5),
    }),
  }),
  academia: object({
    xp_estrutura: int(0, 100_000),
    xp_olheiros: int(0, 100_000),
    xp_peneiras: int(0, 100_000),
  }),
});

export function validatePlayerPatch(body: unknown): Partial<PlayerDetail> {
  const patch = playerRules(body, '') as Partial<PlayerDetail>;
  if (patch.fimContrato !== undefined && patch.contract_end !== undefined) {
    if (yearOf(patch.contract_end) !== patch.fimContrato) {
      fail('contract_end', `o ano deve ser igual a fimContrato (${patch.fimContrato})`);
    }
  }
  if (patch.posicao !== undefined && patch.training !== undefined) {
    if (!isValidTrainingPlan(patch.posicao, patch.training)) {
      fail('training', `plano "${patch.training}" incompatível com a posição ${patch.posicao}`);
    }
  }
  return patch;
}

export function validateJuniorPatch(body: unknown): Partial<JuniorDetail> {
  return juniorRules(body, '') as Partial<JuniorDetail>;
}

export function validateClubPatch(body: unknown): ClubPatch {
  return clubRules(body, '') as ClubPatch;
}

const BATCH_LIMITS: Record<BatchAction, [number, number]> = {
  heal_form: [0, 100],
  heal_squad: [0, 100],
  boost_overall: [-20, 20],
  extend_contracts: [1, 10],
};

export function validateBatchRequest(body: unknown): { action: BatchAction; amount: number } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('corpo', 'esperado objeto');
  const { action, amount } = body as Record<string, unknown>;
  if (typeof action !== 'string' || !(action in BATCH_LIMITS)) {
    fail('action', `valores aceitos: ${Object.keys(BATCH_LIMITS).join(', ')}`);
  }
  const [min, max] = BATCH_LIMITS[action as BatchAction];
  return { action: action as BatchAction, amount: int(min, max)(amount, 'amount') as number };
}
