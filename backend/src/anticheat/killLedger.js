"use strict";
/**
 * Registro de abates no servidor (anti-trapaça etapa 3b, opção A).
 *
 * O combate continua no navegador (o jogo responde na hora), mas cada abate é
 * informado ao servidor em lotes (POST /api/kills: monstro + mapa). O servidor
 * confere e só registra os abates POSSÍVEIS:
 *
 *  - o monstro existe naquele mapa (spawners de data/spawns + maps.js) e o
 *    nível salvo no servidor libera o mapa;
 *  - cada tipo de monstro tem um "balde" com a população do mapa que só se
 *    reenche na velocidade do respawn (respawn mais rápido do spawner × folga):
 *    não dá para matar mais do que o mapa consegue fazer nascer;
 *  - um mapa por vez (trocar de mapa exige alguns segundos) e, ao entrar num
 *    mapa, a população nasce cheia no máximo 1× por minuto;
 *  - Guardião dos 500 abates só depois de 500 abates aceitos naquele mapa;
 *    Grande Mestre no máximo 1× a cada 10 min.
 *
 * Para cada abate aceito o servidor soma, com as MESMAS fórmulas do jogo, o
 * máximo de XP, ouro, materiais (valor esperado + variância) e poções que ele
 * pode render. Esse "livro-razão" (saveData._srv.ledger) vira o teto do
 * próximo save no backend/src/anticheat/saveGuard.js — quem não informa abates não ganha.
 */

const DEFAULT_LEDGER_TUNING = {
  rateSlack: 1.25, // folga sobre o respawn mais rápido de cada spawner
  minSwitchSec: 6, // mínimo entre trocas de mapa
  entryRefillSec: 60, // população cheia ao entrar no mapa: no máximo 1×/min por mapa
  maxBacklogSec: 1800, // abates com horário até 30 min no passado (aba em 2º plano / sem internet)
  maxBatch: 600,
  metaXpMax: 0.6, // Atlas Celeste (+10%) + árvore do Despertar (+50%)
  metaDropMax: 0.6,
  pvpXpMult: 2,
  pvpDropMult: 2,
  map500Every: 500,
  grandMasterCooldownSec: 600,
  houseBossGold: 45000, // maior loot de ouro de 1ª vitória/semanal das Casas
  grandMasterGold: 900000,
  // Ritmo de Caça: abates em sequência aceleram a XP (paridade com o cliente
  // via SSConfig.KILL_STREAK — o mult entra no XP que o ledger autoriza).
  streakWindowSec: 8,
  streakStep: 0.008,
  streakMaxSteps: 40
};

