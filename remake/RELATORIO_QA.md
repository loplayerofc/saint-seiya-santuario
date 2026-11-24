# Revisão visual incremental — 23/11/2026

- Suite JavaScript completa, teste de imagens Python e `git diff --check` passaram. O teste de extrusão confere bordas e cantos com pixels sintéticos.
- No navegador isolado: escalas físicas inteiras e zoom foram exercitados em 1440×900/DPR 1, 1000×700/DPR 1,25 e 390×844/DPR 3, sem erros de página; houve inspeção adicional do Santuário, mercado de Rodório e Peixes, sem o modal de recompensas. As 12 Casas foram carregadas em ordem com bypass de nível; isso não testa a travessia normal. A ordenação à frente e atrás de uma oliveira foi instrumentada e a copa duplicada estava ausente.
- O buff de Pégaso foi acompanhado em 920 quadros, 316 em movimento, sem desalinhamentos na instrumentação; os outros quatro buffs não foram inspecionados novamente depois da mudança comum.
- Em DPR 1,25, dois cliques instrumentados em níveis distintos de zoom chegaram às coordenadas previstas; os cinco modos de qualidade, o controle de pós-processamento e o decréscimo do fade foram acionados sem erros de página. A verificação usa eventos sintéticos e não substitui testes manuais.
- Ainda faltam verificação abrangente de cliques, zoom e transições em dispositivos reais, inspeção visual de todas as áreas e combate em todas as qualidades. As novas texturas não foram auditadas sistematicamente quanto a emendas; as Casas continuam usando grande parte do cenário anterior. O teste de navegador usa SwiftShader e não comprova 60 FPS nem desempenho em 4K.

---

# Atualização — correções e otimização

A seção abaixo registra a varredura original; os itens de Battle List, sincronização visual e integração PvP nela descritos foram corrigidos nesta atualização.

- Battle List usa o container correto, escapa os IDs e permite selecionar monstros, NPCs e jogadores pela chave de conta. Em PvP também é possível selecionar o jogador pelo mapa; o alvo recebe contorno.
- O cliente usa a API HTTP existente para ataques e efeitos, expõe os callbacks de recebimento e envia o estado de movimento correto. Em teste com dois navegadores separados e contas descartáveis, ambos se enxergaram, a seleção pela lista funcionou, um ataque básico foi aceito e o outro cliente recebeu dano e evento visual.
- Os endpoints de sincronização, ataque, efeito e saída exigem token; a identidade vem do token e uma conta não pode remover outra via `key`. Isso encerra a impersonação anônima testada antes, mas **não torna o PvP seguro**: o servidor ainda confia em dano, HP, posição e outros dados enviados pelo cliente. São necessárias validação autoritativa e revisão de segurança antes de uso competitivo ou produção. As chamadas anônimas antigas a esses endpoints deixam de funcionar; a página de jogo já exige conta.
- Não se conta outra derrota contra alvo já derrotado e hits pendentes são descartados ao sair ou expirar. O texto da interface foi alinhado ao multiplicador 2,0 já existente, sem mudar XP ou drop. O teste de bônus consulta agora o motor, em vez de usar apenas uma constante independente.
- Imagens são carregadas em até quatro tarefas simultâneas com fallback original e liberação de URLs temporárias. O cache de chunks passou a ter limite LRU adaptado à área visível, para conter memória sem descartar chunks ainda na tela. O padrão de quadros para novas configurações passou a ser VSync; quem já escolheu uma opção mantém sua preferência e ainda pode selecionar sem limite. Nenhum sprite foi suavizado para isso.
- Novos testes: `tests/clientWorldIntegration.test.js` e `tests/worldApiAuth.test.js`, além de regressões para morte repetida e limpeza de hits em `tests/worldInstances.test.js`. Todas as suítes JavaScript, o teste visual Python e `git diff --check` passaram. O fallback de Pégaso e terreno voltou a ser testado no navegador com falhas simuladas.

### Limites da otimização

O Chromium headless de testes usa SwiftShader (renderização em software), tem variação alta e não substitui medições em aparelhos reais. Em uma comparação na mesma sessão a 1200×800, o VSync após aquecimento apresentou aproximadamente 15 quadros/s e o modo sem limite aproximadamente 10 quadros/s apresentados; outra amostra VSync ficou muito mais baixa. Não é evidência de ganho consistente nem garantia de fluidez. Uma medição pontual de entrada ficou em torno de 2,5 s antes e depois do carregamento concorrente no servidor local; não demonstra ganho estatístico e não representa uma rede real. É preciso testar em navegadores com GPU, celulares e computadores de diferentes capacidades, sob combate e carga, antes de prometer desempenho.

A possível inconsistência da penalidade de treino (`xp` versus `points`) permanece pendente de reprodução e decisão; não foi alterada para não mudar regras de progressão sem validação. Também permanecem os limites de cobertura visual e gameplay descritos abaixo.

---

# Varredura original — servidor isolado

Data da execução: 23/11/2026. Os testes foram feitos em servidor local de desenvolvimento, com diretório de dados temporário e contas criadas para teste; não foram usados dados de jogadores reais. Não foram modificadas as regras de combate ou progressão nesta varredura.

## O que foi verificado

