#!/usr/bin/env node
/**
 * Saint Seiya Idle MMORPG 2D — Backend Autoritativo HTTP/REST
 * Zero dependências externas (Node.js 18+ puro) para execução imediata,
 * preparado para migração para PostgreSQL/SQLite usando schema.sql.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const TOKEN_SECRET = process.env.TOKEN_SECRET || "santuario-dev-secret-change-in-prod";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "*";
const SERVE_STATIC = process.env.SERVE_STATIC !== "false";
const DATA_DIR = path.resolve(__dirname, process.env.DATA_DIR || "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const STATIC_ROOT = path.resolve(__dirname, "..", "web-export");
const DATABASE_URL = String(process.env.DATABASE_URL || "").trim();

// ===== Versão da build publicada =====
// Muda automaticamente quando qualquer arquivo do cliente/servidor muda
// (ou quando o deploy define BUILD_ID). O cliente usa isso para saber que
// existe atualização no ar e recarregar sozinho — sem precisar dar F5.
const SERVER_STARTED_AT = Date.now();
const BUILD_FILES = [
  "backend/server.js",
  "backend/ranking.js",
  "backend/worldInstances.js",
  "web-export/index.html",
  "web-export/portal.html"
];

function computeBuildId() {
  const envBuild = String(process.env.BUILD_ID || process.env.GIT_COMMIT || "").trim();
  if (envBuild) return envBuild.slice(0, 24);
  const hash = crypto.createHash("sha1");
  const files = BUILD_FILES.slice();
  for (const sub of ["web-export/js", "web-export/css", "web-export/data/talents"]) {
    try {
      for (const entry of fs.readdirSync(path.join(__dirname, "..", sub)).sort()) {
        const full = path.join(__dirname, "..", sub, entry);
        if (fs.statSync(full).isFile()) files.push(`${sub}/${entry}`);
      }
    } catch (_) {}
  }
  for (const rel of files) {
    try {
      hash.update(`${rel}:`);
      hash.update(fs.readFileSync(path.join(__dirname, "..", rel)));
    } catch (_) {
      hash.update(`${rel}:missing`);
    }
  }
  return hash.digest("hex").slice(0, 12);
}

const BUILD_ID = computeBuildId();

function getVersionPayload() {
  return {
    ok: true,
    version: BUILD_ID,
    buildId: BUILD_ID,
    startedAt: SERVER_STARTED_AT,
    serverTime: Date.now(),
    uptimeMs: Date.now() - SERVER_STARTED_AT
  };
}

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
const activePresence = new Map();
const botActionRateLog = new Map(); // username -> { lastActionAt, cooldowns: { key: readyAt } }
const fragDropRateLog = new Map(); // username -> { lastDropAt }
const combatRateLog = new Map(); // username -> { lastAttackAt, skillReadyAt: {}, groupReadyAt: {} }
const saveLocks = new Map(); // serializa gravações da mesma conta neste processo
const activeCraftUsers = new Set(); // lock por usuário contra forja simultânea duplicada

function loadGameJson(fileName, fallback) {
  try {
    const p = path.join(STATIC_ROOT, "data", fileName);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (_) {}
  return fallback;
}

const CHARS_DATA = loadGameJson("characters.json", { characters: [] });
const STARS_DATA = loadGameJson("stars.json", { maxStars: 21, unlockFragments: 50, unlockGoldCost: 15000, starCosts: { "1": 50 }, starGoldCosts: { "1": 15000 } });
const FRAG_DATA = loadGameJson("fragment_drops.json", { characters: {} });
const COMBAT_DATA = loadGameJson("combat.json", { defaultAttackIntervalSec: 1.95, attackIntervalByCharacter: {} });
const SKILLS_DATA = loadGameJson("skills.json", { groups: { attack: { cooldownSec: 2.0 }, heal_defense: { cooldownSec: 1.5 }, support: { cooldownSec: 1.5 } }, slotDefaults: [], characterSkillMeta: {} });
const TRAINING_DATA = loadGameJson("training.json", { maxSkillLevel: 150 });
const BALANCE_DATA = loadGameJson("balance.json", {});
const PROGRESSION_DATA = loadGameJson("progression.json", null);
const PACING_DATA = loadGameJson("pacing.json", null);
const ZONES_DATA = loadGameJson("zones.json", null);
const AREAS_INDEX_DATA = loadGameJson("areas/index.json", { areas: [] });
const MONSTERS_DATA = loadGameJson("monsters.json", { monsters: [] });
const DROPS_DATA = loadGameJson("drops.json", {});
const CRAFT_SETS_DATA = loadGameJson("craft_sets.json", { sets: [] });
const CRAFT_RECIPES_DATA = loadGameJson("craft_recipes.json", { recipes: {} });
const CRAFT_MATERIALS_DATA = loadGameJson("craft_materials.json", { materials: [] });
const WorldInstancesModule = require(path.join(__dirname, "worldInstances.js"));
const { extractRankingMetrics, compareRows } = require(path.join(__dirname, "ranking.js"));
const WorldInstances = WorldInstancesModule.WorldInstances;
const WORLD = new WorldInstances({ ttlMs: WorldInstancesModule.DEFAULT_TTL_MS });
const BalanceSystem = require(path.join(STATIC_ROOT, "js", "balanceSystem.js"));
BalanceSystem.init(BALANCE_DATA);
const ProgressionSystem = require(path.join(STATIC_ROOT, "js", "progression.js"));
ProgressionSystem.init(PROGRESSION_DATA, MONSTERS_DATA, DROPS_DATA, PACING_DATA);
const StarSystem = require(path.join(STATIC_ROOT, "js", "starSystem.js"));
StarSystem.init(STARS_DATA);
const FragmentSystem = require(path.join(STATIC_ROOT, "js", "fragmentSystem.js"));
FragmentSystem.init(FRAG_DATA, CHARS_DATA);
const TrainingSystem = require(path.join(STATIC_ROOT, "js", "trainingSystem.js"));
TrainingSystem.init(TRAINING_DATA);
const CraftManager = require(path.join(STATIC_ROOT, "js", "craftManager.js"));
CraftManager.init(CRAFT_SETS_DATA, CRAFT_RECIPES_DATA, CRAFT_MATERIALS_DATA, DROPS_DATA);
const CharacterManager = require(path.join(STATIC_ROOT, "js", "characterManager.js"));
CharacterManager.init(CHARS_DATA);
const TalentSystem = require(path.join(STATIC_ROOT, "js", "talentSystem.js"));
const WorldMaps = require(path.join(STATIC_ROOT, "js", "maps.js"));
if (AREAS_INDEX_DATA && Array.isArray(AREAS_INDEX_DATA.areas)) {
  const areaCfgMap = {};
  for (const a of AREAS_INDEX_DATA.areas) {
    const cfg = loadGameJson(`areas/${a.file}`, null);
    if (cfg && cfg.id) areaCfgMap[cfg.id] = cfg;
  }
  WorldMaps.applyAreaConfigs(areaCfgMap);
}
WorldMaps.hydrateSpawnersFromData(MONSTERS_DATA, BALANCE_DATA, ZONES_DATA);
const OfflineSystem = require(path.join(STATIC_ROOT, "js", "offlineSystem.js"));
OfflineSystem.init({
  ProgressionSystem,
  CharacterManager,
  WorldMaps,
  CraftManager,
  FragmentSystem,
  TrainingSystem,
  TalentSystem,
  BalanceSystem
});

function loadAllTalentsFromDisk() {
  const talentsDir = path.join(STATIC_ROOT, "data", "talents");
  let cfg = null;
  const trees = {};
  try {
    if (fs.existsSync(talentsDir)) {
      for (const entry of fs.readdirSync(talentsDir).sort()) {
        if (!entry.endsWith(".json")) continue;
        const raw = JSON.parse(fs.readFileSync(path.join(talentsDir, entry), "utf8"));
        if (entry === "config.json") {
          cfg = raw;
        } else {
          const cid = String((raw && raw.characterId) || entry.replace(/\.json$/i, ""));
          trees[cid] = raw;
        }
      }
    }
  } catch (err) {
    console.warn("Aviso ao carregar data/talents:", err.message);
  }
  TalentSystem.init(cfg, trees);
  return { cfg, trees };
}
loadAllTalentsFromDisk();

let persistTimer = null;
let persistQueue = Promise.resolve();
const DB_TMP_FILE = `${DB_FILE}.tmp`;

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

const ipRateMap = new Map();

setInterval(() => {
  const cutoffPresence = Date.now() - 60000;
  for (const [k, v] of activePresence.entries()) {
    if ((v.seenAt || 0) < cutoffPresence) activePresence.delete(k);
  }
  const cutoffRate = Date.now() - 300000;
  for (const [k, v] of botActionRateLog.entries()) {
    if ((v.lastActionAt || 0) < cutoffRate) botActionRateLog.delete(k);
  }
  for (const [k, v] of fragDropRateLog.entries()) {
    if ((v.lastDropAt || 0) < cutoffRate) fragDropRateLog.delete(k);
  }
  for (const [k, v] of combatRateLog.entries()) {
    if ((v.lastAttackAt || 0) < cutoffRate) combatRateLog.delete(k);
  }
  const nowMs = Date.now();
  for (const [k, v] of ipRateMap.entries()) {
    if ((v.resetAt || 0) < nowMs) ipRateMap.delete(k);
  }
  WORLD.prune(true);
}, 60000).unref();

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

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

function sanitizeIncomingSave(incomingRaw, prevSave) {
  const sd = stripUnsafeKeys(incomingRaw);
  const maxSkill = Number(TRAINING_DATA.maxSkillLevel || 150);
  sd.level = Math.max(1, Math.min(600, Math.floor(Number(sd.level || 1))));
  sd.stars = Math.max(1, Math.min(21, Math.floor(Number(sd.stars || 1))));
  sd.gold = Math.max(0, Math.floor(Number(sd.gold || 0)));
  if (prevSave) {
    // Proteção anti-tamper contra saltos impossíveis num único sync via DevTools
    const prevLv = Math.max(1, Number(prevSave.level || 1));
    if (sd.level - prevLv > 25) {
      sd.level = prevLv + 25;
    }
    if (sd.trainingByChar && typeof sd.trainingByChar === "object") {
      for (const [cid, blk] of Object.entries(sd.trainingByChar)) {
        if (!blk || typeof blk !== "object") continue;
        const prevBlk = (prevSave.trainingByChar && prevSave.trainingByChar[cid]) || {};
        for (const skId of ["cosmo", "attackSpeed", "melee", "shielding", "dodge"]) {
          if (!blk[skId] || typeof blk[skId] !== "object") continue;
          const prevSkLv = Math.max(1, Number((prevBlk[skId] && prevBlk[skId].level) || 1));
          let curSkLv = Math.max(1, Math.min(maxSkill, Math.floor(Number(blk[skId].level || 1))));
          if (curSkLv - prevSkLv > 20) curSkLv = prevSkLv + 20;
          blk[skId].level = curSkLv;
        }
      }
    }
  }
  if (sd.talentsByChar && typeof sd.talentsByChar === "object") {
    TalentSystem.ensureState(sd, { CharacterManager });
    // Impede que um save editado manualmente aloque mais pontos do que o nível permite
    for (const [cid, entry] of Object.entries(sd.talentsByChar)) {
      if (!entry || typeof entry !== "object") continue;
      const summary = TalentSystem.getCharacterPointsSummary(sd, cid, undefined, { CharacterManager });
      if (entry.spentPoints > summary.totalPoints) {
        entry.ranks = {};
        entry.spentPoints = 0;
      }
    }
  }
  return sd;
}

async function initPostgresIfConfigured() {
  if (!pgPool) return;
  try {
    const schemaPath = path.join(__dirname, "schema.sql");
    if (fs.existsSync(schemaPath)) {
      const sql = fs.readFileSync(schemaPath, "utf8");
      await pgPool.query(sql);
    }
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
  const m = extractRankingMetrics(entry.saveData, { maxSkillLevel: TRAINING_DATA.maxSkillLevel });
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

function signToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, iat: Date.now() })).toString("base64url");
  const sig = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch (_) {
    return null;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  });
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

function getAuthUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const decoded = verifyToken(token);
  return decoded && decoded.u && db.users[decoded.u] ? decoded.u : null;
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

// Sessão de página: o token fica no localStorage do cliente e é espelhado no
// cookie `ss_session` para o servidor liberar a página do jogo só para contas.
function getSessionUser(req) {
  const token = parseCookies(req).ss_session || "";
  const decoded = verifyToken(token);
  return decoded && decoded.u && db.users[decoded.u] ? decoded.u : null;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

let cachedIndexBuildId = null;
let cachedIndexHtml = null;

// Reescreve "?v=..." de scripts/estilos do index.html com o BUILD_ID da build
// em execução. Evita que uma aba/proxy com HTML velho continue pedindo JS velho.
function withBuildCacheBusting(rawContent) {
  if (!BUILD_ID) return rawContent;
  if (cachedIndexBuildId === BUILD_ID && cachedIndexHtml) return cachedIndexHtml;
  const html = rawContent.toString("utf8").replace(
    /\.(js|css)\?v=[^"'\s>]*/g,
    (match, ext) => `.${ext}?v=${BUILD_ID}`
  );
  cachedIndexBuildId = BUILD_ID;
  cachedIndexHtml = Buffer.from(html, "utf8");
  return cachedIndexHtml;
}

