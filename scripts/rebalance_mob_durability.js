#!/usr/bin/env node
/**
 * Rebalanceamento de RESISTÊNCIA dos monstros + compensação de XP/ouro.
 *
 * Problema: com todos os bônus (rotação contínua de magias, ataque básico a cada
 * ~0.9s, buff do personagem, Combo Cósmico, talentos, Despertar...) os monstros
 * morriam em 1–3s — eram "deletados". Este script:
 *
 *   1. Mede o TTK REAL de cada monstro com o modelo fiel ao engine
 *      (scripts/simulate_combat.js > simulateRealisticTtk), jogador de referência
 *      no MESMO nível do monstro, alvo único, sem bônus meta.
 *   2. Ajusta o HP até atingir o TTK-alvo de pacing.json > mobDurability.
 *   3. Mede a queda de kills/h causada pelo HP maior com o modelo do próprio jogo
 *      (offlineSystem.estimateKillTiming — packs, AoE, deslocamento) e compensa:
 *        xpBase   *= quedaKills/h * xpCompensation
 *        goldBase *= quedaKills/h * goldCompensation
 *   4. Calcula os multiplicadores das Casas do Zodíaco (guardas/boss gerados em
 *      maps.js, que batem MUITO forte — alvo de TTK menor: houseGuardTtkSec /
 *      houseBossTtkSec) e grava em pacing.json (houseGuard* e houseBoss*).
 *
 * Idempotente: os valores ORIGINAIS ficam em monsters.json > durabilityRebalance.originals
 * e cada execução recalcula a partir deles. Para desfazer: --restore.
 *
 * Uso:
 *   node scripts/rebalance_mob_durability.js            (aplica)
 *   node scripts/rebalance_mob_durability.js --dry      (só mostra a tabela)
 *   node scripts/rebalance_mob_durability.js --restore  (volta aos valores originais)
 *   node scripts/rebalance_mob_durability.js --force    (recalcula mesmo sobre a calibração v2)
 *   Depois de mudar HP: node scripts/rebalance_mob_damage.js (mantém o TTD mínimo)
 * Desde 2026-11-28 a calibração final é scripts/rebalance_difficulty_tiers.js (dificuldade por fase).
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "web-export", "data");
const JS = path.join(ROOT, "web-export", "js");
const MON_PATH = path.join(DATA, "monsters.json");
const PACING_PATH = path.join(DATA, "pacing.json");

const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const RESTORE = args.includes("--restore");

const monCfg = JSON.parse(fs.readFileSync(MON_PATH, "utf8"));
const pacing = JSON.parse(fs.readFileSync(PACING_PATH, "utf8"));
const dur = pacing.mobDurability || {};

const FORCE = args.includes("--force");
if (!RESTORE && !DRY && !FORCE && monCfg.durabilityRebalance && Number(monCfg.durabilityRebalance.version) >= 2) {
  // A calibração v2 (2026-11) partiu dos valores ANTERIORES (HP nunca menor, XP/h igual, ouro/h x1.35
  // medido com o tempo por abate) — recalcular só a partir dos originais desfaria isso.
  console.error("monsters.json já está na calibração v2 (veja durabilityRebalance.note). Use --dry para ver a tabela ou --force para recalcular a partir dos originais.");
  process.exit(1);
}
const meta = monCfg.durabilityRebalance || { version: 1, originals: {} };
const originals = meta.originals || {};
for (const m of monCfg.monsters) {
  if (!originals[m.id]) originals[m.id] = { hp: m.hp, xpBase: m.xpBase, goldBase: m.goldBase };
}

function writeMonsters(cfg) {
  fs.writeFileSync(MON_PATH, JSON.stringify(cfg, null, 2) + "\n", "utf8");
}

if (RESTORE) {
  for (const m of monCfg.monsters) {
    const o = originals[m.id];
    if (o) Object.assign(m, { hp: o.hp, xpBase: o.xpBase, goldBase: o.goldBase });
  }
  delete monCfg.durabilityRebalance;
  writeMonsters(monCfg);
  console.log("monsters.json restaurado aos valores originais.");
  process.exit(0);
}

// O simulador recebe o monstro/HP explicitamente (hpOverride), então o conteúdo
// atual de monsters.json no disco não interfere no cálculo.
const SIM = require("./simulate_combat.js");
const PS = require(path.join(JS, "progression.js"));
const CMc = require(path.join(JS, "characterManager.js"));
const BS = require(path.join(JS, "balanceSystem.js"));
const OS = require(path.join(JS, "offlineSystem.js"));
const deps = { PS, CM: CMc, Bal: BS };

function targetTtkFor(mob) {
  if (mob.isBoss) return Number(dur.bossTtkSec || 35);
  if (mob.isMiniBoss) return Number(dur.miniBossTtkSec || 20);
  const bands = dur.targetRealTtkSec || [];
  for (const b of bands) {
    if (mob.level >= b.minLevel && mob.level <= b.maxLevel) return Number(b.ttkSec);
  }
  return 8;
}

const RUNS = 90;
function ttkAt(mob, hp) {
  return SIM.simulateRealisticTtk({ level: mob.level, mob, hpOverride: hp, runs: RUNS, seed: 777 }).ttk;
}

/** Busca binária do HP que atinge o TTK-alvo (TTK é monótono no HP). */
function solveHp(mob, target) {
  let lo = mob.hp;
  let hi = mob.hp;
  if (ttkAt(mob, lo) >= target) return mob.hp; // já resistente o bastante: nunca reduz HP
  while (ttkAt(mob, hi) < target && hi < mob.hp * 64) hi *= 2;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (ttkAt(mob, mid) < target) lo = mid; else hi = mid;
  }
  return hi;
}

