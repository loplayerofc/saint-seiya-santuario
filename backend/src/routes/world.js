"use strict";
/**
 * Presença online e mundo compartilhado (canais PvE/PvP, ataques e magias).
 */
const { db, persistDb } = require("../storage");
const { sendJson, readBody, checkIpRateLimit, getClientIp } = require("../http");
const { getAuthUser } = require("../auth");
const { WORLD, WorldInstancesModule, activePresence, lastIpByAccount } = require("../state");
const { getCombatCaps, PVP_GUARD } = require("../anticheat");
const { StatPipeline } = require("../game");
const { worldPayload, displayNameOf } = require("../players");

module.exports = [
  {
    method: "POST",
    path: "/api/presence",
    async handler(req, res, reqUrl) {
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) {
        // Visitante só vê quem está online; não aparece na lista nem no mundo.
        return sendJson(res, 200, {
          players: Array.from(activePresence.values()),
          channels: WorldInstancesModule.listChannels()
        });
      }
      const account = authUser;
      lastIpByAccount.set(account, { ip: getClientIp(req), at: Date.now() });
      const name = displayNameOf(authUser);
      const wp = worldPayload(authUser, body);
      activePresence.set(account.toLowerCase() + "|" + name.toLowerCase(), {
        name,
        account,
        saintId: wp.saintId,
        level: wp.level,
        mapId: String(body.mapId || body.regionId || "sanctuary_athena").slice(0, 48),
        channel: WorldInstancesModule.toChannelId(body.channel),
        channelType: WorldInstancesModule.getChannelDef(body.channel).type,
        x: Number(body.x || 0),
        y: Number(body.y || 0),
        seenAt: Date.now()
      });
      WORLD.sync(wp);
      const cutoff = Date.now() - 45000;
      for (const [k, v] of activePresence.entries()) {
        if (v.seenAt < cutoff) activePresence.delete(k);
      }
      return sendJson(res, 200, {
        players: Array.from(activePresence.values()),
        channels: WorldInstancesModule.listChannels()
      });
    }
  },
  // ===== Mundo compartilhado: instâncias/canais por mapa =====
  {
    method: "POST",
    path: "/api/world/sync",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "world-sync", 600, 10000)) {
        return sendJson(res, 429, { error: "Sincronização de mundo muito rápida." });
      }
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      lastIpByAccount.set(authUser, { ip: getClientIp(req), at: Date.now() });
      const result = WORLD.sync(worldPayload(authUser, body));
      if (result && result.full) {
        return sendJson(res, 409, result);
      }
      return sendJson(res, 200, result);
    }
  },
  {
    method: "POST",
    path: "/api/world/attack",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "world-attack", 120, 10000)) {
        return sendJson(res, 429, { error: "Ataques muito rápidos." });
      }
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      const account = authUser;
      // Dano limitado pelo que o personagem consegue causar segundo o servidor.
      const caps = getCombatCaps(account);
      const victimPeer = WORLD.players.get(String(body.targetKey || "").toLowerCase()) || null;
      // Etapa 5 (PvP): multiplicador, mitigação pela DEF/redução do alvo (calculadas
      // no servidor, com teto) e teto por golpe em % do HP máximo do alvo.
      const victimCaps = victimPeer && victimPeer.account ? getCombatCaps(victimPeer.account) : null;
      const pvpHit = StatPipeline.resolvePvpHit({
        rawDamage: Math.min(caps.maxHit, Math.max(1, Number(body.damage) || 1)),
        attackerAtk: caps.pvpAtk,
        defenderDef: victimCaps ? victimCaps.pvpDef : 0,
        defenderDr: victimCaps ? victimCaps.pvpDr : 0,
        // HP informado pelo alvo, mas nunca abaixo do calculado no servidor (alvo não
        // pode "encolher" o HP para receber golpes menores) nem acima do teto anti-cheat.
        targetMaxHp: victimCaps
          ? Math.min(Number(victimCaps.maxHp) || Infinity, Math.max(Number(victimCaps.pvpMaxHp) || 1, Number(victimPeer && victimPeer.maxHp) || 0))
          : (Number(victimPeer && victimPeer.maxHp) || 1)
      });
      const result = WORLD.attackPeer({
        attackerAccount: account,
        targetKey: body.targetKey,
        rawDamage: pvpHit.damage,
        isSkill: Boolean(body.isSkill),
        skillName: body.skillName || ""
      });
      if (!result.ok) {
        return sendJson(res, result.throttled ? 429 : 400, result);
      }
      if (result.killed) {
        // Abates de PvP (ranking) são contados só aqui, nunca pelo save do navegador,
        // e só quando não parecem farm de conta alternativa (anticheat/pvpGuard.js).
        const victim = victimPeer && victimPeer.account;
        const verdict = PVP_GUARD.check({
          attacker: account,
          victim,
          attackerLevel: caps.level,
          victimLevel: victim ? getCombatCaps(victim).level : 1,
          attackerIp: getClientIp(req),
          victimIp: victim && lastIpByAccount.get(victim) ? lastIpByAccount.get(victim).ip : null
        });
        result.counted = verdict.counted;
        if (!verdict.counted) {
          result.countReason = verdict.reason;
          console.warn(`[AntiCheat] PvP: abate de ${account} sobre ${victim || "?"} não contou (${verdict.reason})`);
        }
        const entry = db.saves[account];
        if (verdict.counted && entry && entry.saveData) {
          const srv = entry.saveData._srv && typeof entry.saveData._srv === "object" ? entry.saveData._srv : (entry.saveData._srv = {});
          srv.pvpKills = Math.max(0, Math.floor(Number(srv.pvpKills ?? entry.saveData.pvpKills) || 0)) + 1;
          entry.saveData.pvpKills = srv.pvpKills;
          persistDb();
        }
      }
      return sendJson(res, 200, result);
    }
  },
  {
    method: "POST",
    path: "/api/world/cast",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "world-cast", 120, 10000)) {
        return sendJson(res, 200, { ok: true, throttled: true });
      }
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      const account = authUser;
      const result = WORLD.recordCast({
        account,
        fxSheet: body.fxSheet,
        fxRow: body.fxRow,
        color: body.color,
        x: body.x,
        y: body.y,
        tx: body.tx,
        ty: body.ty
      });
      return sendJson(res, 200, result);
    }
  },
  {
    method: "GET",
    path: "/api/world/channels",
    async handler(req, res, reqUrl) {
      const mapId = String(reqUrl.searchParams.get("mapId") || reqUrl.searchParams.get("regionId") || "sanctuary_athena").slice(0, 48);
      const entry = WORLD.players.get(
        WorldInstancesModule.WorldInstances.keyOf(
          String(reqUrl.searchParams.get("account") || ""),
          String(reqUrl.searchParams.get("name") || "")
        )
      );
      let current = null;
      if (entry) current = entry.channel;
      if (!current) {
        // Sem identificação explícita: devolve apenas a população das instâncias.
        WORLD.prune(true);
      }
      return sendJson(res, 200, {
        mapId,
        current,
        channels: WORLD.summary(mapId),
        total: WorldInstancesModule.listChannels().length,
        pve: WorldInstancesModule.PVE_CHANNELS.length,
        pvp: WorldInstancesModule.PVP_CHANNELS.length
      });
    }
  },
  {
    method: "POST",
    path: "/api/world/leave",
    async handler(req, res, reqUrl) {
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      WORLD.remove(authUser);
      return sendJson(res, 200, { ok: true, online: WORLD.players.size });
    }
  }
];
