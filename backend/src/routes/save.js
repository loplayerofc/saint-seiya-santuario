"use strict";
/**
 * Save da conta (com a guarda anti-trapaça), progresso offline calculado
 * pelo servidor e registro de abates (teto do próximo save).
 */
const { db, pgPool, persistDb, flushPersistDbAsync, pgPersistSave } = require("../storage");
const { sendJson, readBody, checkIpRateLimit } = require("../http");
const { getAuthUser } = require("../auth");
const { OfflineSystem } = require("../game");
const { WORLD, WorldInstancesModule, WorldInstances, saveLocks } = require("../state");
const { sanitizeIncomingSave, KILL_LEDGER, mergeLedger, levelAfterXp } = require("../anticheat");
const { CONTRACT_SYSTEM } = require("../contractState");
const { isNameTakenBy } = require("../players");
const { getWorldEpoch } = require("../worldReset");

// Contas sem save (novas ou zeradas por um reset): quando o jogo carregou a
// nuvem vazia. O "relógio" do anti-trapaça começa no mais recente entre a
// criação da conta, o último reset do mundo e essa carga — assim um save
// antigo do navegador reenviado depois de um reset não passa como progresso.
const emptyLoadAt = new Map();
function progressSince(username) {
  const user = db.users[username];
  const created = user && Number(user.createdAt) ? Number(user.createdAt) : 0;
  return Math.max(created, getWorldEpoch() || 0, emptyLoadAt.get(username) || 0) || null;
}

