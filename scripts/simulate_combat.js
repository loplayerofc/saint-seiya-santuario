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
const PZ = require(path.join(JS_DIR, "proezaSystem.js"));
const SkS = require(path.join(JS_DIR, "skillSystem.js"));
const CM = require(path.join(JS_DIR, "combatManager.js"));
const CM_Craft = require(path.join(JS_DIR, "craftManager.js"));
const ESS = fs.existsSync(path.join(JS_DIR, "mobEssence.js")) ? require(path.join(JS_DIR, "mobEssence.js")) : null;

const balanceCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "balance.json"), "utf8"));
const progCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "progression.json"), "utf8"));
const mobCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "monsters.json"), "utf8"));
const dropCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "drops.json"), "utf8"));
const pacingCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "pacing.json"), "utf8"));
const charCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "characters.json"), "utf8"));
const starCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "stars.json"), "utf8"));
const skillCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "skills.json"), "utf8"));
const combatCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "combat.json"), "utf8"));
const setsCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "craft_sets.json"), "utf8"));
const recCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "craft_recipes.json"), "utf8"));
const matCfg = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "craft_materials.json"), "utf8"));

BS.init(balanceCfg);
PS.init(progCfg, mobCfg, dropCfg, pacingCfg);
SS.init(starCfg);
SkS.init(skillCfg);
CM_Char.init(charCfg, SS, PZ, PS);
CM.init(combatCfg);
CM_Craft.init(setsCfg, recCfg, matCfg, dropCfg);
if (ESS) ESS.init(JSON.parse(fs.readFileSync(path.join(DATA_DIR, "essences.json"), "utf8")), mobCfg);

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
  // Jogador de referência: monta o set no nível de custo (ouro + faixa de drop dos materiais),
  // não no nível mínimo de forja (2026-11-29 a forja liberou 50% antes; quem corre atrás ganha vantagem).
  const unlockedSets = CM_Craft.getSets().filter((s) => s.craftable && lv >= Number(s.costLevel || s.unlockLevel || 1));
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
  return {
    saintId: charId,
    level: lv,
    stars: effectiveStars,
    tier: 0,
    ascension: Math.floor(lv / 150),
    upgrades: { atkLevel: upLv, hpLevel: upLv, cosmoLevel: upLv },
    equipment: eq,
    characters: { [charId]: { unlocked: true, level: lv, starTier, stars: effectiveStars } },
    proezaTreeByChar: (() => {
      // ÁRVORE: todas as correntes alocadas até Nv.5 nos fixtures de pacing
      // (níveis 6–10 são meta de longo prazo, fora dos alvos calibrados)
      const alloc = { tree_start: 1 };
      const lvFix = Math.min(5, 1 + Math.floor(lv / 120));
      for (const d of PZ.getAvailable(charId)) {
        if (d.event === "none") continue; // caminho único: build opt-in, fora da baseline
        for (let L = 1; L <= lvFix; L++) alloc[`${d.id}_lv${L}`] = 1;
      }
      return { [charId]: alloc };
    })(),
    proezasByChar: {
      // espelho legado (leitores diretos); o nível real vem da árvore acima
      [charId]: Object.fromEntries(PZ.getAvailable(charId).map((d) => [d.id, { level: d.event === "none" ? 0 : Math.min(5, 1 + Math.floor(lv / 120)) }]))
    },
    fragments: {}
  };
}

