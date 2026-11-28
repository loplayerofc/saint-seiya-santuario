"use strict";
/**
 * Torre do Abismo no servidor (anti-trapaça).
 *
 * O navegador decide QUANDO a Torre aparece (chance rara por respawn), mas
 * o servidor é quem libera a execução e os abates dela:
 *
 *  - start: nível mínimo, mapa de caça existente e liberado para o nível,
 *    recarga por conta (data/rift.json → spawn.cooldownMin), modificadores
 *    válidos. Gera id + semente e guarda em saveData._srv.rift.active.
 *  - abates com { rf: id, rk: tipo }: só do mapa da execução, dentro do tempo
 *    máximo, no máximo a quantidade do plano de waves de cada tipo (mesma
 *    função js/riftSystem.js → planCounts) e o chefe só depois do tempo
 *    mínimo de corrida. XP/ouro/loot de cada abate = mesmas fórmulas do jogo
 *    (mobStats + bônus dos modificadores).
 *  - finish: encerra; vitória conta só se o abate do chefe foi aceito. Na
 *    vitória o SERVIDOR sorteia a Relíquia do chefe (js/abyssRelics.js) e a
 *    guarda em _srv.rift.relics (repetida vira Essência).
 *  - upgradeRelic: sobe o nível de uma Relíquia gastando Essência.
 *
 * O estado fica em saveData._srv.rift (só o servidor escreve; saveGuard
 * preserva entre um save e outro).
 */

const crypto = require("crypto");

