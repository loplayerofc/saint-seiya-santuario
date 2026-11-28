# Design de Progressão

Documento de referência para a reforma da progressão: cada sistema com um papel próprio, reset que não seja chato e PvE/PvP equilibrados de forma separada. É entregue em fases pequenas (A–F), cada uma em um PR validado por testes e pelo `scripts/simulate_combat.js`.

## 1. Diagnóstico (antes da Fase A)

| Sistema | Como estava | Problema |
|---|---|---|
| Níveis 1–600 | Skills liberadas até o nível 220 | Do 220 ao 600 não há nenhum marco |
| Despertar (reset) | Exige nível 600, no máximo 20 vezes. Dá +8% ATQ, +8% HP e +6% Cosmo por Despertar, de forma linear e sem teto. A XP cai para `max(.5, 1/(1+.15N))` | Cada ciclo é a mesma subida, só que mais lenta. Os veteranos ficam intocáveis no PvP |
| Marcas | nível/10 + 12 por Casa + 20 por Saga; árvore de XP/drop/offline/cosmo/talento | Só números |
| Sagas | +1,5% por capítulo e +8% por saga, valendo em tudo, inclusive no PvP | Bônus de história decide duelos |
| Sets | Quase só estatísticas (as exceções mecânicas são Fênix e Cisne) | Não mudam a forma de jogar |
| Talentos | Só numéricos | A build não muda as skills |
| PvP | O golpe usava o ATQ bruto, limitado por `maxHit` | Sem mitigação, sem contexto PvE/PvP, one-shot possível |

## 2. Papel de cada sistema

- **Níveis 1–600:** a base, com um marco a cada 100 níveis (nível de skill ou slot de Runa).
- **Despertar / Prestígio:** Pontos de Legado permanentes, mais mecânicas e rotas novas.
- **Talentos:** a build (limpeza de PvE, burst contra chefes, controle e mobilidade no PvP).
- **Sets:** mudam como as skills funcionam (ricochete, redução de recarga no crítico, escudo ao gastar Cosmo).
- **Sagas:** recompensas de história, chefes e áreas de saga.

## 3. Atributos em 5 etapas (Fase A, já entregue)

| Etapa | Conteúdo | Onde |
|---|---|---|
| 1. base | Base do personagem, nível e pontos | `characterManager.computeCharacterStats` |
| 2. legado | Despertar, Constelações, Casas, Sagas, Armadura Renascida | `engine.applyMetaBonus` + `MetaBonus.getBonus(state, pesos)` |
| 3. equipamento | Armadura, peças e set | `computeCharacterStats` |
| 4. talentos | Árvore de talentos | `computeCharacterStats` |
| 5. contexto | Filtro PvE/PvP aplicado na hora do golpe ou da cura | `StatPipeline` |

`web-export/js/statPipeline.js` roda no cliente e no servidor. Ele expõe as etapas (`STAGES`), um `breakdown()` para depuração e para a interface, e as funções da etapa 5.

**O PvE ficou idêntico por construção.** Sem pesos, a etapa 2 calcula exatamente o mesmo que antes. Isso é provado em `tests/statPipeline.test.js`, e o relatório do `simulate_combat` não mudou.

## 4. Fatores de PvP (`web-export/data/balance.json` → `pvp`)

Todos os valores são ajustáveis no JSON e o servidor os limita a faixas seguras.

| Chave | Valor | Efeito |
|---|---|---|
| `damageMult` | 1 | Multiplicador global de dano PvP |
| `aoeEffectiveness` | 0,6 | Skills em área (círculo ou linha) causam 60% do dano em jogadores |
| `defMitigationK` / `maxDefMitigationPct` | 1 / 0,4 | A DEF do alvo reduz o dano em até 40% |
| `maxDmgReductionPct` | 0,3 | A redução de dano do alvo vale no máximo 30% no PvP |
| `maxTotalMitigationPct` | 0,6 | Teto da mitigação total (na prática fica em 1 − 0,6·0,7 = 0,58) |
| `maxHitPctOfTargetHp` | 0,25 | **Nenhum golpe tira mais de 25% da vida máxima do alvo** |
| `metaSourceWeights` | Despertar 0,5 · Constelações 1 · Casas 1 · Sagas 0 · Armadura Renascida 1 | Quanto de cada fonte da etapa 2 vale no PvP |
| `cc` | janela de 15 s, fatores [1; 0,5; 0,25], imunidade de 6 s | Retornos decrescentes de controle (`ccFactor`) |

