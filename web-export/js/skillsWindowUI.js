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

  function skillBonusLabel(id, level, stats) {
    const tr = stats && stats.training ? stats.training : null;
    if (id === "cosmo") {
      const pct = Math.round(((tr ? tr.skillDmgMult : (stats?.skillDmgMult || 1)) - 1) * 100);
      return `+${pct}% Dano Magias`;
    }
    if (id === "attackSpeed") {
      const pct = Math.round(((tr ? tr.attackSpeedMult : (stats?.attackSpeedMult || 1)) - 1) * 100);
      return `+${pct}% Vel. Ataque`;
    }
    if (id === "melee") {
      const pct = Math.round(((tr ? tr.meleeDmgMult : 1) - 1) * 100);
      return `+${pct}% Dano Físico`;
    }
    if (id === "shielding") {
      const pct = Math.round(((tr ? tr.defMult : 1) - 1) * 100);
      return `+${pct}% Defesa`;
    }
    if (id === "dodge") {
      const pct = ((tr ? tr.dodgeBonus : 0) * 100).toFixed(1);
      return `+${pct}% Esquiva`;
    }
    return "";
  }

  function render() {
    if (!state || !window.GameEngine) return;
    const CM = window.CharacterManager;
    if (!isOpen || !rootEl) return;

    const coreEl = el("skills-win-core");
    const listEl = el("skills-win-list");
    const footEl = el("skills-win-foot");
    if (!coreEl || !listEl) return;

    const PS = window.ProgressionSystem;
    const TS = window.TrainingSystem;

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
    const snaps = TS ? TS.getTrainingSkillsSnapshot(state, state.saintId) : [];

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

    const listHtml = snaps.map((s) => {
      const bLbl = skillBonusLabel(s.id, s.level, stats);
      const ptsTxt = s.pointsRequired > 0
        ? `${s.points} / ${s.pointsRequired} pts (${s.progressPct}%)`
        : "NÍVEL MÁXIMO";
      const tip = `${s.name} Nv.${s.level} • ${ptsTxt}${bLbl ? ` • ${bLbl}` : ""}`;
      return `
        <div class="sk-tibia-skill" title="${escapeHtml(tip)}">
          <div class="sk-tibia-row">
            <span class="sk-tibia-name">${s.icon} ${escapeHtml(s.name)}</span>
            <b class="sk-tibia-lv">${s.level}</b>
          </div>
          <div class="sk-tibia-bar-track">
            <div class="sk-tibia-bar-fill" style="width:${s.progressPct}%;"></div>
          </div>
          <div class="sk-tibia-meta">
            <span>${bLbl}</span>
            <span>${s.pointsRequired > 0 ? `${s.progressPct.toFixed(0)}%` : "MAX"}</span>
          </div>
        </div>
      `;
    }).join("");
    if (listEl.dataset.lastHtml !== listHtml) {
      listEl.dataset.lastHtml = listHtml;
      listEl.innerHTML = listHtml;
    }

    if (footEl) {
      const monsters = window.GameEngine.getMonsters ? window.GameEngine.getMonsters() : [];
      const nearTrainer = monsters.some((m) => m.isTrainer && Math.hypot(m.x - runtime.x, m.y - runtime.y) <= 260);
      const footHtml = nearTrainer
        ? `<span class="sk-trainer-active">🎯 Nos Trainers: treine <b>Vel. Ataque</b>, <b>Shield (sparring)</b>, <b>Melee</b> e <b>Magic Level</b> muito mais rápido — e deslogar aqui continua o treino offline (até 12 h)!</span>`
        : `<button type="button" id="btn-go-trainers" class="mini-btn sk-trainer-btn">🎯 Ir aos Trainers (Santuário Esq.)</button>`;
      if (footEl.dataset.lastHtml !== footHtml) {
        footEl.dataset.lastHtml = footHtml;
        footEl.innerHTML = footHtml;
        if (!nearTrainer) {
          el("btn-go-trainers")?.addEventListener("click", () => {
            window.GameEngine?.walkToTrainers?.();
          });
        }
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
