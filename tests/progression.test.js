const assert = require("assert");
const fs = require("fs");
const path = require("path");

const PS = require("../web-export/js/progression.js");
const charsCfgForBasic = JSON.parse(fs.readFileSync(path.join(__dirname, "../web-export/data/characters.json"), "utf8"));
const WorldMaps = require("../web-export/js/maps.js");
const progCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web-export", "data", "progression.json"), "utf8"));
const monstersCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web-export", "data", "monsters.json"), "utf8"));
const dropsCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web-export", "data", "drops.json"), "utf8"));
const pacingCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web-export", "data", "pacing.json"), "utf8"));
const zonesCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web-export", "data", "zones.json"), "utf8"));
const balanceCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web-export", "data", "balance.json"), "utf8"));

PS.init(progCfg, monstersCfg, dropsCfg, pacingCfg);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

test("1. Faixas de dificuldade 1-600 e nível máximo", () => {
  assert.strictEqual(PS.getMaxLevel(), 600);
  assert.strictEqual(PS.getDifficultyTier(1).name, "Fácil");
  assert.strictEqual(PS.getDifficultyTier(100).name, "Fácil");
  assert.strictEqual(PS.getDifficultyTier(101).name, "Média");
  assert.strictEqual(PS.getDifficultyTier(400).name, "Média");
  assert.strictEqual(PS.getDifficultyTier(401).name, "Difícil");
  assert.strictEqual(PS.getDifficultyTier(500).name, "Difícil");
  assert.strictEqual(PS.getDifficultyTier(501).name, "Extrema");
  assert.strictEqual(PS.getDifficultyTier(600).name, "Extrema");
});

test("2. Curva contínua de XP (sem saltos abruptos nas transições 100->101, 400->401, 500->501)", () => {
  let prev = 0;
  for (let lv = 1; lv < 600; lv++) {
    const cur = PS.getXpRequired(lv);
    assert.ok(cur > prev, `XP deve crescer estritamente em lv=${lv}: ${cur} <= ${prev}`);
    prev = cur;
  }
  assert.strictEqual(PS.getXpRequired(600), 0);

  for (const b of [100, 400, 500]) {
    const before = PS.getXpRequired(b);
    const after = PS.getXpRequired(b + 1);
    const ratio = after / before;
    assert.ok(ratio > 1.0 && ratio < 1.05, `Transição ${b}->${b + 1} deve ser contínua (ratio=${ratio.toFixed(4)})`);
  }
});

test("3. Ritmo de horas por faixa e sub-janelas do pacing.json (0 alertas)", () => {
  const { generateBalanceReport } = require("../scripts/simulate_combat.js");
  const rep = generateBalanceReport(false);
  const byId = Object.fromEntries(rep.winResults.map((w) => [w.id, w]));

  assert.ok(byId.lv_1_10.h700 >= 0.14 && byId.lv_1_10.h700 <= 0.23, `1->10 fora: ${byId.lv_1_10.h700}h`);
  assert.ok(byId.lv_10_20.h700 >= 0.31 && byId.lv_10_20.h700 <= 0.58, `10->20 fora: ${byId.lv_10_20.h700}h`);
  assert.ok(byId.lv_20_40.h700 >= 1.78 && byId.lv_20_40.h700 <= 2.67, `20->40 fora: ${byId.lv_20_40.h700}h`);
  // 2026-11-29: XP base dos mobs +50% → todas as faixas ~1/1,5 das horas anteriores.
  // 40->70 e 501->600 ajustados à dificuldade por fase (progression.json > xpRequiredPacing, 2026-11-28)
  assert.ok(byId.lv_40_70.h700 >= 6.3 && byId.lv_40_70.h700 <= 8.4, `40->70 fora: ${byId.lv_40_70.h700}h`);
  assert.ok(byId.lv_70_100.h700 >= 10.7 && byId.lv_70_100.h700 <= 14.3, `70->100 fora: ${byId.lv_70_100.h700}h`);
  assert.ok(byId.lv_101_400.h700 >= 133.0 && byId.lv_101_400.h700 <= 223.0, `101->400 fora: ${byId.lv_101_400.h700}h`);
  assert.ok(byId.lv_401_500.h700 >= 133.0 && byId.lv_401_500.h700 <= 223.0, `401->500 fora: ${byId.lv_401_500.h700}h`);
  assert.ok(byId.lv_501_600.h700 >= 200.0 && byId.lv_501_600.h700 <= 300.0, `501->600 fora: ${byId.lv_501_600.h700}h`);
  assert.strictEqual(rep.warnings.length, 0, `Alertas inesperados: ${rep.warnings.join("; ")}`);
});

