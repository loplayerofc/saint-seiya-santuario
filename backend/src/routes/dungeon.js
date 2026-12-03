"use strict";
/**
 * Masmorras (r8): GET estado/lista, POST start, POST finish.
 * Mesmo padrão da Torre (withSaveLock + guardas no anticheat).
 * O bônus de conclusão é creditado no LIVRO-RAZÃO (XP/ouro) — a mesma
 * economia validada do /api/save autoriza o claim do cliente.
 */
const { db, persistDb } = require("../storage");
const { sendJson, readBody, checkIpRateLimit } = require("../http");
const { getAuthUser } = require("../auth");
const { saveLocks } = require("../state");
const { DUNGEON_GUARD, mergeLedger, emptyLedger } = require("../anticheat");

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

function ledgerCredit(saveData, xp, gold, now) {
  if (!saveData._srv || typeof saveData._srv !== "object") saveData._srv = {};
  const stored = saveData._srv.ledger && typeof saveData._srv.ledger === "object" ? saveData._srv.ledger : null;
  saveData._srv.ledger = mergeLedger(stored || emptyLedger(now), Object.assign(emptyLedger(now), { xp: Math.max(0, Math.floor(xp)), gold: Math.max(0, Math.floor(gold)) }));
}

module.exports = [
  {
    method: "GET",
    path: "/api/dungeon",
    async handler(req, res) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        return { ok: true, state: DUNGEON_GUARD.publicState(entry.saveData, Date.now()) };
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, out.state);
    }
  },
  {
    method: "POST",
    path: "/api/dungeon/start",
    async handler(req, res) {
      if (!checkIpRateLimit(req, "dungeon", 15, 60000)) return sendJson(res, 429, { error: "Muitas tentativas." });
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const r = DUNGEON_GUARD.start(entry.saveData, body, Date.now());
        if (r.ok) persistDb();
        return r;
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, { ok: true, run: out.run });
    }
  },
  {
    method: "POST",
    path: "/api/dungeon/finish",
    async handler(req, res) {
      if (!checkIpRateLimit(req, "dungeon", 15, 60000)) return sendJson(res, 429, { error: "Muitas tentativas." });
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const r = DUNGEON_GUARD.finish(entry.saveData, body, Date.now());
        if (r.ok && r.cleared) {
          // bônus de conclusão: XP/ouro entram no livro-razão (nível/ouro do
          // cliente são autorizados pelo guardTrack na próxima sincronização)
          ledgerCredit(entry.saveData, r.reward.xp, r.reward.gold, Date.now());
          persistDb();
        }
        return r;
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      if (!out.cleared) return sendJson(res, 200, { ok: true, cleared: false, abandoned: true, remaining: out.remaining });
      return sendJson(res, 200, { ok: true, cleared: true, reward: out.reward, dungeon: out.dungeon });
    }
  }
];