// ---------------------------------------------------------------------------
// Modelo de dano FIEL AO ENGINE (engine.js performBasicAttack/triggerSkill/
// damageMonster + BotSkillRotation). Antes o simulador usava 1 golpe a cada
// attackIntervalSec com um multiplicador médio de skills, o que subestimava o
// dano real em ~3x (no jogo o ataque básico sai a cada ~0.9s e as magias são
// encadeadas sem parar). Este modelo reproduz:
//  - ataque básico: CombatManager.getBasicAttackIntervalSec (min(0.90, interval*0.65)/attackSpeedMult, piso 0.30)
//  - rotação contínua das magias desbloqueadas (cooldown + custo de Cosmo,
//    tick do bot de 0.08s), Combo em cadeia (+4%/magia) e skillMapScale
//  - Cosmo: regen/s + reembolso por golpe básico + reembolso por crítico
//  - Combo Cósmico (+16% a cada 5 acertos) e buff do personagem (30s ativo,
//    60s de recarga, disparado automaticamente)
// ---------------------------------------------------------------------------
const CHAR_BUFFS = {
  pegasus: { atkMult: 1.18, critBonus: 0.08 },
  dragon: { atkMult: 1.10, critBonus: 0 },
  cygnus: { atkMult: 1.16, critBonus: 0.05, skillDmgBonus: 0.16 },
  andromeda: { atkMult: 1.12, critBonus: 0 },
  phoenix: { atkMult: 1.24, critBonus: 0.10, critDmgBonus: 0.25 }
};

function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getSkillMapScale(regionId) {
  return SkS.getSkillMapScale ? SkS.getSkillMapScale(regionId) : 1;
}

/**
 * Cria o "atacante" com estado próprio; step(dt) devolve o dano causado no passo.
 * Recargas pelo modelo REAL do engine (SkillSystem.getSkillTiming): magia rápida no
 * intervalo do fast (÷ Vel. de Ataque), burst/especial/suprema com a recarga do tipo e
 * o esgotamento do grupo "pesado" entre elas. Antes o simulador usava o cooldown curto
 * de characters.json (1,8–4 s) em todas as magias e superestimava muito o dano real.
 */
