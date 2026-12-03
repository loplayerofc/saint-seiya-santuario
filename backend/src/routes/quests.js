"use strict";
/**
 * Missões de Progressão — resgate SERVER-SIDE (autoridade do servidor).
 * O progresso da missão vive no save (sync normal); o resgate aplica as
 * recompensas aqui (ouro, cristais, XP/níveis, fragmentos, poções, materiais)
 * e avança a cadeia — o cliente só recebe o snapshot atualizado.
 * Missões `repeatable` (fim de jogo) voltam para si mesmas após o resgate.
 */
const { db, persistDb, pgPersistSave } = require("../storage");
const { sendJson, readBody } = require("../http");
const { getAuthUser } = require("../auth");
const { ProgressionSystem, CharacterManager, FragmentSystem, CraftManager, BROWSER_CFG } = require("../game");
const { activeCraftUsers } = require("../state");

const QUESTS = Array.isArray(BROWSER_CFG.quests) ? BROWSER_CFG.quests : [];

/**
 * Aplica o resgate da missão `quest` no saveData (mutando-o).
 * Espelha a matemática do cliente (ui.js renderQuests → claim):
 *  - dentro da faixa: concede até `grantLevels` níveis até maxRewardLevel+1;
 *  - fora da faixa: XP puro × XP_RATE_MULT;
 *  - ouro/cristais/fragmentos/poções/materiais sempre aplicados.
 * Retorna um resumo; lança erro (string) quando o resgate não é permitido.
 */
function computeQuestClaim(saveData, quest, opts = {}) {
  const PS = ProgressionSystem;
  const maxLv = PS && PS.getMaxLevel ? PS.getMaxLevel() : 600;
  const xpReq = (lv) => (PS && PS.getXpRequired ? Math.max(1, PS.getXpRequired(lv)) : 65);

  const questsState = saveData.quests && typeof saveData.quests === "object" ? saveData.quests : (saveData.quests = { activeId: null, progress: 0 });
  const progress = Math.max(0, Math.floor(Number(questsState.progress) || 0));
  if (progress < quest.targetCount) {
    throw `Missão ainda não está concluída (${Math.min(progress, quest.targetCount)}/${quest.targetCount}).`;
  }

  const curLv = Math.max(1, Math.min(maxLv, Math.floor(Number(saveData.level) || 1)));
  const maxRewardLv = Math.min(maxLv, Math.floor(Number(quest.maxRewardLevel || maxLv)));
  const grantLevels = Math.max(0, Math.floor(Number(quest.grantLevels || 0)));
  const inBand = curLv <= maxRewardLv;

  const rewards = {
    questId: quest.id,
    title: quest.title,
    gold: Math.max(0, Math.floor(Number(quest.rewardGold || 0))),
    shards: Math.max(0, Math.floor(Number(quest.rewardShards || 0))),
    levelsGranted: 0,
    xpGranted: 0,
    fragChar: null,
    fragQty: 0,
    potions: quest.rewardPotions || null,
    materials: quest.rewardMaterials || null,
    repeatable: Boolean(quest.repeatable)
  };

  // --- XP / níveis (mesma regra do cliente: banda → níveis; fora → XP × mult) ---
  if (inBand && curLv < maxLv && grantLevels > 0) {
    const capTargetLv = Math.min(maxLv, maxRewardLv + 1);
    rewards.levelsGranted = Math.min(grantLevels, Math.max(1, capTargetLv - curLv));
    const newLv = Math.min(maxLv, curLv + rewards.levelsGranted);
    saveData.level = newLv;
    saveData.xp = 0;
    saveData.xpToNext = newLv >= maxLv ? 0 : xpReq(newLv);
    // progressão compartilhada: espelha no slot do personagem ativo
    if (saveData.characters && saveData.characters[saveData.saintId]) {
      const slot = saveData.characters[saveData.saintId];
      slot.level = newLv;
      slot.xp = saveData.xp;
      slot.xpToNext = saveData.xpToNext;
    }
  } else {
    const xpMult = Number(BROWSER_CFG.xpRateMult || 1);
    let left = Math.max(0, Math.round(Number(quest.rewardXp || 0) * xpMult));
    rewards.xpGranted = left;
    let L = curLv;
    let x = Math.max(0, Math.floor(Number(saveData.xp) || 0));
    while (L < maxLv && left > 0) {
      const need = Math.max(1, xpReq(L) - x);
      if (left < need) { x += left; left = 0; break; }
      left -= need;
      L += 1;
      x = 0;
    }
    if (L >= maxLv) { x = 0; }
    saveData.level = L;
    saveData.xp = x;
    saveData.xpToNext = L >= maxLv ? 0 : xpReq(L);
    if (saveData.characters && saveData.characters[saveData.saintId]) {
      const slot = saveData.characters[saveData.saintId];
      slot.level = L;
      slot.xp = x;
      slot.xpToNext = saveData.xpToNext;
    }
  }

  // --- Ouro e cristais ---
  saveData.gold = Math.max(0, Math.floor(Number(saveData.gold) || 0)) + rewards.gold;
  saveData.shards = Math.max(0, Math.floor(Number(saveData.shards) || 0)) + rewards.shards;

  // --- Fragmentos de Cavaleiro ---
  if (quest.rewardFragQty && FragmentSystem && typeof FragmentSystem.addFragments === "function") {
    const cid = quest.rewardFragChar === "active" ? (saveData.saintId || "pegasus") : quest.rewardFragChar;
    const chDef = CharacterManager && CharacterManager.getCharacterDef ? CharacterManager.getCharacterDef(cid) : null;
    if (chDef && chDef.fragmentId) {
      FragmentSystem.addFragments(saveData, chDef.fragmentId, Math.max(1, Math.floor(Number(quest.rewardFragQty))));
      rewards.fragChar = cid;
      rewards.fragQty = Math.floor(Number(quest.rewardFragQty));
    }
  }

  // --- Poções ---
  if (quest.rewardPotions && typeof quest.rewardPotions === "object") {
    if (!saveData.consumables || typeof saveData.consumables !== "object") saveData.consumables = {};
    for (const [potId, qty] of Object.entries(quest.rewardPotions)) {
      saveData.consumables[potId] = Math.max(0, Math.floor(Number(saveData.consumables[potId]) || 0)) + Math.max(0, Math.floor(Number(qty) || 0));
    }
  }

  // --- Materiais de forja ---
  if (quest.rewardMaterials && typeof quest.rewardMaterials === "object" && CraftManager && typeof CraftManager.addMaterial === "function") {
    for (const [matId, qty] of Object.entries(quest.rewardMaterials)) {
      CraftManager.addMaterial(saveData, matId, Math.max(1, Math.floor(Number(qty) || 1)));
    }
  }

  // --- Avanço da cadeia ---
  if (!Array.isArray(questsState.completed)) questsState.completed = [];
  if (!questsState.completed.includes(quest.id)) questsState.completed.push(quest.id);
  const idx = QUESTS.findIndex((q) => q.id === quest.id);
  // Fora da cadeia (ex.: resgates especiais): a história continua de onde estava.
  const nextQ = quest.repeatable ? quest : (idx >= 0 ? QUESTS[(idx + 1) % QUESTS.length] : QUESTS.find((q) => q.id === questsState.activeId) || null);
  questsState.activeId = nextQ ? nextQ.id : null;
  questsState.progress = 0;
  // Missão escalável (r8): o alvo da PRÓXIMA missão é congelado pelo nível
  // atual (cliente e servidor usam este número do save).
  if (nextQ) {
    const scaled = BROWSER_CFG.questScaledTarget ? BROWSER_CFG.questScaledTarget(nextQ, Math.floor(Number(saveData.level) || 1)) : nextQ.targetCount;
    questsState.scaledTarget = scaled !== nextQ.targetCount ? scaled : undefined;
    if (questsState.scaledTarget === undefined) delete questsState.scaledTarget;
  } else {
    delete questsState.scaledTarget;
  }
  questsState.claims = Math.max(0, Math.floor(Number(questsState.claims) || 0)) + 1;
  questsState.lastClaimedAt = Date.now();

  return rewards;
}