test("4. Cobertura contínua de mapas (1-600) e zonas densas (40-100 mobs/zona) 100% alcançáveis", () => {
  assert.ok(monstersCfg.monsters.length >= 50);
  assert.ok(monstersCfg.monsters.some((m) => m.level === 1), "Deve existir monstro nível 1");
  assert.ok(monstersCfg.monsters.some((m) => m.level === 600), "Deve existir monstro nível 600");

  WorldMaps.hydrateSpawnersFromData(monstersCfg, balanceCfg, zonesCfg);
  const startPoints = {
    sanctuary_athena: [19, 20],
    death_forest: [4, 20],
    asgard: [4, 20],
    queen_island: [4, 20],
    secret_cavern: [4, 20],
    twelve_houses: [4, 22],
    elysium: [4, 20]
  };

  const monstersById = new Map(monstersCfg.monsters.map((m) => [m.id, m]));
  for (const [regionId, mapCfg] of Object.entries(zonesCfg.maps)) {
    const map = WorldMaps.getMap(regionId);
    const spawnFile = WorldMaps.SPAWN_FILES && WorldMaps.SPAWN_FILES[regionId];
    if (spawnFile) {
      // Mapas compactos (data/spawns/<mapa>.json): 3–4 zonas, 35–50 pontos, regras do validador
      assert.ok(spawnFile.zones.length >= 3 && spawnFile.zones.length <= 4, `${regionId} precisa de 3–4 zonas no JSON de spawn`);
      const pts = map.spawners.filter((s) => s.fromSpawnFile);
      assert.ok(pts.length >= 35 && pts.length <= 50, `${regionId} deve ter 35–50 pontos (${pts.length})`);
      const v = WorldMaps.validateSpawnFile(map, spawnFile, monstersById);
      assert.deepStrictEqual(v.invalid, [], `${regionId}: pontos inválidos`);
      assert.deepStrictEqual(v.errors, [], `${regionId}: regras de spawn`);
      assert.ok(pts.every((s) => s.respawnMin >= 1 && s.respawnMax >= s.respawnMin), `${regionId}: faixa de respawn inválida`);
    } else {
      assert.ok(mapCfg.zones.length >= 3, `${regionId} precisa de >= 3 zonas`);
      assert.ok(map.spawners.length >= 120, `${regionId} deve ter spawns densos (${map.spawners.length})`);

      // Verifica que todas as zonas tem 40-100 monstros
      for (const z of mapCfg.zones) {
        const zSpawns = map.spawners.filter((s) => s.zoneId === z.id);
        assert.ok(zSpawns.length >= 40 && zSpawns.length <= 100, `Zona ${z.id} com ${zSpawns.length} monstros (esperado 40-100)`);
        assert.ok(zSpawns.every((s) => s.respawn >= 15 && s.respawn <= 40), `Respawn fora de 15-40s em ${z.id}`);
      }
    }

    // BFS de alcançabilidade a partir da entrada do mapa
    const [sx, sy] = startPoints[regionId];
    const visited = new Set([`${sx},${sy}`]);
    const queue = [[sx, sy]];
    let head = 0;
    while (head < queue.length) {
      const [cx, cy] = queue[head++];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx;
        const ny = cy + dy;
        const k = `${nx},${ny}`;
        if (nx >= 0 && ny >= 0 && nx < map.width && ny < map.height && !visited.has(k) && map.collision[ny][nx] === 0) {
          visited.add(k);
          queue.push([nx, ny]);
        }
      }
    }
    for (const sp of map.spawners) {
      assert.strictEqual(map.collision[sp.y][sp.x], 0, `Spawner em colisão em ${regionId} (${sp.x},${sp.y})`);
      assert.ok(visited.has(`${sp.x},${sp.y}`), `Spawner inalcançável em ${regionId} (${sp.x},${sp.y})`);
    }
  }
});

