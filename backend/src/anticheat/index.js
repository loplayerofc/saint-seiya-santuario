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
const { createDungeonGuard } = require("./dungeonGuard");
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
const DUNGEON_GUARD = createDungeonGuard({
  DungeonSystem: G.DungeonSystem,
  WorldMaps,
  xpReq: (lv) => Math.max(1, Math.floor(Number(ProgressionSystem && ProgressionSystem.getXpRequired ? ProgressionSystem.getXpRequired(lv) : lv * 120)))
});

const KILL_LEDGER = createKillLedger({
  riftGuard: RIFT_GUARD,
  dungeonGuard: DUNGEON_GUARD,
  AwakeningSystem,
  awakening: AWAKENING_DATA,
  WorldMaps,
  ProgressionSystem,
  CraftManager,
  drops: DROPS_DATA,
  xpRateMult: BROWSER_CFG.xpRateMult,
  regionMinLevel: (rid) => SAVE_GUARD.regionMinLevel(rid),
  tuning: {
    streakWindowSec: Number((BROWSER_CFG.KILL_STREAK || {}).windowSec) || 8,
    streakStep: Number((BROWSER_CFG.KILL_STREAK || {}).step) || 0.008,
    streakMaxSteps: Number((BROWSER_CFG.KILL_STREAK || {}).maxSteps) || 40
  }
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
 * Proezas de Combate (atributos): validação server-side (padrão do projeto).
 *  - níveis 1–10 (MAX_LEVEL) e só proezas do repertório do próprio Cavaleiro;
 *  - total investido (custo cumulativo: nível L vale L(L-1)/2) nunca acima dos
 *    pontos CONQUISTADOS (earned); níveis forjados são CORTADOS;
 *  - earned cresce limitado pelo tempo decorrido (~1 ponto/50 s de caça real;
 *    o teto é folgado para nunca punir o jogador honesto);
 *  - avail coerente = earned − investido (nunca negativo).
 */
const PROEZA_PTS_PER_MIN = 0.75; // economia dura: ~1 ponto/80 s de caça real (bate com 260 de progresso)
// Contas criadas ANTES do epoch do reset geral de proezas podem migrar pontos
// legítimos do modelo antigo; contas novas (pós-epoch) nunca "migram".
const PROEZA_MIGRATION_BEFORE = Date.parse("2026-12-01T00:00:00Z");
function clampProezas(sd, prevSave, meta = {}) {
  const PZS = G.ProezaSystem;
  if (!PZS || !PZS.getDef || !PZS.getAvailable) return;
  const TREE = PZS.TREE || (() => {
    try { return require("../../web-export/js/proezaTreeData.js"); } catch (_) { return null; }
  })();
  const nowMs = Number((meta && meta.now) || Date.now());
  const prevMs = Number((meta && meta.prevServerTime) || nowMs);
  const elapsedSec = Math.max(0, (nowMs - prevMs) / 1000);

  // ---- Árvore de Proezas: valida alocação (ids conhecidos, do repertório do
  // Cavaleiro, CONECTADOS a partir do nó central). Nós órfãos/desconhecidos
  // são descartados e o investimento recalculado pelos nós válidos.
  const treeInvestedBy = {};
  if (sd.proezaTreeByChar && typeof sd.proezaTreeByChar === "object") {
    for (const [cid, alloc] of Object.entries(sd.proezaTreeByChar)) {
      if (!alloc || typeof alloc !== "object") { delete sd.proezaTreeByChar[cid]; continue; }
      if (!TREE) { delete sd.proezaTreeByChar[cid]; continue; }
      const repertoire = new Set(PZS.getAvailable(cid).map((d) => d.id));
      const pre = {};
      for (const [nid, v] of Object.entries(alloc)) {
        if (!v) continue;
        const node = TREE.NODE_BY_ID[nid];
        if (!node || node.id === TREE.START_ID) continue;
        if (node.proId && !repertoire.has(node.proId)) continue; // corrente de outro Cavaleiro
        pre[nid] = 1;
      }
      const valid = TREE.validateAllocation(pre);
      const kept = valid.cleaned;
      // Investido nunca excede os pontos conquistados: podaNos (do mais caro,
      // limpando órfãos) até a conta fechar — jogador honesto nunca é atingido.
      let budgetEarned = Math.max(0, Math.floor(Number((sd.proezaPtsByChar && sd.proezaPtsByChar[cid] && sd.proezaPtsByChar[cid].earned) || 0)));
      let guard = 300;
      let pruned = false;
      while (TREE.investedOf(kept) > budgetEarned && guard-- > 0) {
        let worst = null;
        let worstCost = -1;
        for (const nid of Object.keys(kept)) {
          if (nid === TREE.START_ID) continue;
          const c = TREE.costOf(nid) || 0;
          if (c >= worstCost) { worstCost = c; worst = nid; }
        }
        if (!worst) break;
        delete kept[worst];
        const v2 = TREE.validateAllocation(kept);
        for (const k of Object.keys(kept)) if (!v2.cleaned[k]) delete kept[k];
        pruned = true;
      }
      if ((valid.removed.length || pruned) && meta && meta.accountName) {
        console.warn(`[AntiCheat] ${meta.accountName}: árvore de proezas de ${cid} ajustada (${valid.removed.length} nó(s) inválido(s)${pruned ? ", poda por pontos" : ""})`);
      }
      kept[TREE.START_ID] = 1;
      sd.proezaTreeByChar[cid] = kept;
      treeInvestedBy[cid] = TREE.investedOf(kept);
    }
  }

  // Bloco legado (níveis por proeza) — só conta investido para Cavaleiros
  // SEM árvore (saves pré-migração); com árvore, o investido vem dos nós.
  if (sd.proezasByChar && typeof sd.proezasByChar === "object") {
    for (const [cid, blk] of Object.entries(sd.proezasByChar)) {
      if (!blk || typeof blk !== "object") { delete sd.proezasByChar[cid]; continue; }
      const repertoire = new Set(PZS.getAvailable(cid).map((d) => d.id));
      for (const pid of Object.keys(blk)) {
        const slot = blk[pid];
        if (!slot || typeof slot !== "object" || !repertoire.has(pid)) {
          delete blk[pid];
          continue;
        }
        slot.level = Math.max(1, Math.min(PZS.MAX_LEVEL, Math.floor(Number(slot.level) || 1)));
        delete slot.points;
      }
    }
  }

  if (sd.proezaPtsByChar && typeof sd.proezaPtsByChar === "object") {
    for (const [cid, p] of Object.entries(sd.proezaPtsByChar)) {
      if (!p || typeof p !== "object") { delete sd.proezaPtsByChar[cid]; continue; }
      const blk = (sd.proezasByChar && sd.proezasByChar[cid]) || {};
      const hasTree = Object.prototype.hasOwnProperty.call(treeInvestedBy, cid);
      // Custo escalonado legado: nível L custou L(L-1)/2 pontos
      const legacyInvestedOf = (b) => Object.values(b).reduce((a, s) => {
        const L = Math.max(1, Math.min(PZS.MAX_LEVEL, Math.floor(Number(s && s.level)) || 1));
        return a + (L * (L - 1)) / 2;
      }, 0);
      const prevPts = (prevSave && prevSave.proezaPtsByChar && prevSave.proezaPtsByChar[cid]) || {};
      const prevEarned = Math.max(0, Math.floor(Number(prevPts.earned) || 0));
      const claimedEarned = Math.max(0, Math.floor(Number(p.earned) || 0));
      // MIGRAÇÃO: contas que caçaram ANTES do modelo novo (ou sem bloco no
      // servidor) têm pontos legítimos que o teto de ritmo não conhece —
      // permite até 100 + 1 pt a cada 2 níveis, UMA VEZ. NÃO vale para saves
      // marcados com proezaWipedAt (reset geral) nem para contas CRIADAS
      // depois do epoch (r7: conta nova não "migra" pontos do nada).
      const prevWiped = Boolean(prevSave && prevSave.proezaWipedAt === "2026-12-01");
      const createdAt = Number(meta && meta.accountCreatedAt);
      const isVeteran = !(Number.isFinite(createdAt) && createdAt > PROEZA_MIGRATION_BEFORE);
      const migrationCap = 100 + Math.floor(Math.max(0, Math.floor(Number(sd.level) || 1)) / 2);
      const maxEarned = Math.max(
        prevEarned + (elapsedSec / 60) * PROEZA_PTS_PER_MIN + 2,
        (!prevWiped && isVeteran && prevEarned < claimedEarned) ? Math.min(claimedEarned, migrationCap) : 0
      );
      let earned = claimedEarned;
      if (earned > maxEarned) {
        earned = Math.floor(maxEarned);
        if (meta && meta.accountName) {
          console.warn(`[AntiCheat] ${meta.accountName}: pontos de proeza de ${cid} limitados a ${earned}`);
        }
      }
      // Poda FINAL da árvore com o earned JÁ limitado pelo teto de ritmo
      // (a poda anterior usava o claimed, que pode ser forjado).
      if (hasTree && TREE && earned < (treeInvestedBy[cid] || 0)) {
        const kept = sd.proezaTreeByChar[cid];
        let guard2 = 300;
        while (TREE.investedOf(kept) > earned && guard2-- > 0) {
          let worst = null;
          let worstCost = -1;
          for (const nid of Object.keys(kept)) {
            if (nid === TREE.START_ID) continue;
            const c = TREE.costOf(nid) || 0;
            if (c >= worstCost) { worstCost = c; worst = nid; }
          }
          if (!worst) break;
          delete kept[worst];
          const v2 = TREE.validateAllocation(kept);
          for (const k of Object.keys(kept)) if (!v2.cleaned[k]) delete kept[k];
        }
        treeInvestedBy[cid] = TREE.investedOf(kept);
        if (meta && meta.accountName) {
          console.warn(`[AntiCheat] ${meta.accountName}: árvore de proezas de ${cid} podada para bater com os pontos (${treeInvestedBy[cid]} investidos de ${earned} conquistados)`);
        }
      }
      // Investido nunca excede os pontos conquistados. Para saves com árvore
      // a poda já aconteceu acima; no legado, corta níveis (do maior para o
      // menor) até a conta fechar — jogador honesto nunca é atingido, pois o
      // cliente só investe pontos que vieram de earned.
      if (!hasTree) {
        let guard = 200;
        while (legacyInvestedOf(blk) > earned && guard-- > 0) {
          let best = null;
          let bestLv = 1;
          for (const [pid, s] of Object.entries(blk)) {
            const lv = Math.max(1, Math.floor(Number(s && s.level)) || 1);
            if (lv > bestLv) { bestLv = lv; best = pid; }
          }
          if (!best) break;
          blk[best].level = bestLv - 1;
          if (meta && meta.accountName && guard === 199) {
            console.warn(`[AntiCheat] ${meta.accountName}: níveis de proeza de ${cid} cortados para bater com os pontos`);
          }
        }
      }
      const invested = hasTree ? (treeInvestedBy[cid] || 0) : legacyInvestedOf(blk);
      const claimedAvail = Math.max(0, Math.floor(Number(p.avail) || 0));
      const avail = Math.max(0, Math.min(claimedAvail, earned - invested));
      sd.proezaPtsByChar[cid] = { avail, earned, progress: Math.max(0, Math.min((PZS.PROGRESS_PER_POINT || 150) - 0.1, Number(p.progress) || 0)) };
    }
  }
  // Modelo antigo (equip) já não existe: descarta resíduos
  if (sd.proezaEquipByChar) delete sd.proezaEquipByChar;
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
  DUNGEON_GUARD,
  mergeLedger,
  emptyLedger,
  validateDisplayName,
  levelAfterXp,
  sanitizeIncomingSave,
  isPlausibleFragmentDrop,
  getCombatCaps
};
