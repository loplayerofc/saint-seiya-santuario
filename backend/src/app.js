"use strict";
/**
 * Servidor HTTP: CORS, roteamento das APIs (src/routes/*) e arquivos do cliente.
 */
const http = require("http");
const { SERVE_STATIC } = require("./config");
const { db } = require("./storage");
const { CORS_HEADERS, sendJson } = require("./http");
const { verifyToken, consumePlayTicket } = require("./auth");
const { serveStaticFile } = require("./static");

const ROUTE_MODULES = ["system", "auth", "save", "combat", "craft", "quests", "world", "social", "rift", "dungeon", "contract"];

/** "MÉTODO /caminho" -> handler(req, res, reqUrl) */
const ROUTES = new Map();
for (const name of ROUTE_MODULES) {
  for (const route of require(`./routes/${name}`)) {
    const key = `${route.method} ${route.path}`;
    if (ROUTES.has(key)) throw new Error(`Rota duplicada: ${key}`);
    ROUTES.set(key, route.handler);
  }
}

// Navegação autenticada sem cookies: navegadores podem bloquear cookies em
// iframes. O token vai apenas no corpo POST (nunca na URL) e o mesmo
// portão de contas é aplicado antes de servir o HTML.
async function handlePlayPost(req, res) {
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
    return sendJson(res, 415, { error: "Formato de sessão inválido." });
  }
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) return sendJson(res, 413, { error: "Sessão inválida." });
  }
  const token = new URLSearchParams(raw).get("token") || "";
  const decoded = verifyToken(token);
  if (!decoded || !decoded.u || !db.users[decoded.u]) {
    // Navegação de formulário do portal (não é chamada de API): um token morto
    // não pode virar uma página de JSON cru — volta ao portal pedindo login.
    res.writeHead(303, { Location: "/?sessao=expirada", "Cache-Control": "no-store" });
    return res.end();
  }
  return serveStaticFile("/play", res, req, true);
}

async function handleRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    return res.end();
  }

  const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
  const urlPath = reqUrl.pathname;

  try {
    const handler = ROUTES.get(`${req.method} ${urlPath}`);
    if (handler) return await handler(req, res, reqUrl);

    // Ingresso de uso único (/play?ticket=...): entra sem cookie e sem formulário.
    if (SERVE_STATIC && (urlPath === "/play" || urlPath === "/play/") && req.method === "GET" && reqUrl.searchParams.has("ticket")) {
      if (consumePlayTicket(reqUrl.searchParams.get("ticket"))) return serveStaticFile("/play", res, req, true);
      return serveStaticFile("/play", res, req); // vencido/usado: segue o portão normal (cookie ou portal)
    }

    if (SERVE_STATIC && urlPath === "/play" && req.method === "POST") {
      return await handlePlayPost(req, res);
    }

    if (SERVE_STATIC && !urlPath.startsWith("/api/")) {
      return serveStaticFile(urlPath, res, req);
    }

    return sendJson(res, 404, { error: "Rota não encontrada." });
  } catch (err) {
    return sendJson(res, 500, { error: err.message });
  }
}

function createServer() {
  return http.createServer(handleRequest);
}

module.exports = { ROUTES, handleRequest, createServer };