test("5. Modificador de XP por diferença de nível", () => {
  const mob = { level: 50, xpBase: 1000 };
  const lowFarm = PS.computeMonsterXpGain(90, mob); // -40 -> 10%
  const ideal = PS.computeMonsterXpGain(50, mob);   // 0 -> 100%
  const highRisk = PS.computeMonsterXpGain(30, mob); // +20 -> 130%
  assert.strictEqual(lowFarm.xp, 100);
  assert.strictEqual(ideal.xp, 1000);
  assert.strictEqual(highRisk.xp, 1300);
});

test("6. Atributos por faixa, dano com defesa e habilidades por nível", () => {
  const saint = { baseAtk: 18, baseDef: 6, baseHp: 210, baseSpeed: 215, signatureSkill: { name: "Meteoro", cost: 18, cooldown: 3.5, mult: 2.7, range: 240 } };
  const s1 = PS.computePlayerStats({ level: 1, stars: 1, ascension: 0, upgrades: { atkLevel: 1, hpLevel: 1, cosmoLevel: 1 }, equipment: {} }, saint, { atkMult: 1, hpMult: 1 }, []);
  const s300 = PS.computePlayerStats({ level: 300, stars: 3, ascension: 1, upgrades: { atkLevel: 30, hpLevel: 30, cosmoLevel: 20 }, equipment: {} }, saint, { atkMult: 1.85, hpMult: 1.8 }, []);
  assert.ok(s300.atk > s1.atk * 15 && s300.maxHp > s1.maxHp * 15);

  const dmgLowDef = PS.computeDamage({ attackerAtk: 500, defenderDef: 10, skillMult: 1, isCrit: false }).damage;
  const dmgHighDef = PS.computeDamage({ attackerAtk: 500, defenderDef: 200, skillMult: 1, isCrit: false }).damage;
  assert.ok(dmgHighDef < dmgLowDef && dmgHighDef >= 1);

  const skLv1 = PS.getSkillsForSaint(saint, 1);
  assert.strictEqual(skLv1[0].unlocked, true);
  assert.strictEqual(skLv1[1].unlocked, false); // Nv 25
  const skLv150 = PS.getSkillsForSaint(saint, 150);
  assert.strictEqual(skLv150[2].unlocked, true); // Nv 60
  assert.strictEqual(skLv150[3].unlocked, true); // Nv 150
  assert.strictEqual(skLv150[4].unlocked, false); // Nv 320
  const skLv550 = PS.getSkillsForSaint(saint, 550);
  assert.ok(skLv550.every((s) => s.unlocked));
});

test("7. Drops por raridade e preço de venda escalonado por nível", () => {
  const boss = monstersCfg.monsters.find((m) => m.level >= 500 && m.isBoss);
  // RNG determinístico que garante acerto nos drops
  let seq = 0;
  const detRng = () => { seq = (seq + 0.13) % 1; return seq * 0.05; };
  const drops = PS.rollMonsterDrops(boss, dropsCfg, detRng);
  assert.ok(drops.length >= 1, "Chefe deve dropar ao menos 1 item com rng baixo");
  const priceLow = PS.getItemSellPrice({ rarity: "common", level: 1 }, dropsCfg);
  const priceHigh = PS.getItemSellPrice({ rarity: "common", level: 500 }, dropsCfg);
  assert.ok(priceHigh > priceLow * 10, `Venda lv500 (${priceHigh}) deve escalar muito acima de lv1 (${priceLow})`);
});