const DEFAULT_RIFT_TUNING = {
  cooldownSlack: 0.95, // relógio do navegador × servidor
  maxRunSec: 45 * 60,
  bossTimeSlack: 0.9
};

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function createRiftGuard(opts = {}) {
  const RS = opts.RiftSystem;
  const maps = opts.WorldMaps;
  const regionMinLevel = typeof opts.regionMinLevel === "function" ? opts.regionMinLevel : () => 1;
  const AW = opts.AwakeningSystem || null;
  const awCfg = opts.awakening || null;
  const T = Object.assign({}, DEFAULT_RIFT_TUNING, opts.tuning || {});
  const randomId = typeof opts.randomId === "function" ? opts.randomId : () => crypto.randomBytes(8).toString("hex");
  const randomSeed = typeof opts.randomSeed === "function" ? opts.randomSeed : () => crypto.randomBytes(4).readUInt32BE(0);
  const AR = opts.AbyssRelics || null;
  const random = typeof opts.random === "function" ? opts.random : () => crypto.randomBytes(4).readUInt32BE(0) / 4294967296;

  function srvOf(save) {
    if (!save._srv || typeof save._srv !== "object") save._srv = {};
    const r = save._srv.rift;
    if (!r || typeof r !== "object") save._srv.rift = { lastStartAt: 0, runs: 0, cleared: 0, active: null };
    return save._srv.rift;
  }

  /**
   * @returns {{ok:true, run:object} | {ok:false, status:number, error:string}}
   */
  function start(save, body, now = Date.now()) {
    if (!save || typeof save !== "object") return { ok: false, status: 400, error: "Sem save no servidor." };
    const cfg = RS.getConfig();
    const level = Math.max(1, Math.floor(num(save.level, 1)));
    if (level < cfg.spawn.minLevel) return { ok: false, status: 403, error: `A Torre exige nível ${cfg.spawn.minLevel}.` };
    const region = String((body && body.region) || "").slice(0, 48);
    const map = maps && maps.MAPS ? maps.MAPS[region] : null;
    if (!map || !RS.isHuntingRegion(map)) return { ok: false, status: 400, error: "Mapa inválido para a Torre." };
    const access = AW && typeof AW.getAccessLevel === "function" ? Math.max(level, Math.floor(num(AW.getAccessLevel(save, awCfg), level))) : level;
    if (region !== "sanctuary_athena" && regionMinLevel(region) > access) return { ok: false, status: 403, error: "Mapa acima do seu nível." };
    const srv = srvOf(save);
    const awLv = Math.max(0, Math.floor(num(save.awakening && save.awakening.level)));
    const cdMs = (RS.cooldownMinFor ? RS.cooldownMinFor(awLv) : cfg.spawn.cooldownMin) * 60000 * T.cooldownSlack;
    const last = num(srv.lastStartAt);
    if (last > 0 && now - last < cdMs) {
      const min = Math.ceil((cdMs - (now - last)) / 60000);
      return { ok: false, status: 429, error: `A Torre ainda está se recompondo (faltam ~${min} min).` };
    }
    const totals = RS.modifierTotals(body && body.mods);
    const run = {
      id: randomId(),
      seed: randomSeed(),
      region,
      level,
      mods: totals.ids,
      startedAt: now,
      left: RS.planCounts(totals),
      bossKilledAt: 0,
      done: false
    };
    srv.lastStartAt = now;
    srv.runs = num(srv.runs) + 1;
    srv.active = run;
    return { ok: true, run: { id: run.id, seed: run.seed, level: run.level, mods: run.mods, counts: Object.assign({}, run.left) } };
  }

  /**
   * Abate da Torre informado pelo navegador.
   * @returns {{mob:object, xpMult:number, dropMult:number} | {reject:string}}
   */
  function consumeKill(save, kill, at) {
    const srv = save && save._srv && save._srv.rift;
    const run = srv && srv.active;
    if (!run || run.id !== String(kill.rf || "")) return { reject: "Torre inexistente" };
    if (run.done) return { reject: "Torre encerrada" };
    if (String(kill.r || "") !== run.region) return { reject: "Torre de outro mapa" };
    if (at - num(run.startedAt) > T.maxRunSec * 1000) return { reject: "Torre expirada" };
    if (at < num(run.startedAt)) return { reject: "abate antes da Torre" };
    const kind = String(kill.rk || "normal");
    if (!RS.KINDS.includes(kind)) return { reject: "sombra/sem recompensa" };
    const cfg = RS.getConfig();
    if (kind === "boss" && at - num(run.startedAt) < num(cfg.boss.minRunSecBeforeBoss) * 1000 * T.bossTimeSlack) {
      return { reject: "chefe cedo demais" };
    }
    if (!run.left || num(run.left[kind]) <= 0) return { reject: "acima do plano da Torre" };
    run.left[kind] = num(run.left[kind]) - 1;
    if (kind === "boss") run.bossKilledAt = at;
    const totals = RS.modifierTotals(run.mods);
    const ref = RS.refMonster(run.level);
    const s = RS.mobStats(kind, cfg.waves.count, ref, totals);
    return {
      mob: { id: `rift_${kind}`, level: s.level, isBoss: s.isBoss, isMiniBoss: s.isMiniBoss, xpBase: s.xpBase, gold: s.gold, dropTableId: s.dropTableId },
      xpMult: 1 + totals.rewards.xpPct,
      dropMult: 1 + totals.rewards.lootPct
    };
  }

  function finish(save, body, now = Date.now()) {
    const srv = save && save._srv && save._srv.rift;
    const run = srv && srv.active;
    if (!run || run.id !== String((body && body.runId) || "")) return { ok: false, status: 404, error: "Torre não encontrada." };
    if (run.done) return { ok: true, cleared: run.bossKilledAt > 0, already: true, relic: run.relic ? { id: run.relic, repeat: true } : null, relics: relicsOf(save) };
    run.done = true;
    run.endedAt = now;
    const cleared = run.bossKilledAt > 0;
    let relic = null;
    let chance = 0;
    if (cleared) {
      srv.cleared = num(srv.cleared) + 1;
      if (AR) {
        const boss = RS.pickBoss(run.seed);
        const pts = num((RS.modifierTotals(run.mods || []).rewards || {}).relicPts);
        chance = AR.dropChance(pts);
        const id = boss ? AR.rollDrop(boss.id, pts, random) : null;
        if (!srv.relics || typeof srv.relics !== "object") srv.relics = { owned: {}, essence: 0 };
        if (id) {
          relic = AR.grant(srv.relics, id);
          srv.relics.drops = num(srv.relics.drops) + 1;
        }
        run.relic = relic ? relic.id : null;
        syncSaveRelics(save);
      }
    }
    return { ok: true, cleared, relic, chance, relics: relicsOf(save) };
  }

  /** Estado das Relíquias que o jogador vê (posse do servidor + a equipada no save). */
  function relicsOf(save) {
    if (!AR) return null;
    const srv = save && save._srv && save._srv.rift;
    return AR.publicState(srv && srv.relics, save && save.abyssRelics && save.abyssRelics.equipped);
  }

  function syncSaveRelics(save) {
    if (AR && save) save.abyssRelics = relicsOf(save);
  }

  function upgradeRelic(save, body) {
    if (!AR) return { ok: false, status: 501, error: "Relíquias indisponíveis." };
    const srv = save && save._srv && save._srv.rift;
    if (!srv || !srv.relics) return { ok: false, status: 404, error: "Você ainda não tem Relíquias." };
    const r = AR.upgrade(srv.relics, String((body && body.id) || ""));
    if (!r.ok) return r;
    syncSaveRelics(save);
    return { ok: true, id: r.id, level: r.level, relics: relicsOf(save) };
  }

  return { start, consumeKill, finish, upgradeRelic, relicsOf, tuning: T };
}

module.exports = { createRiftGuard, DEFAULT_RIFT_TUNING };
