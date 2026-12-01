"use strict";
/**
 * Ranking global e chat.
 */
const { db, persistDb, pgPersistChat } = require("../storage");
const { sendJson, readBody, checkIpRateLimit } = require("../http");
const { getAuthUser } = require("../auth");
const { ProezaSystem } = require("../game");
const { activePresence } = require("../state");
const { validateDisplayName } = require("../anticheat");
const { displayNameOf } = require("../players");
const { extractRankingMetrics, compareRows } = require("../world/ranking");

module.exports = [
  {
    method: "GET",
    path: "/api/leaderboard",
    async handler(req, res, reqUrl) {
      const catParam = String(reqUrl.searchParams.get("category") || "level").trim();
      const validCategories = {
        level: { key: "level", label: "Level", field: "level" },
        cosmo: { key: "cosmo", label: "Fluxo Cósmico", field: "cosmoLevel" },
        attackSpeed: { key: "attackSpeed", label: "Fôlego de Aço", field: "attackSpeedLevel" },
        melee: { key: "melee", label: "Pressão Ofensiva", field: "meleeLevel" },
        shielding: { key: "shielding", label: "Guarda Ativa", field: "shieldingLevel" },
        dodge: { key: "dodge", label: "Contra-ataque", field: "dodgeLevel" },
        pvp: { key: "pvp", label: "PvP (Abates)", field: "pvpKills" }
      };
      const catDef = validCategories[catParam] || validCategories.level;
      const limit = Math.max(5, Math.min(100, Number(reqUrl.searchParams.get("limit") || 50)));
      const authUser = getAuthUser(req);
      const onlineNames = new Set();
      for (const p of activePresence.values()) {
        if (p.account) onlineNames.add(String(p.account).toLowerCase());
        if (p.name) onlineNames.add(String(p.name).toLowerCase());
      }

      const list = Object.entries(db.saves).map(([u, entry]) => {
        const m = extractRankingMetrics(entry.saveData, { maxSkillLevel: (ProezaSystem && ProezaSystem.MAX_LEVEL) || 5 });
        const displayName = validateDisplayName(entry.saveData && entry.saveData.playerName) || u;
        return {
          account: u,
          name: displayName,
          saintId: m.saintId,
          level: m.level,
          stars: m.stars,
          prestige: m.prestige,
          cosmoLevel: m.cosmoLevel,
          attackSpeedLevel: m.attackSpeedLevel,
          meleeLevel: m.meleeLevel,
          shieldingLevel: m.shieldingLevel,
          dodgeLevel: m.dodgeLevel,
          value: m[catDef.field],
          online: onlineNames.has(u.toLowerCase()) || onlineNames.has(displayName.toLowerCase())
        };
      });

      list.sort(compareRows(catDef.field));

      let myRank = null;
      const ranked = list.map((row, idx) => {
        const out = Object.assign({ rank: idx + 1 }, row);
        if (authUser && row.account === authUser) myRank = out;
        return out;
      });

      return sendJson(res, 200, {
        category: catDef.key,
        categoryLabel: catDef.label,
        categories: Object.values(validCategories).map((c) => ({ key: c.key, label: c.label })),
        leaderboard: ranked.slice(0, limit).map((row) => Object.assign({}, row)),
        myRank: myRank ? Object.assign({}, myRank) : null,
        serverStats: {
          onlineCount: activePresence.size,
          totalAccounts: Object.keys(db.users).length,
          totalRanked: ranked.length
        }
      });
    }
  },
  {
    method: "GET",
    path: "/api/chat",
    async handler(req, res, reqUrl) {
      const channelParam = reqUrl.searchParams.get("channel");
      const validChannels = new Set(["general", "help", "trade"]);
      if (channelParam && validChannels.has(channelParam)) {
        const filtered = db.chat.filter((m) => (m.channel || "general") === channelParam);
        return sendJson(res, 200, { channel: channelParam, messages: filtered.slice(-30) });
      }
      return sendJson(res, 200, { channel: "all", messages: db.chat.slice(-40) });
    }
  },
  {
    method: "POST",
    path: "/api/chat",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "chat", 12, 30000)) {
        return sendJson(res, 429, { error: "Devagar no chat! Aguarde alguns segundos." });
      }
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Entre na sua conta para usar o chat." });
      const body = await readBody(req);
      // Nome vem da conta (nunca do corpo): ninguém fala como "[GM]" ou como outro jogador.
      const name = displayNameOf(authUser);
      const text = String(body.text || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 140);
      const rawCh = String(body.channel || "general");
      const channel = ["general", "help", "trade"].includes(rawCh) ? rawCh : "general";
      if (text) {
        const chatMsg = { name, text, channel, ts: Date.now() };
        db.chat.push(chatMsg);
        if (db.chat.length > 120) db.chat = db.chat.slice(-120);
        persistDb();
        pgPersistChat(chatMsg);
      }
      const filtered = db.chat.filter((m) => (m.channel || "general") === channel);
      return sendJson(res, 200, { channel, messages: filtered.slice(-30) });
    }
  }
];
