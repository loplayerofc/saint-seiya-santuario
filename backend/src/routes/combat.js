"use strict";
/**
 * Bot, combate (cadência/cooldowns validados no servidor) e personagens
 * (validação de fragmento, desbloqueio e evolução de estrelas).
 */
const { db, persistDb } = require("../storage");
const { sendJson, readBody } = require("../http");
const { getAuthUser } = require("../auth");
const { COMBAT_DATA, MONSTERS_DATA, CHARS_DATA, SKILLS_DATA, STARS_DATA, BalanceSystem } = require("../game");
const { botActionRateLog, fragDropRateLog, combatRateLog } = require("../state");
const { isPlausibleFragmentDrop } = require("../anticheat");

module.exports = [
  {
    method: "POST",
    path: "/api/bot/action",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const actionType = String(body.actionType || "");
      const now = Date.now();
      let rec = botActionRateLog.get(username);
      if (!rec) {
        rec = { lastActionAt: 0, cooldowns: {} };
        botActionRateLog.set(username, rec);
      }
      // Limite global mínimo entre ações automatizadas (120ms)
      if (now - rec.lastActionAt < 120) {
        return sendJson(res, 429, { error: "Limite de taxa excedido para ações do bot." });
      }
      const minCooldowns = {
        attack: 360,
        skill: Math.max(900, Number(body.cooldown || 1.8) * 800),
        potion: Math.max(900, Number(body.cooldown || 1) * 900)
      };
      const key = actionType === "skill" ? `skill_${body.slot}` : (actionType === "potion" ? `pot_${body.itemId}` : actionType);
      const readyAt = rec.cooldowns[key] || 0;
      if (now < readyAt) {
        return sendJson(res, 429, { error: "Cooldown da ação ainda ativo no servidor." });
      }
      rec.lastActionAt = now;
      rec.cooldowns[key] = now + (minCooldowns[actionType] || 300);
      return sendJson(res, 200, { ok: true, serverTime: now });
    }
  },
  {
    method: "POST",
    path: "/api/combat/hit",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "pegasus");
      const stance = String(body.stance || "balanced");
      if (!["full_attack", "balanced", "defensive"].includes(stance)) {
        return sendJson(res, 400, { error: "Postura de combate inválida." });
      }
      const intervalSec = Number((COMBAT_DATA.attackIntervalByCharacter || {})[charId] || COMBAT_DATA.defaultAttackIntervalSec || 1.95);
      const minIntervalMs = Math.max(750, Math.round(intervalSec * 800));
      const now = Date.now();
      let rec = combatRateLog.get(username);
      if (!rec) {
        rec = { lastAttackAt: 0, skillReadyAt: {}, groupReadyAt: {} };
        combatRateLog.set(username, rec);
      }
      if (now - rec.lastAttackAt < minIntervalMs) {
        return sendJson(res, 429, { error: "Intervalo de ataque abaixo do permitido pelo servidor.", retryInMs: minIntervalMs - (now - rec.lastAttackAt) });
      }
      rec.lastAttackAt = now;
      const stanceDef = (COMBAT_DATA.stances && COMBAT_DATA.stances[stance]) || { dmgMult: 1.0 };
      const mobDef = (MONSTERS_DATA.monsters || []).find((m) => m.id === body.monsterId) || { def: Number(body.defenderDef || 0) };
      const playerAtk = Math.max(1, Number(body.attackerAtk || body.damage || 18));
      const roll = BalanceSystem.computeDamage({
        attackerAtk: playerAtk,
        defenderDef: Number(mobDef.def || 0),
        stanceMult: Number(stanceDef.dmgMult || 1.0),
        isCrit: Boolean(body.isCrit)
      });
      return sendJson(res, 200, {
        ok: true,
        acceptedDamage: roll.damage,
        authoritativeDamage: roll.damage,
        breakdown: roll,
        stance,
        serverTime: now
      });
    }
  },
  {
    method: "POST",
    path: "/api/combat/defend",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const mob = (MONSTERS_DATA.monsters || []).find((m) => m.id === body.monsterId);
      const regionId = String(body.regionId || (mob && mob.regionId) || "sanctuary_athena");
      const mobAtk = mob ? Number(mob.atk) : Math.max(1, Number(body.monsterAtk || 10));
      const playerLv = Math.max(1, Number(body.playerLevel || 1));
      const playerDef = Math.max(0, Number(body.playerDef || 8));
      const playerMaxHp = Math.max(1, Number(body.playerMaxHp || 250));
      const isBoss = mob ? Boolean(mob.isBoss) : Boolean(body.isBoss);
      const maxHitPctHp = BalanceSystem.getMaxHitPctForContext(playerLv, { isBoss, regionId });
      const roll = BalanceSystem.computeDamage({
        attackerAtk: mobAtk,
        defenderDef: playerDef,
        mitigation: Number(body.mitigation || 0),
        targetMaxHp: playerMaxHp,
        maxHitPctHp
      });
      const invuln = BalanceSystem.isHeavyHitForInvuln(roll.damage, playerMaxHp);
      return sendJson(res, 200, {
        ok: true,
        authoritativeDamage: roll.damage,
        maxHitPctHp,
        invulnerability: invuln,
        breakdown: roll,
        serverTime: Date.now()
      });
    }
  },
  {
    method: "POST",
    path: "/api/combat/skill",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "pegasus");
      const slot = Math.floor(Number(body.slot || 0));
      const charDef = (CHARS_DATA.characters || []).find((c) => c.id === charId);
      if (!charDef || !Array.isArray(charDef.skills) || !charDef.skills[slot]) {
        return sendJson(res, 400, { error: "Skill ou personagem inválido." });
      }
      const baseSk = charDef.skills[slot];
      const slotDef = (SKILLS_DATA.slotDefaults || [])[slot] || {};
      const meta = ((SKILLS_DATA.characterSkillMeta || {})[charId] || {})[String(slot)] || {};
      const groupId = String(meta.group || slotDef.group || "attack");
      const cdSec = Number(baseSk.cooldown || 3);
      const groupCdSec = Number(((SKILLS_DATA.groups || {})[groupId] || {}).cooldownSec || 1.8);
      const now = Date.now();
      let rec = combatRateLog.get(username);
      if (!rec) {
        rec = { lastAttackAt: 0, skillReadyAt: {}, groupReadyAt: {} };
        combatRateLog.set(username, rec);
      }
      const slotReady = rec.skillReadyAt[slot] || 0;
      const groupReady = rec.groupReadyAt[groupId] || 0;
      if (now < slotReady || now < groupReady) {
        return sendJson(res, 429, {
          error: "Cooldown individual ou de grupo ainda ativo.",
          retryInMs: Math.max(slotReady - now, groupReady - now)
        });
      }
      rec.skillReadyAt[slot] = now + Math.round(cdSec * 850);
      rec.groupReadyAt[groupId] = now + Math.round(groupCdSec * 850);
      return sendJson(res, 200, {
        ok: true,
        slot,
        group: groupId,
        serverTime: now
      });
    }
  },
  {
    method: "POST",
    path: "/api/characters/drop-validate",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const fragmentId = String(body.fragmentId || "");
      const qty = Math.max(1, Math.min(10, Math.floor(Number(body.qty || 1))));
      const charDef = (CHARS_DATA.characters || []).find((c) => c.fragmentId === fragmentId);
      if (!charDef) return sendJson(res, 400, { error: "Fragmento inválido." });

      const now = Date.now();
      let rec = fragDropRateLog.get(username);
      if (!rec) {
        rec = { lastDropAt: 0, byFrag: {} };
        fragDropRateLog.set(username, rec);
      }
      const lastFragAt = (rec.byFrag && rec.byFrag[fragmentId]) || 0;
      if (now - lastFragAt < 400) {
        return sendJson(res, 429, { error: "Taxa de drops de fragmento muito alta." });
      }
      rec.lastDropAt = now;
      if (!rec.byFrag) rec.byFrag = {};
      rec.byFrag[fragmentId] = now;

      // Antes esta rota SOMAVA fragmentos no save sem nenhum abate (fragmento
      // infinito). Agora ela só confere se o drop é coerente; a quantidade real
      // entra pelo save, limitada pela guarda (backend/src/anticheat/saveGuard.js).
      const valid = isPlausibleFragmentDrop(fragmentId, body.monsterId, body.regionId);
      const entry = db.saves[username];
      const count = entry && entry.saveData && entry.saveData.fragments ? Number(entry.saveData.fragments[fragmentId]) || 0 : 0;
      return sendJson(res, 200, { ok: valid, valid, fragmentId, count });
    }
  },
  {
    method: "POST",
    path: "/api/characters/unlock",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "");
      const charDef = (CHARS_DATA.characters || []).find((c) => c.id === charId);
      if (!charDef) return sendJson(res, 400, { error: "Personagem inexistente." });

      const entry = db.saves[username];
      if (!entry || !entry.saveData) return sendJson(res, 400, { error: "Save não encontrado." });
      const saveData = entry.saveData;
      if (!saveData.characters) saveData.characters = {};
      if (!saveData.fragments) saveData.fragments = {};
      if (saveData.characters[charId]?.unlocked) {
        return sendJson(res, 400, { error: "Personagem já desbloqueado." });
      }
      const cost = Number(charDef.unlockFragments || STARS_DATA.unlockFragments || 50);
      const goldCost = Number(charDef.unlockGoldCost || STARS_DATA.unlockGoldCost || 15000);
      const have = Number(saveData.fragments[charDef.fragmentId] || 0);
      const haveGold = Math.max(0, Number(saveData.gold || 0));
      if (have < cost) {
        return sendJson(res, 400, { error: `Fragmentos insuficientes (${have}/${cost}).` });
      }
      if (haveGold < goldCost) {
        return sendJson(res, 400, { error: `Moedas insuficientes (${haveGold}/${goldCost}).` });
      }
      saveData.fragments[charDef.fragmentId] = have - cost;
      saveData.gold = haveGold - goldCost;
      saveData.characters[charId] = Object.assign({}, saveData.characters[charId], { unlocked: true, stars: 1 });
      entry.updatedAt = Date.now();
      persistDb();
      return sendJson(res, 200, {
        ok: true,
        charId,
        stars: 1,
        goldSpent: goldCost,
        remainingGold: saveData.gold,
        remainingFragments: saveData.fragments[charDef.fragmentId]
      });
    }
  },
  {
    method: "POST",
    path: "/api/characters/evolve",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "");
      const charDef = (CHARS_DATA.characters || []).find((c) => c.id === charId);
      if (!charDef) return sendJson(res, 400, { error: "Personagem inexistente." });

      const entry = db.saves[username];
      if (!entry || !entry.saveData) return sendJson(res, 400, { error: "Save não encontrado." });
      const saveData = entry.saveData;
      if (!saveData.characters) saveData.characters = {};
      if (!saveData.fragments) saveData.fragments = {};
      const cState = saveData.characters[charId] || { unlocked: Boolean(charDef.unlockedByDefault), stars: charDef.unlockedByDefault ? 1 : 0 };
      if (!cState.unlocked) return sendJson(res, 400, { error: "Personagem bloqueado." });

      const curStars = Math.max(1, Number(cState.stars || 1));
      const maxStars = Number(STARS_DATA.maxStars || 21);
      if (curStars >= maxStars) return sendJson(res, 400, { error: "Estrela máxima alcançada." });
      const cost = Number((STARS_DATA.starCosts || {})[String(curStars + 1)] || 0);
      const goldCost = Number((STARS_DATA.starGoldCosts || {})[String(curStars + 1)] || 5000);
      if (cost <= 0) return sendJson(res, 400, { error: "Custo de evolução inválido." });

      const have = Number(saveData.fragments[charDef.fragmentId] || 0);
      const haveGold = Math.max(0, Number(saveData.gold || 0));
      if (have < cost) {
        return sendJson(res, 400, { error: `Fragmentos insuficientes (${have}/${cost}).` });
      }
      if (haveGold < goldCost) {
        return sendJson(res, 400, { error: `Moedas insuficientes (${haveGold}/${goldCost}).` });
      }
      saveData.fragments[charDef.fragmentId] = have - cost;
      saveData.gold = haveGold - goldCost;
      cState.stars = curStars + 1;
      saveData.characters[charId] = cState;
      if (saveData.saintId === charId) saveData.stars = cState.stars;
      entry.updatedAt = Date.now();
      persistDb();
      return sendJson(res, 200, {
        ok: true,
        charId,
        newStars: cState.stars,
        goldSpent: goldCost,
        remainingGold: saveData.gold,
        remainingFragments: saveData.fragments[charDef.fragmentId]
      });
    }
  }
];