- **Mapas:** os 18 mapas indexados, inclusive Caverna Secreta, foram carregados no navegador. Para acessar áreas de alto nível sem avançar uma conta real foi usado `forceBypass` em teste, portanto isso não valida a progressão normal ou a travessia de cada portal. Uma auditoria estrutural reproduzível (`node tests/worldMapAudit.test.js`) verificou os 18 mapas, 38 destinos de portais, 1.389 spawners e as grades de colisão: destinos dentro dos limites, spawners dentro do mapa e fora de colisão sólida. Isso não prova que todos os caminhos são alcançáveis durante o jogo.
- **Monstros:** os 58 templates de `monsters.json` foram encontrados em spawners, com região válida e nível/HP positivos. As casas também possuem criaturas geradas por código. Não houve batalha individual nem inspeção visual individual de cada monstro ou boss.
- **Gráficos:** testes verificaram dimensões das folhas, transparência, 80 quadros de personagens, 60 linhas de habilidades e conservação dos quatro sprites antigos. Testou-se no navegador o fallback dos assets de personagem Pégaso e terreno, simulando falha dos arquivos novos. Capturas foram conferidas em algumas regiões; não foi realizada inspeção visual exaustiva de cada tile, direção, animação, aura ou efeito. O mapeamento das habilidades é aproximado, conforme `README.md`.
- **Controles e comandos:** o personagem se moveu com a seta direita; o comando de chat `/debug` ativou o debug de combate. A página `/status` respondeu HTTP 200. O clique na Battle List falhou, conforme abaixo.
- **Persistência:** com conta temporária, um salvamento respondeu `cloud` e uma leitura da nuvem retornou dados. Isso não é um teste de duração, restauração após reinício ou concorrência.
- **Habilidades:** 60/60 acionamentos de habilidades foram aceitos em ensaio instrumentado com nível e estrelas elevados, sem exceções JavaScript. A sequência rápida gerou 31 respostas HTTP 429 de telemetria: não representa uso normal nem confirma fidelidade visual de cada efeito.
- **Suítes:** todos os testes `tests/*.test.js`, `python3 tests/remakeVisual.test.py` e `git diff --check` passaram. O teste novo de mapas cobre dados estruturais, não gameplay completo.

## Falhas e riscos encontrados na varredura original

1. **Crítico — identidade e dano PvP confiados ao cliente.** Em `backend/server.js`, `/api/world/sync`, `/attack` e `/cast` aceitam identidade enviada no corpo quando não há autenticação; `backend/worldInstances.js` aceita dano informado pelo cliente. Em servidor descartável, duas contas foram registradas e sincronizadas com token; uma requisição de ataque sem token, informando o nome de uma delas, retornou HTTP 200 e aplicou 10.000 de dano à outra. Não colocar o PvP em produção sem corrigir autenticação, validação de ações e autoridade de dano no servidor; a solução precisa considerar o modo visitante e compatibilidade.
2. **Alto — ataques e efeitos PvP não chegam corretamente pelo cliente.** `NetworkSync.attackPeer` e `castPeerFx` chamam `apiRequest`, que não está definido nesse arquivo: ambos reproduziram `ReferenceError` em navegador online. Além disso, `GameEngine.selectPeer`, `onPeerIncomingHits` e `onPeerFxEvents` não aparecem na API pública, embora `worldSync.js` espere os callbacks; eles estão dentro do objeto passado a `CombatManager.tick` em `engine.js`. A tentativa de jogar com duas sessões de navegador não foi concluída por falha de inicialização da segunda sessão; o teste de ataque acima foi feito via HTTP, não comprova um duelo completo no navegador.
3. **Alto — Battle List não seleciona.** A lista renderiza em `battle-list-entries`, mas `battleListUI.js` procura `battle-list-items` para registrar o clique. Em navegador, uma linha de monstro foi exibida, mas o clique não selecionou o alvo. A seleção de jogadores também precisa ser revista: a lista usa nome no ID, enquanto os peers possuem chave de conta.
4. **Médio — animação de movimento remoto.** No ensaio de teclado, `player.moving` ficou verdadeiro enquanto `vx` e `vy` permaneceram zero; `WorldSync.buildPayload` usa `vx || vy`, então envia `moving: false` durante esse movimento.
5. **Médio — informação inconsistente sobre bônus PvP.** O motor aplica multiplicador 2,0 para XP e chance de drop, mas partes da interface e comentário dizem +50%. O teste `pvpBonus.test.js` testa sua própria constante 1,5, não o multiplicador do motor; sua aprovação não valida a regra efetiva. É necessário decidir qual regra é desejada antes de alterar a lógica.
6. **Médio — penalidade de treino sob suspeita.** `applyDeathPenalty` lê e modifica `xp` nos slots de treino, mas `trainingSystem.js` usa `points`. Necessário reproduzir morte e verificar persistência antes de alterar penalidades.

Na varredura original, as falhas foram registradas sem correção. Veja a atualização no início deste relatório para saber o que foi corrigido e o que ainda permanece pendente.

## Desempenho e limites

No Chromium headless do ambiente de testes, resolução 1440×900, no Santuário e após carregamento de mapas, uma amostra de aproximadamente 5 segundos produziu cerca de **5 FPS**, com percentil 95 de intervalo entre frames de aproximadamente **683 ms**. É um resultado ruim para esse ambiente, não uma medição de hardware de jogador: o navegador estava sem garantia de aceleração gráfica e a amostra é curta. Não há base para garantir bom desempenho. Repetir com navegador normal e GPU em máquinas fraca/média, dispositivos móveis, diferentes qualidades gráficas, combates com muitos efeitos e múltiplos jogadores, coletando FPS, percentis de frame time, memória, tráfego e tempos de carregamento.

Para qualidade de lançamento faltam, entre outros: sessões completas de progressão sem bypass, combates individuais e respawn dos monstros e bosses, portais e colisões percorridos manualmente, inspeção das texturas e animações em todas as direções, quedas/reconexão e restauração do save, PvP entre duas contas no navegador, auditoria de segurança após correção e teste de carga realista.
