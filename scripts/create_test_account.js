#!/usr/bin/env node
"use strict";
/**
 * Conta de TESTE com tudo no máximo que o jogo permite de verdade.
 *
 *   node scripts/create_test_account.js                       → SIMULAÇÃO (mostra o que seria criado)
 *   node scripts/create_test_account.js --confirm CRIAR-CONTA-TESTE
 *        → cria a conta "teste_max" (senha padrão abaixo) no banco do servidor
 *   --usuario NOME     nome de login (3–24: letras, números, _ . -)
 *   --senha SENHA      senha (4–64 caracteres)
 *   --sobrescrever     a conta já existe: troca a senha e substitui o progresso dela
 *
 * Usa o mesmo banco do servidor: PostgreSQL se DATABASE_URL estiver definida,
 * senão backend/data/db.json (ou DATA_DIR).
 *
 * IMPORTANTE: PARE o servidor antes. Ele guarda tudo em memória e regravaria
 * o banco por cima. Rode o script e depois inicie o servidor de novo.
 *
 * O que vem no máximo (sempre pelas regras/funções do próprio jogo):
 *  - Os 5 Cavaleiros liberados, Nv. 600, 21 estrelas e treinos no nível máximo.
 *  - Despertar 20/20 (aura máxima, bônus automático máximo, recorde Nv. 600 e as
 *    mecânicas liberadas), 30 pontos de talento livres em cada Cavaleiro.
 *  - Armadura de Fênix completa, raridade Lendária e +5, equipada; todos os
 *    conjuntos da Ferraria marcados como forjados.
 *  - Atlas Celeste completo (22), 12 Casas + Grande Mestre + títulos, todas as Sagas.
 *  - Todas as Relíquias da Torre no nível máximo; 4 slots de Runa liberados (Nv. 600).
 *  - 5 bilhões de ouro, poções e materiais de sobra para testar compras e a Ferraria.
 * Fica de fora o que não tem caminho no jogo (bônus de talento extra, tier antigo
 * de armadura): a conta mostra o teto real de um jogador.
 */
const path = require("path");

const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const CONFIRM_WORD = "CRIAR-CONTA-TESTE";
const argVal = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? String(args[i + 1]) : def;
};
const confirmed = argVal("--confirm", "") === CONFIRM_WORD;
const overwrite = args.includes("--sobrescrever");
const USERNAME = argVal("--usuario", "teste_max").trim();
const PASSWORD = argVal("--senha", "Santuario600");

const GOLD = 5000000000;
const POTIONS_EACH = 9999;
const MATERIALS_EACH = 999;
const SHARDS = 5000;

function fail(msg) {
  console.error("Erro: " + msg);
  process.exit(1);
}

if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(USERNAME)) fail("usuário deve ter 3–24 caracteres (letras, números, _, ., -).");
if (PASSWORD.length < 4 || PASSWORD.length > 64) fail("senha deve ter entre 4 e 64 caracteres.");

const G = require(path.join(ROOT, "backend", "src", "game.js"));
const { CraftManager, ProezaSystem, TalentSystem, AwakeningSystem, ProgressionSystem, CharacterManager, AbyssRelics, RuneSystem } = G;
const DATA = (f) => require(path.join(ROOT, "web-export", "data", f));

