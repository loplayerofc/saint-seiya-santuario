# Anti-trapaça — o que o servidor protege

> Testes: `node tests/antiCheat.test.js` (13 casos) e `node tests/itemGuard.test.js`
> (14 casos), ambos no CI.
> Código: `backend/src/anticheat/saveGuard.js` (guarda do save), `backend/src/anticheat/itemGuard.js` (itens,
> materiais e poções), `backend/src/anticheat/killLedger.js` (abates) e as rotas em
> `backend/src/routes/` (montagem em `backend/src/anticheat/index.js`).

## Contexto

O combate ainda acontece no navegador. O servidor não vê cada abate, então
não pode saber o XP exato de cada jogador. A estratégia desta etapa é:
**o servidor só aceita o progresso que é POSSÍVEL no tempo que passou**.

## Etapa 1 — buracos fechados

| Buraco (auditoria) | Antes | Agora |
| :--- | :--- | :--- |
| `/api/characters/drop-validate` | Somava até 10 fragmentos por chamada, sem abate | Só confere se o drop é coerente (`fragment_drops.json`); não cria nada |
| Chat | Qualquer um, com qualquer nome (ex.: "[GM] Suporte") | Exige login; o nome vem da conta |
| Presença (`/api/presence`) | Sem login, com conta/nível inventados | Visitante só lê; nome, nível, estrelas e cavaleiro vêm do save no servidor |
| Nome no ranking/mundo | Qualquer texto do save ("ADMIN") | Validado: 3–16 caracteres, sem palavras reservadas (admin, gm, mod, suporte, staff, Grande Mestre…), sem copiar o nome/usuário de outra conta. Os nomes padrão (ex.: "Seiya") podem se repetir |
| PvP | Dano até 500.000 e HP informados pelo atacante/alvo | Dano ≤ 30× o ATK real do personagem; HP ≤ 3× o HP real (folga para talentos/buffs). Abates de PvP contados só pelo servidor |
| Token de login | Nunca expirava, não dava para cancelar | Vale 30 dias, renovado ao abrir o jogo. **Trocar a senha** (Conta → 🔒) derruba todas as outras sessões. Tokens antigos, sem validade, só valem até 15/12/2026 (são renovados sozinhos antes disso) |
| `TOKEN_SECRET` | Valor fixo público se a variável faltasse | Em produção o servidor **não sobe** sem um segredo de 24+ caracteres (nem com o valor de exemplo) |
| Limite por IP | Burlável enviando `X-Forwarded-For` falso | O cabeçalho só vale quando quem conectou é um proxy interno (Render/nginx); `TRUST_PROXY=false` desliga |

## Etapa 2 — guarda do save (`POST /api/save`)

A cada save o servidor compara com o save anterior **dele** e com o tempo
real decorrido:

| Campo | Limite |
| :--- | :--- |
| Nível / XP | Até **20×** mais rápido que a meta mais rápida de cada faixa em `data/pacing.json` (`targetHoursMin`). Ex.: 1→100 leva ≥ 1,4 h; 1→600, ≥ 40 h |
| Ouro | Melhor ouro por monstro perto do nível × 900 kills/h × 1,6 (venda de itens) × 20 |
| Fragmentos | 30/h × 20 |
| Estrelas / desbloqueio | Só se os fragmentos **e** o ouro do custo (`stars.json`) saíram do save |
| Missões | Bônus (níveis, ouro e fragmentos) pago uma vez por missão por Despertar; no máximo 3 missões novas por save |
| Despertar | +1 por vez e só se o nível 600 era alcançável; marcas limitadas ao ganho possível |
| Mapa / posição | Mapa precisa existir e o nível precisa liberar o portal; posição dentro do mapa |
| Cavaleiro ativo | Precisa estar desbloqueado |
| Abates de PvP | Valor do servidor (o do navegador é ignorado) |

- O tempo não usado fica num **banco de até 6 h**: recompensas grandes de uma
  vez (missão, baú, venda em massa) passam inteiras.
- Valores impossíveis são **cortados para o máximo possível** (o save não é
  recusado). O jogo recebe `corrections` e mostra no registro:
  "O servidor ajustou seu progresso…".
- O progresso offline continua sendo calculado pelo servidor; esse tempo não
  vira crédito extra para o navegador.
- Cada corte fica registrado no log do servidor (`[AntiCheat] conta: motivo`)
  e em `saveData._srv.flags`/`flagCount`, para facilitar banir reincidentes.
- Ajuste fino: `DEFAULT_TUNING` em `backend/src/anticheat/saveGuard.js` (`speedFactor`,
  `bankCapSec`, taxas de ouro/fragmentos).

Simulação no teste: jogadores honestos a 1×, 5× e 12× a meta do pacing,
salvando a cada 15 s por 4 h, **nunca** são cortados.

