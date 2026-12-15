# GoFoot Save Editor

Editor desktop (Electron + React + TypeScript) para arquivos de save (`.gfsqlite`) do jogo **GoFoot** (*Godot 4.7 / .NET*), validado com **GoFoot 0.6.4 (Acesso Antecipado)**, com núcleo de serialização e checksum `XxHash3` 100% em TypeScript puro.

## Funcionalidades

- **Detecção automática e Abertura Direta:** encontra automaticamente os saves em `%APPDATA%\Godot\app_userdata\BrasfootRevival\saves`, permite abrir ou arrastar qualquer `.gfsqlite` para edição *in-place* (sem limite de tamanho ou cópias temporárias), e suporta associação de arquivo `.gfsqlite` / duplo clique no Windows Explorer.
- **Atalhos Nativos:** botão para abrir a pasta de saves no Explorer e atalho *"Mostrar na pasta"* ao criar backups ou exportar saves.
- **Exportação Segura:** exporta snapshots consistentes via `VACUUM INTO` diretamente para o destino escolhido em diálogo nativo, incluindo alterações pendentes no `-wal`.
- **Seletor de Clubes & Modo de Motor:** abre no clube do jogador (destacando todos os clubes humanos em carreiras hotseat offline via `human_team_ids` e suportando saves de técnico sem clube do GoFoot 0.6.4+), exibe o motor da partida (`Arcade` / `Realista` via `engine_arcade`) e permite editar qualquer clube presente no save.
- **Clube, Estádio, Gramado & Academia:** caixa do clube (com atalhos `+1M` a `+500M`), reputação, Elo (`0–1000`), confiança do técnico, estratégia de investimento, estádio (`layout_version = 2` com edição dos 10 setores nível `0–5`, preços de ingressos e toggle de sugeridos proporcionais à reputação conforme GoFoot 0.6+), gramado (nível `1–4`, desgaste efetivo com recuperação exponencial via `desgaste_data` e padrão), academia (`Estrutura`, `Olheiros` e `Peneiras`, níveis `1–5`) e balanço financeiro da temporada.
- **Elenco (Jogadores):** busca, filtro por posição (suportando posições lateralizadas `LE`/`LD`/`PE`/`PD` do 0.5+), ordenação, ações em massa (*Fase 100%*, *Curar & Energia*, *+3 Elenco*, *+2 Anos Contrato*) e edição completa de `OVER` (sincronizando `overall_anterior` e `player_development`), `TAL`, atributos de linha (`ATA`, `TEC`, `DEF`, `FIS`, `MEN`) e de goleiro (`REF`, `POS`, `AER`, `SAI`, `MEN`), fase, energia, cura de lesões, idade, posição/lado (`PlayerData.EnsureSide`), pé, camisa (criando `shirt_number` em recém-promovidos da base), **treinamento individual** (`training` do GoFoot 0.6.4+ com presets por posição e foco personalizado de 1–3 atributos, limpando planos incompatíveis ao trocar de posição), salário (indicando período semanal ou mensal conforme `salary_system` do save), valor de mercado, contrato (reativando contratos expirados), características (níveis 1–3) e sincronização automática do snapshot em `team.idols` (GoFoot 0.6+).
- **Base (Juniores):** edição de talento (`35–99`), potencial (`35–99`), desenvolvimento (`0–100`), flag **Joia da Base (`isGem`)**, idade (`14–18`), salário, valor estimado, multa rescisória, visualização/cancelamento de **pré-contrato** (`pre_contrato` do GoFoot 0.6.4+) e características.
- **Conversão automática de moeda (`R$` / `€`):** lê a preferência em `preferences.cfg` e aplica a mesma taxa fixa do jogo (`1 EUR = 6 BRL`), armazenando sempre em `EUR` no `.gfsqlite`.
- **Backup automático e proteção contra perda de edição:** cria cópia de segurança em `_editor_backups/` ao lado do save antes da primeira gravação (saves locais e externos), recusa salvar quando o save está bloqueado pelo jogo (`SQLITE_BUSY`) e confirma antes de fechar com alterações pendentes.

