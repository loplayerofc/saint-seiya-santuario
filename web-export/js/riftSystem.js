/**
 * RiftSystem — regras puras da Torre do Abismo (evento raro de waves).
 *
 * Roda igual no navegador e no servidor (Node): o anti-trapaça usa as MESMAS
 * funções para saber quantos monstros cada Torre tem e quanto XP/loot cada um
 * pode render. Nada aqui toca em DOM, canvas ou estado global do jogo.
 *
 *  - modifierTotals(ids)    → efeitos (debuffs) e recompensas somadas, com tetos
 *  - refMonster(level)      → monstro EXISTENTE de data/monsters.json usado como
 *                             base de atributos (menor nível ≥ nível do jogador)
 *  - mobStats(kind, wave)   → atributos de um inimigo da Torre (normal, elite,
 *                             miniBoss, boss) a partir do monstro de referência
 *  - wavePlan(totals)       → quantidade de cada tipo por wave (determinístico)
 *  - planCounts(totals)     → totais por tipo (o servidor libera só isso)
 *  - pickBoss(seed)         → qual dos chefes aparece
 *
 * Configuração em data/rift.json.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RiftSystem = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const KINDS = ["normal", "elite", "miniBoss", "boss"];
  let cfg = null;
  let monsters = [];

  const num = (v, d = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function defaults() {
    return {
      spawn: { chancePerGroupRespawn: 0.01, cooldownMin: 45, eliteCooldownMin: 30, eliteReqAwakening: 3, minLevel: 20, portalLifetimeSec: 180, excludeZodiacHouses: true },
      arena: { radiusTiles: 8, outsideGraceSec: 8, countdownSec: 5 },
      waves: {
        count: 10, intervalSec: 40, baseMobs: 5, mobsPerWave: 1.2, fieldCap: 14, overflowFail: 50, spawnStaggerSec: 0.35,
        hpMultBase: 1, hpMultPerWave: 0.12, atkMultBase: 1.15, atkMultPerWave: 0.05,
        eliteWaves: {}, miniBossWaves: [],
        elite: { hpMult: 3.5, atkMult: 1.4, xpMult: 4, goldMult: 3, abilityCdSec: [6, 8] },
        miniBoss: { hpMult: 10, atkMult: 1.6, xpMult: 12, goldMult: 8, abilityCdSec: [4.5, 6] },
        maxSimultaneousAttackers: 5
      },
      boss: { hpMult: 22, atkMult: 2, xpMult: 60, goldMult: 40, enrageSec: 240, enrageDmgPct: 0.5, abilityCdSec: [3.2, 4.4], minRunSecBeforeBoss: 150 },
      mechanics: { maxPlayerMitigation: 0.5, elite: {}, miniBoss: {}, boss: {} },
      rewards: { baseXpPct: 0.5, baseLootPct: 0.5, baseDmgPct: 0, maxXpPct: 2.5, maxLootPct: 2, maxDmgPct: 0.4 },
      maxModifiers: 4,
      modifiers: [],
      bosses: []
    };
  }

  /** Mescla rift.json com os padrões e prende tudo em faixas seguras. */
  function normalize(raw) {
    const d = defaults();
    const r = raw && typeof raw === "object" ? raw : {};
    const out = {
      spawn: Object.assign({}, d.spawn, r.spawn || {}),
      arena: Object.assign({}, d.arena, r.arena || {}),
      waves: Object.assign({}, d.waves, r.waves || {}),
      boss: Object.assign({}, d.boss, r.boss || {}),
      mechanics: Object.assign({}, d.mechanics, r.mechanics || {}),
      rewards: Object.assign({}, d.rewards, r.rewards || {}),
      maxModifiers: Math.floor(clamp(num(r.maxModifiers, d.maxModifiers), 0, 8)),
      modifiers: Array.isArray(r.modifiers) ? r.modifiers.filter((m) => m && m.id) : [],
      bosses: Array.isArray(r.bosses) ? r.bosses.filter((b) => b && b.id) : []
    };
    out.waves.elite = Object.assign({}, d.waves.elite, (r.waves && r.waves.elite) || {});
    out.waves.miniBoss = Object.assign({}, d.waves.miniBoss, (r.waves && r.waves.miniBoss) || {});
    out.spawn.chancePerGroupRespawn = clamp(num(out.spawn.chancePerGroupRespawn, 0.01), 0, 1);
    out.spawn.cooldownMin = clamp(num(out.spawn.cooldownMin, 45), 1, 24 * 60);
    out.spawn.eliteCooldownMin = clamp(num(out.spawn.eliteCooldownMin, out.spawn.cooldownMin), 1, out.spawn.cooldownMin);
    out.spawn.eliteReqAwakening = Math.max(1, Math.floor(num(out.spawn.eliteReqAwakening, 3)));
    out.spawn.minLevel = Math.max(1, Math.floor(num(out.spawn.minLevel, 20)));
    out.spawn.portalLifetimeSec = clamp(num(out.spawn.portalLifetimeSec, 180), 10, 3600);
    out.arena.radiusTiles = clamp(num(out.arena.radiusTiles, 8), 4, 16);
    out.waves.count = Math.floor(clamp(num(out.waves.count, 10), 1, 30));
    out.waves.fieldCap = Math.floor(clamp(num(out.waves.fieldCap, 14), 3, 40));
    out.waves.overflowFail = Math.floor(clamp(num(out.waves.overflowFail, 50), out.waves.fieldCap + 1, 300));
    out.waves.intervalSec = clamp(num(out.waves.intervalSec, 40), 5, 600);
    out.rewards.maxXpPct = clamp(num(out.rewards.maxXpPct, 2.5), 0, 10);
    out.rewards.maxLootPct = clamp(num(out.rewards.maxLootPct, 2), 0, 10);
    out.rewards.maxDmgPct = clamp(num(out.rewards.maxDmgPct, 0.4), 0, 2);
    return out;
  }

  /**
   * @param {object} riftJson   data/rift.json
   * @param {object} monstersJson data/monsters.json ({monsters:[...]})
   */
  function init(riftJson, monstersJson) {
    cfg = normalize(riftJson);
    const list = monstersJson && Array.isArray(monstersJson.monsters) ? monstersJson.monsters : (Array.isArray(monstersJson) ? monstersJson : []);
    monsters = list
      .filter((m) => m && m.id && !m.isBoss && !m.isMiniBoss && num(m.level) > 0)
      .slice()
      .sort((a, b) => num(a.level) - num(b.level) || String(a.id).localeCompare(String(b.id)));
    return cfg;
  }

  function getConfig() {
    if (!cfg) cfg = normalize(null);
    return cfg;
  }

  /** Mapa de caça = tem monstros comuns e não é uma Casa do Zodíaco. */
  function isHuntingRegion(map) {
    if (!map || !Array.isArray(map.spawners)) return false;
    const c = getConfig();
    if (c.spawn.excludeZodiacHouses && (map.isZodiacHouse || /^house_/.test(String(map.id || "")))) return false;
    return map.spawners.some((s) => s && !s.isBoss && !s.isMiniBoss && !s.isTrainer);
  }

  /** Efeitos e recompensas somados dos modificadores escolhidos (ids válidos, sem repetição). */
  function modifierTotals(ids) {
    const c = getConfig();
    const byId = new Map(c.modifiers.map((m) => [m.id, m]));
    const chosen = [];
    for (const id of Array.isArray(ids) ? ids : []) {
      const key = String(id || "");
      if (byId.has(key) && !chosen.includes(key) && chosen.length < c.maxModifiers) chosen.push(key);
    }
    const eff = { monsterHpPct: 0, monsterDmgPct: 0, monsterSpeedPct: 0, hordePct: 0, telegraphFastPct: 0, playerDefPct: 0, noDodge: false, healPct: 0, cosmoCostPct: 0 };
    let xp = num(c.rewards.baseXpPct);
    let loot = num(c.rewards.baseLootPct);
    let dmg = num(c.rewards.baseDmgPct);
    let relicPts = 0;
    for (const id of chosen) {
      const m = byId.get(id);
      const e = m.effects || {};
      for (const k of Object.keys(eff)) {
        if (k === "noDodge") eff.noDodge = eff.noDodge || Boolean(e.noDodge);
        else eff[k] += num(e[k]);
      }
      const rw = m.rewards || {};
      xp += num(rw.xpPct);
      loot += num(rw.lootPct);
      dmg += num(rw.dmgPct);
      relicPts += Math.max(0, Math.floor(num(rw.relicPts)));
    }
    eff.monsterHpPct = clamp(eff.monsterHpPct, 0, 5);
    eff.monsterDmgPct = clamp(eff.monsterDmgPct, 0, 5);
    eff.monsterSpeedPct = clamp(eff.monsterSpeedPct, 0, 1);
    eff.hordePct = clamp(eff.hordePct, 0, 3);
    eff.telegraphFastPct = clamp(eff.telegraphFastPct, 0, 0.6);
    eff.playerDefPct = clamp(eff.playerDefPct, -0.9, 0);
    eff.healPct = clamp(eff.healPct, -0.9, 0);
    eff.cosmoCostPct = clamp(eff.cosmoCostPct, 0, 3);
    return {
      ids: chosen,
      effects: eff,
      rewards: {
        xpPct: clamp(xp, 0, c.rewards.maxXpPct),
        lootPct: clamp(loot, 0, c.rewards.maxLootPct),
        dmgPct: clamp(dmg, 0, c.rewards.maxDmgPct),
        relicPts
      }
    };
  }

  /** Monstro existente usado como base: o de menor nível ≥ nível do jogador (senão o mais forte). */
  function refMonster(level) {
    const lv = Math.max(1, Math.floor(num(level, 1)));
    if (!monsters.length) return { id: "rift_ref", level: lv, hp: 300 + lv * 40, atk: 12 + lv * 2, def: 1 + lv * 0.3, xpBase: 20 + lv * 3, goldBase: 10 + lv, attackIntervalSec: 1.9, dropTableId: "mob_easy" };
    return monsters.find((m) => num(m.level) >= lv) || monsters[monsters.length - 1];
  }

  function bossTableFor(dropTableId) {
    const t = String(dropTableId || "mob_easy");
    return t.startsWith("mob_") ? `boss_${t.slice(4)}` : t;
  }

  /**
   * Atributos de um inimigo da Torre.
   * @param {"normal"|"elite"|"miniBoss"|"boss"} kind
   * @param {number} wave 1..count (boss usa a última)
   */
  function mobStats(kind, wave, ref, totals) {
    const c = getConfig();
    const W = c.waves;
    const k = KINDS.includes(kind) ? kind : "normal";
    const e = (totals && totals.effects) || {};
    const w = clamp(Math.floor(num(wave, 1)), 1, W.count);
    const hpWave = num(W.hpMultBase, 1) * (1 + num(W.hpMultPerWave) * (w - 1));
    const atkWave = num(W.atkMultBase, 1) * (1 + num(W.atkMultPerWave) * (w - 1));
    const kindCfg = k === "boss" ? c.boss : (k === "elite" ? W.elite : (k === "miniBoss" ? W.miniBoss : { hpMult: 1, atkMult: 1, xpMult: 1, goldMult: 1 }));
    const hpM = hpWave * Math.max(1, num(kindCfg.hpMult, 1)) * (1 + num(e.monsterHpPct));
    const atkM = atkWave * Math.max(1, num(kindCfg.atkMult, 1)) * (1 + num(e.monsterDmgPct));
    const baseInterval = Math.max(0.8, num(ref.attackIntervalSec, 1.9));
    return {
      level: Math.max(1, Math.floor(num(ref.level, 1))),
      hp: Math.max(1, Math.round(num(ref.hp, 300) * hpM)),
      atk: Math.max(1, Math.round(num(ref.atk, 15) * atkM)),
      def: Math.max(0, Math.round(num(ref.def, 1) * (k === "normal" ? 1 : 1.25))),
      attackIntervalSec: Math.max(0.6, baseInterval / (1 + num(e.monsterSpeedPct))),
      speedMult: 1 + num(e.monsterSpeedPct),
      // XP/ouro NÃO dependem da wave: o servidor só precisa saber o tipo do abate
      xpBase: Math.max(1, Math.round(num(ref.xpBase ?? ref.xp, 20) * Math.max(1, num(kindCfg.xpMult, 1)))),
      gold: Math.max(0, Math.round(num(ref.goldBase ?? ref.gold, 10) * Math.max(1, num(kindCfg.goldMult, 1)))),
      dropTableId: k === "boss" ? bossTableFor(ref.dropTableId) : String(ref.dropTableId || "mob_easy"),
      isBoss: k === "boss",
      isMiniBoss: k === "miniBoss"
    };
  }

  /** Quantos inimigos de cada tipo em cada wave (sem sorteio: cliente e servidor batem). */
  function wavePlan(totals) {
    const c = getConfig();
    const W = c.waves;
    const horde = 1 + num(totals && totals.effects && totals.effects.hordePct);
    const minis = new Set((W.miniBossWaves || []).map((x) => Math.floor(num(x))));
    const waves = [];
    for (let i = 1; i <= W.count; i++) {
      const size = Math.max(1, Math.round((num(W.baseMobs, 5) + num(W.mobsPerWave, 1) * (i - 1)) * horde));
      const elite = Math.min(size, Math.max(0, Math.floor(num((W.eliteWaves || {})[String(i)]))));
      const miniBoss = minis.has(i) ? 1 : 0;
      waves.push({ index: i, normal: Math.max(0, size - elite), elite, miniBoss, total: size + miniBoss });
    }
    return waves;
  }

  function planCounts(totals) {
    const out = { normal: 0, elite: 0, miniBoss: 0, boss: 1 };
    for (const w of wavePlan(totals)) {
      out.normal += w.normal;
      out.elite += w.elite;
      out.miniBoss += w.miniBoss;
    }
    return out;
  }

  /** PRNG determinístico (mulberry32) para visuais e escolha do chefe. */
  function rng(seed) {
    let a = (Math.floor(num(seed, 1)) >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickBoss(seed) {
    const list = getConfig().bosses;
    if (!list.length) return null;
    return list[Math.abs(Math.floor(num(seed, 0))) % list.length];
  }

  /**
   * Recarga da Torre em minutos. Rota de Elite (Despertar ≥ eliteReqAwakening,
   * desbloqueio da Fase B) usa eliteCooldownMin.
   */
  function cooldownMinFor(awakeningLevel) {
    const s = getConfig().spawn;
    return Math.floor(num(awakeningLevel, 0)) >= s.eliteReqAwakening ? s.eliteCooldownMin : s.cooldownMin;
  }

  /** Recarga restante (ms) desde a última aparição/entrada. */
  function cooldownLeftMs(lastAt, now, awakeningLevel) {
    const cd = cooldownMinFor(awakeningLevel) * 60000;
    const last = num(lastAt, 0);
    return last > 0 ? Math.max(0, last + cd - num(now, Date.now())) : 0;
  }

  return {
    KINDS, init, normalize, getConfig, isHuntingRegion, modifierTotals, refMonster, mobStats,
    wavePlan, planCounts, rng, pickBoss, cooldownLeftMs, cooldownMinFor, bossTableFor
  };
}));
