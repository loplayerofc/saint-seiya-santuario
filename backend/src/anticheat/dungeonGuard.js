"use strict";
/**
 * Masmorras no servidor (anti-trapaça) — mesmo padrão da Torre do Abismo.
 *
 *  - start: nível mínimo, cooldown por masmorra, plano gerado pelo
 *    DungeonSystem (monstros REAIS do mapa-anfitrião, ondas escaladas).
 *    Estado em saveData._srv.dungeon (só o servidor escreve).
 *  - abates com { dg: id }: só do plano, dentro do tempo, até a contagem de
 *    cada monstro. XP/ouro = fórmulas do jogo × mult da masmorra.
 *  - finish: só com o plano completo (todas as ondas abatidas); concede o
 *    bônus de conclusão (o route credita XP/ouro no livro-razão) e arma o
 *    cooldown. Expire/incompleto = sem recompensa.
 */

const crypto = require("crypto");

const DEFAULT_TUNING = {
  cooldownSlack: 0.95,
  maxPlanSlack: 1.0 // margem de abates acima do plano (nunca usada: teto exato)
};

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function createDungeonGuard(opts = {}) {
  const DS = opts.DungeonSystem;
  const maps = opts.WorldMaps;
  const randomId = typeof opts.randomId === "function" ? opts.randomId : () => crypto.randomBytes(8).toString("hex");
  const randomSeed = typeof opts.randomSeed === "function" ? opts.randomSeed : () => crypto.randomBytes(4).readUInt32BE(0);
  const T = Object.assign({}, DEFAULT_TUNING, opts.tuning || {});

  function srvOf(save) {
    if (!save._srv || typeof save._srv !== "object") save._srv = {};
    const d = save._srv.dungeon;
    if (!d || typeof d !== "object") save._srv.dungeon = { lastStartAt: {}, active: null };
    if (!save._srv.dungeon.lastStartAt || typeof save._srv.dungeon.lastStartAt !== "object") save._srv.dungeon.lastStartAt = {};
    return save._srv.dungeon;
  }

  function templatesOf(region) {
    const map = maps && maps.MAPS && maps.MAPS[region];
    return (map && map.spawners) || [];
  }

  /**
   * @returns {{ok:true, run:object} | {ok:false, status:number, error:string}}
   */
  function start(save, body, now = Date.now()) {
    const def = DS && typeof DS.get === "function" ? DS.get(String(body && body.dungeonId || "")) : null;
    if (!def) return { ok: false, status: 400, error: "Masmorra desconhecida." };
    const level = Math.max(1, Math.floor(num(save && save.level, 1)));
    const reqLevel = Math.max(1, num(def.reqLevel, 1));
    if (level < reqLevel) return { ok: false, status: 403, error: `${def.name} requer nível ${reqLevel}.` };

    const srv = srvOf(save);
    const last = num(srv.lastStartAt[def.id], 0);
    const cdMs = num(def.cooldownMin, 30) * 60000 * T.cooldownSlack;
    if (now - last < cdMs) {
      const left = Math.ceil((last + cdMs - now) / 60000);
      return { ok: false, status: 429, error: `${def.name} recarregando (${left} min restantes).` };
    }

    const plan = DS.buildPlan(def, level, templatesOf(def.region), randomSeed());
    if (!plan) return { ok: false, status: 500, error: "Plano da masmorra indisponível." };

    const run = {
      id: randomId(),
      dgId: def.id,
      startedAt: now,
      expiresAt: now + Math.max(120, num(def.timeLimitSec, 900)) * 1000,
      region: def.region,
      plan,
      mobs: Object.create(null) // mid → {level, xpBase, gold, kind, left, dropTableId}
    };
    for (const w of plan.waves) {
      const cur = run.mobs[w.mid];
      if (cur) { cur.left += w.count; continue; }
      run.mobs[w.mid] = { level: w.level, xpBase: w.xpBase, gold: w.gold, kind: w.kind, left: w.count, dropTableId: w.dropTableId };
    }
    srv.active = run;
    srv.lastStartAt[def.id] = now;
    return {
      ok: true,
      run: {
        id: run.id, dungeonId: def.id, name: def.name, icon: def.icon,
        region: def.region, plan: run.plan, expiresAt: run.expiresAt,
        entrySpawn: def.entrySpawn || null
      }
    };
  }

  /**
   * Consome um abate {dg: id, m: monstro}. Mesmo contrato do riftGuard:
   * {mob, xpMult, dropMult} ou {reject}.
   */
  function consumeKill(save, k, at = Date.now()) {
    const srv = srvOf(save);
    const run = srv.active;
    if (!run || !k || String(k.dg || "") !== String(run.id)) return { reject: "masmorra não iniciada" };
    const def = DS.get(run.dgId);
    if (!def) return { reject: "masmorra desconhecida" };
    if (at > run.expiresAt) return { reject: "masmorra expirada" };
    const mid = String(k.m || "").slice(0, 64);
    const mobDef = run.mobs[mid];
    if (!mobDef) return { reject: "monstro fora da masmorra" };
    if (mobDef.left < 1) return { reject: "monstro acima da onda" };
    mobDef.left -= 1;
    let remaining = 0;
    for (const m of Object.values(run.mobs)) remaining += Math.max(0, m.left);
    if (remaining === 0) run.clearedAt = at;
    return {
      mob: { id: mid, level: mobDef.level, isBoss: mobDef.kind === "boss", isMiniBoss: false, xpBase: mobDef.xpBase, gold: mobDef.gold, dropTableId: mobDef.dropTableId },
      xpMult: Math.max(1, num(def.killXpMult, 1.5)),
      dropMult: Math.max(1, num(def.killGoldMult, 1.4)),
      remaining
    };
  }

  /**
   * Encerra: exige plano completo. Retorna a recompensa para o route creditar.
   * @returns {{ok:true, reward:object, dungeon:object} | {ok:false, status:number, error:string}}
   */
  function finish(save, body, now = Date.now()) {
    const srv = srvOf(save);
    const run = srv.active;
    const dgId = String(body && body.dgId || body && body.dungeonId || "");
    if (!run || dgId !== run.id) return { ok: false, status: 400, error: "Nenhuma masmorra em andamento." };
    const def = DS.get(run.dgId);
    if (!def) return { ok: false, status: 500, error: "Masmorra desconhecida." };
    let remaining = 0;
    for (const m of Object.values(run.mobs)) remaining += Math.max(0, m.left);
    srv.active = null; // start/abandon sempre encerram a run
    if (remaining > 0) {
      // abandonou (ou expirou): sem recompensa; cooldown já foi armado no start
      return { ok: true, cleared: false, abandoned: true, remaining };
    }
    const level = Math.max(1, Math.floor(num(save && save.level, 1)));
    const reward = DS.finishReward(def, level, typeof opts.xpReq === "function" ? opts.xpReq : null);
    return { ok: true, cleared: true, reward, dungeon: { id: def.id, name: def.name, icon: def.icon } };
  }

  /** Estado para o cliente (lista, cooldowns, run ativa). */
  function publicState(save, now = Date.now()) {
    const srv = save && save._srv && save._srv.dungeon && typeof save._srv.dungeon === "object" ? save._srv.dungeon : null;
    const level = Math.max(1, num(save && save.level, 1));
    const list = DS.listFor(level).map((d) => {
      const last = srv ? num(srv.lastStartAt[d.id], 0) : 0;
      const cd = num((DS.get(d.id) || {}).cooldownMin, 30) * 60000 * T.cooldownSlack;
      return Object.assign(d, {
        cooldownLeftMin: Math.max(0, Math.ceil((last + cd - now) / 60000))
      });
    });
    const run = srv && srv.active;
    return {
      dungeons: list,
      active: run && now <= run.expiresAt
        ? { id: run.id, dungeonId: run.dgId, region: run.region, expiresAt: run.expiresAt, plan: run.plan }
        : null
    };
  }

  return { start, consumeKill, finish, publicState, tuning: T };
}

module.exports = { createDungeonGuard, DEFAULT_TUNING };