## Modo Online

Saves de carreiras **Online/Multiplayer** são bloqueados pelo GoFoot Save Editor (leitura, edição, backup e exportação) para manter o jogo justo e evitar vantagem indevida para o host ou qualquer jogador da sala. Carreiras **hotseat offline** com vários técnicos humanos continuam funcionando normalmente.

> **Transparência:** esse bloqueio é uma medida de política do próprio editor, não uma proteção criptográfica ou validação do jogo (o GoFoot não assina os arquivos `.gfsqlite`).

## Download e Uso (Windows)

Baixe a versão mais recente na aba **Releases** do repositório:

- **Instalador (`gofoot-save-editor-setup-X.Y.Z.exe`):** instala no Windows com atalhos e associação de arquivos `.gfsqlite`. **Atualiza sozinho:** ao abrir, o editor verifica a última release, baixa a nova versão em segundo plano e oferece *Reiniciar e atualizar* (ou instala ao fechar o editor).
- **Portable (`gofoot-save-editor-portable-X.Y.Z.exe`):** basta executar, sem instalação. Avisa quando há versão nova e abre o download, mas a troca do executável é manual.

O aplicativo é **100% autocontido** — não exige Node.js, .NET ou Visual C++ Redistributable (apenas **Windows 10/11 64-bit**).

> **Nota sobre Windows Defender SmartScreen:** como os executáveis não possuem certificado de assinatura de código (EV/OV), o Windows pode exibir o aviso *"O Windows protegeu o computador"* na primeira execução. Confira o checksum SHA-256 publicado na release (`Get-FileHash "GoFoot Save Editor*.exe" -Algorithm SHA256`) e selecione *Mais informações → Executar assim mesmo*.

> **Importante:** feche o GoFoot antes de salvar alterações diretamente em um save. Se o jogo estiver usando o arquivo, o editor espera até 3 s e então avisa para fechar o jogo.

## Desenvolvimento

### Requisitos

- **Node.js 22.5+** (usa `node:sqlite` e `node:zlib` nativos; Electron 45+ embarca Node 24)

### Comandos

```bash
# Instalar dependências
npm install

# Rodar aplicativo Desktop (Electron + Vite HMR)
npm run dev

# Gerar instalador NSIS e executável Portable x64 em release/
npm run dist:win

# Testes automatizados (codec, XxHash3, estádio, validação, datas, moeda, diff, repositório)
npm test

# Verificação de tipos TypeScript
npm run typecheck

# Build de produção Desktop (Main, Preload CJS e Renderer)
npm run build

# Validar round-trip binário Godot 4 + XxHash3 em todos os saves da pasta padrão
npm run verify:codec
# ...ou em arquivos específicos
npm run verify:codec -- caminho/para/save.gfsqlite
```

### Versionamento e releases

