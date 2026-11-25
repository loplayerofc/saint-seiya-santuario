# ASSET_REPORT — Pré-Processamento e Auditoria das 16 Sheets de Mapas

Este relatório documenta o pré-processamento completo executado **antes da montagem dos novos mapas compactos**, cobrindo remoção de fundo sem halos, recorte por bounding box do alpha, padronização para o tile de **64×64 px**, definição de âncoras no pé e footprints de colisão, deduplicação entre sheets e **sinalização de divergências de perspectiva, escala e estilo**.

---

## 1. Resumo Executivo e Arquivos Gerados

- **Sheets analisadas e limpas:** `16` folhas originais em `remake/fontes/mapas/*.webp` → salvas em PNG com alpha real em `remake/preprocessado/sheets_limpas/*.png`.
- **Peças brutas detectadas:** `688` → **Peças únicas após deduplicação:** **`658`** (`30` duplicatas exatas/quase-idênticas removidas; `13` pares simétricos espelhados mantidos e catalogados).
- **Recortes individuais (`<mapa>_<categoria>_<numero>.png`):** `remake/preprocessado/pecas/<mapa>/`.
- **Atlas empacotados por bioma (PNG + JSON):** `web-export/assets/remake/atlases/<mapa>_atlas.png` + `<mapa>_atlas.json` (com padding de 2 px e extrusão de borda nos pisos).
- **Manifesto mestre unificado (tamanhos, âncora no pé e colisão):** `web-export/data/maps/preprocessed_atlas.json`.
- **Pranchas visuais de QA (fundo escuro + pé ciano + caixa de colisão laranja):** `remake/preprocessado/qa_sheets/qa_<mapa>.png`.
- **Imagens-base de referência dos mapas compactos salvas em:** `remake/referencias/` (`6` referências).

---

## 2. Confirmação do Mapeamento de Sheets para Mapas

