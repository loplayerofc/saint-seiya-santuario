# Sprites originais para o remake

Cópias das sprites de personagens usadas pelo jogo no commit `9d0980462c5810f7744b655b1d706ed2565529ec`. Os arquivos nesta pasta são uma preservação independente: o jogo continua carregando as imagens originais de `web-export/assets/sprites/saints/`.

| Personagem | Arquivo preservado | Original no jogo | SHA-256 |
|---|---|---|---|
| Seiya de Pégaso | `pegasus.png` | `web-export/assets/sprites/saints/pegasus.png` | `e9e76eb29ac77e929748896b7cd7aceeb6cce16f4d0899a442a7ff279e2511a9` |
| Shiryu de Dragão | `dragon.png` | `web-export/assets/sprites/saints/dragon.png` | `87e577a9985ad0a4af580de4fe4211979ae44f994ac4fd46c9622edba1133a93` |
| Hyoga de Cisne | `cygnus.png` | `web-export/assets/sprites/saints/cygnus.png` | `2e1609d33e31b3b1fb9cd329d784f01bd907588a9e9343ca7bf1da929435c65e` |
| Ikki de Fênix | `phoenix.png` | `web-export/assets/sprites/saints/phoenix.png` | `4bc839efd3ba1d68a9051d68d70905e3cc8ce30fef8774df5b49e31398790f57` |

## Como o jogo utiliza as folhas

Cada PNG tem **384 × 384 pixels**, com uma grade de **4 × 4 quadros de 96 × 96 pixels**. As linhas, de cima para baixo, são: baixo, cima, esquerda e direita. As colunas, da esquerda para a direita, são: parado, caminhada 1, caminhada 2 e ataque. No jogo atual, o personagem local é desenhado em 68 × 68 pixels; jogadores remotos usam 64 × 64 pixels.

Referências: carregamento em `web-export/js/main.js`, configuração em `web-export/data/characters.json` e renderização em `web-export/js/engine.js`. Esta cópia contém apenas as folhas dos personagens; efeitos de habilidades, auras, retratos e ícones permanecem nos diretórios originais de `web-export/assets/`.