function roundNice(v) {
  if (v < 1000) return Math.round(v / 5) * 5;
  if (v < 10000) return Math.round(v / 10) * 10;
  if (v < 100000) return Math.round(v / 50) * 50;
  return Math.round(v / 100) * 100;
}

function secPerKill(mob, hp) {
  const st = SIM.buildBenchmarkState(mob.level, null, "pegasus");
  st.saintId = "pegasus";
  const spawners = Math.max(60, monCfg.monsters.filter((x) => x.regionId === mob.regionId).length * 16);
  return OS.estimateKillTiming(st, [Object.assign({}, mob, { hp })], deps, mob.regionId, spawners).secPerKill;
}

const xpComp = Number(dur.xpCompensation ?? 1.0);
const goldComp = Number(dur.goldCompensation ?? 1.0);

const rows = [];
const factorsById = {};
// 1) Regulares primeiro (bosses herdam o fator de kills/h do regular mais próximo)
const ordered = [...monCfg.monsters].sort((a, b) => Number(Boolean(a.isBoss || a.isMiniBoss)) - Number(Boolean(b.isBoss || b.isMiniBoss)));
for (const m of ordered) {
  const o = originals[m.id];
  const base = Object.assign({}, m, { hp: o.hp, xpBase: o.xpBase, goldBase: o.goldBase });
  const target = targetTtkFor(base);
  const ttk0 = ttkAt(base, o.hp);
  const newHp = roundNice(solveHp(base, target));
  const ttk1 = ttkAt(base, newHp);

  let killFactor;
  if (!m.isBoss && !m.isMiniBoss) {
    killFactor = secPerKill(base, newHp) / Math.max(0.01, secPerKill(base, o.hp));
  } else {
    const regs = monCfg.monsters.filter((x) => x.regionId === m.regionId && !x.isBoss && !x.isMiniBoss && factorsById[x.id]);
    const near = regs.reduce((a, b) => (!a || Math.abs(b.level - m.level) < Math.abs(a.level - m.level)) ? b : a, null);
    // Boss/mini-boss não são limitados por kills/h (têm respawn longo): a recompensa
    // acompanha o MENOR entre a queda de ritmo dos regulares e o aumento de HP.
    killFactor = Math.min(near ? factorsById[near.id].killFactor : Infinity, newHp / o.hp);
  }
  const xpMult = Math.max(1, killFactor * xpComp);
  const goldMult = Math.max(1, killFactor * goldComp);
  const newXp = Math.max(1, Math.round(o.xpBase * xpMult));
  const newGold = Math.max(1, Math.round(o.goldBase * goldMult));
  factorsById[m.id] = {
    hpMult: Number((newHp / o.hp).toFixed(3)),
    killFactor: Number(killFactor.toFixed(3)),
    xpMult: Number((newXp / o.xpBase).toFixed(3)),
    goldMult: Number((newGold / o.goldBase).toFixed(3))
  };
  rows.push({ m, o, newHp, newXp, newGold, ttk0, ttk1, target, f: factorsById[m.id] });
}

