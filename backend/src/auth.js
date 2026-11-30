"use strict";
/**
 * Contas: senha (scrypt), token de sessão assinado (HMAC) e leitura da sessão.
 */
const crypto = require("crypto");
const { TOKEN_SECRET, TOKEN_TTL_MS, LEGACY_TOKEN_CUTOFF } = require("./config");
const { db } = require("./storage");
const { parseCookies } = require("./http");

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, keyHex] = (stored || "").split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  return storedBuf.length === derived.length && crypto.timingSafeEqual(storedBuf, derived);
}

// Impressão da senha atual: trocar a senha invalida todas as sessões antigas.
function passwordFingerprint(username) {
  const user = db.users[username];
  if (!user || !user.passwordHash) return "";
  return crypto.createHmac("sha256", TOKEN_SECRET).update("pw:" + user.passwordHash).digest("base64url").slice(0, 12);
}

function signToken(username) {
  const now = Date.now();
  const payload = Buffer.from(JSON.stringify({ u: username, iat: now, exp: now + TOKEN_TTL_MS, pv: passwordFingerprint(username) })).toString("base64url");
  const sig = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".") || token.length > 2048) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  const a = Buffer.from(String(sig || ""));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let decoded;
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch (_) {
    return null;
  }
  if (!decoded || typeof decoded.u !== "string") return null;
  const now = Date.now();
  if (decoded.exp !== undefined) {
    if (!(Number(decoded.exp) > now)) return null;
  } else if (now > LEGACY_TOKEN_CUTOFF || now - Number(decoded.iat || 0) > TOKEN_TTL_MS * 3) {
    return null; // token antigo sem validade
  }
  if (decoded.pv !== undefined && db.users[decoded.u] && decoded.pv !== passwordFingerprint(decoded.u)) return null;
  return decoded;
}

// Token da sessão: "Authorization: Bearer ..." ou o cabeçalho próprio
// "X-Session-Token" (alguns proxies de prévia descartam o Authorization).
function bearerToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ") && header.length > 7) return header.slice(7);
  const own = req.headers["x-session-token"];
  return typeof own === "string" ? own.trim() : "";
}

/** Conta do token "Authorization: Bearer ..." (null se inválido ou conta apagada). */
function getAuthUser(req) {
  const decoded = verifyToken(bearerToken(req));
  return decoded && decoded.u && db.users[decoded.u] ? decoded.u : null;
}

// Sessão de página: o token fica no localStorage do cliente e é espelhado no
// cookie `ss_session` para o servidor liberar a página do jogo só para contas.
function getSessionUser(req) {
  const token = parseCookies(req).ss_session || "";
  const decoded = verifyToken(token);
  return decoded && decoded.u && db.users[decoded.u] ? decoded.u : null;
}

// Ingresso de entrada no jogo: abre /play sem depender de cookie nem de
// formulário (iframes de prévia podem bloquear os dois). É aleatório, vale
// 60 s e só uma vez — o token da sessão nunca vai para a URL.
const PLAY_TICKET_TTL_MS = 60 * 1000;
const playTickets = new Map();

function issuePlayTicket(username, now = Date.now()) {
  for (const [t, v] of playTickets) if (v.exp <= now) playTickets.delete(t);
  if (playTickets.size > 5000) playTickets.clear();
  const ticket = crypto.randomBytes(24).toString("base64url");
  playTickets.set(ticket, { u: username, exp: now + PLAY_TICKET_TTL_MS });
  return ticket;
}

/** Conta do ingresso (null se inválido, vencido ou já usado). Consome o ingresso. */
function consumePlayTicket(ticket, now = Date.now()) {
  if (!ticket || typeof ticket !== "string" || ticket.length > 64) return null;
  const v = playTickets.get(ticket);
  if (!v) return null;
  playTickets.delete(ticket);
  return v.exp > now && db.users[v.u] ? v.u : null;
}

module.exports = {
  hashPassword, verifyPassword, signToken, verifyToken, bearerToken, getAuthUser, getSessionUser,
  issuePlayTicket, consumePlayTicket, PLAY_TICKET_TTL_MS
};
