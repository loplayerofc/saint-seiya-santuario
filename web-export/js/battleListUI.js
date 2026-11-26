window.BattleListUI = (function () {
  const STORAGE_KEY = "ss_battle_list_prefs_v3";
  let state = null;
  let rootEl = null;
  let isOpen = false;
  let dragState = null;
  let refreshAccum = 0;

  let prefs = {
    open: true,
    view: "live", // "live" | "respawn"
    showMonsters: true,
    showNpcs: false,
    showPlayers: false,
    sortBy: "distance",
    windowPos: null
  };

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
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

  function applyDefaultHudDockPos() {
    if (!rootEl) return;
    const isMobile = window.ResponsiveAdapter && window.ResponsiveAdapter.getInfo().mode === "mobile";
    if (isMobile) {
      rootEl.style.left = "auto";
      rootEl.style.right = "8px";
      rootEl.style.top = "";
      return;
    }
    // Sempre ancorada no lado direito da tela, logo abaixo do minimapa e controles de bot
    rootEl.style.left = "auto";
    rootEl.style.right = "12px";
    rootEl.style.top = "228px";
  }

  function clampWindowToViewport() {
    if (!rootEl || rootEl.classList.contains("hidden")) return;
    if (!prefs.windowPos || typeof prefs.windowPos.x !== "number") {
      applyDefaultHudDockPos();
      return;
    }
    const w = rootEl.offsetWidth || 262;
    const h = rootEl.offsetHeight || 280;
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
      prefs.windowPos = { x: parseInt(winEl.style.left, 10), y: parseInt(winEl.style.top, 10) };
      savePrefs();
    };
    handleEl.addEventListener("pointerup", stop);
    handleEl.addEventListener("pointercancel", stop);
  }

  function setView(viewKey) {
    prefs.view = viewKey === "respawn" ? "respawn" : "live";
    savePrefs();
    document.querySelectorAll("[data-bl-view]").forEach((b) => {
      b.classList.toggle("active", b.dataset.blView === prefs.view);
    });
    const fRow = el("bl-filter-row");
    if (fRow) fRow.classList.toggle("hidden", prefs.view === "respawn");
    renderList();
  }

  function toggleWindow(force) {
    isOpen = typeof force === "boolean" ? force : !isOpen;
    prefs.open = isOpen;
    savePrefs();
    if (rootEl) rootEl.classList.toggle("hidden", !isOpen);
    el("btn-top-battle")?.classList.toggle("active", isOpen);
    el("m-btn-battle")?.classList.toggle("active", isOpen);
    if (isOpen) {
      clampWindowToViewport();
      renderList();
    }
  }

  function syncControlsUI() {
    const CM = window.CombatManager;
    if (!CM) return;
    const curStance = CM.getStance().id;
    document.querySelectorAll("[data-combat-stance]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.combatStance === curStance);
    });
    const chase = CM.getChaseMode();
    const chaseBtn = el("btn-combat-chase");
    if (chaseBtn) {
      chaseBtn.classList.toggle("active", chase === "chase");
      chaseBtn.textContent = chase === "chase" ? "🏃 Perseguir" : "🧍 Parado";
      chaseBtn.title = chase === "chase" ? "Modo Perseguir ativo (clique para Parado)" : "Modo Parado (clique para Perseguir)";
    }
    const autoNextChk = el("chk-battle-autotarget");
    if (autoNextChk) autoNextChk.checked = CM.getAutoTargetNext();
  }

  function hpColor(pct) {
    if (pct > 60) return "#4caf50";
    if (pct > 25) return "#ffca28";
    return "#ef5350";
  }

  function levelTierClass(mobLv, playerLv) {
    const diff = mobLv - playerLv;
    if (diff >= 12) return "lv-deadly";
    if (diff >= 4) return "lv-hard";
    if (diff <= -6) return "lv-easy";
    return "lv-even";
  }

  function renderList() {
    if (!window.CombatManager || !window.GameEngine) return;
    const listEl = el("battle-list-entries");
    const countEl = el("battle-list-count");
    const topRespawnEl = el("top-battle-respawn");
    const liveBadge = el("bl-live-badge");
    const respBadge = el("bl-respawn-badge");
    const respStrip = el("bl-respawn-strip");

    const player = window.GameEngine.getPlayerRuntime();
    const monsters = window.GameEngine.getMonsters ? window.GameEngine.getMonsters() : [];
    const map = window.GameEngine.getCurrentMap ? window.GameEngine.getCurrentMap() : null;
    const sel = window.GameEngine.getSelectedMonster ? window.GameEngine.getSelectedMonster() : null;
    const peers = window.GameEngine.getPeerPlayers ? window.GameEngine.getPeerPlayers() : [];
    const playerLv = state ? Math.max(1, Number(state.level || 1)) : 1;

    const entries = window.CombatManager.getBattleListEntries({
      player,
      monsters,
      npcs: (map && map.npcs) || [],
      peers,
      filters: {
        monsters: prefs.showMonsters,
        npcs: prefs.showNpcs,
        players: prefs.showPlayers
      },
      sortBy: prefs.sortBy,
      targetId: sel ? sel.id : null,
      selectedPeerKey: window.GameEngine.getSelectedPeerKey?.() || null,
      maxRangePx: 768,
      tileSize: 64
    });

    const nonTrainers = monsters.filter((m) => m && !m.isTrainer);
    const deadMonsters = nonTrainers
      .filter((m) => m.state === "dead" && !m.riftHeld && !m.isRift) // congelados pela Torre não contam
      .sort((a, b) => (a.respawnTimer || 0) - (b.respawnTimer || 0));

    if (countEl) countEl.textContent = String(entries.length);
    if (liveBadge) liveBadge.textContent = String(entries.length);
    if (respBadge) respBadge.textContent = String(deadMonsters.length);
    if (topRespawnEl) {
      topRespawnEl.classList.toggle("hidden", deadMonsters.length === 0);
      topRespawnEl.textContent = `⏳${deadMonsters.length}`;
    }

    if (!isOpen || !listEl) return;

    if (respStrip) {
      if (prefs.view === "live" && deadMonsters.length > 0) {
        const soonest = Math.max(0.1, deadMonsters[0].respawnTimer || 0);
        respStrip.classList.remove("hidden");
        respStrip.innerHTML = `⏳ <b>${deadMonsters.length}</b> em respawn • próximo em <b>${soonest.toFixed(1)}s</b>`;
      } else {
        respStrip.classList.add("hidden");
      }
    }

    if (prefs.view === "respawn") {
      const aliveCount = nonTrainers.length - deadMonsters.length;
      const summary = `<div class="bl-pop-summary">Mapa: <b>${aliveCount}/${nonTrainers.length}</b> monstros ativos${aliveCount / Math.max(1, nonTrainers.length) < 0.45 ? " • <span class='bl-boost-tag'>Respawn +35%</span>" : ""}</div>`;
      if (deadMonsters.length === 0) {
        listEl.innerHTML = summary + `<div class="bl-empty">Todos os monstros da região estão vivos!</div>`;
        return;
      }
      listEl.innerHTML = summary + deadMonsters.slice(0, 24).map((m) => {
        const rem = Math.max(0, Number(m.respawnTimer || 0));
        const max = Math.max(1, Number(m.respawnMax || m.respawnSec || 6));
        const pct = Math.max(0, Math.min(100, ((max - rem) / max) * 100));
        const ico = m.isBoss ? "👑" : "💀";
        return `
          <div class="bl-row bl-respawn-row${m.isBoss ? " is-boss" : ""}">
            <span class="bl-ico">${ico}</span>
            <span class="bl-main">
              <span class="bl-top">
                <strong class="bl-name">${escapeHtml(m.name)}</strong>
                <small class="bl-meta bl-resp-time">Nv.${m.level} • ${rem.toFixed(1)}s</small>
              </span>
              <span class="bl-hp-track">
                <span class="bl-hp-fill bl-resp-fill" style="width:${pct.toFixed(0)}%;"></span>
              </span>
            </span>
          </div>
        `;
      }).join("");
      return;
    }

    if (entries.length === 0) {
      const emptyHtml = `<div class="bl-empty">Nenhuma criatura próxima.<br/><small>Use [Tab] ou aproxime-se dos campos.</small></div>`;
      if (listEl.dataset.lastHtml !== emptyHtml) {
        listEl.dataset.lastHtml = emptyHtml;
        listEl.innerHTML = emptyHtml;
      }
      return;
    }

    const html = entries.slice(0, 32).map((e) => {
      const icon = e.kind === "npc" ? "💬" : (e.kind === "player" ? (e.isPvp ? "⚔️" : "🛡️") : (e.isBoss ? "👑" : (e.isAttackingPlayer ? "🔥" : "⚔️")));
      const barCol = hpColor(e.hpPct);
      const cls = "bl-row" + (e.isTarget ? " is-target" : "") + (e.isAttackingPlayer ? " is-aggro" : "") + (e.isBoss ? " is-boss" : "") + (e.isPvp ? " is-pvp" : "");
      const lvCls = e.level > 0 ? levelTierClass(e.level, playerLv) : "";
      const lvBadge = e.level > 0 ? `<span class="bl-lv ${lvCls}">Nv.${e.level}</span>` : `<span class="bl-lv">NPC</span>`;
      const hpTag = e.kind === "monster" ? `${Math.round(e.hpPct)}%` : "";
      return `
        <button type="button" class="${cls}" data-bl-id="${escapeHtml(e.id)}" data-bl-kind="${escapeHtml(e.kind)}">
          <span class="bl-ico">${icon}</span>
          <span class="bl-main">
            <span class="bl-top">
              <strong class="bl-name">${e.isTarget ? "🎯 " : ""}${escapeHtml(e.name)}${e.account ? ` <span class="bl-account">@${escapeHtml(e.account)}</span>` : ""}</strong>
              <small class="bl-meta">${lvBadge}${e.isPvp ? ' • <span class="bl-pvp-tag">PvP</span>' : ""} • ${e.distTiles}t</small>
            </span>
            <span class="bl-bar-row">
              <span class="bl-hp-track">
                <span class="bl-hp-fill" style="width:${e.hpPct.toFixed(0)}%;background:${barCol};"></span>
              </span>
              ${hpTag ? `<small class="bl-hp-pct">${hpTag}</small>` : ""}
            </span>
          </span>
        </button>
      `;
    }).join("");

    if (listEl.dataset.lastHtml !== html) {
      listEl.dataset.lastHtml = html;
      listEl.innerHTML = html;
    }
  }

  function update(dt) {
    if (!isOpen) return;
    refreshAccum += dt;
    if (refreshAccum >= 0.25) {
      refreshAccum = 0;
      renderList();
    }
  }

  function init(gameState) {
    state = gameState;
    loadPrefs();
    rootEl = el("battle-list-window");
    if (!rootEl) return;

    const listEl = el("battle-list-entries");
    if (listEl && !listEl.dataset.delegated) {
      listEl.dataset.delegated = "1";
      listEl.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".bl-row[data-bl-id]");
        if (!btn) return;
        const id = btn.dataset.blId;
        const kind = btn.dataset.blKind;
        if (kind === "monster") {
          const curSel = window.GameEngine.getSelectedMonster();
          if (curSel && curSel.id === id) window.GameEngine.selectMonster(null);
          else window.GameEngine.selectMonster(id);
          renderList();
        } else if (kind === "player") {
          window.GameEngine.selectPeer?.(id);
        } else if (kind === "npc") {
          const map = window.GameEngine.getCurrentMap ? window.GameEngine.getCurrentMap() : null;
          const npc = (map?.npcs || []).find((n) => (n.id || ("npc_" + n.name)) === id);
          if (npc) window.GameEngine.walkOrInteractNpc?.(npc);
        }
      });
    }

    const isMobile = window.ResponsiveAdapter && window.ResponsiveAdapter.getInfo().mode === "mobile";
    isOpen = isMobile ? false : prefs.open !== false;
    rootEl.classList.toggle("hidden", !isOpen);
    el("btn-top-battle")?.classList.toggle("active", isOpen);
    el("m-btn-battle")?.classList.toggle("active", isOpen);
    const caret = el("top-battle-caret");
    if (caret) caret.textContent = isOpen ? "▴" : "▾";

    clampWindowToViewport();
    window.addEventListener("resize", clampWindowToViewport);
    makeDraggable(rootEl, el("battle-list-header"));

    el("btn-battle-close")?.addEventListener("click", () => toggleWindow(false));
    el("btn-battle-dock")?.addEventListener("click", () => {
      prefs.windowPos = null;
      savePrefs();
      applyDefaultHudDockPos();
    });
    el("btn-top-battle")?.addEventListener("click", () => toggleWindow());
    el("m-btn-battle")?.addEventListener("click", () => toggleWindow());

    const cycleTarget = () => {
      if (window.GameEngine?.cycleNextTarget) window.GameEngine.cycleNextTarget(520);
      renderList();
    };
    el("btn-bl-next-target")?.addEventListener("click", cycleTarget);

    el("bl-respawn-strip")?.addEventListener("click", () => setView("respawn"));
    document.querySelectorAll("[data-bl-view]").forEach((b) => {
      b.addEventListener("click", () => setView(b.dataset.blView));
    });

    const mChk = el("bl-chk-monsters");
    const nChk = el("bl-chk-npcs");
    const pChk = el("bl-chk-players");
    const sortSel = el("bl-sort-select");

    if (mChk) {
      mChk.checked = prefs.showMonsters;
      mChk.addEventListener("change", () => { prefs.showMonsters = mChk.checked; savePrefs(); renderList(); });
    }
    if (nChk) {
      nChk.checked = prefs.showNpcs;
      nChk.addEventListener("change", () => { prefs.showNpcs = nChk.checked; savePrefs(); renderList(); });
    }
    if (pChk) {
      pChk.checked = prefs.showPlayers;
      pChk.addEventListener("change", () => { prefs.showPlayers = pChk.checked; savePrefs(); renderList(); });
    }
    if (sortSel) {
      sortSel.value = prefs.sortBy;
      sortSel.addEventListener("change", () => { prefs.sortBy = sortSel.value; savePrefs(); renderList(); });
    }

    document.querySelectorAll("[data-combat-stance]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.CombatManager?.setStance(btn.dataset.combatStance);
        syncControlsUI();
      });
    });

    el("btn-combat-chase")?.addEventListener("click", () => {
      if (!window.CombatManager) return;
      const next = window.CombatManager.getChaseMode() === "chase" ? "stand" : "chase";
      window.CombatManager.setChaseMode(next);
      syncControlsUI();
    });

    el("chk-battle-autotarget")?.addEventListener("change", (e) => {
      window.CombatManager?.setAutoTargetNext(e.target.checked);
      syncControlsUI();
    });

    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      if (e.key.toLowerCase() === "l") toggleWindow();
    });

    setView(prefs.view || "live");
    syncControlsUI();
    if (isOpen) renderList();
  }

  return { init, update, toggleWindow, renderList, syncControlsUI, setView };
})();
