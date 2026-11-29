#!/usr/bin/env node
/**
 * Dificuldade por FASE (early / mid / end game) — calibração v3 dos monstros.
 *
 * Alvos em web-export/data/pacing.json > difficultyTiers (pontos [nível, valor]
 * interpolados em linha reta), sempre contra o jogador de referência do MESMO
 * nível (scripts/simulate_combat.js, sem talentos nem Despertar):
 *   - regular:  HP até o TTK-alvo e ATQ até o TTD-alvo (tempo para morrer);
 *   - mini/chefe: HP até o TTK-alvo e ATQ até a chance de derrota-alvo (deathPct).
 * Recompensa:
 *   - XP e ouro por abate acompanham a mudança de abates/h (offlineSystem), então
 *     XP/h e ouro/h não mudam por causa do HP;
 *   - XP por abate × xpPacing (faixas por nível do monstro) ajusta o ritmo de subida.
 *
 * Idempotente: os valores de antes da v3 ficam em monsters.json > tierCalibration.baseline
 * e cada execução recalcula a partir deles. Os fatores compostos (desde os originais)
 * continuam em durabilityRebalance.factors (usados pelo saveGuard e pelo relatório).
 *
 * Uso:
 *   node scripts/rebalance_difficulty_tiers.js            (aplica)
 *   node scripts/rebalance_difficulty_tiers.js --dry      (só mostra a tabela)
 *   node scripts/rebalance_difficulty_tiers.js --restore  (volta ao baseline)
 *   node scripts/rebalance_difficulty_tiers.js --only=m_map7_09,m_map6_05 --dry
 *   node scripts/rebalance_difficulty_tiers.js --only=houses   (só as Casas do Zodíaco)
 */
"use strict";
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
const ONLY = (args.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);

const monCfg = JSON.parse(fs.readFileSync(MON_PATH, "utf8"));
const pacing = JSON.parse(fs.readFileSync(PACING_PATH, "utf8"));
const DT = pacing.difficultyTiers;
if (!DT) { console.error("pacing.json sem difficultyTiers."); process.exit(1); }

function writeMonsters(cfg) {
  fs.writeFileSync(MON_PATH, JSON.stringify(cfg, null, 2) + "\n", "utf8");
}

const calib = monCfg.tierCalibration || { version: 3, baseline: {} };
const baseline = calib.baseline || {};
const prevFactors = (monCfg.durabilityRebalance && monCfg.durabilityRebalance.factors) || {};
const baseFactors = calib.baseFactors || {};
for (const m of monCfg.monsters) {
  if (!baseline[m.id]) {
    baseline[m.id] = { hp: m.hp, atk: m.atk, dmgRange: Array.isArray(m.dmgRange) ? m.dmgRange.slice() : null, xpBase: m.xpBase, goldBase: m.goldBase };
  }
  if (!baseFactors[m.id] && prevFactors[m.id]) baseFactors[m.id] = Object.assign({}, prevFactors[m.id]);
}

if (RESTORE) {
  for (const m of monCfg.monsters) {
    const b = baseline[m.id];
    if (!b) continue;
    Object.assign(m, { hp: b.hp, atk: b.atk, xpBase: b.xpBase, goldBase: b.goldBase });
    if (b.dmgRange) m.dmgRange = b.dmgRange.slice();
    if (monCfg.durabilityRebalance && baseFactors[m.id]) monCfg.durabilityRebalance.factors[m.id] = baseFactors[m.id];
  }
  delete monCfg.tierCalibration;
  writeMonsters(monCfg);
  console.log("monsters.json restaurado ao baseline (antes da dificuldade por fase).");
  process.exit(0);
}

/** Interpolação linear entre pontos [nível, valor]. */
function curve(points, lv) {
  const pts = (points || []).slice().sort((a, b) => a[0] - b[0]);
  if (!pts.length) return null;
  if (lv <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [l1, v1] = pts[i];
    const [l0, v0] = pts[i - 1];
    if (lv <= l1) return v0 + (v1 - v0) * ((lv - l0) / Math.max(1e-9, l1 - l0));
  }
  return pts[pts.length - 1][1];
}

function kindOf(m) { return m.isBoss ? "boss" : (m.isMiniBoss ? "miniBoss" : "regular"); }
function tierOf(lv) { return (DT.tiers || []).find((t) => lv >= t.minLevel && lv <= t.maxLevel) || { id: "?" }; }