function serveStaticFile(reqPath, res, req, bypassGate = false) {
  const cleanPath = reqPath.split("?")[0];
  let rel = cleanPath;
  if (cleanPath === "/" || cleanPath === "/portal" || cleanPath === "/portal/") {
    rel = fs.existsSync(path.join(STATIC_ROOT, "portal.html")) ? "/portal.html" : "/index.html";
  } else if (cleanPath === "/play" || cleanPath === "/play/" || cleanPath === "/game" || cleanPath === "/game/") {
    rel = "/index.html";
  } else if (cleanPath === "/status" || cleanPath === "/status/") {
    rel = "/status.html";
  }

  // Portão de acesso: o jogo só abre para quem tem conta (sessão válida).
  // Sem conta, o visitante volta para o portal com o modal de cadastro/login.
  const normalizedRel = path.posix.normalize(rel.replace(/\\/g, "/"));
  const isGamePage = normalizedRel === "/index.html";
  if (isGamePage && !bypassGate && !getSessionUser(req)) {
    const hasPortal = fs.existsSync(path.join(STATIC_ROOT, "portal.html"));
    if (hasPortal) {
      res.writeHead(302, {
        Location: "/?entrar=1",
        "Cache-Control": "no-store",
        "Set-Cookie": "ss_session=; Path=/; Max-Age=0; SameSite=Lax"
      });
      return res.end();
    }
    return serveStaticFile(cleanPath, res, req, true);
  }
  const fullPath = path.normalize(path.join(STATIC_ROOT, rel));
  if (!fullPath.startsWith(STATIC_ROOT)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(fullPath, (err, rawContent) => {
    if (err) {
      res.writeHead(404);
      return res.end("Not found");
    }
    // HTML do jogo: troca o "?v=..." de todo .js/.css pelo BUILD_ID atual.
    // Assim, mesmo que algum proxy/CDN tenha guardado o HTML antigo, um
    // simples reload (ou o reload automático) baixa os arquivos da build nova.
    const content = rel === "/index.html" ? withBuildCacheBusting(rawContent) : rawContent;
    const ext = path.extname(fullPath).toLowerCase();
    // Imagens: revalidação (no-cache + ETag/Last-Modified). Nunca "max-age longo":
    // sheets corrigidas ficavam presas 24h no cache do navegador (xadrez no sprite).
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Cache-Control": ext === ".png" ? "no-cache" : "no-store, no-cache, must-revalidate"
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    });
    return res.end();
  }

  const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
  const urlPath = reqUrl.pathname;

  try {
    if (urlPath === "/api/version" && req.method === "GET") {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      return sendJson(res, 200, getVersionPayload());
    }

    if (urlPath === "/api/health" && req.method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        serverTime: Date.now(),
        version: BUILD_ID,
        startedAt: SERVER_STARTED_AT,
        database: pgPool ? "postgresql" : "json",
        onlineCount: Math.max(activePresence.size, WORLD.players.size),
        totalAccounts: Object.keys(db.users).length,
        instances: {
          channels: WorldInstancesModule.listChannels(),
          pve: WorldInstancesModule.PVE_CHANNELS.length,
          pvp: WorldInstancesModule.PVP_CHANNELS.length,
          players: WORLD.players.size
        }
      });
    }

    if (urlPath === "/api/auth/register" && req.method === "POST") {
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

    if (urlPath === "/api/auth/login" && req.method === "POST") {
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

    if (urlPath === "/api/save" && req.method === "GET") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const entry = db.saves[username];
      return sendJson(res, 200, {
        saveData: entry ? entry.saveData : null,
        serverTime: entry ? entry.serverTime : Date.now()
      });
    }

    if (urlPath === "/api/save" && req.method === "POST") {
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
        if (Object.prototype.hasOwnProperty.call(body, "expectedServerTime") && body.expectedServerTime !== revision) {
          return { conflict: true };
        }
        const sanitized = sanitizeIncomingSave(body.saveData, oldEntry && oldEntry.saveData);
        sanitized.accountName = username; // identidade sempre vem do token
        const now = Math.max(Date.now(), (Number(revision) || 0) + 1);
        const entry = { saveData: sanitized, serverTime: now };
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
        return { serverTime: now };
      });
      saveLocks.set(username, task);
      try {
        const result = await task;
        if (result.conflict) return sendJson(res, 409, { error: "O progresso da conta mudou em outra sessão. Exporte seu progresso local e recarregue." });
        return sendJson(res, 200, { ok: true, serverTime: result.serverTime });
      } finally {
        if (saveLocks.get(username) === task) saveLocks.delete(username);
      }
    }

    if (urlPath === "/api/offline-progress" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });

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

    if (urlPath === "/api/bot/action" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const actionType = String(body.actionType || "");
      const now = Date.now();
      let rec = botActionRateLog.get(username);
      if (!rec) {
        rec = { lastActionAt: 0, cooldowns: {} };
        botActionRateLog.set(username, rec);
      }
      // Limite global mínimo entre ações automatizadas (120ms)
      if (now - rec.lastActionAt < 120) {
        return sendJson(res, 429, { error: "Limite de taxa excedido para ações do bot." });
      }
      const minCooldowns = {
        attack: 360,
        skill: Math.max(900, Number(body.cooldown || 1.8) * 800),
        potion: Math.max(900, Number(body.cooldown || 1) * 900)
      };
      const key = actionType === "skill" ? `skill_${body.slot}` : (actionType === "potion" ? `pot_${body.itemId}` : actionType);
      const readyAt = rec.cooldowns[key] || 0;
      if (now < readyAt) {
        return sendJson(res, 429, { error: "Cooldown da ação ainda ativo no servidor." });
      }
      rec.lastActionAt = now;
      rec.cooldowns[key] = now + (minCooldowns[actionType] || 300);
      return sendJson(res, 200, { ok: true, serverTime: now });
    }

    if (urlPath === "/api/combat/hit" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "pegasus");
      const stance = String(body.stance || "balanced");
      if (!["full_attack", "balanced", "defensive"].includes(stance)) {
        return sendJson(res, 400, { error: "Postura de combate inválida." });
      }
      const intervalSec = Number((COMBAT_DATA.attackIntervalByCharacter || {})[charId] || COMBAT_DATA.defaultAttackIntervalSec || 1.95);
      const minIntervalMs = Math.max(750, Math.round(intervalSec * 800));
      const now = Date.now();
      let rec = combatRateLog.get(username);
      if (!rec) {
        rec = { lastAttackAt: 0, skillReadyAt: {}, groupReadyAt: {} };
        combatRateLog.set(username, rec);
      }
      if (now - rec.lastAttackAt < minIntervalMs) {
        return sendJson(res, 429, { error: "Intervalo de ataque abaixo do permitido pelo servidor.", retryInMs: minIntervalMs - (now - rec.lastAttackAt) });
      }
      rec.lastAttackAt = now;
      const stanceDef = (COMBAT_DATA.stances && COMBAT_DATA.stances[stance]) || { dmgMult: 1.0 };
      const mobDef = (MONSTERS_DATA.monsters || []).find((m) => m.id === body.monsterId) || { def: Number(body.defenderDef || 0) };
      const playerAtk = Math.max(1, Number(body.attackerAtk || body.damage || 18));
      const roll = BalanceSystem.computeDamage({
        attackerAtk: playerAtk,
        defenderDef: Number(mobDef.def || 0),
        stanceMult: Number(stanceDef.dmgMult || 1.0),
        isCrit: Boolean(body.isCrit)
      });
      return sendJson(res, 200, {
        ok: true,
        acceptedDamage: roll.damage,
        authoritativeDamage: roll.damage,
        breakdown: roll,
        stance,
        serverTime: now
      });
    }

    if (urlPath === "/api/combat/defend" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const mob = (MONSTERS_DATA.monsters || []).find((m) => m.id === body.monsterId);
      const regionId = String(body.regionId || (mob && mob.regionId) || "sanctuary_athena");
      const mobAtk = mob ? Number(mob.atk) : Math.max(1, Number(body.monsterAtk || 10));
      const playerLv = Math.max(1, Number(body.playerLevel || 1));
      const playerDef = Math.max(0, Number(body.playerDef || 8));
      const playerMaxHp = Math.max(1, Number(body.playerMaxHp || 250));
      const isBoss = mob ? Boolean(mob.isBoss) : Boolean(body.isBoss);
      const maxHitPctHp = BalanceSystem.getMaxHitPctForContext(playerLv, { isBoss, regionId });
      const roll = BalanceSystem.computeDamage({
        attackerAtk: mobAtk,
        defenderDef: playerDef,
        mitigation: Number(body.mitigation || 0),
        targetMaxHp: playerMaxHp,
        maxHitPctHp
      });
      const invuln = BalanceSystem.isHeavyHitForInvuln(roll.damage, playerMaxHp);
      return sendJson(res, 200, {
        ok: true,
        authoritativeDamage: roll.damage,
        maxHitPctHp,
        invulnerability: invuln,
        breakdown: roll,
        serverTime: Date.now()
      });
    }

    if (urlPath === "/api/combat/skill" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "pegasus");
      const slot = Math.floor(Number(body.slot || 0));
      const charDef = (CHARS_DATA.characters || []).find((c) => c.id === charId);
      if (!charDef || !Array.isArray(charDef.skills) || !charDef.skills[slot]) {
        return sendJson(res, 400, { error: "Skill ou personagem inválido." });
      }
      const baseSk = charDef.skills[slot];
      const slotDef = (SKILLS_DATA.slotDefaults || [])[slot] || {};
      const meta = ((SKILLS_DATA.characterSkillMeta || {})[charId] || {})[String(slot)] || {};
      const groupId = String(meta.group || slotDef.group || "attack");
      const cdSec = Number(baseSk.cooldown || 3);
      const groupCdSec = Number(((SKILLS_DATA.groups || {})[groupId] || {}).cooldownSec || 1.8);
      const now = Date.now();
      let rec = combatRateLog.get(username);
      if (!rec) {
        rec = { lastAttackAt: 0, skillReadyAt: {}, groupReadyAt: {} };
        combatRateLog.set(username, rec);
      }
      const slotReady = rec.skillReadyAt[slot] || 0;
      const groupReady = rec.groupReadyAt[groupId] || 0;
      if (now < slotReady || now < groupReady) {
        return sendJson(res, 429, {
          error: "Cooldown individual ou de grupo ainda ativo.",
          retryInMs: Math.max(slotReady - now, groupReady - now)
        });
      }
      rec.skillReadyAt[slot] = now + Math.round(cdSec * 850);
      rec.groupReadyAt[groupId] = now + Math.round(groupCdSec * 850);
      return sendJson(res, 200, {
        ok: true,
        slot,
        group: groupId,
        serverTime: now
      });
    }

    if (urlPath === "/api/characters/drop-validate" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const fragmentId = String(body.fragmentId || "");
      const qty = Math.max(1, Math.min(10, Math.floor(Number(body.qty || 1))));
      const charDef = (CHARS_DATA.characters || []).find((c) => c.fragmentId === fragmentId);
      if (!charDef) return sendJson(res, 400, { error: "Fragmento inválido." });

      const now = Date.now();
      let rec = fragDropRateLog.get(username);
      if (!rec) {
        rec = { lastDropAt: 0, byFrag: {} };
        fragDropRateLog.set(username, rec);
      }
      const lastFragAt = (rec.byFrag && rec.byFrag[fragmentId]) || 0;
      if (now - lastFragAt < 400) {
        return sendJson(res, 429, { error: "Taxa de drops de fragmento muito alta." });
      }
      rec.lastDropAt = now;
      if (!rec.byFrag) rec.byFrag = {};
      rec.byFrag[fragmentId] = now;

      const entry = db.saves[username];
      // Não crie um save parcial antes da primeira sincronização do personagem.
      if (!entry || !entry.saveData) return sendJson(res, 200, { ok: true, fragmentId, count: qty });
      if (!entry.saveData.fragments) entry.saveData.fragments = {};
      entry.saveData.fragments[fragmentId] = (Number(entry.saveData.fragments[fragmentId]) || 0) + qty;
      entry.updatedAt = now;
      db.saves[username] = entry;
      persistDb();
      return sendJson(res, 200, { ok: true, fragmentId, count: entry.saveData.fragments[fragmentId] });
    }

    if (urlPath === "/api/characters/unlock" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "");
      const charDef = (CHARS_DATA.characters || []).find((c) => c.id === charId);
      if (!charDef) return sendJson(res, 400, { error: "Personagem inexistente." });

      const entry = db.saves[username];
      if (!entry || !entry.saveData) return sendJson(res, 400, { error: "Save não encontrado." });
      const saveData = entry.saveData;
      if (!saveData.characters) saveData.characters = {};
      if (!saveData.fragments) saveData.fragments = {};
      if (saveData.characters[charId]?.unlocked) {
        return sendJson(res, 400, { error: "Personagem já desbloqueado." });
      }
      const cost = Number(charDef.unlockFragments || STARS_DATA.unlockFragments || 50);
      const goldCost = Number(charDef.unlockGoldCost || STARS_DATA.unlockGoldCost || 15000);
      const have = Number(saveData.fragments[charDef.fragmentId] || 0);
      const haveGold = Math.max(0, Number(saveData.gold || 0));
      if (have < cost) {
        return sendJson(res, 400, { error: `Fragmentos insuficientes (${have}/${cost}).` });
      }
      if (haveGold < goldCost) {
        return sendJson(res, 400, { error: `Moedas insuficientes (${haveGold}/${goldCost}).` });
      }
      saveData.fragments[charDef.fragmentId] = have - cost;
      saveData.gold = haveGold - goldCost;
      saveData.characters[charId] = Object.assign({}, saveData.characters[charId], { unlocked: true, stars: 1 });
      entry.updatedAt = Date.now();
      persistDb();
      return sendJson(res, 200, {
        ok: true,
        charId,
        stars: 1,
        goldSpent: goldCost,
        remainingGold: saveData.gold,
        remainingFragments: saveData.fragments[charDef.fragmentId]
      });
    }

    if (urlPath === "/api/characters/evolve" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      const body = await readBody(req);
      const charId = String(body.charId || "");
      const charDef = (CHARS_DATA.characters || []).find((c) => c.id === charId);
      if (!charDef) return sendJson(res, 400, { error: "Personagem inexistente." });

      const entry = db.saves[username];
      if (!entry || !entry.saveData) return sendJson(res, 400, { error: "Save não encontrado." });
      const saveData = entry.saveData;
      if (!saveData.characters) saveData.characters = {};
      if (!saveData.fragments) saveData.fragments = {};
      const cState = saveData.characters[charId] || { unlocked: Boolean(charDef.unlockedByDefault), stars: charDef.unlockedByDefault ? 1 : 0 };
      if (!cState.unlocked) return sendJson(res, 400, { error: "Personagem bloqueado." });

      const curStars = Math.max(1, Number(cState.stars || 1));
      const maxStars = Number(STARS_DATA.maxStars || 21);
      if (curStars >= maxStars) return sendJson(res, 400, { error: "Estrela máxima alcançada." });
      const cost = Number((STARS_DATA.starCosts || {})[String(curStars + 1)] || 0);
      const goldCost = Number((STARS_DATA.starGoldCosts || {})[String(curStars + 1)] || 5000);
      if (cost <= 0) return sendJson(res, 400, { error: "Custo de evolução inválido." });

      const have = Number(saveData.fragments[charDef.fragmentId] || 0);
      const haveGold = Math.max(0, Number(saveData.gold || 0));
      if (have < cost) {
        return sendJson(res, 400, { error: `Fragmentos insuficientes (${have}/${cost}).` });
      }
      if (haveGold < goldCost) {
        return sendJson(res, 400, { error: `Moedas insuficientes (${haveGold}/${goldCost}).` });
      }
      saveData.fragments[charDef.fragmentId] = have - cost;
      saveData.gold = haveGold - goldCost;
      cState.stars = curStars + 1;
      saveData.characters[charId] = cState;
      if (saveData.saintId === charId) saveData.stars = cState.stars;
      entry.updatedAt = Date.now();
      persistDb();
      return sendJson(res, 200, {
        ok: true,
        charId,
        newStars: cState.stars,
        goldSpent: goldCost,
        remainingGold: saveData.gold,
        remainingFragments: saveData.fragments[charDef.fragmentId]
      });
    }

    if (urlPath === "/api/craft/forge" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Forja já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });

        const body = await readBody(req);
        const setId = String(body.setId || "");
        const slotKey = String(body.slotKey || "");
        const mode = body.mode === "full_set" ? "full_set" : "piece";
        const qty = Math.max(1, Math.min(24, Number(body.qty || 1)));
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);

        const opts = {
          nearMu: Boolean(body.nearMu),
          playerLevel: Number(saveData.level || 1)
        };
        const result = mode === "full_set"
          ? CraftManager.craftFullSet(saveData, setId, opts)
          : CraftManager.craftItem(saveData, setId, slotKey, qty, opts);

        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          items: result.items,
          hasHighlight: Boolean(result.hasHighlight),
          consumedGold: result.consumedGold,
          consumedMaterials: result.consumedMaterials,
          goldRemaining: saveData.gold,
          materials: saveData.materials,
          inventory: saveData.inventory,
          equipment: saveData.equipment,
          craftStats: saveData.craftStats
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }

    if (urlPath === "/api/craft/upgrade-rarity" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Operação de oficina já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const body = await readBody(req);
        const itemId = String(body.itemId || "");
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);
        const result = CraftManager.upgradeItemRarity(saveData, itemId);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          item: result.item,
          location: result.location,
          prevRarity: result.prevRarity,
          newRarity: result.newRarity,
          goldSpent: result.goldSpent,
          goldRemaining: saveData.gold,
          craftStats: saveData.craftStats
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }

    if (urlPath === "/api/craft/enhance" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Operação de oficina já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const body = await readBody(req);
        const itemId = String(body.itemId || "");
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);
        const result = CraftManager.enhanceItem(saveData, itemId);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          item: result.item,
          location: result.location,
          prevLevel: result.prevLevel,
          newLevel: result.newLevel,
          goldSpent: result.goldSpent,
          goldRemaining: saveData.gold,
          craftStats: saveData.craftStats
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }

    if (urlPath === "/api/craft/transmute" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Não autenticado." });
      if (activeCraftUsers.has(username)) {
        return sendJson(res, 429, { error: "Operação de oficina já em andamento. Aguarde um instante." });
      }
      activeCraftUsers.add(username);
      try {
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const body = await readBody(req);
        const setId = String(body.setId || "");
        const fromTier = Number(body.fromTier || 0);
        const count = Math.max(1, Math.min(100, Math.floor(Number(body.count || 1))));
        const saveData = entry.saveData;
        CraftManager.ensureState(saveData);
        const result = CraftManager.transmuteMaterial(saveData, setId, fromTier, count);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason, reasonCode: result.reasonCode });
        }
        entry.updatedAt = Date.now();
        persistDb();
        return sendJson(res, 200, {
          ok: true,
          setId: result.setId,
          fromMatId: result.fromMatId,
          toMatId: result.toMatId,
          fromMatName: result.fromMatName,
          toMatName: result.toMatName,
          consumedCount: result.consumedCount,
          gainedCount: result.gainedCount,
          goldSpent: result.goldSpent,
          goldRemaining: saveData.gold,
          materials: saveData.materials
        });
      } finally {
        activeCraftUsers.delete(username);
      }
    }

    if (urlPath === "/api/talents/confirm" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Autenticação necessária." });
      if (activeCraftUsers.has(username)) return sendJson(res, 429, { error: "Operação em andamento." });
      activeCraftUsers.add(username);
      try {
        const body = await readBody(req);
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const saveData = entry.saveData;
        CharacterManager.ensureState(saveData);
        TalentSystem.ensureState(saveData, { CharacterManager });
        const charId = String(body.charId || saveData.saintId || "pegasus");
        const result = TalentSystem.confirmAllocations(
          saveData,
          charId,
          body.draftAdditions || {},
          undefined,
          { CharacterManager }
        );
        if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
        entry.serverTime = Date.now();
        await pgPersistSave(username, entry);
        persistDb();
        return sendJson(res, 200, Object.assign({ serverTime: entry.serverTime }, result));
      } finally {
        activeCraftUsers.delete(username);
      }
    }

    if (urlPath === "/api/talents/reset" && req.method === "POST") {
      const username = getAuthUser(req);
      if (!username) return sendJson(res, 401, { error: "Autenticação necessária." });
      if (activeCraftUsers.has(username)) return sendJson(res, 429, { error: "Operação em andamento." });
      activeCraftUsers.add(username);
      try {
        const body = await readBody(req);
        const entry = db.saves[username];
        if (!entry || !entry.saveData) return sendJson(res, 404, { error: "Save não encontrado." });
        const saveData = entry.saveData;
        CharacterManager.ensureState(saveData);
        TalentSystem.ensureState(saveData, { CharacterManager });
        const charId = String(body.charId || saveData.saintId || "pegasus");
        const result = TalentSystem.resetCharacterTree(
          saveData,
          charId,
          undefined,
          { CharacterManager }
        );
        if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
        entry.serverTime = Date.now();
        await pgPersistSave(username, entry);
        persistDb();
        return sendJson(res, 200, Object.assign({ serverTime: entry.serverTime }, result));
      } finally {
        activeCraftUsers.delete(username);
      }
    }

    if (urlPath === "/api/presence" && req.method === "POST") {
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      const account = authUser || String(body.account || body.username || "").slice(0, 24) || "Convidado";
      const name = String(body.name || body.characterName || "Cavaleiro").slice(0, 24);
      activePresence.set(account.toLowerCase() + "|" + name.toLowerCase(), {
        name,
        account,
        saintId: body.saintId || "pegasus",
        level: Number(body.level || 1),
        mapId: String(body.mapId || body.regionId || "sanctuary_athena").slice(0, 48),
        channel: WorldInstancesModule.toChannelId(body.channel),
        channelType: WorldInstancesModule.getChannelDef(body.channel).type,
        x: Number(body.x || 0),
        y: Number(body.y || 0),
        seenAt: Date.now()
      });
      WORLD.sync({
        account,
        name,
        mapId: body.mapId || body.regionId,
        channel: body.channel,
        saintId: body.saintId,
        level: body.level,
        stars: body.stars,
        x: body.x,
        y: body.y,
        dir: body.dir,
        hp: body.hp,
        maxHp: body.maxHp,
        moving: body.moving
      });
      const cutoff = Date.now() - 45000;
      for (const [k, v] of activePresence.entries()) {
        if (v.seenAt < cutoff) activePresence.delete(k);
      }
      return sendJson(res, 200, {
        players: Array.from(activePresence.values()),
        channels: WorldInstancesModule.listChannels()
      });
    }

    // ===== Mundo compartilhado: instâncias/canais por mapa =====
    if (urlPath === "/api/world/sync" && req.method === "POST") {
      if (!checkIpRateLimit(req, "world-sync", 600, 10000)) {
        return sendJson(res, 429, { error: "Sincronização de mundo muito rápida." });
      }
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      const account = authUser;
      const result = WORLD.sync({
        account,
        name: body.name || body.characterName,
        mapId: body.mapId || body.regionId,
        channel: body.channel,
        saintId: body.saintId,
        level: body.level,
        stars: body.stars,
        x: body.x,
        y: body.y,
        dir: body.dir,
        hp: body.hp,
        maxHp: body.maxHp,
        moving: body.moving
      });
      if (result && result.full) {
        return sendJson(res, 409, result);
      }
      return sendJson(res, 200, result);
    }

    if (urlPath === "/api/world/attack" && req.method === "POST") {
      if (!checkIpRateLimit(req, "world-attack", 120, 10000)) {
        return sendJson(res, 429, { error: "Ataques muito rápidos." });
      }
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      const account = authUser;
      const result = WORLD.attackPeer({
        attackerAccount: account,
        targetKey: body.targetKey,
        rawDamage: body.damage,
        isSkill: Boolean(body.isSkill),
        skillName: body.skillName || ""
      });
      if (!result.ok) {
        return sendJson(res, result.throttled ? 429 : 400, result);
      }
      return sendJson(res, 200, result);
    }

    if (urlPath === "/api/world/cast" && req.method === "POST") {
      if (!checkIpRateLimit(req, "world-cast", 120, 10000)) {
        return sendJson(res, 200, { ok: true, throttled: true });
      }
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      const account = authUser;
      const result = WORLD.recordCast({
        account,
        fxSheet: body.fxSheet,
        fxRow: body.fxRow,
        color: body.color,
        x: body.x,
        y: body.y,
        tx: body.tx,
        ty: body.ty
      });
      return sendJson(res, 200, result);
    }

    if (urlPath === "/api/world/channels" && req.method === "GET") {
      const mapId = String(reqUrl.searchParams.get("mapId") || reqUrl.searchParams.get("regionId") || "sanctuary_athena").slice(0, 48);
      const entry = WORLD.players.get(
        WorldInstancesModule.WorldInstances.keyOf(
          String(reqUrl.searchParams.get("account") || ""),
          String(reqUrl.searchParams.get("name") || "")
        )
      );
      let current = null;
      if (entry) current = entry.channel;
      if (!current) {
        // Sem identificação explícita: devolve apenas a população das instâncias.
        WORLD.prune(true);
      }
      return sendJson(res, 200, {
        mapId,
        current,
        channels: WORLD.summary(mapId),
        total: WorldInstancesModule.listChannels().length,
        pve: WorldInstancesModule.PVE_CHANNELS.length,
        pvp: WorldInstancesModule.PVP_CHANNELS.length
      });
    }

    if (urlPath === "/api/world/leave" && req.method === "POST") {
      const body = await readBody(req);
      const authUser = getAuthUser(req);
      if (!authUser) return sendJson(res, 401, { error: "Autenticação necessária." });
      WORLD.remove(authUser);
      return sendJson(res, 200, { ok: true, online: WORLD.players.size });
    }

    if (urlPath === "/api/leaderboard" && req.method === "GET") {
      const catParam = String(reqUrl.searchParams.get("category") || "level").trim();
      const validCategories = {
        level: { key: "level", label: "Level", field: "level" },
        cosmo: { key: "cosmo", label: "Magic Level", field: "cosmoLevel" },
        attackSpeed: { key: "attackSpeed", label: "Vel. de Ataque", field: "attackSpeedLevel" },
        melee: { key: "melee", label: "Combate", field: "meleeLevel" },
        shielding: { key: "shielding", label: "Defesa (Shield)", field: "shieldingLevel" },
        dodge: { key: "dodge", label: "Esquiva", field: "dodgeLevel" },
        pvp: { key: "pvp", label: "PvP (Abates)", field: "pvpKills" }
      };
      const catDef = validCategories[catParam] || validCategories.level;
      const limit = Math.max(5, Math.min(100, Number(reqUrl.searchParams.get("limit") || 50)));
      const authUser = getAuthUser(req);
      const onlineNames = new Set();
      for (const p of activePresence.values()) {
        if (p.account) onlineNames.add(String(p.account).toLowerCase());
        if (p.name) onlineNames.add(String(p.name).toLowerCase());
      }

      const list = Object.entries(db.saves).map(([u, entry]) => {
        const m = extractRankingMetrics(entry.saveData, { maxSkillLevel: TRAINING_DATA.maxSkillLevel });
        const displayName = (entry.saveData && entry.saveData.playerName) ? String(entry.saveData.playerName).slice(0, 24) : u;
        return {
          account: u,
          name: displayName,
          saintId: m.saintId,
          level: m.level,
          stars: m.stars,
          prestige: m.prestige,
          cosmoLevel: m.cosmoLevel,
          attackSpeedLevel: m.attackSpeedLevel,
          meleeLevel: m.meleeLevel,
          shieldingLevel: m.shieldingLevel,
          dodgeLevel: m.dodgeLevel,
          value: m[catDef.field],
          online: onlineNames.has(u.toLowerCase()) || onlineNames.has(displayName.toLowerCase())
        };
      });

      list.sort(compareRows(catDef.field));

      let myRank = null;
      const ranked = list.map((row, idx) => {
        const out = Object.assign({ rank: idx + 1 }, row);
        if (authUser && row.account === authUser) myRank = out;
        return out;
      });

      return sendJson(res, 200, {
        category: catDef.key,
        categoryLabel: catDef.label,
        categories: Object.values(validCategories).map((c) => ({ key: c.key, label: c.label })),
        leaderboard: ranked.slice(0, limit).map((row) => Object.assign({}, row)),
        myRank: myRank ? Object.assign({}, myRank) : null,
        serverStats: {
          onlineCount: activePresence.size,
          totalAccounts: Object.keys(db.users).length,
          totalRanked: ranked.length
        }
      });
    }

    if (urlPath === "/api/chat" && req.method === "GET") {
      const channelParam = reqUrl.searchParams.get("channel");
      const validChannels = new Set(["general", "help", "trade"]);
      if (channelParam && validChannels.has(channelParam)) {
        const filtered = db.chat.filter((m) => (m.channel || "general") === channelParam);
        return sendJson(res, 200, { channel: channelParam, messages: filtered.slice(-30) });
      }
      return sendJson(res, 200, { channel: "all", messages: db.chat.slice(-40) });
    }

    if (urlPath === "/api/chat" && req.method === "POST") {
      if (!checkIpRateLimit(req, "chat", 12, 30000)) {
        return sendJson(res, 429, { error: "Devagar no chat! Aguarde alguns segundos." });
      }
      const body = await readBody(req);
      const name = String(body.name || "Cavaleiro").slice(0, 24);
      const text = String(body.text || "").trim().slice(0, 140);
      const rawCh = String(body.channel || "general");
      const channel = ["general", "help", "trade"].includes(rawCh) ? rawCh : "general";
      if (text) {
        const chatMsg = { name, text, channel, ts: Date.now() };
        db.chat.push(chatMsg);
        if (db.chat.length > 120) db.chat = db.chat.slice(-120);
        persistDb();
        pgPersistChat(chatMsg);
      }
      const filtered = db.chat.filter((m) => (m.channel || "general") === channel);
      return sendJson(res, 200, { channel, messages: filtered.slice(-30) });
    }

    // Navegação autenticada sem cookies: navegadores podem bloquear cookies em
    // iframes. O token vai apenas no corpo POST (nunca na URL) e o mesmo
    // portão de contas é aplicado antes de servir o HTML.
    if (SERVE_STATIC && urlPath === "/play" && req.method === "POST") {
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
        return sendJson(res, 401, { error: "Sessão inválida. Entre novamente." });
      }
      return serveStaticFile("/play", res, req, true);
    }

    if (SERVE_STATIC && !urlPath.startsWith("/api/")) {
      return serveStaticFile(urlPath, res, req);
    }

    return sendJson(res, 404, { error: "Rota não encontrada." });
  } catch (err) {
    return sendJson(res, 500, { error: err.message });
  }
});

process.on("SIGINT", () => { flushPersistDbSync(); if (pgPool) pgPool.end().catch(() => {}); process.exit(0); });
process.on("SIGTERM", () => { flushPersistDbSync(); if (pgPool) pgPool.end().catch(() => {}); process.exit(0); });

initPostgresIfConfigured().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`Saint Seiya Idle MMORPG Server rodando em http://${HOST}:${PORT} (${pgPool ? "PostgreSQL" : "JSON"})`);
  });
}).catch(() => {
  console.error("Inicialização interrompida para não usar banco temporário no lugar do PostgreSQL.");
  process.exitCode = 1;
  if (pgPool) pgPool.end().catch(() => {});
});
