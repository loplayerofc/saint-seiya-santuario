# Mobs provisórios e assets faltando

## 1. Mobs provisórios

| Mapa | Zona | Mob provisório | Mob desejado |
| :--- | :--- | :--- | :--- |
| Santuário de Atena | — | nenhum (só mobs existentes de `sanctuary_athena`) | — |

Para trocar um mob, mude o `monsterId` em `web-export/data/spawns/<mapa>.json`. Stats, drops e XP vêm de `monsters.json` e não foram alterados.

## 2. Sprites que faltam para o Santuário ficar 100% no estilo remake

Hoje o mapa mistura peças do atlas remake (`santuario_*`, arte nova) com props antigos de 64 px (árvores, pedras, bonecos, bigorna, túmulos, penhasco). A lista abaixo está em ordem de impacto visual.

### Padrão de entrega (vale para todos)
- **Formato:** PNG com **transparência real**. Sem quadriculado, grade ou fundo colorido pintado na imagem.
- **Arquivos:** **um arquivo por peça**, com o nome da tabela (ex.: `santuario_bigorna.png`).
- **Grade:** 64 × 64 px por tile. Peças maiores em múltiplos de 64 (ex.: 128 × 192).
- **Vista:** a mesma do atlas atual, 3/4 de cima, com a luz vindo do canto superior esquerdo.
- **Paleta:** mármore creme, dourado e tapete vermelho, como em `web-export/assets/remake/atlases/santuario_atlas.png`.
- **Âncora:** o pé (base) do objeto fica na **borda inferior** da imagem, sem sombra pintada no chão (o jogo desenha a sombra).
- **Onde entregar:** envie os PNGs na conversa; eu recorto, gero o atlas em `web-export/assets/remake/atlases/` e encaixo.

### Prioridade alta (resolvem o que ainda parece "sem nexo")

| # | Nome do arquivo | Tamanho | O que é / onde entra |
| ---: | :--- | :--- | :--- |
| 1 | `santuario_transicao_grama_terra.png` | 4 × 4 tiles (256 × 256) | Autotile de 16 peças grama↔terra (bordas, cantos internos e externos). Substitui a borda serrilhada da trilha de caça e dos pátios de treino. |
| 2 | `santuario_transicao_grama_pedra.png` | 4 × 4 tiles | Mesmo esquema, grama↔calçamento de pedra (estradas, Pátio dos Espelhos, Ruínas). |
| 3 | `santuario_borda_espelho_agua.png` | 3 × 3 tiles (9-slice) | Borda de mármore para os espelhos d'água (cantos, lados e centro com água). Hoje a água encosta direto na pedra. |
| 4 | `santuario_balaustrada_reta.png` + `_canto.png` + `_ponta.png` | 64 × 96 cada | Balaustrada **repetível** em módulos de 1 tile, para cercar a praça e os espelhos. As atuais (`estrutura_011/012`) só servem de ponta. |
| 5 | `santuario_bigorna.png` | 64 × 64 | Bigorna da Ferraria de Áries (ao lado do Mu), no estilo remake. A atual (gid 428) é a pixel art antiga, mais escura. |
| 6 | `santuario_boneco_treino.png` | 64 × 96 | Boneco de treino de palha/madeira com armadura velha (Campo de Treino, 12 unidades). |
| 7 | `santuario_suporte_armas.png` | 96 × 96 | Suporte de lanças e escudos para os pátios de treino. |

### Prioridade média (vegetação e bordas no mesmo estilo)

| # | Nome do arquivo | Tamanho | Uso |
| ---: | :--- | :--- | :--- |
| 8 | `santuario_cipreste.png` | 64 × 128 | Alamedas da estrada Leste–Oeste e bordas. |
| 9 | `santuario_oliveira.png` | 128 × 128 | Jardins e bosques. |
| 10 | `santuario_arbusto_1.png`, `_2.png` (com flores) | 64 × 64 | Jardins. |
| 11 | `santuario_rochas_1.png`, `_2.png` | 64 × 64 | Penhasco norte. |
| 12 | `santuario_penhasco_norte.png` | 3 tiles de largura × 2 de altura (repetível na horizontal) + 2 pontas | Paredão rochoso na borda norte (hoje é o `cliff_wall` antigo). |
| 13 | `santuario_tumulo_armadura.png` (3 variações) | 64 × 64 | Cemitério dos Cavaleiros: túmulo com armadura e espada cravada. |
| 14 | `santuario_placa.png` | 64 × 96 | Placas de direção (Campo de Treino / Portão Leste). |

### Prioridade baixa (enriquecem, não bloqueiam)

| # | Nome do arquivo | Tamanho | Uso |
| ---: | :--- | :--- | :--- |
| 15 | `santuario_escadaria_frontal_3tiles.png` | 192 × 128 | Escadaria **reta**, com degraus de frente para o jogador e 3 tiles de largura, subindo para a Casa de Áries (saída norte). As escadas laterais atuais (`estrutura_005/006`) foram retiradas porque não levavam a lugar nenhum. |
| 16 | `santuario_coluna_caida.png` | 128 × 64 | Coluna tombada no chão, para as Ruínas do Leste. |
| 17 | `santuario_tapete_curva.png` + `_cruz.png` | 64 × 64 | Cruzamento e curva do tapete vermelho. Hoje o cruzamento usa o medalhão. |

## 3. Correções de recorte no atlas existente
- **`santuario_estrutura_002` (arco):** o retângulo do atlas veio com uma coluna solta grudada à direita. Isso já foi corrigido em `web-export/js/remakePieces.js`, que usa só o arco, de x 0 a 154. Se o atlas for regenerado, recorte o arco sozinho e salve a coluna como peça separada (`santuario_coluna_006`).