const SIM = require("./simulate_combat.js");
const PS = require(path.join(JS, "progression.js"));
const CMc = require(path.join(JS, "characterManager.js"));
const BS = require(path.join(JS, "balanceSystem.js"));
const OS = require(path.join(JS, "offlineSystem.js"));
const deps = { PS, CM: CMc, Bal: BS };
const simMobs = SIM.mobCfg.monsters;

/** Avalia com Math.random semeado (busca binária estável). */
function seeded(seed, fn) {
  const orig = Math.random;
  let s = seed >>> 0;
  Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  try { return fn(); } finally { Math.random = orig; }
}

function ttkAt(mob, hp) {
  return SIM.simulateRealisticTtk({ level: mob.level, mob, hpOverride: hp, runs: 60, seed: 777 }).ttk;
}

function setAtk(target, b, factor) {
  target.atk = Math.max(1, Math.round(b.atk * factor));
  if (b.dmgRange) target.dmgRange = b.dmgRange.map((v) => Math.max(1, Math.round(v * factor)));
}

function scenario(simMob, combats, seed) {
  return seeded(seed, () => SIM.simulateScenario({ level: simMob.level, charId: "pegasus", monsterId: simMob.id, combats }));
}

function roundNice(v) {
  if (v < 1000) return Math.round(v / 5) * 5;
  if (v < 10000) return Math.round(v / 10) * 10;
  if (v < 100000) return Math.round(v / 50) * 50;
  return Math.round(v / 100) * 100;
}

/** HP que atinge o TTK-alvo (sobe ou desce a partir do baseline). */
function solveHp(mob, startHp, target) {
  let lo = startHp;
  let hi = startHp;
  if (ttkAt(mob, startHp) < target) {
    while (ttkAt(mob, hi) < target && hi < startHp * 32) hi *= 1.6;
    lo = hi / 1.6;
  } else {
    while (ttkAt(mob, lo) >= target && lo > startHp / 32) lo /= 1.6;
    hi = lo * 1.6;
  }
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (ttkAt(mob, mid) < target) lo = mid; else hi = mid;
  }
  return hi;
}

