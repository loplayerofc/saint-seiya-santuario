# Remake visual

As 47 folhas enviadas estão organizadas em `fontes/mapas`, `fontes/personagens`, `fontes/habilidades` e `fontes/auras_buffs`. Elas foram guardadas em WebP **sem perda**, com as dimensões e pixels originais; o prefixo numérico identifica o anexo recebido. As sprites antigas de Seiya, Shiryu, Hyoga e Ikki foram preservadas separadamente em `sprites-personagens/`.

O jogo usa os arquivos adaptados em `web-export/assets/remake/`:

- `personagens/`: cinco folhas 4 × 4 com quadros de 96 × 96, em ordem baixo, cima, esquerda, direita; parado, dois quadros de caminhada, ataque.
- `habilidades/`: folhas de 128 × 128 por quadro, encaixadas nos slots existentes. Os 12 slots de cada personagem usam quadros das novas folhas; algumas habilidades compartilham uma animação semelhante quando não há uma correspondência exata.
- `auras/`: quatro quadros adaptados às 16 posições esperadas pelo motor.
- `mapa/`: atlas compatíveis com os IDs antigos de terreno e objetos e imagens do relógio de fogo e das 12 fachadas zodiacais. Inclui peças selecionadas de vila, arena, Rozan, ruínas, muralha, Grande Mestre e objetos mistos. Apenas equivalentes identificados foram trocados; as demais células e marcos conservam os gráficos originais.

Os anexos incluem quadriculados, grades e fundos coloridos **incorporados à imagem**, não necessariamente transparência real. Alguns são composições de várias células, sem correspondência direta com os mapas atuais. Por segurança, essas peças não foram colocadas automaticamente no jogo: estão em `fontes/` para recorte e mapeamento posteriores. Os anéis da folha de buffs foram combinados visualmente com as auras dos respectivos personagens, sem alteração das regras de buffs. Ícones sem equivalente continuam originais.

Se uma imagem adaptada não carregar, o carregador usa a imagem original. Nenhum arquivo de asset original, mapa, colisão ou regra de jogo foi substituído. Para regenerar os arquivos adaptados (Python 3, Pillow e NumPy):

```sh
python3 scripts/build_remake_assets.py remake/fontes
```

O processamento remove fundos apenas nas folhas selecionadas, usa redimensionamento por vizinho mais próximo e conserva as células não mapeadas dos atlas existentes.

As fachadas usam a versão não iluminada; os demais estados do relógio e as peças compostas não mapeadas continuam guardados em `fontes/`. O mapa e suas colisões originais são preservados.
