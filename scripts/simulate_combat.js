#!/usr/bin/env node
/**
 * Simulador de Combate & Progressão (Lv 1–600) usando exatamente os módulos do jogo.
 * Uso:
 *   node scripts/simulate_combat.js
 *   node scripts/simulate_combat.js --report
 *   node scripts/simulate_combat.js --level 1 --stars 1 --char pegasus --monster m_map1_01 --combats 1000
 */
const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.resolve(ROOT_DIR, "web-export", "data");
const JS_DIR = path.resolve(ROOT_DIR, "web-export", "js");

const BS = require(path.join(JS_DIR, "balanceSystem.js"));
const PS = require(path.join(JS_DIR, "progression.js"));
const SS = require(path.join(JS_DIR, "starSystem.js"));
const CM_Char = require(path.join(JS_DIR, "characterManager.js"));
const TS = require(path.join(JS_DIR, "trainingSystem.js"));
const SkS = require(path.join(JS_DIR, "skillSystem.js"));
const CM = require(path.join(JS_DIR, "combatManager.js"));
const CM_Craft = require(path.join(JS_DIR, "craftManager.js"));

const balanceCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "balance.json"), "utf8"));
const progCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "progression.json"), "utf8"));
const mobCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "monsters.json"), "utf8"));
const dropCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "drops.json"), "utf8"));
const pacingCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "pacing.json"), "utf8"));
const charCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "characters.json"), "utf8"));
const starCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "stars.json"), "utf8"));
const trainCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "training.json"), "utf8"));
const skillCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "skills.json"), "utf8"));
const combatCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "combat.json"), "utf8"));
const setsCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "craft_sets.json"), "utf8"));
const recCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "craft_recipes.json"), "utf8"));
const matCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "craft_materials.json"), "utf8"));

BS.init(balanceCfg);
PS.init(progCfg, mobCfg, dropCfg, pacingCfg);
SS.init(starCfg);
TS.init(trainCfg);
SkS.init(skillCfg);
CM_Char.init(charCfg, SS, TS, PS);
CM.init(combatCfg);
CM_Craft.init(setsCfg, recCfg, matCfg, dropCfg);

if (typeof global !== "undefined") global.CraftManager = CM_Craft;
if (typeof window !== "undefined") window.CraftManager = CM_Craft;

const SLOTS = [
  { key: "helm" },
  { key: "chest" },
  { key: "gauntlets" },
  { key: "greaves" },
  { key: "relic" }
];

function buildBenchmarkState(level, stars = 1, charId = "pegasus") {
  const lv = Math.max(1, Math.min(600, Math.floor(level)));
  const upLv = lv === 1 ? 1 : Math.max(1, Math.round(lv * 0.5));
  let eq = {};
  const unlockedSets = CM_Craft.getSets().filter((s) => s.craftable && lv >= Number(s.unlockLevel || 1));
  if (lv < 100 || unlockedSets.length === 0) {
    eq = {
      helm: { atk: 2, def: 1, hp: 12, setId: "pegasus" },
      chest: { atk: 3, def: 2, hp: 25, setId: "pegasus" },
      gauntlets: { atk: 2, def: 0, hp: 10, setId: "pegasus" },
      greaves: { atk: 1, def: 1, hp: 10, setId: "pegasus" },
      relic: { atk: 2, def: 1, hp: 10, setId: "pegasus" }
    };
  } else {
    const bestSet = unlockedSets[unlockedSets.length - 1];
    for (const s of SLOTS) {
      eq[s.key] = CM_Craft.generateCraftedItem(bestSet.id, s.key, () => 0.35);
    }
  }
  const effectiveStars = Math.max(1, Math.min(7, stars || (1 + Math.min(6, Math.floor(lv / 90)))));
  const starTier = lv < 150 ? "bronze" : lv < 350 ? "silver" : "gold";
  const trainLv = lv <= 1 ? 1 : Math.min(60, Math.max(1, Math.round(lv * 0.10)));
  return {
    saintId: charId,
    level: lv,
    stars: effectiveStars,
    tier: 0,
    ascension: Math.floor(lv / 150),
    upgrades: { atkLevel: upLv, hpLevel: upLv, cosmoLevel: upLv },
    equipment: eq,
    characters: { [charId]: { unlocked: true, level: lv, starTier, stars: effectiveStars } },
    trainingByChar: {
      [charId]: {
        melee: { level: trainLv, points: 0 },
        cosmo: { level: trainLv, points: 0 },
        shielding: { level: trainLv, points: 0 },
        dodge: { level: Math.max(1, Math.floor(trainLv * 0.7)), points: 0 }
      }
    },
    trainingShared: {},
    fragments: {}
  };
}

