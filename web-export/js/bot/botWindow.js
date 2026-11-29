window.BotUI = (function () {
  const C = window.SSConfig;
  let state = null;
  let rootEl = null;
  let isOpen = false;
  let dragState = null;

  function el(id) {
    return document.getElementById(id);
  }

  function makeDraggable(winEl, handleEl) {
    if (!winEl || !handleEl) return;
    handleEl.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, select")) return;
      const rect = winEl.getBoundingClientRect();
      winEl.style.transform = "none";
      winEl.style.left = rect.left + "px";
      winEl.style.top = rect.top + "px";
      dragState = {
        id: e.pointerId,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top
      };
      handleEl.setPointerCapture(e.pointerId);
    });
    handleEl.addEventListener("pointermove", (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      const maxX = Math.max(0, window.innerWidth - winEl.offsetWidth);
      const maxY = Math.max(0, window.innerHeight - winEl.offsetHeight);
      const nx = Math.max(0, Math.min(maxX, e.clientX - dragState.offsetX));
      const ny = Math.max(0, Math.min(maxY, e.clientY - dragState.offsetY));
      winEl.style.left = nx + "px";
      winEl.style.top = ny + "px";
    });
    const stopDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      dragState = null;
      const cfg = window.BotManager.getConfig();
      if (cfg) {
        cfg.windowPos = { x: parseInt(winEl.style.left, 10), y: parseInt(winEl.style.top, 10) };
        window.BotManager.saveConfig();
      }
    };
    handleEl.addEventListener("pointerup", stopDrag);
    handleEl.addEventListener("pointercancel", stopDrag);
  }

  function applySavedWindowPos() {
    const cfg = window.BotManager.getConfig();
    if (!rootEl || !cfg) return;
    if (typeof cfg.windowPos?.x === "number" && typeof cfg.windowPos?.y === "number") {
      rootEl.style.transform = "none";
      rootEl.style.left = Math.max(8, Math.min(window.innerWidth - 320, cfg.windowPos.x)) + "px";
      rootEl.style.top = Math.max(8, Math.min(window.innerHeight - 240, cfg.windowPos.y)) + "px";
    }
  }

  function toggleWindow(force) {
    isOpen = typeof force === "boolean" ? force : !isOpen;
    if (rootEl) rootEl.classList.toggle("hidden", !isOpen);
    if (isOpen) {
      applySavedWindowPos();
      renderTabs();
    }
  }

  function switchTab(tabKey) {
    const cfg = window.BotManager.getConfig();
    if (cfg) {
      cfg.activeTab = tabKey;
      window.BotManager.saveConfig();
    }
    document.querySelectorAll("[data-bot-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.botTab === tabKey);
    });
    ["skills", "hunt", "potions", "loot"].forEach((k) => {
      const pane = el("bot-pane-" + k);
      if (pane) pane.classList.toggle("active", k === tabKey);
    });
    renderTabs();
  }

  function renderHudIndicator() {
    const status = window.BotManager.getStatus();
    const cfg = window.BotManager.getConfig();
    const label = status.enabled ? (status.pausedByPlayer ? "PAUSADO" : "ON") : "OFF";

    const masterBtn = el("hud-bot-toggle");
    if (masterBtn) {
      masterBtn.classList.toggle("active", status.enabled && !status.pausedByPlayer);
      masterBtn.classList.toggle("paused", status.enabled && status.pausedByPlayer);
      masterBtn.innerHTML = `<span class="bot-dot"></span> Bot: <b>${label}</b>`;
      masterBtn.title = `Bot (${status.activity || label}) — Clique para ligar/desligar`;
    }

    const mobileBotBtn = el("btn-mobile-bot-toggle");
    if (mobileBotBtn) {
      mobileBotBtn.classList.toggle("active", status.enabled && !status.pausedByPlayer);
      mobileBotBtn.classList.toggle("paused", status.enabled && status.pausedByPlayer);
      mobileBotBtn.textContent = status.enabled ? (status.pausedByPlayer ? "⏸️" : "🤖 ON") : "🤖 OFF";
    }

    const innerMaster = el("bot-win-master-btn");
    if (innerMaster) {
      innerMaster.classList.toggle("active", status.enabled);
      innerMaster.textContent = status.enabled ? "🟢 Bot: LIGADO" : "⚫ Bot: DESLIGADO";
    }

    const banner = el("bot-pause-banner");
    const bannerTxt = el("bot-pause-text");
    if (banner && bannerTxt) {
      if (status.enabled && status.pausedByPlayer) {
        banner.classList.remove("hidden");
        bannerTxt.textContent = cfg.autoResumeSec > 0
          ? `Controle manual ativo • Retomando em ${Math.ceil(status.resumeCountdown)}s`
          : "Controle manual ativo • Bot pausado";
      } else {
        banner.classList.add("hidden");
      }
    }

    const alertEl = el("bot-status-alert");
    if (alertEl) {
      alertEl.textContent = status.stopReason
        ? `Parado: ${status.stopReason}`
        : (status.enabled ? (status.activity || status.lastAlert || "") : (status.lastAlert || ""));
    }
  }

  function renderSkillsTab() {
    const cfg = window.BotManager.getConfig();
    const list = el("bot-skills-list");
    if (!list || !cfg) return;
    list.innerHTML = "";

    // Card dedicado do Auto-Combo Cósmico (Aura do Cavaleiro integrada ao Combo)
    const comboCfg = cfg.combo || (cfg.combo = { enabled: true, minEnemies: 1, hpBelowPct: 100 });
    const bSt = window.GameEngine && window.GameEngine.getCharacterBuffStatus
      ? window.GameEngine.getCharacterBuffStatus()
      : { name: "Aura Cósmica", icon: "🔥", desc: "+ATK, Vel. Ataque e Crítico com aura ao redor do cavaleiro" };
    const cbLive = window.GameEngine && window.GameEngine.getComboState ? window.GameEngine.getComboState() : null;
    const activeSkills = window.GameEngine && window.GameEngine.getActiveSkills ? window.GameEngine.getActiveSkills() : [];
    const saintId = (state && state.saintId) || "pegasus";
    const saintObj = (window.CharacterManager && window.CharacterManager.getCharacterDef(saintId)) || C.SAINTS[0];
    const optimalInfo = (window.BotSkillRotation && window.BotSkillRotation.getOptimalComboInfo)
      ? window.BotSkillRotation.getOptimalComboInfo(saintId)
      : { label: "Melhor Ordem de Combo" };
    const seqHtml = activeSkills.map((sk, idx) => {
      const cls = !sk.unlocked
        ? "opacity:0.35;"
        : (cbLive && idx === cbLive.lastSlot && cbLive.count > 0
            ? "background:rgba(255,213,79,0.28);border-color:#ffd54f;color:#fff;"
            : (cbLive && idx === cbLive.nextSlot ? "background:rgba(82,196,255,0.24);border-color:#52c4ff;color:#fff;" : ""));
      return `<span style="display:inline-flex;align-items:center;gap:2px;padding:2px 5px;border:1px solid rgba(255,255,255,0.18);border-radius:4px;font-size:10px;${cls}" title="${sk.name}">${idx + 1}.${sk.icon || "✦"}</span>`;
    }).join("");
    const comboCard = document.createElement("div");
    comboCard.className = "bot-skill-card";
    comboCard.style.borderColor = "rgba(255, 193, 7, 0.55)";
    comboCard.style.background = "linear-gradient(180deg, rgba(46, 30, 12, 0.72) 0%, rgba(16, 20, 42, 0.9) 100%)";
    comboCard.innerHTML = `
      <div class="bot-skill-head">
        <label class="bot-check">
          <input type="checkbox" class="combo-enable" ${comboCfg.enabled !== false ? "checked" : ""} />
          <span><b>[Combo]</b> ${bSt.icon || "✦"} <b>Combo de ${saintObj ? saintObj.name.split(" ")[0] : "Cavaleiro"} (${bSt.name})</b></span>
        </label>
        <span class="muted-note" style="margin:0;font-size:10px;color:#ffd54f;">${cbLive && cbLive.count > 0 ? `Ativo x${cbLive.count} (+${Math.round((cbLive.chainMult - 1) * 100)}%)` : "12 Magias • Aura 30s"}</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;margin:5px 0 6px 0;">${seqHtml}</div>
      <div class="bot-skill-fields">
        <label>Inimigos &gt;=:
          <input type="number" class="combo-min-enemies" min="1" max="10" value="${comboCfg.minEnemies || 1}" style="width:46px" />
        </label>
        <label>HP &lt;= %:
          <input type="number" class="combo-hp-below" min="10" max="100" value="${comboCfg.hpBelowPct ?? 100}" style="width:52px" />
        </label>
        <button type="button" class="mini-btn combo-optimal-btn" title="${optimalInfo.label}" style="background:linear-gradient(135deg,#f6c453,#d99021);color:#141726;font-weight:700;border-color:#ffd54f;">⚡ Melhor Ordem (${saintObj ? saintObj.name.split(" ")[0] : "Cavaleiro"})</button>
      </div>
      <div class="muted-note" style="margin:4px 0 0 0;font-size:10.5px;">Estratégia recomendada: <b style="color:#ffd54f;">${optimalInfo.label}</b></div>
    `;
    comboCard.querySelector(".combo-enable").addEventListener("change", (e) => {
      comboCfg.enabled = e.target.checked;
      window.BotManager.saveConfig();
    });
    comboCard.querySelector(".combo-min-enemies").addEventListener("change", (e) => {
      comboCfg.minEnemies = Math.max(1, Math.min(10, Number(e.target.value) || 1));
      window.BotManager.saveConfig();
    });
    comboCard.querySelector(".combo-hp-below").addEventListener("change", (e) => {
      comboCfg.hpBelowPct = Math.max(10, Math.min(100, Number(e.target.value) || 100));
      window.BotManager.saveConfig();
    });
    comboCard.querySelector(".combo-optimal-btn").addEventListener("click", () => {
      if (window.BotManager && window.BotManager.applyOptimalCombo) {
        window.BotManager.applyOptimalCombo();
        renderSkillsTab();
      }
    });
    list.appendChild(comboCard);

    const ordered = [...cfg.skills].sort((a, b) => a.priority - b.priority);
    let dragSlot = null;

    ordered.forEach((rule, orderIdx) => {
      const sk = window.BotSkillRotation.getSkillDef(state, rule.slot);
      if (!sk) return;

      const card = document.createElement("div");
      card.className = `bot-skill-card${sk.unlocked === false ? " locked" : ""}`;
      card.draggable = true;
      card.dataset.slot = String(rule.slot);

      card.addEventListener("dragstart", () => {
        dragSlot = rule.slot;
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => card.classList.remove("dragging"));
      card.addEventListener("dragover", (e) => e.preventDefault());
      card.addEventListener("drop", (e) => {
        e.preventDefault();
        if (dragSlot === null || dragSlot === rule.slot) return;
        const from = ordered.findIndex((x) => x.slot === dragSlot);
        const to = ordered.findIndex((x) => x.slot === rule.slot);
        if (from === -1 || to === -1) return;
        const [moved] = ordered.splice(from, 1);
        ordered.splice(to, 0, moved);
        ordered.forEach((item, i) => { item.priority = i; });
        window.BotManager.saveConfig();
        renderSkillsTab();
      });

      const iconHtml = sk.iconUrl
        ? `<img src="${sk.iconUrl}" alt="${sk.name}" />`
        : `<span>${sk.icon || "✦"}</span>`;
      const lockBadge = sk.unlocked === false
        ? `<span class="bot-skill-pill lock">Nv.${sk.unlockLevel || 1}</span>`
        : `<span class="bot-skill-pill gold">Liberada</span>`;

      card.innerHTML = `
        <div class="bot-skill-head">
          <span class="drag-handle" title="Arraste para reordenar">☰</span>
          <input type="checkbox" class="sk-enable" ${rule.enabled ? "checked" : ""} />
          <div class="bot-skill-icon-wrap">${iconHtml}</div>
          <div class="bot-skill-title-col">
            <div class="bot-skill-title-row"><b>[${rule.slot + 1}]</b> <span>${sk.name}</span></div>
            <div class="bot-skill-meta-pills">
              ${lockBadge}
              <span class="bot-skill-pill">Cosmo ${sk.cost}</span>
              <span class="bot-skill-pill">CD ${sk.cooldown}s</span>
            </div>
          </div>
          <div class="prio-btns">
            <button type="button" class="mini-icon-btn sk-up" ${orderIdx === 0 ? "disabled" : ""}>▲</button>
            <button type="button" class="mini-icon-btn sk-down" ${orderIdx === ordered.length - 1 ? "disabled" : ""}>▼</button>
          </div>
        </div>
        <div class="bot-skill-fields">
          <label>Cosmo mín:
            <input type="number" class="sk-cosmo-val" min="0" max="500" value="${rule.minCosmoValue}" style="width:54px" />
            <select class="sk-cosmo-mode">
              <option value="pct" ${rule.minCosmoMode === "pct" ? "selected" : ""}>%</option>
              <option value="val" ${rule.minCosmoMode === "val" ? "selected" : ""}>valor</option>
            </select>
          </label>
          <label>HP &lt;= %:
            <input type="number" class="sk-hp-below" min="5" max="100" value="${rule.hpBelowPct}" style="width:52px" />
          </label>
          <label>Inimigos &gt;=:
            <input type="number" class="sk-min-enemies" min="0" max="10" value="${rule.minEnemies}" style="width:46px" />
          </label>
          <label class="bot-check">
            <input type="checkbox" class="sk-req-target" ${rule.requireTarget ? "checked" : ""} />
            <span>Só c/ alvo</span>
          </label>
        </div>
      `;

      card.querySelector(".sk-enable").addEventListener("change", (e) => {
        rule.enabled = e.target.checked;
        window.BotManager.saveConfig();
      });
      card.querySelector(".sk-cosmo-val").addEventListener("change", (e) => {
        rule.minCosmoValue = Math.max(0, Number(e.target.value) || 0);
        window.BotManager.saveConfig();
      });
      card.querySelector(".sk-cosmo-mode").addEventListener("change", (e) => {
        rule.minCosmoMode = e.target.value;
        window.BotManager.saveConfig();
      });
      card.querySelector(".sk-hp-below").addEventListener("change", (e) => {
        rule.hpBelowPct = Math.max(5, Math.min(100, Number(e.target.value) || 100));
        window.BotManager.saveConfig();
      });
      card.querySelector(".sk-min-enemies").addEventListener("change", (e) => {
        rule.minEnemies = Math.max(0, Math.min(10, Number(e.target.value) || 0));
        window.BotManager.saveConfig();
      });
      card.querySelector(".sk-req-target").addEventListener("change", (e) => {
        rule.requireTarget = e.target.checked;
        window.BotManager.saveConfig();
      });
      card.querySelector(".sk-up").addEventListener("click", () => {
        if (orderIdx === 0) return;
        const prev = ordered[orderIdx - 1];
        const tmp = prev.priority;
        prev.priority = rule.priority;
        rule.priority = tmp;
        window.BotManager.saveConfig();
        renderSkillsTab();
      });
      card.querySelector(".sk-down").addEventListener("click", () => {
        if (orderIdx >= ordered.length - 1) return;
        const nxt = ordered[orderIdx + 1];
        const tmp = nxt.priority;
        nxt.priority = rule.priority;
        rule.priority = tmp;
        window.BotManager.saveConfig();
        renderSkillsTab();
      });

      list.appendChild(card);
    });
  }

  function renderHuntTab() {
    const cfg = window.BotManager.getConfig();
    const map = window.GameEngine.getCurrentMap();
    if (!cfg || !map) return;

    el("bot-hunt-enabled").checked = cfg.hunt.enabled;
    el("bot-hunt-priority").value = cfg.hunt.targetPriority;
    el("bot-hunt-timeout").value = String(cfg.hunt.unreachableTimeoutSec);
    el("bot-hunt-stop-hp").value = String(cfg.hunt.stopHpPct);
    el("bot-hunt-stop-inv").checked = cfg.hunt.stopOnFullInventory;
    el("bot-hunt-kiting").checked = Boolean(cfg.hunt.keepDistance);
    el("bot-hunt-retreat").checked = Boolean(cfg.hunt.retreatOnLowHp);
    if (el("bot-hunt-auto-region")) el("bot-hunt-auto-region").checked = Boolean(cfg.hunt.autoAdvanceRegion);
    if (el("bot-hunt-follow")) el("bot-hunt-follow").checked = cfg.hunt.followAttack !== false;
    if (el("bot-hunt-boss-prio")) el("bot-hunt-boss-prio").checked = cfg.hunt.prioritizeBoss !== false;
    if (el("bot-hunt-lure")) el("bot-hunt-lure").checked = Boolean(cfg.hunt.lureEnabled);
    if (el("bot-hunt-abyss")) el("bot-hunt-abyss").checked = Boolean(cfg.hunt.autoAbyssTower);
    if (el("bot-hunt-lure-count")) el("bot-hunt-lure-count").value = String(cfg.hunt.lureMinMonsters || 4);
    const bpEl = el("bot-hunt-boss-progress");
    if (bpEl && window.GameEngine && window.GameEngine.getMapKillProgress) {
      const kp = window.GameEngine.getMapKillProgress();
      bpEl.textContent = kp.bossAlive ? "👑 CHEFE NO MAPA!" : `Boss: ${kp.count}/${kp.goal}`;
    }

    if (el("bot-hunt-center-lbl")) el("bot-hunt-center-lbl").textContent = map.name;

    const mBox = el("bot-hunt-monsters");
    mBox.innerHTML = "";
    const uniqueNames = Array.from(new Set((map.spawners || []).map((s) => s.name)));
    if (uniqueNames.length === 0) {
      mBox.innerHTML = `<span class="muted-note">Nenhum monstro nesta região.</span>`;
    } else {
      for (const name of uniqueNames) {
        const checked = cfg.hunt.selectedMonsters[name] !== false;
        const lbl = document.createElement("label");
        lbl.className = "bot-check chip";
        lbl.innerHTML = `<input type="checkbox" ${checked ? "checked" : ""} /> <span>${name}</span>`;
        lbl.querySelector("input").addEventListener("change", (e) => {
          cfg.hunt.selectedMonsters[name] = e.target.checked;
          window.BotManager.saveConfig();
        });
        mBox.appendChild(lbl);
      }
    }
  }

  function renderPotionsTab() {
    const cfg = window.BotManager.getConfig();
    if (!cfg) return;
    const inv = state.consumables || {};

    const hpSel = el("bot-pot-hp-item");
    const cSel = el("bot-pot-cosmo-item");
    hpSel.innerHTML = "";
    cSel.innerHTML = "";

    for (const item of C.CONSUMABLES || []) {
      const qty = inv[item.id] || 0;
      const opt = `<option value="${item.id}">${item.icon} ${item.name} (x${qty})</option>`;
      if (item.type === "hp") hpSel.insertAdjacentHTML("beforeend", opt);
      else cSel.insertAdjacentHTML("beforeend", opt);
    }

    hpSel.value = cfg.potions.hpItemId;
    cSel.value = cfg.potions.cosmoItemId;

    el("bot-pot-hp-enabled").checked = cfg.potions.hpEnabled;
    el("bot-pot-hp-pct").value = String(cfg.potions.hpThresholdPct);
    el("bot-pot-hp-pct-lbl").textContent = cfg.potions.hpThresholdPct + "%";
    el("bot-pot-hp-cd").value = String(cfg.potions.hpCooldownSec);
    el("bot-pot-hp-prio").checked = cfg.potions.hpPriorityOverSkills;

    el("bot-pot-cosmo-enabled").checked = cfg.potions.cosmoEnabled;
    el("bot-pot-cosmo-pct").value = String(cfg.potions.cosmoThresholdPct);
    el("bot-pot-cosmo-pct-lbl").textContent = cfg.potions.cosmoThresholdPct + "%";
    el("bot-pot-cosmo-cd").value = String(cfg.potions.cosmoCooldownSec);
    el("bot-pot-stop-empty").checked = cfg.potions.stopOnEmpty;
  }

  function renderLootTab() {
    const cfg = window.BotManager.getConfig();
    if (!cfg) return;

    el("bot-loot-autosell").checked = cfg.loot.autoSellEnabled;
    el("bot-loot-auto-equip").checked = Boolean(cfg.loot.autoEquipBetter);
    el("bot-loot-sell-pct").value = String(cfg.loot.autoSellThresholdPct);
    el("bot-loot-sell-pct-lbl").textContent = cfg.loot.autoSellThresholdPct + "%";
    el("bot-loot-protected").value = cfg.loot.protectedItems || "";
    el("bot-loot-always-sell").value = cfg.loot.alwaysSellItems || "";

    const rBox = el("bot-loot-rarities");
    rBox.innerHTML = "";
    const order = ["common", "uncommon", "rare", "epic", "gold"];
    for (const rKey of order) {
      const rDef = C.RARITIES[rKey];
      const mode = (cfg.loot.rarities && cfg.loot.rarities[rKey]) || "keep";
      const row = document.createElement("div");
      row.className = "bot-rarity-row rarity-" + rKey;
      row.innerHTML = `
        <span><b>${rDef.label}</b> (${rDef.price}💰)</span>
        <div class="rarity-choices">
          <label class="bot-check"><input type="radio" name="rar_${rKey}" value="sell" ${mode === "sell" ? "checked" : ""}/> Vender</label>
          <label class="bot-check"><input type="radio" name="rar_${rKey}" value="keep" ${mode === "keep" ? "checked" : ""}/> Guardar</label>
        </div>
      `;
      row.querySelectorAll("input").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          cfg.loot.rarities[rKey] = e.target.value;
          window.BotManager.saveConfig();
        });
      });
      rBox.appendChild(row);
    }

    renderSessionSummary();
  }

  function renderSessionSummary() {
    const sum = window.BotManager.getSessionSummary();
    const box = el("bot-session-summary");
    if (!box) return;
    box.innerHTML = `
      <div><span>Monstros:</span><b>${sum.kills}</b></div>
      <div><span>XP/hora:</span><b>${sum.xpPerHour}</b></div>
      <div><span>Itens:</span><b>${sum.itemsLooted}</b></div>
      <div><span>Ouro:</span><b>${sum.goldEarned}</b></div>
      <div><span>Poções:</span><b>${sum.potionsUsed}</b></div>
    `;
  }

  function renderTabs() {
    const cfg = window.BotManager.getConfig();
    if (!cfg) return;
    el("bot-hotkey-input").value = (cfg.hotkey || "b").toUpperCase();
    el("bot-autoresume-input").value = String(cfg.autoResumeSec);
    if (cfg.activeTab === "skills") renderSkillsTab();
    else if (cfg.activeTab === "hunt") renderHuntTab();
    else if (cfg.activeTab === "potions") renderPotionsTab();
    else if (cfg.activeTab === "loot") renderLootTab();
    else {
      cfg.activeTab = "skills";
      renderSkillsTab();
    }
    renderHudIndicator();
  }

  function bindEvents() {
    rootEl = el("bot-window");
    makeDraggable(rootEl, el("bot-window-header"));

    el("hud-bot-toggle")?.addEventListener("click", () => window.BotManager.toggleEnabled());
    el("btn-open-bot-window")?.addEventListener("click", () => toggleWindow());
    el("btn-mobile-bot-toggle")?.addEventListener("click", () => window.BotManager.toggleEnabled());
    el("btn-mobile-bot-window")?.addEventListener("click", () => toggleWindow());

    el("bot-win-close")?.addEventListener("click", () => toggleWindow(false));
    el("bot-win-master-btn")?.addEventListener("click", () => window.BotManager.toggleEnabled());

    el("bot-banner-resume")?.addEventListener("click", () => window.BotManager.resumeFromPause());
    el("bot-banner-stop")?.addEventListener("click", () => window.BotManager.setEnabled(false));

    document.querySelectorAll("[data-bot-tab]").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.dataset.botTab));
    });
    document.querySelectorAll("[data-bot-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        window.BotManager.applyPreset(b.dataset.botPreset);
        renderTabs();
      });
    });

    el("bot-hotkey-input")?.addEventListener("change", (e) => {
      const v = (e.target.value || "b").trim().toLowerCase().slice(0, 1);
      if (v) {
        window.BotManager.getConfig().hotkey = v;
        e.target.value = v.toUpperCase();
        window.BotManager.saveConfig();
      }
    });
    el("bot-autoresume-input")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().autoResumeSec = Math.max(0, Math.min(60, Number(e.target.value) || 0));
      window.BotManager.saveConfig();
    });

    // Hunt bindings
    el("bot-hunt-enabled")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.enabled = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-priority")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.targetPriority = e.target.value;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-timeout")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.unreachableTimeoutSec = Math.max(2, Number(e.target.value) || 5);
      window.BotManager.saveConfig();
    });
    el("bot-hunt-stop-hp")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.stopHpPct = Math.max(5, Math.min(80, Number(e.target.value) || 22));
      window.BotManager.saveConfig();
    });
    el("bot-hunt-stop-inv")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.stopOnFullInventory = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-kiting")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.keepDistance = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-retreat")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.retreatOnLowHp = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-auto-region")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.autoAdvanceRegion = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-follow")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.followAttack = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-boss-prio")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.prioritizeBoss = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-abyss")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.autoAbyssTower = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-lure")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().hunt.lureEnabled = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-hunt-lure-count")?.addEventListener("change", (e) => {
      const val = Math.max(2, Math.min(12, Number(e.target.value) || 4));
      e.target.value = String(val);
      window.BotManager.getConfig().hunt.lureMinMonsters = val;
      window.BotManager.saveConfig();
    });

    // Potions bindings
    el("bot-pot-hp-enabled")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.hpEnabled = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-pot-hp-item")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.hpItemId = e.target.value;
      window.BotManager.saveConfig();
    });
    el("bot-pot-hp-pct")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      window.BotManager.getConfig().potions.hpThresholdPct = v;
      el("bot-pot-hp-pct-lbl").textContent = v + "%";
      window.BotManager.saveConfig();
    });
    el("bot-pot-hp-cd")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.hpCooldownSec = Math.max(1, Number(e.target.value) || 4);
      window.BotManager.saveConfig();
    });
    el("bot-pot-hp-prio")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.hpPriorityOverSkills = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-pot-cosmo-enabled")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.cosmoEnabled = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-pot-cosmo-item")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.cosmoItemId = e.target.value;
      window.BotManager.saveConfig();
    });
    el("bot-pot-cosmo-pct")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      window.BotManager.getConfig().potions.cosmoThresholdPct = v;
      el("bot-pot-cosmo-pct-lbl").textContent = v + "%";
      window.BotManager.saveConfig();
    });
    el("bot-pot-cosmo-cd")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.cosmoCooldownSec = Math.max(1, Number(e.target.value) || 4);
      window.BotManager.saveConfig();
    });
    el("bot-pot-stop-empty")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().potions.stopOnEmpty = e.target.checked;
      window.BotManager.saveConfig();
    });

    // Auto-Loot bindings
    el("bot-loot-autosell")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().loot.autoSellEnabled = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-loot-auto-equip")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().loot.autoEquipBetter = e.target.checked;
      window.BotManager.saveConfig();
    });
    el("bot-loot-sell-pct")?.addEventListener("input", (e) => {
      const v = Number(e.target.value);
      window.BotManager.getConfig().loot.autoSellThresholdPct = v;
      el("bot-loot-sell-pct-lbl").textContent = v + "%";
      window.BotManager.saveConfig();
    });
    el("bot-loot-protected")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().loot.protectedItems = e.target.value;
      window.BotManager.saveConfig();
    });
    el("bot-loot-always-sell")?.addEventListener("change", (e) => {
      window.BotManager.getConfig().loot.alwaysSellItems = e.target.value;
      window.BotManager.saveConfig();
    });
    el("bot-loot-sell-now")?.addEventListener("click", () => {
      window.BotManager.sellNow();
      renderSessionSummary();
    });
    el("bot-session-reset")?.addEventListener("click", () => {
      window.BotManager.resetSession();
      renderSessionSummary();
    });

    // Atalho configurável (padrão: B)
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      const cfg = window.BotManager.getConfig();
      const hk = (cfg && cfg.hotkey) || "b";
      if (e.key.toLowerCase() === hk) {
        toggleWindow();
      }
    });

    window.BotManager.onChange(() => {
      renderHudIndicator();
      if (isOpen) renderSessionSummary();
    });
  }

  function init(gameState) {
    state = gameState;
    bindEvents();
    const cfg = window.BotManager.getConfig();
    if (cfg) switchTab(cfg.activeTab || "skills");
    renderHudIndicator();
  }

  function tickHud() {
    renderHudIndicator();
    const activeTab = window.BotManager.getConfig()?.activeTab;
    if (isOpen && activeTab === "loot") {
      renderSessionSummary();
    } else if (isOpen && activeTab === "hunt") {
      const bpEl = el("bot-hunt-boss-progress");
      if (bpEl && window.GameEngine && window.GameEngine.getMapKillProgress) {
        const kp = window.GameEngine.getMapKillProgress();
        bpEl.textContent = kp.bossAlive ? "👑 CHEFE NO MAPA!" : `Boss: ${kp.count}/${kp.goal}`;
      }
    }
  }

  function refresh() {
    const cfg = window.BotManager.getConfig();
    if (cfg) switchTab(cfg.activeTab || "skills");
    renderHudIndicator();
    if (isOpen) renderTabs();
  }

  return { init, toggleWindow, tickHud, renderTabs, refresh };
})();
