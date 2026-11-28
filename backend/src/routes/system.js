"use strict";
/**
 * Versão da build e saúde do servidor.
 */
const { db, pgPool } = require("../storage");
const { BUILD_ID, SERVER_STARTED_AT, getVersionPayload } = require("../buildInfo");
const { sendJson } = require("../http");
const { WORLD, WorldInstancesModule, activePresence } = require("../state");

module.exports = [
  {
    method: "GET",
    path: "/api/version",
    async handler(req, res, reqUrl) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return sendJson(res, 200, getVersionPayload());
    }
  },
  {
    method: "GET",
    path: "/api/health",
    async handler(req, res, reqUrl) {
      return sendJson(res, 200, {
        ok: true,
        serverTime: Date.now(),
        version: BUILD_ID,
        startedAt: SERVER_STARTED_AT,
        database: pgPool ? "postgresql" : "json",
        worldReset: require("../worldReset").getLastReset(),
        onlineCount: Math.max(activePresence.size, WORLD.players.size),
        totalAccounts: Object.keys(db.users).length,
        instances: {
          channels: WorldInstancesModule.listChannels(),
          pve: WorldInstancesModule.PVE_CHANNELS.length,
          pvp: WorldInstancesModule.PVP_CHANNELS.length,
          players: WORLD.players.size
        }
      });
    }
  }
];
