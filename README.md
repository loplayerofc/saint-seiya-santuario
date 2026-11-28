# Colaboradores

Gilmar Vitor Soares de Oliveira ADS Turma B 2 Semestre Turno Matutino


Josue Texeira Ferraira Filho Ads Turma B 2 Semestre Turno Matutino


# Saint Seiya Open World MMORPG 2D — Edição Web (Estilo OT Tibia)

MMORPG 2D de **mundo aberto top-down** exclusivo para navegadores web via HTTPS (Chrome, Edge, Firefox, Safari, Android e iOS), com **base única responsiva** para Desktop e Mobile e projeto modular para **GDevelop 5**.

---

## Principais Sistemas Implementados

1. **Mundo Aberto Top-Down em Tiles 64×64 (`js/maps.js`, `assets/tiles/world_tiles_64.png`)**:
   - **Sem arena fixa**: cenários extensos maiores que a tela, construídos com tiles modulares de `64×64` pixels e objetos interativos.
   - **5 Mapas Interconectados por Portais** (+ registro de **8 Regiões Futuras** até Asgard e Atlântida):
     - **Santuário de Atena** (`64×48` tiles / `4096×3072 px`): Praça Central segura, Templo de Atena ao norte, Área de Treinamento a oeste, Rio com pontes para os Campos Externos e Floresta a leste.
     - **Floresta da Morte** (`52×42` tiles): trilhas, lago, santuário secreto ao nordeste e ligação com a Ilha da Rainha da Morte.
     - **Doze Casas do Zodíaco** (`56×44` tiles): câmaras progressivas de Áries, Touro, Gêmeos e Grande Mestre com chefes guardiões.
     - **Caverna Secreta (Masmorra)** (`40×32` tiles): masmorra subterrânea com espectros e chefe do abismo.
     - **Ilha da Rainha da Morte** (`48×38` tiles): região avançada com Cavaleiros Negros e Cérberos.

2. **Movimentação em 8 Direções & Colisões (`js/engine.js`)**:
   - **Desktop**: `WASD` ou `Setas` (8 direções normalizadas), `Shift` para correr, `Espaço` para atacar, `1`–`6` habilidades (editáveis nas Configurações), `Tab` para alternar alvo, `F` para interagir com NPCs/portais.
   - **Mobile**: **Joystick Virtual Analógico** suave no canto inferior esquerdo + botões grandes de ataque e habilidades no canto inferior direito. O menu **☰ Mais** centraliza os sistemas meta (**✦ Despertar**, 🌌 Atlas, 🏛️ Campanha e 🛡️ Armadura), com janelas e o modal de confirmação do ritual adaptados para touch. As janelas meta ganharam **barra de navegação entre abas** (Despertar/Atlas/Campanha/Armadura, com aba ativa destacada) e **barra de ações fixa** na base (o botão **🔮 REALIZAR DESPERTAR 🔮** fica sempre à vista, em mobile e desktop). Correção do **`renderWindow`**: o dispatch que gera o corpo das janelas meta era chamado pelo `toggleWindow` mas não existia, o que deixava o **Despertar travado** (janela sem conteúdo e sem o botão); agora está definido e o fluxo funciona.
   - Colisão deslizante contra paredes, árvores, rios, montanhas, estátuas e colunas, com câmera suave seguindo o jogador.

3. **Spritesheets Reais em 4 Direções (`assets/sprites/saints/*.png`)**:
   - Spritesheets individuais (`384×384`, 4 direções × 4 poses: *Baixo, Cima, Esquerda, Direita* / *Idle, Caminhada, Ataque*) para **Pégaso, Dragão, Cisne, Andrômeda e Fênix**.

4. **IA de Monstros no Mapa & Combate em Tempo Real**:
   - Monstros patrulham regiões, perseguem o jogador fora das zonas seguras, atacam no alcance, retornam ao ponto de origem quando perdem o alvo e renascem após intervalo configurado.
   - O combate acontece diretamente no mapa: selecione alvos com clique/toque ou `Tab`, desvie em movimento, combine magias ou ative a **Assistência Idle (`A`)** sem substituir a exploração.

