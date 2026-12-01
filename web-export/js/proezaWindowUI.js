/**
 * ATRIBUTOS DE COMBATE — janela própria (modal central estilo Árvore).
 *
 * Substitui definitivamente a antiga janela de Skills (Tibia): as Proezas são
 * atributos do Cavaleiro — TODAS sempre ativas, evoluindo com Pontos de Proeza
 * conquistados em combate real e distribuídos manualmente pelo jogador.
 * Núcleo Experience/Level/HP/Cosmo/Speed vive no HUD/Status, não aqui.
 */
window.ProezaWindowUI = (function () {
  "use strict";

  let state = null;
  let isOpen = false;

  function el(id) { return document.getElementById(id); }
  function PZ() { return window.ProezaSystem || null; }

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

  /* Grupos: Universais | Físico | Defesa & Cosmo (3 colunas equilibradas) */
  const GROUPS = [
    { key: "universal", title: "Universais — Fundamentos", icon: "⚔️", filter: (d) => !d.charId },
    { key: "offense", title: "Exclusivas — Ofensiva", icon: "🔥", filter: (d, cid) => ["pegasus", "dragon"].includes(d.charId || "") && (d.charId === cid) },
    { key: "defense", title: "Exclusivas — Defesa & Astúcia", icon: "🛡️", filter: (d, cid) => ["cygnus", "andromeda", "phoenix"].includes(d.charId || "") && (d.charId === cid) }
  ];

  function statChips(def, level) {
    const st = def.stat || {};
    const chips = [];
    if (st.meleeDmgMult) chips.push(`+${Math.round(st.meleeDmgMult * level * 100)}% Dano físico`);
    if (st.skillDmgMult) chips.push(`+${Math.round(st.skillDmgMult * level * 100)}% Dano de magias`);
    if (st.defMult) chips.push(`+${Math.round(st.defMult * level * 100)}% Defesa`);
    if (st.blockMitigationBonus) chips.push(`+${(st.blockMitigationBonus * level * 100).toFixed(1)}% Mitigação de bloqueio`);
    if (st.dodgeBonus) chips.push(`+${(st.dodgeBonus * level * 100).toFixed(1)}% Esquiva`);
    if (st.attackSpeedMult) chips.push(`+${Math.round(st.attackSpeedMult * level * 100)}% Vel. de ataque`);
    if (st.hitBonus) chips.push(`+${Math.round(st.hitBonus * level * 100)}% Precisão`);
    if (st.maxCosmoMult) chips.push(`+${Math.round(st.maxCosmoMult * level * 100)}% Cosmo máx.`);
    if (st.cosmoRegenPctBonus) chips.push(`+${(st.cosmoRegenPctBonus * level * 100).toFixed(1)}% Regeneração de Cosmo`);
    if (st.cosmoRegenBonus) chips.push(`+${(st.cosmoRegenBonus * level).toFixed(1)} Cosmo/s`);
    return chips;
  }

  function nodeCard(def, levels, pts, charId) {
    const st = levels[def.id] || { level: 1 };
    const lv = st.level;
    const P = PZ();
    const maxed = lv >= P.MAX_LEVEL;
    const nextCost = P.investCost(lv);
    const canInvest = !maxed && pts.avail >= nextCost;
    const exclusive = def.charId && def.charId !== charId;
    const chips = statChips(def, lv);
    const eventLabels = {
      hit: "golpes", dodge: "esquivas", block: "bloqueios",
      crit: "críticos", kill: "abates", lowhp: "vida baixa"
    };
    return `
      <div class="pz-attr-card ${maxed ? "is-maxed" : ""} ${canInvest ? "can-invest" : ""}" data-pz-attr="${esc(def.id)}">
        <div class="pz-attr-top">
          <span class="pz-attr-icon" title="${esc(def.name)}">${def.icon}</span>
          <div class="pz-attr-heading">
            <strong class="pz-attr-name">${esc(def.name)}</strong>
            <small class="pz-attr-event">${esc(eventLabels[def.event] || def.event)} • ${exclusive ? "exclusiva" : "universal"}</small>
          </div>
          <span class="pz-attr-level">${lv}<small>/${PZ().MAX_LEVEL}</small></span>
        </div>
        <p class="pz-attr-desc">${esc(def.desc)}</p>
        <div class="pz-attr-chips">${chips.map((c) => `<span class="pz-chip">${esc(c)}</span>`).join("")}</div>
        <div class="pz-attr-foot">
          <span class="pz-attr-progress ${maxed ? "is-max" : ""}">${maxed ? "★ Nível Máximo" : `Nível atual fortalece os efeitos acima`}</span>
          <button type="button" class="pz-invest-btn" data-pz-invest="${esc(def.id)}" ${canInvest ? "" : "disabled"}
            title="${maxed
              ? `Nível máximo (Nv.${P.MAX_LEVEL})`
              : canInvest
                ? `Sobe para o Nv.${lv + 1} custando ${nextCost} Ponto(s) de Proeza — salva no servidor na hora`
                : `Próximo nível (Nv.${lv + 1}) custa ${nextCost} ponto(s) — lute para conquistar mais (você tem ${pts.avail})`}">
            ${maxed
              ? `MÁX Nv.${P.MAX_LEVEL}`
              : canInvest
                ? `+ Subir p/ Nv.${lv + 1} (${nextCost} pt${nextCost > 1 ? "s" : ""})`
                : `Nv.${lv + 1} custa ${nextCost} pts`}
          </button>
        </div>
      </div>
    `;
  }

  function render() {
    const P = PZ();
    if (!state || !P || !isOpen) return;
    P.ensureState(state);
    const charId = state.saintId || "pegasus";
    const ch = charDef(charId);
    const levels = P.getLevels(state, charId);
    const pts = P.getPoints(state, charId);
    const invested = P.getAvailable(charId).reduce((a, d) => a + (levels[d.id].level - 1), 0);

    const titleEl = el("pz-modal-title");
    if (titleEl) titleEl.textContent = `⚔ Atributos de Combate — ${ch.name || charId}`;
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
      progLbl.title = `Cada ${P.PROGRESS_PER_POINT} de progresso = 1 Ponto de Proeza. Subir de nível custa pontos (Nv.2 custa 1, Nv.3 custa 2… até o Nv.${P.MAX_LEVEL}). Lutar contra bonecos de treino não conta.`;
    }

    const body = el("pz-attrs-body");
    if (!body) return;
    const cols = GROUPS.map((g) => {
      const defs = P.getAvailable(charId).filter((d) => g.filter(d, charId));
      return `
        <section class="pz-attr-col">
          <header class="pz-col-head">${g.icon} ${esc(g.title)}</header>
          <div class="pz-col-body">${defs.map((d) => nodeCard(d, levels, pts, charId)).join("") || "<p class='pz-col-empty'>Nada neste grupo para o Cavaleiro atual.</p>"}</div>
        </section>`;
    }).join("");
    body.innerHTML = cols;

    const foot = el("pz-foot-summary");
    if (foot) {
      const invEl = P.investedTotal ? P.investedTotal(state, charId) : invested;
      foot.innerHTML = `Investidos: <b>${invEl}</b> pts • Conquistados: <b>${pts.earned}</b> • Disponíveis: <b>${pts.avail}</b> • <span style="color:#9fb0cc;">Custo cresce por nível: Nv.2 custa 1 pt, Nv.3 custa 2, … Nv.10 custa 9 (total 45 pts/proeza). Investe salva no servidor na hora.</span>`;
    }
  }

  function open() {
    if (!state || !PZ()) return;
    isOpen = true;
    const modal = el("modal-proezas");
    if (!modal) return;
    modal.classList.remove("hidden");
    render();
  }

  function close() {
    isOpen = false;
    const modal = el("modal-proezas");
    if (modal) modal.classList.add("hidden");
  }

  function toggle() { isOpen ? close() : open(); }
  function isOpenFn() { return isOpen; }

  function invest(id) {
    const P = PZ();
    if (!state || !P) return;
    const r = P.investPoint(state, state.saintId || "pegasus", id);
    const fb = el("pz-feedback");
    if (fb) {
      fb.textContent = r.ok ? `${r.icon} ${r.name} evoluiu para o Nível ${r.level}!` : (r.error || "Não foi possível investir.");
      fb.classList.toggle("is-error", !r.ok);
      clearTimeout(fb._t);
      fb._t = setTimeout(() => { fb.textContent = ""; }, 4000);
    }
    if (r.ok) {
      if (window.GameLog) window.GameLog(`Proeza investida: ${r.icon} ${r.name} agora Nível ${r.level} (−${r.cost} pt${r.cost > 1 ? "s" : ""}). Salvando…`, "loot");
      // Persiste NO SERVIDOR na hora: o investimento nunca se perde
      // se a aba cair/recarregar antes do auto-save periódico.
      try {
        if (window.NetworkSync) {
          if (typeof window.NetworkSync.saveLocal === "function") window.NetworkSync.saveLocal(state);
          const pr = typeof window.NetworkSync.saveProgress === "function" ? window.NetworkSync.saveProgress(state, true) : null;
          if (pr && typeof pr.then === "function") {
            pr.then(() => {
              if (window.GameLog) window.GameLog("Atributos salvos no servidor ✓", "info");
            }).catch(() => {});
          }
        }
      } catch (_) {}
    }
    render();
  }

  function init(gameState) {
    state = gameState;
    const modal = el("modal-proezas");
    if (!modal) return;
    el("btn-proezas-close")?.addEventListener("click", close);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) close();
      const btn = e.target.closest("[data-pz-invest]");
      if (btn) invest(btn.getAttribute("data-pz-invest"));
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen) close();
    });
    el("btn-top-skills")?.addEventListener("click", toggle);
    el("m-btn-skills")?.addEventListener("click", toggle);
  }

  /** Tick leve: atualiza pontos/progresso se a janela estiver aberta. */
  function update() { if (isOpen) render(); }

  return { init, open, close, toggle, render, update, isOpen: isOpenFn };
})();