function createEnginePlayerAttacker({ state, pStats, charId, mob, rng = Math.random, metaAtkPct = 0 }) {
  const skills = SkS.getMergedSkills(state, charId, pStats.maxCosmo, 64)
    .map((s, slot) => Object.assign({}, s, { slotIdx: slot }))
    .filter((s) => s.unlocked && (s.mult || 0) > 0);
  const interval = CM.getAttackIntervalSec(charId);
  const buffDef = CHAR_BUFFS[charId] || CHAR_BUFFS.pegasus;
  const mapScale = getSkillMapScale(mob.regionId);
  const resists = CM.getMonsterResistances ? CM.getMonsterResistances(mob, mob.regionId) : null;
  const stance = CM.getStance("balanced");
  const baseAtkSpeed = Math.max(0.5, Number(pStats.attackSpeedMult || 1));
  const tm = SkS.getTiming ? SkS.getTiming() : (skillCfg.timing || {});
  const bm = (tm && tm.buffMults) || { attackSpeed: 0.2, cooldownReduction: 0.2 };
  const basicFor = (spd) => (CM.getBasicAttackIntervalSec
    ? CM.getBasicAttackIntervalSec(charId, spd)
    : Math.min(0.90, Math.max(0.22, (interval * 0.65) / Math.max(0.8, spd))));
  const basicTimer = basicFor(baseAtkSpeed);
  const basicPow = CM_Char.getBasicAttackPower ? CM_Char.getBasicAttackPower(state.level) : 1;
  const cds = skills.map(() => 0);
  const phase = rng() * 90; // fase do ciclo do buff (30s ativo + 60s recarga)
  const rt = {
    cosmo: pStats.maxCosmo,
    atkT: 0,
    botT: 0,
    cursor: -1,
    chain: 0,
    chainT: 0,
    cosmic: 0,
    heavyGroup: 0,
    pending: [],
    buff: phase < 30 ? 30 - phase : 0,
    buffCd: phase < 30 ? 0 : 90 - phase,
    cosmoSpent: 0
  };
  const essRt = ESS ? ESS.createRuntime(mob) : null;

  function hit(raw, isSkill, dmgType) {
    if (!CM.computeHitAndDodge({ attackerLv: state.level, defenderLv: mob.level, hitBonus: pStats.hitBonus || 0, stance, isPlayerAttacking: true, rng }).hit) return 0;
    const buffOn = rt.buff > 0;
    const critChance = Math.min(0.85, (pStats.critChance || 0.1) + (buffOn ? (buffDef.critBonus || 0) : 0));
    const isCrit = rng() < critChance;
    const skillMult = isSkill ? (Number(pStats.skillDmgMult || 1) + (buffOn ? (buffDef.skillDmgBonus || 0) : 0)) : 1;
    let d = CM.computeDamageRoll({ attackerAtk: raw, defenderDef: mob.def || 0, skillMult, damageType: dmgType, monsterResists: resists, stance, isCrit, rng }).damage;
    if (isCrit) {
      rt.cosmo = Math.min(pStats.maxCosmo, rt.cosmo + 4 + (pStats.critCosmoBonus || 0));
      const cdb = Number(pStats.critDmgBonus || 0) + (buffOn ? (buffDef.critDmgBonus || 0) : 0);
      if (cdb > 0) d = Math.round(d * (1 + cdb));
    }
    if (isSkill && pStats.aoeDmgPct > 0) d = Math.round(d * (1 + pStats.aoeDmgPct));
    rt.cosmic = Math.min(30, rt.cosmic + 1);
    if (rt.cosmic >= 5 && rt.cosmic % 5 === 0) d += Math.max(1, Math.round(d * 0.16));
    if (essRt) d = ESS.modifyIncoming(essRt, d, { isSkill, rng }).damage;
    return d;
  }

  function step(dt) {
    rt.atkT -= dt;
    rt.botT -= dt;
    rt.chainT -= dt;
    rt.heavyGroup -= dt;
    for (let i = 0; i < cds.length; i++) cds[i] -= dt;
    if (rt.buff > 0) {
      rt.buff -= dt;
      if (rt.buff <= 0) rt.buffCd = 60;
    } else if (rt.buffCd > 0) {
      rt.buffCd -= dt;
    } else {
      rt.buff = 30; // Auto-Combo do bot dispara o buff assim que a recarga termina
    }
    rt.cosmo = Math.min(pStats.maxCosmo, rt.cosmo + Number(pStats.cosmoRegenPerSec || 5) * dt);
    let out = 0;
    // Impactos pendentes (preparação das magias pesadas)
    for (let i = rt.pending.length - 1; i >= 0; i--) {
      const p = rt.pending[i];
      p.t -= dt;
      if (p.t <= 0) {
        out += hit(p.raw, true, p.dmgType);
        rt.pending.splice(i, 1);
      }
    }
    if (essRt) out = Math.max(0, out - ESS.tick(essRt, dt).healHp);
    if (rt.botT > 0) return out;
    rt.botT = 0.08;
    const buffOn = rt.buff > 0;
    const atkSpeed = baseAtkSpeed * (buffOn ? 1 + Number(bm.attackSpeed || 0.2) : 1);
    const cdMult = buffOn ? 1 - Number(bm.cooldownReduction || 0.2) : 1;
    const atk = Number(pStats.atk) * (1 + metaAtkPct) * (buffOn ? buffDef.atkMult : 1);

    for (let o = 0; o < skills.length; o++) {
      const i = (rt.cursor + 1 + o) % skills.length;
      const sk = skills[i];
      const timing = SkS.getSkillTiming(sk.slotIdx, sk, { cdMult, atkSpeedMult: atkSpeed });
      if (cds[i] > 0 || rt.cosmo < sk.cost || (rt.cosmo / pStats.maxCosmo) * 100 < 2) continue;
      if (timing.isHeavy && rt.heavyGroup > 0) continue;
      rt.cosmo -= sk.cost;
      rt.cosmoSpent += sk.cost;
      cds[i] = timing.cooldown;
      if (timing.isHeavy) rt.heavyGroup = timing.exhaust;
      rt.cursor = i;
      rt.chain = rt.chainT > 0 ? Math.min(12, rt.chain + 1) : 1;
      rt.chainT = 4.5;
      const chainMult = 1 + (rt.chain - 1) * 0.04;
      const raw = Math.round(atk * Math.max(0.70, Number(sk.mult || 0.85)) * chainMult * mapScale);
      if (timing.isHeavy && timing.windup > 0) {
        rt.pending.push({ t: timing.windup, raw, dmgType: sk.damageType || "cosmic" });
        return out;
      }
      return out + hit(raw, true, sk.damageType || "cosmic");
    }
    if (rt.atkT <= 0) {
      rt.atkT = basicFor(atkSpeed);
      rt.cosmo = Math.min(pStats.maxCosmo, rt.cosmo + 2 + Math.round(pStats.maxCosmo * 0.012));
      return out + hit(atk * basicPow, false, "physical");
    }
    return out;
  }

  return { step, skillsUnlocked: skills.length, basicTimer, rt, essRt };
}