## Etapa 3a — itens, equipamentos, materiais e poções (`backend/src/anticheat/itemGuard.js`)

As rotas da Ferraria (`/api/craft/forge`, `upgrade-rarity`, `enhance`,
`transmute`) já rodavam no servidor. O buraco era o `POST /api/save`, que
aceitava qualquer mochila. Agora, a cada save:

| O quê | Regra |
| :--- | :--- |
| Peça de conjunto | Só conjuntos de `craft_sets.json`. Pégaso só as 5 peças iniciais |
| Duplicatas | Cada peça só pode ser forjada 1 vez e consome a do conjunto anterior, então existe **no máximo 1 peça por conjunto/slot**. Clones (mesmo ID ou ID novo) são removidos |
| Atributos | ATK/DEF/HP, regeneração e preço de venda ≤ fórmula da forja para a raridade e o fortalecimento (+0…+5) da peça. O nível exigido é sempre o do conjunto. Campos extras (ex.: `critChance`) são apagados |
| Peça nova fora das rotas do servidor (forja local) | Vale só com o nível do conjunto, o conjunto anterior 5/5, a peça anterior do slot consumida e a receita paga (materiais **e** ouro). A forja rola até Épico; Lendário só com o aprimoramento pago |
| Aprimorar / fortalecer local | O custo em ouro entra no orçamento de ouro; o que não couber é desfeito (a peça volta ao que o servidor tinha) |
| Peças antigas sem conjunto | Mantidas se já estavam no servidor, sem poder ser turbinadas; criadas no navegador são removidas |
| Materiais | Contados em "equivalente de tier 1" por conjunto (transmutar 3→1 mantém o valor). Ganho ≤ 5.000 kills/h × chance de cada tier × 1,5 (sorte, mini-chefes, canal PvP), banco próprio de até 6 h, **só de conjuntos cujos monstros o nível já alcança**, + recompensas de missões novas. Sangue de Cavaleiro (12 Casas): ≤ 30 + 40/h |
| Poções | Ganho grátis ≤ 0,25 por kill + recompensas de missão + 10; o resto conta como compra na loja (preço × quantidade) e precisa caber no ouro |
| Equipado | Peça acima do nível volta para a mochila |
| Progresso da Ferraria | `craftedSlots`/`completedSets` refeitos a partir do que o servidor já tinha + peças que existem de fato |

- Save parcial (sem `equipment`/`materials`/`consumables`) não apaga nada.
- Peça nova inválida devolve a peça que o servidor conhecia naquele slot.
- O jogo recebe as correções (`equipment`, `inventory`, `materials`,
  `consumables`, `craftStats`) e avisa no registro.
- Simulação no teste: farm honesto a 1.500 kills/h por 1 h (drops reais de
  `rollCraftMaterialDrops`/`rollMonsterDrops`), salvando a cada 15 s, **nunca**
  é cortado; forja/aprimoramento/fortalecimento/compra locais honestos passam
  sem nenhuma correção.

## Etapa 3b — registro de abates no servidor (`backend/src/anticheat/killLedger.js`, opção A)

O combate continua no navegador (resposta instantânea, funciona com quedas
curtas de internet), mas **XP, ouro, materiais e poções só valem se vierem de
abates que o servidor aceitou**.

**Como funciona**

1. Cada abate entra numa fila no navegador (`NetworkSync.reportKill`:
   monstro, mapa, horário). A fila é enviada em lote para `POST /api/kills` a
   cada ~10 s e **sempre antes de salvar** (se o envio falhar, o save espera
   — assim um abate legítimo nunca é cortado por instabilidade).
2. O servidor confere cada abate:
   - o monstro existe naquele mapa (mesmos spawners do jogo: `data/spawns` +
     `maps.js`, Casas com o multiplicador de `pacing.json`);
   - o nível do save (mais o XP já registrado) libera o mapa — nível mínimo
     calculado pelo caminho de portais a partir do Santuário (Rodório 15,
     Asgard 35, Ilha 60, Caverna 100, Escadaria 250, Casas 265–440, Elísios
     450);
   - **vazão do respawn**: cada tipo de monstro tem um "balde" com a
     população do mapa que se reenche no respawn mais rápido possível × 1,25.
     Ao entrar num mapa a população nasce cheia (no máx. 1×/min por mapa);
     trocar de mapa exige 6 s. O horário enviado pelo navegador só serve para
     abates do avanço rápido (aba em 2º plano até 30 min): ele nunca volta no
     tempo, então não aumenta a vazão total;
   - Guardião dos 500 abates só depois de 500 abates aceitos naquele mapa;
     Grande Mestre no máximo 1× a cada 10 min.