function getEffectiveSkillComboMult(state, charId, maxCosmo) {
  if ((state.level || 1) <= 15) return 1.0;
  const sks = SkS.getMergedSkills(state, charId, maxCosmo, TS).filter((s) => s.unlocked && (s.mult || 0) > 0);
  if (sks.length === 0) return 1.0;
  const avgSkill = sks.reduce((a, s) => a + (s.mult || 1), 0) / sks.length;
  // Blend basic attacks + skill rotation cadence (1.25x at Lv20 scaling up to ~2.7x with full 12-skill combo)
  return Math.min(2.9, Math.max(1.15, 0.85 + avgSkill * 0.68 + sks.length * 0.06));
}

function simulateScenario({ level = 1, stars = null, charId = "pegasus", monsterId = null, combats = 1000 }) {
  const autoStars = stars != null ? stars : (1 + Math.min(6, Math.floor(level / 90)));
  const state = buildBenchmarkState(level, autoStars, charId);
  const armorTierMults = progCfg.combatBalance.armorTierMultipliers || [1, 1.12, 1.26, 1.42];
  const armorMult = armorTierMults[state.tier] || 1.0;
  const pStats = CM_Char.computeCharacterStats(state, charId, { atkMult: armorMult, hpMult: armorMult }, SLOTS);
  const comboSkillMult = getEffectiveSkillComboMult(state, charId, pStats.maxCosmo);

  const mob = monsterId
    ? mobCfg.monsters.find((m) => m.id === monsterId)
    : mobCfg.monsters
        .filter((m) => !m.isBoss && !m.isMiniBoss)
        .reduce((a, b) => Math.abs(b.level - level) < Math.abs(a.level - level) ? b : a);

  if (!mob) throw new Error(`Monstro não encontrado: ${monsterId}`);

  const pInterval = CM.getAttackIntervalSec(charId);
  const mInterval = BS.getMonsterAttackInterval(mob, mob.regionId);
  const maxPct = BS.getMaxHitPctForContext(level, { isBoss: mob.isBoss || mob.isMiniBoss, regionId: mob.regionId });
  const stance = CM.getStance("balanced");
  const tierBal = BS.getTierBalance(level);

  let totalTtk = 0;
  let totalTtd = 0;
  let playerDeaths = 0;
  let hitsReceivedCount = 0;
  let hitsReceivedSum = 0;
  let maxDmgReceived = 0;
  let capBreaches = 0;

  for (let c = 0; c < combats; c++) {
    let pHp = pStats.maxHp;
    let mHp = mob.hp;
    let t = 0;
    let pCd = 0;
    let mCd = mInterval * 0.5;
    let invuln = 0;
    const dt = 0.05;

    while (pHp > 0 && mHp > 0 && t < 300) {
      t += dt;
      pCd -= dt;
      mCd -= dt;
      if (invuln > 0) invuln = Math.max(0, invuln - dt);

      if (pCd <= 0) {
        pCd += pInterval;
        const hitOk = CM.computeHitAndDodge({
          attackerLv: level,
          defenderLv: mob.level,
          hitBonus: pStats.hitBonus || 0,
          stance,
          isPlayerAttacking: true
        }).hit;
        if (hitOk) {
          const crit = Math.random() < (pStats.critChance || 0.10);
          const roll = BS.computeDamage({
            attackerAtk: pStats.atk,
            defenderDef: mob.def,
            skillMult: comboSkillMult,
            stanceMult: stance.dmgMult,
            isCrit: crit
          });
          mHp -= roll.damage;
        }
      }

      if (mHp > 0 && mCd <= 0) {
        mCd += mInterval;
        if (invuln <= 0) {
          const evade = CM.computeHitAndDodge({
            attackerLv: mob.level,
            defenderLv: level,
            dodgeBonus: pStats.dodgeBonus || 0,
            stance,
            isPlayerAttacking: false
          });
          if (evade.hit && !evade.dodged) {
            const roll = BS.computeDamage({
              attackerAtk: mob.atk,
              defenderDef: pStats.def,
              targetMaxHp: pStats.maxHp,
              maxHitPctHp: maxPct
            });
            hitsReceivedCount++;
            hitsReceivedSum += roll.damage;
            if (roll.damage > maxDmgReceived) maxDmgReceived = roll.damage;
            if (roll.damage > Math.floor(pStats.maxHp * maxPct) + 1) capBreaches++;
            pHp -= roll.damage;
            const inv = BS.isHeavyHitForInvuln(roll.damage, pStats.maxHp);
            if (inv.trigger) invuln = inv.durationSec;
          }
        }
      }
    }

    if (pHp <= 0) playerDeaths++;
    else totalTtk += t;

    let sHp = pStats.maxHp;
    let st = 0;
    let sInv = 0;
    while (sHp > 0 && st < 400) {
      st += mInterval;
      if (sInv > 0) sInv = Math.max(0, sInv - mInterval);
      if (sInv <= 0) {
        const evade = CM.computeHitAndDodge({
          attackerLv: mob.level,
          defenderLv: level,
          dodgeBonus: pStats.dodgeBonus || 0,
          stance,
          isPlayerAttacking: false
        });
        if (evade.hit && !evade.dodged) {
          const roll = BS.computeDamage({
            attackerAtk: mob.atk,
            defenderDef: pStats.def,
            targetMaxHp: pStats.maxHp,
            maxHitPctHp: maxPct
          });
          sHp -= roll.damage;
          const inv = BS.isHeavyHitForInvuln(roll.damage, pStats.maxHp);
          if (inv.trigger) sInv = inv.durationSec;
        }
      }
    }
    totalTtd += st;
  }

  const wins = Math.max(1, combats - playerDeaths);
  const avgDmg = hitsReceivedCount > 0 ? hitsReceivedSum / hitsReceivedCount : 0;
  return {
    scenario: `${charId} Lv.${level} (${autoStars}★) vs ${mob.name} (Lv.${mob.level}, ${mob.regionId})`,
    tier: tierBal.name,
    playerHp: pStats.maxHp,
    playerAtk: pStats.atk,
    playerDef: pStats.def,
    mobHp: mob.hp,
    mobAtk: mob.atk,
    mobDef: mob.def,
    combats,
    avgTtkSec: Number((totalTtk / wins).toFixed(2)),
    avgTtdSec: Number((totalTtd / combats).toFixed(2)),
    avgDmgReceived: Number(avgDmg.toFixed(1)),
    maxDmgReceived,
    maxDmgPctHp: Number(((maxDmgReceived / pStats.maxHp) * 100).toFixed(2)),
    capPctHp: Number((maxPct * 100).toFixed(1)),
    playerDeathPct: Number(((playerDeaths / combats) * 100).toFixed(2)),
    capBreaches
  };
}