5. **NPCs Interativos, Progressão RPG & HUD Compacta**:
   - NPCs no mapa (*Saori/Atena*, *Mu de Áries*, *Marin*, *Kiki*, *Aioria*, *Shina*) oferecendo diálogos, missões, loja (compra/venda/poções), ferreiro/evolução de armadura (`Bronze → Prata → Ouro → Divina`), despertar de Estrelas (`★`), Ascensão Cósmica e teleporte.
   - **HUD Compacta de MMORPG**: barras de HP/Cosmo/XP no canto superior esquerdo, **Minimap ao vivo** no canto superior direito e janelas flutuantes expansíveis (`[C]`, `[E]`, `[I]`, `[Q]`, `[M]`, `[Enter]`) que não ocupam o mapa durante a exploração.

6. **Mercado de Rodório — venda de sobras + auto-venda (`js/ui.js`, `js/engine.js`, `data/drops.json#sellPrices`)**:
   - Botão **“💰 Mercado”** na mochila (funciona igual no desktop e no mobile): vende pilhas inteiras ou parciais de **materiais de forja, fragmentos de personagem e consumíveis** por ouro, com preço/unidade exibido.
   - **Auto-venda por item**: aba “Auto-venda” permite marcar itens (ex.: poção pequena que sobra) para serem convertidos em ouro **automaticamente na coleta** (“+N Ouro (auto)”) — regras salvas no save (`state.autoSellRules`), compatíveis com saves antigos.
   - Preços data-driven em `drops.json#sellPrices` (consumíveis por id, materiais por tier 1–5, override por id para itens raros como Sangue de Cavaleiro, fragmentos padrão 40💰). Calibração: vender nunca supera farmar/kill de ouro (T1 10 → T5 650💰), e a venda manual é explícita (ignora proteção de craft, mostrada com ⚠).

7. **Balanceamento médio/hard (`data/progression.json`, `data/pacing.json`, `data/drops.json`, `data/fragment_drops.json`)**:
   - **XP**: curva base com `baseXp` 40 (requerimento +33% vs. o antigo 30) e **taxa de ganho melhorada: `XP_RATE_MULT` 1,0 → 1,5** (+50% de XP em monstros, missões e offline). Com o multiplicador, o leveling cai para ~209h em 101→400, ~347h em 501→600 e o início fica ainda mais suave (~10 min até Nv.10). A zona PvP mantém 2× o XP padrão.
   - **Drops**: consumíveis ×0.75 (poção P ~2,7% em mob lv1), materiais de craft ×0.72 (T1 25,9% → T5 1,25%), fragmentos de personagem ×0.70 (região ~0,95%, boss ~9,6%). **Pity intacto** (65 kills mob / 12 kills boss) para nunca ficar impossível.
   - **Zona PvP mantém 2× XP/drop** — com a economia mais dura, segue como opção equilibrada de alto risco/alta recompensa.
   - **Renascimento (Despertar)**: o 1º Despertar exige **derrotar o Grande Mestre** nos Elísios (vença as 12 Casas). A cada renascimento o **ganho de XP cai** (`1/(1+0,15×N)`, piso ×0,50 — configurável em `data/meta/awakening.json#progression`) e o Cavaleiro fica **permanentemente mais forte** (+8% ATK, +8% HP, +6% Cosmo por renascimento, somando com árvore/Casas/Atlas). Sem bônus de drop/ouro — não quebra a economia. Paridade online/offline (mesmo fator).

8. **Mundo Compartilhado com 5 Instâncias por Mapa (`js/worldSync.js`, `backend/src/world/worldInstances.js`)**:
   - **Não é mais um jogo solo**: todos os jogadores do mesmo mapa entram na mesma instância e se vêem em tempo real (posição, direção, sprite do Cavaleiro, nível e barra de HP).
   - **5 canais fixos por mapa**: `PvE 1`, `PvE 2`, `PvE 3` (somente monstros) e `PvP 1`, `PvP 2` (jogadores sinalizados como alvos).
   - Seletor rápido no HUD (pílula ao lado do Minimapa), na aba **Mapa do Mundo** e nas **Configurações**; a escolha é salva por navegador.
   - Sincronização leve por HTTP a cada ~260 ms (com interpolação suave no cliente), presença expira automaticamente em 12 s e há reconexão automática quando o servidor volta.
   - **Bônus das instâncias PvP (`PvP 1`/`PvP 2`)**: **+100% de XP sobre o XP padrão de cada monstro** e **+100% sobre a chance base de drop de cada item** (multiplicador `2.0` aplicado no sorteio, respeitando o teto de 100%). Vale para drops de monstros, fragmentos de personagem e materiais de craft; nas instâncias PvE o valor permanece o padrão. Com o retorno do ritmo de XP original (1×), a zona PvP é a opção equilibrada de alto risco/ alta recompensa. O bônus aparece na pílula de instância, no modal de instâncias e nos textos flutuantes/log durante a caça.