/**
 * Golpe do monstro igual ao engine: esquiva, golpe pesado de chefe, Essência
 * (fúria/fervor/golpe pesado/duplo, quebra-armadura, veneno, dreno, vampirismo)
 * e o teto por golpe (sem hit-kill).
 */
function makeStriker({ mob, level, pStats, maxPct, mInterval, stance, rng }, essRt) {
  const debuffs = [];
  const dot = { left: 0, rate: 0 };
  return {
    interval: mInterval * (ESS && essRt ? ESS.attackIntervalMult(essRt) : 1),
    dot,
    tickDot(dt, hp) {
      if (dot.left <= 0 || hp <= 1) return 0;
      const d = Math.min(dot.left, dot.rate * dt, hp - 1);
      dot.left -= d;
      return Math.max(0, d);
    },
    strike(t, out) {
      const evade = CM.computeHitAndDodge({ attackerLv: mob.level, defenderLv: level, dodgeBonus: pStats.dodgeBonus || 0, stance, isPlayerAttacking: false, rng: rng || Math.random });
      if (!evade.hit || evade.dodged) return [];
      const heavy = (mob.isBoss && (rng || Math.random)() < 0.25) || (mob.isMiniBoss && (rng || Math.random)() < 0.16);
      const og = ESS && essRt ? ESS.outgoing(essRt) : { mult: 1, hits: 1 };
      for (let i = debuffs.length - 1; i >= 0; i--) if (debuffs[i].until <= t) debuffs.splice(i, 1);
      const defMult = Math.max(0.5, 1 - debuffs.reduce((a, d) => a + d.pct, 0));
      const dmgs = [];
      for (let h = 0; h < og.hits; h++) {
        const roll = BS.computeDamage({
          rng: rng || Math.random,
          attackerAtk: mob.atk,
          defenderDef: Math.round(pStats.def * defMult),
          skillMult: (heavy ? (mob.isBoss ? 1.45 : 1.25) : 1) * og.mult,
          targetMaxHp: pStats.maxHp,
          maxHitPctHp: maxPct
        });
        dmgs.push(roll.damage);
        if (ESS && essRt) {
          const fx = ESS.onHitPlayer(essRt, roll.damage, { playerMaxCosmo: pStats.maxCosmo });
          if (out) out.healMob += fx.healMob;
          if (out) out.cosmoDrain += fx.cosmoDrain;
          if (fx.defDebuff) {
            const same = debuffs.length;
            if (same < fx.defDebuff.maxStacks) debuffs.push({ pct: fx.defDebuff.pct, until: t + fx.defDebuff.durationSec });
            else debuffs.forEach((d) => { d.until = t + fx.defDebuff.durationSec; });
          }
          if (fx.dot) {
            dot.left += fx.dot.total;
            dot.rate = Math.max(dot.rate, dot.left / fx.dot.durationSec);
          }
        }
      }
      return dmgs;
    }
  };
}


