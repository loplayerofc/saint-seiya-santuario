"use strict";
/**
 * Guarda anti-trapaça do salvamento (POST /api/save).
 *
 * O jogo ainda calcula o combate no navegador, então o servidor não sabe
 * exatamente quantos monstros cada jogador matou. Em vez de confiar no save
 * inteiro, o servidor aceita só o progresso POSSÍVEL no tempo que passou desde
 * o último salvamento:
 *
 *  - Nível/XP: até `speedFactor`× mais rápido que a meta MAIS RÁPIDA de cada
 *    faixa em data/pacing.json (targetHoursMin). Com 20×, ir do 1 ao 100 leva
 *    pelo menos ~1,4 h; do 1 ao 600, ~40 h. Jogadores normais nunca encostam.
 *  - Ouro: melhor ouro por monstro perto do nível × kills/h de referência ×
 *    venda de itens × speedFactor.
 *  - Fragmentos: ~30/h de referência × speedFactor; estrelas e desbloqueios só
 *    valem se os fragmentos E o ouro correspondentes foram gastos.
 *  - Missões: cada missão concluída paga seu bônus (níveis, ouro, fragmentos)
 *    uma única vez por Despertar.
 *  - Despertar: no máximo +1 por vez e só se o nível 600 era alcançável.
 *  - Itens, materiais e poções: ver backend/src/anticheat/itemGuard.js (custos de forja,
 *    aprimoramento e compras locais entram no orçamento de ouro).
 *  - Registro de abates (etapa 3b, backend/src/anticheat/killLedger.js): o navegador
 *    informa cada abate; o XP, o ouro, os materiais e as poções do save não
 *    podem passar do que esses abates (+ missões, vendas) permitem. Os tetos
 *    por tempo acima continuam valendo junto, como segunda barreira.
 *
 * O tempo não usado fica num "banco" (até 6 h), para que recompensas grandes
 * de uma vez (missão, baú, venda em massa) não sejam cortadas.
 *
 * Valores acima do possível são CORTADOS (não rejeitados): o progresso
 * legítimo nunca é perdido e o cliente recebe `corrections` para se alinhar.
 * O estado da guarda fica em `saveData._srv` (somente o servidor escreve).
 */

const { createItemGuard } = require("./itemGuard.js");
const { emptyLedger, nextMatDebt } = require("./killLedger.js");

const DEFAULT_TUNING = {
  speedFactor: 20,
  bankCapSec: 6 * 3600,
  newAccountBankSec: 120,
  legacyBankSec: 30 * 60,
  graceLevels: 1,
  killsPerHourRef: 900,
  goldSellFactor: 1.6,
  flatGold: 3000,
  fragPerHourRef: 30,
  flatFrag: 5,
  questExtraLevels: 1,
  // Registro de abates (etapa 3b): crédito que sobra decai a cada save, para
  // que a folga das estimativas máximas não vire um estoque para trapaça.
  ledgerCarry: 0.7,
  ledgerFlatXpPct: 0.01, // 1% do nível por save (arredondamentos)
  ledgerFlatGold: 500,
  xpRateMult: 1
};

const RESERVED_NAME_PARTS = [
  "admin", "adm", "administrador", "moderador", "moderator", "suporte", "support",
  "staff", "oficial", "official", "sistema", "system", "dev", "developer", "owner",
  "grande mestre", "grandmaster", "athena", "atena"
];
const RESERVED_NAME_EXACT = ["gm", "mod", "game master", "gamemaster"];

function num(v, d = 0) {
  if (v === null || v === undefined || v === "") return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}