const ROUTES = [
  {
    method: "POST",
    path: "/api/quests/claim",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Autenticação necessária." });
      if (activeCraftUsers.has(username)) return sendJson(res, 429, { error: "Operação em andamento." });
      activeCraftUsers.add(username);
      try {
        let _claimBody = {};
        try { _claimBody = await readBody(req) || {}; } catch (_) { _claimBody = {}; }
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const saveData = entry.saveData;

        const questsState = saveData.quests && typeof saveData.quests === "object" ? saveData.quests : {};
        // Missão ativa; se o id salvo for inválido (cadeia antiga/apagada),
        // cai para a primeira NÃO concluída — nunca re-concede missão já feita.
        const completed = Array.isArray(questsState.completed) ? questsState.completed : [];
        const activeQ = QUESTS.find((q) => q.id === questsState.activeId) ||
          QUESTS.find((q) => !completed.includes(q.id)) ||
          QUESTS.find((q) => q.repeatable) ||
          QUESTS[0];
        if (!activeQ) return sendJson(res, 400, { ok: false, error: "Nenhuma missão disponível." });
        if (Number(saveData.level || 1) < Number(activeQ.minLevel || 1)) {
          return sendJson(res, 400, { ok: false, error: `Requer Nv.${activeQ.minLevel} para esta missão.` });
        }

        let rewards;
        try {
          rewards = computeQuestClaim(saveData, activeQ);
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: String(err) });
        }

        entry.serverTime = Date.now();
        if (typeof _claimBody.sessionId === "string" && _claimBody.sessionId.length > 0 && _claimBody.sessionId.length <= 64) {
          entry.saveAuthor = _claimBody.sessionId;
        }
        await pgPersistSave(username, entry);
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          rewards,
          save: {
            gold: saveData.gold,
            shards: saveData.shards,
            level: saveData.level,
            xp: saveData.xp,
            xpToNext: saveData.xpToNext,
            quests: saveData.quests,
            consumables: saveData.consumables || {},
            materials: saveData.materials || {},
            fragments: saveData.fragments || {},
            characters: saveData.characters || {}
          },
          serverTime: entry.serverTime
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  }
];

module.exports = ROUTES;
module.exports.computeQuestClaim = computeQuestClaim;
