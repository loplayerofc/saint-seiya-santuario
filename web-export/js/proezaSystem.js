(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ProezaSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // Resolução PREGUIÇOSA dos dados da árvore: tolera qualquer ordem de
  // <script> (no navegador o treeData pode ainda não ter executado quando
  // este arquivo é parseado — a resolução acontece no 1º uso).
  let TREE_DATA = null;
  function TREE() {
    if (!TREE_DATA) {
      TREE_DATA = (typeof module === "object" && module.exports)
        ? require("./proezaTreeData.js")
        : (typeof window !== "undefined" ? window.ProezaTreeData : null);
    }
    if (!TREE_DATA) throw new Error("ProezaTreeData não disponível");
    return TREE_DATA;
  }

  /**
   * Proezas de Combate — atributos de combate do Cavaleiro (substitui as
   * skills de treino). TODAS as proezas estão SEMPRE ativas (não se equipa
   * nada): cada uma já funciona no Nível 1 e evolui até o Nível 5.
   *
   * Evolução MANUAL: só o combate real (mobs/bosses — nada de Trainers nem
   * treino offline) gera progresso para PONTOS DE PROEZA; você escolhe em
   * qual proeza investir, como pontos de atributo. Cada nível fortalece a
   * mecânica E a parcela de status da proeza.
   *
   * Estado (no save, sincronizado com o servidor) — ÁRVORE DE PROEZAS:
   *   state.proezaTreeByChar[charId] = { [nodeId]: 1 }   (nós alocados)
   *   state.proezaPtsByChar[charId] = { avail, earned, progress }
   *     avail    = pontos livres para alocar nós agora
   *     earned   = total de pontos conquistados em combate
   *     progress = progresso atual para o próximo ponto (0..PROGRESS_PER_POINT)
   *
   * O nível de cada proeza = nº de nós alocados na sua corrente (0 = não
   * aprendida). Nós universais: Nv.L custa L-1 (Nv.2 custa 1 … Nv.10 custa 9,
   * +1 pt do nó base). Nós exclusivos da constelação: 1 pt cada.
   * Alocação exige CONEXÃO partindo do nó central (estilo PoE/Hero Siege).
   */

  const MAX_LEVEL = 10;
  /** Progresso de combate necessário para conquistar 1 Ponto de Proeza (difícil). */
  const PROGRESS_PER_POINT = 260; // economia dura: ~1 ponto por 2-3 min de caça intensa
  /** Custo (em pontos) para subir do nível `level` para `level + 1`. */
  function investCost(level) {
    const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
    return l;
  }
  /** Total de pontos já investidos numa proeza de nível `level` (cumulativo). */
  function cumInvested(level) {
    const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
    return (l * (l - 1)) / 2;
  }

  // event = canal de progresso (o que faz a proeza evoluir) — só eventos de
  // combate real; o motor chama grantByEvent com esses ids.
  const DEFS = [
    // ---------- Universais (fundamentos de combate) ----------
    {
      id: "pro_pressao", name: "Pressão Ofensiva", icon: "⚔️", charId: null,
      event: "hit", pointsPerEvent: 1.2,
      desc: "Sequência de golpes atordoa o alvo: a cada 5 acertos seguidos, o próximo trava o inimigo.",
      mech: { kind: "streak_stun", every: 5, stunSec: [0.4, 0.52, 0.64, 0.76, 0.9, 1.05, 1.2, 1.4, 1.6, 1.8] },
      stat: { meleeDmgMult: 0.059, hitBonus: 0.02 }
    },
    {
      id: "pro_contra_ataque", name: "Contra-ataque", icon: "💨", charId: null,
      event: "dodge", pointsPerEvent: 1.65,
      desc: "Após esquivar, seu próximo golpe em 3 s acerta muito mais forte.",
      mech: { kind: "dodge_mult", mult: [1.6, 1.75, 1.9, 2.05, 2.2, 2.4, 2.6, 2.8, 3.0, 3.25], windowSec: 3 },
      stat: { dodgeBonus: 0.008 }
    },
    {
      id: "pro_guarda", name: "Guarda Ativa", icon: "🛡️", charId: null,
      event: "block", pointsPerEvent: 1.1,
      desc: "Com escudo ativo, parte do dano absorvido volta ao atacante.",
      mech: { kind: "shield_reflect", pct: [0.12, 0.16, 0.2, 0.24, 0.28, 0.32, 0.36, 0.4, 0.45, 0.5] },
      stat: { defMult: 0.07, blockMitigationBonus: 0.014 }
    },
    {
      id: "pro_fluxo", name: "Fluxo Cósmico", icon: "✨", charId: null,
      event: "crit", pointsPerEvent: 1.3,
      desc: "Cada crítico devolve Cosmo além do básico.",
      mech: { kind: "crit_cosmo", cosmo: [6, 8, 10, 12, 14, 17, 20, 24, 28, 33] },
      stat: { skillDmgMult: 0.072, maxCosmoMult: 0.07, cosmoRegenPctBonus: 0.007, cosmoRegenBonus: 1.2 }
    },
    {
      id: "pro_folego", name: "Fôlego de Aço", icon: "⚡", charId: null,
      event: "kill", pointsPerEvent: 2.2,
      desc: "Abater um inimigo acelera seus golpes por alguns segundos.",
      mech: { kind: "kill_speed", mult: [1.1, 1.12, 1.14, 1.16, 1.18, 1.2, 1.22, 1.24, 1.27, 1.3], durationSec: 4 },
      stat: { attackSpeedMult: 0.018 }
    },
    // ---------- Pégaso ----------
    {
      id: "pro_peg_meteor", name: "Meteoro em Cadeia", icon: "🌠", charId: "pegasus",
      event: "hit", pointsPerEvent: 1.3,
      desc: "Todo 3º golpe básico acerta duas vezes (golpe extra grátis).",
      mech: { kind: "basic_extra_hit", every: 3, pct: [0.45, 0.53, 0.61, 0.69, 0.8, 0.9, 1.0, 1.15, 1.3, 1.45] },
      stat: { hitBonus: 0.01 }
    },
    {
      id: "pro_peg_cometa", name: "Cometa Renascido", icon: "🌟", charId: "pegasus",
      event: "lowhp", pointsPerEvent: 3.3,
      desc: "Uma vez por combate, ao cair de pouca vida, seu Cosmo irrompe: recupera Cosmo e acelera.",
      mech: { kind: "lowhp_cosmo_burst", cosmoPct: [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.68, 0.76, 0.85], speedMult: [1.12, 1.14, 1.16, 1.18, 1.2, 1.22, 1.24, 1.26, 1.28, 1.32], durationSec: 3 },
      stat: { hitBonus: 0.008 }
    },
    // ---------- Dragão ----------
    {
      id: "pro_drg_excalibur", name: "Momentum de Excalibur", icon: "🗡️", charId: "dragon",
      event: "hit", pointsPerEvent: 1.3,
      desc: "3 golpes sem apanhar deixam o próximo com crítico garantido.",
      mech: { kind: "clean_streak_crit", every: 3 },
      stat: { meleeDmgMult: 0.045 }
    },
    {
      id: "pro_drg_baluarte", name: "Baluarte de Rozan", icon: "🐉", charId: "dragon",
      event: "block", pointsPerEvent: 1.3,
      desc: "Abaixo de 30% da vida, o corpo de Rozan reduz o dano recebido.",
      mech: { kind: "lowhp_defense", pct: [0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.22, 0.25, 0.28], hpThreshold: 0.3 },
      stat: { defMult: 0.07 }
    },
    // ---------- Cisne ----------
    {
      id: "pro_cyn_poeira", name: "Poeira Glacial", icon: "❄️", charId: "cygnus",
      event: "hit", pointsPerEvent: 1.3,
      desc: "Seus golpes acumulam gelo: o alvo fica cada vez mais lento.",
      mech: { kind: "hit_slow", pct: [0.12, 0.14, 0.16, 0.18, 0.2, 0.22, 0.24, 0.26, 0.28, 0.3], durationSec: 1.6 },
      stat: { hitBonus: 0.01 }
    },
    {
      id: "pro_cyn_caixao", name: "Caixão Congelante", icon: "🧊", charId: "cygnus",
      event: "hit", pointsPerEvent: 1.4,
      desc: "4 acertos no mesmo alvo o congelam no lugar.",
      mech: { kind: "same_target_stun", every: 4, stunSec: [0.6, 0.75, 0.9, 1.05, 1.2, 1.35, 1.5, 1.7, 1.9, 2.1] },
      stat: { dodgeBonus: 0.008 }
    },
    // ---------- Andrômeda ----------
    {
      id: "pro_and_corrente", name: "Corrente Nebular", icon: "⛓️", charId: "andromeda",
      event: "hit", pointsPerEvent: 1.3,
      desc: "Todo 4º golpe prende o alvo por um instante.",
      mech: { kind: "streak_stun", every: 4, stunSec: [0.5, 0.65, 0.8, 0.95, 1.1, 1.25, 1.4, 1.6, 1.8, 2.0] },
      stat: { meleeDmgMult: 0.032 }
    },
    {
      id: "pro_and_rede", name: "Rede Defensiva", icon: "🕸️", charId: "andromeda",
      event: "block", pointsPerEvent: 1.2,
      desc: "Com escudo ativo, cada golpe recebido alimenta seu Cosmo.",
      mech: { kind: "shield_cosmo", cosmo: [3, 4, 5, 6, 7, 8, 10, 12, 14, 16] },
      stat: { blockMitigationBonus: 0.016 }
    },
    // ---------- CAMINHOS ÚNICOS (1 por Cavaleiro, 5 nós, só status) ----------
    // Não geram progresso por evento (event: "none"): são escolhas de build.
    {
      id: "pro_peg_aurora", name: "Aurora Celestial", icon: "👑", charId: "pegasus",
      event: "none", pointsPerEvent: 0,
      desc: "CAMINHO ÚNICO do Pégaso: a herança celestial eleva precisão, Cosmo e dano das magias ao máximo.",
      mech: null,
      stat: { hitBonus: 0.012, maxCosmoMult: 0.055, skillDmgMult: 0.045 }
    },
    {
      id: "pro_drg_escama", name: "Escamas de Rozan", icon: "🐊", charId: "dragon",
      event: "none", pointsPerEvent: 0,
      desc: "CAMINHO ÚNICO do Dragão: pele endurecida por séculos de treino nas Cataratas de Rozan.",
      mech: null,
      stat: { defMult: 0.1, blockMitigationBonus: 0.02 }
    },
    {
      id: "pro_cyn_nevasca", name: "Nevasca Eterna", icon: "🌪️", charId: "cygnus",
      event: "none", pointsPerEvent: 0,
      desc: "CAMINHO ÚNICO do Cisne: a tempestade polar afia reflexos — esquiva e cadência máximas.",
      mech: null,
      stat: { dodgeBonus: 0.014, attackSpeedMult: 0.016 }
    },
    {
      id: "pro_and_vinculo", name: "Vínculo Indestrutível", icon: "🔗", charId: "andromeda",
      event: "none", pointsPerEvent: 0,
      desc: "CAMINHO ÚNICO de Andrômeda: correntes e cosmo em perfeita sintonia — defesa e fluxo eterno.",
      mech: null,
      stat: { defMult: 0.06, cosmoRegenBonus: 1.6, maxCosmoMult: 0.045 }
    },
    {
      id: "pro_fen_alma", name: "Alma Imortal da Fênix", icon: "🪶", charId: "phoenix",
      event: "none", pointsPerEvent: 0,
      desc: "CAMINHO ÚNICO da Fênix: a alma que renasce destrói — dano físico e de magia elevados.",
      mech: null,
      stat: { meleeDmgMult: 0.05, skillDmgMult: 0.05, cosmoRegenPctBonus: 0.008 }
    },
    // ---------- Fênix ----------
    {
      id: "pro_fen_chama", name: "Chama Imortal", icon: "🔥", charId: "phoenix",
      event: "lowhp", pointsPerEvent: 3.3,
      desc: "Uma vez por combate, o fogo da Fênix te faz renascer com parte da vida.",
      mech: { kind: "revive", hpPct: [0.18, 0.21, 0.24, 0.27, 0.3, 0.34, 0.38, 0.42, 0.46, 0.5] },
      stat: { defMult: 0.05 }
    },
    {
      id: "pro_fen_pajaro", name: "Pássaro de Fogo", icon: "🐦‍🔥", charId: "phoenix",
      event: "hit", pointsPerEvent: 1.3,
      desc: "Sequências de acertos incendeiam: o próximo golpe queima bem mais forte.",
      mech: { kind: "streak_mult", every: 4, mult: [1.35, 1.42, 1.49, 1.56, 1.65, 1.75, 1.85, 1.95, 2.1, 2.25] },
      stat: { skillDmgMult: 0.04 }
    }
  ];

  let cfg = { maxLevel: MAX_LEVEL, progressPerPoint: PROGRESS_PER_POINT };
  function init(custom) {
    if (custom && typeof custom === "object") cfg = Object.assign({}, cfg, custom);
    return cfg;
  }
  function getConfig() { return cfg; }

  const byId = {};
  for (const d of DEFS) byId[d.id] = d;
  function getDef(id) { return byId[id] || null; }

  /* ---------------- Estado ---------------- */

  function ensureState(state) {
    if (!state) return null;
    if (!state.proezasByChar || typeof state.proezasByChar !== "object") state.proezasByChar = {};
    if (!state.proezaPtsByChar || typeof state.proezaPtsByChar !== "object") state.proezaPtsByChar = {};
    if (!state.proezaTreeByChar || typeof state.proezaTreeByChar !== "object") state.proezaTreeByChar = {};
    return state;
  }

  /** Mapa de alocação da árvore do Cavaleiro (garante nó central). */
  function allocFor(state, charId) {
    ensureState(state);
    let a = state.proezaTreeByChar[charId];
    if (!a || typeof a !== "object") {
      a = { [TREE().START_ID]: 1 };
      state.proezaTreeByChar[charId] = a;
    }
    if (!a[TREE().START_ID]) a[TREE().START_ID] = 1;
    return a;
  }

  // Compat: antigamente devolvia { proId: { level } }; hoje o "bloco" é a árvore.
  function blockFor(state, charId) {
    return allocFor(state, charId);
  }

  function getAvailable(charId) {
    return DEFS.filter((d) => !d.charId || d.charId === charId);
  }

  function getLevels(state, charId) {
    const alloc = allocFor(state, charId);
    const out = {};
    for (const d of getAvailable(charId)) {
      const lv = TREE().levelFromAlloc(alloc, d.id);
      out[d.id] = { level: Math.max(0, Math.min(MAX_LEVEL, lv)) };
    }
    return out;
  }

  /** Nível atual de uma proeza pela árvore (0 = corrente não alocada). */
  function levelOf(state, charId, id) {
    const lv = getLevels(state, charId);
    return (lv[id] && lv[id].level) || 0;
  }

  function getEquipped() { return []; } // compat: não existe mais equipar

  /** Pontos de Proeza (moeda de evolução conquistada em combate real). */
  function getPoints(state, charId) {
    ensureState(state);
    const p = state.proezaPtsByChar[charId];
    const src = p && typeof p === "object" ? p : {};
    return {
      avail: Math.max(0, Math.floor(Number(src.avail) || 0)),
      earned: Math.max(0, Math.floor(Number(src.earned) || 0)),
      progress: Math.max(0, Number(src.progress) || 0)
    };
  }

  /**
   * Aloca um nó específico da árvore (estilo PoE/Hero Siege): exige conexão
   * com a árvore já alocada (partindo do nó central) e pontos suficientes.
   */
  function allocateNode(state, charId, nodeId) {
    const node = TREE().NODE_BY_ID[nodeId];
    if (!node || node.id === TREE().START_ID) return { ok: false, error: "Nó desconhecido." };
    if (node.proId && !getDef(node.proId)) return { ok: false, error: "Corrente não pertence ao repertório." };
    if (node.proId && node.charIdLock && node.proId.charId && node.proId.charId !== charId) return { ok: false, error: "Nó de outro Cavaleiro." };
    const alloc = allocFor(state, charId);
    if (alloc[nodeId]) return { ok: false, error: "Nó já alocado." };
    if (!TREE().allocatableNodes(alloc).includes(nodeId)) {
      return { ok: false, error: "Nó desconectado: aloque um nó vizinho primeiro." };
    }
    const cost = TREE().costOf(nodeId);
    const pts = getPoints(state, charId);
    if (pts.avail < cost) {
      return { ok: false, error: `Precisa de ${cost} Ponto(s) de Proeza (você tem ${pts.avail}).`, need: cost, avail: pts.avail };
    }
    alloc[nodeId] = 1;
    const after = state.proezaPtsByChar[charId];
    after.avail = Math.max(0, (Number(after.avail) || 0) - cost);
    const inv = TREE().investedOf(alloc);
    after.earned = Math.max(Number(after.earned) || 0, after.avail + inv);
    const def = node.proId ? getDef(node.proId) : null;
    return {
      ok: true, id: nodeId, name: def ? def.name : node.name, icon: def ? def.icon : node.icon,
      level: node.level, cost, avail: after.avail, invested: true
    };
  }

  /**
   * Aloca DE UMA VEZ o máximo de níveis contíguos da corrente `proId`
   * (r9: "não clicar um por um"): segue os próximos nós conectados enquanto
   * houver pontos. `cap` limita até qual nível encher (padrão: o topo).
   * Um único save/persistência no fim — a economia não muda.
   */
  function allocateMaxLevels(state, charId, proId, cap = null) {
    const T = TREE();
    if (!getDef(proId)) return { ok: false, error: "Corrente desconhecida.", allocated: 0 };
    const top = Math.min(T.MAX_LEVEL, Math.max(1, Math.floor(Number(cap) || T.MAX_LEVEL)));
    let allocated = 0;
    let spent = 0;
    let lastLevel = T.levelFromAlloc(allocFor(state, charId), proId);
    let lastError = null;
    for (let L = lastLevel + 1; L <= top; L++) {
      const node = T.nodeForLevel(proId, L);
      if (!node) break;
      const r = allocateNode(state, charId, node.id);
      if (!r.ok) { lastError = r.error; break; }
      allocated += 1;
      spent += r.cost;
      lastLevel = L;
    }
    if (allocated === 0) {
      return { ok: false, error: lastError || "Nada a alocar nesta corrente.", allocated: 0 };
    }
    const pts = getPoints(state, charId);
    return {
      ok: true, proId, name: getDef(proId).name, icon: getDef(proId).icon,
      allocated, spent, level: lastLevel, avail: pts.avail, invested: true
    };
  }

  /**
   * Compat com a API antiga: "investir" numa proeza = alocar o PRÓXIMO nó
   * livre da sua corrente (se conectado e acessível).
   */
  function investPoint(state, charId, proezaId) {
    const def = getDef(proezaId);
    if (!def) return { ok: false, error: "Proeza desconhecida." };
    if (def.charId && def.charId !== charId) return { ok: false, error: `${def.name} não pertence a este Cavaleiro.` };
    const alloc = allocFor(state, charId);
    const curLv = TREE().levelFromAlloc(alloc, proezaId);
    if (curLv >= MAX_LEVEL) return { ok: false, error: `${def.name} já está no nível máximo (Nv.${MAX_LEVEL}).` };
    const next = TREE().nodeForLevel(proezaId, curLv + 1);
    const r = allocateNode(state, charId, next.id);
    if (!r.ok) return r;
    return Object.assign(r, { id: proezaId, name: def.name, icon: def.icon });
  }

  /**
   * Redistribui TODA a árvore do Cavaleiro (grátis): devolve os pontos
   * investidos para `avail` e recomeça do nó central. Earned não muda —
   * pontos conquistados em combate nunca são perdidos.
   */
  function respecTree(state, charId) {
    const alloc = allocFor(state, charId);
    const refund = TREE().investedOf(alloc);
    state.proezaTreeByChar[charId] = { [TREE().START_ID]: 1 };
    const p = state.proezaPtsByChar[charId] || (state.proezaPtsByChar[charId] = { avail: 0, earned: 0, progress: 0 });
    p.avail = Math.max(0, Math.floor(Number(p.avail) || 0)) + refund;
    p.earned = Math.max(Math.floor(Number(p.earned) || 0), p.avail);
    return { ok: true, refunded: refund, avail: p.avail };
  }

  /** Total investido na árvore (Σ custo dos nós alocados, nó central = 0). */
  function investedTotal(state, charId) {
    return TREE().investedOf(allocFor(state, charId));
  }

  /* ---------------- Progresso (só combate real) ---------------- */

  /**
   * Combate real acumula progresso para o próximo Ponto de Proeza (a moeda).
   * Compatibilidade de nível: mobs muito fracos rendem pouco (sem Trainers).
   */
  function grantByEvent(state, charId, event, monsterLevel = null) {
    ensureState(state);
    let gain = 0;
    for (const def of DEFS) {
      if (def.event !== event) continue;
      // só proezas do repertório do Cavaleiro geram progresso
      if (def.charId && def.charId !== charId) continue;
      let mult = 1;
      const ml = Number(monsterLevel);
      const myLv = Number(state && state.level) || 1;
      if (Number.isFinite(ml)) {
        const diff = myLv - ml;
        if (diff > 45) mult = 0.25;       // mob muito fraco: quase nada
        else if (diff > 25) mult = 0.5;   // farm de fácil é punido
        else if (diff > 10) mult = 0.75;  // abaixo do nível já rende menos
        else if (diff < -10) mult = 1.15; // desafio acima do nível rende +15%
      }
      gain += def.pointsPerEvent * mult;
    }
    if (gain <= 0) return [];
    const p = state.proezaPtsByChar[charId] || (state.proezaPtsByChar[charId] = { avail: 0, earned: 0, progress: 0 });
    if (!Number.isFinite(Number(p.progress))) p.progress = 0;
    if (!Number.isFinite(Number(p.avail))) p.avail = 0;
    if (!Number.isFinite(Number(p.earned))) p.earned = 0;
    p.progress += gain;
    const results = [];
    while (p.progress >= PROGRESS_PER_POINT) {
      p.progress -= PROGRESS_PER_POINT;
      p.avail = (Number(p.avail) || 0) + 1;
      p.earned = (Number(p.earned) || 0) + 1;
      results.push({ pointGained: 1, avail: p.avail, earned: p.earned, progress: p.progress });
    }
    return results;
  }

  /* ---------------- Bônus de status (mesma forma do treino antigo) ---------------- */

  function emptyBonuses() {
    return { meleeDmgMult: 1, hitBonus: 0, attackSpeedMult: 1, skillDmgMult: 1, maxCosmoMult: 1, cosmoRegenPctBonus: 0, cosmoRegenBonus: 0, defMult: 1, blockMitigationBonus: 0, dodgeBonus: 0 };
  }

  function getProezaBonuses(state, charId) {
    const out = emptyBonuses();
    const levels = getLevels(state, charId);
    // Atributos: TODAS as proezas do repertório contam (não existe equipar).
    for (const def of getAvailable(charId)) {
      if (!def.stat) continue;
      const lv = levels[def.id].level;
      if (lv < 1) continue; // corrente não alocada: sem bônus
      for (const key of Object.keys(def.stat)) {
        const per = Number(def.stat[key]) || 0;
        out[key] = Number((out[key] + per * lv).toFixed(4));
      }
    }
    return out;
  }

  /* ---------------- Runtime de combate (não persistido) ---------------- */

  /**
   * deps: {
   *   getState: () => state, getCharId: () => saintId,
   *   getStats: () => stats, getPlayer: () => player,
   *   grantEvent: (event, monsterLevel) => void   // pontos + fx de level-up
   *   text: (msg, color, scale) => void, log: (msg, kind) => void
   * }
   */
  function createRuntime(deps) {
    const D = deps || {};
    const rt = {
      // contadores/flags de sessão
      streak: 0, fastCount: 0, cleanStreak: 0, sameTarget: {}, onceRevive: false, onceComet: false,
      nextHitMult: 1, nextHitMultUntil: 0, forceCritNext: false,
      speedBuffMult: 1, speedBuffUntil: 0, lastTargetId: null
    };
    const lv = (def) => {
      const st = D.getState && D.getState();
      if (!st) return 0;
      const levels = getLevels(st, D.getCharId ? D.getCharId() : null);
      const id = def.id;
      return (levels[id] && levels[id].level) || 0; // 0 = corrente não alocada
    };
    // Atributos: cada proeza só está ativa se sua corrente foi alocada (nível ≥ 1).
    const M = (id) => getDef(id);

    function resetBattle() {
      rt.onceRevive = false;
      rt.onceComet = false;
      rt.cleanStreak = 0;
      rt.sameTarget = {};
      rt.nextHitMult = 1;
      rt.forceCritNext = false;
      rt.speedBuffUntil = 0;
    }

    /**
     * Chamado ANTES do rolar dano/crítico. Aplica mult pendente (Contra-ataque/
     * Pássaro de Fogo) e crítico garantido (Excalibur). Consumo é único.
     */
    function preHit(m, info) {
      const out = { mult: 1, forceCrit: false, texts: [] };
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (rt.nextHitMult > 1 && now <= rt.nextHitMultUntil) {
        out.mult = rt.nextHitMult;
        out.texts.push({ msg: "PROEZA! golpe carregado", color: "#b39ddb", scale: 1.0 });
      }
      rt.nextHitMult = 1;
      if (rt.forceCritNext) { out.forceCrit = true; rt.forceCritNext = false; }
      return out;
    }

    /**
     * Chamado depois do dano aplicado no alvo. Trata gatilhos de acerto:
     * streak-stun, extra-hit, slow, same-target stun, streak-mult, force-crit.
     * `isExtra` evita dupla contagem do golpe adicional.
     */
    function registerHit(m, info, isExtra = false) {
      if (!m || isExtra || !info || info.kind === "extra") return null;
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      const out = { extraHitPct: 0 };
      if (info.kind === "basic") rt.streak += 1;
      const lvPressao = M("pro_pressao") ? lv(M("pro_pressao")) : 0;
      if (lvPressao && info.kind === "basic" && rt.streak > 0 && rt.streak % 5 === 0) {
        const d = M("pro_pressao");
        m.stunTimer = Math.max(m.stunTimer || 0, d.mech.stunSec[lvPressao - 1]);
        if (D.text) D.text(m, `⚔️ ${d.name}!`, "#ffd54f", 1.0);
      }
      const lvMeteor = M("pro_peg_meteor") ? lv(M("pro_peg_meteor")) : 0;
      if (lvMeteor && info.kind === "basic") {
        rt.fastCount += 1;
        if (rt.fastCount % 3 === 0) out.extraHitPct = M("pro_peg_meteor").mech.pct[lvMeteor - 1];
      }
      const lvExc = M("pro_drg_excalibur") ? lv(M("pro_drg_excalibur")) : 0;
      if (lvExc && info.kind === "basic") {
        rt.cleanStreak += 1;
        if (rt.cleanStreak >= 3) { rt.forceCritNext = true; rt.cleanStreak = 0; if (D.text) D.text(m, "🗡️ EXCALIBUR!", "#ff8a80", 1.05); }
      }
      const lvPoeira = M("pro_cyn_poeira") ? lv(M("pro_cyn_poeira")) : 0;
      if (lvPoeira) {
        const d = M("pro_cyn_poeira");
        m.slowFactor = Math.max(m.slowFactor || 0, Math.min(0.75, d.mech.pct[lvPoeira - 1]));
        m.slowTimer = Math.max(m.slowTimer || 0, d.mech.durationSec);
        m.slowTint = "ice";
      }
      const lvCaixao = M("pro_cyn_caixao") ? lv(M("pro_cyn_caixao")) : 0;
      if (lvCaixao) {
        rt.sameTarget[m.id] = (rt.sameTarget[m.id] || 0) + 1;
        if (rt.sameTarget[m.id] >= 4) {
          rt.sameTarget[m.id] = 0;
          const d = M("pro_cyn_caixao");
          m.stunTimer = Math.max(m.stunTimer || 0, d.mech.stunSec[lvCaixao - 1]);
          if (D.text) D.text(m, "🧊 CONGELADO!", "#81d4fa", 1.05);
        }
      }
      const lvPajaro = M("pro_fen_pajaro") ? lv(M("pro_fen_pajaro")) : 0;
      if (lvPajaro && info.kind === "basic" && rt.streak > 0 && rt.streak % 4 === 0) {
        rt.nextHitMult = M("pro_fen_pajaro").mech.mult[lvPajaro - 1];
        rt.nextHitMultUntil = now + 4000;
        if (D.text) D.text(m, "🔥 QUEIMANDO!", "#ffab40", 1.0);
      }
      return out;
    }

    function onDodge(m) {
      const d = M("pro_contra_ataque");
      if (!d) return;
      const l = lv(d);
      if (l < 1) return;
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      rt.nextHitMult = d.mech.mult[l - 1];
      rt.nextHitMultUntil = now + d.mech.windowSec * 1000;
      if (D.text) D.text(null, "💨 CONTRA-ATAQUE!", "#80deea", 1.0);
    }

    function onCrit(player) {
      const d = M("pro_fluxo");
      if (!d || !player) return;
      const l = lv(d);
      if (l < 1) return;
      player.cosmo = Math.min(player.maxCosmo, player.cosmo + d.mech.cosmo[l - 1]);
    }

    function onKill(m) {
      const d = M("pro_folego");
      if (d) {
        const l = lv(d);
        if (l >= 1) {
          rt.speedBuffMult = d.mech.mult[l - 1];
          rt.speedBuffUntil = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) + d.mech.durationSec * 1000;
          if (D.text) D.text(null, `⚡ ${d.name} +${Math.round((d.mech.mult[l - 1] - 1) * 100)}% vel.`, "#b39ddb", 0.95);
        }
      }
      if (D.grantEvent) D.grantEvent("kill", m ? m.level : null);
    }

    /** Reflexo (Guarda Ativa) e Cosmo por golpe com escudo (Rede Defensiva). */
    function onHurt(dmg, player) {
      const out = { reflect: 0 };
      if (!player) return out;
      if (player.shieldTimer > 0) {
        const g = M("pro_guarda");
        const gl = g ? lv(g) : 0;
        if (g && gl >= 1) out.reflect = Math.round(dmg * g.mech.pct[gl - 1]);
        const r = M("pro_and_rede");
        const rl = r ? lv(r) : 0;
        if (r && rl >= 1) player.cosmo = Math.min(player.maxCosmo, player.cosmo + r.mech.cosmo[rl - 1]);
        if (D.grantEvent) D.grantEvent("block", null);
      }
      return out;
    }

    /** Redução de dano condicional (Baluarte de Rozan). */
    function dmgTakenMult(player) {
      const d = M("pro_drg_baluarte");
      if (!d || !player || !player.maxHp) return 1;
      const l = lv(d);
      if (l < 1) return 1;
      if (player.hp / player.maxHp > d.mech.hpThreshold) return 1;
      return 1 - d.mech.pct[l - 1];
    }

    /** Cometa Renascido: uma vez por combate, ao cruzar 25% de vida. */
    function tickLowHp(player) {
      if (!player || !player.maxHp) return;
      const pct = player.hp / player.maxHp;
      const comet = M("pro_peg_cometa");
      const cometLv = comet ? lv(comet) : 0;
      if (comet && cometLv >= 1 && !rt.onceComet && pct <= 0.25 && pct > 0) {
        rt.onceComet = true;
        const l = cometLv;
        player.cosmo = Math.min(player.maxCosmo, player.cosmo + player.maxCosmo * comet.mech.cosmoPct[l - 1]);
        rt.speedBuffMult = comet.mech.speedMult[l - 1];
        rt.speedBuffUntil = ((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) + comet.mech.durationSec * 1000;
        if (D.text) D.text(null, "🌟 COMETA RENASCIDO!", "#ffd54f", 1.15);
        if (D.log) D.log("🌟 Cometa Renascido irrompeu! Cosmo recuperado e golpes acelerados.", "loot");
        if (D.grantEvent) D.grantEvent("lowhp", null);
      }
      const chama = M("pro_fen_chama");
      if (chama && rt.onceComet === false && pct <= 0.3 && pct > 0 && !rt.onceRevive) {
        // aviso implícito: só marca que a Fênix está "carregada" — nada a fazer
      }
    }

    /** Chama Imortal: revive uma vez por combate. Retorna {hpPct} ou null. */
    function tryRevive(playerStats) {
      const d = M("pro_fen_chama");
      const l = d ? lv(d) : 0;
      if (!d || l < 1 || rt.onceRevive) return null;
      rt.onceRevive = true;
      if (D.grantEvent) D.grantEvent("lowhp", null);
      return { hpPct: d.mech.hpPct[l - 1] };
    }

    /** Bônus de velocidade temporário (Fôlego/Cometa) para o getBuffRuntime. */
    function atkSpeedBuffMult() {
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (rt.speedBuffUntil > now) return rt.speedBuffMult;
      return 1;
    }
    function tick(dt) {
      if (rt.speedBuffUntil > 0) {
        const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        if (now >= rt.speedBuffUntil) { rt.speedBuffUntil = 0; rt.speedBuffMult = 1; }
      }
    }

    return { preHit, registerHit, onDodge, onCrit, onKill, onHurt, dmgTakenMult, tickLowHp, tryRevive, atkSpeedBuffMult, tick, resetBattle };
  }

  return {
    init, getConfig, ensureState,
    getAvailable, getDef, getLevels, levelOf, getEquipped,
    getPoints, investPoint, allocateNode, respecTree, allocFor,
    grantByEvent,
    getProezaBonuses, emptyBonuses, createRuntime,
    DEFS, MAX_LEVEL, PROGRESS_PER_POINT, allocateMaxLevels,
    investCost, cumInvested, investedTotal,
    get TREE() { return TREE(); }
  };
}));