function num(v, d = 0) {
  if (v === null || v === undefined || v === "") return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function emptyLedger(now = 0) {
  // bossKills é TRANSIENTE (soma diária p/ contratos; mergeLedger não o persiste)
  return { xp: 0, gold: 0, kills: 0, bossKills: 0, mat: {}, pot: [0, 0], since: now };
}

/** Soma dois livros-razão (o segundo é adicionado ao primeiro). */
function mergeLedger(into, add) {
  const L = into && typeof into === "object" ? into : emptyLedger();
  if (!L.mat || typeof L.mat !== "object") L.mat = {};
  if (!Array.isArray(L.pot)) L.pot = [0, 0];
  L.xp = num(L.xp) + num(add.xp);
  L.gold = num(L.gold) + num(add.gold);
  L.kills = num(L.kills) + num(add.kills);
  for (const [sid, ev] of Object.entries(add.mat || {})) {
    const cur = Array.isArray(L.mat[sid]) ? L.mat[sid] : [0, 0];
    // [esperado, variância, maior valor de UM drop possível nesses abates]
    L.mat[sid] = [num(cur[0]) + num(ev[0]), num(cur[1]) + num(ev[1]), Math.max(num(cur[2]), num(ev && ev[2]))];
  }
  L.pot = [num(L.pot[0]) + num(add.pot && add.pot[0]), num(L.pot[1]) + num(add.pot && add.pot[1])];
  return L;
}

/** Teto estatístico: média + 4 desvios (≈ nunca corta sorte honesta). */
function upperBound(ev, flat = 0) {
  const e = Math.max(0, num(ev && ev[0]));
  const v = Math.max(0, num(ev && ev[1]));
  return e + 4 * Math.sqrt(v) + flat;
}

/*
 * Materiais raros têm distribuição muito assimétrica (chance baixa, valor
 * alto): dois drops raros na mesma janela passam de "média + 4 desvios" sem
 * ninguém trapacear. Folga extra de até MAT_TAIL_TOPS × o maior drop possível;
 * o que for usado dessa folga vira "dívida" que se paga com o tempo
 * (meia-vida ~7 min), então salvar a cada 2 s não multiplica a folga.
 */
const MAT_TAIL_TOPS = 2;
const MAT_DEBT_TAU_MS = 10 * 60 * 1000;

function decayedDebt(entry, now) {
  if (!Array.isArray(entry)) return 0;
  const d = Math.max(0, num(entry[0]));
  const dt = Math.max(0, num(now) - num(entry[1], num(now)));
  return d * Math.exp(-dt / MAT_DEBT_TAU_MS);
}

/** Teto dos materiais de um conjunto: estatístico + folga de cauda ainda não usada. */
function matUpperBound(ev, debtEntry, now) {
  const top = Math.max(0, num(ev && ev[2]));
  return upperBound(ev, 0) + Math.max(0, MAT_TAIL_TOPS * top - decayedDebt(debtEntry, now));
}

/** Dívida depois do save: só o que passou do teto estatístico entra. */
function nextMatDebt(ev, debtEntry, used, now) {
  const d = decayedDebt(debtEntry, now) + Math.max(0, num(used) - upperBound(ev, 0));
  return d > 0.01 ? [Math.round(d * 100) / 100, num(now)] : null;
}

function createKillLedger(opts = {}) {
  const T = Object.assign({}, DEFAULT_LEDGER_TUNING, opts.tuning || {});
  const maps = opts.WorldMaps;
  const PS = opts.ProgressionSystem;
  const CM = opts.CraftManager || null;
  const drops = opts.drops || {};
  const xpRateMult = Math.max(0.1, num(opts.xpRateMult, 1));
  const regionMinLevel = typeof opts.regionMinLevel === "function" ? opts.regionMinLevel : () => 1;
  const riftGuard = opts.riftGuard || null;
  const dungeonGuard = opts.dungeonGuard || null;

  /** Ritmo de Caça: mult da sequência de abates (mesmos números do cliente). */
  const streakMultOf = (count) => 1 + Math.min(Math.max(0, num(count, 1) - 1), Math.max(1, T.streakMaxSteps)) * T.streakStep;
  // Fase B: XP acelerada abaixo do recorde e mapas liberados até ele
  const AW = opts.AwakeningSystem || null;
  const awCfg = opts.awakening || null;
  let xpBoost = 1;
  const mobDurability = (PS && PS.getPacingConfig && (PS.getPacingConfig() || {}).mobDurability) || null;

  // ---- tabelas de materiais (mesma lógica de rollCraftMaterialDrops) ----
  const matCfg = drops.craftMaterialDrops || {};
  const setsCfg = CM ? CM.getConfig().setsCfg : { sets: [] };
  const craftSets = (setsCfg.sets || []).filter((s) => s.craftable);
  const ratio = num(CM && CM.TRANSMUTE_RATIO, 3) || 3;
  const matValue = (m) => Math.pow(ratio, Math.max(0, num(m.tierIndex, 1) - 1));
  const sellPrices = drops.sellPrices || {};
  const matSell = (m) => num((sellPrices.materialsById || {})[m.id]) || num((sellPrices.materialsByTier || {})[String(m.tierIndex)], 10);
  const potSell = (id) => num((sellPrices.consumables || {})[id], 6);

  function applyDurability(sp) {
    if (!sp || !sp.durabilityGroup || sp.isTrainer || !mobDurability) return sp;
    if (PS && typeof PS.applySpawnerDurability === "function") return PS.applySpawnerDurability(sp);
    const xpM = Math.max(1, num(mobDurability.houseGuardXpMult, 1));
    const goldM = Math.max(1, num(mobDurability.houseGuardGoldMult, 1));
    const xp = Math.round(num(sp.xpBase ?? sp.xp, 20) * xpM);
    return Object.assign({}, sp, { xpBase: xp, xp, gold: Math.round(num(sp.gold) * goldM) });
  }

  const regionCache = new Map();
  /** Tipos de monstro do mapa: quantidade, respawn por segundo e atributos. */
  function regionInfo(regionId) {
    if (regionCache.has(regionId)) return regionCache.get(regionId);
    const map = maps && maps.MAPS && maps.MAPS[regionId];
    if (!map || !Array.isArray(map.spawners) || !map.spawners.length) { regionCache.set(regionId, null); return null; }
    const templates = new Map();
    let maxLv = 1;
    const pool = [];
    for (const raw of map.spawners) {
      if (!raw || !raw.id) continue;
      const sp = applyDurability(raw);
      maxLv = Math.max(maxLv, num(sp.level, 1));
      let minRespawn;
      if (sp.fromSpawnFile && Array.isArray(sp.respawnRange)) minRespawn = num(sp.respawnRange[0], 10);
      else if (sp.isBoss || sp.isMiniBoss) minRespawn = Math.max(15, num(sp.respawnMin, 15));
      else minRespawn = Math.max(15, num(sp.respawnMin, 15)) / 1.28; // reforço de população baixa (engine.js)
      minRespawn = Math.max(0.5, minRespawn);
      const cur = templates.get(sp.id) || { tmpl: sp, count: 0, rate: 0 };
      cur.count += 1;
      cur.rate += 1 / minRespawn;
      templates.set(sp.id, cur);
      if (!sp.isTrainer) pool.push(sp);
    }
    // Molde do Guardião dos 500 abates: igual a spawnMap500Boss() do engine.js
    const bossPool = pool.filter((sp) => sp.isBoss);
    const pickPool = bossPool.length ? bossPool : pool;
    const bestMob = pickPool.length
      ? pickPool.reduce((best, cur) => (num(cur.level, 1) >= num(best.level, 1) ? cur : best), pickPool[0])
      : null;
    const info = { templates, maxLv, bestMob };
    regionCache.set(regionId, info);
    return info;
  }

  /** XP/ouro/drops máximos de um abate (mesmas fórmulas do engine.js). */
  function rewardFor(m, level, mapMaxLv, pvp, out, mults = null) {
    const xpM = Math.max(1, num(mults && mults.xp, 1));
    const dropM = Math.max(1, num(mults && mults.drop, 1));
    const lv = Math.max(1, Math.floor(level));
    const mult = PS && PS.computeMonsterXpGain ? num(PS.computeMonsterXpGain(lv, m).multiplier, 1) : 1;
    const effMult = lv <= mapMaxLv + 2 ? Math.max(mult, 0.75) : mult;
    const baseXp = Math.max(1, num(m.xpBase ?? m.xp) || 10);
    const adjusted = Math.max(1, Math.round(baseXp * effMult));
    const challenge = m.isBoss ? 1.5 : (m.isMiniBoss ? 1.15 : 1.0);
    const xp = Math.max(1, Math.round(adjusted * xpRateMult * challenge * (pvp ? T.pvpXpMult : 1) * (1 + T.metaXpMax) * xpM * xpBoost));
    out.xp += xp;
    out.gold += Math.max(0, num(m.gold));
    out.kills += 1;
    if (m.isBoss || m.isMiniBoss) out.bossKills += 1;
    if (m.isTrainer) return;

    const chanceMult = (pvp ? T.pvpDropMult : 1) * (1 + T.metaDropMax) * dropM;
    let sellE = 0;
    // materiais da forja
    if (CM && matCfg && matCfg.enabled !== false) {
      const mLv = Math.max(1, num(m.level, 1));
      const matching = craftSets.filter((s) => mLv >= num(s.dropMinLevel, 1) && mLv <= num(s.dropMaxLevel, 999));
      const share = matching.length ? 1 / matching.length : 0;
      const chances = matCfg.tierChances || {};
      const mbMult = m.isMiniBoss ? num(matCfg.miniBossMultiplier, 3) : 1;
      for (const s of matching) {
        const mats = CM.getMaterialsForSet(s.id) || [];
        let e = 0;
        let v = 0;
        let top1 = 0;
        for (const mat of mats) {
          const p = Math.min(1, num(chances[String(mat.tierIndex)]) * mbMult * Math.max(1, chanceMult));
          const val = matValue(mat);
          if (p > 0) top1 = Math.max(top1, val);
          e += p * val * share;
          v += p * share * val * val;
          sellE += p * share * matSell(mat);
        }
        if (m.isBoss && matCfg.bossGuaranteed && matCfg.bossGuaranteed.enabled !== false) {
          const top = mats.reduce((a, x) => Math.max(a, matValue(x)), 1);
          top1 = Math.max(top1, top);
          const rolls = m.houseBonus ? 2 : 1; // loot semanal das Casas: + 1 material raro
          e += top * share * rolls;
          v += top * top * share * rolls;
          sellE += share * mats.reduce((a, x) => Math.max(a, matSell(x)), 0);
        }
        const cur = out.mat[s.id] || [0, 0, 0];
        out.mat[s.id] = [cur[0] + e, cur[1] + v, Math.max(num(cur[2]), top1)];
      }
    }
    // poções (rollMonsterDrops)
    const table = (drops.tables && drops.tables[m.dropTableId || (m.isBoss ? "boss_easy" : "mob_easy")]) || [];
    for (const entry of table) {
      if (entry.kind !== "consumable") continue;
      const p = Math.min(1, num(entry.chance) * Math.max(1, chanceMult));
      const lo = Math.max(1, num(entry.minQty, 1));
      const hi = Math.max(lo, num(entry.maxQty, lo));
      out.pot[0] += p * (lo + hi) / 2;
      out.pot[1] += p * hi * hi;
      sellE += p * hi * potSell(entry.itemId);
    }
    // auto-venda de drops vira ouro: valor esperado × 2 (sorte)
    out.gold += 2 * sellE;
  }

  /** Estado por conta (memória): baldes de respawn, mapa atual, contadores. */
  const accounts = new Map();
  function stateOf(account) {
    const key = String(account || "").toLowerCase();
    let st = accounts.get(key);
    if (!st) {
      st = { region: null, switchAt: 0, cursor: 0, buckets: new Map(), entryRefillAt: new Map(), k500: new Map(), gmAt: 0, streakCount: 0, streakLastAt: 0, streakPeakMult: 1, streakDay: 0 };
      accounts.set(key, st);
    }
    return st;
  }

  /**
   * @param {string} account
   * @param {object} save save do servidor (nível confiável)
   * @param {Array<{m:string, r:string, t?:number, b500?:boolean}>} kills
   *   t = horário do abate (ms) segundo o navegador. É só uma dica: fica
   *   preso entre o último abate aceito e agora (nunca volta no tempo e nunca
   *   passa de maxBacklogSec), então não aumenta a vazão total de abates.
   * @param {{now:number, pvpRegion?:string|null}} ctx
   */
  function report(account, save, kills, ctx = {}) {
    const now = num(ctx.now, Date.now());
    const level = Math.max(1, Math.floor(num(save && save.level, 1)));
    let recordLevel = 0;
    xpBoost = 1;
    if (AW && save) {
      try {
        recordLevel = Math.max(0, Math.floor(num(AW.getRecordLevel(save, awCfg))));
        if (level < recordLevel) xpBoost = Math.max(1, num(AW.getXpRateFactor(save, awCfg), 1));
      } catch (_) { recordLevel = 0; xpBoost = 1; }
    }
    const st = stateOf(account);
    st.cursor = Math.max(num(st.cursor), now - T.maxBacklogSec * 1000);
    // Instância PvP vista há pouco (o mundo some depois de alguns segundos sem sincronizar)
    if (ctx.pvpRegion) { st.pvpRegion = String(ctx.pvpRegion); st.pvpAt = now; }
    const add = emptyLedger(now);
    const rejected = {};
    const reject = (why) => { rejected[why] = (rejected[why] || 0) + 1; };
    let accepted = 0;
    // Contador do Guardião dos 500: começa do que o save do servidor já tinha
    const savedCounts = (save && save.mapKillCounts && typeof save.mapKillCounts === "object") ? save.mapKillCounts : {};
    const k500Of = (r) => {
      if (!st.k500.has(r)) st.k500.set(r, Math.max(0, Math.min(T.map500Every - 1, Math.floor(num(savedCounts[r])))));
      return st.k500.get(r);
    };
    const effLevel = typeof ctx.levelHint === "function" ? (extraXp) => Math.max(level, Math.floor(num(ctx.levelHint(extraXp), level))) : () => level;
    const list = Array.isArray(kills) ? kills.slice(0, T.maxBatch) : [];
    if (Array.isArray(kills) && kills.length > T.maxBatch) rejected["lote grande demais"] = kills.length - T.maxBatch;

    for (const k of list) {
      if (!k || typeof k !== "object") { reject("inválido"); continue; }
      const r = String(k.r || "").slice(0, 48);
      const t = String(k.m || "").slice(0, 64);
      const at = Math.min(now, Math.max(st.cursor, num(k.t, now)));
      st.cursor = at;
      const info = regionInfo(r);
      if (!info) { reject("mapa inexistente"); continue; }
      // Nível do save + o que o XP já registrado permite (subiu e trocou de mapa antes de salvar)
      // acesso pelo NÍVEL ATUAL (piso de cortesia recorde/10) — o despertar
      // não libera o mundo inteiro para farmar mapas altos (paridade cliente).
      // Masmorra {dg} entra pelo reqLevel da PRÓPRIA masmorra (guarda valida),
      // não pelo requisito do mapa-anfitrião.
      if (!k.dg && r !== "sanctuary_athena" && regionMinLevel(r) > Math.max(Math.floor(recordLevel / 10), effLevel(add.xp))) { reject("mapa acima do nível"); continue; }

      if (st.region !== r) {
        if (st.region && at - st.switchAt < T.minSwitchSec * 1000) { reject("troca de mapa rápida demais"); continue; }
        st.region = r;
        st.switchAt = at;
        if (at - num(st.entryRefillAt.get(r), -Infinity) >= T.entryRefillSec * 1000) {
          st.entryRefillAt.set(r, at);
          for (const [tid, ti] of info.templates) st.buckets.set(`${r}|${tid}`, { tokens: ti.count, at });
        }
      }
      const pvp = Boolean(st.pvpRegion && st.pvpRegion === r && r !== "sanctuary_athena" && now - st.pvpAt <= 120000);

      // Ritmo de Caça: só abate ACEITO mantém a sequência (spam recusado não
      // infla o mult). O pico é POR DIA (contrato do dia) e reseta à meia-noite UTC.
      const streakDay = Math.floor(at / 86400000);
      if (streakDay !== num(st.streakDay, streakDay)) {
        st.streakDay = streakDay;
        st.streakCount = 0;
        st.streakPeakMult = 1;
      }
      const bumpStreak = () => {
        if (at - st.streakLastAt > Math.max(1, T.streakWindowSec) * 1000) st.streakCount = 0;
        st.streakCount += 1;
        st.streakLastAt = at;
        const m = streakMultOf(st.streakCount);
        st.streakPeakMult = Math.max(st.streakPeakMult, m);
        return m;
      };
      let sMult = 1;

      let mob = null;
      if (k.dg) {
        // Masmorra: o plano (servidor) é o teto, não o respawn do mapa
        const rr = dungeonGuard ? dungeonGuard.consumeKill(save, k, at) : { reject: "Masmorra indisponível" };
        if (rr.reject) { reject(`Masmorra: ${rr.reject}`); continue; }
        sMult = bumpStreak();
        rewardFor(rr.mob, level, Math.max(info.maxLv, num(rr.mob.level, 1)), pvp, add, { xp: rr.xpMult * sMult, drop: rr.dropMult });
        accepted += 1;
        continue;
      }
      if (k.rf) {
        // Torre do Abismo: o plano da execução (servidor) é o teto, não o respawn do mapa
        const rr = riftGuard ? riftGuard.consumeKill(save, k, at) : { reject: "Torre indisponível" };
        if (rr.reject) { reject(`Torre: ${rr.reject}`); continue; }
        sMult = bumpStreak();
        rewardFor(rr.mob, level, Math.max(info.maxLv, num(rr.mob.level, 1)), pvp, add, { xp: rr.xpMult * sMult, drop: rr.dropMult });
        accepted += 1;
        continue;
      }
      if (k.b500) {
        const c = k500Of(r);
        if (c < T.map500Every || !info.bestMob) { reject("Guardião dos 500 sem 500 abates"); continue; }
        st.k500.set(r, c - T.map500Every);
        const b = info.bestMob;
        mob = Object.assign({}, b, {
          level: num(b.level, 1) + 2, isBoss: true, isMiniBoss: false, dropTableId: b.dropTableId || "boss_map1",
          gold: Math.round(num(b.gold, 60) * 3.5), xpBase: Math.round(num(b.xpBase ?? b.xp, 40) * 3.0)
        });
      } else if (t === "grand_master") {
        if (r !== "elysium" || at - st.gmAt < T.grandMasterCooldownSec * 1000) { reject("Grande Mestre"); continue; }
        st.gmAt = at;
        st.k500.set(r, k500Of(r) + 1);
        mob = { id: t, level: 600, isBoss: true, gold: 90000 + T.grandMasterGold, xpBase: 4800000, dropTableId: "boss_map7" };
      } else {
        const ti = info.templates.get(t);
        if (!ti) { reject("monstro fora do mapa"); continue; }
        const key = `${r}|${t}`;
        const b = st.buckets.get(key) || { tokens: ti.count, at };
        const dt = Math.max(0, (at - b.at) / 1000);
        b.tokens = Math.min(ti.count, b.tokens + dt * ti.rate * T.rateSlack);
        b.at = Math.max(b.at, at);
        st.buckets.set(key, b);
        if (b.tokens < 1) { reject("acima do respawn"); continue; }
        b.tokens -= 1;
        mob = ti.tmpl;
        if (!mob.isTrainer) st.k500.set(r, k500Of(r) + 1);
        if (mob.isBoss && /^house_/.test(r)) mob = Object.assign({}, mob, { gold: num(mob.gold) + T.houseBossGold, houseBonus: true });
      }
      sMult = bumpStreak();
      rewardFor(mob, level, info.maxLv, pvp, add, sMult > 1 ? { xp: sMult } : null);
      accepted += 1;
    }
    return { accepted, rejected, add, streak: { count: st.streakCount, mult: streakMultOf(st.streakCount), peak: st.streakPeakMult } };
  }

  function reset(account) {
    accounts.delete(String(account || "").toLowerCase());
  }

  return { report, regionInfo, rewardFor, reset, tuning: T };
}

module.exports = {
  createKillLedger, emptyLedger, mergeLedger, upperBound,
  matUpperBound, nextMatDebt, MAT_TAIL_TOPS, MAT_DEBT_TAU_MS, DEFAULT_LEDGER_TUNING
};