O versionamento é automático via [release-please](https://github.com/googleapis/release-please), a partir dos commits no padrão [Conventional Commits](https://www.conventionalcommits.org/):

| Commit | Efeito na versão (enquanto `0.x`) |
| --- | --- |
| `fix:` | patch (`0.2.0` → `0.2.1`) |
| `feat:` | minor (`0.2.0` → `0.3.0`) |
| `feat!:` / `BREAKING CHANGE:` | minor (vira major a partir de `1.0.0`) |
| `docs:`, `chore:`, `refactor:`, `test:` | não geram release |

Fluxo:

1. Cada push na `main` atualiza um PR **`chore(main): release X.Y.Z`** com `package.json` e `CHANGELOG.md`.
2. O merge desse PR cria a tag `vX.Y.Z` e a release no GitHub.
3. O workflow [`release.yml`](.github/workflows/release.yml) compila no Windows e anexa à release o instalador, o portable, `latest.yml`, `.blockmap` e `SHA256SUMS.txt`.
4. Instalações existentes recebem a atualização via `electron-updater` (que lê o `latest.yml`).

Não edite a versão do `package.json` manualmente.

## Arquitetura do Projeto

```text
src/
├── core/                 # TypeScript puro (sem dependências de Node ou nativas)
│   ├── godotVariant.ts   # Codec lossless Godot 4 var_to_bytes / bytes_to_var
│   ├── xxhash3.ts        # Implementação pura de XXH3_64bits (seed 0, Int64)
│   ├── stadium.ts        # Fórmulas de setores v2, gramado e níveis de academia
│   ├── types.ts          # Modelos de Save, Clube, Jogador e Júnior
│   ├── constants.ts      # Posições, características, conversão BRL/EUR (6x)
│   └── dates.ts          # Troca de ano preservando mês/dia (contratos)
├── shared/               # Regras de domínio e contratos IPC
│   ├── errors.ts         # Erros de domínio (DomainError, isSqliteBusy, toDomainError)
│   ├── validation.ts     # Regras de validação dos campos editáveis
│   └── ipcTypes.ts       # Contratos tipados IPC (window.gofootDesktop)
├── main/                 # Processo Principal do Electron + Preload
│   ├── index.ts          # Janela BrowserWindow, single-instance lock, CLI/duplo clique
│   ├── ipc.ts            # Handlers ipcMain.handle e diálogos nativos
│   ├── updater.ts        # Auto-update (electron-updater no NSIS, aviso via GitHub API no portable)
│   └── preload.ts        # Bridge mínima via contextBridge + webUtils.getPathForFile
├── server/               # Repositório SQLite/Brotli/XxHash3 e utilitários locais
│   ├── saveRepository.ts # SQLite + Brotli + XxHash3 + backups/exports + saves externos
│   ├── fileRegistry.ts   # Registro seguro em memória de saves externos
│   └── verifyCodec.ts    # Script de verificação byte-a-byte em saves reais
└── web/                  # Interface React + Tailwind CSS + Vite (Renderer Electron)
    ├── App.tsx
    ├── api.ts            # Fachada tipada sobre window.gofootDesktop (IPC)
    ├── diff.ts           # Envia só os campos alterados
    ├── ui.ts             # Classes de cor compartilhadas
    └── components/
        ├── ConfirmDialog.tsx # Modal acessível (substitui window.confirm)
        ├── SavePicker.tsx
        ├── ClubFinancesTab.tsx
        ├── PlayersTab.tsx
        ├── PlayerEditDrawer.tsx
        ├── JuniorsTab.tsx
        ├── JuniorEditDrawer.tsx
        ├── Drawer.tsx
        ├── TraitsEditor.tsx
        ├── NumberInput.tsx
        └── MoneyInput.tsx
```

Testes ficam ao lado do código (`*.test.ts`) e rodam com `npm test` (Vitest).

## Formato Técnico do Save (`.gfsqlite`)

- **Container:** banco SQLite 3 sem criptografia (`PRAGMA application_id = 1195791190` / `GFSV`, `PRAGMA user_version = 1`).
- **Tabelas:**
  - `save_info`: metadados exibidos no menu de carregar jogo (`money`, `team_name`, `coach_name`, `game_date`, etc.).
  - `save_sections`: índice de seções do save.
  - `save_items`: payloads serializados em formato binário nativo do Godot 4 (`var_to_bytes`), comprimidos com **Brotli** (`codec = 1`) quando `raw_size >= 256` bytes.
- **Integridade:** coluna `hash` calculada via `XxHash3` (64-bit, seed `0`, `Int64` com sinal) sobre os bytes descomprimidos.
- **Número da camisa:** desde a migração `shirt_numbers_version = 1` o jogo usa `shirt_number`; `numero` é legado (muitas vezes ausente ou desatualizado). O editor lê `shirt_number` primeiro, grava em ambos quando existirem e recusa número já usado por outro jogador do mesmo clube.
- **Moeda interna:** todos os valores monetários são gravados em `EUR` no banco; quando configurado em `BRL`, o jogo multiplica por `6` na exibição.

## Licença

Distribuído sob a licença MIT. Consulte [LICENSE](LICENSE) para mais detalhes.
