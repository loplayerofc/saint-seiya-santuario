# Saint Seiya Open World MMORPG 2D — Edição Web (Estilo OT Tibia)

MMORPG 2D de **mundo aberto top-down** exclusivo para navegadores web via HTTPS (Chrome, Edge, Firefox, Safari, Android e iOS), com **base única responsiva** para Desktop e Mobile e projeto modular para **GDevelop 5**.

---

## Principais Sistemas Implementados

1. **Mundo Aberto Top-Down em Tiles 64×64 (`js/maps.js`, `assets/tiles/world_tiles_64.png`)**:
   - **Sem arena fixa**: cenários extensos maiores que a tela, construídos com tiles modulares de `64×64` pixels e objetos interativos.
   - **5 Mapas Interconectados por Portais** (+ registro de **8 Regiões Futuras** até Asgard e Atlântida):
     - **Santuário de Atena** (`64×48` tiles / `4096×3072 px`): Praça Central segura, Templo de Atena ao norte, Área de Treinamento a oeste, Rio com pontes para os Campos Externos e Floresta a leste.
     - **Floresta da Morte** (`52×42` tiles): trilhas, lago, santuário secreto ao nordeste e ligação com a Ilha da Rainha da Morte.
     - **Doze Casas do Zodíaco** (`56×44` tiles): câmaras progressivas de Áries, Touro, Gêmeos e Grande Mestre com chefes guardiões.
     - **Caverna Secreta (Masmorra)** (`40×32` tiles): masmorra subterrânea com espectros e chefe do abismo.
     - **Ilha da Rainha da Morte** (`48×38` tiles): região avançada com Cavaleiros Negros e Cérberos.

2. **Movimentação em 8 Direções & Colisões (`js/engine.js`)**:
   - **Desktop**: `WASD` ou `Setas` (8 direções normalizadas), `Shift` para correr, `Espaço` para atacar, `1–4` habilidades, `Tab` para alternar alvo, `F` para interagir com NPCs/portais.
   - **Mobile**: **Joystick Virtual Analógico** suave no canto inferior esquerdo + botões grandes de ataque e habilidades no canto inferior direito.
   - Colisão deslizante contra paredes, árvores, rios, montanhas, estátuas e colunas, com câmera suave seguindo o jogador.

3. **Spritesheets Reais em 4 Direções (`assets/sprites/saints/*.png`)**:
   - Spritesheets individuais (`384×384`, 4 direções × 4 poses: *Baixo, Cima, Esquerda, Direita* / *Idle, Caminhada, Ataque*) para **Pégaso, Dragão, Cisne, Andrômeda e Fênix**.

4. **IA de Monstros no Mapa & Combate em Tempo Real**:
   - Monstros patrulham regiões, perseguem o jogador fora das zonas seguras, atacam no alcance, retornam ao ponto de origem quando perdem o alvo e renascem após intervalo configurado.
   - O combate acontece diretamente no mapa: selecione alvos com clique/toque ou `Tab`, desvie em movimento, combine magias ou ative a **Assistência Idle (`A`)** sem substituir a exploração.

5. **NPCs Interativos, Progressão RPG & HUD Compacta**:
   - NPCs no mapa (*Saori/Atena*, *Mu de Áries*, *Marin*, *Kiki*, *Aioria*, *Shina*) oferecendo diálogos, missões, loja (compra/venda/poções), ferreiro/evolução de armadura (`Bronze → Prata → Ouro → Divina`), despertar de Estrelas (`★`), Ascensão Cósmica e teleporte.
   - **HUD Compacta de MMORPG**: barras de HP/Cosmo/XP no canto superior esquerdo, **Minimap ao vivo** no canto superior direito e janelas flutuantes expansíveis (`[C]`, `[E]`, `[I]`, `[Q]`, `[M]`, `[Enter]`) que não ocupam o mapa durante a exploração.
