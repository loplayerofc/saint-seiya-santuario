#!/usr/bin/env node
/**
 * ETAPA 0 — Diagnóstico do tempo das skills.
 * Simula 60s de combate com o modelo fiel ao engine (replica tickAutoCombo +
 * cooldowns individuais) e registra, por skill, os intervalos reais entre disparos.
 * Uso: node scripts/diagnose_skill_timing.js [--level N] [--char pegasus]
 */
const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "web-export", "data");
const JS_DIR = path.join(ROOT_DIR, "web-export", "js");

const PS = require(path.join(JS_DIR, "progression.js"));
const SS = require(path.join(JS_DIR, "starSystem.js"));
const CM_Char = require(path.join(JS_DIR, "characterManager.js"));
const TS = require(path.join(JS_DIR, "trainingSystem.js"));
const SkS = require(path.join(JS_DIR, "skillSystem.js"));
const CM = require(path.join(JS_DIR, "combatManager.js"));

const progCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "progression.json"), "utf8"));
const mobCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "monsters.json"), "utf8"));
const charCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "characters.json"), "utf8"));
const starCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "stars.json"), "utf8"));
const trainCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "training.json"), "utf8"));
const skillCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "skills.json"), "utf8"));
const combatCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "combat.json"), "utf8"));

PS.init(progCfg, mobCfg, JSON.parse("{}"), JSON.parse("{}"));
SS.init(starCfg);
TS.init(trainCfg);
SkS.init(skillCfg);
CM_Char.init(charCfg, SS, TS, PS);
CM.init(combatCfg);

const SLOTS = [{ key: "helm" }, { key: "chest" }, { key: "gauntlets" }, { key: "greaves" }, { key: "relic" }];

function buildState(level, stars, charId) {
  const lv = Math.max(1, Math.min(600, Math.floor(level)));
  const upLv = lv === 1 ? 1 : Math.max(1, Math.round(lv * 0.5));
  const trainLv = lv <= 1 ? 1 : Math.min(60, Math.max(1, Math.round(lv * 0.10)));
  const effectiveStars = Math.max(1, Math.min(7, stars || (1 + Math.min(6, Math.floor(lv / 90)))));
  const starTier = lv < 150 ? "bronze" : lv < 350 ? "silver" : "gold";
  return {
    saintId: charId,
    level: lv,
    stars: effectiveStars,
    tier: 0,
    ascension: Math.floor(lv / 150),
    upgrades: { atkLevel: upLv, hpLevel: upLv, cosmoLevel: upLv },
    equipment: {
      helm: { atk: 2, def: 1, hp: 12, setId: "pegasus" },
      chest: { atk: 3, def: 2, hp: 25, setId: "pegasus" },
      gauntlets: { atk: 2, def: 0, hp: 10, setId: "pegasus" },
      greaves: { atk: 1, def: 1, hp: 10, setId: "pegasus" },
      relic: { atk: 2, def: 1, hp: 10, setId: "pegasus" }
    },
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

function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const LEVEL = Number(arg("level", 250));
const CHAR = arg("char", "pegasus");
const DURATION = 60;
const DT = 0.05;

const state = buildState(LEVEL, 3, CHAR);
const pStats = CM_Char.computeCharacterStats(state, CHAR, {}, SLOTS);
const skills = SkS.getMergedSkills(state, CHAR, pStats.maxCosmo, 64).filter((s) => s.unlocked);
const mob = mobCfg.monsters.find((m) => m.id === "m_map1_01") || mobCfg.monsters[0];
const interval = CM.getAttackIntervalSec(CHAR);
const basicTimer = Math.min(0.90, Math.max(0.22, (interval * 0.65) / Math.max(0.8, Number(pStats.attackSpeedMult || 1))));

console.log(`Personagem ${CHAR} Nv.${LEVEL}  •  ${DURATION}s de combate  •  DT=${DT}s`);
console.log(`Ataque básico (attackTimer): ${basicTimer.toFixed(2)}s`);
console.log(`Skills disponíveis (${skills.length}):`);
skills.forEach((s, i) => console.log(`  [${i}] ${s.name}  cd=${s.cooldown}s  cost=${s.cost}  type=${s.type}`));
console.log("");

// Loop fiel ao novo modelo: cooldown individual + exaustão de grupo + prioridade
const typeRank = { ultimate: 0, special: 1, burst: 2, fast: 3 };
const order = skills
  .map((sk, i) => ({ sk, i, rank: typeRank[SkS.getSkillType(i)] }))
  .sort((a, b) => a.rank - b.rank);

let atkT = 0;
let elapsed = 0;
let cosmo = pStats.maxCosmo;
let basicCount = 0;
const castTimes = []; // (t, idx | -1=basic)

while (elapsed < DURATION) {
  SkS.tick(DT);
  atkT -= DT;
  cosmo = Math.min(pStats.maxCosmo, cosmo + Number(pStats.cosmoRegenPerSec || 5) * DT);

  let fired = false;
  for (const { i, sk } of order) {
    const st = SkS.getSkillState(i, sk, cosmo);
    if (!st.ready) continue;
    cosmo -= sk.cost;
    SkS.markSkillCast(i, sk);
    castTimes.push({ t: elapsed, idx: i, name: sk.name });
    fired = true;
    break;
  }
  if (!fired && atkT <= 0) {
    atkT = basicTimer;
    basicCount++;
    castTimes.push({ t: elapsed, idx: -1, name: "Ataque Básico" });
  }
  elapsed += DT;
}

console.log("=== DISPARSOS ===");
console.log(`Ataques básicos: ${basicCount}`);
skills.forEach((s, i) => {
  const times = castTimes.filter((c) => c.idx === i).map((c) => c.t);
  if (!times.length) { console.log(`[${i}] ${s.name}: nenhum disparo`); return; }
  const gaps = times.slice(1).map((t, j) => t - times[j]);
  const avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  const min = gaps.length ? Math.min(...gaps) : 0;
  const max = gaps.length ? Math.max(...gaps) : 0;
  console.log(`[${i}] ${s.name}: ${times.length} disparos • intervalo médio ${avg.toFixed(2)}s (min ${min.toFixed(2)} / max ${max.toFixed(2)})`);
});

// Detectar disparos simultâneos (distância < 0.3s entre disparos de skills pesadas)
const heavy = castTimes.filter((c) => c.idx >= 0);
let overlaps = 0;
for (let i = 1; i < heavy.length; i++) {
  if (heavy[i].t - heavy[i - 1].t < 0.3) overlaps++;
}
console.log(`\nDisparos de skills próximos (<0.3s): ${overlaps}`);

// Intervalo entre todos os disparos (para ver a densidade)
const all = castTimes.map((c) => c.t);
const allGaps = all.slice(1).map((t, j) => t - all[j]);
console.log(`Total de disparos: ${all.length} • densidade: ${(all.length / DURATION).toFixed(2)} disparos/s`);
