window.SkillsWindowUI = (function () {
  const STORAGE_KEY = "ss_skills_window_prefs_v1";
  let state = null;
  let rootEl = null;
  let isOpen = false;
  let dragState = null;
  let refreshAccum = 0;

  let prefs = {
    open: false,
    windowPos: null
  };

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  }

  function formatNum(n) {
    return Math.floor(Number(n) || 0).toLocaleString("pt-BR");
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) prefs = Object.assign(prefs, JSON.parse(raw));
    } catch (_) {}
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  function applyDefaultDockPos() {
    if (!rootEl) return;
    const isMobile = window.ResponsiveAdapter && window.ResponsiveAdapter.getInfo().mode === "mobile";
    if (isMobile) {
      rootEl.style.left = "8px";
      rootEl.style.right = "auto";
      rootEl.style.top = "";
      return;
    }
    const blOpen = !el("battle-list-window")?.classList.contains("hidden");
    rootEl.style.left = "auto";
    rootEl.style.right = blOpen ? "282px" : "12px";
    rootEl.style.top = "228px";
  }

  function clampWindowToViewport() {
    if (!rootEl || rootEl.classList.contains("hidden")) return;
    if (!prefs.windowPos || typeof prefs.windowPos.x !== "number") {
      applyDefaultDockPos();
      return;
    }
    const w = rootEl.offsetWidth || 226;
    const h = rootEl.offsetHeight || 320;
    const nx = Math.max(6, Math.min(window.innerWidth - w - 6, prefs.windowPos.x));
    const ny = Math.max(52, Math.min(window.innerHeight - h - 72, prefs.windowPos.y));
    rootEl.style.left = nx + "px";
    rootEl.style.top = ny + "px";
    rootEl.style.right = "auto";
  }

  function makeDraggable(winEl, handleEl) {
    if (!winEl || !handleEl) return;
    handleEl.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, select, label")) return;
      const rect = winEl.getBoundingClientRect();
      winEl.style.left = rect.left + "px";
      winEl.style.top = rect.top + "px";
      winEl.style.right = "auto";
      dragState = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top };
      handleEl.setPointerCapture(e.pointerId);
    });
    handleEl.addEventListener("pointermove", (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      const nx = Math.max(4, Math.min(window.innerWidth - winEl.offsetWidth - 4, e.clientX - dragState.ox));
      const ny = Math.max(48, Math.min(window.innerHeight - winEl.offsetHeight - 66, e.clientY - dragState.oy));
      winEl.style.left = nx + "px";
      winEl.style.top = ny + "px";
    });
    const stop = (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      dragState = null;
      const rect = winEl.getBoundingClientRect();
      prefs.windowPos = { x: Math.round(rect.left), y: Math.round(rect.top) };
      savePrefs();
    };
    handleEl.addEventListener("pointerup", stop);
    handleEl.addEventListener("pointercancel", stop);
  }

  function toggleWindow(forceOpen = null) {
    if (!rootEl) return;
    isOpen = forceOpen === null ? !isOpen : Boolean(forceOpen);
    prefs.open = isOpen;
    savePrefs();
    rootEl.classList.toggle("hidden", !isOpen);
    el("btn-top-skills")?.classList.toggle("active", isOpen);
    el("m-btn-skills")?.classList.toggle("active", isOpen);
    if (isOpen) {
      clampWindowToViewport();
      render();
    }
  }

  // Rótulo do bônus de status da proeza no nível atual
  function proezaBonusLabel(def, level) {
    const st = def && def.stat ? def.stat : {};
    const parts = [];
    if (st.meleeDmgMult) parts.push(`+${Math.round(st.meleeDmgMult * level * 100)}% Dano`);
    if (st.skillDmgMult) parts.push(`+${Math.round(st.skillDmgMult * level * 100)}% Dano Magias`);
    if (st.defMult) parts.push(`+${Math.round(st.defMult * level * 100)}% Defesa`);
    if (st.blockMitigationBonus) parts.push(`+${(st.blockMitigationBonus * level * 100).toFixed(1)}% Mitigação`);
    if (st.dodgeBonus) parts.push(`+${(st.dodgeBonus * level * 100).toFixed(1)}% Esquiva`);
    if (st.attackSpeedMult) parts.push(`+${Math.round(st.attackSpeedMult * level * 100)}% Vel. Ataque`);
    if (st.hitBonus) parts.push(`+${Math.round(st.hitBonus * level * 100)}% Precisão`);
    return parts.join(" • ");
  }

  // Estado da UI de proezas (slot com o seletor aberto)
  let proezaOpenSlot = null;

  function render() {
    if (!state || !window.GameEngine) return;
    const CM = window.CharacterManager;
    if (!isOpen || !rootEl) return;

    const coreEl = el("skills-win-core");
    const listEl = el("skills-win-list");
    const footEl = el("skills-win-foot");
    if (!coreEl || !listEl) return;

    const PS = window.ProgressionSystem;
    const PZ = window.ProezaSystem;
    if (PZ && state) PZ.ensureState(state);
    const charId = state.saintId || "pegasus";
    const pzEquipped = PZ ? PZ.getEquipped(state, charId) : [null, null, null];
    const pzLevels = PZ ? PZ.getLevels(state, charId) : {};
    const pzAvailable = PZ ? PZ.getAvailable(charId) : [];

    const prog = CM ? CM.getEffectiveProgress(state) : { level: state.level || 1, xp: state.xp || 0 };
    const xpReq = PS ? PS.getXpRequired(prog.level) : (state.xpToNext || 80);
    const xpCur = Math.floor(prog.xp || 0);
    const xpPct = xpReq > 0 ? Math.min(100, (xpCur / xpReq) * 100) : 100;
    const curLvNum = Math.max(1, Number(prog.level || 1));
    if (Number(coreEl.dataset.cachedLv || 0) !== curLvNum) {
      let baseLvXp = 0;
      if (PS && typeof PS.getXpRequired === "function") {
        for (let lv = 1; lv < curLvNum; lv++) baseLvXp += PS.getXpRequired(lv);
      }
      coreEl.dataset.cachedLv = String(curLvNum);
      coreEl.dataset.cachedBaseXp = String(baseLvXp);
    }
    const totalXp = Number(coreEl.dataset.cachedBaseXp || 0) + xpCur;

    const runtime = window.GameEngine.getPlayerRuntime ? window.GameEngine.getPlayerRuntime() : { hp: 0, maxHp: 0, cosmo: 0, maxCosmo: 0 };
    const stats = window.GameEngine.getComputedStats ? window.GameEngine.getComputedStats() : {};

    const atkSpdPct = Math.round(((stats.attackSpeedMult || 1) - 1) * 100);
    // Ritmo real (já com treino, talentos e buffs ativos): Golpe Básico e técnica Fast
    const basicSec = window.GameEngine.getBasicAttackIntervalSec ? Number(window.GameEngine.getBasicAttackIntervalSec()) : 0;
    let fastSec = 0;
    if (window.SkillSystem && window.SkillSystem.getSkillTiming) {
      const slotTypes = window.SkillSystem.getSlotTypes ? window.SkillSystem.getSlotTypes() : [];
      const fastIdx = Math.max(0, slotTypes.indexOf("fast"));
      const t = window.SkillSystem.getSkillTiming(fastIdx, {}, { atkSpeedMult: window.GameEngine.getAttackSpeedRuntimeMult ? window.GameEngine.getAttackSpeedRuntimeMult() : (stats.attackSpeedMult || 1) });
      fastSec = Number(t && t.cooldown) || 0;
    }
    const magicDmgPct = Math.round(((stats.skillDmgMult || 1) - 1) * 100);
    const speedVal = Math.round(stats.speed || 215);
    const speedTierBonus = Number(stats.speedTierBonus || 0);
    const movePxVal = window.ProgressionSystem && window.ProgressionSystem.getMoveSpeedPx ? Math.round(window.ProgressionSystem.getMoveSpeedPx(speedVal)) : speedVal;
    const nextSpeedLv = (Math.floor((prog.level || 1) / 50) + 1) * 50;

    const coreHtml = `
      <div class="sk-tibia-row"><span>Experience</span><b>${formatNum(totalXp)}</b></div>
      <div class="sk-tibia-row"><span>Level</span><b>${prog.level}</b></div>
      <div class="sk-tibia-bar-track" title="XP para o próximo nível: ${formatNum(xpCur)} / ${formatNum(xpReq)} (${xpPct.toFixed(1)}%)">
        <div class="sk-tibia-bar-fill" style="width:${xpPct.toFixed(1)}%;"></div>
      </div>
      <div class="sk-tibia-row"><span>Hit Points</span><b class="sk-hp-num">${formatNum(runtime.hp)} / ${formatNum(runtime.maxHp || stats.maxHp)}</b></div>
      <div class="sk-tibia-row"><span>Cosmo</span><b class="sk-mp-num">${formatNum(runtime.cosmo)} / ${formatNum(runtime.maxCosmo || stats.maxCosmo)}</b></div>
      <div class="sk-tibia-row" title="Ganha +10 de Velocidade a cada 50 níveis (próximo bônus no Nv.${nextSpeedLv <= 600 ? nextSpeedLv : "MAX"}). No mapa: ${movePxVal} px/s (teto suave de 260; Shift corre +20%)."><span>Speed</span><b>${speedVal}${speedTierBonus > 0 ? ` <small style="color:#8be9ff;">(+${speedTierBonus})</small>` : ""}</b></div>
      <div class="sk-tibia-subgrid">
        <span title="Bônus total de Velocidade de Ataque Básico">⚡ Vel. Atk: <b>+${atkSpdPct}%</b></span>
        <span title="Bônus total de Dano das Magias (Magic Level)">✨ Magia: <b>+${magicDmgPct}%</b></span>
      </div>
      ${basicSec > 0 ? `<div class="sk-tibia-subgrid" title="Ritmo atual. Cada nível de Vel. de Ataque deixa o Golpe Básico e a técnica Fast mais rápidos (pisos: 0,30 s e 0,40 s).">
        <span>⚔️ Golpe: <b>${basicSec.toFixed(2)}s</b> <small>(${(1 / basicSec).toFixed(1)}/s)</small></span>
        ${fastSec > 0 ? `<span>💥 Fast: <b>${fastSec.toFixed(2)}s</b></span>` : ""}
      </div>` : ""}
    `;
    if (coreEl.dataset.lastHtml !== coreHtml) {
      coreEl.dataset.lastHtml = coreHtml;
      coreEl.innerHTML = coreHtml;
    }

    const pzRow = (id, i) => {
      const def = id ? PZ.getDef(id) : null;
      const st = def ? pzLevels[id] : null;
      const req = st ? PZ.getPointsRequired(st.level) : 0;
      const pct = st ? (st.level >= PZ.MAX_LEVEL ? 100 : req > 0 ? Math.min(100, (st.points / req) * 100) : 0) : 0;
      const bLbl = def ? proezaBonusLabel(def, st.level) : "";
      const tip = def ? `${def.name} — ${def.desc} ${bLbl ? `• ${bLbl}` : ""}` : "Slot vazio: equipe uma proeza";
      const choosing = proezaOpenSlot === i;
      const options = choosing
        ? pzAvailable.filter((d) => !pzEquipped.includes(d.id)).map((d) =>
            `<button type="button" class="mini-btn sk-proeza-opt" data-proeza-equip="${i}:${d.id}" title="${escapeHtml(d.desc)}">${d.icon} ${escapeHtml(d.name)} <small>Nv.${pzLevels[d.id].level}</small></button>`).join("")
          : "";
      return `
        <div class="sk-tibia-skill sk-proeza" title="${escapeHtml(tip)}">
          <div class="sk-tibia-row">
            <span class="sk-tibia-name sk-proeza-name">${def ? `${def.icon} ${escapeHtml(def.name)}` : `<b>${i + 1}</b> — slot vazio`}</span>
            <b class="sk-tibia-lv">${def ? st.level : "·"}</b>
          </div>
          ${def ? `
          <div class="sk-tibia-bar-track"><div class="sk-tibia-bar-fill sk-proeza-fill" style="width:${pct.toFixed(1)}%;"></div></div>
          <div class="sk-tibia-meta">
            <span>${bLbl}</span>
            <span>${st.level >= PZ.MAX_LEVEL ? "MAX" : `${Math.round(st.points)}/${req} pts`}</span>
          </div>
          <button type="button" class="mini-btn sk-proeza-btn" data-proeza-unequip="${i}">remover</button>` : `
          <div class="sk-tibia-meta"><span>escolha uma proeza</span></div>
          <button type="button" class="mini-btn sk-proeza-btn" data-proeza-open="${i}">equipar</button>`}
          ${choosing ? `<div class="sk-proeza-opts">${options || "<span class='sk-proeza-none'>Todas as proezas já equipadas</span>"}</div>` : ""}
        </div>
      `;
    };
    const listHtml = `
      <div class="sk-proeza-head">⚔ Proezas de Combate <small>— evoluem só em combate real (mobs/bosses); até 3 equipadas</small></div>
      ${pzEquipped.map((id, i) => pzRow(id, i)).join("")}`;
    if (listEl.dataset.lastHtml !== listHtml) {
      listEl.dataset.lastHtml = listHtml;
      listEl.innerHTML = listHtml;
    }

    if (footEl) {
      const footHtml = `<span class="sk-proeza-foot">Proezas evoluem com o uso: golpes, esquivas, bloqueios, críticos e abates em combate real.</span>`;
      if (footEl.dataset.lastHtml !== footHtml) {
        footEl.dataset.lastHtml = footHtml;
        footEl.innerHTML = footHtml;
      }
    }
  }

  function update(dt) {
    if (!isOpen) return;
    refreshAccum += dt;
    if (refreshAccum >= 0.35) {
      refreshAccum = 0;
      render();
    }
  }

  function init(gameState) {
    state = gameState;
    loadPrefs();
    rootEl = el("skills-list-window");
    if (!rootEl) return;

    const isMobile = window.ResponsiveAdapter && window.ResponsiveAdapter.getInfo().mode === "mobile";
    isOpen = isMobile ? false : Boolean(prefs.open);
    rootEl.classList.toggle("hidden", !isOpen);
    el("btn-top-skills")?.classList.toggle("active", isOpen);
    el("m-btn-skills")?.classList.toggle("active", isOpen);

    clampWindowToViewport();
    window.addEventListener("resize", clampWindowToViewport);
    makeDraggable(rootEl, el("skills-window-header"));

    el("btn-skills-close")?.addEventListener("click", () => toggleWindow(false));
    el("btn-skills-dock")?.addEventListener("click", () => {
      prefs.windowPos = null;
      savePrefs();
      applyDefaultDockPos();
    });
    el("btn-top-skills")?.addEventListener("click", () => toggleWindow());
    el("m-btn-skills")?.addEventListener("click", () => toggleWindow());

    // Proezas: equipar/remover (delegação nos botões da lista)
    rootEl.addEventListener("click", (e) => {
      const equipBtn = e.target.closest("[data-proeza-equip]");
      if (equipBtn && window.ProezaSystem && state) {
        const [slotStr, id] = String(equipBtn.getAttribute("data-proeza-equip")).split(":");
        const slot = Math.max(0, Math.min(2, Number(slotStr) || 0));
        const eq = window.ProezaSystem.getEquipped(state, state.saintId || "pegasus");
        eq[slot] = id;
        window.ProezaSystem.setEquipped(state, state.saintId || "pegasus", eq);
        proezaOpenSlot = null;
        render();
        return;
      }
      const unequipBtn = e.target.closest("[data-proeza-unequip]");
      if (unequipBtn && window.ProezaSystem && state) {
        const slot = Math.max(0, Math.min(2, Number(unequipBtn.getAttribute("data-proeza-unequip")) || 0));
        const eq = window.ProezaSystem.getEquipped(state, state.saintId || "pegasus");
        eq[slot] = null;
        window.ProezaSystem.setEquipped(state, state.saintId || "pegasus", eq);
        render();
        return;
      }
      const openBtn = e.target.closest("[data-proeza-open]");
      if (openBtn) {
        const slot = Number(openBtn.getAttribute("data-proeza-open"));
        proezaOpenSlot = proezaOpenSlot === slot ? null : slot;
        render();
      }
    });

    render();
  }

  return {
    init,
    update,
    render,
    toggleWindow,
    isOpen: () => isOpen
  };
})();