// 2) Casas do Zodíaco (maps.js createZodiacHouseMap): guarda médio e boss médio
function houseGuard(lv, elite) {
  return {
    id: "house_guard", name: "Guarda (Casa)", regionId: "twelve_houses", level: lv,
    hp: Math.round((3800 + (lv - 250) * 24 + (elite ? 1400 : 0)) * 1.55),
    def: Math.min(440, Math.round(270 + (lv - 250) * 0.9)), isBoss: false, isMiniBoss: false
  };
}
function houseBoss(lv) {
  return { id: "house_boss", name: "Cavaleiro de Ouro", regionId: "twelve_houses", level: lv, hp: Math.round((10500 + (lv - 265) * 48) * 1.55), def: 420, isBoss: true, isMiniBoss: false };
}
const houseRows = [];
const guardMults = [];
const bossMults = [];
for (const glv of [268, 324, 380, 442]) {
  const g = houseGuard(glv, false);
  const gHp = solveHp(g, Number(dur.houseGuardTtkSec || 5));
  guardMults.push(gHp / g.hp);
  const b = houseBoss(glv + 12);
  const bHp = solveHp(b, Number(dur.houseBossTtkSec || 9));
  bossMults.push(bHp / b.hp);
  houseRows.push({ glv, gMult: gHp / g.hp, bMult: bHp / b.hp });
}
const avg = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const houseGuardHpMult = Number(avg(guardMults).toFixed(2));
const houseBossHpMult = Number(avg(bossMults).toFixed(2));
// kills/h das Casas cai ~ na mesma proporção dos regulares de Nv. 260–440
const lateRegs = rows.filter((r) => !r.m.isBoss && !r.m.isMiniBoss && r.m.level >= 250 && r.m.level <= 450);
const lateKill = avg(lateRegs.map((r) => r.f.killFactor)) || 3;
const houseGuardXpMult = Number(Math.max(1, lateKill * xpComp).toFixed(2));
const houseGuardGoldMult = Number(Math.max(1, lateKill * goldComp).toFixed(2));

// ---- Saída ----
console.log("Monstro".padEnd(34), "Nv".padStart(4), "HP".padStart(8), "→", "HP novo".padStart(9), "xHP".padStart(5), "TTK".padStart(6), "→", "TTK".padStart(5), "kills/h÷".padStart(8), "XP".padStart(6), "→", "XP".padStart(6), "Ouro".padStart(6), "→", "Ouro".padStart(6));
for (const r of rows.sort((a, b) => a.m.level - b.m.level)) {
  const tag = r.m.isBoss ? " [BOSS]" : (r.m.isMiniBoss ? " [MINI]" : "");
  console.log(
    (r.m.name + tag).slice(0, 34).padEnd(34), String(r.m.level).padStart(4), String(r.o.hp).padStart(8), "→", String(r.newHp).padStart(9),
    r.f.hpMult.toFixed(2).padStart(5), r.ttk0.toFixed(1).padStart(6), "→", r.ttk1.toFixed(1).padStart(5), r.f.killFactor.toFixed(2).padStart(8),
    String(r.o.xpBase).padStart(6), "→", String(r.newXp).padStart(6), String(r.o.goldBase).padStart(6), "→", String(r.newGold).padStart(6)
  );
}
console.log(`\nCasas do Zodíaco: guardas HP x${houseGuardHpMult}, boss HP x${houseBossHpMult}, XP x${houseGuardXpMult}, ouro x${houseGuardGoldMult}`);
for (const h of houseRows) console.log(`  guarda Nv.${h.glv}: x${h.gMult.toFixed(2)} | boss Nv.${h.glv + 12}: x${h.bMult.toFixed(2)}`);

if (DRY) {
  console.log("\n(--dry) nada foi gravado.");
  process.exit(0);
}

for (const r of rows) {
  r.m.hp = r.newHp;
  r.m.xpBase = r.newXp;
  r.m.goldBase = r.newGold;
}
monCfg.durabilityRebalance = {
  version: 1,
  generatedBy: "scripts/rebalance_mob_durability.js",
  note: "hp/xpBase/goldBase atuais = originais x fatores abaixo. 'killFactor' = queda de kills/h prevista pelo modelo do jogo (offlineSystem) com o HP novo.",
  xpCompensation: xpComp,
  goldCompensation: goldComp,
  factors: factorsById,
  originals
};
writeMonsters(monCfg);

pacing.mobDurability = Object.assign({}, dur, {
  houseGuardHpMult,
  houseBossHpMult,
  houseGuardXpMult,
  houseGuardGoldMult
});
fs.writeFileSync(PACING_PATH, JSON.stringify(pacing, null, 1) + "\n", "utf8");
console.log("\nmonsters.json e pacing.json atualizados.");