| Arquivo Fonte (`.webp`) | Res. Nativa | Fundo Removido | Mapa Confirmado (`<mapa>`) | Peças Brutas | Perspectiva Medida | Filtro / Escala (`64px`) | Status |
| :--- | :---: | :--- | :--- | :---: | :--- | :--- | :---: |
| `1795488762266-templos_zodiaco.webp` | `1374×1145` | Xadrez claro + grade | **`dozecasas`** (As 12 Casas do Zodíaco) | 24 | Top-down 3/4 frontal (ortogonal) | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795488945242-santuario_arquitetura.webp` | `1817×2272` | RGBA + preto (`Atena`) | **`santuario`** (Santuário de Atena) | 62 | Top-down 3/4 frontal (ortogonal) | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795489056807-relogio_fogo.webp` | `1024×1536` | Xadrez claro + grade | **`santuario`** (Santuário de Atena (Relógio de Fogo)) | 12 | 3/4 com base em ângulo isométrico (~30°) | Lanczos Premult + Paleta 64c | ⚠️ Atenção: Leve ângulo oblíquo |
| `1795489016152-sala_grande_mestre.webp` | `1448×1086` | Xadrez claro + grade | **`grandemestre`** (Salão do Grande Mestre) | 41 | Top-down 3/4 frontal (ortogonal) | Lanczos Premult + Paleta 64c | ✅ Pronta (Composição + Módulos) |
| `1795489086859-arena.webp` | `1024×1024` | Xadrez claro + grade | **`coliseu`** (Coliseu / Arena Galáctica) | 32 | 3/4 curvo isométrico (apenas arcos superiores NO/NE) | Lanczos Premult + Paleta 64c | 🔶 Arcos parciais + duplicatas |
| `1795489173909-ruinas_cosmicas.webp` | `1152×864` | Xadrez claro + grade | **`colinaestrelas`** (Colina das Estrelas (Star Hill)) | 90 | Misto: pisos ortogonais + ruínas circulares/ilhas em 3/4 isométrico | Lanczos Premult + Paleta 64c | ⚠️ Atenção: Leve ângulo oblíquo |
| `1795489333250-vila_grega.webp` | `1437×1095` | Vinheta cinza-carvão RGBA | **`rodorio`** (Vila de Rodório) | 48 | Isométrica 45° (losango) + 6 vinhetas ilustrativas | Lanczos Premult + Paleta 64c | 🔴 Isométrica 45° + vinhetas com céu |
| `1795489498328-hades.webp` | `1402×1122` | Xadrez claro + grade | **`hades`** (Mundo dos Mortos (Hades)) | 56 | Top-down 3/4 com falésias chanfradas | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795489287497-muralha_hades.webp` | `1774×887` | Xadrez claro + grade | **`hades`** (Mundo dos Mortos (Muralha das Lamentações)) | 3 | Elevação frontal única (mural 8×4 fatiado) | Lanczos Premult + Paleta 64c | ⚠️ Landmark único (não modular) |
| `1795489559863-asgard.webp` | `1402×1122` | Xadrez claro + grade | **`asgard`** (Asgard) | 49 | Top-down 3/4 frontal (pilares rúnicos levemente isométricos) | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795489616177-elisios.webp` | `1374×1145` | Xadrez claro + grade | **`elisio`** (Campos Elísios) | 56 | Top-down 3/4 frontal | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795489733867-jamiel.webp` | `1536×1024` | Xadrez claro + grade | **`jamir`** (Jamir (Torre e Forja de Mu)) | 28 | Isométrica 45° (bases em losango) | Lanczos Premult + Paleta 64c | 🔶 Isométrica 45° |
| `1795489935382-rozan.webp` | `1376×768` | Xadrez escuro + grade sobreposta | **`rozan`** (Cinco Picos Antigos de Rozan) | 27 | Top-down 3/4 pixel art (montanhas de fundo em vista lateral) | Lanczos Premult + Paleta 64c | ⚠️ Grade sobreposta curada |
| `1795490511297-ilha_rainha.webp` | `1402×1122` | Xadrez claro + grade | **`ilharainha`** (Ilha da Rainha da Morte) | 56 | Top-down 3/4 orgânico | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795478143437-poseidon_terreno.webp` | `1254×1254` | Tiles cheios + grade azul | **`poseidon`** (Santuário Submarino de Poseidon (Terreno)) | 64 | Top-down 3/4 ortogonal (tileset puro) | Lanczos Premult + Paleta 64c | ✅ Padrão (Pronta) |
| `1795479514405-objetos_mistos.webp` | `1184×880` | Magenta sólido (`#e52b90`) | **`poseidon`** (Poseidon & Props Mistos Multi-Bioma) | 40 | Bases isométricas + linha 4 em escala de mini-ícone de mapa-múndi | Lanczos Premult + Paleta 64c | 🔴 Escala mista / miniaturas |

> **Nota sobre `1795489056807-relogio_fogo.webp` ("Colunas altas azuis e douradas"):** Confirmado visualmente pelos brasões zodiacais na base e pelas **12 piras azuis que vão se apagando de 12 até 1** — trata-se da **Torre do Relógio de Fogo do Santuário / 12 Casas**, não de colunas submarinas de Poseidon. Para **Poseidon**, as colunas, tridentes, corais e pisos vêm de `1795478143437-poseidon_terreno.webp` + `1795479514405-objetos_mistos.webp` (exatamente como na sua prévia `ref_poseidon_submarino.webp`).

---

## 3. Sheets e Peças Sinalizadas para Sua Decisão (Ajustar, Regerar ou Descartar)

O padrão dominante do projeto (usado em **Santuário de Atena**, **12 Casas**, **Salão do Grande Mestre**, **Hades**, **Asgard**, **Elísio**, **Ilha da Rainha da Morte** e **Poseidon Terreno**) é **Top-Down 3/4 Frontal Ortogonal** sobre grid de **64×64 px**. As sheets abaixo apresentam diferenças importantes:

### 🔴 3.1. `1795489333250-vila_grega.webp` → **Rodório (`rodorio`)**
1. **Perspectiva Isométrica 45° (Losango):** Todas as casas brancas, igreja, barracas de feira, carroças e fontes estão rotacionadas a 45° (quinas apontando para baixo), divergindo das estruturas frontais do Santuário.
2. **6 Células são Cenários Pintados Inteiros (com céu azul e mar embutidos), não sprites isolados:**
   - `rodorio_fundo_001` e `rodorio_fundo_002` (vielas em perspectiva com céu ao fundo — células `(4,1)` e `(5,1)`)
   - `rodorio_fundo_003` e `rodorio_fundo_004` (terraços com mar/céu ao fundo — células `(2,3)` e `(5,3)`)
   - `rodorio_fundo_005` e `rodorio_fundo_006` (encostas costeiras completas — células `(0,5)` e `(7,5)`)
