"use strict";
/**
 * Anti-trapaça montado com os dados do jogo:
 *  - guarda do save (saveGuard + itemGuard): progresso só até o possível;
 *  - registro de abates (killLedger): teto de XP/ouro/drops do próximo save;
 *  - limites de combate PvP calculados a partir do save do servidor.
 */
const G = require("../game");
const { db } = require("../storage");
const { stripUnsafeKeys } = require("../http");
const { createSaveGuard, validateDisplayName } = require("./saveGuard");
const { createKillLedger, mergeLedger, emptyLedger } = require("./killLedger");
const { createPvpKillGuard } = require("./pvpGuard");
const { createRiftGuard } = require("./riftGuard");
const {
  ProgressionSystem, CharacterManager, AwakeningSystem, WorldMaps, CraftManager, TalentSystem, StarSystem,
  AWAKENING_DATA, PACING_DATA, MONSTERS_DATA, STARS_DATA, CHARS_DATA, DROPS_DATA, FRAG_DATA, BROWSER_CFG
} = G;

const RUNE_SKILLS_BY_CHAR = Object.fromEntries((CHARS_DATA.characters || [])
  .map((c) => [c.id, (Array.isArray(c.skills) ? c.skills : []).map((sk) => sk.id).filter(Boolean)]));

const SAVE_GUARD = createSaveGuard({
  ProgressionSystem,
  AbyssRelics: G.AbyssRelics,
  CharacterManager,
  AwakeningSystem,
  WorldMaps,
  awakening: AWAKENING_DATA,
  pacing: PACING_DATA,
  monsters: MONSTERS_DATA,
  stars: STARS_DATA,
  characters: CHARS_DATA,
  quests: BROWSER_CFG.quests,
  CraftManager,
  consumables: BROWSER_CFG.consumables,
  rarities: BROWSER_CFG.rarities,
  initialState: BROWSER_CFG.initialState ? JSON.parse(JSON.stringify(BROWSER_CFG.initialState)) : null,
  killLedger: true,
  tuning: { xpRateMult: BROWSER_CFG.xpRateMult }
});

// ===== Torre do Abismo: recarga e abates liberados pelo plano de waves =====
const RIFT_GUARD = createRiftGuard({
  RiftSystem: G.RiftSystem,
  AwakeningSystem,
  awakening: AWAKENING_DATA,
  AbyssRelics: G.AbyssRelics,
  WorldMaps,
  regionMinLevel: (rid) => SAVE_GUARD.regionMinLevel(rid)
});

// ===== Registro de abates (anti-trapaça etapa 3b) =====
const KILL_LEDGER = createKillLedger({
  riftGuard: RIFT_GUARD,
  AwakeningSystem,
  awakening: AWAKENING_DATA,
  WorldMaps,
  ProgressionSystem,
  CraftManager,
  drops: DROPS_DATA,
  xpRateMult: BROWSER_CFG.xpRateMult,
  regionMinLevel: (rid) => SAVE_GUARD.regionMinLevel(rid)
});
// ===== Abates PvP que contam no ranking (etapa 3c) =====
const PVP_GUARD = createPvpKillGuard();

/** Nível alcançável a partir do save somando XP extra (para liberar mapas antes do próximo save). */
function levelAfterXp(save, extraXp) {
  let lv = Math.max(1, Math.floor(Number(save && save.level) || 1));
  let left = Math.max(0, Number(save && save.xp) || 0) + Math.max(0, Number(extraXp) || 0);
  for (let guard = 0; guard < 700 && lv < 600; guard++) {
    const need = Math.max(1, Number(ProgressionSystem.getXpRequired(lv)) || 1);
    if (left < need) break;
    left -= need;
    lv += 1;
  }
  return lv;
}

/** Talentos (pontos pelo nível ou recorde) e runas válidas. */
function validateTalentsAndRunes(sd) {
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
  // Runas (Fase C): só runas/skills existentes, sem repetir runa nem skill por personagem
  if (sd.runesByChar !== undefined && G.RuneSystem) {
    G.RuneSystem.sanitize(sd, RUNE_SKILLS_BY_CHAR);
  }
}

/**
 * Proezas de Combate: validação server-side (padrão do projeto).
 *  - nível 1–5 (MAX_LEVEL) e salto de nível limitado pelo tempo decorrido
 *    (evolução legítima é rápida: ~535 pts ≈ 10 min de caça ativa);
 *  - pontos nunca negativos nem acima do necessário para o próximo nível;
 *  - só proezas do repertório do próprio Cavaleiro;
 *  - no máximo 3 equipadas, sem duplicar e só do repertório.
 */