function analyticRowForLevel(lv) {
  const autoStars = 1 + Math.min(6, Math.floor(lv / 90));
  const state = buildBenchmarkState(lv, autoStars, "pegasus");
  const armorTierMults = progCfg.combatBalance.armorTierMultipliers || [1, 1.12, 1.26, 1.42];
  const armorMult = armorTierMults[state.tier] || 1.0;
  const pStats = CM_Char.computeCharacterStats(state, "pegasus", { atkMult: armorMult, hpMult: armorMult }, SLOTS);
  const regulars = mobCfg.monsters.filter((m) => !m.isBoss && !m.isMiniBoss);
  const mob = regulars.reduce((a, b) => Math.abs(b.level - lv) < Math.abs(a.level - lv) ? b : a);
  const pInt = CM.getAttackIntervalSec("pegasus");
  const mInt = BS.getMonsterAttackInterval(mob, mob.regionId);
  const maxPct = BS.getMaxHitPctForContext(lv, { isBoss: false, regionId: mob.regionId });
  const defConst = Number(balanceCfg.damageFormula.defConstant || 100);

  const playerHit = Math.max(1, pStats.atk * (defConst / (defConst + mob.def)));
  const expectedDmg = Math.min(
    Math.floor(pStats.maxHp * maxPct),
    Math.max(1, mob.atk * (defConst / (defConst + pStats.def)))
  );
  const ttk = Number(((mob.hp / playerHit) * pInt).toFixed(2));
  const ttd = Number(((pStats.maxHp / Math.max(1, expectedDmg)) * mInt).toFixed(2));
  const xpReq = PS.getXpRequired(lv);
  const xpGain = PS.computeMonsterXpGain(lv, mob).xp;
  const kills = xpReq > 0 ? Number((xpReq / Math.max(1, xpGain)).toFixed(1)) : 0;

  return {
    level: lv,
    tier: PS.getDifficultyTier(lv).name,
    pHp: pStats.maxHp,
    pAtk: pStats.atk,
    pDef: pStats.def,
    mobName: mob.name,
    mobLevel: mob.level,
    mobHp: mob.hp,
    mobAtk: mob.atk,
    mobDef: mob.def,
    xpReq,
    xpPerKill: xpGain,
    killsPerLevel: kills,
    h500: Number((kills / 500).toFixed(4)),
    h700: Number((kills / 700).toFixed(4)),
    h900: Number((kills / 900).toFixed(4)),
    xpPerHour700: Math.round(xpGain * 700),
    avgDmgIn: Number(expectedDmg.toFixed(1)),
    maxDmgPctHp: Number(((Math.min(Math.floor(pStats.maxHp * maxPct), expectedDmg * 1.15) / pStats.maxHp) * 100).toFixed(1)),
    ttk,
    ttd
  };
}