3. **Salto de Escala Interno:** A peça `rodorio_objeto_009` (célula `(3,3)`) agrupa 4 tendas em miniatura (~40% do tamanho das tendas individuais).
- **Opções para você decidir:** *(A)* Usar apenas as 41 peças recortadas num mapa compacto estilo vila isométrica e descartar as 6 vinhetas com céu; ou *(B)* Regerar Rodório em vista Top-Down 3/4 frontal.

### 🔴 3.2. `1795479514405-objetos_mistos.webp` → **Poseidon & Props Mistos (`poseidon`)**
1. **Linha 4 inteira em escala de Miniatura de Mapa-Múndi (~1:15):** As células `(1,3)` a `(7,3)` (`poseidon_estrutura_010`..`014` e `poseidon_vegetacao_001`..`002`) representam uma montanha nevada inteira com templo, um bosque inteiro de pinheiros e um vulcão em miniatura sobre losangos — **escala incompatível** com um personagem andando ao lado.
2. **Bases Isométricas 45°:** Os pedestais de colunas, tridentes e ruínas das linhas 1, 3 e 5 têm base em losango (na sua prévia de Poseidon eles funcionam bem sobre o piso quadriculado, exceto os mini-dioramas da linha 4).
- **Recomendação:** Manter as 31 peças de Poseidon (colunas, tridentes, cristais, corais, concha, âncora, estátua, braseiros e altar vermelho/dourado) e **descartar os 7 mini-dioramas da linha 4**.

### 🔶 3.3. `1795489733867-jamiel.webp` → **Jamir (`jamir`)**
- **Perspectiva 100% Isométrica 45°:** Todos os blocos de rocha avermelhada, fornalha, bigorna, mesas de reparo de armadura, torre de Mu e pontes pênseis estão em projeção isométrica 45°.
- **Observação importante:** Como mostrado na sua imagem-base de **Jamir**, quando o mapa inteiro de Jamir é montado com o próprio chão escalonado dessa sheet (`jamir_piso_001`/`002`), o resultado fica **visualmente coeso e lindo**! Só precisaria regerar caso você exija que Jamir tenha paredes ortogonais retas a 90°.

### 🔶 3.4. `1795489086859-arena.webp` → **Coliseu (`coliseu`)**
- **Faltam arcos inferiores + alta repetição:** Todos os segmentos curvos da arquibancada curvam apenas para o topo (`NO` e `NE`), sem peças curvas de fechamento sul (`SO`/`SE`), e 11 das 32 células eram cópias quase idênticas das linhas de cima (já deduplicadas).
- **Opções:** Montar o Coliseu como arena em ferradura aberta ao sul (com arquibancada curva ao norte e portões laterais/norte), ou gerar 2 arcos curvos inferiores.

### ⚠️ 3.5. Observações Pontuais Já Tratadas no Pré-Processamento
- **`1795489287497-muralha_hades.webp`:** É uma ilustração única (`1774×887`) fatiada em 8×4, não tiles repetíveis. Já curamos as linhas pretas internas e geramos `hades_estrutura_008` como **landmark único da Muralha das Lamentações** para o topo do mapa.
- **`1795489935382-rozan.webp`:** Tinha uma grade preta desenhada por cima da Rocha do Dragão, Cachoeira, Templos, Torii e Cerejeira. As linhas de grade foram curadas por interpolação antes do recorte, preservando todas as estruturas inteiras.
- **`1795489056807-relogio_fogo.webp` e `1795489173909-ruinas_cosmicas.webp`:** Leve rotação oblíqua (~30°) nas bases/ruínas circulares, porém encaixam bem como marcos sobre praças abertas.

---

## 4. Atlas Gerados, Escalas, Âncoras e Colisões

