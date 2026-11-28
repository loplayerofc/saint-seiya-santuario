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
| **B** | XP acelerada até o recorde anterior. Bônus de Legado `8%·N^0,7`, mais fraco no PvP. Portais liberados até o nível recorde. Cada Despertar libera uma mecânica (1º: slot extra de set ou troca rápida; 2º: ramo de Legado; 3º: rota de elite). "Marcas" passa a se chamar "Pontos de Legado" (só na interface). Conversão dos saves existentes, com teste | Próxima fase de progressão |
| **C** | Slot de Runa nos níveis 300/400/500/600, que aplica um efeito do `skillEffects` a uma skill escolhida | — |
| **D** | Bônus de 5 peças dos sets passam a ser mecânicos. Farm: ricochete e explosão ao matar. Duelo: escudo ao gastar Cosmo e redução de recarga no crítico. Híbrido: multi-acerto e velocidade de ataque. Cada set ganha um rótulo: farm, PvP ou híbrido | — |
| **E** | O bônus de Saga vira dano e resistência contra os monstros daquela saga, mais utilidade. Saga concluída libera um chefe ou área de elite. Vale 0 no PvP | — |
| **F** | Pontas de talento mecânicas (Hordas: golpe em área; Chefes: marcas e finalizador; Controle: atordoamento, lentidão e dash) | — |

## 6. Salvaguardas

- Nenhum campo do save é removido. Resets já feitos são convertidos, com teste.
- O anti-cheat acompanha cada fase (novos bônus de XP e drop entram nos tetos do servidor).
- O ritmo de evolução continua gradual, sem ficar excessivamente longo.
- Qualquer mudança de número fora do que já foi aprovado precisa de aprovação antes.
- Fases de progressão e lotes de personagens alternam, um PR para cada.