function evaluatePacingWindows(rows1to600) {
  const windows = (pacingCfg.targets && pacingCfg.targets.windows) || [];
  const results = [];
  const warnings = [];
  for (const w of windows) {
    let kills = 0;
    let h500 = 0;
    let h700 = 0;
    let h900 = 0;
    for (const r of rows1to600) {
      if (r.level >= w.minLevel && r.level < w.maxLevel) {
        kills += r.killsPerLevel;
        h500 += r.h500;
        h700 += r.h700;
        h900 += r.h900;
      }
    }
    const mult = Number(w.warnThresholdMult || 2.0);
    const limit2x = Number(w.targetHoursMax || 999) * mult;
    const tooSlow = h700 > limit2x;
    const tooFast = h700 < Number(w.targetHoursMin || 0) * 0.5;
    if (tooSlow) {
      warnings.push(`[ALERTA 2x] ${w.label}: ${h700.toFixed(2)}h excede 2x da meta (${limit2x.toFixed(2)}h)!`);
    }
    if (tooFast) {
      warnings.push(`[ALERTA RÁPIDO] ${w.label}: ${h700.toFixed(2)}h abaixo da metade do mínimo (${w.targetHoursMin}h).`);
    }
    results.push({
      id: w.id,
      label: w.label,
      minLevel: w.minLevel,
      maxLevel: w.maxLevel,
      targetMin: w.targetHoursMin,
      targetMax: w.targetHoursMax,
      kills: Math.round(kills),
      h500: Number(h500.toFixed(2)),
      h700: Number(h700.toFixed(2)),
      h900: Number(h900.toFixed(2)),
      status: tooSlow ? "ALERTA (>2x)" : (tooFast ? "ALERTA (<0.5x)" : "OK")
    });
  }
  return { results, warnings };
}