const PROEZA_LEVEL_JUMP_BASE = 2; // caça ativa: 2 níveis de graça + 1 nível a cada 2 min decorridos
function maxProezaLevelReachable(prevLv, elapsedSec) {
  const PZS = G.ProezaSystem;
  const maxLv = PZS && PZS.MAX_LEVEL ? PZS.MAX_LEVEL : 5;
  const prev = Math.max(1, Math.floor(Number(prevLv) || 1));
  const jump = PROEZA_LEVEL_JUMP_BASE + Math.floor(Math.max(0, elapsedSec) / 120);
  return Math.min(maxLv, prev + jump);
}

function clampProezas(sd, prevSave, meta = {}) {
  const PZS = G.ProezaSystem;
  if (!PZS || !PZS.getDef) return;
  const nowMs = Number((meta && meta.now) || Date.now());
  const prevMs = Number((meta && meta.prevServerTime) || nowMs);
  const elapsedSec = Math.max(0, (nowMs - prevMs) / 1000);

  if (sd.proezasByChar && typeof sd.proezasByChar === "object") {
    for (const [cid, blk] of Object.entries(sd.proezasByChar)) {
      if (!blk || typeof blk !== "object") { delete sd.proezasByChar[cid]; continue; }
      const prevBlk = (prevSave && prevSave.proezasByChar && prevSave.proezasByChar[cid]) || {};
      for (const pid of Object.keys(blk)) {
        const slot = blk[pid];
        const def = PZS.getDef(pid);
        if (!slot || typeof slot !== "object" || !def || (def.charId && def.charId !== cid)) {
          delete blk[pid];
          continue;
        }
        const prevLv = Math.max(1, Math.floor(Number((prevBlk[pid] && prevBlk[pid].level) || 1)));
        const maxLv = maxProezaLevelReachable(prevLv, elapsedSec);
        let lv = Math.max(1, Math.min(PZS.MAX_LEVEL, Math.floor(Number(slot.level) || 1)));
        if (lv > maxLv) {
          lv = maxLv;
          if (meta && meta.accountName) {
            console.warn(`[AntiCheat] ${meta.accountName}: proeza ${pid} de ${cid} limitada a Nv.${lv}`);
          }
        }
        slot.level = lv;
        const req = PZS.getPointsRequired(lv);
        slot.points = Math.max(0, Math.min(req > 0 ? req : 0, Number(slot.points) || 0));
      }
    }
  }

  if (sd.proezaEquipByChar && typeof sd.proezaEquipByChar === "object") {
    for (const [cid, arr] of Object.entries(sd.proezaEquipByChar)) {
      if (!Array.isArray(arr)) { delete sd.proezaEquipByChar[cid]; continue; }
      const avail = PZS.getAvailable(cid);
      const ids = arr.slice(0, PZS.MAX_EQUIPPED);
      const seen = new Set();
      sd.proezaEquipByChar[cid] = [0, 1, 2].map((i) => {
        const id = ids[i];
        const ok = id && avail.some((d) => d.id === id) && !seen.has(id);
        if (ok) seen.add(id);
        return ok ? id : null;
      });
    }
  }
}

function sanitizeIncomingSave(incomingRaw, prevSave, meta = {}) {
  const sd = stripUnsafeKeys(incomingRaw);
  delete sd._srv; // estado da guarda: só o servidor escreve
  sd.level = Math.max(1, Math.min(600, Math.floor(Number(sd.level || 1))));
  sd.stars = Math.max(1, Math.min(21, Math.floor(Number(sd.stars || 1))));
  sd.gold = Math.max(0, Math.floor(Number(sd.gold || 0)));
  clampProezas(sd, prevSave, meta);
  // Progresso só até o possível no tempo decorrido (ver backend/src/anticheat/saveGuard.js)
  const result = SAVE_GUARD.guard(sd, prevSave || null, meta);
  // Talentos e runas DEPOIS da guarda: o nível recorde (que libera os pontos após o Despertar)
  // já foi corrigido pelo servidor, então um recorde forjado não libera pontos.
  validateTalentsAndRunes(result.save || sd);
  if (result.flags.length) {
    console.warn(`[AntiCheat] ${meta.accountName || "?"}: ${result.flags.join("; ")}`);
  }
  return result;
}

