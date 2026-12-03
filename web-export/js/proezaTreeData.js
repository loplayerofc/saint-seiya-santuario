(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ProezaTreeData = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  /**
   * ÁRVORE DE PROEZAS — passiva radial estilo Path of Exile / Hero Siege.
   *
   * Um nó central (a Constelação) irradia 5 raios universais (um por proeza
   * universal) em pentágono; entre cada par de raios nasce o cluster exclusivo
   * do Cavaleiro daquela constelação (2 correntes cada). Cada nó de corrente
   * representa UM NÍVEL da proeza: alocar `lv3` = proeza no Nível 3.
   *
   * Regras:
   *  - Todo nó alocado precisa estar conectado (por aresta) a outro alocado,
   *    partindo do nó central (sempre alocado, custo 0).
   *  - Nós universais: subir para o nível L custa L-1 pontos (Nv.2 custa 1,
   *    Nv.10 custa 9 — total 45 pts por raio, igual à economia anterior).
   *  - Nós exclusivos de constelação: 1 ponto cada (corrente de 10 = 10 pts).
   */

  const START_ID = "tree_start";
  const MAX_LEVEL = 10;

  // Raios universais em pentágono (ângulos em graus, 0° = direita, sentido horário).
  const UNIVERSAL_SPOKES = [
    { proId: "pro_pressao", angle: -90 },  // topo
    { proId: "pro_fluxo", angle: -18 },
    { proId: "pro_folego", angle: 54 },
    { proId: "pro_guarda", angle: 126 },
    { proId: "pro_contra_ataque", angle: 198 }
  ];

  // Clusters exclusivos entre dois raios adjacentes (mesma ordem dos ângulos).
  // Cada Cavaleiro tem 2 correntes de 10 nós + 1 CAMINHO ÚNICO de 5 nós
  // (só status, escolha de build — a terceira corrente do cluster).
  const CHAR_CLUSTERS = [
    { charId: "pegasus", chains: ["pro_peg_meteor", "pro_peg_cometa", "pro_peg_aurora"], between: 0 },
    { charId: "dragon", chains: ["pro_drg_excalibur", "pro_drg_baluarte", "pro_drg_escama"], between: 1 },
    { charId: "cygnus", chains: ["pro_cyn_poeira", "pro_cyn_caixao", "pro_cyn_nevasca"], between: 2 },
    { charId: "andromeda", chains: ["pro_and_corrente", "pro_and_rede", "pro_and_vinculo"], between: 3 },
    { charId: "phoenix", chains: ["pro_fen_chama", "pro_fen_pajaro", "pro_fen_alma"], between: 4 }
  ];

  const R_UNI_0 = 120;    // raio do 1º nó universal
  const R_UNI_STEP = 66;  // passo radial entre níveis universais
  const ZIG_UNI = 18;     // zigue-zague perpendicular (visual orgânico)
  const R_CHAR_0 = 380;   // raio do 1º nó exclusivo
  const R_CHAR_STEP = 40;
  const FAN_CHAR = 13;    // abertura angular de cada corrente no cluster (graus)

  function polar(angleDeg, radius) {
    const a = (angleDeg * Math.PI) / 180;
    return { x: Math.round(Math.cos(a) * radius), y: Math.round(Math.sin(a) * radius) };
  }

  const NODES = [];
  const EDGES = [];

  // Nó central — sempre alocado.
  NODES.push({ id: START_ID, proId: null, level: 0, cost: 0, kind: "start", x: 0, y: 0, icon: "🌟", name: "Constelação de Atena" });

  for (let s = 0; s < UNIVERSAL_SPOKES.length; s++) {
    const spoke = UNIVERSAL_SPOKES[s];
    let prevId = START_ID;
    for (let L = 1; L <= MAX_LEVEL; L++) {
      const r = R_UNI_0 + (L - 1) * R_UNI_STEP;
      const zig = (L % 2 === 0 ? 1 : -1) * ZIG_UNI * (L > 1 ? 1 : 0);
      const p = polar(spoke.angle + (zig ? zig * 0.35 : 0), r);
      if (zig) { p.x += Math.round(Math.cos(((spoke.angle + 90) * Math.PI) / 180) * zig); p.y += Math.round(Math.sin(((spoke.angle + 90) * Math.PI) / 180) * zig); }
      NODES.push({
        id: `${spoke.proId}_lv${L}`,
        proId: spoke.proId,
        level: L,
        cost: L === 1 ? 1 : L - 1, // Nv.2 custa 1 … Nv.10 custa 9
        kind: L === 10 ? "keystone" : (L === 5 ? "notable" : "minor"),
        x: p.x, y: p.y,
        icon: L === 10 ? "★" : L === 5 ? "◆" : "•"
      });
      EDGES.push([prevId, `${spoke.proId}_lv${L}`]);
      prevId = `${spoke.proId}_lv${L}`;
    }
  }

  for (const cluster of CHAR_CLUSTERS) {
    const a1 = UNIVERSAL_SPOKES[cluster.between].angle;
    const a2 = UNIVERSAL_SPOKES[(cluster.between + 1) % UNIVERSAL_SPOKES.length].angle;
    const baseAngle = a1 + (((a2 - a1 + 540) % 360) - 180) / 2; // ponto médio circular
    const parents = [`${UNIVERSAL_SPOKES[cluster.between].proId}_lv2`, `${UNIVERSAL_SPOKES[(cluster.between + 1) % UNIVERSAL_SPOKES.length].proId}_lv2`];
    const nChains = cluster.chains.length;
    cluster.chains.forEach((proId, ci) => {
      const chainAngle = baseAngle + (ci - (nChains - 1) / 2) * FAN_CHAR;
      let prevId = null;
      for (let L = 1; L <= MAX_LEVEL; L++) {
        const r = R_CHAR_0 + (L - 1) * R_CHAR_STEP;
        const wob = (L % 2 === 0 ? 1 : -1) * 10;
        const p = polar(chainAngle + wob * 0.25, r);
        NODES.push({
          id: `${proId}_lv${L}`,
          proId,
          level: L,
          cost: 1,
          kind: L === 10 ? "keystone" : (L === 5 ? "notable" : "minor"),
          x: p.x, y: p.y,
          icon: L === 10 ? "★" : L === 5 ? "◆" : "•"
        });
        if (L === 1) {
          // A corrente exclusiva nasce dos dois raios vizinhos (Nv.2 de cada)
          for (const parent of parents) EDGES.push([parent, `${proId}_lv${L}`]);
        } else {
          EDGES.push([prevId, `${proId}_lv${L}`]);
        }
        prevId = `${proId}_lv${L}`;
      }
    });
  }

  const NODE_BY_ID = {};
  for (const n of NODES) NODE_BY_ID[n.id] = n;

  const ADJ = {};
  for (const [a, b] of EDGES) {
    (ADJ[a] || (ADJ[a] = [])).push(b);
    (ADJ[b] || (ADJ[b] = [])).push(a);
  }

  function costOf(nodeId) {
    const n = NODE_BY_ID[nodeId];
    return n ? Math.max(0, Math.floor(Number(n.cost) || 0)) : null;
  }

  function chainNodes(proId) {
    return NODES
      .filter((n) => n.proId === proId)
      .sort((a, b) => a.level - b.level);
  }

  function nodeForLevel(proId, level) {
    return NODE_BY_ID[`${proId}_lv${level}`] || null;
  }

  /** Nível efetivo da proeza = quantos nós da corrente estão alocados (0 = não aprendida). */
  function levelFromAlloc(alloc, proId) {
    let lv = 0;
    for (let L = 1; L <= MAX_LEVEL; L++) {
      if (alloc && alloc[`${proId}_lv${L}`]) lv = L;
    }
    return lv;
  }

  /** Nós vizinhos não alocados que PODEM ser alocados agora (conectados a algum alocado). */
  function allocatableNodes(alloc) {
    const out = [];
    for (const [id, adj] of Object.entries(ADJ)) {
      const n = NODE_BY_ID[id];
      if (!n || (alloc && alloc[id])) continue;
      if (id === START_ID) continue;
      if (adj.some((nb) => nb === START_ID || (alloc && alloc[nb]))) out.push(id);
    }
    return out;
  }

  /**
   * Valida um mapa de alocação vindo do save/servidor:
   *  - remove ids desconhecidos;
   *  - mantém o MAIOR subconjunto conexão-partindo-do-start (BFS);
   *  - retorna { invested, cleaned, removed[] }.
   */
  function validateAllocation(alloc) {
    const src = alloc && typeof alloc === "object" ? alloc : {};
    const known = {};
    for (const id of Object.keys(src)) {
      if (NODE_BY_ID[id] && id !== START_ID && src[id]) known[id] = true;
    }
    // BFS a partir do start sobre conhecidos
    const kept = {};
    const queue = [];
    for (const nb of ADJ[START_ID] || []) queue.push(nb);
    while (queue.length) {
      const id = queue.shift();
      if (kept[id] || !known[id]) continue;
      kept[id] = true;
      for (const nb of ADJ[id] || []) if (!kept[nb]) queue.push(nb);
    }
    const removed = Object.keys(known).filter((id) => !kept[id]);
    let invested = 0;
    for (const id of Object.keys(kept)) invested += costOf(id) || 0;
    return { invested, cleaned: kept, removed };
  }

  /** Investimento total (em pontos) de um mapa de alocação válido. */
  function investedOf(alloc) {
    return validateAllocation(alloc).invested;
  }

  /** Total máximo de pontos plantados na árvore (para tooltips/total). */
  function totalTreeCost() {
    let t = 0;
    for (const n of NODES) t += n.cost || 0;
    return t;
  }

  return {
    START_ID, MAX_LEVEL, NODES, EDGES, NODE_BY_ID, ADJ,
    UNIVERSAL_SPOKES, CHAR_CLUSTERS,
    costOf, chainNodes, nodeForLevel, levelFromAlloc,
    allocatableNodes, validateAllocation, investedOf, totalTreeCost
  };
}));
