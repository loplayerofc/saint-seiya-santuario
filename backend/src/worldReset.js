"use strict";
/**
 * Reset geral do mundo NA INICIALIZAÇÃO do servidor, para hospedagens sem
 * terminal (ex.: Render gratuito). Acionado pela variável de ambiente:
 *
 *   RESET_MUNDO=RESETAR-TUDO          apaga contas, personagens (saves/ranking) e chat
 *   RESET_MUNDO=RESETAR-PERSONAGENS   apaga personagens e chat, MANTÉM contas e senhas
 *
 * O valor inteiro é o identificador do reset e cada identificador roda UMA
 * única vez: fica registrado no próprio banco, então reinícios/hibernação não
 * apagam de novo. Para um novo reset no futuro use outro valor, ex.:
 * RESETAR-TUDO-2. Antes de apagar, grava um backup completo:
 *   PostgreSQL → tabela world_resets (coluna backup), no mesmo banco
 *   JSON       → DATA_DIR/reset-backups/ + registro em db.meta.worldResets
 */
const fs = require("fs");
const path = require("path");

const ENV_VAR = "RESET_MUNDO";

const SEED_CHAT = () => [
  { name: "Grande Mestre", text: "O Santuário aguarda seus Cavaleiros!", channel: "general", ts: Date.now() },
  { name: "Marin", text: "Dúvidas sobre caça, armaduras ou Bot? Pergunte aqui!", channel: "help", ts: Date.now() },
  { name: "Kiki", text: "Anuncie equipamentos raros, de Ouro e trocas com outros Cavaleiros!", channel: "trade", ts: Date.now() }
];

/**
 * Lê o pedido de reset das variáveis de ambiente. Aceita a chave em qualquer
 * caixa (RESET_MUNDO, reset_mundo, Reset-Mundo) e também o caso em que a linha
 * inteira foi colada no campo da CHAVE (ex.: chave "RESET_MUNDO=RESETAR-PERSONAGENS-2").
 * Devolve { key, value } ou null.
 */
function readResetEnv(env = process.env) {
  const e = env || {};
  if (e[ENV_VAR] != null && String(e[ENV_VAR]).trim()) return { key: ENV_VAR, value: String(e[ENV_VAR]) };
  for (const k of Object.keys(e)) {
    if (/^reset[_-]?mundo$/i.test(k.trim()) && String(e[k] || "").trim()) return { key: k, value: String(e[k]) };
  }
  for (const k of Object.keys(e)) {
    const m = /^\s*reset[_-]?mundo\s*=\s*(.+)$/i.exec(k);
    if (m) return { key: k, value: m[1] };
  }
  return null;
}

/** Último reset aplicado ou encontrado já aplicado (exibido em /api/health). */
let lastReset = null;

/**
 * "Época" do mundo: momento do reset mais recente (0 = nunca houve). Carregada
 * do banco em TODA inicialização (mesmo sem RESET_MUNDO), porque com
 * RESETAR-PERSONAGENS as contas continuam antigas: sem isso o navegador
 * achava que o save local (de antes do reset) era válido e o reenviava.
 */
let worldEpoch = 0;
function noteEpoch(at) {
  const t = Number(at) || 0;
  if (t > worldEpoch) worldEpoch = t;
}
function getWorldEpoch() {
  return worldEpoch;
}

/** Banco JSON: lê a época de db.meta.worldResets. */
function loadJsonEpoch(db) {
  const history = db && db.meta && Array.isArray(db.meta.worldResets) ? db.meta.worldResets : [];
  for (const r of history) if (r) noteEpoch(r.at);
  return worldEpoch;
}

/** PostgreSQL: lê a época da tabela world_resets (se existir). */
async function loadPostgresEpoch(pool) {
  try {
    const exists = await pool.query("SELECT to_regclass('public.world_resets') AS t");
    if (!exists.rows[0] || !exists.rows[0].t) return worldEpoch;
    const r = await pool.query("SELECT MAX(applied_at) AS at FROM world_resets");
    if (r.rows[0]) noteEpoch(r.rows[0].at);
  } catch (err) {
    console.warn("[Reset do mundo] Não foi possível ler a data do último reset:", err.message);
  }
  return worldEpoch;
}