3. Para cada abate aceito o servidor soma, com as fórmulas do `engine.js`, o
   **máximo** que ele pode render: XP (diferença de nível, chefe ×1,5,
   mini-chefe ×1,15, PvP ×2 se a conta está num canal PvP, bônus meta máximo
   +60%), ouro (+ loot de ouro das Casas para chefes de Casa), materiais
   (média + variância por set, como `rollCraftMaterialDrops`), poções
   (`rollMonsterDrops`) e o ouro da venda automática desses drops.
4. Esse crédito fica em `saveData._srv.ledger`. No `POST /api/save`
   (`saveGuard.js` + `itemGuard.js`) o ganho de XP/ouro/materiais/poções não
   pode passar do crédito (+ missões, + venda do que já estava salvo, + uma
   folga mínima). Os tetos por tempo das etapas 2/3a continuam valendo juntos.
5. O crédito usado é descontado e o que sobra **decai 30% a cada save**, para
   que a folga das estimativas máximas não vire estoque para trapaça.
   - **Materiais raros:** o teto por set é *média + 4 desvios* **mais** uma
     folga de até 2× o maior drop possível naqueles abates (chance baixa e
     valor alto não seguem a curva normal: dois drops raros na mesma janela
     cortavam ~2% das sessões honestas de 2 h). A parte usada dessa folga vira
     dívida em `ledger.matDebt` que se paga com o tempo (τ = 10 min), então
     salvar a cada 2 s não multiplica a folga; sem abates registrados não há folga.
6. Contas antigas: o primeiro save depois da atualização liga o registro
   (vale o teto por tempo); a partir do segundo, vale o registro.
7. Tempo fora do jogo (> 30 min de suspensão) com conta online agora é
   calculado pelo servidor (`/api/offline-progress`), não pelo navegador.

**Testes** (`tests/killLedger.test.js`, 10 testes; a simulação honesta usa
semente fixa e foi conferida com 550 sementes diferentes, zero cortes): 5.000 abates de uma vez →
só a população do mapa passa; ritmo honesto aceito 100%; monstro de outro
mapa / mapa acima do nível / Guardião sem 500 abates recusados; **2 h de jogo
honesto** (1.440 abates/h, drops reais, missões) com save a cada 15 s →
**zero** cortes; nível/ouro/materiais/poções sem abates → cortados; crédito
decai; sorte com material raro passa sem a folga se multiplicar; venda de itens salvos rende ouro; HTTP `/api/kills` + `/api/save`;
`network.js` envia os abates antes do save.

Correção junto: o "nível mínimo do mapa" usado pela guarda olhava só o portal
de destino — como os portais de volta têm requisito 1, quase todo mapa
aparecia como liberado no nível 1. Agora é o caminho de portais.

## Etapa 3c — abates PvP que contam no ranking (`backend/src/anticheat/pvpGuard.js`)

O abate em canal PvP continua acontecendo normalmente (dano, morte, aviso). O
que muda é se ele **soma no ranking "PvP (Abates)"**. Não soma quando:

| Regra | Motivo |
| --- | --- |
| Atacante e vítima com o **mesmo IP** (última rede vista em `/api/presence` ou `/api/world/sync`) | duas contas da mesma pessoa/rede |
| Vítima com nível **< 50%** do atacante **e** 20+ níveis abaixo | farm de personagem fraco |
| O **mesmo par** atacante→vítima já pontuou nos últimos **30 min** | repetir a mesma vítima |
| A **mesma vítima** já rendeu **3 pontos** (de qualquer atacante) nos últimos 30 min | rodízio de atacantes |

A resposta de `/api/world/attack` traz `counted: false` e `countReason` quando o
abate não pontua, e o servidor registra `[AntiCheat] PvP: ...` no log.
Simulação: 200 abates seguidos em uma conta alternativa durante 1 h → no máximo
2 pontos. Testes: `node tests/pvpGuard.test.js` (7 casos) e
`tests/worldApiAuth.test.js` (abate real entre duas contas da mesma rede).

## O que AINDA dá para burlar

1. **Bot que informa abates plausíveis**: um programa pode mandar abates no
   ritmo máximo do respawn sem jogar de verdade. Ele ganha no máximo o que um
   jogador perfeito ganharia limpando o mapa inteiro sem parar — não mais.
   Próximo passo possível: conferir o dano do personagem (TTK mínimo por
   monstro) e cruzar com a posição enviada em `/api/world/sync`.
2. Fragmentos, constelações, Casas (bônus) e Sagas ainda usam só os tetos por
   tempo. A raridade de uma forja local (sem internet) não pode ser
   conferida: aceita-se até Épico.
3. PvP: contas alternativas em redes **diferentes** (ex.: celular no 4G) ainda
   rendem até 1 ponto a cada 30 min por par (etapa 3c).