- **Escala-alvo do jogo:** `1 tile = 64×64 px`.
  - Pisos, água, lava, tapetes e céus: **`64×64 px`** (`1×1` tile).
  - Objetos pequenos/médios (braseiros, bigornas, cristais, ossadas, vasos, estandartes): **`64–96 px`** (`1×1` a `1.5×1.5` tiles).
  - Colunas, totens rúnicos, árvores e estátuas: **`64–128 × 96–160 px`**.
  - Estruturas médias e fachadas principais (casas, fornalhas, templos zodiacais, Valhalla, Cachoeira de Rozan, Rocha do Dragão): **`128–320 px`** (`2×2` a `5×4` tiles).
- **Âncora (`anchor`):** Calculada automaticamente no **centro do pé real da peça** (`foot_center`), pronta para ordenação de profundidade (*Y-sorting* quando o Cavaleiro passa na frente ou atrás de estruturas).
- **Footprint de Colisão (`collision`):** Concentrado nos `26%–48%` inferiores das estruturas/colunas/árvores/estátuas (com `passableArch: true` nos portões e arcos abertos) e `solid: false` em pisos, efeitos e fundos.

| Atlas (`<mapa>`) | Arquivo PNG | Dimensões do Atlas | Peças Únicas | Prancha de QA Visual |
| :--- | :--- | :---: | :---: | :--- |
| **`asgard`** | `web-export/assets/remake/atlases/asgard_atlas.png` | `1296×444` | **49** | `remake/preprocessado/qa_sheets/qa_asgard.png` |
| **`colinaestrelas`** | `web-export/assets/remake/atlases/colinaestrelas_atlas.png` | `2048×499` | **84** | `remake/preprocessado/qa_sheets/qa_colinaestrelas.png` |
| **`coliseu`** | `web-export/assets/remake/atlases/coliseu_atlas.png` | `1024×560` | **25** | `remake/preprocessado/qa_sheets/qa_coliseu.png` |
| **`dozecasas`** | `web-export/assets/remake/atlases/dozecasas_atlas.png` | `2048×520` | **24** | `remake/preprocessado/qa_sheets/qa_dozecasas.png` |
| **`elisio`** | `web-export/assets/remake/atlases/elisio_atlas.png` | `1024×524` | **56** | `remake/preprocessado/qa_sheets/qa_elisio.png` |
| **`grandemestre`** | `web-export/assets/remake/atlases/grandemestre_atlas.png` | `1024×415` | **36** | `remake/preprocessado/qa_sheets/qa_grandemestre.png` |
| **`hades`** | `web-export/assets/remake/atlases/hades_atlas.png` | `1032×879` | **59** | `remake/preprocessado/qa_sheets/qa_hades.png` |
| **`ilharainha`** | `web-export/assets/remake/atlases/ilharainha_atlas.png` | `1024×652` | **55** | `remake/preprocessado/qa_sheets/qa_ilharainha.png` |
| **`jamir`** | `web-export/assets/remake/atlases/jamir_atlas.png` | `1024×578` | **28** | `remake/preprocessado/qa_sheets/qa_jamir.png` |
| **`poseidon`** | `web-export/assets/remake/atlases/poseidon_atlas.png` | `1024×702` | **100** | `remake/preprocessado/qa_sheets/qa_poseidon.png` |
| **`rodorio`** | `web-export/assets/remake/atlases/rodorio_atlas.png` | `1024×822` | **48** | `remake/preprocessado/qa_sheets/qa_rodorio.png` |
| **`rozan`** | `web-export/assets/remake/atlases/rozan_atlas.png` | `776×713` | **27** | `remake/preprocessado/qa_sheets/qa_rozan.png` |
| **`santuario`** | `web-export/assets/remake/atlases/santuario_atlas.png` | `1024×857` | **67** | `remake/preprocessado/qa_sheets/qa_santuario.png` |

---

## 5. Relatório de Deduplicação (30 Duplicatas Removidas)