/** Fator de ATQ (sobre o baseline) que atinge o alvo. metric(f) cresce quando f DIMINUI. */
function solveAtkFactor(simMob, b, metric, target, range = [0.1, 6]) {
  // metric decrescente em f (TTD cai com mais ATQ) ou crescente (derrota sobe com mais ATQ)
  let lo = range[0];
  let hi = range[1];
  for (let i = 0; i < 14; i++) {
    const mid = Math.sqrt(lo * hi);
    setAtk(simMob, b, mid);
    if (metric() > target) lo = mid; else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

function secPerKill(mob, hp) {
  const st = SIM.buildBenchmarkState(mob.level, null, "pegasus");
  st.saintId = "pegasus";
  const spawners = Math.max(60, monCfg.monsters.filter((x) => x.regionId === mob.regionId).length * 16);
  return OS.estimateKillTiming(st, [Object.assign({}, mob, { hp })], deps, mob.regionId, spawners).secPerKill;
}

const rows = [];
const kfById = {};
const ordered = [...monCfg.monsters].sort((a, b) => Number(kindOf(a) !== "regular") - Number(kindOf(b) !== "regular") || a.level - b.level);
const t0 = Date.now();
for (const m of ordered) {
  if (ONLY.length && !ONLY.includes(m.id)) continue;
  const b = baseline[m.id];
  const kind = kindOf(m);
  const spec = DT[kind] || DT.regular;
  const simMob = simMobs.find((x) => x.id === m.id);
  const base = Object.assign({}, m, { hp: b.hp, atk: b.atk, dmgRange: b.dmgRange ? b.dmgRange.slice() : m.dmgRange });

  // 1) HP pelo TTK
  const ttkTarget = curve(spec.ttkSec, m.level);
  const ttk0 = ttkAt(base, b.hp);
  const newHp = roundNice(solveHp(base, b.hp, ttkTarget));
  const ttk1 = ttkAt(base, newHp);
  simMob.hp = newHp;

  // 2) ATQ pelo TTD (regular) ou pela chance de derrota (mini/chefe)
  setAtk(simMob, b, 1);
  let factor;
  let before;
  let after;
  let target;
  if (kind === "regular") {
    target = curve(spec.ttdSec, m.level);
    before = scenario(simMob, 80, 99).avgTtdSec;
    factor = solveAtkFactor(simMob, b, () => scenario(simMob, 80, 99).avgTtdSec, target);
    setAtk(simMob, b, factor);
    after = scenario(simMob, 120, 5).avgTtdSec;
  } else {
    target = curve(spec.deathPct, m.level);
    before = scenario(simMob, 500, 99).playerDeathPct;
    // derrota CRESCE com o ATQ: inverte a métrica para a mesma busca
    // Faixa ×0,5–×2: com alvo perto de 0% a busca subiria o ATQ sem limite
    factor = solveAtkFactor(simMob, b, () => -scenario(simMob, 500, 99).playerDeathPct, -target, [0.5, 2]);
    setAtk(simMob, b, factor);
    after = scenario(simMob, 800, 5).playerDeathPct;
  }

  // 3) Recompensa: acompanha os abates/h; ritmo de XP por faixa
  let kf;
  if (kind === "regular") {
    kf = secPerKill(base, newHp) / Math.max(0.01, secPerKill(base, b.hp));
  } else {
    const regs = monCfg.monsters.filter((x) => x.regionId === m.regionId && kindOf(x) === "regular" && kfById[x.id]);
    const near = regs.reduce((a, x) => (!a || Math.abs(x.level - m.level) < Math.abs(a.level - m.level)) ? x : a, null);
    // Chefe não é limitado por abates/h (respawn longo): nunca rende menos do que antes
    kf = Math.max(1, Math.min(near ? kfById[near.id] : Infinity, newHp / b.hp));
  }
  kfById[m.id] = kf;
  const xpPace = curve(DT.xpPacing && DT.xpPacing.bands, m.level) || 1;
  const newXp = Math.max(1, Math.round(b.xpBase * kf * xpPace));
  const newGold = Math.max(1, Math.round(b.goldBase * kf));
  rows.push({ m, b, kind, ttkTarget, ttk0, ttk1, newHp, factor, atk: simMob.atk, dmgRange: simMob.dmgRange, target, before, after, kf, xpPace, newXp, newGold });
}

const fmt = (v, d = 1) => Number(v).toFixed(d);
console.log("Fase".padEnd(5), "Monstro".padEnd(28), "Nv".padStart(3), "HP".padStart(8), "→", "HP".padStart(8), "TTK".padStart(5), "→", "TTK".padStart(5), "(alvo)".padStart(6),
  "ATQ".padStart(7), "→", "ATQ".padStart(7), "TTD/derrota".padStart(12), "→", "".padStart(5), "(alvo)".padStart(6), "XP×".padStart(5), "Ouro×".padStart(5));
for (const r of rows.sort((a, b) => a.m.level - b.m.level)) {
  const tag = r.kind === "boss" ? " [CHEFE]" : (r.kind === "miniBoss" ? " [MINI]" : "");
  const unit = r.kind === "regular" ? "s" : "%";
  console.log(
    tierOf(r.m.level).id.padEnd(5), (r.m.name + tag).slice(0, 28).padEnd(28), String(r.m.level).padStart(3),
    String(r.b.hp).padStart(8), "→", String(r.newHp).padStart(8), fmt(r.ttk0).padStart(5), "→", fmt(r.ttk1).padStart(5), `(${fmt(r.ttkTarget)})`.padStart(6),
    String(r.b.atk).padStart(7), "→", String(r.atk).padStart(7), (fmt(r.before) + unit).padStart(12), "→", (fmt(r.after) + unit).padStart(5), `(${fmt(r.target)})`.padStart(6),
    fmt(r.newXp / r.b.xpBase, 2).padStart(5), fmt(r.newGold / r.b.goldBase, 2).padStart(5)
  );
}
console.log(`\n${rows.length} monstros em ${((Date.now() - t0) / 1000).toFixed(0)}s.`);

// ---------------------------------------------------------------------------
// Casas do Zodíaco (guardas e chefes gerados em maps.js). Com a Escadaria das
// 12 Casas em Nv. 250–270, as Casas viraram a caça de Nv. 270–460: mesmas metas
// de TTK/TTD/derrota da fase e XP/ouro compensados pelos abates/h, gravados em
// pacing.json > mobDurability > houseGuardCurve/houseBossCurve (pontos por nível).
// ---------------------------------------------------------------------------
const HOUSES = !ONLY.length || ONLY.includes("houses");
let houseOut = null;
if (HOUSES) {
  const mapsSrc = fs.readFileSync(path.join(JS, "maps.js"), "utf8");
  const defs = [...mapsSrc.matchAll(/guardLevel:\s*(\d+),\s*bossName:\s*"[^"]*",\s*bossLevel:\s*(\d+)/g)].map((m) => ({ g: Number(m[1]), b: Number(m[2]) }));
  const md = pacing.mobDurability || {};
  const goldComp = Number(md.goldCompensation || 1);
  // Ajuste fino de XP/ouro das Casas (pacing.json > mobDurability.houseRewardScale) para o
  // ritmo de 270–460 bater com a meta das janelas e ficar perto do XP/ouro por abate dos regulares
  const houseRewardScale = Number(md.houseRewardScale || 1);
  // Fórmulas de maps.js > makeHouseGuardSpawner / makeHouseBossSpawner (sem multiplicadores)
  const guardOf = (lv) => ({ id: `__house_guard_${lv}`, name: `Guarda da Casa ${lv}`, regionId: "twelve_houses", level: lv,
    hp: Math.round((3800 + (lv - 250) * 24) * 1.55), atk: Math.round((12500 + (lv - 250) * 260) * 1.85),
    def: Math.min(440, Math.round(270 + (lv - 250) * 0.9)), attackIntervalSec: 1.4, xpBase: Math.round(1800 + (lv - 250) * 10),
    goldBase: Math.round(1450 + (lv - 250) * 9), behavior: "patrol", isBoss: false, isMiniBoss: false });
  const bossOf = (lv) => ({ id: `__house_boss_${lv}`, name: `Cavaleiro de Ouro ${lv}`, regionId: "twelve_houses", level: lv,
    hp: Math.round((10500 + (lv - 265) * 48) * 1.55), atk: Math.round((28000 + (lv - 265) * 280) * 1.75), def: 420,
    attackIntervalSec: 1.35, xpBase: Math.round(9200 + (lv - 265) * 42), goldBase: Math.round(4800 + (lv - 265) * 24),
    behavior: "boss", isBoss: true, isMiniBoss: false });
  const spk = (mob, hp) => {
    const st = SIM.buildBenchmarkState(mob.level, null, "pegasus");
    st.saintId = "pegasus";
    return OS.estimateKillTiming(st, [Object.assign({}, mob, { hp })], deps, mob.regionId, 60).secPerKill;
  };
  const r3 = (v) => Number(v.toFixed(3));
  const guardCurve = [];
  const bossCurve = [];
  console.log("\nCasas do Zodíaco".padEnd(36), "Nv", "  xHP", " xATQ", "   TTK", "  TTD/derrota", " abates÷", "  xXP", " xOuro");
  for (const d of defs) {
    const g = guardOf(d.g);
    simMobs.push(g);
    const gHp = solveHp(g, g.hp, curve(DT.regular.ttkSec, g.level));
    g.hp = Math.round(gHp);
    const gb = { atk: g.atk };
    const gAtkF = solveAtkFactor(g, gb, () => scenario(g, 80, 99).avgTtdSec, curve(DT.regular.ttdSec, g.level));
    setAtk(g, gb, gAtkF);
    const kf = spk(g, gHp) / Math.max(0.01, spk(g, guardOf(d.g).hp));
    const pace = curve(DT.xpPacing && DT.xpPacing.bands, g.level) || 1;
    const gp = { level: d.g, hpMult: r3(gHp / guardOf(d.g).hp), atkMult: r3(gAtkF), xpMult: r3(Math.max(1, kf * pace * houseRewardScale)), goldMult: r3(Math.max(1, kf * goldComp * houseRewardScale)), killFactor: r3(kf) };
    guardCurve.push(gp);
    console.log(`  guarda ${d.g}`.padEnd(36), String(d.g), gp.hpMult.toFixed(2).padStart(5), gp.atkMult.toFixed(2).padStart(5),
      ttkAt(g, g.hp).toFixed(1).padStart(6), (scenario(g, 120, 5).avgTtdSec.toFixed(1) + "s").padStart(13), kf.toFixed(2).padStart(8), gp.xpMult.toFixed(2).padStart(5), gp.goldMult.toFixed(2).padStart(6));

    const bo = bossOf(d.b);
    simMobs.push(bo);
    const bHp = solveHp(bo, bo.hp, curve(DT.boss.ttkSec, bo.level));
    bo.hp = Math.round(bHp);
    const bb = { atk: bo.atk };
    const bAtkF = solveAtkFactor(bo, bb, () => -scenario(bo, 500, 99).playerDeathPct, -curve(DT.boss.deathPct, bo.level), [0.05, 2]);
    setAtk(bo, bb, bAtkF);
    // Chefe não é limitado por abates/h: acompanha o guarda da Casa, sem render menos
    const bkf = Math.max(1, Math.min(kf, bHp / bossOf(d.b).hp));
    const bp = { level: d.b, hpMult: r3(bHp / bossOf(d.b).hp), atkMult: r3(bAtkF), xpMult: r3(Math.max(1, bkf * pace * houseRewardScale)), goldMult: r3(Math.max(1, bkf * goldComp * houseRewardScale)), killFactor: r3(bkf) };
    bossCurve.push(bp);
    console.log(`  chefe ${d.b}`.padEnd(36), String(d.b), bp.hpMult.toFixed(2).padStart(5), bp.atkMult.toFixed(2).padStart(5),
      ttkAt(bo, bo.hp).toFixed(1).padStart(6), (scenario(bo, 800, 5).playerDeathPct.toFixed(1) + "%").padStart(13), bkf.toFixed(2).padStart(8), bp.xpMult.toFixed(2).padStart(5), bp.goldMult.toFixed(2).padStart(6));
  }
  houseOut = { guardCurve, bossCurve };
}

if (DRY) {
  console.log("(--dry) nada foi gravado.");
  process.exit(0);
}

if (houseOut) {
  const md = pacing.mobDurability || (pacing.mobDurability = {});
  md.houseCurveDoc = "Guardas/chefes das Casas do Zodíaco por nível (scripts/rebalance_difficulty_tiers.js): xHP pelo TTK da fase, xATQ pelo TTD (guarda) ou pela derrota (chefe), XP/ouro x queda de abates/h (killFactor) x ritmo de XP x houseRewardScale. Interpolado em linha reta; os multiplicadores fixos house*Mult ficam só de reserva.";
  md.houseGuardCurve = houseOut.guardCurve;
  md.houseBossCurve = houseOut.bossCurve;
  fs.writeFileSync(PACING_PATH, JSON.stringify(pacing, null, 1) + "\n", "utf8");
  console.log(`pacing.json atualizado (Casas: ${houseOut.guardCurve.length} guardas, ${houseOut.bossCurve.length} chefes).`);
  if (ONLY.length === 1) process.exit(0);
}

const factorsOut = {};
for (const r of rows) {
  const m = r.m;
  m.hp = r.newHp;
  m.atk = r.atk;
  if (r.dmgRange) m.dmgRange = r.dmgRange.slice();
  m.xpBase = r.newXp;
  m.goldBase = r.newGold;
  factorsOut[m.id] = {
    hpMult: Number((r.newHp / r.b.hp).toFixed(3)),
    atkMult: Number(r.factor.toFixed(3)),
    killFactor: Number(r.kf.toFixed(3)),
    xpPacingMult: Number(r.xpPace.toFixed(3))
  };
  // Fatores compostos desde os valores originais (saveGuard / relatório / testes)
  const dr = monCfg.durabilityRebalance;
  if (dr && dr.factors) {
    const bf = baseFactors[m.id] || { killFactor: 1 };
    const orig = (dr.originals && dr.originals[m.id]) || null;
    dr.factors[m.id] = {
      hpMult: Number((orig ? r.newHp / orig.hp : Number(bf.hpMult || 1) * (r.newHp / r.b.hp)).toFixed(3)),
      killFactor: Number((Number(bf.killFactor || 1) * r.kf).toFixed(3)),
      xpMult: orig ? Number((r.newXp / orig.xpBase).toFixed(3)) : 1,
      goldMult: orig ? Number((r.newGold / orig.goldBase).toFixed(3)) : 1,
      xpPacingMult: Number(r.xpPace.toFixed(3))
    };
  }
}
monCfg.tierCalibration = {
  version: 3,
  generatedBy: "scripts/rebalance_difficulty_tiers.js",
  note: "Dificuldade por fase (pacing.json > difficultyTiers). Valores atuais = baseline recalibrado: HP pelo TTK-alvo, ATQ pelo TTD (regulares) ou pela chance de derrota (chefes), XP/ouro x fator de abates/h, XP x xpPacing. --restore volta ao baseline.",
  factors: Object.assign({}, calib.factors || {}, factorsOut),
  baseFactors,
  baseline
};
writeMonsters(monCfg);
console.log(`monsters.json atualizado (${rows.length} monstros).`);