function generateBalanceReport(writeFile = true) {
  const rows = [];
  for (let lv = 1; lv <= 600; lv++) {
    rows.push(analyticRowForLevel(lv));
  }
  const { results: winResults, warnings } = evaluatePacingWindows(rows);

  const mobSimRows = [];
  for (const m of mobCfg.monsters) {
    const sim = simulateScenario({ level: m.level, charId: "pegasus", monsterId: m.id, combats: 250 });
    mobSimRows.push({ mob: m, sim });
    if (sim.capBreaches > 0) {
      warnings.push(`[CAP BREACH] ${m.name} (Nv.${m.level}): ${sim.capBreaches} violações de teto de golpe (${sim.maxDmgPctHp}% vs ${sim.capPctHp}%).`);
    }
    const tBal = BS.getTierBalance(m.level) || {};
    const maxTtkAllowed = Array.isArray(tBal.ttkRangeSec) ? Number(tBal.ttkRangeSec[1] || 15.5) : 15.5;
    const minTtdAllowed = Array.isArray(tBal.ttdRangeSec) ? Number(tBal.ttdRangeSec[0] || 26.0) : 26.0;
    if (!m.isBoss && !m.isMiniBoss && m.regionId !== "sanctuary_athena" && (sim.avgTtkSec < 4.5 || sim.avgTtkSec > maxTtkAllowed)) {
      warnings.push(`[TTK] ${m.name} (Nv.${m.level}): TTK=${sim.avgTtkSec}s fora da faixa esperada.`);
    }
    if (sim.avgTtdSec < minTtdAllowed) {
      warnings.push(`[TTD] ${m.name} (Nv.${m.level}): TTD=${sim.avgTtdSec}s abaixo de ${minTtdAllowed}s.`);
    }
  }

  const lines = [
    "# Tabela de Balanceamento & Ritmo (Níveis 1–600)",
    "",
    "Gerado automaticamente por `scripts/simulate_combat.js` a partir de `pacing.json`, `balance.json`, `progression.json`, `monsters.json` e `zones.json`.",
    "",
    "## 1. Resumo das Janelas de Progressão (500 / 700 / 900 kills/h)",
    "",
    "| Janela | Meta (700/h) | Kills Est. | 500 kills/h | 700 kills/h | 900 kills/h | Status |",
    "|---|---:|---:|---:|---:|---:|---|"
  ];
  for (const w of winResults) {
    lines.push(`| ${w.label} | ${w.targetMin}–${w.targetMax}h | ${w.kills} | ${w.h500}h | **${w.h700}h** | ${w.h900}h | ${w.status} |`);
  }

  lines.push("", "## 2. Alertas Automáticos", "");
  if (warnings.length === 0) {
    lines.push("- ✅ Nenhum alerta detectado (todas as janelas dentro da meta de `pacing.json`, 0 violações de Hit-Cap, TTD >= 35s).");
  } else {
    for (const warn of warnings) lines.push(`- ⚠️ ${warn}`);
  }

  lines.push(
    "",
    "## 3. Simulação por Monstro (250 combates cada)",
    "",
    "| Mapa | Monstro | Tipo | Nv | HP | ATK | DEF | XP Base | Respawn | TTK (s) | TTD (s) | Dano Máx %HP |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"
  );
  for (const { mob, sim } of mobSimRows) {
    const kind = mob.isBoss ? "Boss" : (mob.isMiniBoss ? "Mini-Boss" : "Normal");
    lines.push(
      `| ${mob.regionName} | ${mob.name} | ${kind} | ${mob.level} | ${mob.hp} | ${mob.atk} | ${mob.def} | ` +
      `${mob.xpBase} | ${mob.respawnSec}s | ${sim.avgTtkSec} | ${sim.avgTtdSec} | ${sim.maxDmgPctHp}% (cap ${sim.capPctHp}%) |`
    );
  }

  lines.push(
    "",
    "## 4. Tabela Completa Nível a Nível (1–600)",
    "",
    "| Nível | Faixa | HP Jog. | ATK Jog. | DEF Jog. | Mob Ref | XP Req. | XP/Mob | XP/h (700) | Kills/Nv | 500/h | 700/h | 900/h | TTK (s) | TTD (s) | Dano Máx %HP |",
    "|---:|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"
  );
  for (const r of rows) {
    lines.push(
      `| ${r.level} | ${r.tier} | ${r.pHp} | ${r.pAtk} | ${r.pDef} | ${r.mobName} (${r.mobLevel}) | ` +
      `${r.xpReq} | ${r.xpPerKill} | ${r.xpPerHour700} | ${r.killsPerLevel} | ` +
      `${r.h500}h | ${r.h700}h | ${r.h900}h | ${r.ttk} | ${r.ttd} | ${r.maxDmgPctHp}% |`
    );
  }

  if (writeFile) {
    fs.writeFileSync(path.join(ROOT_DIR, "BALANCE_TABLE_1_600.md"), lines.join("\n") + "\n", "utf8");
  }
  return { rows, winResults, mobSimRows, warnings };
}

