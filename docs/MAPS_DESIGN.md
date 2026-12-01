# Mapas compactos — relatório de design

> Gerado a partir de `node scripts/validate_spawns.js` (métricas). No jogo, **F9**
> liga o overlay de depuração (spawns, rotas e colisão).
> Velocidade de referência: 148 px/s andando (motor: 142–156 px/s) = 2,31 tiles/s.

## Status

O Santuário de Atena é o mapa-modelo (composição feita à mão, aprovado). Os demais
foram refeitos no tamanho compacto (c4) com o gerador comum de `compactRegions.js`
(PZ a oeste + anel de caça + decoração espalhada) e agora passam, um por um, pelo
mesmo acabamento do Santuário: chão contínuo (sem tile repetido em grade), divisas
de bioma em degraus suavizadas pelo motor, áreas organizadas (olivais, praças) e
recortes limpos. Visão geral para revisão: `GameEngine.renderMapOverview(pxPorTile)`.

| Mapa | Antes | Agora | Área | Status |
| :--- | :--- | :--- | ---: | :--- |
| Santuário de Atena (`sanctuary_athena`) | — | 48×36 (hub) | — | **aprovado** + polimento gráfico (PR #31) |
| Rodório & Jamiel (`death_forest`) | 90×68 | 56×40 | −63% | acabamento v1 (planalto de Jamiel, divisa em degraus, olival) — aguardando aprovação |
| Asgard (`asgard`) | 90×68 | 56×40 | −63% | pisos contínuos (trilha de neve batida no anel, água glacial regenerada); falta lago com margem própria e blocos de gelo orgânicos |
| Ilha da Rainha da Morte (`queen_island`) | 92×70 | 56×40 | −65% | pisos contínuos (calçamento no anel, sem grade); lava em blocos e planalto repetitivo permanecem |
| Santuário de Poseidon (`secret_cavern`) | 88×66 | 56×40 | −61% | mar exterior contínuo (gerador do Santuário); piso octogonal e tanques quadrados permanecem |
| Escadaria Zodiacal / Áries (`twelve_houses`) | 88×100 | 56×40 | −75% | gramado contínuo (sem grade); salão com painéis em grade permanece |
| Elísios & Hades (`elysium`) | 90×68 | 56×40 | −63% | pisos contínuos dos dois lados da fenda; abismo em blocos permanece |
| 11 Casas (Touro → Peixes) | 56×100 | 32×44 | −75% | recorte do templo de Gêmeos com vãos permanece |

## Resumo por mapa

| Mapa | Tamanho | Zonas | Pontos | Densidade (pontos / 100 tiles livres) | Travessia borda a borda | Maior caminho entre saídas | Média entre clusters | Máx. entre clusters | Volta da rota | Zona vazia (simulação 30 min) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Terras Gélidas de Asgard | 56×40 | 4 | 43 | 2,5 | 24,2 s | 27,2 s | 4,5 s | 5,6 s | 63 s | 0 s |
| Vila de Rodório & Jamiel (Tibete) | 56×40 | 4 | 44 | 2,4 | 24,2 s | 25,5 s | 4,9 s | 6,5 s | 68 s | 0 s |
| Campos Elísios & Castelo de Hades | 56×40 | 4 | 44 | 2,5 | 24,2 s | 12,5 s | 4,4 s | 6,1 s | 67 s | 0 s |
| Ilha da Rainha da Morte | 56×40 | 4 | 44 | 2,5 | 24,2 s | 24,6 s | 4,2 s | 5,6 s | 62 s | 0 s |
| Santuário de Atena | 48×36 | 4 | 37 | 2,7 | 20,8 s | 17,7 s | 4,8 s | 6,5 s | 57 s | 0 s |
| Santuário Submarino de Poseidon | 56×40 | 4 | 44 | 3,3 | 24,2 s | 24,6 s | 4,7 s | 5,6 s | 71 s | 0 s |
| 1ª Casa: Áries & Escadaria Zodiacal | 56×40 | 4 | 42 | 2,3 | 24,2 s | 24,6 s | 4,4 s | 6,1 s | 66 s | 0 s |

Casas do Zodíaco: 18 guardas em 6 clusters (1 a cada 3 é elite) + Cavaleiro de Ouro em (16,10); corredor central reto entre a entrada (16,43) e a saída (16,5).

## Mapas regionais compactos (56×40) — layout comum

Gerados por `web-export/js/compactRegions.js` (`REGION_SPECS`, `layoutClusters`) sobre o kit de `compactMaps.js`.

- Zona segura a oeste {1,17,6,23} com entrada em (4,20); portal de volta em (0,20) e de avanço em (55,20) — ninguém atravessa o mapa “à toa”.
- Anel de estrada [[14,7],[43,7],[43,32],[14,32]] ligando as 4 zonas (entrada → fundo); cada zona tem 3–4 clusters de 3–4 mobs.
- Regras: distância ≥ 7,5 tiles da zona segura e ≥ 7 das saídas; no máximo 6,5 s andando entre clusters consecutivos da rota do Bot.
- Terreno: um piso base por mapa + retângulos retos (rios, lava, gelo); sem manchas de ruído, que pesavam e ficavam feias.
- Respawn regional: comum 11–15 s (Santuário: 15–22 s), por zona 10–17 s; elites 90 s, mini-boss 300 s.
- 12 Casas (`twelve_houses`): zona segura {1,19,6,25}, entrada (4,22), portal para Touro ao norte (27,4) e para o Elísio a leste.
- Elísio: entrada pelo portal de Peixes (0,20); volta para a Escadaria em (10,39).

Regerar/verificar (CI faz o `--check`):

```
node scripts/build_compact_spawns.js [--check]   # data/spawns/<mapa>.json a partir do layout
node scripts/sync_compact_areas.js  [--check]    # data/areas/<mapa>.json (tamanho, portais, NPCs, luzes)
node scripts/validate_spawns.js                  # métricas e regras
```


## Santuário de Atena — 48×36 (hub)

**Essência:** mármore, tapete vermelho e o **Relógio de Fogo** com as 12 chamas azuis no centro.

### Composição
- **Centro: Praça do Relógio (PZ 17–31 × 15–20).** Mármore com moldura grega e cruz de tapete vermelho, medalhão do zodíaco no cruzamento. Saori + trono (norte), Mu e a forja (oeste), Kiki e as ânforas (sudoeste), Marin e os 4 Trainers (leste).
- **Marco principal:** Relógio de Fogo no Pátio do Relógio, logo ao norte da PZ, com braseiros azuis, estandartes e bustos dourados.
- **Marcos secundários:** Estátua de Atena no Penhasco (NO), Casa de Áries no topo da escadaria (N, saída das 12 Casas), Arena de Cássios (SO), Cemitério dos Cavaleiros (NE, canto escondido), Altar de Atena nas Ruínas do Leste (SE), Portal de Rodório (arco, S), espelhos d'água animados ao sul da praça.
- **Estradas:** eixos de pedra de 3 tiles (N–S com tapete, L–O) + anel de caça de terra reto, só com cantos de 90° (2 tiles pintados, 3 tiles livres), ligando todos os clusters.
- **Regras de composição (rev. 2):** todas as áreas de piso são retângulos alinhados à grade (pátios de treino, arena, piso do templo em ruínas, Pátio dos Espelhos), sem manchas aleatórias de terra ou pedra. Os jardins recebem só vegetação, e os fragmentos de coluna ficam só nas Ruínas. A única bigorna fica ao lado do Mu (ferreiro). As escadas laterais soltas e as muretas avulsas foram retiradas.
- **Minimapa:** mostra sempre o mapa inteiro, numa miniatura fiel (chão, objetos e marcos), na proporção do mapa e com uma moldura da área visível. O 🔍 alterna para o radar local.
- **Iluminação:** braseiros azuis na praça/escadaria, laranja nas entradas, roxos no Penhasco e na Arena; luz dourada na Estátua e no Altar.
- **Colisão:** só no pé (footprint do atlas). O arco do Portal é passável no meio.

### Zonas (ordem entrada → fundo)
| # | Zona | Nível | Mobs (existentes) | Pontos | Clusters | Elite (90 s) |
| :--- | :--- | :--- | :--- | ---: | ---: | :--- |
| 1 | Campo de Treino (O) | 1–3 | Soldado Aprendiz, Guarda de Treino | 10 | 3 | Guarda de Treino |
| 2 | Arena de Cássios (SO/S) | 3–5 | Guarda de Treino, Soldado do Santuário | 7 | 2 | Soldado do Santuário |
| 3 | Ruínas do Leste (SE) | 5–11 | Soldado do Santuário, Soldado Veterano, Guardião Menor | 10 | 3 | Guardião Menor |
| 4 | Penhasco de Atena (L/N) | 8–15 | Soldado Veterano, Guardião Menor + **Capitão da Guarda** (mini-boss, 300 s) | 10 | 4 | Guardião Menor |

Nenhum mob provisório foi necessário neste mapa (ver `docs/MISSING_ASSETS.md`).

### Rota do Bot
Circuito fechado anti-horário: Campo (3 clusters) → Arena (2) → Ruínas (3) → Penhasco (3) → Capitão da Guarda → volta ao Campo. Passa pelos 12 clusters, sem becos sem saída; média de 4,8 s entre clusters (máx. 6,5 s, no trecho norte que contorna o Pátio do Relógio).

## Pisos contínuos dos mapas regionais

Os tilesets novos splicados em `mapa/terreno.png` (ids 222–256) vieram como
"cartões": moldura branca, linha preta e marcas de registro em cada célula — no
jogo, cada tile virava um quadrado solto (grade visível nos anéis de caça, no mar
e no gramado). `scripts/polish_regional_art.js` regenera as famílias afetadas com
geradores determinísticos e paleta amostrada dos próprios sheets:

| Ids | Família | Gerador |
| :-- | :-- | :-- |
| 214–217 | trilha de Asgard (neve batida) | `trailTile` (pré-existente) |
| 218–221, 249–252 | água glacial e mar | `waterTile` (gerador aprovado do Santuário, `polish_sanctuary_art.js`) |
| 222–227 | grama | `grassTile` (paleta dos tilesets novos) |
| 228–231 | terra | `soilUserTile` (torrões Worley + cascalho) |
| 237–240 | estrada de pedra | `slabTile` (lajotas running bond com bisel) |
| 245–248 | estrada de terra | `soilUserTile` (sulcos de carroça) |
| 253–256 | calçamento | `cobbleUserTile` (paralelepípedos Worley) |
| 257–260 | cristal | `crystalTile` (pré-existente) |

Rodar: `git checkout -- web-export/assets/remake/mapa/terreno.png web-export/assets/tiles/terrain_atlas_64.png && node scripts/polish_regional_art.js`
(escreve as duas folhas; `--preview /tmp/x.png` renderiza as 8 famílias).
Regressão: `node tests/terrainSeams.test.js` (molduras, anel de lama na água,
faixa escura na grama, costura por tile).

## Onde ajustar o respawn
Arquivo `web-export/data/spawns/<mapa>.json`; o mais específico vence:
1. **Mapa:** `defaults.commonRespawnSec` (padrão `[15, 22]`), `clusterStaggerSec` (5), `retrySec` (2), `eliteRespawnSec` (90), `miniBossRespawnSec` (300), `minPlayerDistTiles` (4), `mapMaxAlive` (60).
2. **Zona:** `zones[].respawnSec: [min, max]` e `zones[].maxAlive` (null = nº de pontos).
3. **Ponto:** `points[].respawnSec` (número ou `[min, max]`).

Depois de editar: `node scripts/validate_spawns.js` (e `node tests/spawnFiles.test.js`).

## Modo debug
Tecla **F9** (padrão). Mostra colisão (vermelho), PZ (azul tracejado), zonas/clusters (círculos por zona), pontos por cor (verde comum, laranja elite, roxo mini-boss, vermelho boss), rota do Bot (branco tracejado), saídas (ciano) e o timer dos mobs mortos.
Para trocar a tecla: `GameEngine.setMapDebugKey("F8")` (fica salvo no navegador) ou `SSConfig.MAP_DEBUG_KEY`.
