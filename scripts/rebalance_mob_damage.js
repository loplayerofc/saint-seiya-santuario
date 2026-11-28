#!/usr/bin/env node
/**
 * Compensação de DANO dos monstros (complemento de rebalance_mob_durability.js).
 *
 * Quando os monstros ganham mais HP (TTK maior) e o crescimento por nível do
 * jogador cai, cada luta dura mais e o jogador tem menos HP base, então o tempo
 * até morrer (TTD) despenca. Este script reduz o ATQ (e o dmgRange) dos monstros
 * até o TTD do jogador de referência (simulate_combat.js > simulateScenario)
 * alcançar o mínimo de pacing.json > mobDurability.minTtdSec.
 *
 * Regras:
 *  - Nunca AUMENTA o dano: só reduz quem ficou abaixo do mínimo.
 *  - Idempotente: os valores ORIGINAIS ficam em monsters.json > damageRebalance.originals
 *    e cada execução recalcula a partir deles. Para desfazer: --restore.
 *
 * Ordem de uso (depois de mudar HP/TTK ou o crescimento do jogador):
 *   node scripts/rebalance_mob_durability.js
 *   node scripts/rebalance_mob_damage.js          (aplica)
 *   node scripts/rebalance_mob_damage.js --dry    (só mostra a tabela)
 *   node scripts/rebalance_mob_damage.js --restore
 * Com a dificuldade por fase (monsters.json > tierCalibration) quem calibra o ATQ é
 * scripts/rebalance_difficulty_tiers.js; este script recusa aplicar sem --force.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "web-export", "data");
const MON_PATH = path.join(DATA, "monsters.json");
const PACING_PATH = path.join(DATA, "pacing.json");

const args = process.argv.slice(2);
const DRY = args.includes("--dry");
const RESTORE = args.includes("--restore");

const monCfg = JSON.parse(fs.readFileSync(MON_PATH, "utf8"));
const pacing = JSON.parse(fs.readFileSync(PACING_PATH, "utf8"));
const dur = pacing.mobDurability || {};

if (!RESTORE && !DRY && !args.includes("--force") && monCfg.tierCalibration) {
  // A dificuldade por fase (rebalance_difficulty_tiers.js) já calibra o ATQ (TTD e chance de derrota);
  // reaplicar este script por cima desfaria isso.
  console.error("monsters.json usa a dificuldade por fase (tierCalibration). Rode scripts/rebalance_difficulty_tiers.js, ou use --force.");
  process.exit(1);
}
const meta = monCfg.damageRebalance || { version: 1, originals: {} };
const originals = meta.originals || {};
for (const m of monCfg.monsters) {
  if (!originals[m.id]) originals[m.id] = { atk: m.atk, dmgRange: Array.isArray(m.dmgRange) ? m.dmgRange.slice() : null };
}

function writeMonsters(cfg) {
  fs.writeFileSync(MON_PATH, JSON.stringify(cfg, null, 2) + "\n", "utf8");
}

if (RESTORE) {
  for (const m of monCfg.monsters) {
    const o = originals[m.id];
    if (!o) continue;
    m.atk = o.atk;
    if (o.dmgRange) m.dmgRange = o.dmgRange.slice();
  }
  delete monCfg.damageRebalance;
  writeMonsters(monCfg);
  console.log("monsters.json: dano restaurado aos valores originais.");
  process.exit(0);
}

const SIM = require("./simulate_combat.js");
// O simulador lê monsters.json uma vez; trabalhamos sobre a MESMA instância dele.
const simMobs = SIM.mobCfg.monsters;

function minTtdFor(mob) {
  const bands = Array.isArray(dur.minTtdSec) ? dur.minTtdSec : [];
  for (const b of bands) {
    if (mob.level >= b.minLevel && mob.level <= b.maxLevel) return Number(b.ttdSec);
  }
  return 0;
}

function applyAtk(target, o, factor) {
  target.atk = Math.max(1, Math.round(o.atk * factor));
  if (o.dmgRange) target.dmgRange = o.dmgRange.map((v) => Math.max(1, Math.round(v * factor)));
}

function ttdOf(mob) {
  return SIM.simulateScenario({ level: mob.level, charId: "pegasus", monsterId: mob.id, combats: 160 }).avgTtdSec;
}

const rows = [];
for (const m of monCfg.monsters) {
  const o = originals[m.id];
  const simMob = simMobs.find((x) => x.id === m.id);
  if (!o || !simMob) continue;
  applyAtk(simMob, o, 1);
  const target = minTtdFor(m);
  const ttd0 = ttdOf(simMob);
  let factor = 1;
  if (target > 0 && ttd0 < target) {
    // TTD ~ 1/ATQ (fora do teto de golpe): 3 passos de correção cobrem o teto/variância
    for (let i = 0; i < 3; i++) {
      const cur = ttdOf(simMob);
      if (cur >= target) break;
      factor = Math.min(1, factor * (cur / target) * 0.99);
      applyAtk(simMob, o, factor);
    }
  }
  const ttd1 = ttdOf(simMob);
  rows.push({ m, o, factor, ttd0, ttd1, target, atk: simMob.atk, dmgRange: simMob.dmgRange });
}

console.log("Monstro".padEnd(34), "Nv".padStart(4), "ATQ".padStart(7), "→", "ATQ".padStart(7), "xATQ".padStart(5), "TTD".padStart(6), "→", "TTD".padStart(6), "mín".padStart(5));
for (const r of rows.sort((a, b) => a.m.level - b.m.level)) {
  const tag = r.m.isBoss ? " [BOSS]" : (r.m.isMiniBoss ? " [MINI]" : "");
  console.log(
    (r.m.name + tag).slice(0, 34).padEnd(34), String(r.m.level).padStart(4), String(r.o.atk).padStart(7), "→", String(r.atk).padStart(7),
    r.factor.toFixed(2).padStart(5), r.ttd0.toFixed(1).padStart(6), "→", r.ttd1.toFixed(1).padStart(6), String(r.target).padStart(5)
  );
}

if (DRY) {
  console.log("\n(--dry) nada foi gravado.");
  process.exit(0);
}

const factors = {};
for (const r of rows) {
  r.m.atk = r.atk;
  if (r.dmgRange) r.m.dmgRange = r.dmgRange;
  if (r.factor < 1) factors[r.m.id] = Number(r.factor.toFixed(3));
}
monCfg.damageRebalance = {
  version: 1,
  generatedBy: "scripts/rebalance_mob_damage.js",
  note: "atk/dmgRange atuais = originais x fator (só reduz). Alvo: pacing.json > mobDurability.minTtdSec.",
  factors,
  originals
};
writeMonsters(monCfg);
console.log(`\nmonsters.json atualizado (${Object.keys(factors).length} monstros com dano reduzido).`);
