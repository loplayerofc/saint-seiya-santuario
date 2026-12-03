# Relatório de Playthrough (conta teste PilotoR7) — 2026-12-03T02:32:29.774Z
Auth: register HTTP 201 → token ok
Conta: reusada (sem save ainda)
Prime save: HTTP 200 · nível 1 · correções: pvpKills,craftStats
→ Região alcançada: Santuário de Atena (req Nv.1) no nível 1 · 0.3 min de jogo
  batch 1: sanctuary_athena · lv 14 · aceitos 6/6 · 105s restantes
  batch 2: sanctuary_athena · lv 19 · aceitos 6/6 · 90s restantes
→ Região alcançada: Rodório & Vila de Jamiel (req Nv.15) no nível 19 · 0.8 min de jogo
  batch 3: death_forest · lv 25 · aceitos 6/6 · 75s restantes
  batch 4: death_forest · lv 31 · aceitos 6/6 · 60s restantes
  batch 5: death_forest · lv 35 · aceitos 6/6 · 45s restantes
→ Região alcançada: Terras Gélidas de Asgard (req Nv.35) no nível 35 · 1.5 min de jogo
  batch 6: asgard · lv 27 · aceitos 0/6 · 30s restantes
→ Região alcançada: Rodório & Vila de Jamiel (req Nv.15) no nível 27 · 1.8 min de jogo
  batch 7: death_forest · lv 31 · aceitos 6/6 · 15s restantes
  batch 8: death_forest · lv 35 · aceitos 6/6 · 0s restantes
Guarda de proeza: pedi 50 pontos após ~2 min de combate → servidor aceitou 2 (teto 1.5/min)
Abate em Campos Elísios (req 450) com nível 30: recusado ✓ · flags: {"mapa acima do nível":1}
Missão inicial (q_sanctuary_trial): HTTP 400 — Missão ainda não está concluída (0/35).
Ranking: PilotoR7 aparece (Nv.30) · 1 entradas

## Números da sessão
- Tempo jogado: 2.0 min · batches: 8 · abates aceitos: 42 · recusados: 6
- Nível final: 30 (XP 15123/19277) · ouro: 36468
- Saves aceitos: 8 · cortes de nível: 0
- XP/nível médio observado: 1.4 abates por nível


## Rodada 9 — Varredura + árvore com alocação rápida (2026-12-03)

1. **Árvore de atributos: chega de clicar 1 por 1** ⚡
   - Novo `allocateMaxLevels` (proezaSystem): um clique enche a corrente inteira até onde os pontos alcançam (economia idêntica ao clicar individual — mesmos custos).
   - **Shift+clique** em qualquer nó OU o botão **"⚡ Máximo: ON/OFF"** no rodapé da árvore alterna o modo.
   - Tooltip informa a dica; antitrapaça valida igualmente (investido ≤ conquistados — testado via `sanitizeIncomingSave` com histórico e com conta nova).
   - Descoberta do design: correntes de constelação pendem das universais (Fluxo/Respiração Nv.2 = ponte) — a alocação máxima respeita isso e explica quando falta conexão.

2. **Bugs achados na varredura e corrigidos:**
   - **Ritmo de Caça contava abates RECUSADOS** na sequência: spam de kills recusados inflava o multiplicador do próximo abate aceito. Agora só abate aceito mantém o ritmo (testado).
   - **Pico de Ritmo atravessava o dia**: o "pico do dia" do Contrato nunca resetava (conquistou ×1.25 uma vez → bônus para sempre). Agora reseta à meia-noite UTC (testado).
   - **Fetch de desafios sem backoff**: falha de rede na UI das Diárias re-martelava o servidor a cada render. Backoff de 30s mesmo em erro.
   - Teste do atlas (CI) com âncora desatualizada da r8 — corrigido preventivamente antes do CI.
   - Teste r9-flag: o teste unitário de árvore validava `G.guard` (caminho errado); corrigido para `sanitizeIncomingSave` (caminho real do /api/save).

3. **Verificação de ponta a ponta:** suíte 24/24 arquivos PASS (5 testes novos em tests/r9treeSweep.test.js) · playthrough de integração 2 min: 42/48 abates aceitos, regiões na ordem, guarda de proeza cortando 50→2, 0 cortes de nível.
