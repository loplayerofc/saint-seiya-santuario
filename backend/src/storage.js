"use strict";
/**
 * Persistência: banco JSON local (backend/data/db.json) ou PostgreSQL
 * (DATABASE_URL, tabelas em backend/schema.sql).
 */
const fs = require("fs");
const path = require("path");
const { DATA_DIR, DATABASE_URL } = require("./config");
const { extractRankingMetrics } = require("./world/ranking");
const WORLD_RESET = require("./worldReset");

const DB_FILE = path.join(DATA_DIR, "db.json");
const DB_TMP_FILE = `${DB_FILE}.tmp`;
const MAX_SKILL_LEVEL = (() => {
  try { return Number(require("../../web-export/js/proezaSystem.js").MAX_LEVEL) || 5; } catch (_) { return 5; }
})();

let pgPool = null;
if (DATABASE_URL) {
  try {
    const { Pool } = require("pg");
    const useSsl = String(process.env.PGSSL || "require").toLowerCase() !== "disable";
    pgPool = new Pool({
      connectionString: DATABASE_URL,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
      max: 10
    });
  } catch (err) {
    throw new Error("DATABASE_URL configurada, mas PostgreSQL indisponível: " + err.message);
  }
}

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    }
  } catch (err) {
    throw new Error("Não foi possível carregar o banco local existente; inicialização interrompida: " + err.message);
  }
  return {
    users: {},
    saves: {},
    chat: [
      { name: "Grande Mestre", text: "O Santuário aguarda seus Cavaleiros!", channel: "general", ts: Date.now() },
      { name: "Marin", text: "Dúvidas sobre caça, armaduras ou Bot? Pergunte aqui!", channel: "help", ts: Date.now() },
      { name: "Kiki", text: "Anuncie equipamentos raros, de Ouro e trocas com outros Cavaleiros!", channel: "trade", ts: Date.now() }
    ]
  };
}

const db = loadDb();

/** Época do RESET GERAL de Proezas (pedido do jogador em 2026-12-01): zera
 *  pontos e níveis de TODOS os saves uma única vez. O save ganha a marca
 *  proezaWipedAt para o anticheat aplicar teto estrito no sync seguinte
 *  (sem re-conquistar pontos pela migração com dados velhos do cliente). */
const PROEZA_RESET_EPOCH = "2026-12-01";

async function applyProezaResetMigration(target = null, persistFn = null) {
  const t = target || db;
  if (t.proezaResetEpoch === PROEZA_RESET_EPOCH) return 0;
  const wipedNames = [];
  const hasProezaState = (sd) => Boolean(
    (sd.proezasByChar && Object.keys(sd.proezasByChar).length > 0) ||
    (sd.proezaPtsByChar && Object.keys(sd.proezaPtsByChar).length > 0)
  );
  for (const [name, entry] of Object.entries(t.saves || {})) {
    const sd = entry && entry.saveData;
    if (!sd || typeof sd !== "object") continue;
    if (hasProezaState(sd)) wipedNames.push(name);
    sd.proezasByChar = {};
    sd.proezaPtsByChar = {};
    sd.proezaWipedAt = PROEZA_RESET_EPOCH;
  }
  t.proezaResetEpoch = PROEZA_RESET_EPOCH;
  try {
    if (typeof persistFn === "function") {
      await persistFn(t);
    } else if (pgPool) {
      for (const name of wipedNames) {
        try { await pgPersistSave(name, t.saves[name]); } catch (_) {}
      }
    } else {
      persistDb();
    }
  } catch (_) {}
  if (wipedNames.length > 0) {
    console.log(`[Migração] Proezas zeradas em ${wipedNames.length} save(s) (epoch ${PROEZA_RESET_EPOCH}).`);
  } else {
    console.log(`[Migração] Epoch de proezas ${PROEZA_RESET_EPOCH} registrada (nada a zerar).`);
  }
  return wipedNames.length;
}

/** Epoch da migração para a ÁRVORE DE PROEZAS (nós em vez de níveis lineares). */
const PROEZA_TREE_EPOCH = "2026-12-02";

/**
 * Migra TODOS os saves para o modelo de árvore (1×):
 *  - devolve como pontos disponíveis o que cada Cavaleiro tinha investido
 *    no modelo antigo (níveis custavam L(L-1)/2, nível 1 era grátis);
 *  - cria o mapa proezaTreeByChar[char] com o nó central alocado;
 *  - limpa o bloco legado proezasByChar (o nível agora vem dos nós).
 * Idempotente por db.proezaTreeEpoch.
 */