9. **Estrelas + Nome do Invocador + Nome do Personagem**:
   - Acima de cada Cavaleiro o mapa desenha **três linhas**: as **estrelas do posto** (1–7 ★ na cor do posto — Bronze, Prata, Ouro — com as que faltam apagadas), o **nome da conta** em dourado (só o nome, sem `✦`/`@`) e o **nome do personagem** com o nível.
   - O nome do personagem **não é editável**: é sempre o nome do Cavaleiro em uso (Seiya, Shiryu, Hyoga, Shun, Ikki) e troca sozinho ao trocar de Cavaleiro. O servidor aplica a mesma regra (save e mundo compartilhado), então ninguém exibe outro nome.

10. **Atalhos de Habilidade Editáveis (`js/keybinds.js`)**:
   - A numeração da barra inferior agora vem da **mesma fonte** usada pelo teclado: não há mais divergência entre o número exibido e a tecla que dispara a habilidade.
   - Padrão: `1`–`6` para os 6 slots (1 Fast, 2 Burst, 2 Especiais, 1 Ultimate). Em **Configurações → Atalhos das Habilidades** é possível clicar em um slot e pressionar qualquer tecla (Esc cancela), trocar teclas em conflito automaticamente e restaurar o padrão.
   - A numeração permanece visível mesmo com a habilidade em recarga ou bloqueada por nível.

11. **Acesso só com conta criada (`js/authGate.js`, `portal.html`, `backend/src/static.js`)**:
   - O portal **não tem mais entrada de convidado** ("Jogar no Navegador"): quem não tem conta vê apenas **Criar Conta** e **Já tenho conta — Entrar**.
   - O backend valida a sessão do jogo (`/play`, `/game` e `/index.html`) pelo cookie `ss_session` e devolve o visitante ao portal com o modal de acesso (`/?entrar=1`); token inválido ou de conta removida também é barrado.
   - Dentro do cliente existe uma segunda camada (`js/authGate.js`): sem token + usuário no `localStorage`, o jogo **não inicializa** e mostra a tela *Acesso restrito ao Santuário* com os botões de cadastro/login.
   - Consequência: não existe mais partida como "Visitante-XXXX"; nome do invocador, ranking e progresso na nuvem ficam sempre ligados a uma conta real.

12. **Atualização em produção sem F5 (`js/versionSync.js`, `GET /api/version`)**:
   - O backend calcula no boot um **`version`** (hash dos arquivos do cliente/servidor) e o **`startedAt`**; o cliente consulta `/api/version` a cada 15 s.
   - Quando você publica e **reinicia o servidor**, quem está jogando: salva o progresso, vê o aviso **“Servidor atualizado — reconectando…”** e a página recarrega sozinha já na versão nova, voltando autenticado e na mesma instância.
   - Queda temporária do servidor **não** dispara reload: o cliente espera voltar (o `WorldSync` já reconecta a instância).
   - Diagnóstico no jogo: **Configurações → Versão do Jogo** (`cliente X • servidor Y`, aviso “servidor sem /api/version” quando a build é antiga) e botão **🔄 Verificar atualizações**; o console (F12) mostra linhas `[VersionSync]`. O portal exibe `• v<hash>` ou `• build antiga` na pílula de status.
   - Se `/api/version` responder 404 em produção, a build publicada é antiga (ex.: Render publicando `main` sem o merge) — checklist completo em **PUBLICACAO.md → Parte 3 → “Se o restart não recarrega”**.
   - Diagnóstico sem login: **`/status`** (build, tempo no ar, banco, contas, online, instâncias); o HTML do jogo é servido com `?v=<BUILD_ID>` injetado em todos os `.js`/`.css` (cache-busting automático a cada deploy) e o portal avisa quando há build nova.
   - Guia completo em **PUBLICACAO.md → Parte 3**.

