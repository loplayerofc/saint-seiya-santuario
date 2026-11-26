"use strict";
/**
 * Forja/oficina do Mu (forjar, raridade, aprimorar, transmutar) e talentos.
 */
const { db, persistDb, pgPersistSave } = require("../storage");
const { sendJson, readBody } = require("../http");
const { getAuthUser } = require("../auth");
const { CraftManager, CharacterManager, TalentSystem } = require("../game");
const { activeCraftUsers } = require("../state");

module.exports = [
  {
    method: "POST",
    path: "/api/craft/forge",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Forja já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });

        const body = await readBody(req);
        const setId = String(body.setId || "");
        const slotKey = String(body.slotKey || "");
        const mode = body.mode === "full_set" ? "full_set" : "piece";
        const qty = Math.max(1, Math.min(24, Number(body.qty || 1)));
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);

        const opts = {
          nearMu: Boolean(body.nearMu),
          playerLevel: Number(saveData.level || 1)
        };
        const result = mode === "full_set"
          ? CraftManager.craftFullSet(saveData, setId, opts)
          : CraftManager.craftItem(saveData, setId, slotKey, qty, opts);

        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          items: result.items,
          hasHighlight: Boolean(result.hasHighlight),
          consumedGold: result.consumedGold,
          consumedMaterials: result.consumedMaterials,
          goldRemaining: saveData.gold,
          materials: saveData.materials,
          inventory: saveData.inventory,
          equipment: saveData.equipment,
          craftStats: saveData.craftStats
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  },
  {
    method: "POST",
    path: "/api/craft/upgrade-rarity",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Operação de oficina já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const body = await readBody(req);
        const itemId = String(body.itemId || "");
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);
        const result = CraftManager.upgradeItemRarity(saveData, itemId);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          item: result.item,
          location: result.location,
          prevRarity: result.prevRarity,
          newRarity: result.newRarity,
          goldSpent: result.goldSpent,
          goldRemaining: saveData.gold,
          craftStats: saveData.craftStats
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  },
  {
    method: "POST",
    path: "/api/craft/enhance",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Operação de oficina já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const body = await readBody(req);
        const itemId = String(body.itemId || "");
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);
        const result = CraftManager.enhanceItem(saveData, itemId);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          item: result.item,
          location: result.location,
          prevLevel: result.prevLevel,
          newLevel: result.newLevel,
          goldSpent: result.goldSpent,
          goldRemaining: saveData.gold,
          craftStats: saveData.craftStats
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  },
  {
    method: "POST",
    path: "/api/craft/transmute",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Operação de oficina já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const body = await readBody(req);
        const setId = String(body.setId || "");
        const fromTier = Number(body.fromTier || 0);
        const count = Math.max(1, Math.min(100, Math.floor(Number(body.count || 1))));
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);
        const result = CraftManager.transmuteMaterial(saveData, setId, fromTier, count);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          setId: result.setId,
          fromMatId: result.fromMatId,
          toMatId: result.toMatId,
          fromMatName: result.fromMatName,
          toMatName: result.toMatName,
          consumedCount: result.consumedCount,
          gainedCount: result.gainedCount,
          goldSpent: result.goldSpent,
          goldRemaining: saveData.gold,
          materials: saveData.materials
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  },
  {
    method: "POST",
    path: "/api/talents/confirm",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Autenticação necessária." });
      if (activeCraftUsers.has(username)) return sendJson(res, 429, { error: "Operação em andamento." });
      activeCraftUsers.add(username);
      try {
        const body = await readBody(req);
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const saveData = entry.saveData;
        CharacterManager.ensureState(saveData);
        TalentSystem.ensureState(saveData, { CharacterManager });
        const charId = String(body.charId || saveData.saintId || "pegasus");
        const result = TalentSystem.confirmAllocations(
          saveData,
          charId,
          body.draftAdditions || {},
          undefined,
          { CharacterManager }
        );
        if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
        entry.serverTime = Date.now();
        await pgPersistSave(username, entry);
        persistDb();
        return sendJson(res, 200, Object.assign({ serverTime: entry.serverTime }, result));
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  },
  {
    method: "POST",
    path: "/api/talents/reset",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Autenticação necessária." });
      if (activeCraftUsers.has(username)) return sendJson(res, 429, { error: "Operação em andamento." });
      activeCraftUsers.add(username);
      try {
        const body = await readBody(req);
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const saveData = entry.saveData;
        CharacterManager.ensureState(saveData);
        TalentSystem.ensureState(saveData, { CharacterManager });
        const charId = String(body.charId || saveData.saintId || "pegasus");
        const result = TalentSystem.resetCharacterTree(
          saveData,
          charId,
          undefined,
          { CharacterManager }
        );
        if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
        entry.serverTime = Date.now();
        await pgPersistSave(username, entry);
        persistDb();
        return sendJson(res, 200, Object.assign({ serverTime: entry.serverTime }, result));
      } finally {
        activeCraftUsers.delete(username);
      }
    }
  }
];