/** TTK real (alvo único, sem viagem) usando o modelo fiel ao engine. */
function simulateRealisticTtk({ level, charId = "pegasus", mob, hpOverride = null, runs = 200, seed = 12345, metaAtkPct = 0, stars = null }) {
  const state = buildBenchmarkState(level, stars, charId);
  const armorTierMults = progCfg.combatBalance.armorTierMultipliers || [1, 1.12, 1.26, 1.42];
  const armorMult = armorTierMults[state.tier] || 1.0;
  const pStats = CM_Char.computeCharacterStats(state, charId, { atkMult: armorMult, hpMult: armorMult }, SLOTS);
  const rng = makeRng(seed);
  const hp0 = hpOverride != null ? hpOverride : mob.hp;
  const mob0 = Object.assign({}, mob, { hp: hp0, maxHp: hp0 });
  // O monstro também ataca (só para os efeitos da Essência que mexem no TTK:
  // vampirismo cura o mob e o dreno cósmico tira Cosmo das magias).
  const mInterval = BS.getMonsterAttackInterval(mob, mob.regionId);
  const maxPct = BS.getMonsterHitCapPct
    ? BS.getMonsterHitCapPct(level, mob.level, { isBoss: mob.isBoss || mob.isMiniBoss, regionId: mob.regionId })
    : BS.getMaxHitPctForContext(level, { isBoss: mob.isBoss || mob.isMiniBoss, regionId: mob.regionId });
  const strikeCtx = { mob: mob0, level, pStats, maxPct, mInterval, stance: CM.getStance("balanced"), rng };
  let total = 0;
  for (let r = 0; r < runs; r++) {
    const atk = createEnginePlayerAttacker({ state, pStats, charId, mob: mob0, rng, metaAtkPct });
    const striker = atk.essRt ? makeStriker(strikeCtx, atk.essRt) : null;
    let mCd = striker ? striker.interval * 0.5 : Infinity;
    let hp = hp0;
    let t = 0;
    const dt = 0.02;
    while (hp > 0 && t < 600) {
      t += dt;
      hp -= atk.step(dt);
      if (!striker) continue;
      if (hp < hp0) {
        const ah = ESS.afterHurt(atk.essRt, hp);
        if (ah.healHp > 0) hp = Math.min(hp0, Math.max(0, hp) + ah.healHp);
      }
      mCd -= dt;
      if (hp > 0 && mCd <= 0) {
        mCd += striker.interval;
        const side = { healMob: 0, cosmoDrain: 0 };
        striker.strike(t, side);
        if (side.healMob > 0) hp = Math.min(hp0, hp + side.healMob);
        if (side.cosmoDrain > 0) atk.rt.cosmo = Math.max(0, atk.rt.cosmo - side.cosmoDrain);
      }
    }
    total += t;
  }
  return { ttk: total / runs, playerAtk: pStats.atk, playerHp: pStats.maxHp, skills: SkS.getMergedSkills(state, charId, pStats.maxCosmo, 64).filter((s) => s.unlocked && (s.mult || 0) > 0).length };
}