function parseCliArgs() {
  const args = process.argv.slice(2);
  if (args.length === 0) return { mode: "default" };
  if (args.includes("--report")) return { mode: "report" };
  const out = { mode: "single", level: 1, stars: 1, charId: "pegasus", monsterId: null, combats: 1000 };
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i];
    const v = args[i + 1];
    if (k === "--level") out.level = Number(v);
    else if (k === "--stars") out.stars = Number(v);
    else if (k === "--char") out.charId = v;
    else if (k === "--monster") out.monsterId = v;
    else if (k === "--combats") out.combats = Number(v);
  }
  return out;
}

if (require.main === module) {
  const cli = parseCliArgs();
  if (cli.mode === "single") {
    const res = simulateScenario(cli);
    console.log(JSON.stringify(res, null, 2));
  } else {
    const rep = generateBalanceReport(true);
    console.log("=== JANELAS DE PROGRESSÃO (pacing.json) ===");
    for (const w of rep.winResults) {
      console.log(`  ${w.label.padEnd(28)} | ${w.kills} kills | 500/h=${w.h500}h | 700/h=${w.h700}h | 900/h=${w.h900}h | [${w.status}]`);
    }
    console.log(`\n=== ALERTAS (${rep.warnings.length}) ===`);
    for (const warn of rep.warnings) console.log(" ", warn);

    const keyScenarios = [
      { level: 1, stars: 1, charId: "pegasus", monsterId: "m_map1_01", combats: 1000 },
      { level: 1, stars: 1, charId: "pegasus", monsterId: "m_map1_02", combats: 1000 },
      { level: 8, stars: 1, charId: "pegasus", monsterId: "m_map1_04", combats: 1000 },
      { level: 15, stars: 1, charId: "pegasus", monsterId: "m_map1_mb1", combats: 1000 },
      { level: 25, stars: 1, charId: "dragon", combats: 1000 },
      { level: 50, stars: 2, charId: "cygnus", combats: 1000 },
      { level: 90, stars: 2, charId: "andromeda", combats: 1000 },
      { level: 200, stars: 3, charId: "pegasus", combats: 1000 },
      { level: 380, stars: 5, charId: "phoenix", combats: 1000 },
      { level: 580, stars: 7, charId: "pegasus", combats: 1000 }
    ];
    console.log("\n=== SIMULAÇÕES 1000 COMBATES (AMOSTRAGEM) ===");
    for (const sc of keyScenarios) {
      const res = simulateScenario(sc);
      console.log(
        `  [${res.tier}] ${res.scenario}: TTK=${res.avgTtkSec}s | TTD=${res.avgTtdSec}s | ` +
        `DmgMax=${res.maxDmgReceived} (${res.maxDmgPctHp}% vs ${res.capPctHp}%) | Deaths=${res.playerDeathPct}% | Breaches=${res.capBreaches}`
      );
    }
    console.log("\nRelatório salvo em BALANCE_TABLE_1_600.md");
  }
}

module.exports = { simulateScenario, buildBenchmarkState, generateBalanceReport, evaluatePacingWindows };