async function applyProezaTreeMigration(target = null, persistFn = null) {
  const t = target || db;
  if (t.proezaTreeEpoch === PROEZA_TREE_EPOCH) return 0;
  const TREE = (() => {
    try { return require("../../web-export/js/proezaTreeData.js"); } catch (_) { return null; }
  })();
  const migrated = [];
  for (const [name, entry] of Object.entries(t.saves || {})) {
    const sd = entry && entry.saveData;
    if (!sd || typeof sd !== "object") continue;
    let touched = false;
    const legacy = sd.proezasByChar && typeof sd.proezasByChar === "object" ? sd.proezasByChar : {};
    if (!sd.proezaTreeByChar || typeof sd.proezaTreeByChar !== "object") sd.proezaTreeByChar = {};
    const pts = sd.proezaPtsByChar && typeof sd.proezaPtsByChar === "object" ? sd.proezaPtsByChar : (sd.proezaPtsByChar = {});
    const cidSet = new Set([...Object.keys(legacy), ...Object.keys(sd.proezaTreeByChar)]);
    if (sd.saintId) cidSet.add(String(sd.saintId)); // Cavaleiro ativo sempre ganha árvore
    for (const cid of cidSet) {
      const blk = legacy[cid] && typeof legacy[cid] === "object" ? legacy[cid] : null;
      const hasTree = sd.proezaTreeByChar[cid] && typeof sd.proezaTreeByChar[cid] === "object";
      if (blk && !hasTree) {
        // Devolve o investido legado como pontos livres para a árvore
        let refund = 0;
        for (const s of Object.values(blk)) {
          const L = Math.max(1, Math.min(10, Math.floor(Number(s && s.level)) || 1));
          refund += (L * (L - 1)) / 2;
        }
        const p = pts[cid] && typeof pts[cid] === "object" ? pts[cid] : (pts[cid] = { avail: 0, earned: 0, progress: 0 });
        p.avail = Math.max(0, Math.floor(Number(p.avail) || 0)) + refund;
        p.earned = Math.max(Math.floor(Number(p.earned) || 0), p.avail);
        migrated.push(name);
        touched = true;
      }
      if (!hasTree || !sd.proezaTreeByChar[cid][TREE.START_ID]) {
        sd.proezaTreeByChar[cid] = { [TREE.START_ID]: 1 };
        touched = true;
      }
      // bloco legado sai do ar (o nível agora é derivado dos nós da árvore)
      if (blk) { delete legacy[cid]; touched = true; }
    }
    if (touched) migrated.push(name);
  }
  t.proezaTreeEpoch = PROEZA_TREE_EPOCH;
  try {
    const uniq = [...new Set(migrated)];
    if (typeof persistFn === "function") {
      await persistFn(t);
    } else if (pgPool) {
      for (const name of uniq) {
        try { await pgPersistSave(name, t.saves[name]); } catch (_) {}
      }
    } else {
      persistDb();
    }
    console.log(`[Migração] Árvore de Proezas aplicada em ${uniq.length} save(s) (epoch ${PROEZA_TREE_EPOCH}).`);
    return uniq.length;
  } catch (_) {
    return 0;
  }
}

let persistTimer = null;
let persistQueue = Promise.resolve();

// Serializa snapshots e só confirma uma gravação quando o rename termina.
function flushPersistDbAsync() {
  const write = persistQueue.catch(() => {}).then(async () => {
    const payload = JSON.stringify(db, null, 2);
    await fs.promises.writeFile(DB_TMP_FILE, payload, "utf8");
    await fs.promises.rename(DB_TMP_FILE, DB_FILE);
  });
  persistQueue = write;
  return write;
}

/** Grava em segundo plano (agrupa várias mudanças em ~300 ms). */
function persistDb() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushPersistDbAsync().catch((err) => console.error("Erro ao gravar DB:", err.message));
  }, 300);
  if (persistTimer.unref) persistTimer.unref();
}

function flushPersistDbSync() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (err) {
    console.error("Erro ao gravar DB:", err.message);
  }
}

// Reset geral pedido pelo painel (RESET_MUNDO), banco JSON: aplica antes de
// o servidor atender qualquer requisição. Ver src/worldReset.js.
// Chave aceita em qualquer caixa (RESET_MUNDO / reset_mundo) e linha inteira colada.
const RESET_ENV = WORLD_RESET.readResetEnv(process.env);
if (RESET_ENV) {
  console.log(`[Reset do mundo] Pedido encontrado na variável "${RESET_ENV.key}" com valor "${RESET_ENV.value}".`);
}
if (!pgPool && RESET_ENV) {
  try {
    if (WORLD_RESET.applyJsonReset(db, DATA_DIR, RESET_ENV.value).applied) flushPersistDbSync();
  } catch (err) {
    console.error("[Reset do mundo] Falhou; o servidor segue com os dados atuais:", err.message);
  }
}
if (!pgPool) WORLD_RESET.loadJsonEpoch(db);