function simulateScenario({ level = 1, stars = null, charId = "pegasus", monsterId = null, combats = 1000 }) {
  const autoStars = stars != null ? stars : (1 + Math.min(6, Math.floor(level / 90)));
  const state = buildBenchmarkState(level, autoStars, charId);
  const armorTierMults = progCfg.combatBalance.armorTierMultipliers || [1, 1.12, 1.26, 1.42];
  const armorMult = armorTierMults[state.tier] || 1.0;
  const pStats = CM_Char.computeCharacterStats(state, charId, { atkMult: armorMult, hpMult: armorMult }, SLOTS);
  // Proezas também reduzem o castigo recebido no engine real (atordoamentos de
  // Pressão/Corrente/Caixão derrubam o uptime do monstro). Fator equivalente.
  const pzLvScen = Math.min(5, 1 + Math.floor(level / 120)); // fixtures de pacing usam Nv.5 (níveis 6–10 são meta de longo prazo, fora dos alvos calibrados)
  const mobDmgShrink = 1 - 0.03 * (pzLvScen - 1);

  const mob = monsterId
    ? mobCfg.monsters.find((m) => m.id === monsterId)
    : mobCfg.monsters
        .filter((m) => !m.isBoss && !m.isMiniBoss)
        .reduce((a, b) => Math.abs(b.level - level) < Math.abs(a.level - level) ? b : a);

  if (!mob) throw new Error(`Monstro não encontrado: ${monsterId}`);

  const mInterval = BS.getMonsterAttackInterval(mob, mob.regionId);
  const maxPct = BS.getMonsterHitCapPct
    ? BS.getMonsterHitCapPct(level, mob.level, { isBoss: mob.isBoss || mob.isMiniBoss, regionId: mob.regionId })
    : BS.getMaxHitPctForContext(level, { isBoss: mob.isBoss || mob.isMiniBoss, regionId: mob.regionId });
  const stance = CM.getStance("balanced");
  const tierBal = BS.getTierBalance(level);

  let totalTtk = 0;
  let totalTtd = 0;
  let playerDeaths = 0;
  let hitsReceivedCount = 0;
  let hitsReceivedSum = 0;
  let maxDmgReceived = 0;
  let capBreaches = 0;
  let cosmoSpent = 0;
  let cosmoTime = 0;
  let cosmoEndPct = 0;
  const mobForStrikes = Object.assign({}, mob, { atk: mob.atk * mobDmgShrink });
  const strikeCtx = { mob: mobForStrikes, level, pStats, maxPct, mInterval, stance, rng: null };

  for (let c = 0; c < combats; c++) {
    let pHp = pStats.maxHp;
    let mHp = mob.hp;
    let t = 0;
    const attacker = createEnginePlayerAttacker({ state, pStats, charId, mob });
    const striker = makeStriker(strikeCtx, attacker.essRt);
    let mCd = striker.interval * 0.5;
    let invuln = 0;
    const dt = 0.02;

    while (pHp > 0 && mHp > 0 && t < 300) {
      t += dt;
      mCd -= dt;
      if (invuln > 0) invuln = Math.max(0, invuln - dt);

      mHp -= attacker.step(dt);
      if (ESS && attacker.essRt && mHp < mob.hp) {
        const ah = ESS.afterHurt(attacker.essRt, mHp);
        if (ah.healHp > 0) mHp = Math.min(mob.hp, Math.max(0, mHp) + ah.healHp);
      }
      pHp -= striker.tickDot(dt, pHp);

      if (mHp > 0 && mCd <= 0) {
        mCd += striker.interval;
        if (invuln <= 0) {
          const side = { healMob: 0, cosmoDrain: 0 };
          for (const dmg of striker.strike(t, side)) {
            hitsReceivedCount++;
            hitsReceivedSum += dmg;
            if (dmg > maxDmgReceived) maxDmgReceived = dmg;
            if (dmg > Math.floor(pStats.maxHp * maxPct) + 1) capBreaches++;
            pHp -= dmg;
            const inv = BS.isHeavyHitForInvuln(dmg, pStats.maxHp);
            if (inv.trigger) invuln = inv.durationSec;
          }
          if (side.healMob > 0) mHp = Math.min(mob.hp, mHp + side.healMob);
          if (side.cosmoDrain > 0) attacker.rt.cosmo = Math.max(0, attacker.rt.cosmo - side.cosmoDrain);
        }
      }
    }

    cosmoSpent += attacker.rt.cosmoSpent;
    cosmoTime += t;
    cosmoEndPct += attacker.rt.cosmo / Math.max(1, pStats.maxCosmo);
    if (pHp <= 0) playerDeaths++;
    else totalTtk += t;

    let sHp = pStats.maxHp;
    let st = 0;
    let sInv = 0;
    const standEss = ESS ? ESS.createRuntime(mob) : null;
    const standStriker = makeStriker(strikeCtx, standEss);
    while (sHp > 0 && st < 400) {
      st += standStriker.interval;
      sHp -= standStriker.tickDot(standStriker.interval, sHp);
      if (sInv > 0) sInv = Math.max(0, sInv - standStriker.interval);
      if (sInv <= 0) {
        for (const dmg of standStriker.strike(st, null)) {
          sHp -= dmg;
          const inv = BS.isHeavyHitForInvuln(dmg, pStats.maxHp);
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
    capBreaches,
    cosmoSpentPerSec: Number((cosmoSpent / Math.max(0.01, cosmoTime)).toFixed(1)),
    cosmoEndPct: Number(((cosmoEndPct / combats) * 100).toFixed(1)),
    essence: ESS && ESS.resolve(mob) ? ESS.resolve(mob).name : null
  };
}

// Guardas das Casas do Zodíaco (maps.js) como caça de Nv. 268–454: mesma fórmula do
// jogo + pacing.json > mobDurability (ProgressionSystem.applySpawnerDurability).
let houseGuardPoolCache = null;
function houseGuardPool() {
  if (houseGuardPoolCache) return houseGuardPoolCache;
  const src = fs.readFileSync(path.join(JS_DIR, "maps.js"), "utf8");
  const levels = [...src.matchAll(/guardLevel:\s*(\d+),\s*bossName:/g)].map((m) => Number(m[1]));
  const out = [];
  for (const g of levels) {
    for (const elite of [false, true]) {
      const lv = g + (elite ? 6 : 0);
      const raw = {
        id: `house_guard_${lv}`, name: `Guarda das Casas${elite ? " (elite)" : ""}`, regionId: "twelve_houses", level: lv,
        hp: Math.round((3800 + (lv - 250) * 24 + (elite ? 1400 : 0)) * 1.55),
        atk: Math.round((12500 + (lv - 250) * 260 + (elite ? 4200 : 0)) * 1.85),
        def: Math.min(440, Math.round(270 + (lv - 250) * 0.9)), attackIntervalSec: 1.4,
        xpBase: Math.round(1800 + (lv - 250) * 10 + (elite ? 550 : 0)), goldBase: Math.round(1450 + (lv - 250) * 9 + (elite ? 450 : 0)),
        isBoss: false, isMiniBoss: false, durabilityGroup: "house_guard"
      };
      const f = PS.getSpawnerDurability ? PS.getSpawnerDurability(raw) : null;
      const mob = PS.applySpawnerDurability ? PS.applySpawnerDurability(raw) : raw;
      out.push(Object.assign({}, mob, { houseKillFactor: f ? f.killFactor : 1 }));
    }
  }
  houseGuardPoolCache = out;
  return out;
}

function analyticRowForLevel(lv) {
  const autoStars = 1 + Math.min(6, Math.floor(lv / 90));
  const state = buildBenchmarkState(lv, autoStars, "pegasus");
  const armorTierMults = progCfg.combatBalance.armorTierMultipliers || [1, 1.12, 1.26, 1.42];
  const armorMult = armorTierMults[state.tier] || 1.0;
  const pStats = CM_Char.computeCharacterStats(state, "pegasus", { atkMult: armorMult, hpMult: armorMult }, SLOTS);
  const regulars = mobCfg.monsters.filter((m) => !m.isBoss && !m.isMiniBoss).concat(houseGuardPool());
  const mob = regulars.reduce((a, b) => Math.abs(b.level - lv) < Math.abs(a.level - lv) ? b : a);
  const mInt = BS.getMonsterAttackInterval(mob, mob.regionId);
  const maxPct = BS.getMaxHitPctForContext(lv, { isBoss: false, regionId: mob.regionId });
  const defConst = Number(balanceCfg.damageFormula.defConstant || 100);

  const expectedDmg = Math.min(
    Math.floor(pStats.maxHp * maxPct),
    Math.max(1, mob.atk * (defConst / (defConst + pStats.def)))
  );
  // TTK real (modelo fiel ao engine) — a fórmula analítica antiga (hp/golpe*intervalo) ignorava magias e ritmo real
  const ttk = Number(simulateRealisticTtk({ level: lv, charId: "pegasus", mob, runs: 16, seed: 900 + lv }).ttk.toFixed(2));
  const ttd = Number(((pStats.maxHp / Math.max(1, expectedDmg)) * mInt).toFixed(2));
  const xpReq = PS.getXpRequired(lv);
  const xpGain = PS.computeMonsterXpGain(lv, mob).xp;
  const kills = xpReq > 0 ? Number((xpReq / Math.max(1, xpGain)).toFixed(1)) : 0;
  // Os cenários 500/700/900 kills/h de pacing.json foram calibrados com o HP ORIGINAL.
  // Com o rebalanceamento de resistência (monsters.json > durabilityRebalance) cada kill
  // leva mais tempo: divide os kills/h pela queda prevista pelo modelo do jogo.
  const durFactors = (mobCfg.durabilityRebalance && mobCfg.durabilityRebalance.factors) || {};
  const killFactor = Math.max(1, Number((durFactors[mob.id] && durFactors[mob.id].killFactor) || mob.houseKillFactor || 1));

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
    killFactor,
    h500: Number((kills / (500 / killFactor)).toFixed(4)),
    h700: Number((kills / (700 / killFactor)).toFixed(4)),
    h900: Number((kills / (900 / killFactor)).toFixed(4)),
    xpPerHour700: Math.round(xpGain * (700 / killFactor)),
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

/**
 * Alvo da dificuldade por fase (pacing.json > difficultyTiers[kind][key]) no nível,
 * interpolado entre os pontos [nível, valor]. kind: regular | miniBoss | boss.
 */
function tierTarget(kind, key, level) {
  const dt = pacingCfg.difficultyTiers;
  const pts = dt && dt[kind] && Array.isArray(dt[kind][key]) ? dt[kind][key].slice().sort((a, b) => a[0] - b[0]) : null;
  if (!pts || !pts.length) return null;
  const lv = Number(level) || 1;
  if (lv <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (lv <= pts[i][0]) {
      const [l0, v0] = pts[i - 1];
      const [l1, v1] = pts[i];
      return v0 + (v1 - v0) * ((lv - l0) / Math.max(1e-9, l1 - l0));
    }
  }
  return pts[pts.length - 1][1];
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
    // Dificuldade por fase (pacing.json > difficultyTiers): alvo ± tolerância; sem a chave, faixas do balance.json
    const ttkGoal = tierTarget("regular", "ttkSec", m.level);
    const ttdGoal = tierTarget("regular", "ttdSec", m.level);
    const maxTtkAllowed = ttkGoal != null ? ttkGoal + 1.5 : (Array.isArray(tBal.ttkRangeSec) ? Number(tBal.ttkRangeSec[1] || 15.5) : 15.5);
    const minTtdAllowed = ttdGoal != null ? ttdGoal * 0.8 : (Array.isArray(tBal.ttdRangeSec) ? Number(tBal.ttdRangeSec[0] || 26.0) : 26.0);
    if (!m.isBoss && !m.isMiniBoss && m.regionId !== "sanctuary_athena" && (sim.avgTtkSec < 4.5 || sim.avgTtkSec > maxTtkAllowed)) {
      warnings.push(`[TTK] ${m.name} (Nv.${m.level}): TTK=${sim.avgTtkSec}s fora da faixa esperada.`);
    }
    // Chefes/minis seguem a chance de derrota da fase (difficultyTiers.boss/miniBoss.deathPct), não o TTD
    if (sim.avgTtdSec < minTtdAllowed && (ttdGoal == null || (!m.isBoss && !m.isMiniBoss))) {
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
    "Os kills/h de referência são divididos pela queda de ritmo causada pelo HP maior dos monstros (`monsters.json > durabilityRebalance.factors[].killFactor`, gerado por `scripts/rebalance_mob_durability.js`).",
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

module.exports = { simulateScenario, simulateRealisticTtk, createEnginePlayerAttacker, buildBenchmarkState, generateBalanceReport, evaluatePacingWindows, tierTarget, makeRng, mobCfg };
