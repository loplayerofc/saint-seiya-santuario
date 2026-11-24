# Remake visual

As 47 folhas enviadas estão organizadas em `fontes/mapas`, `fontes/personagens`, `fontes/habilidades` e `fontes/auras_buffs`. Elas foram guardadas em WebP **sem perda**, com as dimensões e pixels originais; o prefixo numérico identifica o anexo recebido. As sprites antigas de Seiya, Shiryu, Hyoga e Ikki foram preservadas separadamente em `sprites-personagens/`.

O jogo usa os arquivos adaptados em `web-export/assets/remake/`:

- `personagens/`: cinco folhas 4 × 4 com quadros de 96 × 96, em ordem baixo, cima, esquerda, direita; parado, dois quadros de caminhada, ataque.
- `habilidades/`: folhas de 128 × 128 por quadro, encaixadas nos slots existentes. Os 12 slots de cada personagem usam quadros das novas folhas; algumas habilidades compartilham uma animação semelhante quando não há uma correspondência exata.
- `auras/`: quatro quadros adaptados às 16 posições esperadas pelo motor.
- `mapa/`: atlas compatíveis com os IDs antigos de terreno e objetos e imagens do relógio de fogo e das 12 fachadas zodiacais. Inclui peças selecionadas de vila, arena, Rozan, ruínas, muralha, Grande Mestre e objetos mistos. Apenas equivalentes identificados foram trocados; as demais células e marcos conservam os gráficos originais.

Os anexos incluem quadriculados, grades e fundos coloridos **incorporados à imagem**, não necessariamente transparência real. Alguns são composições de várias células, sem correspondência direta com os mapas atuais. Por segurança, essas peças não foram colocadas automaticamente no jogo: estão em `fontes/` para recorte e mapeamento posteriores. Os anéis da folha de buffs não são sobrepostos às auras; as regras de buffs permanecem inalteradas. Ícones sem equivalente continuam originais.

Se uma imagem adaptada não carregar, o carregador usa a imagem original. Nenhum arquivo de asset original, mapa, colisão ou regra de jogo foi substituído. Para regenerar os arquivos adaptados (Python 3, Pillow e NumPy):

```sh
python3 scripts/build_remake_assets.py remake/fontes
```

O processamento remove fundos apenas nas folhas selecionadas, usa redimensionamento por vizinho mais próximo e conserva as células não mapeadas dos atlas existentes.

As fachadas usam a versão não iluminada; os demais estados do relógio e as peças compostas não mapeadas continuam guardados em `fontes/`. O mapa e suas colisões originais são preservados.

### Revisão de escala e auras

A câmera usa escala inteira em pixels físicos, com zoom em passos inteiros; personagens, NPCs e monstros são desenhados maiores, sem mudar a posição ou a colisão. A seleção por toque/clique acompanha o novo tamanho. A caminhada do jogador avança conforme a distância realmente percorrida, portanto não continua ao caminhar contra paredes. A folha original de Hyoga tem apenas duas poses de caminhada por direção: não foram inventados quadros adicionais.

As auras de remake usam as quatro poses da primeira linha de cada fonte, sem a sobreposição anterior de outro buff. O fallback antigo mantém seus 16 quadros. Duas texturas geradas para grama e mármore estão em `fontes/gerados/`; o gerador as aplica ao gramado do Santuário e ao terreno de mármore, com fallback para o atlas antigo se o novo não carregar. **Isso não é um remake completo de todos os mapas nem novos sprites para todos os monstros**: os demais elementos continuam usando os recortes anteriores ou os assets originais, e os inimigos não têm fontes novas fornecidas.

### Revisão visual incremental

Foram adicionadas texturas de grama e mármore, uma oliveira e um mercado para Rodório. O atlas de tiles recebe extrusão em memória e a tela usa vizinho mais próximo, escala inteira em pixels físicos e margens escuras. Há opções Ultra, Alta e Média, pós-processamento opcional, ciclo de cor discreto nas áreas abertas, fade ao mudar de região e uma marcação da sequência das 12 Casas no minimapa. Média desativa os efeitos de pós-processamento. Essas alterações não modificam as grades de mapa ou colisão.

Esta é uma revisão **parcial**, não a reconstrução completa solicitada: muitas regiões e estruturas continuam com os gráficos anteriores, as 12 Casas não foram redesenhadas individualmente e nem todos os efeitos ambientais pedidos foram implementados. A disposição dos mapas existentes também não transforma toda a Vila de Rodório em zona segura. FPS de 60 em 4K não foi demonstrado. Ver `RELATORIO_QA.md` para detalhes e limitações.
