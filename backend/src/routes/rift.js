"use strict";
/**
 * Torre do Abismo: o servidor libera a execução (recarga, mapa, nível) e a
 * encerra. Os abates chegam por /api/kills com { rf, rk } (killLedger).
 */
const { db, persistDb } = require("../storage");
const { sendJson, readBody, checkIpRateLimit } = require("../http");
const { getAuthUser } = require("../auth");
const { saveLocks } = require("../state");
const { RIFT_GUARD } = require("../anticheat");

/** Executa em fila com os outros acessos ao save da mesma conta. */
async function withSaveLock(username, fn) {
  const previousTask = saveLocks.get(username) || Promise.resolve();
  const task = previousTask.catch(() => {}).then(fn);
  saveLocks.set(username, task);
  try {
    return await task;
  } finally {
    if (saveLocks.get(username) === task) saveLocks.delete(username);
  }
}

module.exports = [
  {
    method: "POST",
    path: "/api/rift/start",
    async handler(req, res) {
      if (!checkIpRateLimit(req, "rift", 20, 60000)) return sendJson(res, 429, { error: "Muitas tentativas." });
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const r = RIFT_GUARD.start(entry.saveData, body, Date.now());
        if (r.ok) persistDb();
        return r;
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, { ok: true, run: out.run });
    }
  },
  {
    method: "POST",
    path: "/api/rift/finish",
    async handler(req, res) {
      if (!checkIpRateLimit(req, "rift", 20, 60000)) return sendJson(res, 429, { error: "Muitas tentativas." });
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const r = RIFT_GUARD.finish(entry.saveData, body, Date.now());
        if (r.ok && !r.already) persistDb();
        return r;
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, { ok: true, cleared: out.cleared, relic: out.relic || null, chance: out.chance || 0, relics: out.relics || null });
    }
  },
  {
    method: "POST",
    path: "/api/rift/relic/upgrade",
    async handler(req, res) {
      if (!checkIpRateLimit(req, "rift", 20, 60000)) return sendJson(res, 429, { error: "Muitas tentativas." });
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const r = RIFT_GUARD.upgradeRelic(entry.saveData, body);
        if (r.ok) persistDb();
        return r;
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, { ok: true, id: out.id, level: out.level, relics: out.relics });
    }
  }
];
