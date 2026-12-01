#!/usr/bin/env node
/**
 * Saint Seiya Idle MMORPG 2D — Backend Autoritativo HTTP/REST
 * Node.js 18+ puro (PostgreSQL opcional via DATABASE_URL).
 *
 * Ponto de entrada. O código fica em backend/src/:
 *   config.js       variáveis de ambiente e caminhos
 *   buildInfo.js    versão da build (recarga automática do cliente)
 *   storage.js      banco JSON local / PostgreSQL
 *   http.js         JSON, corpo, IP real e limite por IP
 *   auth.js         senha, token de sessão e leitura da sessão
 *   game.js         dados do jogo e sistemas compartilhados com o navegador
 *   anticheat/      guarda do save, itens e registro de abates
 *   state.js        presença, mundo compartilhado, taxas e travas por conta
 *   players.js      nome exibido e dados do jogador no mundo
 *   static.js       arquivos do cliente com o portão de contas
 *   routes/         system, auth, save, combat, craft, world, social
 *   app.js          servidor HTTP e roteador
 */
const { PORT, HOST } = require("./src/config");
const { usingPostgres, initPostgresIfConfigured, applyProezaResetMigration, applyProezaTreeMigration, closeDb, pgPool } = require("./src/storage");
const { createServer } = require("./src/app");

const server = createServer();

process.on("SIGINT", () => { closeDb(); process.exit(0); });
process.on("SIGTERM", () => { closeDb(); process.exit(0); });

initPostgresIfConfigured()
  .then(() => applyProezaResetMigration())
  .then(() => applyProezaTreeMigration())
  .then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`Saint Seiya Idle MMORPG Server rodando em http://${HOST}:${PORT} (${usingPostgres ? "PostgreSQL" : "JSON"})`);
    });
  }).catch(() => {
  console.error("Inicialização interrompida para não usar banco temporário no lugar do PostgreSQL.");
  process.exitCode = 1;
  if (pgPool) pgPool.end().catch(() => {});
});
