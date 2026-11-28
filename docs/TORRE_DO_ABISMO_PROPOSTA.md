# Torre do Abismo — proposta para aprovação

> Estado: **aprovado em 2026-11-26** e implementado. Decisões: versão "mais difícil" (12 waves, fúria em 3 min, limite de 40 monstros), Relíquias num **slot novo e separado** (Talismã do Abismo), efeitos **só no PvE**. Arte dos 3 chefes pronta (`art/rift_bosses/` → `web-export/assets/sprites/monsters/rift_*.png`, gerada por `scripts/build_rift_boss_sheets.js`).
> Tudo fica em `web-export/data/rift.json`, então mudar um número não exige mexer em código.

## 1. Como aparece
| Item | Proposta |
|---|---|
| Chance | **1%** a cada vez que um grupo de monstros renasce (em qualquer mapa de caça) |
| Recarga | no mínimo **45 min** entre duas Torres (o servidor confere) |
| Nível mínimo | **20** |
| Portal | brilha no mapa por **3 min**; chegue perto e aperte **F** (ou toque) |
| Onde não aparece | Casas do Zodíaco e áreas sem monstros comuns |

Em média, quem caça sem parar vê **cerca de 1 Torre a cada 45–60 min**. A recarga de 45 min é o limite principal.

## 2. Waves
| Item | Proposta |
|---|---|
| Waves | **12**, uma a cada **40 s**. Matar todos os monstros adianta a próxima wave |
| Monstros | 5 na wave 1, +1,2 por wave (≈ 18 na wave 12); no máximo 14 em campo ao mesmo tempo |
| Força | vida ×1,0 → ×2,1; dano ×1,15 → ×1,6 (wave 1 → 10), sobre um monstro do nível do jogador |
| Elites | 2 / 3 / 3 / 4 / 4 nas waves 3 / 6 / 8 / 9 / 11: vida ×3,5, dano ×1,4, **usam ataques em área** a cada 6–8 s |
| Mini-chefes | waves 5, 10 e 12: vida ×10, dano ×1,6, ataques em área a cada 4,5–6 s |
| Falha | morrer, sair do círculo da arena, trocar de mapa ou deixar **40 monstros** acumularem |

## 3. Chefe (sorteado entre 3)
Vida ×22, dano ×2. Depois de **3 min** ele entra em **fúria** (+50% de dano). Ele só aparece depois de pelo menos 2,5 min de Torre.

| Chefe | Mecânicas |
|---|---|
| **Colosso do Abismo** | anéis de terremoto, investida em linha, meteoro que persegue o jogador |
| **Feiticeira do Eclipse** | chuva de meteoros, cruz de raios, "rosquinha" (seguro só **colado** nela) |
| **Cavaleiro Espectral** | corte em X, teleporte + cone, **marca da morte** (fuja dos outros) |

Todos têm a **varredura**: a tela inteira fica vermelha e só uma **área verde** é segura, com uma seta verde mostrando o caminho.

Dano das mecânicas, em % da vida máxima:
- golpes pequenos do chefe: 30%;
- golpes grandes: 50%;
- varredura: 85%;
- marca: 60%.

Ataques de elites e mini-chefes tiram 18–32%. A defesa do jogador reduz no máximo metade desse dano.

## 4. Modificadores (o jogador escolhe até 4)
Toda Torre já dá **+50% XP e +50% loot**. Tetos totais: XP +250%, loot +200%, dano +40%.

| Modificador | Desvantagem | Recompensa |
|---|---|---|
| Carne de Titã | monstros +40% vida | +20% XP, +10% loot, +1 pt |
| Fúria Cósmica | monstros +30% dano | +25% XP, +10% dano, +1 pt |
| Horda Veloz | monstros 20% mais rápidos | +15% XP, +15% loot, +1 pt |
| Maré Sem Fim | +30% de monstros | +30% XP, +20% loot, +1 pt |
| Presságio Curto | áreas vermelhas 30% mais rápidas | +30% loot, +2 pts |
| Armadura Rachada | −30% defesa, sem esquiva | +15% XP, +20% dano, +1 pt |
| Vida Murcha | curas −50% | +25% loot, +1 pt |
| Cosmo Amaldiçoado | skills +40% Cosmo | +10% XP, +15% dano, +1 pt |

"pt" = ponto de Relíquia, que aumenta a chance de a Relíquia cair (seção 5).

## 5. Relíquias únicas (implementadas — slot "Talismã do Abismo" na Mochila)
**Queda:** só o chefe derruba Relíquias. A chance é **8% + 4% por ponto**: sem modificadores 8%, com 4 modificadores fortes até ~28%. O servidor sorteia e registra; o navegador não decide nada.

| Relíquia | Chefe | Efeito (usa o sistema de efeitos já existente e seus limites) |
|---|---|---|
| **Coração do Colosso** | Colosso | ao levar um golpe de mais de 20% da vida: escudo de 20% por 3 s (recarga 20 s) |
| **Passo Sísmico** | Colosso | a cada 12 s, a próxima skill **avança 80 px** até o alvo e os 2 golpes seguintes atordoam por 0,4 s (nenhuma skill do jogo tinha avanço, então a Relíquia dá o avanço) |
| **Olho do Eclipse** | Feiticeira | skills aplicam 1 marca (até 5); a 5ª consome todas: +8% de dano por marca |
| **Véu Lunar** | Feiticeira | usar skill com Cosmo cheio: devolve 6% do Cosmo e +15% de crítico por 3 s (recarga 15 s) |
| **Lâmina Espectral** | Cavaleiro | 12% de chance de o ataque básico bater 3 vezes |
| **Sudário Faminto** | Cavaleiro | ao matar um inimigo: cura 2% da vida (no máximo 1 vez por segundo) |

- Repetidas viram **Essência do Abismo**, que sobe o nível da Relíquia (1 → 5, cada nível +15% de efeito, sempre dentro dos limites do sistema).
- Só **1 Relíquia equipada** por vez.
- O servidor confere se o jogador realmente ganhou a peça: a posse fica em `_srv.rift.relics`, e o save só escolhe qual delas está equipada.
- Os efeitos só disparam em combate contra monstros. O bônus de crítico do Véu Lunar não entra nos atributos de PvP.
- Melhorar: `POST /api/rift/relic/upgrade` (custos 1 / 2 / 3 / 4 de Essência para os níveis 2 / 3 / 4 / 5).
