#!/usr/bin/env node
"use strict";
/**
 * Reset geral do mundo: apaga contas, personagens (saves) e o chat para
 * todos recomeçarem do zero. O ranking sai junto, porque é calculado dos saves.
 *
 * Seguro por padrão:
 *   node scripts/reset_world.js                  → SIMULAÇÃO (só mostra o que seria apagado)
 *   node scripts/reset_world.js --confirm RESETAR-TUDO
 *        → faz backup em backend/data/reset-backups/ e apaga tudo
 *   --so-personagens   apaga só os saves (mantém as contas e senhas)
 *   --sem-backup       não grava o backup (não recomendado)
 *
 * Usa o mesmo banco do servidor: PostgreSQL se DATABASE_URL estiver definida,
 * senão backend/data/db.json (ou DATA_DIR).
 *
 * IMPORTANTE: PARE o servidor antes. Ele guarda tudo em memória e
 * regravaria os dados apagados. Rode o script e depois inicie de novo.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const CONFIRM_WORD = "RESETAR-TUDO";
const confirmIdx = args.indexOf("--confirm");
const confirmed = confirmIdx >= 0 && args[confirmIdx + 1] === CONFIRM_WORD;
const onlySaves = args.includes("--so-personagens");
const noBackup = args.includes("--sem-backup");

const DATA_DIR = path.resolve(ROOT, "backend", process.env.DATA_DIR || "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const DATABASE_URL = String(process.env.DATABASE_URL || "").trim();
const BACKUP_DIR = path.join(DATA_DIR, "reset-backups");

const SEED_CHAT = () => [
  { name: "Grande Mestre", text: "O Santuário aguarda seus Cavaleiros!", channel: "general", ts: Date.now() },
  { name: "Marin", text: "Dúvidas sobre caça, armaduras ou Bot? Pergunte aqui!", channel: "help", ts: Date.now() },
  { name: "Kiki", text: "Anuncie equipamentos raros, de Ouro e trocas com outros Cavaleiros!", channel: "trade", ts: Date.now() }
];

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function writeBackup(name, data) {
  if (noBackup) return null;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `${name}-${stamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}

function plan(counts) {
  console.log(`Banco: ${DATABASE_URL ? "PostgreSQL (DATABASE_URL)" : DB_FILE}`);
  console.log(`Contas: ${counts.users} · Personagens/saves: ${counts.saves} · Mensagens de chat: ${counts.chat}`);
  console.log(onlySaves
    ? "Modo --so-personagens: apaga os saves e o chat e MANTÉM as contas."
    : "Apaga contas, saves (personagens, ranking) e chat.");
}

async function resetJson() {
  if (!fs.existsSync(DB_FILE)) {
    console.log(`Nada a fazer: ${DB_FILE} não existe (o servidor cria um banco vazio).`);
    return;
  }
  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  const counts = {
    users: Object.keys(db.users || {}).length,
    saves: Object.keys(db.saves || {}).length,
    chat: Array.isArray(db.chat) ? db.chat.length : 0
  };
  plan(counts);
  if (!confirmed) return dryRunNote();
  const backup = writeBackup("db", db);
  const next = { users: onlySaves ? (db.users || {}) : {}, saves: {}, chat: SEED_CHAT() };
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next));
  fs.renameSync(tmp, DB_FILE);
  done(backup);
}

async function resetPostgres() {
  let Pool;
  try { ({ Pool } = require(path.join(ROOT, "backend", "node_modules", "pg"))); } catch (_) {
    try { ({ Pool } = require("pg")); } catch (err) { throw new Error("Pacote 'pg' não encontrado (rode npm install em backend/)."); }
  }
  const useSsl = String(process.env.PGSSL || "require").toLowerCase() !== "disable";
  const pool = new Pool({ connectionString: DATABASE_URL, ssl: useSsl ? { rejectUnauthorized: false } : false, max: 2 });
  const client = await pool.connect();
  try {
    const one = async (sql) => Number((await client.query(sql)).rows[0].n) || 0;
    const counts = {
      users: await one("SELECT COUNT(*) AS n FROM users"),
      saves: await one("SELECT COUNT(*) AS n FROM player_saves"),
      chat: await one("SELECT COUNT(*) AS n FROM chat_messages")
    };
    plan(counts);
    if (!confirmed) return dryRunNote();
    const backup = writeBackup("postgres", {
      users: (await client.query("SELECT username, email, password_hash, created_at FROM users")).rows,
      player_saves: (await client.query("SELECT username, save_json, server_time FROM player_saves")).rows,
      chat_messages: (await client.query("SELECT name, text, channel, ts FROM chat_messages")).rows
    });
    await client.query("BEGIN");
    await client.query("DELETE FROM player_saves");
    await client.query("DELETE FROM chat_messages");
    if (!onlySaves) await client.query("DELETE FROM users");
    for (const m of SEED_CHAT()) {
      await client.query("INSERT INTO chat_messages (name, text, channel, ts) VALUES ($1, $2, $3, $4)", [m.name, m.text, m.channel, m.ts]);
    }
    await client.query("COMMIT");
    done(backup);
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) { /* sem transação aberta */ }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

function dryRunNote() {
  console.log(`\nSIMULAÇÃO — nada foi apagado. Para executar (com o servidor PARADO):\n  node scripts/reset_world.js --confirm ${CONFIRM_WORD}${onlySaves ? " --so-personagens" : ""}`);
}

function done(backup) {
  console.log(`\n✔ Reset concluído.${backup ? ` Backup: ${path.relative(ROOT, backup)}` : " (sem backup)"}`);
  console.log("Inicie o servidor de novo. Os jogadores precisam criar conta/personagem do zero.");
  console.log("Aviso: o navegador de cada jogador pode ter um save local antigo; o servidor recusa saves de contas que não existem mais.");
}

(DATABASE_URL ? resetPostgres() : resetJson()).catch((err) => {
  console.error("✖ Falhou:", err.message);
  process.exit(1);
});