| Sheet da Duplicata Descartada | Categoria | BBox Origem `[x,y,w,h]` | Mantida Como (ID Canônico) | Diferença Média RGBA |
| :--- | :---: | :---: | :--- | :---: |
| `1795488945242-santuario_arquitetura.webp` | `coluna` | `[1205, 19, 89, 419]` | **`santuario_coluna_001`** (`1795488945242-santuario_arquitetura.webp`) | `0.02183` |
| `1795488945242-santuario_arquitetura.webp` | `objeto` | `[268, 1155, 146, 193]` | **`santuario_objeto_001`** (`1795488945242-santuario_arquitetura.webp`) | `0.01682` |
| `1795488945242-santuario_arquitetura.webp` | `objeto` | `[495, 1155, 146, 194]` | **`santuario_objeto_001`** (`1795488945242-santuario_arquitetura.webp`) | `0.0197` |
| `1795488945242-santuario_arquitetura.webp` | `objeto` | `[722, 1155, 146, 185]` | **`santuario_objeto_001`** (`1795488945242-santuario_arquitetura.webp`) | `0.03971` |
| `1795488945242-santuario_arquitetura.webp` | `objeto` | `[1640, 1154, 128, 194]` | **`santuario_objeto_004`** (`1795488945242-santuario_arquitetura.webp`) | `0.04109` |
| `1795488945242-santuario_arquitetura.webp` | `piso` | `[230, 1820, 221, 222]` | **`santuario_piso_002`** (`1795488945242-santuario_arquitetura.webp`) | `0.01501` |
| `1795488945242-santuario_arquitetura.webp` | `borda` | `[1163, 1846, 172, 174]` | **`santuario_piso_005`** (`1795488945242-santuario_arquitetura.webp`) | `0.01172` |
| `1795489016152-sala_grande_mestre.webp` | `objeto` | `[1276, 3, 164, 223]` | **`grandemestre_objeto_001`** (`1795489016152-sala_grande_mestre.webp`) | `0.01782` |
| `1795489016152-sala_grande_mestre.webp` | `estrutura` | `[907, 243, 358, 207]` | **`grandemestre_estrutura_002`** (`1795489016152-sala_grande_mestre.webp`) | `0.00809` |
| `1795489016152-sala_grande_mestre.webp` | `borda` | `[1088, 454, 177, 177]` | **`grandemestre_borda_002`** (`1795489016152-sala_grande_mestre.webp`) | `0.00826` |
| `1795489016152-sala_grande_mestre.webp` | `piso` | `[907, 635, 177, 177]` | **`grandemestre_piso_006`** (`1795489016152-sala_grande_mestre.webp`) | `0.0148` |
| `1795489016152-sala_grande_mestre.webp` | `objeto` | `[1103, 817, 144, 140]` | **`grandemestre_objeto_006`** (`1795489016152-sala_grande_mestre.webp`) | `0.02136` |
| `1795489086859-arena.webp` | `estrutura` | `[265, 44, 113, 167]` | **`coliseu_estrutura_002`** (`1795489086859-arena.webp`) | `0.04156` |
| `1795489086859-arena.webp` | `estrutura` | `[912, 316, 100, 138]` | **`coliseu_estrutura_007`** (`1795489086859-arena.webp`) | `0.02513` |
| `1795489086859-arena.webp` | `estrutura` | `[9, 543, 112, 156]` | **`coliseu_estrutura_001`** (`1795489086859-arena.webp`) | `0.02702` |
| `1795489086859-arena.webp` | `estrutura` | `[912, 563, 100, 136]` | **`coliseu_estrutura_007`** (`1795489086859-arena.webp`) | `0.02202` |
| `1795489086859-arena.webp` | `estrutura` | `[392, 795, 113, 141]` | **`coliseu_estrutura_011`** (`1795489086859-arena.webp`) | `0.03911` |
| `1795489086859-arena.webp` | `estrutura` | `[519, 786, 116, 155]` | **`coliseu_estrutura_012`** (`1795489086859-arena.webp`) | `0.04252` |
| `1795489086859-arena.webp` | `estrutura` | `[913, 798, 99, 137]` | **`coliseu_estrutura_007`** (`1795489086859-arena.webp`) | `0.01954` |
| `1795489173909-ruinas_cosmicas.webp` | `piso` | `[802, 206, 108, 89]` | **`colinaestrelas_piso_005`** (`1795489173909-ruinas_cosmicas.webp`) | `0.01472` |
| `1795489173909-ruinas_cosmicas.webp` | `piso` | `[914, 206, 109, 89]` | **`colinaestrelas_piso_007`** (`1795489173909-ruinas_cosmicas.webp`) | `0.01576` |
| `1795489173909-ruinas_cosmicas.webp` | `estrutura` | `[699, 485, 90, 84]` | **`colinaestrelas_estrutura_026`** (`1795489173909-ruinas_cosmicas.webp`) | `0.03011` |
| `1795489173909-ruinas_cosmicas.webp` | `estrutura` | `[137, 575, 92, 86]` | **`colinaestrelas_estrutura_026`** (`1795489173909-ruinas_cosmicas.webp`) | `0.033` |
| `1795489173909-ruinas_cosmicas.webp` | `objeto` | `[802, 672, 108, 79]` | **`colinaestrelas_objeto_005`** (`1795489173909-ruinas_cosmicas.webp`) | `0.01681` |
| `1795489173909-ruinas_cosmicas.webp` | `objeto` | `[914, 668, 109, 83]` | **`colinaestrelas_objeto_002`** (`1795489173909-ruinas_cosmicas.webp`) | `0.02642` |
| `1795490511297-ilha_rainha.webp` | `estrutura` | `[713, 821, 148, 151]` | **`ilharainha_estrutura_020`** (`1795490511297-ilha_rainha.webp`) | `0.04143` |
| `1795478143437-poseidon_terreno.webp` | `borda` | `[317, 630, 150, 151]` | **`poseidon_borda_002`** (`1795478143437-poseidon_terreno.webp`) | `0.04068` |
| `1795478143437-poseidon_terreno.webp` | `borda` | `[317, 943, 150, 151]` | **`poseidon_borda_017`** (`1795478143437-poseidon_terreno.webp`) | `0.04121` |
| `1795478143437-poseidon_terreno.webp` | `estrutura` | `[787, 943, 150, 151]` | **`poseidon_estrutura_001`** (`1795478143437-poseidon_terreno.webp`) | `0.03453` |
| `1795479514405-objetos_mistos.webp` | `estrutura` | `[897, 724, 124, 143]` | **`poseidon_estrutura_013`** (`1795479514405-objetos_mistos.webp`) | `0.03788` |

