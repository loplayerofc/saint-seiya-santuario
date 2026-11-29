"use strict";
/**
 * Contas: cadastro, login, renovação de sessão e troca de senha.
 */
const { db, pgPool, persistDb, flushPersistDbAsync, pgPersistUser } = require("../storage");
const { TOKEN_REFRESH_AFTER_MS } = require("../config");
const { sendJson, readBody, checkIpRateLimit } = require("../http");
const { hashPassword, verifyPassword, signToken, verifyToken, getAuthUser, issuePlayTicket } = require("../auth");

module.exports = [
  {
    method: "POST",
    path: "/api/auth/register",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "register", 10, 600000)) {
        return sendJson(res, 429, { error: "Muitas tentativas de cadastro. Aguarde alguns minutos." });
      }
      const body = await readBody(req);
      const username = String(body.username || "").trim().slice(0, 24);
      const email = String(body.email || "").trim().slice(0, 120);
      const password = String(body.password || "");
      if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) {
        return sendJson(res, 400, { error: "Usuário deve ter 3–24 caracteres (letras, números, _, ., -)." });
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { error: "E-mail inválido." });
      }
      if (password.length < 4 || password.length > 64) {
        return sendJson(res, 400, { error: "Senha deve ter entre 4 e 64 caracteres." });
      }
      const lower = username.toLowerCase();
      if (Object.keys(db.users).some((u) => u.toLowerCase() === lower)) {
        return sendJson(res, 409, { error: "Usuário já existe." });
      }
      const userObj = { email, passwordHash: hashPassword(password), createdAt: Date.now() };
      await pgPersistUser(username, userObj);
      db.users[username] = userObj;
      if (pgPool) persistDb();
      else {
        try { await flushPersistDbAsync(); }
        catch (err) { delete db.users[username]; throw err; }
      }
      return sendJson(res, 201, { token: signToken(username), username });
    }
  },
  {
    method: "POST",
    path: "/api/auth/login",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "login", 20, 300000)) {
        return sendJson(res, 429, { error: "Muitas tentativas de login. Aguarde alguns minutos." });
      }
      const body = await readBody(req);
      const loginInput = String(body.username || "").trim();
      const password = String(body.password || "");
      let matchedName = db.users[loginInput] ? loginInput : null;
      if (!matchedName && loginInput) {
        const lLow = loginInput.toLowerCase();
        matchedName = Object.keys(db.users).find(
          (u) => u.toLowerCase() === lLow || (db.users[u].email && db.users[u].email.toLowerCase() === lLow)
        ) || null;
      }
      const user = matchedName ? db.users[matchedName] : null;
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: "Credenciais inválidas." });
      }
      return sendJson(res, 200, { token: signToken(matchedName), username: matchedName });
    }
  },
  // Renova a sessão (o jogo chama ao abrir). Tokens antigos sem validade
  // viram tokens novos com validade de 30 dias.
  {
    method: "POST",
    path: "/api/auth/refresh",
    async handler(req, res, reqUrl) {
      const header = req.headers.authorization || "";
      const decoded = verifyToken(header.startsWith("Bearer ") ? header.slice(7) : "");
      if (!decoded || !db.users[decoded.u]) return sendJson(res, 401, { error: "Sessão expirada. Entre novamente." });
      const age = Date.now() - Number(decoded.iat || 0);
      if (decoded.exp !== undefined && decoded.pv !== undefined && age < TOKEN_REFRESH_AFTER_MS) {
        return sendJson(res, 200, { renewed: false, username: decoded.u });
      }
      return sendJson(res, 200, { renewed: true, token: signToken(decoded.u), username: decoded.u });
    }
  },
  // Ingresso de uso único para abrir /play (ver auth.js → issuePlayTicket).
  {
    method: "POST",
    path: "/api/auth/play-ticket",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "play-ticket", 30, 60000)) {
        return sendJson(res, 429, { error: "Muitas tentativas. Aguarde um pouco." });
      }
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Sessão expirada. Entre novamente." });
      return sendJson(res, 200, { ticket: issuePlayTicket(username) });
    }
  },
  // Troca de senha: encerra TODAS as sessões antigas (tokens copiados/roubados).
  {
    method: "POST",
    path: "/api/auth/change-password",
    async handler(req, res, reqUrl) {
      if (!checkIpRateLimit(req, "change-password", 10, 600000)) {
        return sendJson(res, 429, { error: "Muitas tentativas. Aguarde alguns minutos." });
      }
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const current = String(body.currentPassword || "");
      const next = String(body.newPassword || "");
      const user = db.users[username];
      if (!verifyPassword(current, user.passwordHash)) return sendJson(res, 401, { error: "Senha atual incorreta." });
      if (next.length < 6 || next.length > 64) return sendJson(res, 400, { error: "A nova senha deve ter entre 6 e 64 caracteres." });
      const oldHash = user.passwordHash;
      user.passwordHash = hashPassword(next);
      try {
        await pgPersistUser(username, user);
        if (pgPool) persistDb();
        else await flushPersistDbAsync();
      } catch (err) {
        user.passwordHash = oldHash;
        throw err;
      }
      return sendJson(res, 200, { ok: true, token: signToken(username), username });
    }
  }
];