test("8. Penalidade de morte proporcional à faixa + desligamento do Bot", () => {
  const reqEasy = PS.getXpRequired(50);
  const penEasy = PS.computeDeathPenalty({ level: 50, xp: reqEasy, gold: 1000 });
  const reqExt = PS.getXpRequired(550);
  const penExt = PS.computeDeathPenalty({ level: 550, xp: reqExt, gold: 1000 });

  assert.strictEqual(penEasy.tierName, "Fácil");
  assert.strictEqual(penEasy.xpLost, Math.round(reqEasy * 0.30));
  assert.strictEqual(penEasy.skillBarLossPct, 0.20);
  assert.strictEqual(penEasy.disableBotOnDeath, true);
  assert.strictEqual(penExt.tierName, "Extrema");
  assert.strictEqual(penExt.xpLost, Math.round(reqExt * 0.30));
  assert.ok(penExt.goldLost > 0);

  const penPvp = PS.computeDeathPenalty({ level: 50, xp: reqEasy, gold: 1000 }, undefined, { isPvpDeath: true });
  assert.strictEqual(penPvp.isPvpDeath, true);
  assert.strictEqual(penPvp.levelLost, 1);
  assert.strictEqual(penPvp.newLevel, 49);
  assert.strictEqual(penPvp.skillLevelLost, 1);
});

test("9. Estimativa de kills para o próximo nível", () => {
  const est = PS.estimateKillsForNextLevel({ level: 25, xp: 0 }, monstersCfg.monsters.filter((m) => m.regionId === "death_forest"));
  // Mobs mais resistentes (início mais duro) dão mais XP por abate: menos abates, mesmo XP/h
  assert.ok(est.killsNeeded >= 10 && est.killsNeeded <= 160, `Kills estimadas Nv.25: ${est.killsNeeded}`);
});