13. **Ranking Global com Prestígio (`backend/src/world/ranking.js`, `js/network.js`, `js/ui.js`, `portal.html`)**:
   - Seis categorias: **Level**, **Magic Level**, **Vel. Ataque**, **Combate**, **Defesa (Shield)** e **Esquiva**.
   - O **nível** é sempre exibido: a métrica usa o **maior valor válido** entre `level` do save e `characters[santoAtivo].level` (saves antigos com nível defasado não aparecem mais como nível 1), com piso 1 e teto 600.
   - **Prestígio no ranking**: o nível aparece como `Nv.100(2)` — o `(2)` são os renascimentos (nível de Despertar). Na categoria **Level**, quem tem **maior prestígio rankeia acima** (renasceu mais = nível maior; depois nível e estrelas). Nas demais categorias o campo é primário e o prestígio desempata.
   - A coluna de nível aparece em **todas** as categorias, com o nome da conta (sem `@`) ao lado do personagem e destaque para a sua própria linha.

---

## Rodando localmente

```bash
# Backend autoritativo + servidor estático do cliente (porta 8080)
node backend/server.js
# Abra http://localhost:8080
```

Variáveis úteis: `PORT`, `HOST`, `SERVE_STATIC`, `TOKEN_SECRET`, `DATABASE_URL` (PostgreSQL) — veja `backend/.env.example`. `BUILD_ID` (opcional) fixa a versão publicada em `/api/version`.

### Estrutura do servidor (`backend/`)

| Arquivo | Responsabilidade |
| --- | --- |
| `server.js` | ponto de entrada (sobe o HTTP e o banco) |
| `src/config.js` | variáveis de ambiente e caminhos |
| `src/buildInfo.js` | versão da build (`/api/version`, reload automático) |
| `src/storage.js` | banco JSON local (`data/db.json`) ou PostgreSQL (`schema.sql`) |
| `src/http.js` / `src/auth.js` | JSON, corpo, IP/limites · senha e token de sessão |
| `src/game.js` | dados de `web-export/data` + sistemas compartilhados com o cliente |
| `src/anticheat/` | `saveGuard.js`, `itemGuard.js`, `killLedger.js` e a montagem (`index.js`) |
| `src/state.js` / `src/players.js` | presença, canais, taxas e travas · nome e dados no mundo |
| `src/static.js` | arquivos do cliente com o portão de contas |
| `src/routes/` | `system`, `auth`, `save`, `combat`, `craft`, `world`, `social` |
| `src/world/` | `worldInstances.js` (canais PvE/PvP) e `ranking.js` |

### Publicar no servidor online

- **Render** (`render.yaml`): novo deploy a cada push/merge na branch configurada; *Manual Deploy → Restart service* só reinicia. Os jogadores conectados recebem o reload automático.
- Conferir: `curl -s https://seudominio.com/api/version` — `version`/`startedAt` mudam depois do restart.
- Detalhes e checklist: **PUBLICACAO.md → Parte 3**.

## Testes

```bash
node tests/worldInstances.test.js   # instâncias: 3 PvE + 2 PvP, isolamento por mapa/canal, TTL
node tests/keybinds.test.js         # numeração/atalhos editáveis e persistência
node tests/combat.test.js           # combate, progressão e treino
node tests/progression.test.js      # progressão 1-600, drops e balanceamento
node tests/ranking.test.js          # ranking: nível nunca vazio/defasado, skills e limites
node tests/pvpBonus.test.js         # bônus PvP: +50% XP e +50% chance de drop
node tests/authGate.test.js         # acesso ao jogo: só entra quem criou conta
node tests/versionSync.test.js      # deploy/reload automático dos clientes conectados
node tests/skillServerTiming.test.js # servidor aceita o ritmo das 6 skills (timing de skills.json)
node tests/progressionPhaseB.test.js # Despertar: recorde, XP ×3, Legado, Troca Rápida, Rota de Elite
node tests/resetWorld.test.js       # reset geral: simulação, backup e confirmação
node tests/runes.test.js            # Runas (Fase C): slots 300-600, efeitos nas skills e anti-cheat
node tests/difficultyTiers.test.js  # dificuldade por fase (early/mid/end), ritmo até o Nv600 e Despertar
```

Suíte completa (é o que a CI roda): `for f in tests/*.test.js; do node "$f" || break; done`
