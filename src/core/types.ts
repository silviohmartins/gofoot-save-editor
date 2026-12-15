export interface SaveInfo {
  saveId: string;
  saveName: string;
  saveVersion: number;
  databaseId: string;
  coachName: string;
  teamName: string;
  teamId: string;
  countryId: string;
  badgeFile: string;
  divisionName: string;
  currentRound: number;
  teamPosition: number;
  totalTeams: number;
  money: number;
  currency: string;
  gameDate: string;
  createdAt: string;
  lastPlayed: string;
}

export interface LocalSaveEntry {
  id: string;
  fileName: string;
  source: 'local' | 'external';
  sizeBytes: number;
  lastModified: string;
  info: SaveInfo;
  blockedReason?: 'online';
}

export interface ClubSummary {
  id: string;
  nome: string;
  countryId: string;
  estado: string;
  corPrimaria: string;
  corSecundaria: string;
  dinheiro: number;
  reputacao: number;
  elo: number;
  playerCount: number;
  juniorCount: number;
  isHumanTeam: boolean;
}

export interface ClubFinances {
  ingressos: number;
  vendas_jogadores: number;
  premios: number;
  patrocinio: number;
  cotas_tv: number;
  multas_outros: number;
  rendimentos: number;
  investimento_estrategia: string;
  compras_jogadores: number;
  estadio_custos: number;
  salarios_pagos: number;
  juros_pagos: number;
  multa_rescisao: number;
  diversos: number;
  emprestimo_valor: number;
}

export interface ClubStadiumSlot {
  id: string;
  level: number;
}

export interface ClubPitch {
  nivel: number;
  desgaste: number;
  padrao?: number;
}

export interface ClubStadium {
  nome: string;
  capacidade: number;
  layout_version: number;
  em_obras: boolean;
  usar_sugeridos: boolean;
  preco_geral: number;
  preco_arquibancada: number;
  preco_cadeira: number;
  preco_camarote: number;
  geral: number;
  arquibancada: number;
  cadeira: number;
  camarote: number;
  slots: ClubStadiumSlot[];
  activeWorkSlots: number[];
  gramado: ClubPitch;
}

export interface ClubAcademy {
  xp_estrutura: number;
  xp_olheiros: number;
  xp_peneiras: number;
}

export interface ClubDetail {
  id: string;
  nome: string;
  country_id: string;
  estado: string;
  corPrimaria: string;
  corSecundaria: string;
  dinheiro: number;
  reputacao: number;
  elo: number;
  coach_confidence: number;
  fan_support_state: string;
  board_support_state: string;
  financeiro: ClubFinances;
  estadio: ClubStadium;
  academia: ClubAcademy;
}

export type ClubStadiumPatch = Partial<Omit<ClubStadium, 'layout_version' | 'activeWorkSlots' | 'slots' | 'gramado'>> & {
  slots?: ClubStadiumSlot[];
  gramado?: Partial<ClubPitch>;
};

/** Partial club update: nested groups are partial as well (only changed fields are sent). */
export type ClubPatch = Partial<Omit<ClubDetail, 'financeiro' | 'estadio' | 'academia'>> & {
  financeiro?: Partial<ClubFinances>;
  estadio?: ClubStadiumPatch;
  academia?: Partial<ClubAcademy>;
};

export type SalarySystem = 'weekly' | 'monthly';

export type EngineMode = 'arcade' | 'realistic';

export type BatchAction = 'heal_form' | 'heal_squad' | 'boost_overall' | 'extend_contracts';

export interface UpdateResult {
  ok: boolean;
  backupPath: string | null;
  /** Fields sent by the client that do not exist in the save and were therefore not written. */
  ignoredFields: string[];
}

export interface PlayerTrait {
  id: string;
  nivel: number;
}

export interface PlayerDetail {
  id: string;
  team_id: string;
  nome: string;
  idade: number;
  nacionalidade: string;
  posicao: string;
  lado: string;
  pe: string;
  numero: number;
  OVER: number;
  TAL: number;
  ATA: number;
  TEC: number;
  DEF: number;
  FIS: number;
  MEN: number;
  REF: number;
  POS: number;
  AER: number;
  SAI: number;
  fase: number;
  energia: number;
  lesionado: boolean;
  injury_name: string;
  injury_days_remaining: number;
  salario: number;
  valor: number;
  fimContrato: number;
  contract_start: string;
  contract_end: string;
  contract_unavailable: boolean;
  training: string;
  caracteristicas: PlayerTrait[];
}

export interface JuniorDetail {
  id: string;
  team_id: string;
  nome: string;
  idade: number;
  posicao: string;
  nacionalidade: string;
  pe: string;
  lado: string;
  talento: number;
  potencial: number;
  desenvolvimento: number;
  isGem: boolean;
  salario: number;
  valorEstimado: number;
  multa_rescisoria: number;
  momento: number;
  pre_contrato: string;
  caracteristicas: PlayerTrait[];
}