**Fluxo de um golpe PvP:**
1. O cliente calcula o dano com os pesos de PvP e aplica o fator de área.
2. O servidor (`/api/world/attack`) recalcula os limites a partir do save real da vítima (`getCombatCaps`: `pvpDef`, `pvpDr`, `pvpMaxHp`).
3. Em seguida aplica `StatPipeline.resolvePvpHit`, que cuida da mitigação e do teto de 25%.

O cliente não consegue burlar isso informando uma vida máxima falsa.

**Mudança de comportamento intencional:** matar alguém com um único golpe no PvP passou a ser impossível. São necessários no mínimo 4 golpes.

**CC no PvP:** hoje nenhuma skill aplica atordoamento ou lentidão em jogadores. O `ccFactor` já está pronto e testado e será ligado quando houver CC no PvP (Fase F ou personagens de controle).

## 5. Fases

| Fase | Conteúdo | Situação |
|---|---|---|
| **A** | Pipeline em etapas e filtro PvP | ✅ Entregue |
| **B** | Nível recorde com XP ×3 até ele e mapas liberados; Legado crescente 2%·N^1,5; mecânicas por Despertar; "Pontos de Legado" na interface (detalhes na seção 5.1) | ✅ Entregue (2026-11-28) |
| **C** | Slot de Runa nos níveis 300/400/500/600, que aplica um efeito do `skillEffects` a uma skill escolhida (detalhes na seção 5.3) | ✅ Entregue (2026-11-28), aguardando aprovação dos números |
| **D** | Bônus de 5 peças dos sets passam a ser mecânicos. Farm: ricochete e explosão ao matar. Duelo: escudo ao gastar Cosmo e redução de recarga no crítico. Híbrido: multi-acerto e velocidade de ataque. Cada set ganha um rótulo: farm, PvP ou híbrido | — |
| **E** | O bônus de Saga vira dano e resistência contra os monstros daquela saga, mais utilidade. Saga concluída libera um chefe ou área de elite. Vale 0 no PvP | — |
| **F** | Pontas de talento mecânicas (Hordas: golpe em área; Chefes: marcas e finalizador; Controle: atordoamento, lentidão e dash) | — |

### 5.1 Fase B — como ficou (aprovado em 2026-11-28)

| Item | Regra | Onde |
|---|---|---|
| Nível recorde | `awakening.recordLevel` é o maior nível com que você já despertou. **Só o servidor escreve**: sobe apenas num Despertar aceito pelo `saveGuard`, e qualquer valor enviado pelo cliente é sobrescrito | `awakeningSystem.getRecordLevel`, `saveGuard` |
| XP acelerada | Abaixo do recorde o XP rende **×3** (`progression.catchUpXpMult`). No recorde ou acima continua `1/(1+0,15·N)` com piso de 0,5. O registro de abates do servidor libera o mesmo ×3 | `getXpRateFactor`, `killLedger` |
| Mapas liberados | Portais e mapas usam `max(nível, recorde)`. O servidor aceita abates, posição salva, Torre e itens desses mapas | `engine.getAccessLevel`, `killLedger`, `saveGuard.fixLocation`, `riftGuard`, `itemGuard` |
| Bônus de Legado | **2%·N^1,5** de ATQ/HP e 1,5%·N^1,5 de Cosmo. É crescente de propósito: o personagem continua fraco nos primeiros Despertares e só fica forte com muitos. No PvP vale 50% | `awakening.json → legacyBonus` |
| 1º Despertar | **Troca Rápida de Armadura**: 2 conjuntos salvos na Mochila, trocados com um clique (só move peças que você já tem) | `js/gearSets.js`, `ui.renderGearSetsRow` |
| 2º Despertar | **Ramo de Legado**: 3 nós novos na árvore (crítico, velocidade de ataque, roubo de vida), com `reqAwakening: 2` | `awakening.json → tree` |
| 3º Despertar | **Rota de Elite**: a Torre do Abismo recarrega em 30 min em vez de 45 (cliente e servidor) | `rift.json → spawn.eliteCooldownMin`, `riftSystem.cooldownMinFor` |
| Conversão | Saves com Despertar e sem recorde recebem o maior nível do histórico, ou 600 | `awakeningSystem.ensureState` |

Bônus de Legado (ATQ/HP): N1 +2% · N2 +5,7% · N3 +10,4% · N5 +22,4% · N10 +63,2% · N20 +178,9%. O modelo linear antigo (+8%·N) ficou só como fallback quando `legacyBonus` não existe.

