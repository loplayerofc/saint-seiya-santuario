# Proposta — Spawn por pontos (`spawns/<mapa>.json`)

> Status: **aprovado com ajustes** (ver §0). Implementado em `maps.js` (leitura), `engine.js` (timers) e `scripts/validate_spawns.js`.

## 0. Ajustes aprovados

1. Respawn comum padrão **[15, 22] s** (não 10–15, para não dobrar o XP/h). Configurável em 3 níveis — **padrão do mapa → zona → ponto** (o mais específico vence):
   - mapa: `defaults.commonRespawnSec`
   - zona: `zones[].respawnSec`
   - ponto: `points[].respawnSec`
2. Mob isolado volta no timer comum. **Cluster inteiro limpo:** o 1º mob volta no timer comum, os demais a cada **5 s** depois dele (não soma os dois tempos). Campo: `defaults.clusterStaggerSec`.
3. Spawn bloqueado por jogador a < 4 tiles: tenta de novo em **2 s**, sem perder o timer (`defaults.retrySec`).
4. Sem o limite fixo de 18 por zona: teto de segurança de **60 vivos por mapa** (`defaults.mapMaxAlive`). Por zona: `maxAlive` (null = nº de pontos).
5. Ponto inválido (tile bloqueado, dentro da PZ ou inalcançável) → `console.warn` e o ponto é ignorado. Mapa sem JSON = fluxo antigo.
6. `botRoute` é opcional; sem ele o Bot mantém o comportamento atual.
7. **Elite:** usa o mob de maior nível entre os mobs da zona (ignora isMiniBoss/isBoss). Zona com 1 só tipo de mob → sem elite e sem aviso. Máx. 1 elite viva por zona. Só muda o timer (90 s) e a cor no debug — stats, drop e XP iguais. O campo `"type": "elite"` fica no JSON para trocar por um mob dedicado depois via `monsterId`.
8. Modo debug: tecla **F9** (editável depois nas Configurações).


## 1. O que existe hoje

| Item | Situação atual |
| :--- | :--- |
| Onde vêm os spawns | `data/zones.json` → retângulos (`bounds`) + `targetCount` (~40 por zona) |
| Como vira ponto | `maps.js#hydrateSpawnersFromData` sorteia tiles livres e agrupa em bandos de 5 |
| Respawn | 1 timer por mob; **piso fixo de 15 s**, teto 40 s, jitter ±12 % |
| Cluster / reposição escalonada | não existe |
| Elite | não existe (só `isMiniBoss` / `isBoss` em `monsters.json`) |
| Distância mínima do jogador | `safePlayerRadiusTiles = 6` (global) |
| Limite por zona | 18 vivos fixo no `engine.js#loadRegion` |
| Rota do Bot | não existe; o Bot patrulha entre os próprios spawners |

## 2. Formato proposto

Arquivo em `web-export/data/spawns/<mapId>.json` (o `mapId` é o id que já existe no save, ex.: `sanctuary_athena`).

```jsonc
{
  "version": 1,
  "mapId": "sanctuary_athena",
  "defaults": {
    "commonRespawnSec": [15, 22],     // sorteado no intervalo (mapa → zona → ponto)
    "clusterStaggerSec": 5,           // cluster limpo: 1º no timer comum, demais +5 s cada
    "retrySec": 2,                    // jogador perto: tenta de novo sem perder o timer
    "mapMaxAlive": 60,                // teto de segurança por mapa
    "eliteRespawnSec": 90,
    "miniBossRespawnSec": 300,
    "minPlayerDistTiles": 4,          // nunca nasce a < 4 tiles do jogador
    "rules": {                        // usadas pelo validador (flood fill)
      "minPointSpacingTiles": 3,
      "minDistSafeZoneTiles": 8,
      "minDistExitTiles": 8
    }
  },
  "zones": [
    {
      "id": "sanc_z1_campo",
      "name": "Campo de Treino",
      "order": 1,                     // entrada → fundo
      "levelRange": [1, 4],
      "maxAlive": null,               // null = nº de pontos da zona
      "mobs": [                       // só ids que JÁ existem em monsters.json
        { "monsterId": "m_map1_01", "weight": 70 },
        { "monsterId": "m_map1_02", "weight": 30 }
      ],
      "clusters": [
        { "id": "z1_a", "points": [ {"x": 10, "y": 6}, {"x": 13, "y": 6}, {"x": 11, "y": 9} ] },
        { "id": "z1_b", "points": [ {"x": 16, "y": 11}, {"x": 19, "y": 12, "monsterId": "m_map1_02"} ] },
        { "id": "z1_e", "points": [ {"x": 22, "y": 8, "type": "elite", "monsterId": "m_map1_03"} ] }
      ]
    }
  ],
  "botRoute": {
    "loop": true,
    "points": [[24, 20], [12, 8], [18, 12], [30, 10], [24, 20]],
    "clusterOrder": ["z1_a", "z1_b", "z1_e"]
  }
}
```

### Tipos de ponto (`type`)
| type | Respawn | Observação |
| :--- | :--- | :--- |
| `common` (padrão) | `commonRespawnSec` (sorteado no intervalo) | escalonado (+5 s) quando o cluster inteiro morre |
| `elite` | 90 s | **só muda o timer e a cor no debug** — usa um mob existente mais forte da zona, sem mexer em stats/drop/XP |
| `miniboss` | 300 s | usa mob com `isMiniBoss` existente |
| `boss` | regra atual | mantém a regra de hoje (500 kills na hunt / Casas / Grande Mestre) |

`monsterId` no ponto é opcional; sem ele o mob é sorteado por `weight` dentro da zona (com seed fixa → sempre o mesmo resultado).

## 3. Mudanças mínimas no motor (só para ler o JSON)

1. `maps.js`: se existir `spawns/<mapId>.json`, os spawners do mapa vêm dos pontos; se não existir, **continua o fluxo antigo** (`zones.json`). Mapas ainda não refeitos não mudam nada.
2. `engine.js`: para mobs vindos de JSON, usar o timer do ponto (sem o piso fixo de 15 s), a reposição escalonada do cluster, `minPlayerDistTiles` e o limite `maxAlive` por zona + teto de 60 por mapa, no lugar do piso fixo de 15 s e do limite fixo de 18. Mobs antigos continuam com a regra antiga.
3. Bot: se o mapa tiver `botRoute`, a patrulha sem alvo segue a polilinha em circuito; senão, continua como hoje.
4. Modo debug (tecla configurável, padrão F9): colisão, zonas, pontos por cor (comum/elite/mini-boss/boss), rota do Bot, zona segura e saídas.
5. Validador Node (`scripts/validate_spawns.js` + teste): tile bloqueado, zona segura, ≥ 8 tiles da PZ e das saídas, ≥ 3 tiles entre pontos, alcance a pé (flood fill), ≤ ~6 s entre clusters na rota e um circuito sem beco sem saída.

**O que não muda:** stats, drops, XP, progresso offline e formato do save. Posições salvas fora do novo tamanho de mapa voltam para o `startTile` (já existe `ensureFreePosition`).