test("10. Balanceamento de Dano, HP, Defesa e Mana/Cosmo em todo o ciclo 1-600", () => {
  const saint = { baseAtk: 18, baseDef: 8, baseHp: 215, baseSpeed: 215, signatureSkill: { name: "Meteoro", cost: 16, cooldown: 3.5, mult: 2.4, range: 240 } };
  const tiers = [
    { id: 0, atkMult: 1.0, hpMult: 1.0 },
    { id: 1, atkMult: 1.12, hpMult: 1.12 },
    { id: 2, atkMult: 1.26, hpMult: 1.26 },
    { id: 3, atkMult: 1.42, hpMult: 1.42 }
  ];
  const slots = [{ key: "helm" }, { key: "chest" }, { key: "gauntlets" }, { key: "greaves" }, { key: "relic" }];

  for (const lv of [1, 10, 50, 100, 150, 250, 400, 450, 500, 550, 600]) {
    const upLv = lv === 1 ? 1 : Math.max(1, Math.round(lv * 0.5));
    let eq = {};
    if (lv < 100) {
      eq = {
        helm: { atk: 2, def: 1, hp: 12, setId: "pegasus" },
        chest: { atk: 3, def: 2, hp: 25, setId: "pegasus" },
        gauntlets: { atk: 2, def: 0, hp: 10, setId: "pegasus" },
        greaves: { atk: 1, def: 1, hp: 10, setId: "pegasus" },
        relic: { atk: 2, def: 1, hp: 10, setId: "pegasus" }
      };
    } else {
      const powerLv = (Math.floor(lv / 100) * 100) + 50;
      const rMult = 1.29;
      slots.forEach((s) => {
        eq[s.key] = {
          atk: Math.max(4, Math.round((4 + powerLv * 0.42) * rMult)),
          hp: Math.max(20, Math.round((20 + powerLv * 3.4) * rMult)),
          def: Math.max(2, Math.round((2 + powerLv * 0.16) * rMult))
        };
      });
    }
    const state = { level: lv, stars: Math.min(7, 1 + Math.floor(lv / 90)), ascension: Math.floor(lv / 150), tier: 0, upgrades: { atkLevel: upLv, hpLevel: upLv, cosmoLevel: upLv }, equipment: eq };
    const st = PS.computePlayerStats(state, saint, tiers[0], slots, {});

    const mob = monstersCfg.monsters.filter((m) => !m.isBoss && !m.isMiniBoss).reduce((a, b) => Math.abs(b.level - lv) < Math.abs(a.level - lv) ? b : a);
    // Golpe básico com o multiplicador por nível do Combate v4 (characters.json > skillTuning.basicAttackPower)
    const basicPts = (charsCfgForBasic.skillTuning && charsCfgForBasic.skillTuning.basicAttackPower && charsCfgForBasic.skillTuning.basicAttackPower.points) || [[1, 1]];
    let basicPow = basicPts[basicPts.length - 1][1];
    for (let i = 0; i < basicPts.length; i++) {
      if (lv <= basicPts[i][0]) {
        const p0 = basicPts[Math.max(0, i - 1)];
        const p1 = basicPts[i];
        basicPow = i === 0 ? p1[1] : p0[1] + (p1[1] - p0[1]) * ((lv - p0[0]) / (p1[0] - p0[0]));
        break;
      }
    }
    const pHit = PS.computeDamage({ attackerAtk: st.atk * basicPow, defenderDef: mob.def, skillMult: 1, isCrit: false }).damage;
    const mHit = PS.computeDamage({ attackerAtk: mob.atk, defenderDef: st.def, skillMult: 1, isCrit: false }).damage;
    const hitsToKill = mob.hp / pHit;
    const mobDmgPct = mHit / st.maxHp;

    // Só ATAQUE BÁSICO (sem magias). Desde o rebalanceamento de resistência
    // (scripts/rebalance_mob_durability.js) os monstros têm ~3x mais HP: em combate
    // real as magias encadeadas derrubam o mob em 6–9s (ver combat.test.js).
    const minHits = lv <= 14 ? 4 : 8;
    // Combate v4: as magias ficaram mais fortes e o HP dos mobs subiu junto (TTK real 8–11s)
    const maxHits = lv >= 400 ? 140 : (lv >= 100 ? 110 : 70);
    const minDmgPct = (lv <= 14 || lv === 100) ? 0.012 : 0.025;
    assert.ok(hitsToKill >= minHits && hitsToKill <= maxHits, `Lv ${lv}: hitsToKill fora da faixa (${hitsToKill.toFixed(1)})`);
    // 2026-11-29: dano dos mobs +50%. Golpe CRU (atributos base, sem armadura) pode passar
    // de 25% — no Nv400 o regular mais próximo é o Espectro Celestial Nv455 (55 níveis acima);
    // no jogo o teto por golpe (balance.json > hitCap) e a armadura cortam (sem hit-kill).
    assert.ok(mobDmgPct >= minDmgPct && mobDmgPct <= 0.38, `Lv ${lv}: mobDmgPct fora da faixa (${(mobDmgPct * 100).toFixed(1)}%)`);

    const sks = PS.getSkillsForSaint(saint, lv, progCfg, st.maxCosmo);
    assert.ok(sks[0].cost >= st.maxCosmo * 0.08 && sks[0].cost <= st.maxCosmo * 0.25, `Lv ${lv}: custo mana skill 1 desproporcional (${sks[0].cost}/${st.maxCosmo})`);
  }
});

console.log(`\nALL ${passed} PROGRESSION UNIT TESTS PASSED!`);