function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}
/** JSON com chaves ordenadas (a ordem das chaves não é uma diferença real). */
function stableJson(v) {
  if (v === undefined) return "undefined";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : stableJson(x))).join(",")}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
}
function normName(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[0@]/g, "o")
    .replace(/[1!|]/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Nome de personagem exibido para outros jogadores (mundo, chat, ranking). */
function cleanDisplayName(raw) {
  return String(raw || "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 16);
}
function isReservedName(raw) {
  const n = normName(raw);
  if (!n) return true;
  const squashed = n.replace(/ /g, "");
  if (RESERVED_NAME_EXACT.some((r) => n === r || squashed === r.replace(/ /g, ""))) return true;
  if (/^(gm|mod|adm)\b/.test(n) || /\b(gm|mod|adm)$/.test(n)) return true;
  return RESERVED_NAME_PARTS.some((r) => n.includes(r) || squashed.includes(r.replace(/ /g, "")));
}
/** Nome aceitável? Retorna o nome limpo ou null. */
function validateDisplayName(raw) {
  const name = cleanDisplayName(raw);
  if (name.length < 3) return null;
  if (!/[A-Za-zÀ-ÿ]/.test(name)) return null;
  if (isReservedName(name)) return null;
  return name;
}

function createSaveGuard(opts = {}) {
  const T = Object.assign({}, DEFAULT_TUNING, opts.tuning || {});
  const PS = opts.ProgressionSystem;
  const CM = opts.CharacterManager || null;
  const AW = opts.AwakeningSystem || null;
  const AR = opts.AbyssRelics || null; // Relíquias da Torre: posse vem só de _srv.rift.relics
  const awCfg = opts.awakening || {};
  const maps = opts.WorldMaps || null;
  const windows = ((opts.pacing && opts.pacing.targets && opts.pacing.targets.windows) || [])
    .filter((w) => num(w.maxLevel) > num(w.minLevel) && num(w.targetHoursMin) > 0)
    .sort((a, b) => a.minLevel - b.minLevel);
  const monsters = ((opts.monsters && opts.monsters.monsters) || []).filter((m) => m && !m.isBoss);
  const killFactors = (opts.monsters && opts.monsters.durabilityRebalance && opts.monsters.durabilityRebalance.factors) || {};
  const starsCfg = opts.stars || {};
  const chars = (opts.characters && opts.characters.characters) || [];
  const questById = new Map((opts.quests || []).map((q) => [q.id, q]));
  const initial = Object.assign({ level: 1, xp: 0, gold: 80, fragments: {}, characters: {} }, opts.initialState || {});
  const maxLevel = PS && PS.getMaxLevel ? PS.getMaxLevel() : 600;
  const useLedger = opts.killLedger === true; // servidor liga; testes antigos usam só os tetos por tempo
  const awReq = num(awCfg.reqLevel, 600);
  const awMax = num(awCfg.maxAwakeningLevel, 20);
  const items = opts.CraftManager ? createItemGuard({
    CraftManager: opts.CraftManager,
    ProgressionSystem: PS,
    monsters: opts.monsters,
    consumables: opts.consumables,
    rarities: opts.rarities,
    initialState: opts.initialState,
    regionMinLevel: (rid) => regionMinLevel(rid),
    tuning: opts.itemTuning
  }) : null;

  const xpReq = (lv) => Math.max(1, num(PS && PS.getXpRequired ? PS.getXpRequired(lv) : 40 * Math.pow(lv, 1.6), 1));

  const splCache = new Map();
  /** Segundos mínimos aceitos para subir 1 nível a partir de `lv`. */
  function secPerLevel(lv) {
    if (splCache.has(lv)) return splCache.get(lv);
    let w = null;
    for (const cand of windows) if (lv >= cand.minLevel) w = cand;
    // XP_RATE_MULT também acelera o UP de quem joga certo: a banca de tempo
    // acompanha a economia (senão a guarda cortaria jogador honesto).
    const sec = w ? (w.targetHoursMin * 3600) / (w.maxLevel - w.minLevel) / T.speedFactor / Math.max(1, T.xpRateMult) : 30;
    splCache.set(lv, sec);
    return sec;
  }

  function frac(lv, xp) {
    if (lv >= maxLevel) return 0;
    return Math.max(0, Math.min(0.999, num(xp) / xpReq(lv)));
  }

  /** Tempo mínimo (s) para ir de (lvA, xpA) até (lvB, xpB). */
  function progressSec(lvA, xpA, lvB, xpB) {
    if (lvB < lvA || (lvB === lvA && num(xpB) <= num(xpA))) return 0;
    const fA = frac(lvA, xpA);
    const fB = frac(lvB, xpB);
    if (lvB === lvA) return Math.max(0, (fB - fA) * secPerLevel(lvA));
    let sec = (1 - fA) * secPerLevel(lvA);
    for (let L = lvA + 1; L < lvB; L++) sec += secPerLevel(L);
    sec += fB * secPerLevel(lvB);
    return sec;
  }

  /** Até onde dá para chegar a partir de (lv, xp) gastando `budgetSec`. */
  function advance(lv, xp, budgetSec) {
    let L = lv;
    let f = frac(lv, xp);
    let left = Math.max(0, budgetSec);
    while (L < maxLevel) {
      const need = (1 - f) * secPerLevel(L);
      if (left < need) {
        f += left / secPerLevel(L);
        left = 0;
        break;
      }
      left -= need;
      L += 1;
      f = 0;
    }
    return { level: L, xp: L >= maxLevel ? 0 : Math.floor(Math.min(0.999, f) * xpReq(L)) };
  }

  const goldCache = new Map();
  function goldPerSec(lv) {
    const key = Math.floor(lv);
    if (goldCache.has(key)) return goldCache.get(key);
    let best = 0;
    // Ouro por abate já embute a queda de abates/h dos mobs mais resistentes
    // (monsters.json > durabilityRebalance.factors[id].killFactor): divide de volta
    // para o teto continuar em "ouro por hora" com killsPerHourRef abates/h.
    for (const m of monsters) {
      if (num(m.level) > key + 10) continue;
      const kf = Math.max(1, num(killFactors[m.id] && killFactors[m.id].killFactor, 1));
      best = Math.max(best, num(m.goldBase) / kf);
    }
    if (!best) best = monsters.reduce((a, m) => Math.min(a, num(m.goldBase, 50) || 50), Infinity);
    if (!Number.isFinite(best)) best = 50;
    const v = (best * T.killsPerHourRef / 3600) * T.goldSellFactor * T.speedFactor;
    goldCache.set(key, v);
    return v;
  }
  const fragPerSec = (T.fragPerHourRef / 3600) * T.speedFactor;

  function unlockCost(def) {
    return {
      frag: num(def.unlockFragments, num(starsCfg.unlockFragments, 50)),
      gold: num(def.unlockGoldCost, num(starsCfg.unlockGoldCost, 15000))
    };
  }
  function starCost(star) {
    return {
      frag: num((starsCfg.starCosts || {})[String(star)], 0),
      gold: num((starsCfg.starGoldCosts || {})[String(star)], 5000)
    };
  }
  function charProgress(save, def) {
    const st = (save && save.characters && save.characters[def.id]) || {};
    const unlocked = Boolean(st.unlocked || def.unlockedByDefault);
    return { unlocked, stars: unlocked ? Math.max(1, Math.floor(num(st.stars, 1))) : 0 };
  }

  const regionReqCache = new Map();
  /**
   * Menor nível que permite CHEGAR ao mapa partindo do Santuário: em cada
   * caminho vale o maior requisito de portal; fica o melhor caminho.
   * (Portais de volta têm requisito 1, então olhar só o portal de destino
   * deixaria quase todo mapa "liberado" no nível 1.)
   */
  function regionMinLevel(regionId) {
    if (!regionReqCache.size) {
      const all = (maps && maps.MAPS) || {};
      const best = new Map([["sanctuary_athena", 1]]);
      const queue = ["sanctuary_athena"];
      while (queue.length) {
        queue.sort((a, b) => best.get(a) - best.get(b));
        const cur = queue.shift();
        const curReq = best.get(cur);
        for (const p of (all[cur] && all[cur].portals) || []) {
          if (!p || !p.targetRegion || !all[p.targetRegion]) continue;
          const req = Math.max(curReq, num(p.reqLevel, 1));
          if (!best.has(p.targetRegion) || req < best.get(p.targetRegion)) {
            best.set(p.targetRegion, req);
            queue.push(p.targetRegion);
          }
        }
      }
      for (const id of Object.keys(all)) regionReqCache.set(id, best.has(id) ? best.get(id) : 1);
      if (!regionReqCache.size) regionReqCache.set("sanctuary_athena", 1);
    }
    return regionReqCache.has(regionId) ? regionReqCache.get(regionId) : 1;
  }

  /** Recorde confiável de um save já aceito (converte saves antigos). */
  function recordOf(save) {
    const a = save && save.awakening;
    if (!a || !(num(a.level) > 0)) return 0;
    if (AW && typeof AW.getRecordLevel === "function") {
      try { return Math.min(maxLevel, Math.max(0, Math.floor(num(AW.getRecordLevel(save, awCfg))))); } catch (_) {}
    }
    return Math.min(maxLevel, Math.max(awReq, Math.floor(num(a.recordLevel))));
  }

  function fixLocation(sd, level, flags, dungeonRegion = null) {
    const all = (maps && maps.MAPS) || null;
    if (!all) return;
    const startId = "sanctuary_athena";
    let map = all[sd.regionId];
    let reset = false;
    if (!map) {
      flags.push("mapa inexistente");
      reset = true;
    } else if (sd.regionId !== startId && level < regionMinLevel(sd.regionId)) {
      // Masmorra ativa: o jogador ESTÁ no mapa-anfitrião por causa dela (r8)
      if (dungeonRegion !== sd.regionId) {
        flags.push(`mapa acima do nível (${sd.regionId})`);
        reset = true;
      }
    }
    if (reset) {
      map = all[startId];
      sd.regionId = startId;
    }
    if (!map) return;
    const TS = 64;
    const sp = map.defaultSpawn || map.startTile || { x: 19, y: 20 };
    const x = num(sd.posX, NaN);
    const y = num(sd.posY, NaN);
    if (reset || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= map.width * TS || y >= map.height * TS) {
      sd.posX = sp.x * TS + 32;
      sd.posY = sp.y * TS + 32;
    }
  }

  /**
   * @param {object} incoming save já sem chaves perigosas
   * @param {object|null} prevSave save anterior gravado no servidor
   * @param {{now:number, prevServerTime?:number, accountCreatedAt?:number,
   *          isNameTaken?:(name:string)=>boolean, accountName?:string}} meta
   */
  function guard(incoming, prevSave, meta = {}) {
    const now = num(meta.now, Date.now());
    const sd = incoming;
    const original = clone(incoming);
    const prev = prevSave || null;
    const base = prev || clone(initial);
    const flags = [];
    const srvRaw = (prev && prev._srv && typeof prev._srv === "object") ? prev._srv : null;
    const srvPrev = srvRaw && Number.isFinite(Number(srvRaw.at)) ? srvRaw : null;

    // ---- banco de tempo ----
    const lastAt = srvPrev ? num(srvPrev.at, now) : num(meta.prevServerTime, num(meta.accountCreatedAt, now));
    const elapsed = Math.max(0, Math.min(T.bankCapSec, (now - lastAt) / 1000));
    const startBank = srvPrev ? 0 : (prev ? T.legacyBankSec : T.newAccountBankSec);
    const bankOf = (k) => Math.min(T.bankCapSec, (srvPrev && srvPrev.banks
      ? num(srvPrev.banks[k], k === "mat" ? T.legacyBankSec : 0) // banco "mat" surgiu na etapa 3
      : startBank) + elapsed);
    const bank = { xp: bankOf("xp"), gold: bankOf("gold"), frag: bankOf("frag"), mat: bankOf("mat") };

    // ---- Registro de abates (só depois que a conta já tem um livro-razão) ----
    const ledgerRaw = srvRaw && srvRaw.ledger && typeof srvRaw.ledger === "object" ? srvRaw.ledger : null;
    const ledgerOn = useLedger && Boolean(srvPrev && ledgerRaw);
    const ledger = ledgerOn ? {
      xp: Math.max(0, num(ledgerRaw.xp)),
      gold: Math.max(0, num(ledgerRaw.gold)),
      kills: Math.max(0, num(ledgerRaw.kills)),
      mat: Object.assign({}, ledgerRaw.mat || {}),
      matDebt: ledgerRaw.matDebt && typeof ledgerRaw.matDebt === "object" ? Object.assign({}, ledgerRaw.matDebt) : {},
      pot: Array.isArray(ledgerRaw.pot) ? ledgerRaw.pot.slice(0, 2).map((x) => Math.max(0, num(x))) : [0, 0]
    } : null;

    // ---- Despertar ----
    const prevAw = Math.max(0, Math.floor(num(base.awakening && base.awakening.level)));
    const prevMarks = Math.max(0, num(base.awakening && base.awakening.marks));
    if (!sd.awakening || typeof sd.awakening !== "object") sd.awakening = clone(base.awakening) || undefined;
    let newAw = Math.max(0, Math.floor(num(sd.awakening && sd.awakening.level)));
    let awakened = false;
    const baseLevel = Math.max(1, Math.floor(num(base.level, 1)));
    const baseXp = Math.max(0, num(base.xp));
    if (newAw === prevAw + 1 && newAw <= awMax) {
      const reach = advance(baseLevel, baseXp, bank.xp + secPerLevel(baseLevel) * T.graceLevels);
      if (reach.level >= awReq) {
        awakened = true;
        let maxMarks = 25;
        if (AW && typeof AW.getMarksForProgress === "function") {
          try { maxMarks = Math.ceil(num(AW.getMarksForProgress(Object.assign({}, base, { level: Math.max(baseLevel, awReq) }), awCfg)) * 1.25) + 10; } catch (_) {}
        }
        if (num(sd.awakening.marks) > prevMarks + maxMarks) {
          sd.awakening.marks = prevMarks + maxMarks;
          flags.push("marcas de Despertar acima do possível");
        }
      } else {
        flags.push("Despertar sem nível 600");
      }
    } else if (newAw !== prevAw) {
      flags.push(`Despertar ${prevAw}→${newAw} inválido`);
    }
    if (!awakened && sd.awakening) {
      sd.awakening.level = prevAw;
      if (num(sd.awakening.marks) > prevMarks) sd.awakening.marks = prevMarks;
      newAw = prevAw;
    }
    // Nível recorde (Fase B): só o servidor decide. Sobe apenas num Despertar
    // aceito, com o nível que o servidor já confirmava (base), nunca o do cliente.
    const prevRecord = recordOf(base);
    let recordLevel = prevRecord;
    if (awakened) recordLevel = Math.min(maxLevel, Math.max(prevRecord, awReq, baseLevel));
    if (sd.awakening && typeof sd.awakening === "object") {
      if (recordLevel > 0) sd.awakening.recordLevel = recordLevel;
      else delete sd.awakening.recordLevel;
    }
    const ref = awakened ? clone(initial) : base;
    const refLevel = awakened ? 1 : baseLevel;
    const refXp = awakened ? 0 : baseXp;

    // ---- Missões (bônus pago uma vez por Despertar) ----
    const paid = new Set(awakened ? [] : ((srvPrev && Array.isArray(srvPrev.questsPaid)) ? srvPrev.questsPaid : (
      prev && prev.quests && Array.isArray(prev.quests.completed) ? prev.quests.completed : []
    )));
    let questLevels = 0;
    let questGold = 0;
    let questFrag = 0;
    let questXp = 0;
    const completed = (sd.quests && Array.isArray(sd.quests.completed)) ? sd.quests.completed : [];
    let newQuests = 0;
    const newQuestDefs = [];
    for (const qid of completed) {
      if (paid.has(qid)) continue;
      const q = questById.get(qid);
      if (!q) continue;
      if (newQuests >= 3) break; // missões são sequenciais; mais de 3 num save é impossível
      newQuests += 1;
      newQuestDefs.push(q);
      paid.add(qid);
      questLevels += num(q.grantLevels) + T.questExtraLevels;
      questGold += num(q.rewardGold);
      questFrag += num(q.rewardFragQty);
      questXp += num(q.rewardXp) * T.xpRateMult;
    }

    // ---- Nível / XP ----
    const mode = CM && CM.getProgressionMode ? CM.getProgressionMode() : "shared";
    // Tolerância mínima por arredondamento (não acumula entre saves).
    const graceSec = 1;
    let ledgerXpLeft = ledger ? ledger.xp + questXp : 0;
    /** XP total (pontos) entre dois pontos de progresso. */
    function xpBetween(lvA, xpA, lvB, xpB) {
      if (lvB < lvA || (lvB === lvA && xpB <= xpA)) return 0;
      if (lvB === lvA) return xpB - xpA;
      let total = Math.max(0, xpReq(lvA) - xpA);
      for (let L = lvA + 1; L < lvB; L++) total += xpReq(L);
      return total + xpB;
    }
    /** Até onde `points` de XP levam a partir de (lv, xp). */
    function advanceXp(lv, xp, points) {
      let L = lv;
      let x = xp;
      let left = Math.max(0, points);
      while (L < maxLevel) {
        const need = Math.max(0, xpReq(L) - x);
        if (left < need) { x += left; left = 0; break; }
        left -= need;
        L += 1;
        x = 0;
      }
      return { level: L, xp: L >= maxLevel ? 0 : Math.floor(x) };
    }
    /**
     * Nível/XP (r7 — conserta "XP muito limitado / up travado"):
     *  - conta COM livro-razão (jogador ativo): a subida é autorizada pelos
     *    ABATES REGISTRADOS no intervalo — a banca de tempo genérica não
     *    cresce ninguém (antes o corte de tempo vencia sempre e espremia o
     *    nível de quem joga direito, travando o acesso aos próximos mapas);
     *  - conta SEM ledger (recém-criada/legado): banca de tempo + graça,
     *    como antes. Trapaça continua presa nos dois casos.
     */
    function guardTrack(lvIn, xpIn, fromLv, fromXp) {
      const claimedLv = Math.max(1, Math.min(maxLevel, Math.floor(num(lvIn, 1))));
      const claimedXp = Math.max(0, num(xpIn));
      // perdeu nível/XP (morte): mantém como veio
      if (claimedLv < fromLv || (claimedLv === fromLv && claimedXp <= fromXp)) {
        return { lv: claimedLv, xp: claimedXp };
      }
      const effLv = Math.max(fromLv, claimedLv - questLevels);
      const gained = xpBetween(fromLv, fromXp, effLv, effLv === claimedLv ? claimedXp : 0);
      const flatXp = xpReq(fromLv) * T.ledgerFlatXpPct;
      if (ledger) {
        // abates reais registrados + missões novas autorizam o claim
        if (gained <= ledgerXpLeft + flatXp) {
          ledgerXpLeft = Math.max(0, ledgerXpLeft - gained);
          return { lv: claimedLv, xp: claimedLv >= maxLevel ? 0 : Math.floor(claimedXp) };
        }
        const reachL = advanceXp(fromLv, fromXp, Math.max(0, ledgerXpLeft));
        ledgerXpLeft = 0;
        const capLv = Math.min(claimedLv, Math.min(maxLevel, reachL.level + questLevels));
        flags.push(`nível ${claimedLv} acima do possível (máx. ${capLv})`);
        return { lv: capLv, xp: capLv === claimedLv ? Math.floor(claimedXp) : (capLv === reachL.level ? reachL.xp : 0) };
      }
      // sem ledger: banca de tempo (comportamento legado)
      const needSec = progressSec(fromLv, fromXp, effLv, effLv === claimedLv ? claimedXp : 0);
      if (needSec <= bank.xp + graceSec) {
        bank.xp = Math.max(0, bank.xp - needSec);
        return { lv: claimedLv, xp: claimedLv >= maxLevel ? 0 : Math.floor(claimedXp) };
      }
      const reach = advance(fromLv, fromXp, bank.xp + graceSec);
      bank.xp = 0;
      const capLv = Math.min(maxLevel, reach.level + questLevels);
      flags.push(`nível ${claimedLv} acima do possível (máx. ${capLv})`);
      return { lv: capLv, xp: capLv === claimedLv ? Math.floor(claimedXp) : (capLv === reach.level ? reach.xp : 0) };
    }
    if (mode === "independent" && sd.characters && typeof sd.characters === "object") {
      for (const [cid, st] of Object.entries(sd.characters)) {
        if (!st || typeof st !== "object" || st.level === undefined) continue;
        const pst = (ref.characters && ref.characters[cid]) || {};
        const r = guardTrack(st.level, st.xp, awakened ? 1 : Math.max(1, Math.floor(num(pst.level, 1))), awakened ? 0 : num(pst.xp));
        st.level = r.lv;
        st.xp = r.xp;
      }
      const act = sd.characters[sd.saintId];
      if (act && act.level !== undefined) { sd.level = act.level; sd.xp = act.xp; }
    } else {
      const r = guardTrack(sd.level, sd.xp, refLevel, refXp);
      sd.level = r.lv;
      sd.xp = r.xp;
      if (sd.characters && typeof sd.characters === "object") {
        for (const st of Object.values(sd.characters)) {
          if (st && typeof st === "object" && num(st.level) > sd.level) st.level = sd.level;
        }
      }
    }
    if (sd.level !== original.level || sd.xp !== original.xp) {
      sd.xpToNext = sd.level >= maxLevel ? 0 : xpReq(sd.level);
    }

    // ---- Fragmentos, desbloqueios e estrelas ----
    if (!sd.fragments || typeof sd.fragments !== "object" || Array.isArray(sd.fragments)) sd.fragments = {};
    if (!sd.characters || typeof sd.characters !== "object" || Array.isArray(sd.characters)) sd.characters = {};
    const refFrag = (ref.fragments && typeof ref.fragments === "object") ? ref.fragments : {};
    const byFrag = new Map(); // fragmentId -> { spentFrag, spentGold, defs[] }
    function computeSpend(def) {
      const p = charProgress(base, def); // Despertar mantém cavaleiros e estrelas
      const n = charProgress(sd, def);
      let f = 0;
      let g = 0;
      if (!p.unlocked && n.unlocked) { const c = unlockCost(def); f += c.frag; g += c.gold; }
      for (let s = Math.max(p.stars, 1) + 1; s <= n.stars; s++) { const c = starCost(s); f += c.frag; g += c.gold; }
      return { f, g, p, n };
    }
    function revertChar(def) {
      const pst = (base.characters && base.characters[def.id]) || null;
      if (pst) sd.characters[def.id] = Object.assign({}, sd.characters[def.id] || {}, { unlocked: pst.unlocked, stars: pst.stars });
      else if (sd.characters[def.id]) {
        sd.characters[def.id].unlocked = Boolean(def.unlockedByDefault);
        sd.characters[def.id].stars = def.unlockedByDefault ? 1 : 0;
      }
    }
    for (const def of chars) {
      if (!def || !def.fragmentId) continue;
      const s = computeSpend(def);
      const rec = byFrag.get(def.fragmentId) || { f: 0, g: 0, defs: [] };
      rec.f += s.f; rec.g += s.g; rec.defs.push(def);
      byFrag.set(def.fragmentId, rec);
    }
    const fragIds = new Set([...Object.keys(sd.fragments), ...byFrag.keys()]);
    let fragAllowed = bank.frag * fragPerSec + questFrag + T.flatFrag;
    let fragUsedSec = 0;
    let starGold = 0;
    for (const fid of fragIds) {
      const rec = byFrag.get(fid) || { f: 0, g: 0, defs: [] };
      const prevN = Math.max(0, num(refFrag[fid]));
      let newN = Math.max(0, Math.floor(num(sd.fragments[fid])));
      let gross = Math.max(0, newN + rec.f - prevN);
      if (gross > fragAllowed && rec.f > 0) {
        for (const def of rec.defs) revertChar(def);
        flags.push(`estrelas/desbloqueio sem fragmentos (${fid})`);
        rec.f = 0; rec.g = 0;
        gross = Math.max(0, newN - prevN);
      }
      if (gross > fragAllowed) {
        newN = Math.floor(prevN + fragAllowed);
        flags.push(`fragmentos acima do possível (${fid})`);
        gross = fragAllowed;
      }
      if (newN !== num(sd.fragments[fid])) sd.fragments[fid] = newN;
      fragAllowed = Math.max(0, fragAllowed - gross);
      fragUsedSec += gross / fragPerSec;
      starGold += rec.g;
      rec.kept = rec.f > 0 || rec.g > 0;
    }
    bank.frag = Math.max(0, bank.frag - Math.max(0, fragUsedSec - (questFrag + T.flatFrag) / fragPerSec));

    // ---- Itens, materiais e consumíveis (backend/src/anticheat/itemGuard.js) ----
    const itemRes = items ? items.check(sd, ref, { level: sd.level, reachLevel: recordLevel, matBankSec: bank.mat, newQuests: newQuestDefs, flags, ledger, now }) : null;
    if (itemRes) bank.mat = Math.max(0, bank.mat - itemRes.matUsedSec);

    // ---- Ouro ----
    const refGold = awakened ? num(initial.gold, 80) : Math.max(0, num(base.gold));
    let newGold = Math.max(0, Math.floor(num(sd.gold)));
    const goldRateLv = Math.max(refLevel, sd.level || 1);
    const sellGold = itemRes ? Math.max(0, num(itemRes.sellValue)) : 0;
    const timeGoldAllowed = bank.gold * goldPerSec(goldRateLv) + questGold + T.flatGold;
    // Com o registro de abates: ouro dos abates aceitos + missões + vendas do que já existia
    const ledgerGoldAllowed = ledger ? ledger.gold + questGold + sellGold + T.ledgerFlatGold : Infinity;
    // Com o registro de abates: ouro dos abates aceitos + missões + vendas do
    // que já existia (o min() antigo continua: o ledger limita quando não há
    // abates novos registrados no intervalo).
    const goldAllowed = Math.min(timeGoldAllowed + (ledger ? sellGold : 0), ledgerGoldAllowed);
    if (starGold > refGold + goldAllowed) {
      // Estrelas/desbloqueios que nem com todo o ouro possível dariam para pagar.
      for (const rec of byFrag.values()) if (rec.kept) for (const def of rec.defs) revertChar(def);
      flags.push("estrelas/desbloqueio sem ouro");
      starGold = 0;
    }
    // Forja/aprimoramento/fortalecimento/compras feitos fora das rotas do
    // servidor custam ouro: o que não couber no orçamento é desfeito
    // (primeiro poções, depois aprimoramentos, por último forjas).
    let itemGold = 0;
    if (itemRes) {
      const order = { potion: 0, item: 1, craft: 2 };
      const spends = itemRes.spends.slice().sort((a, b) => order[b.kind] - order[a.kind]);
      itemGold = spends.reduce((a, x) => a + x.gold, 0);
      const available = Math.max(0, refGold + goldAllowed - starGold);
      let reverted = 0;
      while (itemGold > available && spends.length) {
        const x = spends.pop();
        x.revert();
        itemGold -= x.gold;
        reverted += 1;
      }
      if (reverted) flags.push(`${reverted} compra(s)/melhoria(s) de item sem ouro desfeita(s)`);
      itemRes.finalize();
    }
    const goldGross = newGold + starGold + itemGold - refGold;
    const ledgerGoldUsed = ledger ? Math.max(0, Math.min(goldGross, goldAllowed) - questGold - sellGold - T.ledgerFlatGold) : 0;
    if (goldGross > goldAllowed) {
      newGold = Math.max(0, Math.floor(refGold + goldAllowed - starGold - itemGold));
      flags.push(ledger && goldAllowed === ledgerGoldAllowed ? "ouro sem abates registrados" : "ouro acima do possível");
      bank.gold = 0;
    } else if (goldGross > questGold + T.flatGold) {
      bank.gold = Math.max(0, bank.gold - (goldGross - questGold - T.flatGold) / goldPerSec(goldRateLv));
    }
    sd.gold = newGold;

    // Cavaleiro ativo precisa estar desbloqueado; estrelas do ativo espelham o personagem.
    const activeDef = chars.find((c) => c.id === sd.saintId);
    if (!activeDef || !charProgress(sd, activeDef).unlocked) {
      if (activeDef || chars.length) flags.push("cavaleiro ativo bloqueado");
      sd.saintId = (prev && prev.saintId) || initial.saintId || "pegasus";
    }
    const act = chars.find((c) => c.id === sd.saintId);
    if (act) {
      const st = charProgress(sd, act).stars;
      if (st > 0 && num(sd.stars) > st) sd.stars = st;
    }

    // ---- Abates de PvP: só o servidor conta ----
    sd.pvpKills = Math.max(0, Math.floor(num(srvRaw && srvRaw.pvpKills, num(prev && prev.pvpKills, 0))));

    // ---- Mapa e posição ----
    // paridade cliente: acesso = max(nível, piso recorde/10) — ver awakeningSystem.getAccessLevel
    const dgActiveRegion = (srvRaw && srvRaw.dungeon && srvRaw.dungeon.active) ? String(srvRaw.dungeon.active.region || "") : null;
    fixLocation(sd, Math.max(num(sd.level, 1), Math.floor(recordLevel / 10)), flags, dgActiveRegion);

    // ---- Nome do personagem ----
    // Regra do produto: o nome é o do Cavaleiro em uso (não editável).
    const prevName = (prev && prev.playerName) || initial.playerName || "Seiya";
    if (act && act.name) {
      sd.playerName = String(act.name);
    } else if (sd.playerName !== prevName) {
      const ok = validateDisplayName(sd.playerName);
      const taken = ok && typeof meta.isNameTaken === "function" && meta.isNameTaken(ok);
      if (!ok || taken) {
        flags.push(taken ? "nome já usado por outra conta" : "nome inválido/reservado");
        sd.playerName = validateDisplayName(prevName) || "Cavaleiro";
      } else {
        sd.playerName = ok;
      }
    }

    /** Crédito que sobra: desconta o que o save usou e decai (ledgerCarry). */
    function nextLedger() {
      const out = emptyLedger(now);
      if (!useLedger) return undefined;
      if (!ledger) return out; // primeiro save com a etapa 3b: liga o registro
      const k = Math.max(0, Math.min(1, T.ledgerCarry));
      const r2 = (x) => Math.round(x * 100) / 100;
      out.xp = Math.round(Math.max(0, Math.min(ledger.xp, ledgerXpLeft)) * k);
      out.gold = Math.round(Math.max(0, ledger.gold - ledgerGoldUsed) * k);
      for (const [sid, ev] of Object.entries(ledger.mat || {})) {
        const e0 = Math.max(0, num(ev && ev[0]));
        const used = itemRes && itemRes.matGrossBySet ? Math.max(0, num(itemRes.matGrossBySet[sid])) : 0;
        const e1 = Math.max(0, e0 - used) * k;
        const v1 = e0 > 0 ? Math.max(0, num(ev[1])) * (e1 / e0) : 0;
        if (e1 > 0.01) out.mat[sid] = [r2(e1), r2(v1), Math.max(0, num(ev[2]))];
      }
      // Folga de cauda já usada (materiais raros): paga com o tempo, não por save.
      const debtKeys = new Set([...Object.keys(ledger.mat || {}), ...Object.keys(ledger.matDebt || {})]);
      for (const sid of debtKeys) {
        const used = itemRes && itemRes.matGrossBySet ? Math.max(0, num(itemRes.matGrossBySet[sid])) : 0;
        const nd = nextMatDebt(ledger.mat && ledger.mat[sid], ledger.matDebt && ledger.matDebt[sid], used, now);
        if (nd) {
          if (!out.matDebt) out.matDebt = {};
          out.matDebt[sid] = nd;
        }
      }
      const p0 = Math.max(0, num(ledger.pot[0]));
      const pUsed = itemRes ? Math.max(0, num(itemRes.potFreeUsed)) : 0;
      const p1 = Math.max(0, p0 - pUsed) * k;
      out.pot = [r2(p1), r2(p0 > 0 ? num(ledger.pot[1]) * (p1 / p0) : 0)];
      out.kills = 0;
      return out;
    }

    // ---- Relíquias da Torre: o save só escolhe a equipada entre as do servidor ----
    if (AR) {
      const srvRel = srvRaw && srvRaw.rift && srvRaw.rift.relics;
      if (srvRel || sd.abyssRelics !== undefined) {
        const want = sd.abyssRelics && typeof sd.abyssRelics === "object" ? sd.abyssRelics.equipped : null;
        sd.abyssRelics = AR.publicState(srvRel, want);
      }
    }

    sd._srv = {
      v: 1,
      at: now,
      banks: { xp: Math.round(bank.xp), gold: Math.round(bank.gold), frag: Math.round(bank.frag), mat: Math.round(bank.mat) },
      questsPaid: Array.from(paid).slice(-200),
      pvpKills: sd.pvpKills,
      flags: flags.length ? flags.slice(0, 8) : undefined,
      flaggedAt: flags.length ? now : (srvPrev && srvPrev.flaggedAt) || undefined,
      flagCount: num(srvPrev && srvPrev.flagCount) + (flags.length ? 1 : 0),
      ledger: nextLedger(),
      // Torre do Abismo (riftGuard): só o servidor escreve, o save só preserva
      rift: srvRaw && srvRaw.rift && typeof srvRaw.rift === "object" ? srvRaw.rift : undefined,
      // Masmorras + Contrato do Dia (r8): idem — estado só-servidor preservado
      dungeon: srvRaw && srvRaw.dungeon && typeof srvRaw.dungeon === "object" ? srvRaw.dungeon : undefined,
      contract: srvRaw && srvRaw.contract && typeof srvRaw.contract === "object" ? srvRaw.contract : undefined
    };

    const corrections = {};
    for (const k of ["level", "xp", "xpToNext", "gold", "fragments", "characters", "stars", "saintId", "awakening", "playerName", "regionId", "posX", "posY", "pvpKills",
      "equipment", "inventory", "materials", "consumables", "craftStats", "abyssRelics"]) {
      if (stableJson(original[k]) !== stableJson(sd[k])) corrections[k] = clone(sd[k]);
    }
    return { save: sd, corrections, flags };
  }

  return { guard, secPerLevel, progressSec, advance, goldPerSec, fragPerSec, regionMinLevel, tuning: T };
}

module.exports = { createSaveGuard, validateDisplayName, cleanDisplayName, isReservedName, DEFAULT_TUNING };
