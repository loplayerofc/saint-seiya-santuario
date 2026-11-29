/**
 * MetaUI — janelas dos sistemas meta:
 *  ⭐ Despertar do Oitavo Sentido [P] | 🌌 Atlas Celeste [U]
 *  🏛️ Casas & Sagas [O]              | 🛡️ Armadura (reparo/durabilidade)
 * Segue o estilo do HUD/janelas existentes (ornate-panel, tokens.css).
 */
window.MetaUI = (function () {
  "use strict";

  let state = null;
  let initialized = false;
  const windows = {}; // key -> {root, body, head}
  let atlasCanvas = null;
  let atlasSelConstId = null;
  let campaignTab = "houses";
  let refreshTimer = null;

  const MB = () => window.MetaBonus;
  const AW = () => window.AwakeningSystem;
  const CS = () => window.ConstellationSystem;
  const AS = () => window.ArmorSystem;
  const HS = () => window.HousesSystem;
  const SG = () => window.SagasSystem;

  /* Arte gerada (sheets) — células de ícones */
  const ART = {
    awakeningIcons: "assets/remake/ui/awakening_icons_v3.png?v=20261125-v4",   // 64px, 6x2
    constellationShards: "assets/remake/ui/constellation_shards_v3.png?v=20261125-v4", // 64px, 12x2
    campaignIcons: "assets/remake/ui/campaign_icons_v3.png?v=20261125-v4",     // 96px, 6x3
    housesIcons: "assets/remake/ui/houses_icons_v3.png?v=20261125-v4",         // 96px, 6x2
    materialsIcons: "assets/remake/ui/materials_icons_v3.png?v=20261125-v4",   // 64px, 6x2
    atlasNebula: "assets/remake/mapa/atlas_nebula_v3.png?v=20261125-v4",       // 256px, 3x1
    ritualGold: "assets/remake/fx/awakening_ritual_gold_v3.png?v=20261125-v4",
    ritualRebirth: "assets/remake/fx/awakening_ritual_rebirth_v3.png?v=20261125-v4"
  };
  const SHARD_ICON_CELL = {
    aries: 0, taurus: 1, gemini: 2, cancer: 3, leo: 4, virgo: 5, libra: 6, scorpio: 7,
    sagittarius: 8, capricorn: 9, aquarius: 10, pisces: 11,
    pegasus: 12, dragon: 13, cygnus: 14, andromeda: 15, phoenix: 16, lupus: 17,
    monoceros: 18, ursa_major: 19, hydra: 20, leo_minor: 21
  };
  const SAGA_EMBLEM_CELL = { arena: 0, temple: 1, rune: 2, trident: 3, crown: 4, gate: 5 };
  const NODE_STATE_CELL = { locked: 6, level_locked: 6, available: 7, in_progress: 8, cleared: 9 };

  function icoCell(sheet, col, row, cellPx, sizePx, extra = "") {
    const totalW = cellPx * 12; // 12 colunas nas sheets de ícones (seguras p/ 6 col também)
    return `<span class="meta-ico-cell ${extra}" style="width:${sizePx}px;height:${sizePx}px;background-image:url('${sheet}');background-size:${totalW * sizePx / cellPx}px ${cellPx * 2 * sizePx / cellPx}px;background-position:-${col * sizePx}px -${row * sizePx}px" aria-hidden="true"></span>`;
  }

  function cfg(id) {
    const c = MB() && MB().getConfig();
    return c && c[id] ? c[id] : null;
  }

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  }
  function fmt(n) { return Math.floor(Number(n) || 0).toLocaleString("pt-BR"); }

  /* Selo do nível de Despertar no botão mobile do Despertar (☰ → ✦). */
  function updateMobileBadges() {
    try {
      const badge = document.getElementById("m-awakening-badge");
      if (!badge) return;
      const lv = Math.floor(Number((state && state.awakening && state.awakening.level) || 0));
      if (lv > 0) {
        badge.textContent = String(lv);
        badge.classList.remove("hidden");
        badge.title = `Despertar ${lv}`;
      } else {
        badge.textContent = "";
        badge.classList.add("hidden");
        badge.title = "";
      }
    } catch (_) { /* badge opcional; não bloqueia o render */ }
  }
  function pct(v, digits = 0) { return `+${(Number(v) || 0 * 1).toFixed(digits).replace(".", ",")}%`.replace("++", "+"); }
  function pctOf(v, digits = 0) {
    const val = (Number(v) || 0) * 100;
    return `+${val.toFixed(digits).replace(".", ",")}%`;
  }

  /* ---------------- Janela genérica (estilo bot-window) ---------------- */

  function makeDraggable(winEl, handleEl) {
    if (!winEl || !handleEl || winEl.dataset.draggable) return;
    winEl.dataset.draggable = "1";
    let drag = null;
    handleEl.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, select")) return;
      const rect = winEl.getBoundingClientRect();
      winEl.style.transform = "none";
      winEl.style.left = rect.left + "px";
      winEl.style.top = rect.top + "px";
      drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      handleEl.setPointerCapture(e.pointerId);
    });
    handleEl.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      winEl.style.left = Math.max(0, Math.min(window.innerWidth - winEl.offsetWidth, e.clientX - drag.dx)) + "px";
      winEl.style.top = Math.max(0, Math.min(window.innerHeight - winEl.offsetHeight, e.clientY - drag.dy)) + "px";
    });
    const stop = () => { drag = null; };
    handleEl.addEventListener("pointerup", stop);
    handleEl.addEventListener("pointercancel", stop);
  }

  function ensureWindow(key, { title, icon, width }) {
    if (windows[key]) return windows[key];
    const root = document.createElement("section");
    root.id = `meta-window-${key}`;
    root.className = "meta-window ornate-panel hidden";
    root.style.width = `min(${width || 760}px, 96vw)`;
    root.style.maxHeight = "86dvh";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", title);
    root.innerHTML = `
      <div class="meta-win-head">
        <div class="meta-win-title"><span class="meta-crest">${icon}</span><span>${esc(title)}</span></div>
        <div class="meta-win-controls">
          <button class="close-drawer-btn" data-meta-close="${key}" title="Fechar">✕</button>
        </div>
      </div>
      <div class="meta-win-nav" data-meta-nav="${key}">
        ${Object.entries(WINDOWS_DEFS).map(([k, w]) => `
          <button class="meta-nav-tab" data-meta-tab="${k}">
            <span class="meta-nav-icon">${w.icon}</span><span class="meta-nav-label">${w.label || w.title}</span>
          </button>`).join("")}
      </div>
      <div class="meta-win-body" data-meta-body="${key}"></div>
      <div class="meta-win-foot" data-meta-foot="${key}"></div>`;
    document.body.appendChild(root);
    makeDraggable(root, root.querySelector(".meta-win-head"));
    windows[key] = {
      root,
      body: root.querySelector("[data-meta-body]"),
      foot: root.querySelector("[data-meta-foot]")
    };
    // Atalhos da barra de navegação: trocam de aba (fecha as demais e abre a clicada)
    root.querySelectorAll("[data-meta-tab]").forEach((btn) => {
      btn.onclick = () => switchMetaTab(btn.dataset.metaTab);
    });
    syncMetaNav(key);
    return windows[key];
  }

  /* Seleciona a aba ativa na barra de navegação de todas as janelas meta abertas. */
  function syncMetaNav(activeKey) {
    document.querySelectorAll(".meta-nav-tab").forEach((btn) => {
      const isActive = btn.dataset.metaTab === activeKey;
      btn.classList.toggle("active", isActive);
      if (isActive && btn.scrollIntoView) {
        try { btn.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) { /* noop */ }
      }
    });
  }

  /* Renderiza a barra de ações fixa (abaixo do conteúdo, sempre visível em mobile/desktop). */
  function renderActionFoot(key, html) {
    const win = windows[key];
    if (win && win.foot) win.foot.innerHTML = html || "";
  }

  /* Troca entre as abas meta: fecha as demais e abre a indicada. */
  function switchMetaTab(key) {
    if (!WINDOWS_DEFS[key]) return;
    Object.keys(windows).forEach((k) => {
      if (k !== key && windows[k]) windows[k].root.classList.add("hidden");
    });
    toggleWindow(key, true);
    syncMetaNav(key);
  }

  /* Dispatch: renderiza a janela correspondente ao key (evita ReferenceError). */
  function renderWindow(key) {
    if (key === "awakening") renderAwakening();
    else if (key === "atlas") renderAtlas();
    else if (key === "campaign") renderCampaign();
    else if (key === "armor") renderArmor();
    else if (key === "runes") renderRunes();
  }

  function toggleWindow(key, force) {
    const w = WINDOWS_DEFS[key];
    const win = ensureWindow(key, w);
    const show = typeof force === "boolean" ? force : win.root.classList.contains("hidden");
    win.root.classList.toggle("hidden", !show);
    if (show) {
      renderWindow(key);
      syncMetaNav(key);
    }
  }

  function isOpen(key) {
    return windows[key] && !windows[key].root.classList.contains("hidden");
  }

  function closeAll() {
    for (const key of Object.keys(WINDOWS_DEFS)) {
      if (windows[key]) windows[key].root.classList.add("hidden");
    }
  }

  /* ---------------- Modal de confirmação (aviso do ritual) ---------------- */

  let confirmEl = null;
  function openConfirm({ title, bodyHtml, confirmLabel, cancelLabel, danger, onConfirm }) {
    if (confirmEl) confirmEl.remove();
    confirmEl = document.createElement("div");
    confirmEl.className = "meta-confirm-backdrop";
    confirmEl.innerHTML = `
      <div class="meta-confirm-panel ${danger ? "danger" : ""}">
        <h3>${esc(title)}</h3>
        <div class="meta-confirm-body">${bodyHtml}</div>
        <div class="meta-confirm-actions">
          <button class="meta-btn" data-confirm-cancel>${esc(cancelLabel || "Cancelar")}</button>
          <button class="meta-btn primary ${danger ? "danger" : ""}" data-confirm-ok>${esc(confirmLabel || "Confirmar")}</button>
        </div>
      </div>`;
    document.body.appendChild(confirmEl);
    confirmEl.querySelector("[data-confirm-cancel]").onclick = () => { confirmEl.remove(); confirmEl = null; };
    confirmEl.querySelector("[data-confirm-ok]").onclick = () => {
      const elRef = confirmEl;
      confirmEl = null;
      elRef.remove();
      if (onConfirm) onConfirm();
    };
  }

  /* ---------------- Janela: DESPERTAR ---------------- */

  function renderAwakening() {
    const win = ensureWindow("awakening", WINDOWS_DEFS.awakening);
    const awCfg = cfg("awakening");
    const aw = AW();
    if (!awCfg || !aw) { win.body.innerHTML = "<p class='muted-note'>Configuração do Despertar não carregada.</p>"; return; }

    aw.ensureState(state, awCfg);
    const level = Math.floor(Number(state.level) || 1);
    const gate = aw.canAwaken(state, awCfg);
    const awState = state.awakening;
    updateMobileBadges();

    const gateHtml = gate.ok
      ? (gate.maxed
        ? `<span class="meta-pill gold">Nível máximo de Despertar (${awCfg.maxAwakeningLevel})</span>`
        : `<span class="meta-pill ok">Pronto para Despertar</span>`)
      : `<span class="meta-pill warn">${esc(gate.reason || `Requer nível ${awCfg.reqLevel} — você está no nível ${level}`)}</span>`;

    // Bônus AUTOMÁTICO do Despertar (2026-11-29): só aura + HP/Cosmo + dano + vel. de ataque
    const prog = awCfg.progression || {};
    const awLv = Math.max(0, Math.floor(Number((state.awakening && state.awakening.level) || 0)));
    const xpFactor = aw.getXpRateFactor ? aw.getXpRateFactor(state, awCfg) : 1;
    const record = aw.getRecordLevel ? aw.getRecordLevel(state, awCfg) : 0;
    const catching = aw.isCatchingUp ? aw.isCatchingUp(state, awCfg) : false;
    const pctTxt = (v) => `${(Math.round((Number(v) || 0) * 1000) / 10).toString().replace(".", ",")}%`;
    const catchMult = Math.max(1, Number(prog.catchUpXpMult) || 1);
    const bonusAt = (n) => (n > 0 && aw.getRebirthBonus ? aw.getRebirthBonus({ awakening: { level: n } }, awCfg) : {});
    const cur = bonusAt(awLv);
    const maxLv = Number(awCfg.maxAwakeningLevel || 20);
    const nextLv = Math.min(maxLv, awLv + 1);
    const nxt = awLv < maxLv ? bonusAt(nextLv) : null;
    const aura = awCfg.aura && Array.isArray(awCfg.aura.levels) ? awCfg.aura.levels : [];
    const auraLevel = aw.getAuraLevel(state, awCfg);
    const auraName = (lv) => { const a = aura.find((x) => x.level === lv); return a ? a.name : null; };
    const rows = [
      { icon: "✨", label: "Aura", cur: auraLevel > 0 ? `Aura ${auraLevel} — ${esc(auraName(auraLevel) || "")}` : "—", next: nxt ? (nextLv <= awCfg.auraMaxLevel ? `Aura ${nextLv} — ${esc(auraName(nextLv) || "")}` : `Aura ${awCfg.auraMaxLevel} (máx.)`) : "" },
      { icon: "❤️", label: "Vida (HP)", cur: `+${pctTxt(cur.hpPct)}`, next: nxt ? `+${pctTxt(nxt.hpPct)}` : "" },
      { icon: "🔷", label: "Cosmo", cur: `+${pctTxt(cur.cosmoPct)}`, next: nxt ? `+${pctTxt(nxt.cosmoPct)}` : "" },
      { icon: "⚔️", label: "Dano (ATQ)", cur: `+${pctTxt(cur.atkPct)}`, next: nxt ? `+${pctTxt(nxt.atkPct)}` : "" },
      { icon: "⚡", label: "Vel. de ataque", cur: `+${pctTxt(cur.attackSpeedPct)}`, next: nxt ? `+${pctTxt(nxt.attackSpeedPct)}` : "" }
    ];
    const bonusTable = `
      <table class="meta-awk-table" style="width:100%;border-collapse:collapse;margin:4px 0 8px;">
        <thead><tr style="text-align:left;opacity:.8">
          <th style="padding:4px 6px">Bônus</th>
          <th style="padding:4px 6px">Agora (Despertar ${awLv})</th>
          ${nxt ? `<th style="padding:4px 6px;color:#ffd54f">No próximo (Despertar ${nextLv})</th>` : ""}
        </tr></thead>
        <tbody>${rows.map((r) => `<tr style="border-top:1px solid rgba(255,255,255,.08)">
          <td style="padding:5px 6px">${r.icon} ${r.label}</td>
          <td style="padding:5px 6px"><b class="meta-desc-num">${r.cur}</b></td>
          ${nxt ? `<td style="padding:5px 6px;color:#ffd54f"><b>${r.next}</b></td>` : ""}
        </tr>`).join("")}</tbody>
      </table>`;

    const xpHtml = awLv > 0
      ? `<span class="meta-pill ${catching ? "ok" : ""}" title="Abaixo do nível recorde o XP rende mais e os mapas ficam liberados até ele.">${catching ? `⚡ XP ×${xpFactor.toFixed(2).replace(".", ",")} até o Nv. ${record} (recorde)` : `Recorde: Nv. ${record} · XP ×${xpFactor.toFixed(2).replace(".", ",")}`} · mapas liberados até o Nv. ${record}</span>`
      : `<span class="meta-pill">1º Despertar exige o Grande Mestre · depois: XP ×${catchMult} até o recorde</span>`;

    const unlocksHtml = (aw.getUnlocks ? aw.getUnlocks(state, awCfg) : []).map((u) => `
      <div class="meta-aura-chip ${u.unlocked ? "unlocked" : ""}" title="${esc(u.desc || "")}">
        <span class="meta-aura-glow l${Math.min(5, Number(u.at) || 1)}"></span> ${Number(u.at)}º Despertar: <b>${esc(u.name)}</b>${u.unlocked ? " ✓" : " 🔒"}
        <small class="muted-note" style="display:block">${esc(u.desc || "")}</small>
      </div>`).join("");

    const auraHtml = aura.map((a) => `
      <div class="meta-aura-chip ${auraLevel >= a.level ? "unlocked" : ""}" title="${esc(a.name)}">
        <span class="meta-aura-glow l${a.level}"></span> Aura ${a.level}: ${esc(a.name)}${auraLevel >= a.level ? " ✓" : ` 🔒 ${a.level}º Despertar`}
      </div>`).join("");

    const badgeCell = awState.level >= 4 ? 11 : (awState.level >= 2 ? 10 : (awState.level >= 1 ? 9 : 8));
    win.body.innerHTML = `
      <div class="meta-awaken-top">
        <div class="meta-awaken-level">
          <span class="meta-awaken-star"></span>
          <div><b>Despertar ${awState.level}</b><span class="muted-note">${esc(awCfg.name)}</span></div>
          ${awState.level > 0 ? icoCell(ART.awakeningIcons, badgeCell, 1, 64, 40) : ""}
        </div>
        ${gateHtml}
        ${xpHtml}
      </div>
      <div class="meta-awaken-hint" style="margin:6px 0">
        <span>Como funciona: no <b>nível ${awCfg.reqLevel}</b> você pode Despertar. O personagem volta ao nível 1, mas <b>ganha para sempre</b> uma aura nova e mais <b>Vida, Cosmo, Dano e Velocidade de ataque</b>. Quanto mais Despertares, maior o bônus. Não há nada para comprar: tudo é automático.</span>
      </div>
      <h4 class="meta-section-title">Bônus do Despertar</h4>
      ${bonusTable}
      <h4 class="meta-section-title">Auras do Despertar (${auraLevel}/${awCfg.auraMaxLevel})</h4>
      <div class="meta-aura-list">${auraHtml}</div>
      <h4 class="meta-section-title">Extras liberados</h4>
      <div class="meta-aura-list">${unlocksHtml}</div>
      <div class="meta-awaken-hint">
        <span class="muted-note">Depois de despertar, subir de novo até o seu recorde rende XP ×${catchMult} e os mapas ficam liberados até ele. No PvP o bônus do Despertar vale metade.</span>
      </div>`;

    // Botão primário fixo na barra de ações da janela (à vista em mobile e desktop)
    renderActionFoot("awakening", `
      <button class="meta-foot-btn meta-btn meta-btn-primary meta-foot-awaken ${gate.ok && !gate.maxed ? "" : "is-disabled"}"
              id="btn-awaken-now" ${gate.ok && !gate.maxed ? "" : "disabled"}>
        ${gate.maxed ? "✦ DESPERTAR MAXIMIZADO ✦" : "🔮 REALIZAR DESPERTAR 🔮"}
      </button>
    `);

    const awakenBtn = win.root.querySelector("#btn-awaken-now");
    if (awakenBtn) {
      awakenBtn.onclick = () => {
        const preview = aw.previewAwaken(state, awCfg);
        if (!preview.allowed) return;
        openConfirm({
          title: "✦ Despertar do Oitavo Sentido",
          danger: true,
          confirmLabel: "Despertar agora",
          bodyHtml: `
            <p>Ganhará <b class="meta-desc-num">+1 Despertar (nível ${preview.nextAwakeningLevel})</b>${preview.auraUnlocked ? ` e a <b>Aura ${preview.auraUnlocked}</b>` : ""}.</p>
            <p>Bônus do Despertar passa a <b class="meta-desc-num">+${pctTxt(preview.legacyNext && preview.legacyNext.hpPct)} Vida / +${pctTxt(preview.legacyNext && preview.legacyNext.cosmoPct)} Cosmo / +${pctTxt(preview.legacyNext && preview.legacyNext.atkPct)} Dano / +${pctTxt(preview.legacyNext && preview.legacyNext.attackSpeedPct)} Vel. de ataque</b>. Recomeça no nível 1 com <b class="meta-desc-num">XP ×${preview.catchUpXpMult}</b> e mapas liberados até o <b>Nv. ${preview.recordLevel}</b>.${preview.unlockNext ? ` Libera: <b>${esc(preview.unlockNext.name)}</b> — ${esc(preview.unlockNext.desc || "")}` : ""}</p>
            <div class="meta-preview-cols">
              <div class="meta-preview-col"><h5>⚠️ Será RESETADO</h5><ul>${Object.values(preview.resets).map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>
              <div class="meta-preview-col"><h5>🔒 Será MANTIDO</h5><ul>${preview.keeps.map((k) => `<li>${esc(k)}</li>`).join("")}</ul></div>
            </div>
            <p class="muted-note">A ação é permanente e não pode ser desfeita.</p>`,
          onConfirm: () => performAwakening()
        });
      };
    }
  }

  /** Overlay de efeito do ritual: anima uma strip de 12 frames (128px) no centro da tela. */
  function playRitualFx(stripUrl, msPerFrame = 130) {
    const img = new Image();
    img.src = stripUrl;
    img.onload = () => {
      const overlay = document.createElement("div");
      overlay.className = "meta-ritual-overlay";
      const canvas = document.createElement("canvas");
      canvas.width = 192;
      canvas.height = 192;
      overlay.appendChild(canvas);
      document.body.appendChild(overlay);
      const ctx = canvas.getContext("2d");
      const frames = Math.max(1, Math.floor(img.width / 128));
      let f = 0;
      const timer = setInterval(() => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(img, f * 128, 0, 128, 128, 0, 0, canvas.width, canvas.height);
        f += 1;
        if (f >= frames) {
          clearInterval(timer);
          overlay.remove();
        }
      }, msPerFrame);
    };
  }

  function performAwakening() {
    const aw = AW();
    playRitualFx(ART.ritualGold, 110);
    setTimeout(() => playRitualFx(ART.ritualRebirth, 110), 700);
    const res = aw.performAwaken(state, cfg("awakening"), { SSConfig: window.SSConfig });
    if (!res.ok) {
      if (window.GameLog) window.GameLog(`⚠️ ${res.error}`, "warn");
      return;
    }
    // Substitui o estado vivo do jogo pelo estado pós-ritual
    const keys = Object.keys(state);
    for (const k of keys) delete state[k];
    Object.assign(state, res.state);
    if (window.MetaBonus) window.MetaBonus.ensureAll(state);
    if (window.CharacterManager && window.CharacterManager.ensureState) {
      window.CharacterManager.ensureState(state);
      if (window.CharacterManager.reconcileStarterLocks) window.CharacterManager.reconcileStarterLocks(state);
    }
    if (window.TrainingSystem && window.TrainingSystem.ensureTrainingState) window.TrainingSystem.ensureTrainingState(state);
    if (window.GameEngine && window.GameEngine.loadRegion) {
      window.GameEngine.loadRegion("sanctuary_athena", 19, 20, { manualTeleport: true });
    }
    if (window.GameLog) window.GameLog(`✦ DESPERTAR ${res.awakeningLevel} CONCLUÍDO! Aura e bônus de Vida, Cosmo, Dano e Vel. de ataque aumentados.`, "loot");
    renderAwakening();
    if (window.GameUI && window.GameUI.renderAll) window.GameUI.renderAll();
  }

  /* ---------------- Janela: ATLAS CELESTE ---------------- */

  function renderAtlas() {
    const win = ensureWindow("atlas", WINDOWS_DEFS.atlas);
    const atlasCfg = cfg("constellations");
    const cs = CS();
    if (!atlasCfg || !cs) { win.body.innerHTML = "<p class='muted-note'>Atlas não carregado.</p>"; return; }
    cs.ensureState(state, atlasCfg);
    const done = cs.countCompleted(state);
    const totalShards = (atlasCfg.constellations || []).reduce((s, k) => s + cs.getShards(state, k.id), 0);
    const needed = (atlasCfg.constellations || []).reduce((s, k) => s + (Array.isArray(k.stars) ? k.stars.length : 0), 0);

    if (!atlasSelConstId && atlasCfg.constellations.length) atlasSelConstId = atlasCfg.constellations[0].id;

    const groups = {};
    for (const k of atlasCfg.constellations || []) {
      (groups[k.group] = groups[k.group] || []).push(k);
    }

    const listHtml = Object.entries(groups).map(([group, list]) => `
      <div class="meta-atlas-group">
        <h5>${esc((atlasCfg.groups && atlasCfg.groups[group]) || group)} <span class="muted-note">${list.filter((k) => cs.isCompleted(state, k.id)).length}/${list.length}</span></h5>
        ${list.map((k) => {
          const p = cs.getProgress(state, atlasCfg, k.id);
          const sel = atlasSelConstId === k.id ? "selected" : "";
          const shardCell = SHARD_ICON_CELL[k.id];
          const dot = shardCell != null
            ? icoCell(ART.constellationShards, shardCell % 12, Math.floor(shardCell / 12), 64, 18)
            : `<span class="meta-shard-dot" style="--c:${esc(k.shardColor)}"></span>`;
          return `<button class="meta-atlas-item ${sel} ${p.completed ? "completed" : ""}" data-atlas-pick="${k.id}" title="${esc(`${k.name}: ${k.bonusLabel || ""}`)}">
            ${dot}
            <span class="meta-atlas-name">${esc(k.name)} <small class="muted-note">${esc(k.bonusLabel || "")}</small></span>
            <span class="meta-atlas-cnt">${p.have}/${p.need}${p.completed ? " ✓" : ""}</span>
          </button>`;
        }).join("")}
      </div>`).join("");

    const bonus = cs.getCompletedBonus(state, atlasCfg);
    const bonusKeys = Object.entries(bonus).map(([k, v]) =>
      `<span class="meta-pill ok">${esc(BONUS_LABELS[k] || k)} ${pctOf(v)}</span>`).join("");

    // Constelação selecionada: o que ela dá e quanto falta
    const selK = cs.findConstellation(atlasCfg, atlasSelConstId);
    const selP = selK ? cs.getProgress(state, atlasCfg, selK.id) : null;
    const selHtml = selK && selP ? `
      <div class="meta-awaken-hint" style="margin:6px 0">
        <b>${esc(selK.name)}</b> — ${selP.completed
          ? `<span style="color:#69f0ae">✓ completa: <b>${esc(selK.bonusLabel || "")}</b> ativo para sempre</span>`
          : `${selP.have}/${selP.need} estrelas acesas · ao completar ganha <b style="color:#ffd54f">${esc(selK.bonusLabel || "")}</b> permanente (faltam ${selP.need - selP.have} estilhaços)`}
      </div>` : "";

    // De onde vêm os estilhaços (dados de constellations.json → globalDrops)
    const gd = atlasCfg.globalDrops || {};
    const sources = [
      gd.bossShardChance ? `Chefes dos mapas: ${Math.round(gd.bossShardChance * 100)}% de chance (+${gd.bossShardQty || 1}; chefe de 500 abates: +${gd.map500ShardQty || 2})` : null,
      gd.houseFirstClearQty ? `1ª vitória em cada Casa do Zodíaco: +${gd.houseFirstClearQty}` : null,
      (gd.weeklyLootQtyMin || gd.weeklyLootQtyMax) ? `Loot semanal das Casas: +${gd.weeklyLootQtyMin || 1}–${gd.weeklyLootQtyMax || gd.weeklyLootQtyMin || 1}` : null,
      gd.sagaChapterQty ? `Capítulos da Campanha: +${gd.sagaChapterQty} (saga completa: +${gd.sagaCompletionQty || 0})` : null
    ].filter(Boolean);

    // Coleções (bônus extra por grupo)
    const cb = atlasCfg.collectionBonuses || {};
    const countGroup = (g) => (atlasCfg.constellations || []).filter((k) => k.group === g);
    const collRows = [
      cb.bronze_all ? { label: cb.bronze_all.label, bonus: cb.bronze_all.bonus, have: countGroup("bronze").filter((k) => cs.isCompleted(state, k.id)).length, need: countGroup("bronze").length } : null,
      cb.zodiac_all ? { label: cb.zodiac_all.label, bonus: cb.zodiac_all.bonus, have: countGroup("zodiac").filter((k) => cs.isCompleted(state, k.id)).length, need: countGroup("zodiac").length } : null,
      cb.all ? { label: cb.all.label, bonus: cb.all.bonus, have: done, need: (atlasCfg.constellations || []).length } : null
    ].filter(Boolean).map((r) => {
      const ok = r.have >= r.need && r.need > 0;
      const bl = Object.entries(r.bonus || {}).map(([k, v]) => `${esc(BONUS_LABELS[k] || k)} ${pctOf(v)}`).join(", ");
      return `<span class="meta-pill ${ok ? "ok" : ""}" title="${esc(r.label)}">${ok ? "✓" : `${r.have}/${r.need}`} ${esc(r.label)}: ${bl}</span>`;
    }).join(" ");

    win.body.innerHTML = `
      <div class="meta-awaken-top">
        <div><b>Atlas Celeste</b> <span class="muted-note">— ${done}/${(atlasCfg.constellations || []).length} constelações completas</span></div>
        <div class="meta-bonus-strip atlas">${bonusKeys || "<span class='muted-note'>Nenhum bônus ainda.</span>"}</div>
      </div>
      <div class="meta-awaken-hint" style="margin:6px 0;line-height:1.45">
        <b>Para que serve:</b> é uma coleção de <b>bônus permanentes</b> (Ataque, Vida, Cosmo, Drop, XP...). Cada <b>estilhaço estelar</b> que você ganha acende 1 estrela de uma constelação; ao acender todas, o bônus dela fica <b>ativo para sempre</b> — inclusive depois do Despertar. Não precisa fazer nada aqui: os estilhaços entram sozinhos (só em constelações ainda incompletas).<br>
        <b>Onde ganhar estilhaços:</b> ${sources.map((t) => esc(t)).join(" · ")}.
      </div>
      ${collRows ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px">${collRows}</div>` : ""}
      ${selHtml}
      <div class="meta-atlas-layout">
        <div class="meta-atlas-list">${listHtml}</div>
        <div class="meta-atlas-sky">
          <canvas id="atlas-sky-canvas" width="420" height="380"></canvas>
          <div id="atlas-tooltip" class="meta-atlas-tooltip"></div>
        </div>
      </div>`;

    win.body.querySelectorAll("[data-atlas-pick]").forEach((b) => {
      b.onclick = () => { atlasSelConstId = b.dataset.atlasPick; renderAtlas(); };
    });

    atlasCanvas = win.body.querySelector("#atlas-sky-canvas");

    // Barra de ações fixa com o resumo do Atlas
    renderActionFoot("atlas", `
      <div class="meta-foot-info">
        <span><b>${done}</b>/${(atlasCfg.constellations || []).length} constelações completas</span>
        <span><b>${fmt(totalShards)}</b>/${fmt(needed)} estrelas acesas</span>
      </div>
    `);

    drawAtlasSky(atlasCfg);
  }

  function drawAtlasSky(atlasCfg) {
    const cs = CS();
    const canvas = atlasCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    // Poeira estelar de fundo
    let seed = 99;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W, y = rnd() * H, r = rnd() * 1.3 + 0.4;
      ctx.fillStyle = `rgba(200,220,255,${0.14 + rnd() * 0.3})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const k = cs.findConstellation(atlasCfg, atlasSelConstId);
    const tooltip = document.getElementById("atlas-tooltip");

    function renderStars() {
      ctx.fillStyle = "#04081a";
      ctx.fillRect(0, 0, W, H);
      if (nebulaImg.complete && nebulaImg.naturalWidth > 0) {
        const tile = k && k.group === "zodiac" ? 2 : (k && k.group === "extra" ? 1 : 0);
        ctx.globalAlpha = 0.9;
        ctx.drawImage(nebulaImg, tile * 256, 0, 256, 256, 0, 0, W, H);
        ctx.globalAlpha = 1;
      }
      // Poeira estelar de fundo
      let seed = 99;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let i = 0; i < 90; i++) {
        const x = rnd() * W, y = rnd() * H, r = rnd() * 1.3 + 0.4;
        ctx.fillStyle = `rgba(200,220,255,${0.14 + rnd() * 0.3})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      if (!k) return;
      const have = cs.getShards(state, k.id);
      const need = k.stars.length;
      const completed = cs.isCompleted(state, k.id);
      const pad = 42;
      const px = (p) => pad + (p[0] / 100) * (W - pad * 2);
      const py = (p) => pad + (p[1] / 100) * (H - pad * 2);

      // Linhas (acesas quando as duas estrelas estão acesas)
      ctx.lineWidth = 1.5;
      for (const [a, b] of k.lines || []) {
        const lit = completed || (have >= a + 1 && have >= b + 1);
        ctx.strokeStyle = lit ? "rgba(120,200,255,0.9)" : "rgba(120,150,220,0.22)";
        ctx.shadowColor = lit ? "rgba(110,190,255,0.9)" : "transparent";
        ctx.shadowBlur = lit ? 6 : 0;
        ctx.beginPath();
        ctx.moveTo(px(k.stars[a]), py(k.stars[a]));
        ctx.lineTo(px(k.stars[b]), py(k.stars[b]));
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      // Estrelas
      k.stars.forEach((p, i) => {
        const lit = completed || have >= i + 1;
        const x = px(p), y = py(p);
        if (lit) {
          ctx.fillStyle = k.shardColor;
          ctx.shadowColor = k.shardColor;
          ctx.shadowBlur = 10;
          ctx.beginPath(); ctx.arc(x, y, 4.2, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          ctx.fillStyle = "#ffffff";
          ctx.beginPath(); ctx.arc(x, y, 1.7, 0, Math.PI * 2); ctx.fill();
          // brilho de 4 pontas
          ctx.strokeStyle = "rgba(255,255,255,0.75)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y);
          ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7);
          ctx.stroke();
        } else {
          ctx.fillStyle = "rgba(140,160,210,0.38)";
          ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
        }
      });
    }

    const nebulaImg = new Image();
    nebulaImg.onload = () => renderStars();
    nebulaImg.onerror = () => renderStars();
    nebulaImg.src = ART.atlasNebula;
    renderStars();

    if (tooltip && k) {
      const have = cs.getShards(state, k.id);
      const need = k.stars.length;
      const completed = cs.isCompleted(state, k.id);
      tooltip.innerHTML = `<b>${esc(k.name)}</b> <span class="muted-note">(${esc((atlasCfg.groups || {})[k.group] || k.group)})</span><br>
        Estrelas acesas: <b class="meta-desc-num">${Math.min(have, need)}/${need}</b> — Estilhaços: <b class="meta-desc-num">${have}/${need}</b><br>
        Bônus ao completar: <b class="meta-desc-num">${esc(k.bonusLabel || "—")}</b>${completed ? " <span class='meta-pill ok'>COMPLETA ✓</span>" : ""}`;
    }
  }

  /* ---------------- Janela: CAMPANHA (Casas + Sagas) ---------------- */

  function renderCampaign() {
    const win = ensureWindow("campaign", WINDOWS_DEFS.campaign);
    const housesCfg = cfg("houses");
    const sagasCfg = cfg("sagas");
    if (!housesCfg && !sagasCfg) { win.body.innerHTML = "<p class='muted-note'>Campanha não carregada.</p>"; return; }

    win.body.innerHTML = `
      <div class="meta-win-tabs">
        <button class="tab-btn ${campaignTab === "houses" ? "active" : ""}" data-camp-tab="houses">🏛️ As 12 Casas</button>
        <button class="tab-btn ${campaignTab === "sagas" ? "active" : ""}" data-camp-tab="sagas">📜 Sagas</button>
      </div>
      <div class="meta-campaign-body"></div>`;

    win.body.querySelectorAll("[data-camp-tab]").forEach((b) => {
      b.onclick = () => { campaignTab = b.dataset.campTab; renderCampaign(); };
    });

    const body = win.body.querySelector(".meta-campaign-body");
    try {
      if (campaignTab === "houses") renderHouses(body, housesCfg);
      else renderSagas(body, sagasCfg);
    } catch (err) {
      body.innerHTML = `<p class="muted-note">⚠️ Não foi possível renderizar a campanha: ${esc(String((err && err.message) || err))}</p>`;
      if (window.GameLog) window.GameLog(`⚠️ Erro na Campanha: ${err && err.message}`, "warn");
    }

    // Barra de ações fixa (à vista em mobile e desktop)
    const cleared = (state.houses && state.houses.cleared || []).length;
    const gmDone = !!(state.houses && state.houses.grandMaster && state.houses.grandMaster.defeated);
    renderActionFoot("campaign", `
      <div class="meta-foot-info">
        <span><b>${cleared}/12</b> Casas</span>
        <span>${gmDone ? "👑 GM derrotado" : "👑 GM pendente"}</span>
      </div>
      <button class="meta-foot-btn meta-btn" id="btn-camp-travel">🧭 Viajar para o Santuário</button>
    `);
    const ct = win.root.querySelector("#btn-camp-travel");
    if (ct) ct.onclick = () => travelToRegion("sanctuary_athena");
  }

  function renderHouses(body, housesCfg) {
    const hs = HS();
    if (!housesCfg || !hs) { body.innerHTML = "<p class='muted-note'>Casas não carregadas.</p>"; return; }
    hs.ensureState(state, housesCfg);
    const cleared = hs.countCleared(state);
    const gm = housesCfg.grandMaster || {};
    const title = housesCfg.title || {};
    const gmOk = hs.canChallengeGrandMaster(state, housesCfg);
    const gmDone = Boolean(state.houses && state.houses.grandMaster && state.houses.grandMaster.defeated);
    const hasTitle = hs.hasTitle(state, title.id);

    const cards = housesCfg.houses.map((h, idx) => {
      const done = hs.isCleared(state, h.id);
      const prevDone = idx === 0 || hs.isCleared(state, housesCfg.houses[idx - 1].id);
      const weekly = hs.hasWeeklyLoot(state, h.id);
      const level = Math.floor(Number(state.level) || 1);
      // Bloqueio real por nível da região (igual ao loadRegion): o botão agora
      // mostra o requisito em vez de deixar clicar e falhar em silêncio.
      const regionReq = window.GameEngine && window.GameEngine.getRegionReqLevel
        ? Math.floor(Number(window.GameEngine.getRegionReqLevel(h.regionId)) || 1) : 1;
      const levelOk = level >= regionReq;
      const stateCls = done ? "cleared" : (prevDone ? (levelOk ? "available" : "locked") : "locked");
      const canGo = prevDone && levelOk;
      return `
        <div class="meta-house-card ${stateCls}">
          <div class="meta-house-order">${h.order}</div>
          <div class="meta-house-info">
            <b>${esc(h.name)}</b>
            <span class="muted-note">${done ? "✅ Vencida — " : ""}${esc(h.bonusLabel || "")}</span>
            <span class="meta-house-week ${weekly ? "claimed" : "pending"}">${done ? (weekly ? "🎁 Loot semanal coletado" : "🎁 Loot semanal disponível") : (prevDone && !levelOk ? `Requer Nv.${regionReq}` : "Bônus da 1ª vitória")}</span>
          </div>
          <button class="meta-btn ${!done && canGo ? "primary" : ""}" data-house-go="${esc(h.regionId)}" ${canGo ? "" : "disabled"} title="${prevDone && !levelOk ? `Requer nível ${regionReq}` : ""}">
            ${done ? "🏛️ Ir" : (prevDone ? (levelOk ? "⚔️ Desafiar" : `🔒 Nv.${regionReq}`) : "🔒")}
          </button>
        </div>`;
    }).join("");

    body.innerHTML = `
      <div class="meta-awaken-top">
        <div><b>Doze Casas do Zodíaco</b> <span class="muted-note">— ${cleared}/12 vencidas • vitórias seguintes dão loot semanal</span></div>
        <div>
          ${hasTitle ? `<span class="meta-pill gold">🏅 ${esc(title.name)}</span>` : ""}
          ${gmDone ? `<span class="meta-pill ok">👑 Grande Mestre derrotado</span>` : ""}
        </div>
      </div>
      <div class="meta-houses-grid">${cards}</div>
      <div class="meta-gm-panel ${gmDone ? "done" : gmOk ? "available" : "locked"}">
        ${icoCell(ART.housesIcons, 2, 1, 96, 52, "meta-gm-ico")}
        <div>
          <b>👑 ${esc(gm.name || "Grande Mestre")}</b>
          <span class="muted-note">${gmOk ? (gmDone ? "Bônus conquistado: " + esc(gm.bonusLabel || "") : "Boss final liberado — aguarda nos " + esc("Campos Elísios") + ". " + esc(gm.bonusLabel || "")) : `Derrote as 12 Casas para desafiá-lo (${cleared}/${gm.reqHousesCleared || 12}).`}</span>
        </div>
        <button class="meta-btn ${gmOk && !gmDone ? "primary" : ""}" id="btn-gm-go" ${gmOk ? "" : "disabled"}>⚔️ Desafiar</button>
      </div>`;

    body.querySelectorAll("[data-house-go]").forEach((b) => {
      b.onclick = () => travelToRegion(b.dataset.houseGo);
    });
    const gmBtn = body.querySelector("#btn-gm-go");
    if (gmBtn) gmBtn.onclick = () => travelToRegion(gm.regionId || "elysium");
  }

  function renderSagas(body, sagasCfg) {
    const sg = SG();
    if (!sagasCfg || !sg) { body.innerHTML = "<p class='muted-note'>Sagas não carregadas.</p>"; return; }
    sg.ensureState(state, sagasCfg);
    const level = Math.floor(Number(state.level) || 1);
    // Tipos de capítulo (renderSagas morria com ReferenceError: typeLabel is not defined
    // e a aba Sagas ficava vazia)
    const TYPE_LABELS = {
      kills_region: "Derrotas na região",
      miniboss_region: "Mini-boss da região",
      boss_region: "Chefe da região",
      map500: "Guardião das 500 derrotas"
    };
    const doneChapters = (sagasCfg.sagas || []).reduce((s, sgx) => s + (sgx.chapters || []).filter((c) => sg.isChapterDone(state, c.id)).length, 0);
    const totalChapters = (sagasCfg.sagas || []).reduce((s, sgx) => s + (sgx.chapters || []).length, 0);

    const sagasHtml = (sagasCfg.sagas || []).map((saga) => {
      const status = sg.getSagaStatus(state, sagasCfg, saga);
      const completed = status === "completed";
      const chapters = (saga.chapters || []).map((ch) => {
        let prevDone = true;
        const idx = saga.chapters.indexOf(ch);
        for (let i = 0; i < idx; i++) prevDone = prevDone && sg.isChapterDone(state, saga.chapters[i].id);
        const st = sg.getChapterStatus(state, sagasCfg, ch, prevDone);
        const prog = sg.getSagaProgress(state, sagasCfg, ch);
        const progTxt = prog.target > 0 ? ` <b class="meta-desc-num">${fmt(prog.count)}/${fmt(prog.target)}</b>` : "";
        const stIcon = st === "cleared" ? "✅" : st === "available" ? "⚔️" : st === "level_locked" ? "🔒" : "⛔";
        const nodeCell = NODE_STATE_CELL[st];
        const nodeIco = nodeCell != null
          ? icoCell(ART.campaignIcons, nodeCell % 6, Math.floor(nodeCell / 6), 96, 26)
          : `<span class="meta-chapter-ico">${stIcon}</span>`;
        return `
          <div class="meta-chapter ${st}" data-chapter="${esc(ch.id)}">
            ${nodeIco}
            <div class="meta-chapter-info">
              <b>${esc(ch.name)}</b>
              <span class="muted-note">${esc(TYPE_LABELS[ch.type] || ch.type || "Missão")} • Nv. ${ch.reqLevel} ${ch.regionId ? "• " + esc(regionName(ch.regionId)) : ""}${progTxt}</span>
            </div>
            <button class="meta-btn" data-saga-go="${esc(ch.regionId || saga.mapRegionId)}" ${st === "available" || st === "level_locked" ? "" : "disabled"}>
              ${st === "cleared" ? "✓" : "Ir"}
            </button>
          </div>`;
      }).join("");
      return `
        <div class="meta-saga ${completed ? "completed" : status === "locked" ? "locked" : ""}">
          <div class="meta-saga-head">
            ${SAGA_EMBLEM_CELL[saga.emblem] != null
              ? icoCell(ART.campaignIcons, SAGA_EMBLEM_CELL[saga.emblem], 0, 96, 34)
              : `<span class="meta-saga-emblem e-${esc(saga.emblem || "star")}"></span>`}
            <div>
              <b>${esc(saga.name)}</b>
              <span class="muted-note">${completed ? "🏆 Saga completa — " : ""}${esc((saga.chapters || []).filter((c) => sg.isChapterDone(state, c.id)).length)}/${(saga.chapters || []).length} capítulos${completed ? " • " + esc(sagasCfg.sagaBonus.label || "") : ""}</span>
            </div>
          </div>
          <div class="meta-chapters">${chapters}</div>
        </div>`;
    }).join("");

    body.innerHTML = `
      <div class="meta-awaken-top">
        <div><b>Campanha das Sagas</b> <span class="muted-note">— ${doneChapters}/${totalChapters} capítulos • cada um dá ${esc(sagasCfg.chapterBonus.label || "")}</span></div>
        <div><span class="meta-pill info">Progresso em ordem • reseta no Despertar</span></div>
      </div>
      ${sagasHtml}`;

    body.querySelectorAll("[data-saga-go]").forEach((b) => {
      b.onclick = () => travelToRegion(b.dataset.sagaGo);
    });
  }

  function regionName(regionId) {
    try {
      const cfgs = window.SSConfig && window.SSConfig.WORLD_REGIONS;
      const r = cfgs && cfgs.find((x) => x.id === regionId);
      return r ? r.name.replace(/^\d+ª Casa: /, "") : regionId;
    } catch (_) { return regionId; }
  }

  function travelToRegion(regionId) {
    closeAll();
    if (!window.GameEngine || !window.GameEngine.loadRegion) return;
    try {
      const req = window.GameEngine.getRegionReqLevel ? window.GameEngine.getRegionReqLevel(regionId) : 1;
      const level = Math.floor(Number(state.level) || 1);
      if (level < req) {
        if (window.GameLog) window.GameLog(`⚠️ Nível insuficiente para ${regionName(regionId)} (Nv.${req}).`, "warn");
        return;
      }
      window.GameEngine.loadRegion(regionId, undefined, undefined, { manualTeleport: true });
    } catch (err) {
      if (window.GameLog) window.GameLog("⚠️ Não foi possível viajar agora.", "warn");
    }
  }

  /* ---------------- Janela: ARMADURA (durabilidade/reparo) ---------------- */

  function renderArmor() {
    const win = ensureWindow("armor", WINDOWS_DEFS.armor);
    const armorCfg = cfg("armorRepair");
    const as = AS();
    if (!armorCfg || !as) { win.body.innerHTML = "<p class='muted-note'>Armadura não carregada.</p>"; return; }
    as.ensureState(state, armorCfg);

    const tierDef = (window.SSConfig && window.SSConfig.ARMOR_TIERS && window.SSConfig.ARMOR_TIERS[state.tier || 0]) || { name: "Bronze" };
    const slotLabels = { helm: "Diadema", chest: "Peitoral", gauntlets: "Manoplas", greaves: "Grevas", relic: "Relíquia" };
    const mapId = (window.GameEngine && window.GameEngine.getCurrentMap && window.GameEngine.getCurrentMap()) ?
      window.GameEngine.getCurrentMap().id : state.regionId;
    const rep = armorCfg.repair || {};
    const npcRegions = rep.npcRegionIds || [];
    const nearMu = npcRegions.includes(mapId);
    const cost = as.getRepairCost(state, armorCfg, { nearMu });
    const bloodId = armorCfg.material.id;
    const bloodName = armorCfg.material.name;
    const blood = (state.materials && state.materials[bloodId]) || 0;
    const optional = Boolean(cost.bloodOptional);
    const anyMissing = cost.missingDur > 0;
    const canPayGold = (state.gold || 0) >= cost.gold;
    const canNormal = anyMissing && canPayGold && blood >= (cost.blood || 0);
    const canReinforced = optional && anyMissing && canPayGold && blood >= (cost.reinforcedBlood || 0);
    const broken = as.countBroken(state);
    const brokenPct = Math.round((armorCfg.brokenPieceStatFactor ?? 0.25) * 100);
    const lossTxt = `${armorCfg.deathDurLossMin}–${armorCfg.deathDurLossMax}`;
    const rebornStep = ((armorCfg.reborn.bonusPerRepairPct || 0) * 100).toFixed(1).replace(".", ",");
    const rebornCap = pctOf(armorCfg.reborn.maxBonusPctPerPiece, 0);
    const muName = esc(rep.remoteNpcName || "Mu de Áries");

    const rows = as.SLOT_KEYS.map((k) => {
      const dur = as.getDurability(state, k);
      const reborn = as.getRebornBonusPct(state, armorCfg, k);
      const brokenPiece = dur <= 0;
      const p = Math.round((dur / armorCfg.maxDurability) * 100);
      const status = brokenPiece ? `<span style="color:#ff5252">QUEBRADA (só ${brokenPct}% dos atributos)</span>` : (dur <= 30 ? `<span style="color:#ffab40">Gasta</span>` : `<span style="color:#69f0ae">OK</span>`);
      return `
        <div class="meta-dur-row ${brokenPiece ? "broken" : dur < 30 ? "low" : ""}">
          <span class="meta-dur-name">${esc(slotLabels[k])}${brokenPiece ? " ⚠️" : ""}</span>
          <div class="meta-dur-track"><div class="meta-dur-fill" style="width:${p}%"></div></div>
          <span class="meta-dur-val">${dur}/${armorCfg.maxDurability}</span>
          <span class="meta-dur-reborn" title="Bônus permanente da Armadura Renascida nesta peça">${status}${reborn > 0 ? ` · Renascida +${pctOf(reborn, 1)}` : ""}</span>
        </div>`;
    }).join("");
    const bloodIco = icoCell(ART.materialsIcons, 0, 0, 64, 18);
    const goldIco = `<img src="assets/ui/icon_gold.png" alt="" style="width:14px;height:14px;vertical-align:-2px;">`;
    const missingGold = Math.max(0, cost.gold - (state.gold || 0));

    win.body.innerHTML = `
      <div class="meta-awaken-top">
        <div><b>Armadura ${esc(tierDef.name)}</b></div>
        <div>${broken > 0 ? `<span class="meta-pill danger">${broken} peça(s) quebrada(s) — atributos reduzidos</span>` : (anyMissing ? `<span class="meta-pill warn">Armadura desgastada</span>` : `<span class="meta-pill ok">Armadura íntegra</span>`)}</div>
      </div>
      <div class="meta-awaken-hint" style="margin:6px 0;line-height:1.45">
        <b>Como funciona</b><br>
        • Cada vez que você <b>morre</b>, todas as peças perdem <b>${lossTxt}</b> de durabilidade.<br>
        • Peça com <b>0</b> fica <b>quebrada</b> e entrega só <b>${brokenPct}%</b> dos atributos dela.<br>
        • <b>Reparar custa só ouro</b> e funciona em qualquer lugar${npcRegions.length ? ` (longe do ${muName} — Santuário ou Rodório &amp; Jamiel — custa +${Math.round((rep.remoteMarkupPct || 0) * 100)}%)` : ""}.<br>
        ${optional ? `• <b>Reparo reforçado</b> (opcional): gasta ${rep.bloodPerReinforcedPiece ?? 1} ${bloodIco} ${esc(bloodName)} por peça e deixa a peça <b>+${rebornStep}% mais forte para sempre</b> (Armadura Renascida, até ${rebornCap} por peça). ${esc(bloodName)} vem da 1ª vitória em cada Casa do Zodíaco, do Grande Mestre e do loot semanal das Casas.` : ""}
      </div>
      <div class="meta-dur-list">${rows}</div>
      <div class="meta-repair-panel">
        <div class="meta-repair-costs">
          ${anyMissing ? `
          <span>🔨 Reparo: <b class="meta-desc-num">${fmt(cost.gold)}</b> ${goldIco} Ouro${cost.blood ? ` + <b>${cost.blood}</b> ${bloodIco} ${esc(bloodName)}` : ""} <span class="muted-note">(${fmt(cost.missingDur)} pontos × ${fmt(cost.perPoint)} ouro${nearMu ? "" : `, +${Math.round((rep.remoteMarkupPct || 0) * 100)}% longe do Mu`})</span></span>
          ${optional ? `<span>🩸 Reforçado: <b class="meta-desc-num">${fmt(cost.gold)}</b> ${goldIco} + <b>${cost.reinforcedBlood}</b> ${bloodIco} ${esc(bloodName)} <span class="muted-note">(você tem ${blood})</span></span>` : ""}
          ${!canPayGold ? `<span class="meta-pill warn">Faltam ${fmt(missingGold)} de ouro</span>` : ""}
          ${cost.discountPct ? `<span class="meta-pill ok">Bônus de Áries: -${Math.round(cost.discountPct * 100)}%</span>` : ""}` : `<span>✓ Nada para reparar agora. Volte aqui depois de morrer algumas vezes.</span>`}
        </div>
        <button class="meta-btn primary" id="btn-armor-repair" ${canNormal ? "" : "disabled"}>${anyMissing ? `🔨 Reparar (${fmt(cost.gold)} ouro)` : "Sem reparos necessários"}</button>
        ${optional ? `<button class="meta-btn" id="btn-armor-repair-plus" ${canReinforced ? "" : "disabled"} title="Gasta ${esc(bloodName)} e dá bônus permanente">🩸 Reparo reforçado</button>` : ""}
      </div>`;

    const doRepair = (reinforced) => {
      const cost2 = as.getRepairCost(state, armorCfg, { nearMu });
      const needBlood = reinforced ? (cost2.reinforcedBlood || 0) : (cost2.blood || 0);
      if (cost2.missingDur <= 0) return;
      if ((state.gold || 0) < cost2.gold) { if (window.GameLog) window.GameLog(`⚠️ Ouro insuficiente para reparar (precisa de ${fmt(cost2.gold)}).`, "warn"); return; }
      if (((state.materials || {})[bloodId] || 0) < needBlood) {
        if (window.GameLog) window.GameLog(`⚠️ Precisa de ${needBlood}x ${bloodName} (1ª vitória nas Casas, Grande Mestre ou loot semanal das Casas).`, "warn"); return;
      }
      state.gold -= cost2.gold;
      if (needBlood > 0) {
        if (window.CraftManager) window.CraftManager.addMaterial(state, bloodId, -needBlood);
        else if (state.materials) state.materials[bloodId] = Math.max(0, (state.materials[bloodId] || 0) - needBlood);
      }
      const res = as.applyRepair(state, armorCfg, { reinforced });
      if (window.GameLog) window.GameLog(res.ok
        ? (res.reborn
          ? `🩸 Armadura reparada e reforçada (${fmt(cost2.gold)} ouro + ${needBlood}x ${bloodName}). Armadura Renascida: +${pctOf(as.getRebornBonusPct(state, armorCfg), 1)} no total.`
          : `🔨 Armadura reparada por ${fmt(cost2.gold)} ouro.`)
        : "Nada a reparar.", "loot");
      renderArmor();
      updateArmorAlert();
      if (window.GameUI && window.GameUI.renderAll) window.GameUI.renderAll();
    };
    const btn = win.body.querySelector("#btn-armor-repair");
    if (btn) btn.onclick = () => doRepair(false);
    const btnPlus = win.body.querySelector("#btn-armor-repair-plus");
    if (btnPlus) btnPlus.onclick = () => doRepair(true);

    // Barra de ações fixa (à vista em mobile e desktop)
    renderActionFoot("armor", `
      <button class="meta-foot-btn meta-btn meta-btn-primary" id="btn-armor-repair-foot" ${canNormal ? "" : "disabled"}>
        ${anyMissing ? `🔨 Reparar (${fmt(cost.gold)} ouro)` : "✓ Armadura íntegra"}
      </button>
      ${optional ? `<button class="meta-foot-btn meta-btn" id="btn-armor-repair-plus-foot" ${canReinforced ? "" : "disabled"}>🩸 Reforçado</button>` : ""}
    `);
    const btn2 = win.root.querySelector("#btn-armor-repair-foot");
    if (btn2) btn2.onclick = () => doRepair(false);
    const btn3 = win.root.querySelector("#btn-armor-repair-plus-foot");
    if (btn3) btn3.onclick = () => doRepair(true);
  }

  /**
   * Aviso de armadura no HUD (abaixo do retrato): aparece quando alguma peça
   * está gasta (≤30) ou quebrada; tocar abre a janela de reparo.
   */
  function updateArmorAlert() {
    try {
      const as = AS();
      const armorCfg = cfg("armorRepair");
      const btn = document.getElementById("hud-armor-alert");
      if (!btn || !as || !armorCfg || !state) return;
      as.ensureState(state, armorCfg);
      const low = as.getLowestDurability ? as.getLowestDurability(state) : 100;
      const broken = as.countBroken(state);
      if (low > 30) { btn.classList.add("hidden"); return; }
      btn.classList.remove("hidden");
      btn.classList.toggle("is-broken", broken > 0);
      btn.textContent = broken > 0 ? `🛡️ ${broken} peça(s) quebrada(s) — Reparar` : `🛡️ Armadura ${low}% — Reparar`;
      btn.title = "Abrir Armadura: reparar com ouro";
      if (!btn.dataset.bound) {
        btn.dataset.bound = "1";
        btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openArmorRepair(); });
      }
    } catch (_) { /* HUD opcional */ }
  }

  function openArmorRepair() {
    Object.keys(windows).forEach((k) => { if (k !== "armor" && windows[k]) windows[k].root.classList.add("hidden"); });
    toggleWindow("armor", true);
  }

  /* ---------------- Janela: RUNAS (Fase C) ---------------- */

  const RS = () => window.RuneSystem;
  // Escolha em edição por slot (mantida entre os re-renders periódicos)
  const runeDraft = {};

  function runeCharInfo() {
    const CM = window.CharacterManager;
    const id = (state && state.saintId) || "pegasus";
    const def = CM && CM.getCharacterDef ? CM.getCharacterDef(id) : null;
    const prog = CM && CM.getEffectiveProgress ? CM.getEffectiveProgress(state, id) : { level: (state && state.level) || 1 };
    const skills = CM && CM.getCharacterSkills ? CM.getCharacterSkills(state, id, 100) : [];
    const level = Math.floor(Number(prog.level) || 1);
    const rs = RS();
    const slotLevel = rs && rs.effectiveLevel ? rs.effectiveLevel(state, level) : level;
    return { id, name: (def && def.name) || id, level, slotLevel, skills };
  }

  function renderRunes() {
    const win = ensureWindow("runes", WINDOWS_DEFS.runes);
    const rs = RS();
    if (!rs || !rs.getRunes().length) { win.body.innerHTML = "<p class='muted-note'>Runas não carregadas.</p>"; renderActionFoot("runes", ""); return; }
    const ch = runeCharInfo();
    const load = rs.getLoadout(state, ch.id);
    const levels = rs.getSlotLevels();
    const skillName = (sid) => { const sk = ch.skills.find((x) => x.id === sid); return sk ? sk.name : sid; };
    const inCombat = Boolean(window.GameEngine && window.GameEngine.isInCombat && window.GameEngine.isInCombat());
    const unlocked = rs.unlockedSlotCount(ch.slotLevel);

    const slots = levels.map((req, i) => {
      const open = ch.slotLevel >= req;
      const cur = load[i];
      const rune = cur ? rs.getRune(cur.runeId) : null;
      const usedRunes = load.filter((x, j) => x && j !== i).map((x) => x.runeId);
      const usedSkills = load.filter((x, j) => x && j !== i).map((x) => x.skillId);
      const draft = runeDraft[`${ch.id}:${i}`] || { runeId: cur ? cur.runeId : "", skillId: cur ? cur.skillId : "" };
      const runeOpts = rs.getRunes().map((r) => `<option value="${esc(r.id)}" ${usedRunes.includes(r.id) ? "disabled" : ""} ${draft.runeId === r.id ? "selected" : ""}>${esc(r.icon || "")} ${esc(r.name)}</option>`).join("");
      const skillOpts = ch.skills.map((sk) => `<option value="${esc(sk.id)}" ${usedSkills.includes(sk.id) ? "disabled" : ""} ${draft.skillId === sk.id ? "selected" : ""}>${esc(sk.name)}${sk.unlocked ? "" : ` (Nv ${sk.unlockLevel})`}</option>`).join("");
      return `
        <div class="meta-rune-slot ${open ? "open" : "locked"} ${rune ? "filled" : ""}" data-rune-slot="${i}">
          <div class="meta-rune-head">
            <b>Slot ${i + 1}</b>
            <span class="meta-pill ${open ? "ok" : ""}">${open ? "Liberado" : `Nível ${req}`}</span>
          </div>
          ${rune ? `
            <div class="meta-rune-cur">
              <span class="meta-rune-ico">${esc(rune.icon || "◈")}</span>
              <div><b>${esc(rune.name)}</b> → ${esc(skillName(cur.skillId))}<br><span class="muted-note">${esc(rs.describeRune(rune))}${open ? "" : " • guardada até o nível " + req}</span></div>
            </div>` : `<div class="muted-note">${open ? "Vazio: escolha uma runa e uma skill." : `Libera quando ${esc(ch.name)} chegar ao nível ${req}.`}</div>`}
          ${open ? `
            <div class="meta-rune-edit">
              <select data-rune-pick="${i}" aria-label="Runa do slot ${i + 1}"><option value="">Runa…</option>${runeOpts}</select>
              <select data-rune-skill="${i}" aria-label="Skill do slot ${i + 1}"><option value="">Skill…</option>${skillOpts}</select>
              <button class="meta-btn primary" data-rune-apply="${i}" ${inCombat ? "disabled title='Saia de combate para trocar'" : ""}>Aplicar</button>
              ${cur ? `<button class="meta-btn" data-rune-clear="${i}" ${inCombat ? "disabled" : ""}>Remover</button>` : ""}
            </div>` : ""}
        </div>`;
    }).join("");

    const catalog = rs.getRunes().map((r) => `
      <div class="meta-rune-cat"><span class="meta-rune-ico">${esc(r.icon || "◈")}</span><div><b>${esc(r.name)}</b> <span class="meta-pill">${esc(r.role || "")}</span><br><span class="muted-note">${esc(rs.describeRune(r))}</span></div></div>`).join("");

    win.body.innerHTML = `
      <div class="meta-awaken-top">
        <div><b>${esc(ch.name)}</b> <span class="muted-note">— Nível ${ch.level}${ch.slotLevel > ch.level ? ` (recorde ${ch.slotLevel})` : ""} • ${unlocked}/${levels.length} slots liberados</span></div>
        ${inCombat ? `<span class="meta-pill danger">Em combate: trocas bloqueadas</span>` : `<span class="meta-pill ok">Trocar é grátis fora de combate</span>`}
      </div>
      <p class="muted-note">Cada slot coloca uma runa numa skill do personagem e soma um efeito a ela (atordoar, marcas, escudo, avanço...). Uma runa por skill e cada runa uma vez. As runas valem por personagem: troque de Cavaleiro para montar as dele. Depois do Despertar os slots contam pelo seu nível recorde: você renasce com as runas.</p>
      <div class="meta-rune-grid">${slots}</div>
      <h4 class="meta-rune-title">Runas disponíveis</h4>
      <div class="meta-rune-catalog">${catalog}</div>`;

    const keyOf = (i) => `${ch.id}:${i}`;
    win.body.querySelectorAll("[data-rune-pick]").forEach((sel) => {
      sel.onchange = () => { const i = sel.dataset.runePick; runeDraft[keyOf(i)] = Object.assign({}, runeDraft[keyOf(i)] || { skillId: (load[i] && load[i].skillId) || "" }, { runeId: sel.value }); };
    });
    win.body.querySelectorAll("[data-rune-skill]").forEach((sel) => {
      sel.onchange = () => { const i = sel.dataset.runeSkill; runeDraft[keyOf(i)] = Object.assign({}, runeDraft[keyOf(i)] || { runeId: (load[i] && load[i].runeId) || "" }, { skillId: sel.value }); };
    });
    const after = (res, okMsg) => {
      if (window.GameLog) window.GameLog(res.ok ? okMsg : `⚠️ ${res.reason}`, res.ok ? "loot" : "warn");
      if (res.ok && window.GameUI && window.GameUI.renderAll) window.GameUI.renderAll();
      renderRunes();
    };
    win.body.querySelectorAll("[data-rune-apply]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.runeApply);
        const runeId = win.body.querySelector(`[data-rune-pick="${i}"]`).value;
        const skillId = win.body.querySelector(`[data-rune-skill="${i}"]`).value;
        const res = rs.setRune(state, ch.id, i, runeId, skillId, { level: ch.slotLevel, skillIds: ch.skills.map((x) => x.id) });
        if (res.ok) delete runeDraft[keyOf(i)];
        const rn = rs.getRune(runeId);
        after(res, `◈ ${rn ? rn.name : "Runa"} aplicada em ${skillName(skillId)}.`);
      };
    });
    win.body.querySelectorAll("[data-rune-clear]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.runeClear);
        delete runeDraft[keyOf(i)];
        after(rs.clearSlot(state, ch.id, i), `Runa removida do slot ${i + 1}.`);
      };
    });
    renderActionFoot("runes", "");
  }

  /* ---------------- Toolbar / teclas / boot ---------------- */

  const WINDOWS_DEFS = {
    awakening: { title: "Despertar do Oitavo Sentido", label: "Despertar", icon: "✦", width: 720 },
    atlas: { title: "Atlas Celeste — Constelações", label: "Atlas", icon: "🌌", width: 780 },
    campaign: { title: "Campanha: Casas & Sagas", label: "Campanha", icon: "🏛️", width: 820 },
    armor: { title: "Armadura — Durabilidade & Reparo", label: "Armadura", icon: "🛡️", width: 640 },
    runes: { title: "Runas — Slots de Skill", label: "Runas", icon: "◈", width: 760 }
  };

  const BONUS_LABELS = {
    xpPct: "XP", dropPct: "Drop", offlinePct: "Offline", cosmoRegenPct: "Regen. Cosmo",
    talentPoints: "Talentos", atkPct: "Ataque", defPct: "Defesa", hpPct: "HP", cosmoPct: "Cosmo",
    critChancePct: "Crítico", critDmgPct: "Dano crítico", dodgePct: "Esquiva",
    attackSpeedPct: "Vel. ataque", lifeDrainPct: "Dreno de vida", freezeChancePct: "Congelar",
    revivePerCombat: "Revives/combate", debuffResistPct: "Resist. debuff", repairDiscountPct: "Desconto reparo"
  };

  function injectToolbarButtons() {
    const bar = document.querySelector(".hud-top-icons");
    if (!bar || bar.querySelector("#btn-top-awakening")) return;
    const anchor = bar.querySelector("#btn-top-settings");
    const mk = (id, icon, title, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ornate-icon-btn meta-icon-btn";
      b.id = id;
      b.title = title;
      b.innerHTML = `<span style="font-size:17px;line-height:1;">${icon}</span>`;
      b.onclick = fn;
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor);
      else bar.appendChild(b);
      return b;
    };
    mk("btn-top-awakening", "✦", "Despertar do Oitavo Sentido [P]", () => toggleWindow("awakening"));
    mk("btn-top-atlas", "🌌", "Atlas Celeste [U]", () => toggleWindow("atlas"));
    mk("btn-top-campaign", "🏛️", "Casas & Sagas [O]", () => toggleWindow("campaign"));
    mk("btn-top-runes", "◈", "Runas [Y]", () => toggleWindow("runes"));
  }

  function bindKeys() {
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes((document.activeElement || {}).tagName)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (window.TutorialUI && window.TutorialUI.isActive && window.TutorialUI.isActive()) return;
      const k = (e.key || "").toLowerCase();
      if (k === "p") { e.preventDefault(); toggleWindow("awakening"); }
      else if (k === "u") { e.preventDefault(); toggleWindow("atlas"); }
      else if (k === "o") { e.preventDefault(); toggleWindow("campaign"); }
      else if (k === "y") { e.preventDefault(); toggleWindow("runes"); }
      else if (k === "escape") {
        if (confirmEl) { confirmEl.remove(); confirmEl = null; return; }
        for (const key of Object.keys(WINDOWS_DEFS)) if (isOpen(key)) { toggleWindow(key, false); return; }
      }
    }, true);
  }

  function init(s) {
    state = s;
    if (initialized) return;
    initialized = true;
    injectToolbarButtons();
    bindKeys();
    // ✕ dos painéis meta (Despertar/Atlas/Sagas/Armaduras): delegação global —
    // os botões são criados dinamicamente em ensureWindow(), então o listener
    // tem que ser por delegação no documento (antes só o ESC fechava).
    document.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-meta-close]") : null;
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        toggleWindow(btn.dataset.metaClose, false);
      }
    });
    refreshTimer = setInterval(() => {
      try {
        updateMobileBadges();
        updateArmorAlert();
        // Re-render periódico: preserva a posição do scroll para o botão
        // "✦ DESPERTAR ✦" não sair da vista (e o scroll não voltar ao topo) no mobile.
        const rerender = (key, fn) => {
          const body = windows[key] && windows[key].body;
          const top = body ? body.scrollTop : 0;
          fn();
          if (body) body.scrollTop = top;
        };
        if (isOpen("awakening") && !confirmEl) rerender("awakening", renderAwakening);
        if (isOpen("atlas")) rerender("atlas", renderAtlas);
        if (isOpen("campaign")) rerender("campaign", renderCampaign);
        if (isOpen("armor")) rerender("armor", renderArmor);
        // Runas: não re-renderiza com um seletor aberto/focado (perderia a escolha)
        if (isOpen("runes") && !(document.activeElement && document.activeElement.closest && document.activeElement.closest("#meta-window-runes"))) rerender("runes", renderRunes);
      } catch (_) { /* render precisa do jogo pronto; a próxima passada tenta de novo */ }
    }, 4000);
  }

  return {
    init,
    toggleWindow,
    closeAll,
    openConfirm,
    isOpen,
    renderArmor,
    openArmorRepair,
    updateArmorAlert,
    renderRunes,
    renderAwakening,
    renderAtlas,
    renderCampaign,
    _internal: { WINDOWS_DEFS, BONUS_LABELS }
  };
})();