### Pares Simétricos Espelhados (Mantidos pois esquerda ≠ direita na montagem, total: 13)

- `santuario_estrutura_006` ↔ espelho horizontal de `santuario_estrutura_005`
- `santuario_estrutura_008` ↔ espelho horizontal de `santuario_estrutura_007`
- `santuario_estrutura_010` ↔ espelho horizontal de `santuario_estrutura_009`
- `santuario_estrutura_012` ↔ espelho horizontal de `santuario_estrutura_011`
- `grandemestre_piso_003` ↔ espelho horizontal de `grandemestre_piso_002`
- `grandemestre_piso_007` ↔ espelho horizontal de `grandemestre_piso_005`
- `grandemestre_borda_007` ↔ espelho horizontal de `grandemestre_borda_006`
- `colinaestrelas_piso_003` ↔ espelho horizontal de `colinaestrelas_piso_002`
- `colinaestrelas_piso_004` ↔ espelho horizontal de `colinaestrelas_piso_002`
- `colinaestrelas_piso_005` ↔ espelho horizontal de `colinaestrelas_piso_004`
- `colinaestrelas_piso_006` ↔ espelho horizontal de `colinaestrelas_piso_003`
- `colinaestrelas_piso_007` ↔ espelho horizontal de `colinaestrelas_piso_004`
- `poseidon_piso_037` ↔ espelho horizontal de `poseidon_piso_036`

---

## 6. Próximo Passo (Aguardando Sua Confirmação)

Assim que você me confirmar o que prefere fazer com as sheets/peças sinalizadas na **Seção 3** (especialmente **Rodório**, os **7 mini-dioramas de Objetos Mistos**, **Jamir isométrico** e os **arcos do Coliseu**), já partimos imediatamente para a **reconstrução dos mapas compactos, estruturados e visualmente densos** exatamente no estilo das 6 prévias que você enviou!