/**
 * Lê o pedido de reset. Retorna null se não houver pedido ou se o valor for
 * inválido (valor errado nunca apaga nada).
 */
function parseResetRequest(raw) {
  // Tolerante ao que se cola no painel: aspas, espaços, minúsculas e a linha inteira
  // "RESET_MUNDO=RESETAR-PERSONAGENS-2" colada no campo do VALOR.
  let id = String(raw == null ? "" : raw).trim().replace(/^["']+|["']+$/g, "").trim();
  id = id.replace(/^reset[_-]?mundo\s*[=:]\s*/i, "").replace(/^["']+|["']+$/g, "").trim().toUpperCase();
  if (!id) return null;
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(id)) return { invalid: true, id };
  const upper = id.toUpperCase();
  if (upper.startsWith("RESETAR-TUDO")) return { id, onlySaves: false };
  if (upper.startsWith("RESETAR-PERSONAGENS")) return { id, onlySaves: true };
  return { invalid: true, id };
}

function warnInvalid(req) {
  console.warn(`[Reset do mundo] ${ENV_VAR}="${req.id}" ignorado: use RESETAR-TUDO ou RESETAR-PERSONAGENS. Nada foi apagado.`);
}

function logApplied(req, counts, where) {
  console.log(`[Reset do mundo] "${req.id}" APLICADO: ${counts.users} contas, ${counts.saves} personagens e ${counts.chat} mensagens ` +
    `${req.onlySaves ? "(contas mantidas) " : ""}apagados. Backup: ${where}. ` +
    `Pode remover a variável ${ENV_VAR} do painel (mesmo se ficar, não roda de novo).`);
}

/**
 * Próximo valor ainda não usado para repetir o mesmo tipo de reset
 * (RESETAR-PERSONAGENS → RESETAR-PERSONAGENS-2 → -3 ...).
 */
function suggestNextId(id, usedIds) {
  const used = new Set((usedIds || []).map((x) => String(x || "").toUpperCase()));
  const base = String(id || "").toUpperCase().replace(/-\d+$/, "") || "RESETAR-PERSONAGENS";
  for (let n = 2; n < 1000; n++) {
    const cand = `${base}-${n}`;
    if (!used.has(cand)) return cand;
  }
  return `${base}-${Date.now()}`;
}

function logAlready(req, at, usedIds) {
  const next = suggestNextId(req.id, usedIds || [req.id]);
  console.log(`[Reset do mundo] "${req.id}" já foi aplicado em ${new Date(Number(at)).toISOString()}; nada a fazer ` +
    `(cada valor só roda UMA vez, não importa maiúsculas/minúsculas). ` +
    `PARA RESETAR DE NOVO: troque o valor de ${ENV_VAR} para ${next} e faça o redeploy. ` +
    `Se não quer outro reset, remova ${ENV_VAR} do painel.`);
  return next;
}

/** Reset no banco JSON já carregado em memória (altera o objeto db no lugar). */
function applyJsonReset(db, dataDir, rawValue) {
  const req = parseResetRequest(rawValue);
  if (!req) return { applied: false };
  if (req.invalid) { warnInvalid(req); return { applied: false, invalid: true }; }
  db.meta = db.meta && typeof db.meta === "object" ? db.meta : {};
  const history = Array.isArray(db.meta.worldResets) ? db.meta.worldResets : [];
  const prev = history.find((r) => r && String(r.id).toUpperCase() === req.id);
  if (prev) {
    const next = logAlready(req, prev.at, history.map((r) => r && r.id));
    lastReset = { id: prev.id, at: prev.at, applied: false, nextValue: next };
    return { applied: false, already: true, nextValue: next };
  }
  const counts = {
    users: Object.keys(db.users || {}).length,
    saves: Object.keys(db.saves || {}).length,
    chat: Array.isArray(db.chat) ? db.chat.length : 0
  };
  const backupDir = path.join(dataDir, "reset-backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const at = Date.now();
  const backupFile = path.join(backupDir, `db-${new Date(at).toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(db));
  if (!req.onlySaves) db.users = {};
  db.saves = {};
  db.chat = SEED_CHAT();
  history.push({ id: req.id, at, onlySaves: req.onlySaves, counts, backup: path.basename(backupFile) });
  noteEpoch(at);
  db.meta.worldResets = history;
  lastReset = { id: req.id, at, applied: true, counts };
  logApplied(req, counts, backupFile);
  return { applied: true, counts, backupFile };
}

/**
 * Reset no PostgreSQL, ANTES de carregar os dados para a memória. Tudo numa
 * transação com trava: dois processos subindo juntos não aplicam duas vezes.
 */
async function applyPostgresReset(pool, rawValue) {
  const req = parseResetRequest(rawValue);
  if (!req) return { applied: false };
  if (req.invalid) { warnInvalid(req); return { applied: false, invalid: true }; }
  const client = await pool.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS world_resets (
      reset_id VARCHAR(64) PRIMARY KEY,
      applied_at BIGINT NOT NULL,
      only_saves BOOLEAN NOT NULL DEFAULT FALSE,
      counts JSONB NOT NULL,
      backup JSONB NOT NULL
    )`);
    await client.query("BEGIN");
    await client.query("LOCK TABLE world_resets IN EXCLUSIVE MODE");
    const prev = await client.query("SELECT applied_at FROM world_resets WHERE UPPER(reset_id) = $1", [req.id]);
    if (prev.rows.length > 0) {
      const all = await client.query("SELECT reset_id FROM world_resets");
      await client.query("COMMIT");
      const next = logAlready(req, prev.rows[0].applied_at, all.rows.map((r) => r.reset_id));
      lastReset = { id: req.id, at: Number(prev.rows[0].applied_at), applied: false, nextValue: next };
      return { applied: false, already: true, nextValue: next };
    }
    const backup = {
      users: (await client.query("SELECT username, email, password_hash, created_at FROM users")).rows,
      player_saves: (await client.query("SELECT username, save_json, server_time FROM player_saves")).rows,
      chat_messages: (await client.query("SELECT name, text, channel, ts FROM chat_messages")).rows
    };
    const counts = { users: backup.users.length, saves: backup.player_saves.length, chat: backup.chat_messages.length };
    await client.query("DELETE FROM player_saves");
    await client.query("DELETE FROM chat_messages");
    if (!req.onlySaves) await client.query("DELETE FROM users");
    for (const m of SEED_CHAT()) {
      await client.query("INSERT INTO chat_messages (name, text, channel, ts) VALUES ($1, $2, $3, $4)", [m.name, m.text, m.channel, m.ts]);
    }
    const at = Date.now();
    await client.query(
      "INSERT INTO world_resets (reset_id, applied_at, only_saves, counts, backup) VALUES ($1, $2, $3, $4, $5)",
      [req.id, at, req.onlySaves, JSON.stringify(counts), JSON.stringify(backup)]
    );
    await client.query("COMMIT");
    noteEpoch(at);
    lastReset = { id: req.id, at, applied: true, counts };
    logApplied(req, counts, `tabela world_resets (reset_id = '${req.id}')`);
    return { applied: true, counts };
  } catch (err) {
    try { await client.query("ROLLBACK"); } catch (_) { /* sem transação aberta */ }
    console.error("[Reset do mundo] Falhou; NADA foi apagado:", err.message);
    lastReset = { id: req.id, applied: false, error: err.message };
    throw err;
  } finally {
    client.release();
  }
}

function getLastReset() {
  if (lastReset) return Object.assign({ epoch: worldEpoch || null }, lastReset);
  return worldEpoch ? { epoch: worldEpoch } : null;
}

module.exports = { ENV_VAR, SEED_CHAT, readResetEnv, parseResetRequest, suggestNextId, applyJsonReset, applyPostgresReset, getLastReset, getWorldEpoch, loadJsonEpoch, loadPostgresEpoch };
