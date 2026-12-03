/**
 * ÁRVORE DE ATRIBUTOS — janela própria (modal central estilo PoE/Hero Siege).
 *
 * A árvore radial (ProezaTreeData) substitui a lista de cards: o jogador
 * navega pela constelação com pan/zoom, passa o mouse para ver o efeito de
 * cada nó e clica para alocar (exige conexão partindo do nó central).
 * Aba "Buffs" lista TODOS os bônus ativos do Cavaleiro (árvore, talentos,
 * despertar e estrelas).
 */
window.ProezaWindowUI = (function () {
  "use strict";

  let state = null;
  let isOpen = false;
  let curTab = "tree";
  const view = { tx: 0, ty: 0, k: 1 };
  let built = false;
  let respecArmed = 0;
  let allocMaxMode = false; // ⚡ Máximo (r9): clique enche a corrente inteira

  function el(id) { return document.getElementById(id); }
  function PZ() { return window.ProezaSystem || null; }
  function TD() { return window.ProezaTreeData || (PZ() && PZ().TREE) || null; }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmt(n) {
    return Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function charDef(charId) {
    return (window.CharacterManager && window.CharacterManager.getCharacterDef)
      ? window.CharacterManager.getCharacterDef(charId) : { name: charId, fullName: charId };
  }

  /* ---------- Descrição de efeitos ---------- */

  const pct = (v) => `${Math.round(Number(v) * 1000) / 10}%`;

  function statChips(def, level) {
    const st = def.stat || {};
    const chips = [];
    if (st.meleeDmgMult) chips.push(`+${pct(st.meleeDmgMult * level)} Dano físico`);
    if (st.skillDmgMult) chips.push(`+${pct(st.skillDmgMult * level)} Dano de magias`);
    if (st.defMult) chips.push(`+${pct(st.defMult * level)} Defesa`);
    if (st.blockMitigationBonus) chips.push(`+${pct(st.blockMitigationBonus * level)} Mitigação de bloqueio`);
    if (st.dodgeBonus) chips.push(`+${pct(st.dodgeBonus * level)} Esquiva`);
    if (st.attackSpeedMult) chips.push(`+${pct(st.attackSpeedMult * level)} Vel. de ataque`);
    if (st.hitBonus) chips.push(`+${pct(st.hitBonus * level)} Precisão`);
    if (st.maxCosmoMult) chips.push(`+${pct(st.maxCosmoMult * level)} Cosmo máx.`);
    if (st.cosmoRegenPctBonus) chips.push(`+${pct(st.cosmoRegenPctBonus * level)} Regen. de Cosmo`);
    if (st.cosmoRegenBonus) chips.push(`+${(st.cosmoRegenBonus * level).toFixed(1)} Cosmo/s`);
    return chips;
  }

  /** Efeito de mecânica da proeza no nível `level` (texto curto). */
  function mechText(def, level) {
    const m = def.mech || {};
    const i = Math.max(0, Math.min((m.stunSec || m.mult || m.pct || m.cosmo || m.cosmoPct || m.speedMult || m.hpPct || [1]).length - 1, level - 1));
    switch (m.kind) {
      case "streak_stun": return `A cada ${m.every} acertos seguidos: atordoa o alvo por ${m.stunSec[i]}s`;
      case "dodge_mult": return `Após esquivar: próximo golpe ×${m.mult[i]} de dano (janela de ${m.windowSec}s)`;
      case "shield_reflect": return `Escudo ativo reflete ${pct(m.pct[i])} do dano recebido`;
      case "crit_cosmo": return `Cada crítico recupera ${m.cosmo[i]} de Cosmo`;
      case "kill_speed": return `Após abater: +${pct(m.mult[i] - 1)} vel. de ataque por ${m.durationSec}s`;
      case "basic_extra_hit": return `Todo ${m.every}º golpe básico: golpe extra com ${pct(m.pct[i])} do dano`;
      case "lowhp_cosmo_burst": return `Vida ≤25% (1×/combate): recupera ${pct(m.cosmoPct[i])} do Cosmo e +${pct(m.speedMult[i] - 1)} velocidade por ${m.durationSec}s`;
      case "clean_streak_crit": return `${m.every} golpes sem apanhar: próximo golpe tem crítico garantido`;
      case "lowhp_defense": return `Vida ≤${pct(m.hpThreshold)}: reduz ${pct(m.pct[i])} do dano recebido`;
      case "hit_slow": return `Golpes deixam o alvo ${pct(m.pct[i])} mais lento por ${m.durationSec}s`;
      case "same_target_stun": return `${m.every} acertos no mesmo alvo: congela por ${m.stunSec[i]}s`;
      case "streak_mult": return `A cada ${m.every} acertos seguidos: próximo golpe ×${m.mult[i]} de dano`;
      case "shield_cosmo": return `Cada golpe recebido com escudo gera ${m.cosmo[i]} de Cosmo`;
      case "revive": return `Renasce uma vez por combate com ${pct(m.hpPct[i])} da vida`;
      default: return "";
    }
  }

  // Emblemas de constelação (assets/tree/*.png): um por proeza, tema igual
  // ao efeito (defesa → escudo, esquiva → cometa...). Os que ainda não têm
  // arte usam o ícone emoji como fallback.
  const NODE_ART = {
    tree_start: 1, pro_pressao: 1, pro_contra_ataque: 1, pro_guarda: 1,
    pro_fluxo: 1, pro_folego: 1, pro_peg_meteor: 1, pro_peg_cometa: 1,
    pro_drg_excalibur: 1, pro_drg_baluarte: 1,
    // faltavam aqui desde a r6: Fênix/Cisne/Andrômeda caíam no fallback emoji
    pro_cyn_poeira: 1, pro_cyn_caixao: 1, pro_and_corrente: 1, pro_and_rede: 1,
    pro_fen_chama: 1, pro_fen_pajaro: 1,
    // caminhos únicos (r7)
    pro_peg_aurora: 1, pro_drg_escama: 1, pro_cyn_nevasca: 1,
    pro_and_vinculo: 1, pro_fen_alma: 1
  };

  const BRANCH_COLORS = {
    pro_pressao: "#ff8a80", pro_contra_ataque: "#a5e8a0", pro_guarda: "#80d8ff",
    pro_fluxo: "#b39ddb", pro_folego: "#ffd54f",
    pro_peg_meteor: "#ffab91", pro_peg_cometa: "#ffe082",
    pro_drg_excalibur: "#90caf9", pro_drg_baluarte: "#80cbc4",
    pro_cyn_poeira: "#81d4fa", pro_cyn_caixao: "#b3e5fc",
    pro_and_corrente: "#ce93d8", pro_and_rede: "#f48fb1",
    pro_fen_chama: "#ffab40", pro_fen_pajaro: "#ff8a65",
    pro_peg_aurora: "#ffd740", pro_drg_escama: "#4db6ac", pro_cyn_nevasca: "#e1f5fe",
    pro_and_vinculo: "#f8bbd0", pro_fen_alma: "#ff7043"
  };
  function branchColor(node) {
    return BRANCH_COLORS[node.proId] || "#ffd54f";
  }

  /* ---------- Tooltip ---------- */

  function tipHtml(node, alloc) {
    const P = PZ();
    const TDm = TD();
    const isAlloc = Boolean(alloc[node.id]);
    const isNext = !isAlloc && TDm.allocatableNodes(alloc).includes(node.id);
    const def = node.proId ? P.getDef(node.proId) : null;
    const curLv = def ? TDm.levelFromAlloc(alloc, def.id) : 0;
    const lines = [];
    if (node.id === TDm.START_ID) {
      lines.push(`<strong>🌟 ${esc(node.name)}</strong>`);
      lines.push(`<small class="muted-note">Todo Cavaleiro começa aqui. As correntes partem deste ponto.</small>`);
    } else {
      lines.push(`<strong style="color:${branchColor(node)};">${def ? def.icon + " " : ""}${esc(def ? def.name : node.id)}</strong>`);
      lines.push(`<small>Nó Nv.${node.level} · ${node.kind === "keystone" ? "KEYSTONE" : node.kind === "notable" ? "Notável" : "comum"} · custo <b>${node.cost} pt${node.cost > 1 ? "s" : ""}</b></small>`);
      if (def) {
        lines.push(`<small class="muted-note">${esc(def.desc)}</small>`);
        if (isAlloc || isNext) {
          const lvEff = isAlloc ? node.level : curLv + 1;
          const mech = mechText(def, lvEff);
          if (mech) lines.push(`<small>✦ ${esc(mech)}</small>`);
          const chips = statChips(def, lvEff);
          if (chips.length) lines.push(`<small>${chips.map((c) => esc(c)).join(" · ")}</small>`);
        }
      }
      if (isAlloc) lines.push(`<small style="color:#ffe082;">✔ Alocado — proeza no Nv.${node.level}</small>`);
      else if (isNext) lines.push(`<small style="color:#7fd4ff;">Clique para alocar (${node.cost} pt${node.cost > 1 ? "s" : ""})${def ? ' · <b>Shift+clique</b> ou <b>⚡ Máximo</b> enche a corrente' : ""}</small>`);
      else lines.push(`<small class="muted-note">🔒 Conecte esta corrente primeiro</small>`);
    }
    return lines.join("<br>");
  }

  function showTip(node, alloc, evt) {
    const tip = el("pz-tip");
    if (!tip) return;
    tip.innerHTML = tipHtml(node, alloc);
    tip.style.display = "block";
    moveTip(evt);
  }
  function moveTip(evt) {
    const tip = el("pz-tip");
    if (!tip) return;
    const box = tip.parentElement;
    if (!box) return;
    const r = box.getBoundingClientRect();
    let x = evt.clientX - r.left + 16;
    let y = evt.clientY - r.top + 14;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > r.width - 8) x = evt.clientX - r.left - w - 14;
    if (y + h > r.height - 8) y = evt.clientY - r.top - h - 10;
    tip.style.left = `${Math.max(6, x)}px`;
    tip.style.top = `${Math.max(6, y)}px`;
  }
  function hideTip() { const t = el("pz-tip"); if (t) t.style.display = "none"; }

  /* ---------- SVG da árvore ---------- */

  function nodeClass(node, alloc) {
    if (node.id === TD().START_ID) return "alloc";
    if (alloc[node.id]) return "alloc";
    if (TD().allocatableNodes(alloc).includes(node.id)) return "can";
    return "lock";
  }

  function radiusFor(node) {
    if (node.kind === "start") return 40;
    if (node.kind === "keystone") return 30;
    if (node.kind === "notable") return 26;
    return 20;
  }

  function iconFor(node, def) {
    if (node.kind === "start") return node.icon || "🌟";
    if (node.level === 1 && def) return def.icon;
    if (node.kind === "keystone") return "★";
    if (node.kind === "notable") return "◆";
    return "";
  }

  /** Caminho do emblema da constelação deste nó (ou null p/ fallback emoji). */
  function nodeArt(node) {
    const key = node.id === TD().START_ID ? "tree_start" : node.proId;
    return NODE_ART[key] ? `assets/tree/${key}.png` : null;
  }

  function renderTree() {
    const P = PZ();
    const TDm = TD();
    if (!state || !P || !TDm) return;
    const svg = el("pz-tree-svg");
    const g = el("pz-tree-g");
    const gE = el("pz-edges");
    const gN = el("pz-nodes");
    if (!svg || !g || !gE || !gN) return;
    const charId = state.saintId || "pegasus";
    const alloc = P.allocFor(state, charId);

    // arestas
    let edgesHtml = "";
    for (const [a, b] of TDm.EDGES) {
      const na = TDm.NODE_BY_ID[a], nb = TDm.NODE_BY_ID[b];
      if (!na || !nb) continue;
      const on = Boolean((a === TDm.START_ID || alloc[a]) && alloc[b]);
      const col = branchColor(nb);
      edgesHtml += `<line x1="${na.x}" y1="${na.y}" x2="${nb.x}" y2="${nb.y}" class="pz-edge${on ? " on" : ""}" style="${on ? `stroke:${col};` : ""}"/>`;
    }
    gE.innerHTML = edgesHtml;

    // nós
    let nodesHtml = "";
    for (const node of TDm.NODES) {
      const cls = nodeClass(node, alloc);
      const r = radiusFor(node);
      const col = branchColor(node);
      const def = node.proId ? P.getDef(node.proId) : null;
      const icon = iconFor(node, def);
      const iconSize = node.kind === "start" ? 26 : node.kind === "keystone" ? 22 : node.kind === "notable" ? 19 : 15;
      const allocLv = node.proId ? TDm.levelFromAlloc(alloc, node.proId) : 0;
      const badge = (cls === "alloc" && node.proId && node.level === allocLv && allocLv > 0)
        ? `<text class="pz-node-lvl" x="${node.x}" y="${node.y + r + 14}">Nv.${allocLv}</text>` : "";
      // emblema de constelação (PNG) quando existe; fallback: emoji do tema
      const art = nodeArt(node);
      const aw = Math.round(r * 1.7);
      const artHtml = art
        ? `<image class="pz-node-img" href="${art}" x="${node.x - aw / 2}" y="${node.y - aw / 2}" width="${aw}" height="${aw}" preserveAspectRatio="xMidYMid meet"/>`
        : (icon ? `<text x="${node.x}" y="${node.y + iconSize * 0.36}" class="pz-node-icon" font-size="${iconSize}">${esc(icon)}</text>` : "");
      nodesHtml += `
        <g class="pz-node ${cls}" data-node="${esc(node.id)}" style="--brc:${col};">
          <circle cx="${node.x}" cy="${node.y}" r="${r}" class="pz-node-circle"/>
          ${artHtml}
          ${badge}
        </g>`;
    }
    gN.innerHTML = nodesHtml;
    applyView();

    // header/foot
    renderHeader();
    renderFooter();
  }

  function applyView() {
    const g = el("pz-tree-g");
    if (g) g.setAttribute("transform", `translate(${view.tx},${view.ty}) scale(${view.k})`);
  }

  function resetView() {
    view.tx = 0; view.ty = 0; view.k = 0.86;
    applyView();
  }

  function toViewBoxCoords(evt) {
    const svg = el("pz-tree-svg");
    if (!svg) return null;
    const pt = svg.createSVGPoint ? svg.createSVGPoint() : null;
    if (!pt) return null;
    pt.x = evt.clientX; pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    return pt.matrixTransform(ctm.inverse());
  }

  function setupTreeInteractions() {
    const svg = el("pz-tree-svg");
    if (!svg || svg._pzWired) return;
    svg._pzWired = true;
    let dragging = false;
    let lastLoc = null;
    let moved = 0;

    svg.addEventListener("pointerdown", (e) => {
      dragging = true; moved = 0;
      lastLoc = toViewBoxCoords(e) || { x: 0, y: 0 };
      // SEM setPointerCapture: com captura, o navegador retargeta o evento
      // click para o <svg> e o nó clicado nunca é encontrado (bug do clique).
    });
    svg.addEventListener("pointermove", (e) => {
      const loc = toViewBoxCoords(e);
      if (dragging && loc) {
        const dx = loc.x - lastLoc.x, dy = loc.y - lastLoc.y;
        moved += Math.abs(dx) + Math.abs(dy);
        view.tx += dx; view.ty += dy;
        applyView();
        lastLoc = loc;
      }
      if (e.target && e.target.closest) {
        const gNode = e.target.closest(".pz-node");
        if (gNode) {
          const id = gNode.getAttribute("data-node");
          const node = TD().NODE_BY_ID[id];
          if (node) {
            const alloc = PZ().allocFor(state, state.saintId || "pegasus");
            showTip(node, alloc, e);
          }
        } else hideTip();
      } else hideTip();
    });
    svg.addEventListener("pointerup", () => { dragging = false; });
    svg.addEventListener("pointerleave", () => { dragging = false; hideTip(); });
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const loc = toViewBoxCoords(e);
      if (!loc) return;
      const f = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      const k2 = Math.max(0.45, Math.min(2.6, view.k * f));
      view.tx = loc.x - ((loc.x - view.tx) * (k2 / view.k));
      view.ty = loc.y - ((loc.y - view.ty) * (k2 / view.k));
      view.k = k2;
      applyView();
    }, { passive: false });
    svg.addEventListener("click", (e) => {
      if (moved > 6) return; // foi pan, não clique
      let target = e.target;
      // Se o target for o próprio svg (captura de ponteiro de algum proxy),
      // resolve o elemento real sob o cursor.
      if ((target === svg || !target.closest) && document.elementFromPoint) {
        const under = document.elementFromPoint(e.clientX, e.clientY);
        if (under) target = under;
      }
      const gNode = target.closest ? target.closest(".pz-node") : null;
      if (!gNode || !svg.contains(gNode)) return;
      const id = gNode.getAttribute("data-node");
      const node = TD().NODE_BY_ID[id];
      if (node) allocate(node.id, Boolean(e.shiftKey) || allocMaxMode);
    });
  }

  /* ---------- Header/Footer ---------- */

  function renderHeader() {
    const P = PZ();
    if (!state || !P) return;
    const charId = state.saintId || "pegasus";
    const pts = P.getPoints(state, charId);
    const ch = charDef(charId);
    const titleEl = el("pz-modal-title");
    if (titleEl) titleEl.textContent = `🌳 Árvore de Atributos — ${ch.name || charId}`;
    const ptsEl = el("pz-head-pts");
    if (ptsEl) {
      ptsEl.innerHTML = `<b>${pts.avail}</b> ponto(s) disponível(is)`;
      ptsEl.classList.toggle("has-pts", pts.avail > 0);
    }
    const barEl = el("pz-head-progress-fill");
    if (barEl) barEl.style.width = `${Math.min(100, (pts.progress / (P.PROGRESS_PER_POINT || 100)) * 100).toFixed(1)}%`;
    const progLbl = el("pz-head-progress-label");
    if (progLbl) {
      progLbl.textContent = `Próximo ponto: ${Math.round(pts.progress)}/${P.PROGRESS_PER_POINT} — golpes, esquivas, bloqueios, críticos e abates em combate REAL enchem esta barra`;
      progLbl.title = `Cada ${P.PROGRESS_PER_POINT} de progresso = 1 Ponto de Proeza. Clique nos nós conectados da árvore para alocar. Combate real apenas (sem treino).`;
    }
  }

  function renderFooter() {
    const P = PZ();
    const TDm = TD();
    if (!state || !P || !TDm) return;
    const charId = state.saintId || "pegasus";
    const pts = P.getPoints(state, charId);
    const invested = P.investedTotal(state, charId);
    const foot = el("pz-foot-summary");
    if (foot) {
      foot.innerHTML = `Investidos: <b>${invested}</b> pts • Conquistados: <b>${pts.earned}</b> • Disponíveis: <b>${pts.avail}</b> • <span style="color:#9fb0cc;">Universais: Nv.L custa L−1 pts • Constelação: 1 pt por nó • Redistribuir é GRÁTIS.</span>`;
    }
    const rb = el("btn-pz-respec");
    if (rb) {
      rb.textContent = invested === 0 ? "♻ Redistribuir (nada alocado)" : (Date.now() < respecArmed ? "❗ Clique de novo para CONFIRMAR" : "♻ Redistribuir (grátis)");
      rb.disabled = invested === 0;
    }
    const mb = el("btn-pz-max");
    if (mb) {
      mb.textContent = allocMaxMode ? "⚡ Máximo: ON" : "⚡ Máximo: OFF";
      mb.classList.toggle("success", allocMaxMode);
      mb.title = "Liga/desliga: cada clique enche a corrente até onde os pontos alcançam (Shift+clique também funciona)";
    }
  }

  /* ---------- Aba Buffs ---------- */

  function buffRow(icon, title, desc, cls) {
    return `<div class="pz-buff-row ${cls || ""}">
      <span class="pz-buff-icon">${icon}</span>
      <div class="pz-buff-main"><strong>${esc(title)}</strong>${desc ? `<small>${desc}</small>` : ""}</div>
    </div>`;
  }

  function renderBuffs() {
    const P = PZ();
    const TDm = TD();
    if (!state || !P || !TDm) return;
    const charId = state.saintId || "pegasus";
    const body = el("pz-buffs-body");
    if (!body) return;
    const sections = [];

    // 1) Árvore de Proezas (correntes alocadas)
    const alloc = P.allocFor(state, charId);
    const chains = P.getAvailable(charId)
      .map((d) => ({ def: d, lv: TDm.levelFromAlloc(alloc, d.id) }))
      .filter((x) => x.lv > 0);
    const treeRows = [];
    for (const { def, lv } of chains) {
      const chips = statChips(def, lv);
      const mech = mechText(def, lv);
      const desc = [mech, chips.join(" · ")].filter(Boolean).join("<br>");
      treeRows.push(buffRow(def.icon, `${esc(def.name)} — Nv.${lv}`, desc));
    }
    sections.push(`
      <section class="pz-buff-sec">
        <header>🌳 Árvore de Proezas (${chains.length} corrente(s) · ${P.investedTotal(state, charId)} pts)</header>
        ${treeRows.join("") || `<small class="muted-note">Nenhum nó alocado ainda — abra a aba 🌳 Árvore e comece pelo centro.</small>`}
      </section>`);

    // 2) Talentos (se o sistema existir)
    let talentHtml = "";
    try {
      const TS = window.TalentSystem;
      if (TS && TS.computeTalentBonuses && TS.summarizeActiveBonuses) {
        TS.ensureState ? TS.ensureState(state) : null;
        const tb = TS.computeTalentBonuses(state, charId);
        const items = TS.summarizeActiveBonuses(tb);
        const spent = Number(tb && tb.spentPoints) || 0;
        talentHtml = items.length
          ? items.map((it) => buffRow("✦", it.text, "", "sec-" + (it.kind || "stat"))).join("")
          : `<small class="muted-note">Nenhum talento ativo.</small>`;
        sections.push(`<section class="pz-buff-sec"><header>⭐ Talentos (${spent} pts gastos)</header>${talentHtml}</section>`);
      }
    } catch (_) { /* talentos indisponíveis neste save */ }

    // 3) Despertar (renascimento)
    try {
      const AS = window.AwakeningSystem;
      const aw = state.awakening && typeof state.awakening === "object" ? state.awakening : null;
      const awLv = Math.max(0, Math.floor(Number(aw && aw.level) || 0));
      if (AS && awLv > 0) {
        const rows = [];
        rows.push(buffRow("🔥", `${awLv}º Despertar`, `Prestígio Nv.${awLv} — ranking e desbloqueios de mapas/Conteúdo avançado`));
        const reb = AS.getRebirthBonus ? AS.getRebirthBonus(state) : null;
        if (reb && Number(reb.xpPct || reb.value || 0) > 0) {
          rows.push(buffRow("⚡", "Bênção de Renascimento", `XP +${pct(Number(reb.xpPct || reb.value))}`));
        }
        const aura = AS.getAuraLevel ? AS.getAuraLevel(state) : 0;
        if (aura > 0) rows.push(buffRow("🌈", `Aura Cósmica Nv.${aura}`, "Efeito visual e presença do Cosmo elevados"));
        const marks = AS.getTotalMarksSpent ? AS.getTotalMarksSpent(state) : 0;
        if (marks > 0) rows.push(buffRow("💠", "Legado Investido", `${marks} Marcas de Legado gastas na árvore do Despertar`));
        sections.push(`<section class="pz-buff-sec"><header>🌟 Despertar</header>${rows.join("")}</section>`);
      }
    } catch (_) {}

    // 4) Estrelas (evolução)
    try {
      const SS = window.StarSystem;
      const stars = Math.max(0, Math.floor(Number(state.stars) || 0));
      if (SS && SS.getStarBonus && stars > 0) {
        const b = SS.getStarBonus(stars, charId);
        const disp = SS.getRankDisplay ? SS.getRankDisplay(stars) : null;
        const parts = [];
        if (Number(b.dmgPct) > 0) parts.push(`+${pct(b.dmgPct)} Dano`);
        if (Number(b.hpPct) > 0) parts.push(`+${pct(b.hpPct)} Vida`);
        if (Number(b.cosmoPct) > 0) parts.push(`+${pct(b.cosmoPct)} Cosmo`);
        if (Number(b.cooldownReductionPct) > 0) parts.push(`−${pct(b.cooldownReductionPct)} Recarga`);
        if (Number(b.allSkillDmgBonusPct) > 0) parts.push(`+${pct(b.allSkillDmgBonusPct)} Dano das Skills`);
        sections.push(`<section class="pz-buff-sec"><header>⚔️ Constelação de Estrelas</header>${buffRow("⭐", disp ? disp.label : `${stars}★`, parts.join(" · ") || "Bônus base")}</section>`);
      }
    } catch (_) {}

    body.innerHTML = sections.join("") || `<small class="muted-note">Nenhum buff ativo.</small>`;
  }

  /* ---------- Render principal ---------- */

  function buildSkeleton() {
    if (built) return;
    const body = el("pz-attrs-body");
    if (!body) return;
    body.innerHTML = `
      <div class="pz-win-tabs">
        <button type="button" class="tab-btn active" data-pz-tab="tree">🌳 Árvore de Atributos</button>
        <button type="button" class="tab-btn" data-pz-tab="buffs">✨ Buffs do Personagem</button>
        <span class="pz-zoom-hint">arraste para mover · roda do mouse para zoom</span>
        <span class="pz-zoom-btns">
          <button type="button" id="pz-zoom-in" title="Aproximar">＋</button>
          <button type="button" id="pz-zoom-out" title="Afastar">－</button>
          <button type="button" id="pz-zoom-reset" title="Centralizar">⌂</button>
        </span>
      </div>
      <div class="pz-tree-wrap">
        <svg id="pz-tree-svg" viewBox="-840 -840 1680 1680" preserveAspectRatio="xMidYMid meet">
          <g id="pz-tree-g">
            <g id="pz-edges"></g>
            <g id="pz-nodes"></g>
          </g>
        </svg>
        <div id="pz-tip" class="pz-tip"></div>
      </div>
      <div id="pz-buffs-body" class="pz-buffs-body hidden"></div>
    `;
    built = true;
    // listeners de aba/zoom
    body.addEventListener("click", (e) => {
      const tab = e.target.closest && e.target.closest("[data-pz-tab]");
      if (tab) { switchTab(tab.getAttribute("data-pz-tab")); return; }
      if (e.target.id === "pz-zoom-in" || e.target.id === "pz-zoom-out") {
        const f = e.target.id === "pz-zoom-in" ? 1.2 : 1 / 1.2;
        view.k = Math.max(0.45, Math.min(2.6, view.k * f));
        applyView();
      } else if (e.target.id === "pz-zoom-reset") resetView();
    });
    setupTreeInteractions();
  }

  function switchTab(tab) {
    curTab = tab === "buffs" ? "buffs" : "tree";
    const wrap = document.querySelector("#pz-attrs-body .pz-tree-wrap");
    const buffs = el("pz-buffs-body");
    const btns = document.querySelectorAll("#pz-attrs-body [data-pz-tab]");
    btns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-pz-tab") === curTab));
    if (wrap) wrap.classList.toggle("hidden", curTab !== "tree");
    if (buffs) buffs.classList.toggle("hidden", curTab !== "buffs");
    if (curTab === "tree") { renderTree(); }
    else { renderBuffs(); hideTip(); }
  }

  function render() {
    if (!state || !PZ() || !isOpen) return;
    PZ().ensureState(state);
    buildSkeleton();
    if (curTab === "tree") renderTree();
    else renderBuffs();
    renderFooter();
  }

  function open() {
    if (!state || !PZ()) return;
    isOpen = true;
    const modal = el("modal-proezas");
    if (!modal) return;
    modal.classList.remove("hidden");
    respecArmed = 0;
    render();
  }

  function close() {
    isOpen = false;
    respecArmed = 0;
    hideTip();
    const modal = el("modal-proezas");
    if (modal) modal.classList.add("hidden");
  }

  function toggle() { isOpen ? close() : open(); }
  function isOpenFn() { return isOpen; }

  /* ---------- Alocação / respec ---------- */

  function feedback(msg, isErr) {
    const fb = el("pz-feedback");
    if (fb) {
      fb.textContent = msg || "";
      fb.classList.toggle("is-error", Boolean(isErr));
      clearTimeout(fb._t);
      fb._t = setTimeout(() => { fb.textContent = ""; }, 4000);
    }
  }

  function persistNow(label) {
    try {
      if (window.NetworkSync) {
        if (typeof window.NetworkSync.saveLocal === "function") window.NetworkSync.saveLocal(state);
        const pr = typeof window.NetworkSync.saveProgress === "function" ? window.NetworkSync.saveProgress(state, true) : null;
        if (pr && typeof pr.then === "function") {
          pr.then(() => {
            if (window.GameLog) window.GameLog(`${label} salvos no servidor ✓`, "info");
          }).catch(() => {});
        }
      }
    } catch (_) {}
  }

  function allocate(nodeId, max = false) {
    const P = PZ();
    if (!state || !P) return;
    const node = P.TREE && P.TREE.NODE_BY_ID[nodeId];
    // Máximo (r9): enche a corrente da proeza de uma vez (com pontos disponíveis)
    if (max && node && node.proId) {
      const rm = P.allocateMaxLevels
        ? P.allocateMaxLevels(state, state.saintId || "pegasus", node.proId)
        : null;
      if (rm && rm.ok) {
        if (window.GameLog) window.GameLog(`Árvore: ${rm.icon} ${rm.name} → Nv.${rm.level} (${rm.allocated} nó(s), −${rm.spent} pts). Salvando…`, "loot");
        feedback(`⚡ ${rm.icon || ""} ${rm.name} — Nv.${rm.level} (+${rm.allocated} níveis, −${rm.spent} pts)!`, false);
        persistNow("Atributos");
        render();
        return;
      }
      if (rm && rm.allocated === 0) {
        feedback(rm.error || "Nada a alocar.", true);
        render();
        return;
      }
    }
    const r = P.allocateNode(state, state.saintId || "pegasus", nodeId);
    if (r.ok) {
      const def = node && node.proId ? P.getDef(node.proId) : null;
      const nome = def ? def.name : "Nó";
      if (window.GameLog) window.GameLog(`Árvore: ${def ? def.icon + " " : ""}${nome} Nv.${r.level} alocado (−${r.cost} pt${r.cost > 1 ? "s" : ""}). Salvando…`, "loot");
      feedback(`${r.icon || "✔"} ${nome} — Nv.${r.level} alocado!`, false);
      persistNow("Atributos");
    } else {
      feedback(r.error || "Não foi possível alocar o nó.", true);
    }
    render();
  }

  function respec() {
    const P = PZ();
    if (!state || !P) return;
    const charId = state.saintId || "pegasus";
    const invested = P.investedTotal(state, charId);
    if (invested === 0) return;
    if (Date.now() >= respecArmed) {
      respecArmed = Date.now() + 4000;
      renderFooter();
      feedback("Clique de novo para confirmar a redistribuição (devolve todos os pontos).", false);
      return;
    }
    respecArmed = 0;
    const r = P.respecTree(state, charId);
    if (r.ok) {
      if (window.GameLog) window.GameLog(`Árvore redistribuída: ${r.refunded} ponto(s) devolvido(s).`, "warn");
      feedback(`♻ ${r.refunded} ponto(s) devolvido(s) — monte uma nova build!`, false);
      persistNow("Atributos");
    } else {
      feedback(r.error || "Não foi possível redistribuir.", true);
    }
    render();
  }

  /* ---------- Init ---------- */

  function init(gameState) {
    state = gameState;
    const modal = el("modal-proezas");
    if (!modal) return;
    el("btn-proezas-close")?.addEventListener("click", close);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) { close(); return; }
      if (e.target.id === "btn-pz-respec") { respec(); }
      if (e.target.id === "btn-pz-max") {
        allocMaxMode = !allocMaxMode;
        renderFooter();
        feedback(allocMaxMode ? "⚡ Máximo LIGADO: cada clique enche a corrente." : "Máximo desligado: clique = 1 nível.", false);
      }
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen) close();
    });
    el("btn-top-skills")?.addEventListener("click", toggle);
    el("m-btn-skills")?.addEventListener("click", toggle);
    resetView();
  }

  /** Tick leve: atualiza header/footer se a janela estiver aberta. */
  function update() {
    if (!isOpen || !PZ()) return;
    renderHeader();
    renderFooter();
  }

  return { init, open, close, toggle, render, update, isOpen: isOpenFn };
})();
