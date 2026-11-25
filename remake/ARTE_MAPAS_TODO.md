# TODO — Remake dos Mapas Grandes (decisões do usuário, aguardando execução)

Estado: **pausa** (prioridade foi a correção mobile). Este arquivo preserva as
decisões tomadas para retomar sem re-discutir.

## Decisões fechadas (não reabrir)

1. **Rodório**: opção **A** — usar as 41 peças recortadas; descartar as 6
   vinhetas com céu. ✅ FEITO: vinhetas (`rodorio_fundo_001..006`) movidas para
   `remake/arte_extra/rodorio_vinhetas/` (não usar em mapas).
2. **Poseidon**: descartar os 7 mini-dioramas da linha 4. ✅ FEITO:
   `poseidon_estrutura_010..014` + `poseidon_vegetacao_001..002` movidos para
   `remake/arte_extra/poseidon_dioramas/`.
3. **Jamir**: **manter isométrico 45°** (o chão escalonado da própria sheet
   `jamir_piso_001/002` deixa o mapa coeso).
4. **Coliseu**: arena em **ferradura aberta ao sul, com portões** (arquibancada
   curva ao norte; portões laterais/norte). Não gerar arcos SO/SE.
5. **Paleta**: trocar a redução de 64 cores por **256** no pipeline. ✅ FEITO:
   `scripts/preprocess_map_sheets.py` (`palette_colors=256` nos 4 pontos) —
   **pendente rodar o preprocess completo** para regenerar os 13 atlas + manifesto.
   Prancha de QA antes/depois (2 sheets): `remake/preprocessado/qa_paleta/qa_paleta_antes_depois.png`.
6. **Tamanho dos mapas (NÃO compactos)**: farm/hubs ≈ **96×64 tiles**; arenas de
   boss ≈ **48×40 tiles**. As refs de `remake/referencias/` são pequenas; usar as
   imagens anexas `mapa_grande_*.png` (Hades, Ilha da Rainha, Jamir, Poseidon,
   Asgard, Elísio) como guia de layout, zonas (segura, farm, boss, saídas) e
   densidade de objetos.

## Ordem de execução combinada

1. **Santuário de Atena primeiro** → mostrar o resultado → só depois os demais:
   dozecasas, grandemestre, coliseu, colinaestrelas, hades, asgard, elisio,
   ilharainha, poseidon, jamir, rozan, rodocrio (rodorio).
2. Cada mapa: atlas próprio já existe (`web-export/assets/remake/atlases/<mapa>_atlas.png`
   + JSON com anchor `foot_center` e footprint de colisão por peça em
   `web-export/data/maps/preprocessed_atlas.json` → regenerar após rodar o preprocess 256).
3. Integração no jogo: o engine carrega mapas procedurais via `web-export/js/maps.js`
   (`WorldMaps.getMap`) com terreno por nome, layers (ground/groundDecor/structures/
   props/ysort), spawners, portais, safeZones, giantLandmarks. Um mapa remake
   precisa expor essa MESMA estrutura (grid + colisão + portais nas coords
   preservadas, ex. Santuário: portal vila (42,2) e (93,19) e portal casas (48,68),
   startTile (19,20), trainers (4/7,17/21)).

## Pendências do dia (registro)

- [ ] Rodar `python3 scripts/preprocess_map_sheets.py` (agora 256 cores) → regenera
      atlas + `preprocessed_atlas.json` + `qa_sheets` (depende numpy/scipy/PIL — já instalados).
- [ ] Montar o Santuário grande 96×64 com as peças e mostrar.
- [ ] Demais mapas na ordem acima.
- Arte meta pendente de rodadas anteriores (cap de 10 imgs): emblemas zodiacais
  12×3, sprites dos 12 bosses dourados + GM (160×160, com sprite base anexado),
  camadas de armadura por personagem, ícones totem, strips de efeito,
  figuras de constelações, inimigos por saga, props da forja de Jamir.
