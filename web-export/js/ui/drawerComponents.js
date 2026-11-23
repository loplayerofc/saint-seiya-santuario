/* ==========================================================================
   MODULAR UI COMPONENTS — js/ui/drawerComponents.js
   Componentes reutilizáveis de interface para o Hub Central:
   SlotItem, Estrelas, BarraProgresso, Badge, Tooltip de Comparação,
   Menu de Contexto e Modal de Confirmação.
   ========================================================================== */
window.DrawerUI = (function () {
  "use strict";

  const STORAGE_KEY = "ss_drawer_ui_prefs_v1";

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function savePrefs(patch) {
    const cur = loadPrefs();
    const next = Object.assign({}, cur, patch);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (_) {}
    return next;
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"]/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;"
    }[c]));
  }

  /* ---------- Componente: 7 Estrelas Visuais ---------- */
  function renderStarsHtml(stars, maxStars = 7, unlocked = true, animateFlash = false) {
    const litCount = unlocked ? Math.max(0, Math.min(maxStars, Math.floor(Number(stars || 0)))) : 0;
    let html = `<span class="hero-stars-row" aria-label="${litCount} de ${maxStars} estrelas">`;
    for (let i = 1; i <= maxStars; i++) {
      const lit = i <= litCount;
      const cls = `ds-star ${lit ? "lit" : "dim"}${animateFlash && i === litCount ? " flash" : ""}`;
      html += `<span class="${cls}">★</span>`;
    }
    html += "</span>";
    return html;
  }

  /* ---------- Componente: Barra de Progresso ---------- */
  function renderProgressBarHtml(pct, variant = "") {
    const clamped = Math.max(0, Math.min(100, Number(pct || 0)));
    return `<div class="ds-progress"><div class="ds-progress-fill ${variant}" style="width:${clamped.toFixed(1)}%"></div></div>`;
  }

  /* ---------- Componente: Badge ---------- */
  function renderBadgeHtml(text, variant = "info") {
    return `<span class="ds-badge ${variant}">${escapeHtml(text)}</span>`;
  }

  /* ---------- Helper: Comparação de Item (verde/vermelho) ---------- */
  function buildItemTooltipHtml(item, equippedItem, rarityDef, sellPrice, slotLabel) {
    if (!item) return "";
    const rLabel = (rarityDef && rarityDef.label) || "Comum";
    const rColors = {
      common: "#cfd8dc",
      uncommon: "#81c784",
      rare: "#4fc3f7",
      epic: "#ce93d8",
      gold: "#ffd54f"
    };
    const rColor = rColors[item.rarity] || "#cfd8dc";
    const lvReq = Number(item.level || item.reqLevel || 1);
    const refino = Number(item.refine || item.plus || 0);
    const atk = Number(item.atk || 0);
    const def = Number(item.def || 0);
    const hp = Number(item.hp || 0);
    const cosmo = Number(item.cosmo || 0);
    const resolveRegen = (it) => {
      if (!it) return { hpRegenPct: 0, cosmoRegenPct: 0 };
      let hpPct = Number(it.hpRegenPct || 0);
      let cosmoPct = Number(it.cosmoRegenPct || 0);
      if ((hpPct <= 0 || cosmoPct <= 0) && it.setId && typeof window !== "undefined" && window.CraftManager && typeof window.CraftManager.getPieceRegenBonus === "function") {
        const fb = window.CraftManager.getPieceRegenBonus(it.setId, it.slot, it.rarity || "common", it.enhanceLevel || 0);
        if (hpPct <= 0) hpPct = fb.hpRegenPct;
        if (cosmoPct <= 0) cosmoPct = fb.cosmoRegenPct;
      }
      return {
        hpRegenPct: Number((hpPct * 100).toFixed(2)),
        cosmoRegenPct: Number((cosmoPct * 100).toFixed(2))
      };
    };
    const itemRg = resolveRegen(item);
    const eqRg = resolveRegen(equippedItem);

    const fmtDelta = (val, eqVal, label, suffix = "", dec = 0) => {
      if (val === 0 && eqVal === 0) return "";
      const diff = Number((val - eqVal).toFixed(dec));
      let diffHtml = "";
      if (equippedItem && diff !== 0) {
        diffHtml = diff > 0
          ? ` <span style="color:#81c784">(+${diff}${suffix})</span>`
          : ` <span style="color:#ff8a80">(${diff}${suffix})</span>`;
      } else if (!equippedItem && val > 0) {
        diffHtml = ` <span style="color:#81c784">(+${val}${suffix})</span>`;
      }
      return `<div>${label}: <b>+${val}${suffix}</b>${diffHtml}</div>`;
    };

    const eqAtk = equippedItem ? Number(equippedItem.atk || 0) : 0;
    const eqDef = equippedItem ? Number(equippedItem.def || 0) : 0;
    const eqHp = equippedItem ? Number(equippedItem.hp || 0) : 0;
    const eqCosmo = equippedItem ? Number(equippedItem.cosmo || 0) : 0;

    return `
      <div style="min-width:210px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <b style="color:${rColor};font-size:13px">${escapeHtml(item.name)}${refino > 0 ? ` +${refino}` : ""}</b>
          ${item.locked || item.autoSellProtected ? `<span style="color:#ffd54f;font-size:11px">🔒 Protegido</span>` : ""}
        </div>
        <div style="font-size:11px;color:#b8c9eb;margin:2px 0 5px;">
          <span style="color:${rColor};font-weight:700">${rLabel}</span> • ${escapeHtml(slotLabel || "Equipamento")} • Nv.${lvReq}${item.levelReq ? ` (Req ${item.levelReq})` : ""}${item.setName ? ` • ${escapeHtml(item.setName)}` : ""}
        </div>
        <div style="font-size:11.5px;line-height:1.45;">
          ${fmtDelta(atk, eqAtk, "ATK")}
          ${fmtDelta(def, eqDef, "DEF")}
          ${fmtDelta(hp, eqHp, "HP")}
          ${cosmo > 0 || eqCosmo > 0 ? fmtDelta(cosmo, eqCosmo, "Cosmo") : ""}
          ${itemRg.hpRegenPct > 0 || eqRg.hpRegenPct > 0 ? fmtDelta(itemRg.hpRegenPct, eqRg.hpRegenPct, "Regen HP", "%/s", 2) : ""}
          ${itemRg.cosmoRegenPct > 0 || eqRg.cosmoRegenPct > 0 ? fmtDelta(itemRg.cosmoRegenPct, eqRg.cosmoRegenPct, "Regen Cosmo", "%/s", 2) : ""}
        </div>
        ${item.desc ? `<div style="margin-top:4px;font-size:11px;color:#b8c9eb">${escapeHtml(item.desc)}</div>` : ""}
        <div style="margin-top:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.12);display:flex;justify-content:space-between;font-size:11px;color:#ffd54f;">
          <span>Valor de venda: <b>${sellPrice}</b> Ouro</span>
          ${equippedItem && equippedItem.id !== item.id ? `<span style="color:#9fb7e4">Comparado c/ equipado</span>` : ""}
        </div>
      </div>
    `;
  }

  /* ---------- Componente: SlotItem (56x56px fixo) ---------- */
  function createSlotItem({
    key,
    rarity = "common",
    iconHtml = "",
    topLeft = "",
    topRight = "",
    bottomRight = "",
    selected = false,
    isNew = false,
    draggable = false,
    ariaLabel = ""
  }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `slot-item rarity-${rarity}${selected ? " selected" : ""}${isNew ? " is-new" : ""}`;
    if (key) btn.dataset.slotKey = key;
    if (ariaLabel) btn.setAttribute("aria-label", ariaLabel);
    if (draggable) btn.draggable = true;

    btn.innerHTML = `
      ${iconHtml}
      ${topLeft ? `<span class="slot-badge-tl">${escapeHtml(topLeft)}</span>` : ""}
      ${topRight ? `<span class="slot-badge-tr">${escapeHtml(topRight)}</span>` : ""}
      ${bottomRight ? `<span class="slot-badge-br">${escapeHtml(bottomRight)}</span>` : ""}
    `;
    return btn;
  }

  /* ---------- Menu de Contexto (Clique Direito) ---------- */
  let activeMenuEl = null;
  function closeContextMenu() {
    if (activeMenuEl) {
      activeMenuEl.remove();
      activeMenuEl = null;
    }
  }

  function openContextMenu(x, y, actions) {
    closeContextMenu();
    const menu = document.createElement("div");
    menu.className = "ds-context-menu";
    menu.setAttribute("role", "menu");
    actions.forEach((act) => {
      if (!act) return;
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ds-context-item${act.danger ? " danger" : ""}`;
      b.textContent = act.label;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        closeContextMenu();
        if (act.onClick) act.onClick();
      });
      menu.appendChild(b);
    });
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.min(window.innerWidth - rect.width - 8, Math.max(8, x)) + "px";
    menu.style.top = Math.min(window.innerHeight - rect.height - 8, Math.max(8, y)) + "px";
    activeMenuEl = menu;
  }

  document.addEventListener("click", () => closeContextMenu());
  document.addEventListener("contextmenu", (e) => {
    if (!e.target.closest(".slot-item")) closeContextMenu();
  });

  /* ---------- Modal de Confirmação Reutilizável ---------- */
  let activeModalEl = null;
  function closeConfirmModal() {
    if (activeModalEl) {
      activeModalEl.remove();
      activeModalEl = null;
    }
  }

  function openConfirmModal({
    title,
    bodyHtml,
    confirmLabel = "Confirmar",
    cancelLabel = "Cancelar",
    danger = false,
    onConfirm
  }) {
    closeConfirmModal();
    const wrap = document.createElement("div");
    wrap.className = "ds-modal-backdrop";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = `
      <div class="ds-confirm-card">
        <h4>${escapeHtml(title)}</h4>
        <div>${bodyHtml}</div>
        <div class="ds-confirm-actions">
          <button type="button" class="ds-btn secondary" id="ds-modal-cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="ds-btn ${danger ? "danger" : "primary"}" id="ds-modal-ok">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) closeConfirmModal();
    });
    document.body.appendChild(wrap);
    activeModalEl = wrap;
    wrap.querySelector("#ds-modal-cancel").onclick = closeConfirmModal;
    wrap.querySelector("#ds-modal-ok").onclick = () => {
      closeConfirmModal();
      if (onConfirm) onConfirm();
    };
  }

  return {
    loadPrefs,
    savePrefs,
    escapeHtml,
    renderStarsHtml,
    renderProgressBarHtml,
    renderBadgeHtml,
    buildItemTooltipHtml,
    createSlotItem,
    openContextMenu,
    closeContextMenu,
    openConfirmModal,
    closeConfirmModal
  };
})();
