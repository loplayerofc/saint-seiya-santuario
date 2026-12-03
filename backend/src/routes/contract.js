"use strict";
/**
 * Contrato do Dia (r8): GET estado (rola o dia se preciso), POST claim.
 * Progresso é somado APENAS por abates aceitos (routes/save.js → applyKills).
 * Recompensa creditada no livro-razão (mesma economia do /api/save).
 */
const { db, persistDb } = require("../storage");
const { sendJson, checkIpRateLimit } = require("../http");
const { getAuthUser } = require("../auth");
const { saveLocks } = require("../state");
const { CONTRACT_SYSTEM } = require("../contractState");
const { ProgressionSystem } = require("../game");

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

function publicState(c) {
  if (!c) return { available: false };
  return {
    available: true,
    key: c.key,
    name: c.name,
    desc: c.desc,
    target: c.target,
    progress: Math.min(c.progress, c.target),
    complete: c.progress >= c.target,
    claimed: Boolean(c.claimed),
    streakPeak: c.streakPeak,
    streakGoal: c.streakGoal
  };
}

module.exports = [
  {
    method: "GET",
    path: "/api/contract",
    async handler(req, res) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const c = CONTRACT_SYSTEM.stateOf(entry.saveData, Date.now());
        return { ok: true, state: publicState(c) };
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, out.state);
    }
  },
  {
    method: "POST",
    path: "/api/contract/claim",
    async handler(req, res) {
      if (!checkIpRateLimit(req, "contract", 10, 60000)) return sendJson(res, 429, { error: "Muitas tentativas." });
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const out = await withSaveLock(username, async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { ok: false, status: 400, error: "Sem save no servidor." };
        const sd = entry.saveData;
        const r = CONTRACT_SYSTEM.claim(sd, Date.now());
        if (!r.ok) return { ok: false, status: 400, error: r.error };
        // crédito no livro-razão (XP/ouro) — guardTrack autoriza o claim do cliente
        if (!sd._srv || typeof sd._srv !== "object") sd._srv = {};
        const { mergeLedger, emptyLedger } = require("../anticheat");
        const stored = sd._srv.ledger && typeof sd._srv.ledger === "object" ? sd._srv.ledger : null;
        sd._srv.ledger = mergeLedger(stored || emptyLedger(Date.now()), Object.assign(emptyLedger(Date.now()), { xp: r.reward.xp, gold: r.reward.gold }));
        persistDb();
        return { ok: true, reward: r.reward, contract: publicState(CONTRACT_SYSTEM.stateOf(sd, Date.now())) };
      });
      if (!out.ok) return sendJson(res, out.status || 400, { error: out.error });
      return sendJson(res, 200, { ok: true, reward: out.reward, contract: out.contract });
    }
  }
];
