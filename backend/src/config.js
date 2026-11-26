"use strict";
/**
 * Configuração do servidor (variáveis de ambiente e caminhos).
 */
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const DEV_TOKEN_SECRET = "santuario-dev-secret-change-in-prod";
const TOKEN_SECRET = process.env.TOKEN_SECRET || DEV_TOKEN_SECRET;
// Sem segredo próprio, qualquer pessoa que leia o código público forja o login
// de qualquer conta. Em produção o servidor se recusa a subir assim.
const PUBLIC_EXAMPLE_SECRETS = [DEV_TOKEN_SECRET, "troque-este-segredo-por-uma-string-aleatoria-longa-em-producao"];
if (IS_PRODUCTION && (!process.env.TOKEN_SECRET || PUBLIC_EXAMPLE_SECRETS.includes(TOKEN_SECRET) || TOKEN_SECRET.length < 24)) {
  console.error("[FATAL] Defina TOKEN_SECRET com 24+ caracteres aleatórios antes de publicar (NODE_ENV=production).");
  process.exit(1);
}
if (!process.env.TOKEN_SECRET) {
  console.warn("[Aviso] TOKEN_SECRET não definido: usando segredo de desenvolvimento (NÃO publique assim).");
}

module.exports = {
  ROOT,
  PORT,
  HOST,
  IS_PRODUCTION,
  TOKEN_SECRET,
  TOKEN_TTL_MS: 30 * 24 * 3600 * 1000, // sessão vale 30 dias (renovada ao abrir o jogo)
  TOKEN_REFRESH_AFTER_MS: 12 * 3600 * 1000,
  // Tokens antigos (sem validade) continuam aceitos só até esta data, para dar
  // tempo de serem renovados automaticamente.
  LEGACY_TOKEN_CUTOFF: Date.parse("2026-12-15T00:00:00Z"),
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN || "*",
  SERVE_STATIC: process.env.SERVE_STATIC !== "false",
  DATA_DIR: path.resolve(ROOT, "backend", process.env.DATA_DIR || "data"),
  STATIC_ROOT: path.join(ROOT, "web-export"),
  DATABASE_URL: String(process.env.DATABASE_URL || "").trim()
};