/** O fragmento pode cair desse monstro/mapa segundo fragment_drops.json? */
function isPlausibleFragmentDrop(fragmentId, monsterRef, regionId) {
  const src = (FRAG_DATA.sources || []).find((x) => x && x.fragmentId === fragmentId);
  if (!src) return false;
  const ref = String(monsterRef || "");
  const mob = (MONSTERS_DATA.monsters || []).find((m) => m.id === ref || m.name === ref) || null;
  const region = String((mob && mob.regionId) || regionId || "");
  for (const r of src.rules || []) {
    if (r.kind === "region" && Array.isArray(r.regions) && r.regions.includes(region)) return true;
    if (r.kind === "boss" && Array.isArray(r.bossNames) && mob && r.bossNames.includes(mob.name)) return true;
    if (r.kind !== "region" && r.kind !== "boss") return true;
  }
  const primary = FRAG_DATA.map500Boss && FRAG_DATA.map500Boss.regionPrimaryChar;
  return Boolean(primary && primary[region] && src.characterId === primary[region]);
}


const COMBAT_CAP_SLOTS = ["helm", "chest", "gauntlets", "greaves", "relic"].map((key) => ({ key }));
const ARMOR_TIER_DEFS = [
  { id: 0, atkMult: 1.0, hpMult: 1.0 }, { id: 1, atkMult: 1.12, hpMult: 1.12 },
  { id: 2, atkMult: 1.26, hpMult: 1.26 }, { id: 3, atkMult: 1.42, hpMult: 1.42 }
];
const combatCapsCache = new Map();
function getCombatCaps(username) {
  const entry = db.saves[username];
  const sd = entry && entry.saveData;
  if (!sd) return { level: 1, stars: 1, saintId: "pegasus", maxHp: 1500, maxHit: 600, pvpAtk: 30, pvpDef: 0, pvpDr: 0, pvpMaxHp: 300 };
  const cached = combatCapsCache.get(username);
  if (cached && cached.key === entry.serverTime) return cached;
  let st = null;
  try {
    const tier = ARMOR_TIER_DEFS[Math.max(0, Math.min(3, Math.floor(Number(sd.tier) || 0)))];
    st = CharacterManager.computeCharacterStats(sd, sd.saintId, tier, COMBAT_CAP_SLOTS, {}, null, undefined, { PS: ProgressionSystem, SS: StarSystem });
  } catch (_) {}
  const lv = Math.max(1, Math.floor(Number(sd.level) || 1));
  const baseHp = st && st.maxHp > 0 ? st.maxHp : 240 + lv * 220;
  const baseAtk = st && st.atk > 0 ? st.atk : 24 + lv * 26;
  // Perfil de PvP calculado no servidor (com sets e talentos): o cliente não
  // consegue inflar a própria DEF nem a redução de dano.
  let full = null;
  try {
    const tier = ARMOR_TIER_DEFS[Math.max(0, Math.min(3, Math.floor(Number(sd.tier) || 0)))];
    full = CharacterManager.computeCharacterStats(sd, sd.saintId, tier, COMBAT_CAP_SLOTS, {}, null, undefined, {
      ProgressionSystem, StarSystem, TalentSystem, CraftManager, ProezaSystem: G.ProezaSystem
    });
  } catch (_) {}
  const caps = {
    key: entry.serverTime,
    pvpAtk: Math.max(1, Math.round((full && full.atk) || baseAtk)),
    pvpDef: Math.max(0, Math.round((full && full.def) || (st && st.def) || 0)),
    pvpDr: Math.max(0, Number((full && full.dmgReductionPct) || 0)),
    pvpMaxHp: Math.max(1, Math.round((full && full.maxHp) || baseHp)),
    level: lv,
    stars: Math.max(1, Math.min(21, Math.floor(Number(sd.stars) || 1))),
    saintId: String(sd.saintId || "pegasus").slice(0, 24),
    // Folga para talentos, constelações, Despertar, buffs e poções.
    maxHp: Math.round(baseHp * 3 + 500),
    maxHit: Math.round(baseAtk * 30 + 200)
  };
  combatCapsCache.set(username, caps);
  return caps;
}

module.exports = {
  SAVE_GUARD,
  KILL_LEDGER,
  PVP_GUARD,
  RIFT_GUARD,
  mergeLedger,
  emptyLedger,
  validateDisplayName,
  levelAfterXp,
  sanitizeIncomingSave,
  isPlausibleFragmentDrop,
  getCombatCaps
};
