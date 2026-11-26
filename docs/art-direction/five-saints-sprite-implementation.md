# Implementação visual dos cinco Cavaleiros

## Spritesheets

O cliente já possui uma spritesheet independente de 384 × 384 px para cada personagem em `web-export/assets/remake/personagens/`:

- `pegasus.png`
- `dragon.png`
- `cygnus.png`
- `andromeda.png`
- `phoenix.png`

Cada folha usa uma grade 4 × 4 com células 96 × 96 px. O motor mantém o recorte por direção e pose, com fallback para as folhas originais caso um asset de remake falhe ao carregar.

## Animações em jogo

- Coluna 0: repouso.
- Colunas 1 e 2: passos alternados durante movimento.
- Coluna 3: ataque.
- Linhas: quatro direções do personagem.
- A aura do despertar é renderizada em camada separada para preservar a leitura da armadura.

## Assinaturas de combate

O feedback visual de golpes e combos agora distingue os cinco Cavaleiros:

- **Pégaso:** arco meteórico azul e rastro duplo.
- **Dragão:** energia verde sinuosa com curva de dragão.
- **Cisne:** cristais geométricos e arco de gelo.
- **Andrômeda:** corrente segmentada magenta.
- **Fênix:** arcos de fogo e penas/raios em leque.

Combos altos ampliam alcance, brilho e partículas do golpe. Isso é apenas feedback visual: dano, custo de Cosmo, recarga e duração dos buffs permanecem inalterados.

## Qualidade de pixel

O pipeline de preparação usa nearest-neighbor para evitar blur e pixels intermediários. O motor desativa suavização ao desenhar os quadros.

## Validação

O teste `tests/fiveSaintsSpriteImplementation.test.js` verifica a presença dos cinco assets, as referências do manifesto e as assinaturas visuais específicas.
