"use strict";
/**
 * Utilitários HTTP: resposta JSON, leitura do corpo, IP real e limite por IP.
 */
const { ALLOWED_ORIGIN } = require("./config");

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Session-Token"
};

function sendJson(res, status, data) {
  res.writeHead(status, Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS_HEADERS));
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 512) reject(new Error("Payload muito grande"));
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(new Error("JSON inválido"));
      }
    });
    req.on("error", reject);
  });
}

function getClientIp(req) {
  // O proxy (Render etc.) ACRESCENTA o IP de quem conectou no fim da lista;
  // os primeiros itens podem ser inventados pelo cliente para fugir do limite.
  const fwd = req.headers["x-forwarded-for"];
  const peer = String(req.socket?.remoteAddress || "").replace(/^::ffff:/, "");
  // Só confia no cabeçalho quando quem conectou é um proxy da rede interna
  // (Render, nginx local). Cliente direto da internet não escolhe o próprio IP.
  const peerIsProxy = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:)/i.test(peer);
  if (process.env.TRUST_PROXY !== "false" && peerIsProxy && typeof fwd === "string" && fwd.trim()) {
    const parts = fwd.split(",").map((x) => x.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || "unknown";
}

const ipRateMap = new Map();
function checkIpRateLimit(req, bucket, maxHits, windowMs) {
  const key = `${bucket}:${getClientIp(req)}`;
  const now = Date.now();
  let cur = ipRateMap.get(key);
  if (!cur || cur.resetAt <= now) {
    cur = { count: 0, resetAt: now + windowMs };
  }
  cur.count += 1;
  ipRateMap.set(key, cur);
  return cur.count <= maxHits;
}
function pruneIpRates(now = Date.now()) {
  for (const [k, v] of ipRateMap.entries()) {
    if ((v.resetAt || 0) < now) ipRateMap.delete(k);
  }
}

function parseCookies(req) {
  const raw = String(req.headers.cookie || "");
  const out = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    const value = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(value);
    } catch (_) {
      out[key] = value;
    }
  }
  return out;
}

/** Remove chaves que poderiam poluir protótipos (__proto__ etc.). */
function stripUnsafeKeys(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 12) return obj;
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUnsafeKeys(item, depth + 1));
  }
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    clean[k] = stripUnsafeKeys(v, depth + 1);
  }
  return clean;
}

module.exports = { CORS_HEADERS, sendJson, readBody, getClientIp, checkIpRateLimit, pruneIpRates, parseCookies, stripUnsafeKeys };
