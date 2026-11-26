# Padrão de arte — sprites do Santuário

## Contrato técnico atual

- Cada personagem usa uma spritesheet PNG de 384 × 384 px.
- Grade de 4 colunas × 4 linhas, com células de 96 × 96 px.
- Linhas: Sul, Norte, Oeste e Leste.
- Colunas: repouso, passo 1, passo 2 e ataque.
- Fundo transparente; a sombra de chão é desenhada pelo motor.
- O ponto de apoio dos pés deve permanecer estável entre quadros.
- A silhueta e o centro de massa devem permanecer consistentes entre direções.

## Direção de arte aprovada

- Perspectiva 2D top-down em 3/4, legível em gameplay.
- Proporção humana adulta; cabeça pequena em relação ao corpo, sem chibi.
- Armadura reconhecível e fiel ao anime, com placas separadas e volumes definidos.
- Contorno escuro de pixel consistente, paleta controlada e clusters de sombra.
- Sem blur, antialiasing ou redimensionamento bilinear/Lanczos.
- Efeitos de Cosmo são camadas separadas da sprite base para não esconder a leitura da armadura.

## Pipeline

O redimensionamento de quadros agora usa nearest-neighbor. Isso evita criar pixels intermediários e mantém contornos nítidos quando as fontes precisam ser ajustadas às células de 96 × 96.

## Escopo ainda pendente

A troca do pipeline não equivale a redesenhar os personagens. As cinco artes finais precisam ser fornecidas/geradas como novas folhas 4×4, revisadas individualmente e só então substituídas em `web-export/assets/remake/personagens/`. A primeira folha a aprovar é Pégaso; os outros quatro devem seguir o mesmo padrão de proporção, escala e iluminação.