Testes: `tests/progressionPhaseB.test.js` e `tests/awakeningProgression.test.js`.

### 5.2 Rebalanceamento — início mais duro (aprovado em 2026-11-28)

| Item | Regra | Onde |
|---|---|---|
| Vida dos monstros | Alvo de tempo para matar (TTK): **14 s** nos níveis 1–99 e **12 s** nos 100–600. O HP nunca fica abaixo do anterior até o Nv 99. Teto de **15 s** para comuns Nv100+ e **27 s** para chefes, para nenhum alvo virar "esponja" | `pacing.json`, `monsters.json` (v2), `scripts/rebalance_mob_durability.js` |
| Recompensa | `killFactor = spk_final / spk_original` (abates por segundo antes ÷ depois). O XP por abate sobe nessa proporção, então o tempo para subir de nível não muda. O ouro por abate sobe killFactor × **1,35** | `monsters.json → durabilityRebalance` |
| Dano dos monstros | Ajustado para manter o tempo para morrer (TTD) mínimo de 28 s (Nv1–99) e 26 s (Nv100+) | `scripts/rebalance_mob_damage.js` |
| Ordem dos scripts | 1º durabilidade (v2, travado; `--force` para refazer), 2º dano. Ambos têm `--dry` e `--restore` | `scripts/` |
| Casas | Ouro dos guardiões ×3,65; HP/XP ×4,48 / 2,96 / 2,7 | `pacing.json → houses` |
| Poder | Crescimento por nível −25% (ATQ/HP/DEF); talentos ×2; bônus de set (2/3/5 peças) ×1,5. O poder passa a vir mais do Despertar, dos sets e dos talentos | `progression.json`, `talents/*.json`, `craft_sets.json` |
| Custos | Talento T4 12M/18M (antes 20M/30M); T5 40M (antes 65M) | `talents/config.json`, `talentSystem.js` |
| Anti-cheat | O teto de ouro por segundo do `saveGuard` é dividido pelo killFactor, porque com menos abates por hora o ouro por abate maior não infla o teto | `saveGuard.goldPerSec` |

Efeito medido: abates/h no Nv1–10 caem para ~0,5× (cada abate rende mais); XP/h médio 1,03×; ouro/h médio 1,40×.

### 5.3 Fase C — Runas (proposta, 2026-11-28)

| Item | Regra | Onde |
|---|---|---|
| Slots | 4 por personagem, liberados nos níveis **300 / 400 / 500 / 600** | `data/runes.json → slotLevels` |
| Runa | Soma **um** efeito do `skillEffects` à skill escolhida. Os valores passam pelos limites de `skillEffects` | `data/runes.json → runes`, `js/runeSystem.js` |
| Regras | Uma runa por skill e cada runa só uma vez por personagem. Trocar é grátis fora de combate. As runas são por personagem | `runeSystem.setRune` |
| Despertar | A escolha fica guardada (`runesByChar`) e volta a valer quando o personagem chega de novo ao nível do slot | `awakeningSystem.performAwaken` |
| Motor | As runas entram em `skill.effects` (`characterManager.getCharacterSkills`, mantidas pelo `skillSystem` quando o `skills.json` sobrescreve os efeitos) | `characterManager`, `skillSystem` |
| Anti-cheat | O servidor descarta runas inexistentes, repetidas, skills de outro personagem e slots extras | `anticheat/index.js → RuneSystem.sanitize` |
| Interface | Janela **Runas** (tecla **Y** / botão ◈) nas janelas do Despertar | `metaUI.renderRunes` |

Catálogo (10 runas): Trovão (atordoa 0,5 s), Fraqueza (enfraquece 15% por 3 s), Caçador (marcas), Carrasco (finaliza marcas, +8% por marca), Cometa (avanço de 96 px), Cristal (escudo 15% por 3 s), Vital (cura 3%), Cósmica (+4% de Cosmo), Vento (+15% de velocidade de ataque por 4 s), Estrela (+12% de crítico por 3 s).

Testes: `tests/runes.test.js`.

## 6. Salvaguardas

- Nenhum campo do save é removido. Resets já feitos são convertidos, com teste.
- O anti-cheat acompanha cada fase (novos bônus de XP e drop entram nos tetos do servidor).
- O ritmo de evolução continua gradual, sem ficar excessivamente longo.
- Qualquer mudança de número fora do que já foi aprovado precisa de aprovação antes.
- Fases de progressão e lotes de personagens alternam, um PR para cada.