async function initPostgresIfConfigured() {
  if (!pgPool) return;
  try {
    const schemaPath = path.join(__dirname, "..", "schema.sql");
    if (fs.existsSync(schemaPath)) {
      const sql = fs.readFileSync(schemaPath, "utf8");
      await pgPool.query(sql);
    }
    if (RESET_ENV) {
      // Antes de carregar contas/saves para a memória. Se falhar, a transação
      // é desfeita e o servidor sobe normalmente com os dados intactos.
      await WORLD_RESET.applyPostgresReset(pgPool, RESET_ENV.value).catch(() => {});
    }
    await WORLD_RESET.loadPostgresEpoch(pgPool);
    const uRes = await pgPool.query("SELECT username, email, password_hash, created_at FROM users");
    for (const r of uRes.rows) {
      db.users[r.username] = {
        email: r.email || "",
        passwordHash: r.password_hash,
        createdAt: Number(r.created_at || Date.now())
      };
    }
    const sRes = await pgPool.query("SELECT username, save_json, server_time FROM player_saves");
    for (const r of sRes.rows) {
      db.saves[r.username] = {
        saveData: typeof r.save_json === "string" ? JSON.parse(r.save_json) : r.save_json,
        serverTime: Number(r.server_time || Date.now())
      };
    }
    const cRes = await pgPool.query("SELECT name, text, channel, ts FROM chat_messages ORDER BY ts DESC LIMIT 120");
    if (cRes.rows.length > 0) {
      db.chat = cRes.rows.reverse().map((r) => ({
        name: r.name,
        text: r.text,
        channel: r.channel || "general",
        ts: Number(r.ts || Date.now())
      }));
    }
    console.log(`PostgreSQL conectado (${uRes.rows.length} contas, ${sRes.rows.length} saves carregados).`);
  } catch (err) {
    console.error("Erro ao inicializar PostgreSQL:", err.message);
    throw err;
  }
}

function pgPersistUser(username, userObj) {
  if (!pgPool) return Promise.resolve();
  return pgPool.query(
    `INSERT INTO users (username, email, password_hash, created_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (username) DO UPDATE SET email = EXCLUDED.email, password_hash = EXCLUDED.password_hash`,
    [username, userObj.email || null, userObj.passwordHash, Number(userObj.createdAt || Date.now())]
  );
}

function pgPersistSave(username, entry) {
  if (!pgPool || !entry || !entry.saveData) return Promise.resolve();
  const m = extractRankingMetrics(entry.saveData, { maxSkillLevel: MAX_SKILL_LEVEL });
  const gold = Math.max(0, Math.floor(Number(entry.saveData.gold || 0)));
  return pgPool.query(
    `INSERT INTO player_saves (
       username, saint_id, level, stars,
       skill_cosmo, skill_attack_speed, skill_melee, skill_shielding, skill_dodge,
       gold, save_json, server_time, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
     ON CONFLICT (username) DO UPDATE SET
       saint_id = EXCLUDED.saint_id,
       level = EXCLUDED.level,
       stars = EXCLUDED.stars,
       skill_cosmo = EXCLUDED.skill_cosmo,
       skill_attack_speed = EXCLUDED.skill_attack_speed,
       skill_melee = EXCLUDED.skill_melee,
       skill_shielding = EXCLUDED.skill_shielding,
       skill_dodge = EXCLUDED.skill_dodge,
       gold = EXCLUDED.gold,
       save_json = EXCLUDED.save_json,
       server_time = EXCLUDED.server_time,
       updated_at = NOW()`,
    [
      username, m.saintId, m.level, m.stars,
      m.cosmoLevel, m.attackSpeedLevel, m.meleeLevel, m.shieldingLevel, m.dodgeLevel,
      gold, JSON.stringify(entry.saveData), Number(entry.serverTime || Date.now())
    ]
  );
}

function pgPersistChat(msg) {
  if (!pgPool || !msg) return;
  pgPool.query(
    "INSERT INTO chat_messages (name, text, channel, ts) VALUES ($1, $2, $3, $4)",
    [msg.name, msg.text, msg.channel || "general", Number(msg.ts || Date.now())]
  ).catch((err) => console.error("PG chat save err:", err.message));
}

function closeDb() {
  flushPersistDbSync();
  if (pgPool) pgPool.end().catch(() => {});
}

module.exports = {
  db,
  pgPool,
  usingPostgres: Boolean(pgPool),
  PROEZA_RESET_EPOCH,
  PROEZA_TREE_EPOCH,
  applyProezaResetMigration,
  applyProezaTreeMigration,
  persistDb,
  flushPersistDbAsync,
  flushPersistDbSync,
  initPostgresIfConfigured,
  pgPersistUser,
  pgPersistSave,
  pgPersistChat,
  closeDb,
  MAX_SKILL_LEVEL
};