module.exports = [
  {
    method: "GET",
    path: "/api/save",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const entry = db.saves[username];
      const user = db.users[username];
      const created = user && Number(user.createdAt) ? Number(user.createdAt) : 0;
      if (!entry && !emptyLoadAt.has(username)) emptyLoadAt.set(username, Date.now());
      return sendJson(res, 200, {
        saveData: entry ? entry.saveData : null,
        serverTime: entry ? entry.serverTime : Date.now(),
        // Para o cliente descartar save local anterior à conta OU ao último reset
        // do mundo (com RESETAR-PERSONAGENS a conta é antiga, mas o save local também).
        accountCreatedAt: Math.max(created, getWorldEpoch() || 0) || null,
        worldResetAt: getWorldEpoch() || null
      });
    }
  },
  {
    method: "POST",
    path: "/api/save",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "save", 30, 60000)) {
        return sendJson(res, 429, { error: "Muitas sincronizações seguidas." });
      }
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      if (!body.saveData || typeof body.saveData !== "object" || Array.isArray(body.saveData)) {
        return sendJson(res, 400, { error: "saveData inválido." });
      }
      const previousTask = saveLocks.get(username) || Promise.resolve();
      const task = previousTask.catch(() => {}).then(async () => {
        const oldEntry = db.saves[username] || null;
        const revision = oldEntry ? oldEntry.serverTime : null;
        // Sessão do navegador (por carregamento de página). Se a MESMA sessão
        // que fez o último save envia uma revision velha, a defasagem veio de
        // uma mutação interleaved do próprio jogador (resgate de missão,
        // talentos, forja, progresso offline) — NÃO é outra aba/dispositivo.
        // Aceita e atualiza a revision; só recusa escritor de outra sessão.
        const sessionOk = typeof body.sessionId === "string" && body.sessionId.length > 0 &&
          body.sessionId.length <= 64 &&
          oldEntry && oldEntry.saveAuthor === body.sessionId;
        const stale = Object.prototype.hasOwnProperty.call(body, "expectedServerTime") &&
          body.expectedServerTime !== revision;
        if (stale && !sessionOk) {
          return { conflict: true };
        }
        const guarded = sanitizeIncomingSave(body.saveData, oldEntry && oldEntry.saveData, {
          now: Date.now(),
          prevServerTime: oldEntry ? Number(oldEntry.serverTime) : null,
          accountCreatedAt: oldEntry ? (db.users[username] ? Number(db.users[username].createdAt) : null) : progressSince(username),
          accountName: username,
          isNameTaken: (name) => isNameTakenBy(username, name)
        });
        const sanitized = guarded.save;
        sanitized.accountName = username; // identidade sempre vem do token
        const now = Math.max(Date.now(), (Number(revision) || 0) + 1);
        const entry = { saveData: sanitized, serverTime: now };
        if (typeof body.sessionId === "string" && body.sessionId.length > 0 && body.sessionId.length <= 64) {
          entry.saveAuthor = body.sessionId;
        }
        // PostgreSQL deve confirmar a gravação antes de anunciar sucesso.
        await pgPersistSave(username, entry);
        db.saves[username] = entry;
        if (pgPool) persistDb();
        else {
          try { await flushPersistDbAsync(); }
          catch (err) {
            if (db.saves[username] === entry) {
              if (oldEntry) db.saves[username] = oldEntry;
              else delete db.saves[username];
            }
            throw err;
          }
        }
        emptyLoadAt.delete(username);
        return { serverTime: now, corrections: guarded.corrections };
      });
      saveLocks.set(username, task);
      try {
        const result = await task;
        if (result.conflict) return sendJson(res, 409, { error: "O progresso da conta mudou em outra sessão. Exporte seu progresso local e recarregue." });
        const out = { ok: true, serverTime: result.serverTime };
        if (result.corrections && Object.keys(result.corrections).length) out.corrections = result.corrections;
        return sendJson(res, 200, out);
      } finally {
        if (saveLocks.get(username) === task) saveLocks.delete(username);
      }
    }
  },
  {
    method: "POST",
    path: "/api/offline-progress",
    async handler(req, res, reqUrl) {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });

      let _offBody = {};
      try { _offBody = await readBody(req) || {}; } catch (_) { _offBody = {}; }
      const offSid = typeof _offBody.sessionId === "string" && _offBody.sessionId.length > 0 && _offBody.sessionId.length <= 64 ? _offBody.sessionId : null;
      const previousTask = saveLocks.get(username) || Promise.resolve();
      const task = previousTask.catch(() => {}).then(async () => {
        const entry = db.saves[username];
        if (!entry || !entry.serverTime || !entry.saveData) {
          return { elapsedSeconds: 0 };
        }
        const now = Date.now();
        const elapsedSeconds = Math.floor((now - entry.serverTime) / 1000);
        if (elapsedSeconds < OfflineSystem.MIN_OFFLINE_SEC) {
          return { elapsedSeconds: 0 };
        }

        const report = OfflineSystem.simulateAndApply(entry.saveData, elapsedSeconds, {
          xpRateMult: 8.0
        });
        if (!report) {
          return { elapsedSeconds: 0 };
        }

        const nextTime = Math.max(now, (Number(entry.serverTime) || 0) + 1);
        entry.serverTime = nextTime;
        if (offSid) entry.saveAuthor = offSid;
        // O ganho offline foi calculado pelo próprio servidor: esse tempo não
        // vira "crédito" extra para o próximo save do navegador.
        if (entry.saveData._srv && typeof entry.saveData._srv === "object") entry.saveData._srv.at = nextTime;
        await pgPersistSave(username, entry);
        persistDb();
        return Object.assign({}, report, {
          serverTime: nextTime,
          saveData: entry.saveData
        });
      });
      saveLocks.set(username, task);
      try {
        const payload = await task;
        return sendJson(res, 200, payload);
      } finally {
        if (saveLocks.get(username) === task) saveLocks.delete(username);
      }
    }
  },
  // ===== Registro de abates (etapa 3b) =====
  // O navegador envia lotes de abates (monstro + mapa + horário). O servidor
  // aceita só o que o mapa consegue fazer nascer e soma o XP/ouro/drops
  // possíveis em saveData._srv.ledger — esse é o teto do próximo /api/save.
  {
    method: "POST",
    path: "/api/kills",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "kills", 60, 60000)) {
        return sendJson(res, 429, { error: "Registros de abate muito rápidos." });
      }
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      if (!Array.isArray(body.kills)) return sendJson(res, 400, { error: "kills inválido." });
      const previousTask = saveLocks.get(username) || Promise.resolve();
      const task = previousTask.catch(() => {}).then(async () => {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return { accepted: 0, rejected: { "sem save": body.kills.length } };
        const sd = entry.saveData;
        if (!sd._srv || typeof sd._srv !== "object") sd._srv = {};
        const stored = sd._srv.ledger && typeof sd._srv.ledger === "object" ? sd._srv.ledger : null;
        const peer = WORLD.players.get(WorldInstances.keyOf(username));
        const pvpRegion = peer && WorldInstancesModule.PVP_CHANNELS.includes(Number(peer.channel)) ? peer.mapId : null;
        const result = KILL_LEDGER.report(username, sd, body.kills, {
          now: Date.now(),
          pvpRegion,
          levelHint: (extraXp) => levelAfterXp(sd, (stored ? Number(stored.xp) || 0 : 0) + extraXp)
        });
        // Contrato do Dia: progresso = abates aceitos pelo ledger (r8)
        try { CONTRACT_SYSTEM.applyKills(sd, result, Date.now()); } catch (_) {}
        if (result.accepted > 0) {
          sd._srv.ledger = mergeLedger(stored || { xp: 0, gold: 0, kills: 0, mat: {}, pot: [0, 0], since: Date.now() }, result.add);
          persistDb();
        }
        return { accepted: result.accepted, rejected: result.rejected };
      });
      saveLocks.set(username, task);
      try {
        const out = await task;
        return sendJson(res, 200, Object.assign({ ok: true }, out));
      } finally {
        if (saveLocks.get(username) === task) saveLocks.delete(username);
      }
    }
  }
];