function rngSeq(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Monta o save no máximo a partir do estado inicial do navegador (js/config.js). */
function buildMaxedSave(username, now = Date.now()) {
  const init = G.BROWSER_CFG.initialState;
  if (!init) throw new Error("js/config.js indisponível (estado inicial).");
  const s = JSON.parse(JSON.stringify(init));
  const MAX_LV = ProgressionSystem.getMaxLevel ? ProgressionSystem.getMaxLevel() : 600;
  const xpToNext = ProgressionSystem.getXpRequired(MAX_LV);
  const charIds = (CharacterManager.getAllCharacters ? CharacterManager.getAllCharacters() : DATA("characters.json").characters)
    .map((c) => c.id).filter(Boolean);
  const maxStars = Number(DATA("stars.json").maxStars) || 21;

  s.accountName = username;
  // Regra do jogo: o nome exibido é o do Cavaleiro em uso
  const active = (CharacterManager.getCharacterDef && CharacterManager.getCharacterDef("pegasus")) || null;
  s.playerName = (active && active.name) || s.playerName || "Seiya";
  s.saintId = "pegasus";
  s.level = MAX_LV;
  s.xp = 0;
  s.xpToNext = xpToNext;
  s.stars = maxStars;
  s.tutorialCompleted = true;
  s.starterRosterMigratedV1 = true;
  s.lastSavedAt = now;

  // Cavaleiros: todos liberados, Nv. máximo e estrelas máximas
  s.characters = {};
  for (const id of charIds) s.characters[id] = { unlocked: true, stars: maxStars, level: MAX_LV, xp: 0, xpToNext };

  // Proezas de Combate (atributos): ÁRVORE completa — todas as correntes Nv.10
  s.proezasByChar = {};
  s.proezaTreeByChar = {};
  s.proezaPtsByChar = {};
  for (const id of charIds) {
    s.proezasByChar[id] = {};
    const alloc = { tree_start: 1 };
    let invested = 0;
    for (const d of ProezaSystem.getAvailable(id)) {
      s.proezasByChar[id][d.id] = { level: ProezaSystem.MAX_LEVEL };
      for (let L = 1; L <= ProezaSystem.MAX_LEVEL; L++) alloc[`${d.id}_lv${L}`] = 1;
      invested += ProezaSystem.investedTotal({ proezaTreeByChar: { [id]: alloc } }, id);
    }
    s.proezaTreeByChar[id] = alloc;
    s.proezaPtsByChar[id] = { avail: 0, earned: invested, progress: 0 };
  }

  // Despertar 20/20 (o ritual guarda as 10 últimas entradas do histórico)
  const awCfg = G.AWAKENING_DATA || {};
  const awMax = Number(awCfg.maxAwakeningLevel) || 20;
  const reqLv = Number(awCfg.reqLevel) || MAX_LV;
  const history = [];
  for (let i = awMax - 9; i <= awMax; i++) history.push({ at: now - (awMax - i + 1) * 86400000, level: reqLv, marks: 0 });
  s.awakening = { level: awMax, marks: 0, spent: {}, awakenCount: awMax, awakenedAt: now - 86400000, history, recordLevel: MAX_LV };
  AwakeningSystem.ensureState(s, awCfg);

  // Talentos: pontos livres (30 no Nv. 600) para escolher a build no teste
  s.talentsByChar = {};
  TalentSystem.ensureState(s);
  for (const id of charIds) TalentSystem.ensureCharacterTalentState(s, id);

  // Ferraria: forja Dragão → Fênix pelas regras do jogo e leva Fênix a Lendária +5
  s.gold = 1e15;
  s.inventory = [];
  s.materials = {};
  CraftManager.ensureState(s);
  for (const m of CraftManager.getMaterials()) s.materials[m.id] = 1e9;
  const rng = rngSeq(600);
  for (const set of CraftManager.getSets()) {
    if (!set.craftable || set.starterSet) continue;
    const r = CraftManager.craftFullSet(s, set.id, { ignoreProximity: true, nearMu: true, playerLevel: MAX_LV }, rng);
    if (!r.ok) throw new Error(`Forja de ${set.name}: ${r.reason}`);
  }
  for (const slot of Object.keys(s.equipment)) {
    const it = s.equipment[slot];
    if (!it) continue;
    for (let guard = 0; guard < 10 && CraftManager.upgradeItemRarity(s, it.id).ok; guard++);
    for (let guard = 0; guard < 10 && CraftManager.enhanceItem(s, it.id).ok; guard++);
    delete it._isNew;
  }
  // Peças de outros conjuntos que sobraram na mochila
  s.inventory = s.inventory.filter((it) => it && it.setId === "phoenix");
  for (const it of s.inventory) delete it._isNew;
  s.craftStats.history = [];
  s.gold = GOLD;
  s.shards = SHARDS;
  for (const m of CraftManager.getMaterials()) s.materials[m.id] = MATERIALS_EACH;

  // Poções de sobra
  s.consumables = {};
  for (const c of G.BROWSER_CFG.consumables || []) if (c && c.id) s.consumables[c.id] = POTIONS_EACH;

  // Atlas Celeste completo
  const consts = DATA("meta/constellations.json").constellations || [];
  s.constellations = { shards: {}, completed: [], boosted: {} };
  for (const k of consts) {
    s.constellations.shards[k.id] = Array.isArray(k.stars) ? k.stars.length : 1;
    s.constellations.completed.push(k.id);
  }

  // 12 Casas, Grande Mestre e títulos
  const housesCfg = DATA("meta/houses.json");
  s.houses = { cleared: {}, weekly: {}, grandMaster: { defeated: true, defeatedAt: now - 3600000 }, titlesEarned: [] };
  for (const h of housesCfg.houses || []) s.houses.cleared[h.id] = { count: 1, firstAt: now - 7200000 };
  if (housesCfg.title && housesCfg.title.id) s.houses.titlesEarned.push(housesCfg.title.id);
  if (housesCfg.grandMaster && housesCfg.grandMaster.id) s.houses.titlesEarned.push(housesCfg.grandMaster.id);

  // Todas as Sagas
  const sagasCfg = DATA("meta/sagas.json");
  s.sagas = { chapters: {}, sagaCompleted: [], progress: {} };
  for (const sg of sagasCfg.sagas || []) {
    for (const ch of sg.chapters || []) s.sagas.chapters[ch.id] = { at: now - 3600000 };
    s.sagas.sagaCompleted.push(sg.id);
  }

  // Runas: os slots liberam pelo nível; ficam vazios para escolher no teste
  s.runesByChar = {};
  if (RuneSystem && RuneSystem.ensureState) RuneSystem.ensureState(s);

  // Relíquias da Torre: a posse vem do servidor (_srv.rift.relics)
  const relCfg = AbyssRelics.getConfig();
  const owned = {};
  for (const r of relCfg.list || []) owned[r.id] = relCfg.maxLevel;
  const srvRelics = { owned, essence: 0 };
  s.abyssRelics = AbyssRelics.publicState(srvRelics, null);
  s._srv = { v: 1, at: now, rift: { lastStartAt: 0, runs: 0, cleared: 0, active: null, relics: srvRelics } };

  return s;
}

async function main() {
  const now = Date.now();
  const save = buildMaxedSave(USERNAME, now);
  const eq = Object.values(save.equipment).map((it) => `${it.name} [${it.rarity}]`).join(", ");

  console.log(`Banco: ${process.env.DATABASE_URL ? "PostgreSQL (DATABASE_URL)" : path.join(ROOT, "backend", process.env.DATA_DIR || "data", "db.json")}`);
  console.log(`Conta: ${USERNAME}  ·  Senha: ${PASSWORD}  ·  Personagem: ${save.playerName}`);
  console.log(`Cavaleiros: ${Object.keys(save.characters).join(", ")} — Nv. ${save.level}, ${save.stars} estrelas`);
  console.log(`Despertar ${save.awakening.level} · Atlas ${save.constellations.completed.length} · Casas ${Object.keys(save.houses.cleared).length} · Sagas ${save.sagas.sagaCompleted.length} · Relíquias ${Object.keys(save.abyssRelics.owned).length}`);
  console.log(`Equipado: ${eq}`);
  console.log(`Ouro ${save.gold.toLocaleString("pt-BR")} · ${Object.keys(save.materials).length} materiais ×${MATERIALS_EACH} · ${Object.keys(save.consumables).length} poções ×${POTIONS_EACH}`);

  if (!confirmed) {
    console.log(`\nSIMULAÇÃO: nada foi gravado. Pare o servidor e rode com --confirm ${CONFIRM_WORD}`);
    return;
  }

  const storage = require(path.join(ROOT, "backend", "src", "storage.js"));
  const { hashPassword } = require(path.join(ROOT, "backend", "src", "auth.js"));
  const { db, pgPool } = storage;

  // Nomes de conta são únicos sem diferenciar maiúsculas
  let existing = null;
  if (pgPool) {
    const r = await pgPool.query("SELECT username, created_at FROM users WHERE LOWER(username) = LOWER($1)", [USERNAME]);
    existing = r.rows[0] ? { username: r.rows[0].username, createdAt: Number(r.rows[0].created_at) } : null;
  } else {
    const name = Object.keys(db.users).find((u) => u.toLowerCase() === USERNAME.toLowerCase());
    existing = name ? { username: name, createdAt: Number(db.users[name].createdAt) } : null;
  }
  if (existing && !overwrite) {
    if (pgPool) await pgPool.end();
    fail(`a conta "${existing.username}" já existe. Use outro --usuario ou --sobrescrever.`);
  }
  const username = existing ? existing.username : USERNAME;
  save.accountName = username;
  const userObj = { email: "", passwordHash: hashPassword(PASSWORD), createdAt: existing ? existing.createdAt : now - 60000 };
  const entry = { saveData: save, serverTime: now };

  if (pgPool) {
    await storage.pgPersistUser(username, userObj);
    await storage.pgPersistSave(username, entry);
    await pgPool.end();
  } else {
    db.users[username] = userObj;
    db.saves[username] = entry;
    storage.flushPersistDbSync();
  }
  console.log(`\nPronto: conta "${username}" ${existing ? "atualizada" : "criada"}. Inicie o servidor e entre com a senha acima.`);
}

if (require.main === module) {
  main().catch((err) => fail(err && err.stack ? err.stack : String(err)));
}

module.exports = { buildMaxedSave, CONFIRM_WORD };
