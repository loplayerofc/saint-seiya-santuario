window.GameUI = (function () {
  const C = window.SSConfig;
  const UI = window.DrawerUI;
  const savedPrefs = UI ? UI.loadPrefs() : {};
  let state = null;
  let tooltipEl = null;
  let authMode = "login";
  let invFilter = savedPrefs.invFilter || "all";
  let invSort = savedPrefs.invSort || "recent";
  let invSearch = "";
  let selectedInvKey = null;
  let lastInvSig = "";
  let questSubtab = savedPrefs.questSubtab || "story";
  let collapsedSections = Object.assign({ stats: false, passive: false, stars: false, skills: false, training: false }, savedPrefs.collapsedSections || {});
  let selectedCharId = null;
  let lastEvolvedCharId = null;
  let dragPayload = null;
  let lastHudPortraitKey = "";
  let lastHudThemeKey = "";
  const saintSpriteCache = {};

  function el(id) {
    return document.getElementById(id);
  }

  function formatNum(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return String(Math.floor(n));
  }

  function getItemSellPrice(item) {
    if (!item) return 0;
    const rDef = C.RARITIES[item.rarity] || C.RARITIES.common;
    const lv = Math.max(1, Number(item.level || 1));
    return Math.max(1, Math.round((rDef.price || 5) * (1 + (lv - 1) * 0.04)));
  }

  function getTotalFragmentsCount() {
    const FS = window.FragmentSystem;
    const CM = window.CharacterManager;
    if (!FS || !CM || !state) return 0;
    return CM.getAllCharacters().reduce((sum, ch) => sum + FS.getFragmentCount(state, ch.fragmentId), 0);
  }

  function renderDrawerChrome() {
    if (!state) return;
    const CM = window.CharacterManager;
    const SS = window.StarSystem;
    const FS = window.FragmentSystem;
    const p = window.GameEngine.getPlayerRuntime ? window.GameEngine.getPlayerRuntime() : null;
    const saint = (CM && CM.getCharacterDef(state.saintId)) || C.SAINTS[0];
    const prog = CM ? CM.getEffectiveProgress(state) : { level: state.level };

    if (el("drawer-res-gold")) el("drawer-res-gold").textContent = formatNum(state.gold || 0);
    if (el("drawer-res-shards")) el("drawer-res-shards").textContent = formatNum(state.shards || 0);
    if (el("drawer-res-frags")) el("drawer-res-frags").textContent = `${formatNum(getTotalFragmentsCount())} Frag.`;
    if (el("drawer-res-cosmo") && p) el("drawer-res-cosmo").textContent = `${Math.floor(p.cosmo || 0)}/${Math.floor(p.maxCosmo || 0)}`;
    if (el("drawer-res-hero")) el("drawer-res-hero").textContent = `${saint.name} • Nv. ${prog.level || 1}`;

    // Badge de itens novos na aba Mochila
    const newCount = (state.inventory || []).filter((it) => it && it._isNew).length;
    const invBadge = el("inv-new-badge");
    if (invBadge) {
      invBadge.textContent = String(newCount);
      invBadge.classList.toggle("hidden", newCount <= 0);
    }

    // Badge de personagens desbloqueáveis ou prontos para evoluir
    let charReadyCount = 0;
    if (CM && SS && FS) {
      for (const ch of CM.getAllCharacters()) {
        const cs = CM.getCharacterState(state, ch.id);
        const frags = FS.getFragmentCount(state, ch.fragmentId);
        if (!cs.unlocked && frags >= SS.getUnlockCost(ch)) charReadyCount++;
        else if (cs.unlocked && cs.stars < SS.getMaxStars() && frags >= SS.getEvolutionCost(cs.stars)) charReadyCount++;
      }
    }
    const charBadge = el("badge-tab-character");
    if (charBadge) {
      charBadge.textContent = String(charReadyCount);
      charBadge.classList.toggle("hidden", charReadyCount <= 0);
    }

    // Badge de missão pronta para resgatar
    const activeQ = C.QUESTS.find((q) => q.id === state.quests.activeId) || C.QUESTS[0];
    const qT = activeQ ? questTargetOf(state, activeQ) : 0;
    const questReady = activeQ && (state.quests.progress || 0) >= qT;
    const questBadge = el("badge-tab-quests");
    if (questBadge) questBadge.classList.toggle("hidden", !questReady);
  }

  function drawSpriteThumb(canvas, spriteUrl, size = 44) {
    if (!canvas || !spriteUrl) return;
    const ctx = canvas.getContext("2d");
    const draw = (img) => {
      if (!img || !img.complete || img.naturalWidth === 0) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const isPortrait = spriteUrl.includes("portrait") || img.naturalWidth <= 192;
      ctx.imageSmoothingEnabled = isPortrait;
      if (isPortrait) {
        ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, 0, 0, canvas.width, canvas.height);
      } else {
        const fw = Math.floor(img.naturalWidth / 4);
        const fh = Math.floor(img.naturalHeight / 4);
        ctx.drawImage(img, 0, 0, fw, fh, 0, 0, canvas.width, canvas.height);
      }
    };
    if (saintSpriteCache[spriteUrl] && saintSpriteCache[spriteUrl].complete) {
      draw(saintSpriteCache[spriteUrl]);
    } else if (saintSpriteCache[spriteUrl]) {
      saintSpriteCache[spriteUrl].addEventListener("load", () => draw(saintSpriteCache[spriteUrl]), { once: true });
    } else {
      const img = new Image();
      img.onload = () => draw(img);
      // Folha única dos Cavaleiros (assets/sprites/saints); versão quebra o cache antigo.
      img.src = /^assets\/sprites\/saints\/[a-z]+\.png$/.test(spriteUrl) ? `${spriteUrl}?v=20261126-b1` : spriteUrl;
      saintSpriteCache[spriteUrl] = img;
    }
  }

  function showTooltip(html, x, y) {
    if (!tooltipEl || window.ResponsiveAdapter.getInfo().inputType === "touch") return;
    tooltipEl.innerHTML = html;
    tooltipEl.classList.remove("hidden");
    const w = tooltipEl.offsetWidth || 260;
    const h = tooltipEl.offsetHeight || 120;
    tooltipEl.style.left = Math.min(window.innerWidth - w - 12, Math.max(8, x + 14)) + "px";
    tooltipEl.style.top = Math.min(window.innerHeight - h - 12, Math.max(8, y + 14)) + "px";
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.classList.add("hidden");
  }

  function switchPanelTab(tabKey) {
    const resolved = tabKey === "equipment" ? "inventory" : (tabKey || (UI ? UI.loadPrefs().lastTab : null) || "character");
    document.querySelectorAll("[data-panel-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.panelTab === resolved);
    });
    ["character", "inventory", "quests", "worldmap", "npc"].forEach((k) => {
      const node = el("panel-" + k);
      if (node) node.classList.toggle("active", k === resolved);
    });
    if (UI && resolved !== "npc") UI.savePrefs({ lastTab: resolved });
    if (resolved === "inventory" && state && state.inventory) {
      setTimeout(() => {
        let changed = false;
        state.inventory.forEach((it) => { if (it && it._isNew) { it._isNew = false; changed = true; } });
        if (changed) renderDrawerChrome();
      }, 2400);
    }
  }

  function openPanel(tabKey) {
    el("floating-drawer").classList.remove("hidden");
    switchPanelTab(tabKey);
    renderAll();
  }

  function closePanel() {
    if (UI) {
      UI.closeContextMenu();
      UI.closeConfirmModal();
    }
    hideTooltip();
    el("floating-drawer").classList.add("hidden");
  }

  // Atalhos alternam: se o drawer está fechado → abre na aba; se aberto na
  // MESMA aba → fecha; se aberto em outra aba → troca para a aba da tecla.
  function togglePanelHotkey(tabKey) {
    const drawer = el("floating-drawer");
    const isOpen = drawer && !drawer.classList.contains("hidden");
    const activeTab = document.querySelector(".drawer-tabs [data-panel-tab].active");
    if (isOpen && (!activeTab || activeTab.dataset.panelTab === tabKey)) closePanel();
    else openPanel(tabKey);
  }

  const FRAG_CHAR_COL = { pegasus: 0, dragon: 1, cygnus: 2, andromeda: 3, phoenix: 4 };
  const FRAG_CHAR_COLORS = {
    pegasus: "#52c4ff",
    dragon: "#4de89f",
    cygnus: "#9ae5ff",
    andromeda: "#ff80b5",
    phoenix: "#ff9b42"
  };

  function renderFragmentPuzzleIcon(charId, sizePx = 38, withHalo = false) {
    const col = FRAG_CHAR_COL[charId] ?? 0;
    const fColor = FRAG_CHAR_COLORS[charId] || "#ffd54f";
    const totalW = Math.round(5 * sizePx);
    const ox = -Math.round(col * sizePx);
    const ico = `<span class="frag-puzzle-ico" style="--frag-color:${fColor};width:${sizePx}px;height:${sizePx}px;background-size:${totalW}px ${sizePx}px;background-position:${ox}px 0px;" aria-hidden="true"></span>`;
    if (!withHalo) return ico;
    return `<span class="frag-puzzle-wrap" style="--frag-color:${fColor};">${ico}</span>`;
  }

  function renderItemIcon(slotKey, rarity, small = false, item = null) {
    const slotDef = C.SLOTS.find((s) => s.key === slotKey) || C.SLOTS[0];
    const sizePx = small ? 24 : 32;
    if (item && typeof item.armorSheetCol === "number") {
      const col = item.armorSheetCol;
      const row = typeof item.armorSheetRow === "number" ? item.armorSheetRow : (slotDef.iconRow ?? 0);
      const scale = sizePx / 64;
      return `<span class="armor-set-icon${small ? " sm" : ""}" style="width:${sizePx}px;height:${sizePx}px;background-size:${Math.round(448 * scale)}px ${Math.round(320 * scale)}px;background-position:-${col * sizePx}px -${row * sizePx}px"></span>`;
    }
    const rDef = C.RARITIES[rarity] || C.RARITIES.common;
    const col = rDef.iconCol ?? 0;
    const row = slotDef.iconRow ?? 0;
    return `<span class="pixel-icon${small ? " sm" : ""}" style="background-position:-${col * sizePx}px -${row * sizePx}px"></span>`;
  }

  function closeEvolutionConfirm() {
    if (UI) UI.closeConfirmModal();
    const box = el("character-confirm-box");
    if (box) {
      box.classList.add("hidden");
      box.innerHTML = "";
    }
  }

  function openEvolutionConfirm(mode, ch) {
    const CM = window.CharacterManager;
    const SS = window.StarSystem;
    const FS = window.FragmentSystem;
    if (!CM || !SS || !FS) return;

    const cs = CM.getCharacterState(state, ch.id);
    const have = FS.getFragmentCount(state, ch.fragmentId);

    if (mode === "unlock") {
      const cost = SS.getUnlockCost(ch);
      const goldCost = SS.getUnlockGoldCost ? SS.getUnlockGoldCost(ch) : 15000;
      const haveGold = Math.max(0, Number(state.gold || 0));
      const b1 = SS.getStarBonus(1, ch.id);
      const r1 = SS.getRankForStars(1);
      const bodyHtml = `
        <p style="font-size:12px;margin:4px 0;line-height:1.5;color:#d6e4ff;">
          Consumir <b>${cost}</b> Fragmentos (saldo: <b>${have} → ${Math.max(0, have - cost)}</b>) e
          <b>${formatNum(goldCost)} Moedas</b> (saldo: <b>${formatNum(haveGold)} → ${formatNum(Math.max(0, haveGold - goldCost))}</b>) para desbloquear
          <b>${ch.name}</b> em <b style="color:${r1.color}">${r1.name} ★1</b>.<br/>
          Bônus inicial: <b>+${Math.round(b1.dmgPct * 100)}% DMG</b> • <b>+${Math.round(b1.hpPct * 100)}% HP</b> • <b>+${Math.round(b1.cosmoPct * 100)}% Cosmo</b>
        </p>`;
      const confirmFn = async () => {
        const res = CM.unlockCharacter(state, ch.id);
        if (res.ok) {
          lastEvolvedCharId = ch.id;
          window.NetworkSync.saveLocal(state);
          if (window.NetworkSync.unlockCharacterRemote) window.NetworkSync.unlockCharacterRemote(ch.id).catch(() => {});
          if (window.GameEngine.spawnFloatingText) {
            const p = window.GameEngine.getPlayerRuntime();
            window.GameEngine.spawnFloatingText(p.x, p.y - 60, `${ch.name} Desbloqueado! ★1`, "#ffd54f", 1.15);
          }
          if (window.GameLog) window.GameLog(`Desbloqueou ${ch.name} (★1 Bronze • -${formatNum(res.goldSpent || goldCost)} Moedas)!`, "loot");
          renderAll();
        }
      };
      if (UI) {
        UI.openConfirmModal({
          title: `✦ Confirmar Desbloqueio: ${ch.name}`,
          bodyHtml,
          confirmLabel: `Desbloquear (-${cost} Frag. / -${formatNum(goldCost)} Ouro)`,
          onConfirm: confirmFn
        });
      }
      return;
    }

    const curStars = Math.max(1, cs.stars || 1);
    const nextStars = curStars + 1;
    const cost = SS.getEvolutionCost(curStars);
    const goldCost = SS.getEvolutionGoldCost ? SS.getEvolutionGoldCost(curStars) : 5000;
    const haveGold = Math.max(0, Number(state.gold || 0));
    const curB = SS.getStarBonus(curStars, ch.id);
    const nextB = SS.getStarBonus(nextStars, ch.id);
    const curDisp = SS.getRankDisplay ? SS.getRankDisplay(curStars) : { rank: SS.getRankForStars(curStars), label: `★${curStars}` };
    const nextDisp = SS.getRankDisplay ? SS.getRankDisplay(nextStars) : { rank: SS.getRankForStars(nextStars), label: `★${nextStars}` };
    const nextRank = nextDisp.rank;
    const curRank = curDisp.rank;
    const isProm = curRank.id !== nextRank.id;
    const msDef = SS.getConfig()?.starBonuses?.[String(nextStars)]?.milestoneBonus;
    const bodyHtml = `
      <p style="font-size:12px;margin:4px 0;line-height:1.5;color:#d6e4ff;">
        Custo: <b>${cost}</b> Fragmentos (saldo: <b>${have} → ${Math.max(0, have - cost)}</b>) +
        <b>${formatNum(goldCost)} Moedas</b> (saldo: <b>${formatNum(haveGold)} → ${formatNum(Math.max(0, haveGold - goldCost))}</b>)<br/>
        Evolução: <b style="color:${curRank.color}">${curDisp.label}</b> → <b style="color:${nextRank.color}">${nextDisp.label}</b>${isProm ? ` <span style="color:#ffd54f;font-weight:800;">(ASCENSÃO DE CLASSE!)</span>` : ""}<br/>
        DMG: <b>+${Math.round(curB.dmgPct * 100)}% → +${Math.round(nextB.dmgPct * 100)}%</b> •
        HP: <b>+${Math.round(curB.hpPct * 100)}% → +${Math.round(nextB.hpPct * 100)}%</b> •
        Cosmo: <b>+${Math.round(curB.cosmoPct * 100)}% → +${Math.round(nextB.cosmoPct * 100)}%</b>
        ${msDef ? `<br/><span style="color:#ffe57f;">✨ Novo Marco (${nextDisp.label}): <b>${msDef.label}</b></span>` : ""}
      </p>`;
    const confirmFn = async () => {
      const res = CM.evolveCharacterStar(state, ch.id);
      if (res.ok) {
        lastEvolvedCharId = ch.id;
        window.NetworkSync.saveLocal(state);
        if (window.NetworkSync.evolveCharacterRemote) window.NetworkSync.evolveCharacterRemote(ch.id).catch(() => {});
        const dispLbl = res.rankDisplay ? res.rankDisplay.label : `${res.rank.name} ★${res.newStars}`;
        if (window.GameEngine.spawnFloatingText) {
          const p = window.GameEngine.getPlayerRuntime();
          window.GameEngine.spawnFloatingText(p.x, p.y - 64, `${ch.name} ${dispLbl}!`, res.rank.color, 1.2);
        }
        if (window.GameLog) window.GameLog(`${ch.name} evoluiu para ${dispLbl} (-${formatNum(res.goldSpent || goldCost)} Moedas)!`, "loot");
        renderAll();
      }
    };
    if (UI) {
      UI.openConfirmModal({
        title: isProm ? `✦ Promover ${ch.name}: ${curDisp.label} → ${nextDisp.label}` : `★ Evoluir ${ch.name}: ${curDisp.label} → ${nextDisp.label}`,
        bodyHtml,
        confirmLabel: isProm ? `Promover (-${cost} Frag. / -${formatNum(goldCost)} Ouro)` : `Evoluir (-${cost} Frag. / -${formatNum(goldCost)} Ouro)`,
        onConfirm: confirmFn
      });
    }
  }

  function renderCharacterPanel() {
    const CM = window.CharacterManager;
    const SS = window.StarSystem;
    const FS = window.FragmentSystem;
    const PS = window.ProgressionSystem;

    const rosterBox = el("character-roster-grid");
    const detailBox = el("character-detail-panel");
    const cdBadge = el("char-switch-cd-badge");

    if (CM && SS && FS && rosterBox && detailBox) {
      const chars = CM.getAllCharacters();
      if (!selectedCharId || !chars.some((c) => c.id === selectedCharId)) {
        selectedCharId = state.saintId || (chars[0] && chars[0].id);
      }

      const inCombat = window.GameEngine.isInCombat ? window.GameEngine.isInCombat() : false;
      const cdRem = CM.getSwitchCooldownRemaining(state, Date.now());
      if (cdBadge) {
        if (inCombat) {
          cdBadge.textContent = "⚔️ Em Combate (troca bloqueada)";
          cdBadge.classList.add("blocked");
        } else if (cdRem > 0) {
          cdBadge.textContent = `⏳ Recarga de troca: ${Math.ceil(cdRem)}s`;
          cdBadge.classList.add("blocked");
        } else {
          cdBadge.textContent = "✓ Pronto para trocar";
          cdBadge.classList.remove("blocked");
        }
      }

      rosterBox.innerHTML = "";
      for (const ch of chars) {
        const cs = CM.getCharacterState(state, ch.id);
        const stLabel = CM.getStatusLabel(state, ch.id);
        const frags = FS.getFragmentCount(state, ch.fragmentId);
        const needed = !cs.unlocked
          ? SS.getUnlockCost(ch)
          : (cs.stars >= SS.getMaxStars() ? 0 : SS.getEvolutionCost(cs.stars));
        const rankDisp = SS.getRankDisplay ? SS.getRankDisplay(cs.unlocked ? (cs.stars || 1) : 1) : { rank: SS.getRankForStars(cs.unlocked ? (cs.stars || 1) : 1), tierStars: cs.stars || 1, label: `★${cs.stars || 1}` };
        const rank = rankDisp.rank;
        const pct = needed > 0 ? Math.min(100, (frags / needed) * 100) : 100;
        const src = FS.getCharacterSourcesSummary(ch.id);

        const card = document.createElement("button");
        card.type = "button";
        card.className = `char-card state-${stLabel.code}` + (selectedCharId === ch.id ? " selected" : "");
        const starsHtml = UI
          ? UI.renderStarsHtml(rankDisp.tierStars, 7, cs.unlocked, lastEvolvedCharId === ch.id)
          : (cs.unlocked ? rankDisp.label : "Bloqueado");
        const barHtml = UI ? UI.renderProgressBarHtml(pct, pct >= 100 && needed > 0 ? "done" : "") : "";

        card.innerHTML = `
          <div class="char-card-head">
            <div class="char-avatar-wrap">
              <canvas class="char-card-avatar rank-${rank.id}" width="54" height="54"></canvas>
              ${!cs.unlocked ? `<span class="char-lock-overlay" aria-hidden="true">🔒</span>` : ""}
            </div>
            <div class="char-card-meta">
              <strong class="char-card-name">${ch.name}</strong>
              <span class="char-card-role">${cs.unlocked ? `<span style="color:${rank.color};font-weight:700;">${rankDisp.label}</span> • ` : ""}${ch.role}</span>
              ${starsHtml}
            </div>
          </div>
          ${barHtml}
          <div class="char-card-foot">
            <span style="display:inline-flex;align-items:center;gap:4px;">${renderFragmentPuzzleIcon(ch.id, 18)}<b>${frags}${needed > 0 ? "/" + needed : " (MÁX)"}</b></span>
            <span class="char-status-badge ${stLabel.code}">${stLabel.label}</span>
          </div>
        `;
        const avatarCanvas = card.querySelector("canvas");
        drawSpriteThumb(avatarCanvas, ch.portraitUrl || ch.spriteUrl, 54);
        card.addEventListener("mouseenter", (e) => {
          showTooltip(
            `<b>${ch.name} (${ch.constellation})</b><br/>` +
            `Estado: <b>${stLabel.label}</b><br/>` +
            `Fragmentos: <b>${frags}${needed > 0 ? "/" + needed : " (Máx)"}</b><br/>` +
            `<small>Fontes de drop: ${src.bossText} • ${src.regionText}</small>`,
            e.clientX,
            e.clientY
          );
        });
        card.addEventListener("mouseleave", hideTooltip);
        card.addEventListener("click", () => {
          hideTooltip();
          selectedCharId = ch.id;
          closeEvolutionConfirm();
          renderCharacterPanel();
        });
        rosterBox.appendChild(card);
      }

      const selCh = CM.getCharacterDef(selectedCharId);
      const selCs = CM.getCharacterState(state, selCh.id);
      const selDisp = SS.getRankDisplay ? SS.getRankDisplay(selCs.unlocked ? (selCs.stars || 1) : 1) : { rank: SS.getRankForStars(selCs.unlocked ? (selCs.stars || 1) : 1), tierStars: selCs.stars || 1, label: `Bronze ★1`, isPromotionNext: false, nextRankName: null };
      const selRank = selDisp.rank;
      const selFrags = FS.getFragmentCount(state, selCh.fragmentId);
      const unlockCost = SS.getUnlockCost(selCh);
      const unlockGold = SS.getUnlockGoldCost ? SS.getUnlockGoldCost(selCh) : 15000;
      const evoCost = (selCs.stars || 1) < SS.getMaxStars() ? SS.getEvolutionCost(selCs.stars || 1) : 0;
      const evoGold = (selCs.stars || 1) < SS.getMaxStars() ? (SS.getEvolutionGoldCost ? SS.getEvolutionGoldCost(selCs.stars || 1) : 5000) : 0;
      const haveGold = Math.max(0, Number(state.gold || 0));
      const tierDef = C.ARMOR_TIERS[state.tier || 0] || C.ARMOR_TIERS[0];
      const computedSel = CM.computeCharacterStats(state, selCh.id, tierDef, C.SLOTS, {});
      const selSkills = CM.getCharacterSkills(state, selCh.id, computedSel.maxCosmo);
      const sources = FS.getCharacterSourcesSummary(selCh.id);
      const switchCheck = CM.canSwitchCharacter(state, selCh.id, Date.now(), window.GameEngine.getLastCombatAt ? window.GameEngine.getLastCombatAt() : 0);

      let actionBtnsHtml = "";
      if (!selCs.unlocked) {
        const canUnlock = selFrags >= unlockCost && haveGold >= unlockGold;
        const unlockReason = selFrags < unlockCost
          ? `Faltam ${unlockCost - selFrags} fragmentos`
          : (haveGold < unlockGold ? `Faltam ${formatNum(unlockGold - haveGold)} moedas` : "Desbloquear cavaleiro");
        actionBtnsHtml = `<button id="btn-char-unlock" class="ds-btn primary" ${!canUnlock ? "disabled" : ""} title="${unlockReason}">Desbloquear (${selFrags}/${unlockCost} Frag. • ${formatNum(unlockGold)} Ouro)</button>`;
      } else {
        if (state.saintId !== selCh.id) {
          actionBtnsHtml += `<button id="btn-char-activate" class="ds-btn" ${!switchCheck.ok ? "disabled" : ""} title="${escapeHtml(switchCheck.reason || "Trocar personagem ativo")}">Trocar para ${selCh.name}</button>`;
        } else {
          const talAvail = (window.TalentSystem && window.TalentSystem.getCharacterPointsSummary)
            ? window.TalentSystem.getCharacterPointsSummary(state, selCh.id).availablePoints
            : 0;
          actionBtnsHtml += `<span class="char-status-badge active" style="padding:6px 10px;font-size:11px;">✓ Em Combate / Ativo</span>`;
          actionBtnsHtml += `<button id="btn-char-talents" class="ds-btn" title="Abrir Árvore de Talentos de ${escapeHtml(selCh.name)} [N]">✦ Talentos${talAvail > 0 ? ` (${talAvail})` : ""}</button>`;
        }
        if ((selCs.stars || 1) < SS.getMaxStars()) {
          const nextDisp = SS.getRankDisplay ? SS.getRankDisplay((selCs.stars || 1) + 1) : { label: `★${(selCs.stars || 1) + 1}` };
          const canEvolve = selFrags >= evoCost && haveGold >= evoGold;
          const evoLabel = selDisp.isPromotionNext
            ? `Promover → ${nextDisp.label} (${selFrags}/${evoCost} Frag. • ${formatNum(evoGold)} Ouro)`
            : `Evoluir ${nextDisp.label} (${selFrags}/${evoCost} Frag. • ${formatNum(evoGold)} Ouro)`;
          const evoReason = selFrags < evoCost
            ? `Faltam ${evoCost - selFrags} fragmentos`
            : (haveGold < evoGold ? `Faltam ${formatNum(evoGold - haveGold)} moedas` : evoLabel);
          actionBtnsHtml += `<button id="btn-char-evolve" class="ds-btn primary" ${!canEvolve ? "disabled" : ""} title="${evoReason}">${evoLabel}</button>`;
        } else {
          actionBtnsHtml += `<span class="char-status-badge unlockable" style="padding:6px 10px;font-size:11px;">★7 OURO MÁXIMO</span>`;
        }
      }

      const bCur = computedSel.starBonus;
      const tierStartStep = selRank.id === "gold" ? 15 : (selRank.id === "silver" ? 8 : 1);
      const starTrackHtml = [0, 1, 2, 3, 4, 5, 6].map((offset) => {
        const sNum = tierStartStep + offset;
        const msDef = SS.getConfig()?.starBonuses?.[String(sNum)]?.milestoneBonus;
        const b = SS.getStarBonus(sNum, selCh.id);
        const lit = selCs.unlocked && (selCs.stars || 1) >= sNum;
        const disp = SS.getRankDisplay ? SS.getRankDisplay(sNum) : { rank: SS.getRankForStars(sNum), tierStars: offset + 1, label: `★${offset + 1}` };
        return `
          <div class="char-star-step ${lit ? "lit" : ""}" title="${disp.label}: +${Math.round(b.dmgPct * 100)}% DMG, +${Math.round(b.hpPct * 100)}% HP${msDef ? ` • ${msDef.label}` : ""}">
            <b>${disp.tierStars}★</b>
            <div style="color:${disp.rank.color};font-weight:700;">${disp.rank.name}</div>
            <div style="font-size:9px;color:#b8c9eb;">${msDef ? msDef.label : `+${Math.round(b.dmgPct * 100)}%`}</div>
          </div>`;
      }).join("");

      const secCls = (k) => (collapsedSections[k] ? " collapsed" : "");
      const hkList = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="];
      const skillsGridHtml = selSkills.map((sk, idx) => {
        const hk = hkList[sk.slot] || String(sk.slot + 1);
        const imgSrc = sk.iconUrl || `assets/ui/skill_${Math.min(3, idx)}.png`;
        const isMainBar = idx < 4;
        return `
          <button type="button" class="char-skill-tile ${sk.unlocked ? "" : "locked"} ${isMainBar ? "equipped-hotbar" : ""}" data-char-skill-idx="${idx}">
            <span class="char-skill-key">${hk}</span>
            ${isMainBar ? `<span class="char-skill-bar-tag" title="Habilidade principal na barra">●</span>` : ""}
            <img src="${imgSrc}" alt="${escapeHtml(sk.name)}" />
            <span class="char-skill-cost">${sk.unlocked ? sk.cost : `Nv.${sk.unlockLevel}`}</span>
          </button>`;
      }).join("");

      detailBox.innerHTML = `
        <div class="char-detail-header">
          <div class="char-detail-title-wrap">
            <canvas id="char-detail-avatar" class="char-card-avatar rank-${selRank.id}" width="60" height="60"></canvas>
            <div>
              <strong style="font-size:15px;color:#fff;">${selCh.name}</strong>
              <span style="color:${selRank.color};font-weight:800;margin-left:6px;">${selCs.unlocked ? selDisp.label : "(Bloqueado)"}</span>
              <div style="margin:2px 0;">${UI ? UI.renderStarsHtml(selDisp.tierStars, 7, selCs.unlocked, lastEvolvedCharId === selCh.id) : ""}</div>
              <small class="muted-note">${selCh.constellation} • ${selCh.role} • Nv.${computedSel.level} • Passo ${selCs.unlocked ? (selCs.stars || 1) : 0}/21</small>
            </div>
          </div>
          <div class="char-detail-actions">${actionBtnsHtml}</div>
        </div>

        <div class="ds-section-box${secCls("stats")}" data-char-section="stats">
          <button type="button" class="ds-section-toggle" data-toggle-section="stats">
            <span>Atributos (Com ★ vs Base)</span><span class="sec-arrow">${collapsedSections.stats ? "▸" : "▾"}</span>
          </button>
          <div class="ds-section-content">
            <div class="char-stats-compare">
              <div class="char-stat-box"><small>HP</small><b>${formatNum(computedSel.withStars.maxHp)}</b><span class="base-val">base ${formatNum(computedSel.withoutStars.maxHp)}</span></div>
              <div class="char-stat-box"><small>Cosmo</small><b>${formatNum(computedSel.withStars.maxCosmo)}</b><span class="base-val">base ${formatNum(computedSel.withoutStars.maxCosmo)}</span></div>
              <div class="char-stat-box"><small>ATK</small><b>${formatNum(computedSel.withStars.atk)}</b><span class="base-val">base ${formatNum(computedSel.withoutStars.atk)}</span></div>
              <div class="char-stat-box"><small>DEF</small><b>${formatNum(computedSel.withStars.def)}</b><span class="base-val">base ${formatNum(computedSel.withoutStars.def)}</span></div>
            </div>
          </div>
        </div>

        <div class="ds-section-box${secCls("passive")}" data-char-section="passive">
          <button type="button" class="ds-section-toggle" data-toggle-section="passive">
            <span>Passiva &amp; Bônus de Estrelas</span><span class="sec-arrow">${collapsedSections.passive ? "▸" : "▾"}</span>
          </button>
          <div class="ds-section-content">
            <div class="char-passive-box" style="margin:0;">
              <b>${selCh.passive?.name || "-"}:</b> ${selCh.passive?.desc || "-"}<br/>
              <small class="muted-note">Bônus atual: <b>+${Math.round((bCur.dmgPct || 0) * 100)}% DMG</b> • <b>+${Math.round((bCur.hpPct || 0) * 100)}% HP</b> • <b>+${Math.round((bCur.cosmoPct || 0) * 100)}% Cosmo</b></small><br/>
              <small class="muted-note">Onde obter ${selCh.fragmentName}: <b>${sources.bossText}</b> (${sources.regionText})</small>
            </div>
          </div>
        </div>

        <div class="ds-section-box${secCls("stars")}" data-char-section="stars">
          <button type="button" class="ds-section-toggle" data-toggle-section="stars">
            <span>Hierarquia Estelar: Bronze (1–7★) → Prata (1–7★) → Ouro (1–7★)</span><span class="sec-arrow">${collapsedSections.stars ? "▸" : "▾"}</span>
          </button>
          <div class="ds-section-content">
            <div class="char-tier-progress-strip" style="display:flex;gap:6px;margin-bottom:8px;font-size:11px;">
              <span class="ds-badge ${selRank.id === "bronze" ? "gold" : "info"}">1. Bronze ${selCs.unlocked ? Math.min(7, selCs.stars || 1) : 0}/7★</span>
              <span class="ds-badge ${selRank.id === "silver" ? "gold" : "info"}">2. Prata ${selCs.unlocked && (selCs.stars || 0) > 7 ? Math.min(7, selCs.stars - 7) : 0}/7★</span>
              <span class="ds-badge ${selRank.id === "gold" ? "gold" : "info"}">3. Ouro ${selCs.unlocked && (selCs.stars || 0) > 14 ? Math.min(7, selCs.stars - 14) : 0}/7★</span>
            </div>
            <div class="char-star-track-grid">${starTrackHtml}</div>
          </div>
        </div>

        <div class="ds-section-box${secCls("skills")}" data-char-section="skills">
          <button type="button" class="ds-section-toggle" data-toggle-section="skills">
            <span>${selSkills.length} Habilidades (${selCh.name}) — ● Barra Principal</span><span class="sec-arrow">${collapsedSections.skills ? "▸" : "▾"}</span>
          </button>
          <div class="ds-section-content">
            <div class="char-skills-icon-grid">${skillsGridHtml}</div>
          </div>
        </div>
      `;

      drawSpriteThumb(el("char-detail-avatar"), selCh.portraitUrl || selCh.spriteUrl, 60);

      detailBox.querySelectorAll("[data-toggle-section]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const k = btn.dataset.toggleSection;
          collapsedSections[k] = !collapsedSections[k];
          if (UI) UI.savePrefs({ collapsedSections });
          const sec = detailBox.querySelector(`[data-char-section="${k}"]`);
          if (sec) {
            sec.classList.toggle("collapsed", collapsedSections[k]);
            const arr = btn.querySelector(".sec-arrow");
            if (arr) arr.textContent = collapsedSections[k] ? "▸" : "▾";
          }
        });
      });

      detailBox.querySelectorAll("[data-char-skill-idx]").forEach((tile) => {
        const idx = Number(tile.dataset.charSkillIdx);
        const sk = selSkills[idx];
        const hk = hkList[sk.slot] || String(sk.slot + 1);
        tile.addEventListener("mouseenter", (e) => {
          showTooltip(
            `<b>[${hk}] ${escapeHtml(sk.name)}</b><br/>` +
            `Cosmo: <b>${sk.cost}</b> • Dano: <b>${sk.mult.toFixed(2)}x</b> • Recarga: <b>${sk.cooldown}s</b><br/>` +
            `${sk.unlocked ? `<span style="color:#81c784">✓ Desbloqueada</span>` : `<span style="color:#ffb74d">🔒 Desbloqueia no Nv. ${sk.unlockLevel}</span>`}<br/>` +
            `<small>${escapeHtml(sk.desc)}</small>`,
            e.clientX,
            e.clientY
          );
        });
        tile.addEventListener("mouseleave", hideTooltip);
      });

      el("btn-char-activate")?.addEventListener("click", () => {
        const res = window.GameEngine.switchActiveCharacter(selCh.id);
        if (res && res.ok) {
          closeEvolutionConfirm();
          renderAll();
        }
      });
      el("btn-char-talents")?.addEventListener("click", () => {
        closePanel();
        window.TalentUI?.open?.();
      });
      el("btn-char-unlock")?.addEventListener("click", () => openEvolutionConfirm("unlock", selCh));
      el("btn-char-evolve")?.addEventListener("click", () => openEvolutionConfirm("evolve", selCh));
    }

    const trainBox = el("training-skills-list");
    if (trainBox && window.ProezaSystem) {
      window.ProezaSystem.ensureState(state);
      const pzCid = state.saintId || "pegasus";
      const pzLvl = window.ProezaSystem.getLevels(state, pzCid);
      const pzPts = window.ProezaSystem.getPoints(state, pzCid);
      trainBox.innerHTML = `
        <small class="muted-note" style="grid-column:1/-1;">🌳 Árvore de Atributos — aloque nós com Pontos de Proeza na janela [T]: <b style="color:#72e6ff;">${pzPts.avail} ponto(s) disponível(is)</b>.</small>
      ` + window.ProezaSystem.getAvailable(pzCid).map((d) => {
        const st = pzLvl[d.id] || { level: 0 };
        const lv = st.level;
        const maxed = lv >= window.ProezaSystem.MAX_LEVEL;
        const pct = (lv / window.ProezaSystem.MAX_LEVEL) * 100;
        return `
        <div class="train-skill-card${lv < 1 ? " is-locked" : ""}" title="${escapeHtml(d.desc)}">
          <div class="train-skill-head">
            <span>${d.icon} <strong>${escapeHtml(d.name)}</strong></span>
            <b>${lv < 1 ? "—" : "Nv. " + lv}</b>
          </div>
          <div class="train-skill-track"><div class="train-skill-fill" style="width:${pct}%"></div></div>
          <small class="muted-note">${maxed ? "NÍVEL MÁXIMO" : lv < 1 ? `Não aprendida — aloque na Árvore [T]` : `Nível ${lv} de ${window.ProezaSystem.MAX_LEVEL} — evoluir na Árvore [T]`}</small>
        </div>
      `; }).join("");
    }

    // Lista das 6 skills da barra (slots 0..5), agrupadas por tipo
    const rosterSkills = el("skillbar-roster-list");
    if (rosterSkills && window.SkillSystem && window.SkillBar) {
      const maxCosmo = (window.GameEngine.getComputedStats && window.GameEngine.getComputedStats().maxCosmo) || 100;
      const charSkills = window.SkillSystem.getMergedSkills(state, selectedCharId, maxCosmo);
      const top6 = charSkills.slice(0, 6);
      const TYPE_LABEL = { fast: "Fast", burst: "Burst", special: "Especial", ultimate: "Ultimate" };
      const pRun = window.GameEngine.getPlayerRuntime ? window.GameEngine.getPlayerRuntime() : null;
      const cosmoCur = pRun ? pRun.cosmo : 0;
      const groups = [
        { type: "fast", label: "Fast", items: [] },
        { type: "burst", label: "Burst", items: [] },
        { type: "special", label: "Especiais", items: [] },
        { type: "ultimate", label: "Ultimate", items: [] }
      ];
      top6.forEach((sk, idx) => {
        const type = window.SkillBar.SLOT_TYPES[idx];
        const g = groups.find((x) => x.type === type);
        if (g) g.items.push({ sk: sk, idx: idx });
      });
      rosterSkills.innerHTML = groups
        .filter((g) => g.items.length > 0)
        .map((g) => {
          var itemsHtml = g.items.map(function (o) {
            var sk = o.sk;
            var idx = o.idx;
            var stt = window.SkillSystem.getSkillState(idx, sk, cosmoCur);
            var stateLabel = stt.locked ? "Bloqueada" : (stt.noCosmo ? "Sem Cosmo" : (stt.ready ? "Pronta" : "Em Recarga"));
            var stateClass = stt.locked ? "locked" : (stt.noCosmo ? "nocosmo" : (stt.ready ? "ready" : "cooldown"));
            var iconSrc = window.SkillBar.getSkillIcon(sk, idx);
            return '<div class="sk-roster-item ' + stateClass + '" title="' + escapeHtml(sk.desc || "") + '">' +
              '<img class="sk-roster-icon" src="' + (iconSrc || "") + '" alt="' + escapeHtml(sk.name || "") + '" />' +
              '<div class="sk-roster-meta">' +
                '<div class="sk-roster-name">' + escapeHtml(sk.name || "") + '</div>' +
                '<div class="sk-roster-sub">' + (sk.cost || 0) + '% Cosmo • CD ' + (sk.cooldown || "-") + 's • ' + stateLabel + '</div>' +
              '</div></div>';
          }).join("");
          return '<div class="sk-roster-group"><div class="sk-roster-group-label">' + (TYPE_LABEL[g.type] || g.label) + '</div>' + itemsHtml + '</div>';
        }).join("");
    }

    const st = window.GameEngine.getComputedStats();
    const tierDef = C.ARMOR_TIERS[state.tier || 0];
    const maxLv = PS ? PS.getMaxLevel() : 600;
    const prog = CM ? CM.getEffectiveProgress(state) : { level: state.level, xp: state.xp, xpToNext: state.xpToNext };
    const diffTier = PS ? PS.getDifficultyTier(prog.level) : { name: "Fácil", color: "#66bb6a" };
    const xpReq = PS ? PS.getXpRequired(prog.level) : (prog.xpToNext || 65);
    const xpCur = Math.floor(prog.xp || 0);
    const xpPct = xpReq > 0 ? Math.min(100, (xpCur / xpReq) * 100) : 100;
    const regionMobs = window.GameEngine.getMonsters ? window.GameEngine.getMonsters() : [];
    const killEst = PS ? PS.estimateKillsForNextLevel({ level: prog.level, xp: prog.xp }, regionMobs) : null;
    const killsTxt = killEst
      ? (killEst.isMax ? "Nível Máximo" : `~${formatNum(killEst.killsNeeded)} kills (${killEst.targetMonsterName} Nv.${killEst.targetMonsterLevel} • ~${killEst.minutesEst}m)`)
      : "-";

    const eqSetBonus = window.CraftManager ? window.CraftManager.computeEquippedSetBonuses(state) : null;
    const eqSetSummary = eqSetBonus && eqSetBonus.activeSets && eqSetBonus.activeSets.length > 0
      ? eqSetBonus.activeSets.map((s) => `${s.setName} (${s.pieces}/5)`).join(", ")
      : "Sem conjunto completo (forje na Ferraria)";

    el("character-stats-list").innerHTML = `
      <li><span>Modo de Progressão</span><b>${CM && CM.getProgressionMode() === "independent" ? "Independente por Personagem" : "Compartilhado na Conta"}</b></li>
      <li><span>Nível</span><b>${prog.level} / ${maxLv}</b></li>
      <li><span>Faixa de Dificuldade</span><b style="color:${diffTier.color}">${diffTier.name}</b></li>
      <li><span>XP Atual / Necessário</span><b>${xpReq > 0 ? `${formatNum(xpCur)} / ${formatNum(xpReq)} (${xpPct.toFixed(1)}%)` : "MÁXIMO"}</b></li>
      <li><span>Kills p/ Próximo Nv.</span><b>${killsTxt}</b></li>
      <li><span>Ataque / Defesa</span><b>${formatNum(st.atk)} / ${formatNum(st.def)}</b></li>
      <li><span>HP Máx. / Cosmo Máx.</span><b>${formatNum(st.maxHp)} / ${formatNum(st.maxCosmo)}</b></li>
      <li><span>Conjuntos de Armadura</span><b>${escapeHtml(eqSetSummary)}</b></li>
    `;

    lastEvolvedCharId = null;
  }

  function highlightGearSlot(slotKey) {
    document.querySelectorAll(".gear-slot-box").forEach((box) => {
      box.classList.toggle("highlight-target", Boolean(slotKey && box.dataset.gearSlot === slotKey));
    });
  }

  function drawMochilaSaintPreview() {
    const canvas = el("mochila-saint-canvas");
    if (!canvas || !state) return;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const CM = window.CharacterManager;
    const SS = window.StarSystem;
    const saint = (CM && CM.getCharacterDef(state.saintId)) || C.SAINTS.find((s) => s.id === state.saintId) || C.SAINTS[0];
    const cs = CM ? CM.getCharacterState(state, saint.id) : { stars: state.stars || 1 };
    const starsCount = cs.stars || state.stars || 1;
    const rankDisp = SS && SS.getRankDisplay ? SS.getRankDisplay(starsCount) : { rank: SS ? SS.getRankForStars(starsCount) : { name: "Bronze", color: "#cd8c52" }, tierStars: starsCount, label: `Bronze ★${starsCount}` };
    const rank = rankDisp.rank;
    const st = window.GameEngine.getComputedStats();

    const nameEl = el("mochila-hero-name");
    const rankEl = el("mochila-hero-rank-badge");
    const starsEl = el("mochila-hero-stars");
    if (nameEl) nameEl.textContent = `${saint.name} — ${rankDisp.label}`;
    if (rankEl) {
      rankEl.textContent = rank.name;
      rankEl.style.color = rank.color;
    }
    if (starsEl && UI) starsEl.innerHTML = UI.renderStarsHtml(rankDisp.tierStars, 7, true);

    drawSpriteThumb(canvas, saint.spriteUrl, 96);

    let eqAtk = 0, eqDef = 0, eqHp = 0, eqCosmo = 0;
    const setCounts = {};
    for (const s of C.SLOTS) {
      const it = state.equipment[s.key];
      if (!it) continue;
      eqAtk += Number(it.atk || 0);
      eqDef += Number(it.def || 0);
      eqHp += Number(it.hp || 0);
      eqCosmo += Number(it.cosmo || 0);
      const tierTag = it.rarity === "gold" ? "Armadura de Ouro" : (it.rarity === "epic" ? "Armadura Épica" : (it.rarity === "rare" ? "Armadura de Prata" : "Armadura de Bronze"));
      setCounts[tierTag] = (setCounts[tierTag] || 0) + 1;
    }

    const setBanner = el("equip-set-banner");
    if (setBanner) {
      const craftBonus = window.CraftManager ? window.CraftManager.computeEquippedSetBonuses(state) : null;
      const topSet = craftBonus && craftBonus.activeSets ? craftBonus.activeSets.slice().sort((a, b) => b.count - a.count)[0] : null;
      const pieceHpPct = Number(craftBonus?.pieceHpRegenPct || 0) * 100;
      const pieceCosPct = Number(craftBonus?.pieceCosmoRegenPct || 0) * 100;
      const pieceRegenTxt = (pieceHpPct > 0 || pieceCosPct > 0)
        ? `Peças: +${pieceHpPct.toFixed(2)}% HP/s • +${pieceCosPct.toFixed(2)}% Cosmo/s`
        : "";
      if (topSet && topSet.count >= 2) {
        const sDef = window.CraftManager.getSetById(topSet.setId);
        const sb = sDef?.setBonuses || {};
        const lines = [];
        if (pieceRegenTxt) lines.push(pieceRegenTxt);
        if (topSet.count >= 2 && sb.twoPieces?.label) lines.push(sb.twoPieces.label);
        if (topSet.count >= 3 && sb.threePieces?.label) lines.push(sb.threePieces.label);
        if (topSet.count >= 5 && sb.fivePieces?.label) lines.push(sb.fivePieces.label);
        setBanner.innerHTML = `<span>Conjunto: <b>${escapeHtml(topSet.name)}</b> (${topSet.count}/5 peças)</span><span style="color:#81c784">${escapeHtml(lines.join(" • "))}</span>`;
      } else {
        const entries = Object.entries(setCounts).sort((a, b) => b[1] - a[1]);
        if (entries.length > 0 && entries[0][1] >= 2) {
          setBanner.innerHTML = `<span>Conjunto: <b>${entries[0][0]}</b> (${entries[0][1]}/5 peças)</span><span style="color:#81c784">${pieceRegenTxt ? escapeHtml(pieceRegenTxt) : `+${entries[0][1] * 2}% Sinergia`}</span>`;
        } else {
          setBanner.innerHTML = `<span>Conjunto de Armadura</span><span>${pieceRegenTxt ? escapeHtml(pieceRegenTxt) : "Equipe 2+ peças do mesmo conjunto"}</span>`;
        }
      }
    }

    renderGearSetsRow();

    const statsGrid = el("equip-stats-grid");
    if (statsGrid) {
      const starBonus = st.starBonus || { dmgPct: 0, hpPct: 0, cosmoPct: 0 };
      const starDmgTxt = starBonus.dmgPct > 0 ? ` • ★+${Math.round(starBonus.dmgPct * 100)}%` : "";
      const critPct = Math.min(75, Number((st.critChance || 0.08) * 100)).toFixed(1);
      const dodgePct = Math.min(45, (3 + (starsCount * 1.0) + (st.dodgeBonus || 0) * 100)).toFixed(1);
      const eqHpRegenFlat = Number(st.pieceHpRegenPerSec || 0);
      const combatHpPct = Number(st.combatHpRegenPct || 0);
      const wildHpPct = Number(st.hpRegenPctWild || 0.01);
      const wildHpRegen = Number((st.maxHp * wildHpPct + eqHpRegenFlat).toFixed(1));
      const combatHpRegen = Number((st.maxHp * combatHpPct + eqHpRegenFlat).toFixed(1));
      const cosmoPct = Number(st.cosmoRegenPct || 0.018);
      const cosmoRegenTotal = Number((st.cosmoRegenPerSec || 3) + (state.upgrades?.cosmoLevel || 0) * 0.08).toFixed(1);
      statsGrid.innerHTML = `
        <div class="equip-stat-card"><small>ATK</small><b>${formatNum(st.atk)}</b><span>(+${formatNum(eqAtk)} eq${starDmgTxt})</span></div>
        <div class="equip-stat-card"><small>DEF</small><b>${formatNum(st.def)}</b><span>(+${formatNum(eqDef)} eq)</span></div>
        <div class="equip-stat-card"><small>HP Máx</small><b>${formatNum(st.maxHp)}</b><span>(+${formatNum(eqHp)} eq)</span></div>
        <div class="equip-stat-card"><small>Cosmo</small><b>${formatNum(st.maxCosmo)}</b><span>(+${formatNum(eqCosmo)} eq)</span></div>
        <div class="equip-stat-card"><small>Regen HP/s</small><b>+${combatHpRegen.toFixed(1)}</b><span>(${(combatHpPct * 100).toFixed(2)}% combate • ${(wildHpPct * 100).toFixed(2)}% mapa +${wildHpRegen.toFixed(1)})</span></div>
        <div class="equip-stat-card"><small>Regen Cosmo/s</small><b>+${cosmoRegenTotal}</b><span>(${(cosmoPct * 100).toFixed(2)}% Cosmo/s)</span></div>
        <div class="equip-stat-card"><small>Crítico</small><b>${critPct}%</b><span>(base + ★)</span></div>
        <div class="equip-stat-card"><small>Esquiva</small><b>${dodgePct}%</b><span>(base + treino)</span></div>
      `;
    }
  }

  /** Troca Rápida de Armadura (1º Despertar — Fase B). */
  function renderGearSetsRow() {
    const row = el("gear-sets-row");
    const GS = window.GearSets;
    const AW = window.AwakeningSystem;
    if (!row || !GS) return;
    const awCfg = window.MetaBonus && window.MetaBonus.getConfig ? (window.MetaBonus.getConfig() || {}).awakening : null;
    const open = AW && AW.hasUnlock ? AW.hasUnlock(state, "quick_swap", awCfg) : false;
    if (!open) {
      row.innerHTML = `<span class="gear-sets-title">⚔ Troca Rápida de Armadura</span><span class="gear-sets-lock">🔒 Liberada no 1º Despertar</span>`;
      return;
    }
    const sets = GS.ensureState(state);
    row.innerHTML = `<span class="gear-sets-title">⚔ Troca Rápida</span>` + sets.map((g, i) => {
      const n = g ? Object.keys(g.slots).length : 0;
      return `<span class="gear-set-chip">
        <button type="button" class="ds-btn ${g ? "primary" : ""}" data-gear-use="${i}" ${g ? "" : "disabled"} title="${g ? `Equipar ${escapeHtml(g.name)} (${n} peças)` : "Conjunto vazio"}">${i + 1}: ${g ? `${escapeHtml(g.name)} (${n})` : "vazio"}</button>
        <button type="button" class="ds-btn" data-gear-save="${i}" title="Salvar o que está equipado agora neste conjunto">Salvar</button>
      </span>`;
    }).join("");
    row.querySelectorAll("[data-gear-save]").forEach((b) => {
      b.onclick = () => {
        const r = GS.saveSet(state, b.dataset.gearSave);
        if (window.GameLog) window.GameLog(r.ok ? `💾 Conjunto ${Number(b.dataset.gearSave) + 1} salvo (${r.pieces} peças).` : `⚠️ ${r.error}`, r.ok ? "info" : "warn");
        window.NetworkSync.saveLocal(state);
        renderAll();
      };
    });
    row.querySelectorAll("[data-gear-use]").forEach((b) => {
      b.onclick = () => {
        const lv = window.CharacterManager
          ? Number(window.CharacterManager.getEffectiveProgress(state).level || state.level || 1)
          : Number(state.level || 1);
        const r = GS.applySet(state, b.dataset.gearUse, (it) => lv >= Number(it.levelReq || 1));
        if (window.GameLog) {
          if (!r.ok) window.GameLog(`⚠️ ${r.error}`, "warn");
          else {
            const extra = [];
            if (r.missing.length) extra.push(`${r.missing.length} peça(s) não estão na mochila`);
            if (r.blocked.length) extra.push(`${r.blocked.length} exigem nível maior`);
            window.GameLog(`⚔ Troca rápida: ${r.swapped} peça(s) trocadas${extra.length ? ` (${extra.join(", ")})` : ""}.`, extra.length ? "warn" : "info");
          }
        }
        lastInvSig = "";
        window.NetworkSync.saveLocal(state);
        renderAll();
      };
    });
  }

  function equipInventoryItem(invIndex) {
    const item = state.inventory[invIndex];
    if (!item) return;
    const reqLv = Number(item.levelReq || 1);
    const curLv = window.CharacterManager
      ? Number(window.CharacterManager.getEffectiveProgress(state).level || state.level || 1)
      : Number(state.level || 1);
    if (curLv < reqLv) {
      if (window.GameLog) window.GameLog(`Nível insuficiente para equipar ${item.name} (requer Nv.${reqLv}).`, "warn");
      return;
    }
    const prev = state.equipment[item.slot];
    item._isNew = false;
    state.equipment[item.slot] = item;
    state.inventory.splice(invIndex, 1);
    if (prev) state.inventory.push(prev);
    selectedInvKey = `eq:${item.id}`;
    lastInvSig = "";
    window.NetworkSync.saveLocal(state);
    renderAll();
  }

  function unequipSlot(slotKey) {
    const item = state.equipment[slotKey];
    if (!item) return;
    state.inventory.push(item);
    state.equipment[slotKey] = null;
    lastInvSig = "";
    window.NetworkSync.saveLocal(state);
    renderAll();
  }

  function makeGearSlotEl(slot) {
    const item = state.equipment[slot.key];
    const div = document.createElement("button");
    div.type = "button";
    div.dataset.gearSlot = slot.key;
    div.className = "gear-slot-box " + (item ? "equipped rarity-" + item.rarity : "");
    const shortName = slot.label.split("/")[0].trim();
    div.innerHTML = `
      ${item ? renderItemIcon(slot.key, item.rarity, false, item) : `<span style="opacity:0.32">${renderItemIcon(slot.key, "common", false)}</span>`}
      <span class="gear-slot-lbl">${shortName}</span>
    `;
    div.addEventListener("mouseenter", (e) => {
      if (item && UI) {
        const rDef = C.RARITIES[item.rarity] || C.RARITIES.common;
        showTooltip(UI.buildItemTooltipHtml(item, null, rDef, getItemSellPrice(item), shortName) + `<div style="font-size:10px;color:#9fb7e4;margin-top:4px;">Clique para remover</div>`, e.clientX, e.clientY);
      } else {
        showTooltip(`<b>${slot.label}</b><br/><span style="color:#b8c9eb">Slot vazio — arraste ou dê duplo clique num item compatível.</span>`, e.clientX, e.clientY);
      }
    });
    div.addEventListener("mouseleave", hideTooltip);
    if (item) {
      div.draggable = true;
      div.addEventListener("dragstart", () => { dragPayload = { type: "equipped", slotKey: slot.key }; });
      div.addEventListener("click", () => { hideTooltip(); unequipSlot(slot.key); });
    }
    div.addEventListener("dragover", (e) => {
      if (dragPayload && dragPayload.type === "inventory") {
        const it = state.inventory[dragPayload.index];
        if (it && it.slot === slot.key) { e.preventDefault(); div.classList.add("highlight-target"); }
      }
    });
    div.addEventListener("dragleave", () => div.classList.remove("highlight-target"));
    div.addEventListener("drop", (e) => {
      e.preventDefault();
      div.classList.remove("highlight-target");
      if (dragPayload && dragPayload.type === "inventory") {
        const it = state.inventory[dragPayload.index];
        if (it && it.slot === slot.key) equipInventoryItem(dragPayload.index);
      }
      dragPayload = null;
    });
    return div;
  }

  function renderEquipment() {
    const leftCol = el("mochila-slots-left");
    const rightCol = el("mochila-slots-right");
    const bottomRow = el("mochila-slots-bottom");
    if (!leftCol || !rightCol || !bottomRow) return;
    leftCol.innerHTML = "";
    rightCol.innerHTML = "";
    bottomRow.innerHTML = "";

    const byKey = {};
    for (const s of C.SLOTS) byKey[s.key] = s;
    if (byKey.helm) leftCol.appendChild(makeGearSlotEl(byKey.helm));
    if (byKey.chest) leftCol.appendChild(makeGearSlotEl(byKey.chest));
    if (byKey.gauntlets) rightCol.appendChild(makeGearSlotEl(byKey.gauntlets));
    if (byKey.greaves) rightCol.appendChild(makeGearSlotEl(byKey.greaves));
    if (byKey.relic) bottomRow.appendChild(makeGearSlotEl(byKey.relic));
    // Talismã do Abismo: 6º espaço, separado da armadura (Relíquias da Torre)
    if (window.RelicUI) bottomRow.appendChild(window.RelicUI.makeSlotEl(state, () => renderAll()));

    drawMochilaSaintPreview();
  }

  function renderSelectedItemDetails(entries) {
    const detailEl = el("inv-detail-panel");
    if (!detailEl) return;
    const found = entries.find((e) => e.key === selectedInvKey) || entries[0] || null;
    if (!found) {
      detailEl.innerHTML = `<div class="muted-note">Selecione um item na mochila para ver atributos, proteção ou ações rápidas.</div>`;
      return;
    }
    selectedInvKey = found.key;

    if (found.kind === "consumable") {
      const pot = found.pot;
      detailEl.innerHTML = `
        <div class="inv-detail-head">
          <div class="inv-detail-title">
            <img src="assets/ui/${pot.type === "hp" ? "pot_hp.png" : "pot_cosmo.png"}?v=20261121k" width="32" height="32" style="image-rendering:pixelated" alt="" />
            <div><strong>${pot.name} (x${found.qty})</strong><small>Consumível • Uso imediato ou automático</small></div>
          </div>
          <button type="button" class="ds-btn primary" id="btn-detail-use">Usar</button>
        </div>
      `;
      el("btn-detail-use").onclick = () => { window.GameEngine.useConsumable(pot.id); renderAll(); };
      return;
    }

    if (found.kind === "fragment") {
      const ch = found.ch;
      const CM = window.CharacterManager;
      const SS = window.StarSystem;
      const FS = window.FragmentSystem;
      const cs = CM ? CM.getCharacterState(state, ch.id) : { unlocked: false, stars: 1 };
      const needed = !cs.unlocked
        ? (SS ? SS.getUnlockCost(ch) : 50)
        : (SS && (cs.stars || 1) < SS.getMaxStars() ? SS.getEvolutionCost(cs.stars || 1) : 0);
      const nextDisp = SS && SS.getRankDisplay
        ? SS.getRankDisplay(cs.unlocked ? Math.min(SS.getMaxStars(), (cs.stars || 1) + 1) : 1)
        : { label: `★${(cs.stars || 1) + 1}`, rank: { color: "#ffd54f" } };
      const src = FS ? FS.getCharacterSourcesSummary(ch.id) : { bossText: "Chefes", regionText: "Regiões" };
      const fColor = FRAG_CHAR_COLORS[ch.id] || "#ffd54f";
      const canAct = needed > 0 && found.qty >= needed;
      detailEl.innerHTML = `
        <div class="inv-detail-head frag-detail-head" style="--frag-color:${fColor};">
          <div class="inv-detail-title">
            ${renderFragmentPuzzleIcon(ch.id, 40, true)}
            <div>
              <strong style="color:${fColor};">${ch.fragmentName} (x${found.qty})</strong>
              <small>Relíquia de Quebra-Cabeça • ${ch.constellation} • 🔒 Protegido contra venda</small>
              <small style="display:block;color:#b8c9eb;">${needed > 0 ? `Meta: <b>${found.qty}/${needed}</b> para ${cs.unlocked ? nextDisp.label : "Desbloquear"}` : "Cavaleiro no Rank Máximo (Ouro 7★)"} • ${src.bossText}</small>
            </div>
          </div>
          <button type="button" class="ds-btn ${canAct ? "primary" : ""}" id="btn-detail-goto-char">${canAct ? (cs.unlocked ? "✦ Evoluir" : "✦ Desbloquear") : "Ver Cavaleiro"}</button>
        </div>
      `;
      el("btn-detail-goto-char").onclick = () => { selectedCharId = ch.id; openPanel("character"); };
      return;
    }

    if (found.kind === "material") {
      const mat = found.mat;
      const setObj = window.CraftManager ? window.CraftManager.getSetById(mat.setId) : null;
      const rLbl = (C.RARITIES[mat.rarity] || C.RARITIES.common).label;
      detailEl.innerHTML = `
        <div class="inv-detail-head">
          <div class="inv-detail-title">
            <span class="craft-mat-ico" style="width:36px;height:36px;background-size:216px 180px;background-position:-${(mat.sheetCol || 0) * 36}px -${(mat.sheetRow || 0) * 36}px;"></span>
            <div>
              <strong>${escapeHtml(mat.name)} (x${found.qty}) 🔒</strong>
              <small>${rLbl} • Conjunto ${escapeHtml(setObj ? setObj.name : mat.setId)} • ${state.craftAutoSellProtect !== false ? "Protegido contra auto-venda" : "Auto-venda liberada"}</small>
            </div>
          </div>
          <button type="button" class="ds-btn primary" id="btn-detail-open-craft">⚒ Abrir Ferraria</button>
        </div>
      `;
      el("btn-detail-open-craft").onclick = () => { if (window.CraftUI) window.CraftUI.open({ viaNpc: false, setId: mat.setId }); };
      return;
    }

    const item = found.item;
    const idx = found.invIndex;
    const rDef = C.RARITIES[item.rarity] || C.RARITIES.common;
    const eq = state.equipment[item.slot];
    const slotLabel = (C.SLOTS.find((s) => s.key === item.slot)?.label || "Equipamento").split("/")[0].trim();
    const sellPrice = getItemSellPrice(item);
    const isProtected = Boolean(item.locked || item.autoSellProtected);
    const deltaChip = (lbl, val, eqVal) => {
      const d = (val || 0) - (eqVal || 0);
      const dTxt = d > 0 ? `<span class="inv-delta-up">+${d}</span>` : (d < 0 ? `<span class="inv-delta-down">${d}</span>` : "");
      return `<span class="inv-stat-chip">${lbl} +${val || 0} ${dTxt}</span>`;
    };

    detailEl.innerHTML = `
      <div class="inv-detail-head">
        <div class="inv-detail-title">
          ${renderItemIcon(item.slot, item.rarity, false, item)}
          <div>
            <strong>${escapeHtml(item.name)}${isProtected ? " 🔒" : ""}</strong>
            <small>${rDef.label} • ${slotLabel} • Nv.${item.level || 1}${item.levelReq ? ` (Req ${item.levelReq})` : ""} • Venda: ${sellPrice} 💰</small>
          </div>
        </div>
      </div>
      <div class="inv-detail-stats">
        ${deltaChip("ATK", item.atk, eq?.atk)}
        ${deltaChip("DEF", item.def, eq?.def)}
        ${deltaChip("HP", item.hp, eq?.hp)}
        ${item.cosmo ? deltaChip("Cosmo", item.cosmo, eq?.cosmo) : ""}
      </div>
      <div class="inv-detail-actions">
        <button type="button" class="ds-btn primary" id="btn-det-equip">Equipar</button>
        <button type="button" class="ds-btn secondary" id="btn-det-lock">${isProtected ? "Desproteger" : "🔒 Proteger"}</button>
        <button type="button" class="ds-btn secondary" id="btn-det-sell" ${isProtected ? "disabled title='Item protegido contra venda'" : ""}>Vender (${sellPrice}💰)</button>
        <button type="button" class="ds-btn danger" id="btn-det-discard" ${isProtected ? "disabled title='Desproteja antes de descartar'" : ""}>Descartar</button>
      </div>
    `;

    el("btn-det-equip").onclick = () => equipInventoryItem(idx);
    el("btn-det-lock").onclick = () => {
      item.locked = !isProtected;
      item.autoSellProtected = item.locked;
      window.NetworkSync.saveLocal(state);
      lastInvSig = "";
      renderInventory();
    };
    el("btn-det-sell").onclick = () => {
      if (isProtected) return;
      UI.openConfirmModal({
        title: "Confirmar Venda",
        bodyHtml: `<p style="font-size:12px;color:#d6e4ff;">Vender <b>${escapeHtml(item.name)}</b> por <b>${sellPrice}</b> moedas de ouro?</p>`,
        confirmLabel: `Vender (+${sellPrice} 💰)`,
        onConfirm: () => {
          state.inventory.splice(idx, 1);
          state.gold += sellPrice;
          lastInvSig = "";
          window.NetworkSync.saveLocal(state);
          renderAll();
        }
      });
    };
    el("btn-det-discard").onclick = () => {
      if (isProtected) return;
      UI.openConfirmModal({
        title: "Descartar Item",
        bodyHtml: `<p style="font-size:12px;color:#ffd0d0;">Descartar permanentemente <b>${escapeHtml(item.name)}</b> sem receber ouro?</p>`,
        confirmLabel: "Descartar",
        danger: true,
        onConfirm: () => {
          state.inventory.splice(idx, 1);
          lastInvSig = "";
          window.NetworkSync.saveLocal(state);
          renderAll();
        }
      });
    };
  }

  function buildInventoryEntries() {
    const entries = [];
    if (!state.consumables) state.consumables = {};
    if (invFilter === "all" || invFilter === "consumables") {
      for (const pot of C.CONSUMABLES || []) {
        const qty = state.consumables[pot.id] || 0;
        if (qty <= 0) continue;
        entries.push({ key: `pot:${pot.id}`, kind: "consumable", name: pot.name, rarity: "uncommon", level: 1, orderTs: 0, pot, qty });
      }
    }

    if (invFilter === "all" || invFilter === "fragments") {
      const FS = window.FragmentSystem;
      const CM = window.CharacterManager;
      if (FS && CM) {
        for (const ch of CM.getAllCharacters()) {
          const qty = FS.getFragmentCount(state, ch.fragmentId);
          if (qty <= 0 && invFilter !== "fragments") continue;
          entries.push({ key: `frag:${ch.id}`, kind: "fragment", name: ch.fragmentName, rarity: "gold", level: 1, orderTs: 0, ch, qty });
        }
      }
    }

    if (invFilter === "all" || invFilter === "materials") {
      const CraftM = window.CraftManager;
      if (CraftM) {
        for (const mat of CraftM.getMaterials()) {
          const qty = CraftM.getMaterialCount(state, mat.id);
          if (qty <= 0) continue;
          entries.push({
            key: `mat:${mat.id}`,
            kind: "material",
            name: mat.name,
            rarity: mat.rarity || "common",
            level: (CraftM.getSetById(mat.setId)?.unlockLevel) || 1,
            orderTs: 0,
            mat,
            qty
          });
        }
      }
    }

    if (invFilter === "all" || invFilter === "equip") {
      state.inventory.forEach((item, idx) => {
        if (!item) return;
        entries.push({
          key: `eq:${item.id || idx}`,
          kind: "equip",
          name: item.name,
          rarity: item.rarity || "common",
          level: item.level || 1,
          orderTs: item.obtainedAt || idx,
          item,
          invIndex: idx
        });
      });
    }

    const q = invSearch.trim().toLowerCase();
    const filtered = q ? entries.filter((e) => e.name.toLowerCase().includes(q)) : entries;
    const rarityOrder = { gold: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
    if (invSort !== "recent") {
      filtered.sort((a, b) => {
        if (invSort === "rarity") return (rarityOrder[b.rarity] || 0) - (rarityOrder[a.rarity] || 0);
        if (invSort === "level") return (b.level || 0) - (a.level || 0);
        if (invSort === "type") return a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name);
        return 0;
      });
    }
    return filtered;
  }

  function renderInventory() {
    renderDrawerChrome();
    const invLen = state.inventory.length;
    const capEl = el("mochila-slots-label");
    const capBar = el("inv-capacity-bar");
    const capFill = el("inv-cap-fill");
    if (capEl) capEl.textContent = `${invLen} itens • ∞ (Filtros)`;
    if (capFill) {
      const pct = Math.min(100, Math.max(8, invLen));
      capFill.style.width = `${pct}%`;
      capFill.className = "ds-progress-fill";
    }
    if (capBar) {
      capBar.classList.remove("full", "near-full");
    }

    const entries = buildInventoryEntries();
    const sig = `${invFilter}|${invSort}|${invSearch}|${selectedInvKey}|${entries.map((e) => `${e.key}:${e.qty || 1}:${e.item?.locked ? 1 : 0}:${e.item?._isNew ? 1 : 0}`).join(",")}`;
    const grid = el("inventory-grid");
    if (!grid) return;

    renderSelectedItemDetails(entries);
    if (sig === lastInvSig) return;
    lastInvSig = sig;
    grid.innerHTML = "";

    grid.ondragover = (e) => { if (dragPayload && dragPayload.type === "equipped") e.preventDefault(); };
    grid.ondrop = (e) => {
      if (dragPayload && dragPayload.type === "equipped") {
        e.preventDefault();
        unequipSlot(dragPayload.slotKey);
        dragPayload = null;
      }
    };

    if (entries.length === 0) {
      grid.innerHTML = `<div class="inv-empty-state">Nenhum item encontrado${invSearch ? ` para "<b>${escapeHtml(invSearch)}</b>"` : " nesta categoria"}. Derrote inimigos ou explore regiões para conquistar novos saques!</div>`;
      return;
    }

    const FS = window.FragmentSystem;
    const CM = window.CharacterManager;
    const SS = window.StarSystem;

    for (const entry of entries) {
      let btn;
      if (entry.kind === "consumable") {
        const pot = entry.pot;
        const potImg = (pot.type === "hp" ? "pot_hp.png" : "pot_cosmo.png") + "?v=20261121k";
        btn = UI.createSlotItem({
          key: entry.key,
          rarity: "uncommon",
          iconHtml: `<img class="mochila-pot-img" src="assets/ui/${potImg}" alt="${pot.name}" />`,
          bottomRight: `x${entry.qty}`,
          selected: selectedInvKey === entry.key,
          ariaLabel: `${pot.name} x${entry.qty}`
        });
        btn.addEventListener("mouseenter", (e) => {
          showTooltip(`<b>${pot.name}</b> (x${entry.qty})<br/>${pot.type === "hp" ? "Recupera HP" : "Recupera Cosmo"}<br/><small>Duplo clique ou botão Usar para consumir.</small>`, e.clientX, e.clientY);
        });
        btn.addEventListener("mouseleave", hideTooltip);
        btn.addEventListener("click", () => { selectedInvKey = entry.key; renderInventory(); });
        btn.addEventListener("dblclick", () => { hideTooltip(); window.GameEngine.useConsumable(pot.id); renderAll(); });
        btn.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          UI.openContextMenu(e.clientX, e.clientY, [
            { label: `Usar ${pot.name}`, onClick: () => { window.GameEngine.useConsumable(pot.id); renderAll(); } }
          ]);
        });
      } else if (entry.kind === "fragment") {
        const ch = entry.ch;
        const cs = CM.getCharacterState(state, ch.id);
        const needed = !cs.unlocked ? SS.getUnlockCost(ch) : (cs.stars < SS.getMaxStars() ? SS.getEvolutionCost(cs.stars) : 0);
        const nextRankDisp = SS.getRankDisplay
          ? SS.getRankDisplay(cs.unlocked ? Math.min(SS.getMaxStars(), (cs.stars || 1) + 1) : 1)
          : { label: `★${(cs.stars || 1) + 1}` };
        const src = FS.getCharacterSourcesSummary(ch.id);
        const fColor = FRAG_CHAR_COLORS[ch.id] || "#ffd54f";
        btn = UI.createSlotItem({
          key: entry.key,
          rarity: "gold",
          iconHtml: renderFragmentPuzzleIcon(ch.id, 40, true),
          topLeft: "🧩",
          topRight: "🔒",
          bottomRight: `x${entry.qty}`,
          selected: selectedInvKey === entry.key,
          ariaLabel: `${ch.fragmentName} x${entry.qty}`
        });
        btn.classList.add("is-fragment");
        btn.style.setProperty("--frag-color", fColor);
        btn.addEventListener("mouseenter", (e) => {
          showTooltip(
            `<b style="color:${fColor}">${ch.fragmentName}</b> (x${entry.qty})<br/>` +
            `${needed > 0 ? `Progresso: <b>${entry.qty}/${needed}</b> para ${cs.unlocked ? nextRankDisp.label : "Desbloquear"}` : "Ouro 7★ Máximo!"}<br/>` +
            `<small>Fontes: ${src.bossText} • ${src.regionText}<br/>Peça de Quebra-Cabeça • Protegida contra auto-venda.</small>`,
            e.clientX,
            e.clientY
          );
        });
        btn.addEventListener("mouseleave", hideTooltip);
        btn.addEventListener("click", () => { selectedInvKey = entry.key; renderInventory(); });
        btn.addEventListener("dblclick", () => { hideTooltip(); selectedCharId = ch.id; openPanel("character"); });
      } else if (entry.kind === "material") {
        const mat = entry.mat;
        const setObj = window.CraftManager ? window.CraftManager.getSetById(mat.setId) : null;
        const rLbl = (C.RARITIES[mat.rarity] || C.RARITIES.common).label;
        btn = UI.createSlotItem({
          key: entry.key,
          rarity: mat.rarity || "common",
          iconHtml: `<span class="craft-mat-ico" style="width:36px;height:36px;background-size:216px 180px;background-position:-${(mat.sheetCol || 0) * 36}px -${(mat.sheetRow || 0) * 36}px;"></span>`,
          topRight: state.craftAutoSellProtect !== false ? "🔒" : "",
          bottomRight: `x${entry.qty}`,
          selected: selectedInvKey === entry.key,
          ariaLabel: `${mat.name} x${entry.qty}`
        });
        btn.addEventListener("mouseenter", (e) => {
          showTooltip(
            `<b>${escapeHtml(mat.name)}</b> (x${entry.qty})<br/>` +
            `${rLbl} • Conjunto ${escapeHtml(setObj ? setObj.name : mat.setId)}<br/>` +
            `<small>Dropa em monstros Nv.${setObj ? `${setObj.dropMinLevel}–${setObj.dropMaxLevel}` : "?"}<br/>Duplo clique para abrir a Ferraria.</small>`,
            e.clientX,
            e.clientY
          );
        });
        btn.addEventListener("mouseleave", hideTooltip);
        btn.addEventListener("click", () => { selectedInvKey = entry.key; renderInventory(); });
        btn.addEventListener("dblclick", () => { hideTooltip(); if (window.CraftUI) window.CraftUI.open({ viaNpc: false, setId: mat.setId }); });
      } else {
        const item = entry.item;
        const idx = entry.invIndex;
        const rDef = C.RARITIES[item.rarity] || C.RARITIES.common;
        const eq = state.equipment[item.slot];
        const slotLabel = (C.SLOTS.find((s) => s.key === item.slot)?.label || "Equipamento").split("/")[0].trim();
        const isProtected = Boolean(item.locked || item.autoSellProtected);
        const sellPrice = getItemSellPrice(item);

        btn = UI.createSlotItem({
          key: entry.key,
          rarity: item.rarity || "common",
          iconHtml: renderItemIcon(item.slot, item.rarity, false, item),
          topLeft: `Nv.${item.level || 1}`,
          topRight: isProtected ? "🔒" : (item._isNew ? "✨" : ""),
          bottomRight: item.atk ? `+${item.atk}` : `+${item.def || 0}D`,
          selected: selectedInvKey === entry.key,
          isNew: Boolean(item._isNew),
          draggable: true,
          ariaLabel: `${item.name} Nv.${item.level || 1}`
        });

        btn.addEventListener("mouseenter", (e) => {
          highlightGearSlot(item.slot);
          showTooltip(UI.buildItemTooltipHtml(item, eq, rDef, sellPrice, slotLabel), e.clientX, e.clientY);
        });
        btn.addEventListener("mouseleave", () => { highlightGearSlot(null); hideTooltip(); });
        btn.addEventListener("click", () => {
          item._isNew = false;
          selectedInvKey = entry.key;
          lastInvSig = "";
          renderInventory();
        });
        btn.addEventListener("dblclick", () => { hideTooltip(); highlightGearSlot(null); equipInventoryItem(idx); });
        btn.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          UI.openContextMenu(e.clientX, e.clientY, [
            { label: "⚔️ Equipar", onClick: () => equipInventoryItem(idx) },
            {
              label: isProtected ? "🔓 Remover Proteção" : "🔒 Proteger / Favoritar",
              onClick: () => {
                item.locked = !isProtected;
                item.autoSellProtected = item.locked;
                window.NetworkSync.saveLocal(state);
                lastInvSig = "";
                renderInventory();
              }
            },
            !isProtected ? {
              label: `💰 Vender (+${sellPrice} 💰)`,
              onClick: () => {
                state.inventory.splice(idx, 1);
                state.gold += sellPrice;
                lastInvSig = "";
                window.NetworkSync.saveLocal(state);
                renderAll();
              }
            } : null,
            !isProtected ? {
              label: "🗑️ Descartar",
              danger: true,
              onClick: () => {
                UI.openConfirmModal({
                  title: "Descartar Item",
                  bodyHtml: `<p style="font-size:12px;color:#ffd0d0;">Descartar <b>${escapeHtml(item.name)}</b> permanentemente?</p>`,
                  confirmLabel: "Descartar",
                  danger: true,
                  onConfirm: () => {
                    state.inventory.splice(idx, 1);
                    lastInvSig = "";
                    window.NetworkSync.saveLocal(state);
                    renderAll();
                  }
                });
              }
            } : null
          ]);
        });
        btn.addEventListener("dragstart", () => { dragPayload = { type: "inventory", index: idx }; });
        btn.addEventListener("dragover", (e) => {
          if (dragPayload && dragPayload.type === "inventory" && dragPayload.index !== idx) {
            e.preventDefault();
            btn.classList.add("drag-over");
          }
        });
        btn.addEventListener("dragleave", () => btn.classList.remove("drag-over"));
        btn.addEventListener("drop", (e) => {
          e.preventDefault();
          btn.classList.remove("drag-over");
          if (dragPayload && dragPayload.type === "inventory" && dragPayload.index !== idx) {
            const fromIdx = dragPayload.index;
            const tmp = state.inventory[fromIdx];
            state.inventory[fromIdx] = state.inventory[idx];
            state.inventory[idx] = tmp;
            invSort = "recent";
            if (el("inv-sort-select")) el("inv-sort-select").value = "recent";
            lastInvSig = "";
            window.NetworkSync.saveLocal(state);
            renderInventory();
          }
          dragPayload = null;
        });
      }
      grid.appendChild(btn);
    }

    const totalSlots = invFilter === "all" && !invSearch ? Math.max(24, entries.length) : Math.max(12, Math.ceil(entries.length / 6) * 6);
    for (let i = entries.length; i < totalSlots; i++) {
      const empty = document.createElement("div");
      empty.className = "slot-item empty";
      empty.setAttribute("aria-hidden", "true");
      grid.appendChild(empty);
    }
  }

  /** Alvo efetivo da missão: escalado pelo nível na ativação (r8) ou o base. */
  function questTargetOf(st, quest) {
    if (!quest) return 1;
    if (st && st.quests && st.quests.scaledTarget && st.quests.activeId === quest.id) {
      return Math.max(1, Number(st.quests.scaledTarget) || quest.targetCount);
    }
    return Math.max(1, Number(quest.targetCount) || 1);
  }

  /* ---- Desafios diários (Contrato do Dia + Masmorras) — dados do servidor ---- */
  let contractState = null;
  let contractFetchedAt = 0;
  let dungeonState = null;
  let dungeonFetchedAt = 0;

  function refreshChallengeState() {
    const NS = window.NetworkSync;
    if (!NS || typeof NS.getContractRemote !== "function") return;
    const now = Date.now();
    if (!contractState || now - contractFetchedAt > 30000) {
      NS.getContractRemote().then((st) => {
        contractState = st;
        contractFetchedAt = Date.now();
        renderAll();
      }).catch(() => { contractFetchedAt = Date.now(); }); // backoff: não martela
    }
    if (!dungeonState || now - dungeonFetchedAt > 30000) {
      NS.dungeonStateRemote().then((st) => {
        dungeonState = st;
        dungeonFetchedAt = Date.now();
        renderAll();
      }).catch(() => { dungeonFetchedAt = Date.now(); }); // backoff: não martela
    }
  }

  function renderDailyChallenges(box) {
    // ---- Contrato do Dia ----
    const cCard = document.createElement("div");
    cCard.className = "quest-card-pro";
    if (!contractState || !contractState.available) {
      cCard.innerHTML = `<div class="quest-card-main"><strong>📄 Contrato do Dia</strong><small class="muted-note">Entre na sua conta para receber o contrato diário.</small></div>`;
    } else {
      const c = contractState;
      const pct = Math.min(100, (c.progress / Math.max(1, c.target)) * 100);
      const streakTxt = c.streakGoal > 0
        ? ` • Bônus: Ritmo de Caça ×${Number(c.streakGoal).toFixed(2)} (pico hoje ×${Number(c.streakPeak || 1).toFixed(2)})`
        : "";
      cCard.innerHTML = `
        <div class="quest-card-main">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>📄 ${c.name}</strong>
            <span class="ds-badge ${c.claimed ? "success" : (c.complete ? "gold" : "info")}">${c.claimed ? "Resgatado" : (c.complete ? "Pronto!" : "Em andamento")}</span>
          </div>
          <small class="muted-note">${c.desc}${streakTxt}</small>
          ${UI ? UI.renderProgressBarHtml(pct, pct >= 100 ? "done" : "") : ""}
          <div class="quest-rewards-row"><span>Progresso: <b>${Math.min(c.progress, c.target)}/${c.target}</b></span><span>Volta todo dia às 00:00 UTC</span></div>
        </div>`;
      if (c.complete && !c.claimed) {
        const btn = document.createElement("button");
        btn.className = "ds-btn success";
        btn.textContent = "Resgatar Contrato!";
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            const res = await window.NetworkSync.claimContractRemote();
            if (res && res.ok && res.reward) {
              const r = res.reward;
              if (window.GameLog) window.GameLog(`📄 Contrato resgatado: +${r.xp} XP • +${r.gold} 💰${r.streakBonus ? " (bônus de ritmo ×" + Number(r.streakBonus).toFixed(2) + ")" : ""}`, "info");
              contractState = null; // força re-fetch
              renderAll();
            } else if (window.GameLog) {
              window.GameLog(`Contrato: ${(res && res.error) || "falha"}`, "warn");
              btn.disabled = false;
            }
          } catch (_) { btn.disabled = false; }
        });
        cCard.appendChild(btn);
      }
    }
    box.appendChild(cCard);

    // ---- Masmorras ----
    const dWrap = document.createElement("div");
    const dTitle = document.createElement("strong");
    dTitle.textContent = "⚔️ Masmorras & Desafios";
    dTitle.style.cssText = "display:block;margin:10px 0 6px;";
    dWrap.appendChild(dTitle);
    const defs = (dungeonState && dungeonState.dungeons) || [];
    if (!defs.length) {
      const p = document.createElement("small");
      p.className = "muted-note";
      p.textContent = dungeonState ? "Nenhuma masmorra disponível." : "Carregando masmorras...";
      dWrap.appendChild(p);
    }
    for (const d of defs) {
      const row = document.createElement("div");
      row.className = "quest-card-pro";
      const canEnter = d.unlocked && d.cooldownLeftMin <= 0 && !(dungeonState && dungeonState.active);
      const status = !d.unlocked
        ? `<span class="ds-badge">🔒 Nv.${d.reqLevel}</span>`
        : (d.cooldownLeftMin > 0 ? `<span class="ds-badge">⏳ ${d.cooldownLeftMin} min</span>` : `<span class="ds-badge success">Disponível</span>`);
      row.innerHTML = `
        <div class="quest-card-main">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>${d.icon} ${d.name}</strong>
            <span class="ds-badge info">${d.waves} inimigos • XP ×${Number(d.killXpMult).toFixed(1)}</span>
            ${status}
          </div>
          <small class="muted-note">${d.desc}</small>
        </div>`;
      const btn = document.createElement("button");
      btn.className = "ds-btn primary";
      btn.style.marginTop = "8px";
      if (dungeonState && dungeonState.active && dungeonState.active.dungeonId === d.id) {
        btn.textContent = "Concluir (volte ao Santuário)";
        btn.disabled = true;
      } else {
        btn.textContent = canEnter ? "Entrar na Masmorra" : "Indisponível";
        btn.disabled = !canEnter;
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          const r = await window.GameEngine.enterDungeon(d.id).catch(() => ({ ok: false }));
          dungeonState = null;
          dungeonFetchedAt = 0;
          renderAll();
          if (!r.ok && window.GameLog) window.GameLog(`Masmorra: ${r.error || "não entrou"}`, "warn");
        });
      }
      row.appendChild(btn);
      dWrap.appendChild(row);
    }
    box.appendChild(dWrap);
  }

  function renderQuests() {
    const box = el("quests-list");
    if (!box) return;
    box.innerHTML = "";
    let activeQ = C.QUESTS.find((q) => q.id === state.quests.activeId);
    if (!activeQ) {
      activeQ = C.QUESTS[0];
      state.quests.activeId = activeQ.id;
      state.quests.progress = 0;
    }
    const done = state.quests.progress >= questTargetOf(state, activeQ);
    const activeFragChar = activeQ.rewardFragChar === "active" ? (state.saintId || "pegasus") : activeQ.rewardFragChar;
    const fragRewardTxt = activeQ.rewardFragQty
      ? ` • <span style="display:inline-flex;align-items:center;gap:3px;vertical-align:middle;">${renderFragmentPuzzleIcon(activeFragChar, 16)}<b>+${activeQ.rewardFragQty} Frag. ${activeQ.rewardFragChar === "active" ? "Ativo" : (window.CharacterManager?.getCharacterDef(activeQ.rewardFragChar)?.name || activeQ.rewardFragChar)}</b></span>`
      : "";
    const PS = window.ProgressionSystem;
    const CM = window.CharacterManager;
    const effProg = CM ? CM.getEffectiveProgress(state) : { level: state.level, xp: state.xp, xpToNext: state.xpToNext };
    const curLv = Number(effProg.level || state.level || 1);
    const maxLvCap = PS ? PS.getMaxLevel() : 600;
    const maxRewardLv = Number(activeQ.maxRewardLevel || 600);
    const inLevelBand = curLv <= maxRewardLv;
    let grantedLevels = 0;
    let effectiveQuestXp = Number(activeQ.rewardXp || 0);
    if (inLevelBand && PS && curLv < maxLvCap) {
      const capTargetLv = Math.min(maxLvCap, maxRewardLv + 1);
      grantedLevels = Math.min(Number(activeQ.grantLevels || 5), Math.max(1, capTargetLv - curLv));
      let xpNeed = Math.max(0, PS.getXpRequired(curLv) - Number(effProg.xp || state.xp || 0));
      for (let k = 1; k < grantedLevels; k++) {
        xpNeed += PS.getXpRequired(curLv + k);
      }
      effectiveQuestXp = Math.max(effectiveQuestXp, xpNeed);
    }
    const levelGrantTxt = inLevelBand && grantedLevels > 0
      ? `<b style="color:#80ffaa;">+${grantedLevels} ${grantedLevels === 1 ? "Nível" : "Níveis"}</b> (${formatNum(effectiveQuestXp)} XP)`
      : `<b>${formatNum(effectiveQuestXp)} XP</b> <small class="muted-note">(Nv. acima da faixa ${activeQ.minLevel || 1}–${maxRewardLv})</small>`;
    const potCount = activeQ.rewardPotions ? Object.values(activeQ.rewardPotions).reduce((s, n) => s + Number(n || 0), 0) : 0;
    const matCount = activeQ.rewardMaterials ? Object.values(activeQ.rewardMaterials).reduce((s, n) => s + Number(n || 0), 0) : 0;
    const bonusLootTxt = (potCount > 0 ? ` • <b>+${potCount} Poções</b>` : "") + (matCount > 0 ? ` • <b>+${matCount} Mat. Forja</b>` : "");

    if (questSubtab === "story") {
      const qTarget = questTargetOf(state, activeQ);
      const pct = Math.min(100, (state.quests.progress / Math.max(1, qTarget)) * 100);
      const card = document.createElement("div");
      card.className = "quest-card-pro active-quest" + (done ? " ready" : "");
      card.innerHTML = `
        <div class="quest-card-main">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>📜 ${activeQ.title}</strong>
            <span class="ds-badge ${done ? "success" : "gold"}">${done ? "Pronta p/ Resgate" : "Missão Atual"}</span>
            <span class="ds-badge info">Faixa Nv.${activeQ.minLevel || 1}–${maxRewardLv}</span>
          </div>
          <small class="muted-note">${activeQ.desc}</small>
          ${UI ? UI.renderProgressBarHtml(pct, done ? "done" : "") : ""}
          <div class="quest-rewards-row">
            <span>Progresso: <b>${formatNum(Math.min(state.quests.progress, qTarget))}/${formatNum(qTarget)}</b>${qTarget !== activeQ.targetCount ? ' <small class="muted-note">(escalado pelo seu nível)</small>' : ''}</span>
            <span>Recompensas: <b>${formatNum(activeQ.rewardGold)} 💰</b> • ${levelGrantTxt} • <b>${activeQ.rewardShards} 💠</b>${fragRewardTxt}${bonusLootTxt}</span>
          </div>
        </div>
      `;
      const btn = document.createElement("button");
      btn.className = done ? "ds-btn success" : "ds-btn secondary";
      btn.textContent = done ? "Resgatar!" : "Em Andamento";
      btn.disabled = !done;
      btn.addEventListener("click", async () => {
        if (!done) return;
        btn.disabled = true;
        let applied = null;
        let remote = null;
        // Resgate SERVER-SIDE (autoridade do servidor); fallback local se offline
        const isNetErr = (m) => /Failed to fetch|NetworkError|offline/i.test(m || "");
        try {
          if (window.NetworkSync && window.NetworkSync.claimQuestRemote) {
            remote = await window.NetworkSync.claimQuestRemote();
          }
        } catch (err) {
          const msg = err && err.message ? String(err.message) : "";
          // "Ainda não está concluída" = o progresso do abate ainda não chegou
          // ao servidor: sincroniza o save agora e tenta resgatar UMA vez.
          if (/não está concluída/i.test(msg) && window.NetworkSync.saveProgress) {
            try {
              await window.NetworkSync.saveProgress(state, true);
              remote = await window.NetworkSync.claimQuestRemote();
            } catch (err2) {
              const msg2 = err2 && err2.message ? String(err2.message) : "";
              if (!isNetErr(msg2)) {
                if (window.GameLog) window.GameLog(`Resgate falhou: ${msg2}`, "warn");
                renderAll();
                return;
              }
            }
          } else if (!isNetErr(msg)) {
            if (window.GameLog) window.GameLog(`Resgate falhou: ${msg}`, "warn");
            renderAll();
            return;
          }
        }
        {
          if (remote && remote.ok && remote.save) {
              const sv = remote.save;
              state.gold = Math.max(0, Number(sv.gold) || 0);
              state.shards = Math.max(0, Number(sv.shards) || 0);
              state.level = Math.max(1, Number(sv.level) || 1);
              state.xp = Math.max(0, Number(sv.xp) || 0);
              state.xpToNext = Math.max(0, Number(sv.xpToNext) || 0);
              state.quests = sv.quests && typeof sv.quests === "object" ? sv.quests : state.quests;
              if (sv.consumables && typeof sv.consumables === "object") state.consumables = sv.consumables;
              if (sv.materials && typeof sv.materials === "object") state.materials = sv.materials;
              if (sv.fragments && typeof sv.fragments === "object") state.fragments = sv.fragments;
              if (sv.characters && typeof sv.characters === "object") state.characters = sv.characters;
              if (window.NetworkSync.saveLocal) window.NetworkSync.saveLocal(state);
              applied = remote.rewards || {};
              // runtime acompanha os novos níveis imediatamente
              if (window.GameEngine && window.GameEngine.getComputedStats && window.GameEngine.getPlayerRuntime) {
                const stt = window.GameEngine.getComputedStats();
                const rt = window.GameEngine.getPlayerRuntime();
                if (rt && stt) { rt.maxHp = stt.maxHp; rt.maxCosmo = stt.maxCosmo; }
              }
          }
        }
        if (!applied) {
          applied = { gold: activeQ.rewardGold, levelsGranted: 0, xpGranted: 0 };
          state.gold += activeQ.rewardGold;
          state.shards += activeQ.rewardShards;
          const xpMult = (inLevelBand && grantedLevels > 0) ? 1.0 : Number((C && C.XP_RATE_MULT) || 1.0);
          const qXp = Math.round(effectiveQuestXp * xpMult);
          applied.xpGranted = qXp;
          applied.levelsGranted = (inLevelBand && grantedLevels > 0) ? grantedLevels : 0;
          if (window.GameEngine.applyXpGain) window.GameEngine.applyXpGain(qXp);
          else state.xp += qXp;
          if (activeQ.rewardFragQty && window.FragmentSystem && window.CharacterManager) {
            const targetCharId = activeQ.rewardFragChar === "active" ? state.saintId : activeQ.rewardFragChar;
            const chDef = window.CharacterManager.getCharacterDef(targetCharId);
            if (chDef && chDef.fragmentId) {
              window.FragmentSystem.addFragments(state, chDef.fragmentId, activeQ.rewardFragQty);
            }
          }
          if (activeQ.rewardPotions && typeof activeQ.rewardPotions === "object") {
            if (!state.consumables) state.consumables = {};
            for (const [potId, qty] of Object.entries(activeQ.rewardPotions)) {
              state.consumables[potId] = (state.consumables[potId] || 0) + Number(qty || 0);
            }
          }
          if (activeQ.rewardMaterials && typeof activeQ.rewardMaterials === "object" && window.CraftManager) {
            for (const [matId, qty] of Object.entries(activeQ.rewardMaterials)) {
              window.CraftManager.addMaterial(state, matId, Number(qty || 1));
            }
          }
          if (!Array.isArray(state.quests.completed)) state.quests.completed = [];
          if (!state.quests.completed.includes(activeQ.id)) state.quests.completed.push(activeQ.id);
          const nextIdx = (activeQ.repeatable ? C.QUESTS.findIndex((q) => q.id === activeQ.id) : (C.QUESTS.findIndex((q) => q.id === activeQ.id) + 1)) % C.QUESTS.length;
          state.quests.activeId = C.QUESTS[nextIdx].id;
          state.quests.progress = 0;
          if (window.NetworkSync) window.NetworkSync.saveProgress(state, true);
        }
        const gainTxt = applied.levelsGranted > 0
          ? `+${applied.levelsGranted} ${applied.levelsGranted === 1 ? "nível" : "níveis"}`
          : `+${formatNum(applied.xpGranted || 0)} XP`;
        if (window.GameLog) {
          window.GameLog(`Missão concluída: ${activeQ.title}! (+${formatNum(applied.gold || activeQ.rewardGold)} Ouro, ${gainTxt}, +${formatNum(activeQ.rewardShards || 0)} 💠${bonusLootTxt ? ", bônus de suprimentos!" : ""}${activeQ.repeatable ? " — repetível!" : ""})`, "loot");
        }
        renderAll();
      });
      card.appendChild(btn);
      box.appendChild(card);

      // Roteiro completo de Missões de Progressão (1..10)
      const roadmap = document.createElement("div");
      roadmap.className = "quest-roadmap-box";
      const completedSet = new Set(state.quests.completed || []);
      roadmap.innerHTML = `<div class="quest-roadmap-head">Roteiro de Progressão (${completedSet.size}/${C.QUESTS.length} concluídas)</div>`;
      const grid = document.createElement("div");
      grid.className = "quest-roadmap-grid";
      C.QUESTS.forEach((q) => {
        const isCur = q.id === activeQ.id;
        const isDone = completedSet.has(q.id);
        const badgeCls = isDone ? "success" : (isCur ? "gold" : "info");
        const badgeTxt = isDone ? (q.repeatable ? "Repetível ✓" : "✓ Concluída") : (isCur ? "Ativa" : "Futura");
        const fragChar = q.rewardFragChar === "active" ? (state.saintId || "pegasus") : q.rewardFragChar;
        const fragStr = q.rewardFragQty ? ` • <span style="display:inline-flex;align-items:center;gap:2px;vertical-align:middle;">${renderFragmentPuzzleIcon(fragChar, 14)}+${q.rewardFragQty}</span>` : "";
        const row = document.createElement("div");
        row.className = `quest-road-item ${isCur ? "current" : ""} ${isDone ? "done" : ""}`;
        row.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <b>${q.title}</b>
            <span class="ds-badge ${badgeCls}">${badgeTxt}</span>
          </div>
          <small class="muted-note">${q.desc}</small>
          <div class="quest-road-rew">Meta: ${formatNum(q.targetCount)} • ${formatNum(q.rewardGold)}💰 • ${q.rewardShards}💠${fragStr}</div>
        `;
        grid.appendChild(row);
      });
      roadmap.appendChild(grid);
      box.appendChild(roadmap);
    } else if (questSubtab === "daily") {
      // ---- Contrato do Dia (r8) + Masmorras — dados do SERVIDOR ----
      refreshChallengeState();
      renderDailyChallenges(box);
    } else {
      const list = [
            { title: "Maratona dos Cavaleiros", desc: "Complete missões do roteiro de história.", cur: Math.min(C.QUESTS.length, (state.quests.completed || []).length), max: C.QUESTS.length, rew: "75.000 💰 • 120 💠" },
            { title: "Despertar das Estrelas", desc: "Acumule fragmentos de cavaleiros de Bronze, Prata e Ouro.", cur: Math.min(100, getTotalFragmentsCount()), max: 100, rew: "Evolução Estelar" }
          ];
      list.forEach((item) => {
        const pct = Math.min(100, (item.cur / Math.max(1, item.max)) * 100);
        const c = document.createElement("div");
        c.className = "quest-card-pro";
        c.innerHTML = `
          <div class="quest-card-main">
            <strong>${questSubtab === "daily" ? "☀️" : "🗓️"} ${item.title}</strong>
            <small class="muted-note">${item.desc}</small>
            ${UI ? UI.renderProgressBarHtml(pct, pct >= 100 ? "done" : "") : ""}
            <div class="quest-rewards-row">
              <span>Progresso: <b>${item.cur}/${item.max}</b></span>
              <span>Recompensa: <b>${item.rew}</b></span>
            </div>
          </div>
          <span class="ds-badge ${pct >= 100 ? "success" : "info"}">${pct >= 100 ? "Concluída" : `${Math.round(pct)}%`}</span>
        `;
        box.appendChild(c);
      });
    }
  }

  function renderWorldRegions() {
    const box = el("world-regions-list");
    if (!box) return;
    box.innerHTML = "";
    const PS = window.ProgressionSystem;
    const FS = window.FragmentSystem;
    const fragCfg = FS && FS.getConfig ? FS.getConfig() : null;
    const allMobs = PS && PS.getConfig ? (PS.getConfig().monsters || []) : [];

    for (const reg of C.WORLD_REGIONS) {
      const accessLv = window.GameEngine.getAccessLevel ? window.GameEngine.getAccessLevel() : state.level;
      const unlocked = accessLv >= (reg.reqLevel || 1);
      const recLv = Number(reg.recommendedLevel || reg.reqLevel || 1);
      const maxLv = Number(reg.maxRecommendedLevel || (recLv + 30));
      const belowRec = state.level < recLv;
      const current = state.regionId === reg.id;

      let regMobs = allMobs.filter((m) => m.regionId === reg.id).slice(0, 3).map((m) => m.name);
      if (regMobs.length === 0 && window.WorldMaps && window.WorldMaps.getMap) {
        const wm = window.WorldMaps.getMap(reg.id);
        if (wm && Array.isArray(wm.spawners)) {
          const uniq = [];
          for (const sp of wm.spawners) {
            if (!uniq.includes(sp.name)) uniq.push(sp.name);
            if (uniq.length >= 3) break;
          }
          const boss = wm.spawners.find((sp) => sp.isBoss);
          if (boss && !uniq.includes(boss.name)) uniq[uniq.length - 1] = boss.name;
          regMobs = uniq;
        }
      }
      const regDrops = [];
      if (fragCfg && Array.isArray(fragCfg.sources)) {
        fragCfg.sources.forEach((src) => {
          const dropsHere = (src.rules || []).some((r) => Array.isArray(r.regions) && r.regions.includes(reg.id));
          if (dropsHere) {
            const ch = window.CharacterManager?.getCharacterDef(src.characterId);
            regDrops.push(`★ Frag. ${ch ? ch.name : src.characterId}`);
          }
        });
      }

      const card = document.createElement("div");
      card.className = "region-card-pro" + (current ? " active" : "") + (!unlocked || !reg.playable ? " locked" : "");
      card.innerHTML = `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>${reg.name}</strong>
            <span class="ds-badge ${belowRec ? "danger" : "info"}">Nv. ${recLv}–${maxLv}</span>
          </div>
          <p class="muted-note" style="margin:4px 0 6px;font-size:11.5px;">${reg.desc}</p>
          <div class="region-meta-tags">
            ${regMobs.length ? `<span class="region-tag">Inimigos: ${regMobs.join(", ")}</span>` : ""}
            ${regDrops.map((d) => `<span class="region-tag frag">${d}</span>`).join("")}
          </div>
        </div>
      `;
      const btn = document.createElement("button");
      btn.className = current ? "ds-btn success" : (unlocked && reg.playable ? "ds-btn primary" : "ds-btn secondary");
      if (!reg.playable) {
        btn.textContent = "Em Breve";
        btn.disabled = true;
      } else if (current) {
        btn.textContent = "✓ Região Atual";
        btn.disabled = true;
      } else if (!unlocked) {
        btn.textContent = `🔒 Bloqueada (Nv. ${reg.reqLevel})`;
        btn.disabled = true;
      } else {
        btn.textContent = "🌀 Teleportar";
        btn.addEventListener("click", () => {
          const targetMap = window.WorldMaps && window.WorldMaps.getMap ? window.WorldMaps.getMap(reg.id) : null;
          const defSpawn = targetMap ? (targetMap.defaultSpawn || targetMap.startTile) : null;
          const [sx, sy] = defSpawn ? [defSpawn.x, defSpawn.y] : [19, 19];
          window.GameEngine.loadRegion(reg.id, sx, sy, { manualTeleport: true });
          closePanel();
        });
      }
      card.appendChild(btn);
      box.appendChild(card);
    }
  }

  let renderedSkillsCharKey = "";
  let mobileSkillPage = 0;
  const SKILL_HOTKEYS = ["1", "2", "3", "4", "5", "6"];

  function getSkillVisualMeta(sk, idx, saint) {
    const slotNum = typeof sk.slot === "number" ? sk.slot : idx;
    const skType = sk.type || "aoe";
    const shape = sk.shape || (skType === "shield" ? "self" : (skType === "signature" ? "single" : "circle"));
    const dmgType = sk.damageType || (saint && saint.id === "cygnus" ? "ice" : saint && saint.id === "phoenix" ? "fire" : "cosmic");

    let tier = "core";
    let glyph = "❖";
    let tierLabel = "Área Cósmica";

    if (skType === "signature" || slotNum === 0) {
      tier = "signature";
      glyph = "★";
      tierLabel = "Técnica Assinatura";
    } else if (skType === "shield") {
      tier = "shield";
      glyph = "⛨";
      tierLabel = "Defesa & Restauração";
    } else if (skType === "buff") {
      tier = "buff";
      glyph = "✦";
      tierLabel = "Despertar do Cosmo";
    } else if (slotNum === 5 || sk.fxMode === "ultimate") {
      tier = "ultimate";
      glyph = "♛";
      tierLabel = "Técnica Suprema";
    } else if (slotNum >= 3) {
      tier = "special";
      glyph = "⚜";
      tierLabel = "Especial";
    } else if (shape === "line" || sk.fxMode === "beam") {
      tier = "line";
      glyph = "➤";
      tierLabel = "Golpe Perfurante";
    }

    const fallbackColors = {
      cosmic: "#52c4ff",
      physical: "#4de89f",
      ice: "#80deea",
      fire: "#ff7043"
    };
    const accent = sk.fxColor || (saint && saint.color) || fallbackColors[dmgType] || "#52c4ff";

    return { slotNum, skType, shape, dmgType, tier, glyph, tierLabel, accent };
  }

  // Quantos botões de skill o cluster mobile tem (6 = todos os slots, sem paginação).
  function mobileSkillsPerPage() {
    return Math.max(1, document.querySelectorAll("#mobile-combat-cluster .touch-skill-btn").length || 6);
  }

  function renderMobileSkillCluster(skills) {
    const perPage = mobileSkillsPerPage();
    const pageCount = Math.max(1, Math.ceil((skills.length || perPage) / perPage));
    if (mobileSkillPage >= pageCount) mobileSkillPage = 0;
    const baseIdx = mobileSkillPage * perPage;
    const pageBtn = el("btn-mobile-skill-page");
    if (pageBtn) {
      pageBtn.classList.toggle("hidden", pageCount <= 1);
      pageBtn.textContent = `${baseIdx + 1}-${Math.min(skills.length, baseIdx + perPage)} ↻`;
    }
    const saint = (window.CharacterManager && window.CharacterManager.getCharacterDef(state.saintId))
      || C.SAINTS.find((s) => s.id === state.saintId)
      || C.SAINTS[0];
    const tierClasses = ["sk-tier-signature", "sk-tier-shield", "sk-tier-buff", "sk-tier-line", "sk-tier-core", "sk-tier-gold", "sk-tier-ring", "sk-tier-ultimate"];
    for (let i = 0; i < perPage; i++) {
      const realIdx = baseIdx + i;
      const sk = skills[realIdx];
      const mBtn = document.querySelector(`.touch-skill-btn[data-skill-slot="${i}"]`) || document.querySelector(`.touch-skill-btn[data-skill="${i}"]`);
      if (!mBtn) continue;
      mBtn.dataset.skillSlot = String(i);
      mBtn.dataset.skill = String(realIdx);
      mBtn.classList.toggle("hidden", !sk);
      mBtn.classList.remove(...tierClasses);
      if (sk) {
        const meta = getSkillVisualMeta(sk, realIdx, saint);
        mBtn.classList.add(`sk-tier-${meta.tier}`);
        mBtn.dataset.skillType = meta.skType;
        mBtn.dataset.damageType = meta.dmgType;
        mBtn.style.setProperty("--sk-accent", meta.accent);
        const mIcon = mBtn.querySelector(".sk-icon");
        if (mIcon) {
          if (sk.iconUrl) {
            mIcon.innerHTML = `<img class="m-skill-thumb" src="${sk.iconUrl}" alt="${sk.name}" />`;
          } else {
            mIcon.textContent = sk.icon || "✨";
          }
        }
      }
    }
  }

  function renderDesktopSkills() {
    const row = el("desktop-skills-row");
    row.innerHTML = "";
    const saint = (window.CharacterManager && window.CharacterManager.getCharacterDef(state.saintId))
      || C.SAINTS.find((s) => s.id === state.saintId)
      || C.SAINTS[0];
    // Barra com exatamente as 6 magias do personagem (sem espaços vazios)
    const skills = (window.GameEngine.getActiveSkills
      ? window.GameEngine.getActiveSkills()
      : []).slice(0, 6);
    renderedSkillsCharKey = `${state.saintId}_${state.level}_${state.stars || 1}`;

    skills.forEach((sk, idx) => {
      const fallbackFile = idx === 0 && saint.id === "phoenix" ? "skill_fire.png" : `skill_${Math.min(3, idx)}.png`;
      const imgSrc = sk.iconUrl ? sk.iconUrl : `assets/ui/${fallbackFile}`;
      const hotkeyLabel = window.SkillKeybinds
        ? window.SkillKeybinds.getLabel(idx)
        : (SKILL_HOTKEYS[idx] || String(idx + 1));
      const meta = getSkillVisualMeta(sk, idx, saint);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `skill-slot-btn sk-tier-${meta.tier} sk-dmg-${meta.dmgType} sk-shape-${meta.shape}` + (sk.unlocked ? "" : " locked");
      btn.dataset.skillIdx = String(idx);
      btn.dataset.skillId = String(sk.id || idx);
      btn.dataset.skillType = meta.skType;
      btn.dataset.damageType = meta.dmgType;
      btn.dataset.skillShape = meta.shape;
      btn.dataset.skillTier = meta.tier;
      btn.style.setProperty("--sk-accent", meta.accent);
      btn.innerHTML = `
        <span class="skill-frame-ornament" aria-hidden="true"></span>
        <span class="skill-key">${hotkeyLabel}</span>
        <span class="skill-role-gem" aria-hidden="true" title="${meta.tierLabel}">${meta.glyph}</span>
        <img src="${imgSrc}" alt="${sk.name}" />
        <span class="skill-cd-sweep" id="d-sweep-${idx}"></span>
        <span class="skill-cd-badge" id="d-cd-${idx}">${sk.unlocked ? sk.cost : `Nv.${sk.unlockLevel}`}</span>
      `;
      btn.addEventListener("mouseenter", (e) => showTooltip(
        `${sk.icon || "✨"} <b>[${hotkeyLabel}] ${sk.name}</b> <span style="color:${meta.accent}">• ${meta.tierLabel}</span><br/>(${sk.cost} Cosmo • ${sk.mult.toFixed(2)}x • CD ${sk.cooldown}s)${sk.unlocked ? "" : ` • <span style="color:#ffa726">Desbloqueia no Nv. ${sk.unlockLevel}</span>`}<br/>${sk.desc}`,
        e.clientX,
        e.clientY
      ));
      btn.addEventListener("mouseleave", hideTooltip);
      btn.addEventListener("click", () => window.GameEngine.triggerSkill(idx));
      row.appendChild(btn);
    });

    renderMobileSkillCluster(skills);
  }

  function openNpcDialog(npc) {
    el("tab-btn-npc").classList.remove("hidden");
    el("npc-dialog-name").textContent = npc.name;
    el("npc-dialog-role").textContent = npc.role;
    el("npc-dialog-text").textContent = npc.dialogue;

    const actions = el("npc-dialog-actions");
    actions.innerHTML = "";

    const addAct = (label, fn) => {
      const b = document.createElement("button");
      b.className = "action-btn";
      b.textContent = label;
      b.addEventListener("click", fn);
      actions.appendChild(b);
    };

    if (npc.action === "forge") {
      const cfg = window.CraftManager ? window.CraftManager.getConfig().setsCfg : null;
      if (cfg && cfg.muDialogues && cfg.muDialogues.greeting) {
        el("npc-dialog-text").textContent = cfg.muDialogues.greeting;
      }
      addAct("⚒ Abrir Ferraria de Mu de Áries", () => {
        closePanel();
        if (window.CraftUI) window.CraftUI.open({ viaNpc: true });
      });
      addAct("✨ Evolução & Ascensão de Cavaleiros", () => switchPanelTab("character"));
    } else if (npc.action === "shop") {
      addAct("🧪 Cura Completa na Fonte (35 💰)", () => {
        if (state.gold < 35) return;
        state.gold -= 35;
        const p = window.GameEngine.getPlayerRuntime();
        p.hp = p.maxHp;
        p.cosmo = p.maxCosmo;
        renderAll();
      });
      for (const pot of C.CONSUMABLES || []) {
        const pctLbl = Math.round((pot.pct || 0) * 100);
        const resLbl = pot.type === "hp" ? "HP" : "Cosmo";
        addAct(`${pot.icon} ${pot.name} (+${pctLbl}% ${resLbl}) • ${pot.price} 💰`, () => {
          if (state.gold < pot.price) return;
          state.gold -= pot.price;
          if (!state.consumables) state.consumables = {};
          state.consumables[pot.id] = (state.consumables[pot.id] || 0) + 1;
          renderAll();
          if (window.BotUI) window.BotUI.renderTabs();
        });
        addAct(`${pot.icon} Comprar 10x ${pot.name} (${pot.price * 10} 💰)`, () => {
          const total = pot.price * 10;
          if (state.gold < total) return;
          state.gold -= total;
          if (!state.consumables) state.consumables = {};
          state.consumables[pot.id] = (state.consumables[pot.id] || 0) + 10;
          renderAll();
          if (window.BotUI) window.BotUI.renderTabs();
        });
      }
      addAct("💰 Vender Itens Comuns", () => {
        el("btn-sell-commons").click();
      });
      addAct("🎒 Abrir Mochila", () => switchPanelTab("inventory"));
    } else if (npc.action === "trainer") {
      addAct("🥊 Treinar Atributos & Habilidades", () => switchPanelTab("character"));
    } else if (npc.action === "athena") {
      addAct("🗺️ Teleporte entre Regiões", () => switchPanelTab("worldmap"));
      addAct("📜 Ver Missões", () => switchPanelTab("quests"));
    } else {
      addAct("📜 Ver Missões & Ranking", () => switchPanelTab("quests"));
    }

    openPanel("npc");
  }

  /** Badges de "algo para gastar/resgatar" + tracker da missão ativa no HUD. */
  function updateHudProgressBadges() {
    // Pontos de Proeira disponíveis → badge no botão [T] Atributos
    const pzBadge = el("top-proeza-badge");
    let pzAvail = 0;
    if (window.ProezaSystem) {
      const pts = window.ProezaSystem.getPoints(state, state.saintId || "pegasus");
      pzAvail = Math.max(0, Math.floor(Number(pts && pts.avail) || 0));
    }
    if (pzBadge) {
      pzBadge.textContent = pzAvail > 99 ? "99+" : String(pzAvail);
      pzBadge.classList.toggle("hidden", pzAvail <= 0);
    }
    const mPzBadge = el("m-proeza-badge");
    if (mPzBadge) {
      mPzBadge.textContent = pzAvail > 99 ? "99+" : String(pzAvail);
      mPzBadge.classList.toggle("hidden", pzAvail <= 0);
    }
    // Missão pronta para resgatar → badge no botão [Q] + tracker
    const questActive = (C.QUESTS && C.QUESTS.length)
      ? (C.QUESTS.find((q) => q.id === state.quests.activeId) || C.QUESTS[0])
      : null;
    const qDone = Boolean(questActive && (state.quests.progress || 0) >= questActive.targetCount);
    const qBadge = el("top-quests-badge");
    if (qBadge) qBadge.classList.toggle("hidden", !qDone);
    const mQBadge = el("m-quests-badge");
    if (mQBadge) mQBadge.classList.toggle("hidden", !qDone);
    const tracker = el("quest-tracker");
    if (tracker && questActive) {
      tracker.classList.remove("hidden");
      tracker.classList.toggle("ready", qDone);
      const tEl = el("qt-title");
      if (tEl) tEl.textContent = questActive.title.replace(/^\d+\.\s*/, "");
      const pct = Math.min(100, ((state.quests.progress || 0) / Math.max(1, questActive.targetCount)) * 100);
      const fillEl = el("qt-fill");
      if (fillEl) fillEl.style.width = pct.toFixed(1) + "%";
      const pEl = el("qt-progress");
      if (pEl) pEl.textContent = `${formatNum(Math.min(state.quests.progress || 0, questActive.targetCount))}/${formatNum(questActive.targetCount)}${questActive.repeatable ? " ↻" : ""}`;
      const sEl = el("qt-status");
      if (sEl) sEl.textContent = qDone ? "✔ Pronta!" : "";
    }
  }

  function updateHudRuntime() {
    if (!state) return;
    if (window.SkillBar && window.SkillBar.update) {
      window.SkillBar.update();
    }
    const p = window.GameEngine.getPlayerRuntime();
    const map = window.GameEngine.getCurrentMap();
    const CM = window.CharacterManager;
    const SS = window.StarSystem;
    const saint = (CM && CM.getCharacterDef(state.saintId)) || C.SAINTS.find((s) => s.id === state.saintId) || C.SAINTS[0];
    const cs = CM ? CM.getCharacterState(state, saint.id) : { stars: state.stars || 1 };
    const starsCount = cs.stars || state.stars || 1;
    const rank = SS ? SS.getRankForStars(starsCount) : { id: "bronze", name: "Bronze", color: "#cd8c52" };
    const prog = CM ? CM.getEffectiveProgress(state) : { level: state.level, xp: state.xp, xpToNext: state.xpToNext };

    const curKey = `${state.saintId}_${prog.level}_${starsCount}`;
    if (curKey !== renderedSkillsCharKey) {
      renderDesktopSkills();
    }

    const themeId = saint.hudTheme || saint.id || "pegasus";
    const panelEl = el("player-status-panel");
    const bottomBarEl = el("desktop-bottom-bar");
    const mobileClusterEl = el("mobile-combat-cluster");
    const saintClasses = ["saint-pegasus", "saint-dragon", "saint-cygnus", "saint-andromeda", "saint-phoenix"];
    const panelStyleKey = `${rank.id}_${themeId}`;
    if (panelEl && panelEl.dataset.hudClassKey !== panelStyleKey) {
      panelEl.dataset.hudClassKey = panelStyleKey;
      panelEl.classList.remove("rank-bronze", "rank-silver", "rank-gold", "rank-divine", ...saintClasses);
      panelEl.classList.add("rank-" + rank.id, "saint-" + themeId);
    }
    if (themeId !== lastHudThemeKey) {
      lastHudThemeKey = themeId;
      [bottomBarEl, mobileClusterEl].forEach((node) => {
        if (!node) return;
        node.classList.remove(...saintClasses);
        node.classList.add("saint-" + themeId);
      });
      const frameImg = el("hud-frame-art");
      if (frameImg) {
        const frameUrl = saint.hudFrameUrl || "assets/ui/hud_frame_blank.png";
        frameImg.src = frameUrl + (frameUrl.includes("?") ? "&" : "?") + "v=20261121f";
      }
      const skillBarImg = el("skill-bar-art");
      if (skillBarImg) {
        const barUrl = saint.skillBarUrl || `assets/ui/skill_bar6_${themeId}.png`;
        skillBarImg.src = barUrl + (barUrl.includes("?") ? "&" : "?") + "v=20261128-bar6";
      }
    }
    const portraitSrc = saint.portraitUrl || saint.spriteUrl;
    const portraitKey = `${saint.id}_${portraitSrc}`;
    if (portraitKey !== lastHudPortraitKey) {
      lastHudPortraitKey = portraitKey;
      drawSpriteThumb(el("hud-portrait-canvas"), portraitSrc, 96);
    }

    const rankDisp = SS && SS.getRankDisplay
      ? SS.getRankDisplay(starsCount)
      : { rank, tierStars: starsCount, label: `${rank.name} ★${starsCount}` };
    el("hud-player-name").textContent = saint.name || state.playerName;
    el("hud-player-meta").textContent = `${saint.constellation || saint.name} • Nv. ${prog.level} • ${rankDisp.label}`;
    const starB = el("hud-star-badge");
    if (starB) {
      starB.textContent = (themeId === "dragon" || themeId === "cygnus" || themeId === "andromeda" || themeId === "phoenix") ? `★${rankDisp.tierStars}` : String(rankDisp.tierStars);
      starB.style.color = rank.color || "#fff6c9";
    }
    el("hud-gold").textContent = formatNum(state.gold);
    el("hud-shards").textContent = formatNum(state.shards);
    if (window.CraftUI && window.CraftUI.updateHudBadge) {
      window.CraftUI.updateHudBadge();
    }
    updateHudProgressBadges();

    const hpCur = Math.max(0, Math.round(p.hp));
    const hpMax = Math.max(1, Math.round(p.maxHp));
    const cosmoCur = Math.max(0, Math.floor(p.cosmo));
    const cosmoMax = Math.max(1, Math.floor(p.maxCosmo));
    const xpCur = Math.max(0, Math.floor(prog.xp));
    const xpMax = Math.max(1, Math.floor(prog.xpToNext));

    const hpPct = Math.max(0, Math.min(100, (hpCur / hpMax) * 100));
    const cPct = Math.max(0, Math.min(100, (cosmoCur / cosmoMax) * 100));
    const xPct = Math.max(0, Math.min(100, (xpCur / xpMax) * 100));

    el("hud-hp-fill").style.width = hpPct + "%";
    el("hud-hp-text").textContent = `${formatNum(hpCur)}/${formatNum(hpMax)}`;
    el("hud-hp-track")?.setAttribute("aria-valuenow", String(hpCur));
    el("hud-hp-track")?.setAttribute("aria-valuemax", String(hpMax));

    el("hud-cosmo-fill").style.width = cPct + "%";
    el("hud-cosmo-text").textContent = `${formatNum(cosmoCur)}/${formatNum(cosmoMax)}`;
    el("hud-cosmo-track")?.setAttribute("aria-valuenow", String(cosmoCur));
    el("hud-cosmo-track")?.setAttribute("aria-valuemax", String(cosmoMax));

    el("hud-xp-fill").style.width = xPct + "%";
    el("hud-xp-text").textContent = `${formatNum(xpCur)}/${formatNum(xpMax)}`;
    el("hud-xp-track")?.setAttribute("aria-valuenow", String(xpCur));
    el("hud-xp-track")?.setAttribute("aria-valuemax", String(xpMax));
    el("hud-xp-track")?.setAttribute("title", `XP: ${xPct.toFixed(1)}% — ${formatNum(xpCur)} de ${formatNum(xpMax)} (Nv. ${prog.level})`);
    const xpBar = el("hud-xp-fill");
    if (xpBar) xpBar.title = el("hud-xp-track").title;

    if (map) {
      const inPz = window.GameEngine.isPlayerInSafeZone ? window.GameEngine.isPlayerInSafeZone() : false;
      el("minimap-region").textContent = inPz ? `🛡️ ${map.name} (PZ)` : map.name;
      el("minimap-coords").textContent = `(${Math.floor(p.x / C.TILE_SIZE)}, ${Math.floor(p.y / C.TILE_SIZE)})`;
    }

    const sel = window.GameEngine.getSelectedMonster();
    const tHud = el("target-hud");
    if (sel) {
      const tHp = Math.max(0, Math.round(sel.hp));
      const tMax = Math.max(1, Math.round(sel.maxHp));
      const tPct = Math.max(0, Math.min(100, (tHp / tMax) * 100));
      tHud.classList.remove("hidden");
      el("target-name").textContent = `${sel.name} • Nv. ${sel.level}`;
      el("target-hp-text").textContent = `${formatNum(tHp)}/${formatNum(tMax)}`;
      el("target-hp-fill").style.width = tPct + "%";
      el("target-hp-track")?.setAttribute("aria-valuenow", String(tHp));
      el("target-hp-track")?.setAttribute("aria-valuemax", String(tMax));
      // Essência do alvo: nome + mecânicas no tooltip
      const tEss = el("target-essence");
      if (tEss) {
        const essKey = `${sel.templateId || sel.id}|${sel.name}`;
        if (tEss.dataset.key !== essKey) {
          tEss.dataset.key = essKey;
          const ME = window.MobEssence;
          const ess = ME && !sel.isTrainer ? ME.resolve(sel) : null;
          if (ess) {
            const lines = ME.describe(ess);
            tEss.textContent = `${ess.icon} Essência: ${ess.name} — ${lines.map((l) => l.label).join(" · ")}`;
            tEss.title = lines.map((l) => `• ${l.label}: ${l.text}`).join("\n");
            tEss.classList.remove("hidden");
          } else {
            tEss.textContent = "";
            tEss.title = "";
            tEss.classList.add("hidden");
          }
        }
      }
      const tIcon = el("target-icon-img");
      if (tIcon) {
        const nextSrc = sel.isBoss ? "assets/ui/icon_skull.png" : "assets/ui/icon_target.png";
        if (tIcon.dataset.srcKey !== nextSrc) {
          tIcon.dataset.srcKey = nextSrc;
          tIcon.src = nextSrc;
        }
      }
    } else {
      tHud.classList.add("hidden");
    }

    const cds = window.GameEngine.getSkillCooldowns();
    const skills = window.GameEngine.getActiveSkills ? window.GameEngine.getActiveSkills() : [];
    const SkSys = window.SkillSystem;
    const groupCd = SkSys && typeof SkSys.getGroupCooldowns === "function" ? SkSys.getGroupCooldowns() : {};
    const heavyExh = groupCd.heavy || 0;
    for (let i = 0; i < skills.length; i++) {
      const sk = skills[i];
      const skSt = SkSys ? SkSys.getSkillState(i, sk, cosmoCur) : {
        rem: cds[i] || 0,
        pct: (cds[i] || 0) > 0 ? Math.min(1, (cds[i] || 0) / Math.max(1, sk.cooldown || 3)) : 0,
        noCosmo: sk.unlocked && cosmoCur < (sk.cost || 0),
        locked: !sk.unlocked
      };
      const rem = skSt.rem;
      const isHeavy = SkSys && typeof SkSys.getSkillType === "function" ? SkSys.getSkillType(i) === "heavy" : false;
      const castState = window.GameEngine.getSkillCastState ? window.GameEngine.getSkillCastState(i) : null;
      const dLabel = el("d-cd-" + i);
      const sweep = el("d-sweep-" + i);
      const dBtn = dLabel ? dLabel.closest(".skill-slot-btn") : null;
      const labelTxt = skSt.locked ? `Nv.${sk.unlockLevel}` : (rem > 0 ? rem.toFixed(1) + "s" : String(sk.cost));
      if (dLabel && dLabel.textContent !== labelTxt) dLabel.textContent = labelTxt;
      if (sweep) sweep.style.setProperty("--cd-pct", (skSt.pct || 0).toFixed(2));
      if (dBtn) {
        dBtn.classList.toggle("on-cooldown", rem > 0);
        dBtn.classList.toggle("no-cosmo", Boolean(skSt.noCosmo));
        dBtn.classList.toggle("locked", Boolean(skSt.locked));
        // escurecimento curto da exaustoa do grupo (heavy)
        dBtn.classList.toggle("on-exhaust", isHeavy && heavyExh > 0);
        // brilho leve durante o cast ativo (preparacao -> impacto -> recuperacao)
        if (castState && (castState.phase === "windup" || castState.phase === "impact" || castState.phase === "recovery")) {
          dBtn.classList.add("casting");
        } else {
          dBtn.classList.remove("casting");
        }
      }
      const mLabel = el("m-cd-" + i);
      if (mLabel) {
        const mBtn = mLabel.parentElement;
        const mTxt = skSt.locked ? `Nv${sk.unlockLevel}` : (rem > 0 ? Math.ceil(rem) + "s" : "");
        if (mLabel.textContent !== mTxt) mLabel.textContent = mTxt;
        if (mBtn) {
          mBtn.classList.toggle("on-cooldown", rem > 0 || skSt.locked);
          mBtn.classList.toggle("on-exhaust", isHeavy && heavyExh > 0);
          mBtn.classList.toggle("no-cosmo", Boolean(skSt.noCosmo));
          if (castState && (castState.phase === "windup" || castState.phase === "impact" || castState.phase === "recovery")) {
            mBtn.classList.add("casting");
          } else {
            mBtn.classList.remove("casting");
          }
        }
      }
    }
    if (window.BotUI) window.BotUI.tickHud();
    if (!el("floating-drawer")?.classList.contains("hidden")) {
      renderDrawerChrome();
    }
  }

  function updatePrompt({ npc, portal, signpost, riftPortal }) {
    const prompt = el("interact-prompt");
    if (riftPortal) {
      prompt.classList.remove("hidden");
      prompt.textContent = "🗼 [F / Toque] Desafiar a Torre do Abismo";
    } else if (npc) {
      prompt.classList.remove("hidden");
      prompt.textContent = `💬 [F / Toque] Conversar com ${npc.name}`;
    } else if (signpost) {
      prompt.classList.remove("hidden");
      prompt.textContent = `🪧 [F / Toque] Ler Placa: ${signpost.title}`;
    } else if (portal) {
      prompt.classList.remove("hidden");
      const targetReq = window.GameEngine.getRegionReqLevel ? window.GameEngine.getRegionReqLevel(portal.targetRegion) : 1;
      const reqLv = Math.max(Number(portal.reqLevel || 1), targetReq);
      const recLv = Number(portal.recommendedLevel || 0);
      const accessLv = window.GameEngine.getAccessLevel ? window.GameEngine.getAccessLevel() : state.level;
      if (accessLv < reqLv) {
        prompt.textContent = `🔒 [Bloqueado] ${portal.label} — Requer Nv.${reqLv}`;
      } else {
        const warnTag = recLv > state.level ? ` ⚠️ (Rec. Nv.${recLv}+)` : "";
        prompt.textContent = `🌀 [F / Entrar] ${portal.label}${warnTag}`;
      }
    } else {
      prompt.classList.add("hidden");
    }
  }

  function renderAll() {
    updateAccountIdentityUi();
    renderDrawerChrome();
    renderCharacterPanel();
    renderEquipment();
    renderInventory();
    renderQuests();
    renderWorldRegions();
    renderDesktopSkills();
    updateHudRuntime();
    if (window.TalentUI) {
      window.TalentUI.refreshBadge();
      if (window.TalentUI.isOpen && window.TalentUI.isOpen()) {
        window.TalentUI.render();
      }
    }

    const assistBtn = el("btn-auto-assist");
    if (assistBtn) {
      assistBtn.classList.toggle("active", state.autoAssist);
      assistBtn.title = `Assistência de Combate [R]: ${state.autoAssist ? "ON" : "OFF"}`;
    }
    el("btn-mobile-auto")?.classList.toggle("active", state.autoAssist);

    const comboOn = Boolean(state.autoCombo);
    const comboBtn = el("btn-auto-combo");
    if (comboBtn) {
      comboBtn.classList.toggle("active", comboOn);
      comboBtn.setAttribute("aria-pressed", comboOn ? "true" : "false");
      comboBtn.title = `Auto-Combo [X]: ${comboOn ? "ON" : "OFF"} — magias + buff no alvo ao alcance; você continua andando livre`;
    }
    const mComboBtn = el("btn-mobile-auto-combo");
    if (mComboBtn) {
      mComboBtn.classList.toggle("active", comboOn);
      mComboBtn.setAttribute("aria-pressed", comboOn ? "true" : "false");
    }
  }

  // Auto-Combo: rotação automática de magias + buff do Cavaleiro sem travar o movimento
  function toggleAutoCombo() {
    state.autoCombo = !state.autoCombo;
    if (window.GameLog) {
      window.GameLog(state.autoCombo
        ? "⚡ Auto-Combo LIGADO: magias e buff disparam sozinhos no alvo ao alcance — ande à vontade."
        : "⚡ Auto-Combo desligado.", "info");
    }
    renderAll();
  }

  // ================= Atalhos editáveis das habilidades (Configurações) =================
  let hotkeyCapture = null;

  function getAccountName() {
    if (window.NetworkSync && window.NetworkSync.getAuthState) {
      const auth = window.NetworkSync.getAuthState();
      if (auth && auth.username) return String(auth.username);
    }
    return state && state.accountName ? String(state.accountName) : "";
  }

  function updateAccountIdentityUi() {
    const acc = getAccountName();
    const label = el("setting-account-name");
    if (label) label.textContent = acc ? acc : "Visitante (sem conta)";
    // Nome do personagem = Cavaleiro em uso (não editável).
    if (state && window.CharacterManager && window.CharacterManager.syncPlayerName) {
      window.CharacterManager.syncPlayerName(state);
    }
    const nameLabel = el("setting-character-name");
    const charName = (state && state.playerName) || "Cavaleiro";
    if (nameLabel && nameLabel.textContent !== charName) nameLabel.textContent = charName;
    const panel = el("player-status-panel");
    if (panel && state) {
      panel.title = `${charName}${acc ? ` — Invocador ${acc}` : ""}`;
    }
  }

  function renderSkillHotkeyEditor() {
    const box = el("skill-hotkeys-editor");
    if (!box) return;
    if (!window.SkillKeybinds) {
      box.innerHTML = '<p class="muted-note">Atalhos editáveis indisponíveis neste carregamento.</p>';
      return;
    }
    const snap = window.SkillKeybinds.getSnapshot();
    box.innerHTML = snap.map((k) => `
      <div class="skill-hotkey-row" data-hotkey-slot="${k.slot}">
        <span class="skh-slot">Habilidade ${k.slot + 1}</span>
        <button type="button" class="skh-key" data-bind-slot="${k.slot}" title="Clique e pressione a nova tecla para a habilidade ${k.slot + 1}">${escapeHtml(k.label)}</button>
        <button type="button" class="mini-btn skh-reset" data-reset-slot="${k.slot}" title="Restaurar atalho padrão (${escapeHtml(window.SkillKeybinds.DEFAULT_CODES[k.slot] ? window.SkillKeybinds.labelFromCode(window.SkillKeybinds.DEFAULT_CODES[k.slot]) : "")})">↺</button>
      </div>
    `).join("");
  }

  function startHotkeyCapture(slot, btn) {
    if (!window.SkillKeybinds || !btn) return;
    if (hotkeyCapture) hotkeyCapture.cleanup();
    const previous = btn.textContent;
    btn.classList.add("is-capturing");
    btn.textContent = "Pressione...";
    const cleanup = (restore = true) => {
      window.removeEventListener("keydown", onKey, true);
      btn.classList.remove("is-capturing");
      if (restore) btn.textContent = window.SkillKeybinds.getLabel(slot);
      hotkeyCapture = null;
    };
    const onKey = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") {
        cleanup();
        return;
      }
      const code = window.SkillKeybinds.codeFromEvent(ev);
      if (!code) return;
      const res = window.SkillKeybinds.setCode(slot, code);
      if (!res.ok) {
        btn.textContent = "Tecla em uso";
        setTimeout(() => {
          btn.classList.remove("is-capturing");
          btn.textContent = previous;
        }, 900);
        cleanup(false);
        return;
      }
      cleanup();
    };
    hotkeyCapture = { cleanup };
    window.addEventListener("keydown", onKey, true);
  }

  function setupHotkeyEditor() {
    renderSkillHotkeyEditor();
    if (!window.SkillKeybinds) return;
    window.SkillKeybinds.onChange(() => {
      renderSkillHotkeyEditor();
      if (state) renderDesktopSkills();
    });
    el("btn-reset-hotkeys")?.addEventListener("click", () => window.SkillKeybinds.resetKeys());
    const editor = el("skill-hotkeys-editor");
    editor?.addEventListener("click", (e) => {
      const resetBtn = e.target.closest ? e.target.closest("[data-reset-slot]") : null;
      if (resetBtn) {
        window.SkillKeybinds.resetSlot(Number(resetBtn.dataset.resetSlot));
        return;
      }
      const bindBtn = e.target.closest ? e.target.closest("[data-bind-slot]") : null;
      if (bindBtn) startHotkeyCapture(Number(bindBtn.dataset.bindSlot), bindBtn);
    });
  }

  // ===== Versão publicada / atualizações =====
  function shortBuild(v) {
    if (!v) return "?";
    const str = String(v);
    return str.length > 10 ? str.slice(0, 7) : str;
  }

  function describeVersionStatus() {
    const client = (window.SSConfig && window.SSConfig.GAME_VERSION) || "dev";
    if (!window.VersionSync) return `cliente ${client} • servidor ?`;
    const st = window.VersionSync.getStatus();
    if (st.reloading) return `atualizando — cliente ${client} → servidor ${shortBuild(st.serverVersion)}`;
    if (st.unsupported) return `cliente ${client} • servidor sem /api/version (publique a build atual)`;
    if (st.offline) return `cliente ${client} • servidor offline (reconectando...)`;
    const server = st.serverVersion ? shortBuild(st.serverVersion) : "?";
    const same = st.serverVersion && st.version && st.serverVersion === st.version;
    return `cliente ${client} • servidor ${server}${same ? " ✓" : ""}`;
  }

  function refreshVersionInfo() {
    const label = el("setting-version-info");
    if (!label) return;
    label.textContent = describeVersionStatus();
    const st = window.VersionSync && window.VersionSync.getStatus ? window.VersionSync.getStatus() : null;
    if (st) {
      label.title = `API: ${st.api}\nVersão no boot: ${st.version || "?"}\nServidor agora: ${st.serverVersion || "?"}\nÚltima verificação: ${st.lastSeenAt ? new Date(st.lastSeenAt).toLocaleTimeString() : "-"}${st.lastError ? `\nÚltimo erro: ${st.lastError}` : ""}`;
    }
  }

  function setupVersionSettings() {
    refreshVersionInfo();
    setInterval(refreshVersionInfo, 5000);
    const btn = el("btn-check-updates");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      if (!window.VersionSync) {
        btn.textContent = "⚠️ Atualização indisponível";
        return;
      }
      const original = btn.textContent;
     btn.textContent = "🔄 Verificando...";
      const res = await window.VersionSync.checkNow();
      refreshVersionInfo();
      if (res.result === "update" || res.result === "reloading") {
        btn.textContent = "⬇️ Atualização encontrada";
      } else if (res.result === "current") {
        btn.textContent = "✓ Já está atualizado";
      } else if (res.result === "unsupported") {
        btn.textContent = "⚠️ Servidor antigo (sem /api/version)";
      } else {
        btn.textContent = "⚠️ Servidor indisponível";
      }
      setTimeout(() => { btn.textContent = original; refreshVersionInfo(); }, 3500);
    });
  }

  function setupIdentitySettings() {
    // O nome do personagem não é mais editável: acompanha o Cavaleiro em uso.
    updateAccountIdentityUi();
  }

  function setupVirtualJoystick() {
    const zone = el("virtual-joystick");
    const knob = el("joystick-knob");
    if (!zone || !knob) return;
    let pointerId = null;
    const maxR = 38;

    const updateStick = (clientX, clientY) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      window.GameEngine.setJoystick(true, dx / maxR, dy / maxR);
    };

    zone.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      pointerId = e.pointerId;
      zone.setPointerCapture(pointerId);
      updateStick(e.clientX, e.clientY);
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId === pointerId) updateStick(e.clientX, e.clientY);
    });
    const endStick = (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      knob.style.transform = "translate(0px, 0px)";
      window.GameEngine.setJoystick(false, 0, 0);
    };
    zone.addEventListener("pointerup", endStick);
    zone.addEventListener("pointercancel", endStick);
  }

  let activeRankCategory = "level";
  const RANK_CAT_LABELS = {
    level: "Level",
    cosmo: "Fluxo Cósmico",
    attackSpeed: "Fôlego de Aço",
    melee: "Pressão Ofensiva",
    shielding: "Guarda Ativa",
    dodge: "Contra-ataque"
  };

  // Nível exibido: maior entre a progressão compartilhada (state.level) e o
  // personagem ativo, para nunca mostrar nível velho no ranking/presença.
  function displayLevel(src) {
    if (!src) return 1;
    const sid = src.saintId || (state && state.saintId) || "pegasus";
    const entry = src.characters && src.characters[sid] ? src.characters[sid] : null;
    return Math.max(1, Math.floor(Number(src.level) || 0), Math.floor(Number(entry && entry.level) || 0));
  }

  async function refreshMmoPanel() {
    if (!state) return;
    const { players, leaderboard, myRank } = await window.NetworkSync.fetchMmoChannel(state, activeRankCategory);
    // O mundo compartilhado (WorldSync) é a fonte das posições reais dos jogadores.
    // Só usamos a lista de presença como fallback quando ele ainda não está ativo.
    if (!(window.WorldSync && window.WorldSync.isActive())) {
      window.GameEngine.setPeerPlayers(players);
    }
    const cntEl = el("mmo-online-count");
    if (cntEl) cntEl.textContent = String(players.length);
    const plEl = el("mmo-players-list");
    if (plEl) {
      plEl.innerHTML = players
        .map((p) => `<li>🛡️ <b>${escapeHtml(p.name)}</b>${p.account ? ` <span class="mmo-account">${escapeHtml(p.account)}</span>` : ""} • Nv.${Math.max(1, Math.floor(Number(p.level) || 1))}</li>`)
        .join("");
    }
    const colLbl = el("mmo-rank-col-label");
    if (colLbl) colLbl.textContent = RANK_CAT_LABELS[activeRankCategory] || "Pontuação";
    const myBanner = el("mmo-my-rank-banner");
    if (myBanner) {
      if (myRank) {
        myBanner.classList.remove("hidden");
        myBanner.innerHTML = `Sua posição em <b>${escapeHtml(RANK_CAT_LABELS[activeRankCategory])}</b>: <b>#${myRank.rank}</b> (${formatNum(myRank.value)})`;
      } else {
        myBanner.classList.add("hidden");
      }
    }
    const lbBody = el("mmo-leaderboard-body");
    if (lbBody) {
      const list = leaderboard && leaderboard.length
        ? leaderboard.slice(0, 20)
        : [{ name: state.playerName || "Seiya", level: displayLevel(state), value: displayLevel(state), prestige: Math.max(0, Math.floor(Number(state.awakening && state.awakening.level) || 0)) }];
      lbBody.innerHTML = list.map((p, idx) => {
        const cleanName = String(p.name || "");
        const myAccount = getAccountName();
        const isMe = cleanName.toLowerCase() === (state.playerName || "").toLowerCase()
          || cleanName.includes("(Você)")
          || (Boolean(p.account) && Boolean(myAccount) && String(p.account).toLowerCase() === myAccount.toLowerCase());
        const val = p.value !== undefined ? p.value : (p.level || 1);
        // Nunca exibe nível vazio: usa o nível da linha, o valor da categoria Level ou 1.
        const lvl = Math.max(1, Math.floor(Number(p.level || (activeRankCategory === "level" ? val : 1)) || 1));
        // Prestígio (renascimentos) exibido junto do nível: Nv.100(2)
        const prestigeTag = Math.max(0, Math.floor(Number(p.prestige) || 0)) > 0 ? `(${Math.floor(Number(p.prestige))})` : "";
        const accTag = p.account ? ` <span class="rank-account">${escapeHtml(p.account)}</span>` : "";
        return `<tr class="${isMe ? "is-player" : ""}"><td>#${p.rank || (idx + 1)}</td><td>${escapeHtml(cleanName)}${accTag}</td><td class="rank-level">Nv.${lvl}${prestigeTag}</td><td><b>${formatNum(val)}</b></td></tr>`;
      }).join("");
    }
  }

  let activeChatChannel = "general";
  let dockedChatOpen = true;
  const chatCache = { general: [], help: [], trade: [] };
  const combatLogs = [
    { text: "Sistema: Bem-vindo ao Santuário de Atena!", kind: "info", ts: Date.now() }
  ];

  function fmtTime(ts) {
    const d = new Date(ts || Date.now());
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  }

  function renderDockedChat() {
    const box = el("docked-chat-messages");
    const form = el("docked-chat-form");
    const inp = el("docked-chat-input");
    if (!box) return;

    if (form) form.classList.toggle("hidden", activeChatChannel === "log");
    if (inp) {
      const ph = activeChatChannel === "help" ? "Perguntar no canal Help..." :
                 activeChatChannel === "trade" ? "Anunciar item ou troca..." :
                 "Mensagem no canal Padrão...";
      inp.placeholder = ph;
    }

    if (activeChatChannel === "log") {
      box.innerHTML = combatLogs.slice(-40).map((item) =>
        `<div class="dchat-line dchat-log-${item.kind || "info"}"><span class="dchat-ts">[${fmtTime(item.ts)}]</span>${escapeHtml(item.text)}</div>`
      ).join("");
    } else {
      const list = chatCache[activeChatChannel] || [];
      box.innerHTML = list.slice(-30).map((m) =>
        `<div class="dchat-line"><span class="dchat-ts">[${fmtTime(m.ts)}]</span><b class="dchat-ch-${activeChatChannel}">${escapeHtml(m.name)}:</b> ${escapeHtml(m.text)}</div>`
      ).join("");
    }
    box.scrollTop = box.scrollHeight;
  }

  function addChatLog(text, kind = "info") {
    combatLogs.push({ text, kind, ts: Date.now() });
    if (combatLogs.length > 80) combatLogs.shift();
    if (activeChatChannel === "log") renderDockedChat();
  }

  function toggleDockedChat(force, focusInput = false) {
    dockedChatOpen = typeof force === "boolean" ? force : !dockedChatOpen;
    const panel = el("docked-chat-panel");
    const badge = el("docked-chat-badge");
    if (panel) panel.classList.toggle("hidden", !dockedChatOpen);
    if (dockedChatOpen && badge) badge.classList.add("hidden");
    el("m-chat-badge")?.classList.toggle("hidden", dockedChatOpen);
    if (dockedChatOpen) {
      renderDockedChat();
      if (focusInput && activeChatChannel !== "log") {
        setTimeout(() => el("docked-chat-input")?.focus(), 20);
      }
    }
  }

  async function switchChatChannel(ch) {
    activeChatChannel = ["general", "help", "trade", "log"].includes(ch) ? ch : "general";
    document.querySelectorAll("[data-chat-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.chatTab === activeChatChannel);
    });
    if (activeChatChannel !== "log") {
      const res = await window.NetworkSync.fetchChat(activeChatChannel);
      if (res && res.messages) chatCache[activeChatChannel] = res.messages;
    }
    renderDockedChat();
  }

  function appendChatMessages(msgs, channel = "general") {
    chatCache[channel] = msgs || [];
    if (channel === activeChatChannel) renderDockedChat();
    const log = el("mmo-chat-log");
    if (log && channel === "general") {
      log.innerHTML = (msgs || []).slice(-20).map((m) => `<div><b style="color:var(--gold)">${escapeHtml(m.name)}:</b> ${escapeHtml(m.text)}</div>`).join("");
      log.scrollTop = log.scrollHeight;
    }
  }

  function updateAccountModal() {
    const auth = window.NetworkSync.getAuthState();
    const isLogged = Boolean(auth.token);
    el("account-logged-out").classList.toggle("hidden", isLogged);
    el("account-logged-in").classList.toggle("hidden", !isLogged);
    if (isLogged) {
      state.accountName = auth.username;
      updateAccountIdentityUi();
      el("account-user-display").textContent = auth.username;
      el("account-last-sync").textContent = auth.lastCloudSync || "Agora";
    }
    el("auth-backend-url").value = auth.backendUrl;
  }

  function bindEvents() {
    tooltipEl = el("game-tooltip");
    setupVirtualJoystick();

    document.querySelectorAll("[data-panel-tab]").forEach((b) => {
      b.addEventListener("click", () => switchPanelTab(b.dataset.panelTab));
    });
    document.querySelectorAll("[data-open-panel]").forEach((b) => {
      b.addEventListener("click", () => {
        const drawer = el("floating-drawer");
        const isOpen = !drawer.classList.contains("hidden");
        const activeBtn = document.querySelector(`[data-panel-tab="${b.dataset.openPanel}"].active`);
        if (isOpen && activeBtn) closePanel();
        else openPanel(b.dataset.openPanel);
      });
    });
    el("btn-close-drawer").addEventListener("click", closePanel);

    el("interact-prompt")?.addEventListener("click", () => window.GameEngine.interactNearby());
    el("btn-manual-strike")?.addEventListener("click", () => window.GameEngine.performBasicAttack());
    el("btn-mobile-attack")?.addEventListener("click", () => window.GameEngine.performBasicAttack());
    el("btn-auto-assist")?.addEventListener("click", () => { state.autoAssist = !state.autoAssist; renderAll(); });
    el("btn-auto-combo")?.addEventListener("click", () => toggleAutoCombo());

    // ---- Menu "Mais" do mobile (menu expandido compacto) ----
    const moreBtn = el("m-btn-more");
    const moreMenu = el("mobile-more-menu");
    function setMobileMoreMenu(open) {
      if (!moreMenu || !moreBtn) return;
      moreMenu.classList.toggle("hidden", !open);
      moreBtn.classList.toggle("active", open);
      moreBtn.setAttribute("aria-expanded", open ? "true" : "false");
    }
    el("m-btn-more")?.addEventListener("click", (e) => {
      e.stopPropagation();
      setMobileMoreMenu(moreMenu?.classList.contains("hidden"));
    });
    document.addEventListener("pointerdown", (e) => {
      if (!moreMenu || moreMenu.classList.contains("hidden")) return;
      if (!moreMenu.contains(e.target) && !moreBtn?.contains(e.target)) setMobileMoreMenu(false);
    });
    el("m-btn-autoloot")?.addEventListener("click", () => { setMobileMoreMenu(false); window.AutoLootUI?.toggleWindow?.(); });
    el("m-btn-settings")?.addEventListener("click", () => { setMobileMoreMenu(false); el("modal-settings")?.classList.remove("hidden"); });
    el("m-btn-account")?.addEventListener("click", () => { setMobileMoreMenu(false); updateAccountModal(); el("modal-account")?.classList.remove("hidden"); });

    // ---- Sistemas meta (Despertar, Atlas, Campanha, Armadura) no mobile ----
    // O menu superior é ocultado no layout mobile, então os acessos ficam aqui no "Mais".
    const openMeta = (key) => {
      setMobileMoreMenu(false);
      if (window.MetaUI && typeof window.MetaUI.toggleWindow === "function") window.MetaUI.toggleWindow(key);
    };
    el("m-btn-awakening")?.addEventListener("click", () => openMeta("awakening"));
    el("m-btn-atlas")?.addEventListener("click", () => openMeta("atlas"));
    el("m-btn-campaign")?.addEventListener("click", () => openMeta("campaign"));
    el("m-btn-armor")?.addEventListener("click", () => openMeta("armor"));
    el("m-btn-chat")?.addEventListener("click", () => { setMobileMoreMenu(false); toggleDockedChat(); });

    // No mobile o chat inicia recolhido (não cobre o joystick) e fecha ao trocar para o layout mobile
    if (window.ResponsiveAdapter) {
      let lastChatLayoutMode = null;
      window.ResponsiveAdapter.onChange((infoM) => {
        if (lastChatLayoutMode !== infoM.mode) {
          lastChatLayoutMode = infoM.mode;
          if (infoM.mode === "mobile" && dockedChatOpen) toggleDockedChat(false);
        }
      });
    }

    el("btn-mobile-auto")?.addEventListener("click", () => { state.autoAssist = !state.autoAssist; renderAll(); });
    el("btn-mobile-auto-combo")?.addEventListener("click", () => toggleAutoCombo());

    document.querySelectorAll(".touch-skill-btn").forEach((b) => {
      b.addEventListener("click", () => window.GameEngine.triggerSkill(Number(b.dataset.skill)));
    });
    el("btn-mobile-skill-page")?.addEventListener("click", () => {
      const skills = window.GameEngine.getActiveSkills ? window.GameEngine.getActiveSkills() : [];
      const perPage = mobileSkillsPerPage();
      const pageCount = Math.max(1, Math.ceil((skills.length || perPage) / perPage));
      mobileSkillPage = (mobileSkillPage + 1) % pageCount;
      renderMobileSkillCluster(skills);
      updateHudRuntime();
    });

    el("btn-zoom-in").addEventListener("click", () => window.GameEngine.adjustZoom(1.15));
    el("btn-zoom-out").addEventListener("click", () => window.GameEngine.adjustZoom(0.87));
    el("btn-minimap-mode")?.addEventListener("click", () => window.GameEngine.toggleMinimapZoom());
    el("minimap-canvas")?.addEventListener("click", () => window.GameEngine.toggleMinimapZoom());

    el("btn-sell-commons").addEventListener("click", () => {
      const sellable = (state.inventory || []).filter((it) => it && it.rarity === "common" && !it.locked && !it.autoSellProtected);
      if (sellable.length === 0) {
        if (UI) {
          UI.openConfirmModal({
            title: "Vender Itens Comuns",
            bodyHtml: `<p style="font-size:12px;color:#d6e4ff;">Não há itens comuns desprotegidos para vender no momento.</p>`,
            confirmLabel: "Entendi",
            cancelLabel: "Fechar"
          });
        }
        return;
      }
      const counts = {};
      let totalGold = 0;
      for (const it of sellable) {
        const p = getItemSellPrice(it);
        totalGold += p;
        if (!counts[it.name]) counts[it.name] = { qty: 0, gold: 0 };
        counts[it.name].qty += 1;
        counts[it.name].gold += p;
      }
      const rowsHtml = Object.entries(counts)
        .map(([name, info]) => `<div class="ds-confirm-list-row"><span>${escapeHtml(name)} x${info.qty}</span><b style="color:#ffd54f">+${formatNum(info.gold)} 💰</b></div>`)
        .join("");

      const runSell = () => {
        let soldCount = 0;
        let earned = 0;
        if (window.GameEngine.sellItemsByFilter) {
          const res = window.GameEngine.sellItemsByFilter((it) => it.rarity === "common" && !it.locked && !it.autoSellProtected);
          soldCount = res?.soldCount || sellable.length;
          earned = res?.earned || totalGold;
        } else {
          state.inventory = state.inventory.filter((it) => {
            if (it && it.rarity === "common" && !it.locked && !it.autoSellProtected) {
              earned += getItemSellPrice(it);
              soldCount++;
              return false;
            }
            return true;
          });
          state.gold += earned;
        }
        lastInvSig = "";
        if (window.GameLog) window.GameLog(`Vendeu ${soldCount} item(ns) comum(ns) por +${formatNum(earned)} ouro.`, "loot");
        renderAll();
      };

      if (UI) {
        UI.openConfirmModal({
          title: `Vender ${sellable.length} Item(ns) Comum(ns)`,
          bodyHtml: `
            <p style="font-size:12px;color:#d6e4ff;margin:0 0 6px;">Itens protegidos (🔒) não serão vendidos.</p>
            <div class="ds-confirm-list">${rowsHtml}</div>
            <div style="font-size:12.5px;text-align:right;color:#ffd54f;">Total estimado: <b>+${formatNum(totalGold)} 💰</b></div>
          `,
          confirmLabel: `Vender Tudo (+${formatNum(totalGold)} 💰)`,
          danger: true,
          onConfirm: runSell
        });
      } else {
        runSell();
      }
    });

    // ---- MERCADO: vender sobras + regras de auto-venda ----
    let marketTab = "sell";
    function marketEntries() {
      const fragCfg = window.FragmentSystem && window.FragmentSystem.getConfig ? window.FragmentSystem.getConfig() : null;
      const fragNames = {};
      if (fragCfg && Array.isArray(fragCfg.sources)) {
        for (const s of fragCfg.sources) fragNames[s.fragmentId] = s.fragmentName;
      }
      const entries = [];
      for (const [id, qty] of Object.entries(state.materials || {})) {
        if (!qty) continue;
        const def = window.CraftManager && window.CraftManager.getMaterialById ? window.CraftManager.getMaterialById(id) : null;
        entries.push({ kind: "material", id, qty, name: def ? def.name : id, tierIndex: def ? Number(def.tierIndex) || 1 : 1, protected: Boolean(def && def.autoSellProtected) });
      }
      for (const [id, qty] of Object.entries(state.fragments || {})) {
        if (!qty) continue;
        entries.push({ kind: "fragment", id, qty, name: fragNames[id] || id, tierIndex: null, protected: false });
      }
      for (const [id, qty] of Object.entries(state.consumables || {})) {
        if (!qty) continue;
        const def = (C.CONSUMABLES || []).find((c) => c.id === id);
        entries.push({ kind: "consumable", id, qty, name: def ? def.name : id, tierIndex: null, protected: false });
      }
      return entries;
    }
    function renderMarket() {
      const list = el("market-list");
      if (!list) return;
      const engine = window.GameEngine || {};
      el("market-gold").textContent = formatNum(Math.floor(Number(state.gold) || 0));
      const entries = marketEntries();
      const unitPrice = (e) => (engine.resolveStackPrice ? engine.resolveStackPrice(e.kind, e.id, 1).unit : 8);
      if (marketTab === "auto") {
        el("market-hint").hidden = true;
        el("market-auto-hint").hidden = false;
        const rules = engine.getAutoSellRules ? engine.getAutoSellRules() : {};
        list.innerHTML = entries.length === 0
          ? `<p class="market-hint">Nenhum item rastreado ainda — colete algo e volte para definir a regra.</p>`
          : entries.map((e) => {
            const key = `${e.kind}:${e.id}`;
            const on = Boolean(rules[key]);
            return `<label class="market-row market-auto-row">
              <input type="checkbox" data-market-auto="${escapeHtml(key)}" ${on ? "checked" : ""} />
              <span class="market-item-name">${escapeHtml(e.name)}</span>
              <span class="market-item-meta">x${formatNum(e.qty)} · ${unitPrice(e)}💰/un</span>
            </label>`;
          }).join("");
        return;
      }
      el("market-hint").hidden = false;
      el("market-auto-hint").hidden = true;
      list.innerHTML = entries.length === 0
        ? `<p class="market-hint">Nada para vender agora — materiais, fragmentos e consumíveis aparecem aqui.</p>`
        : entries.map((e) => {
          const unit = unitPrice(e);
          const warn = e.protected ? ` <span title="Material usado em craft — venda manual é explícita">⚠</span>` : "";
          return `<div class="market-row">
            <span class="market-item-name">${escapeHtml(e.name)}${warn}</span>
            <span class="market-item-meta">x${formatNum(e.qty)} · ${unit}💰/un</span>
            <input class="market-qty" type="number" min="1" max="${e.qty}" value="${e.qty}" data-market-qty="${escapeHtml(e.kind)}:${escapeHtml(e.id)}" />
            <button class="mini-btn market-sell-btn" data-market-sell="${escapeHtml(e.kind)}:${escapeHtml(e.id)}">Vender +${formatNum(unit * e.qty)}</button>
          </div>`;
        }).join("");
    }
    el("btn-market")?.addEventListener("click", () => {
      marketTab = "sell";
      document.querySelectorAll("[data-market-tab]").forEach((b) => b.classList.toggle("active", b.dataset.marketTab === "sell"));
      renderMarket();
      el("modal-market")?.classList.remove("hidden");
    });
    el("modal-market")?.addEventListener("click", (e) => {
      const tabBtn = e.target.closest("[data-market-tab]");
      if (tabBtn) {
        marketTab = tabBtn.dataset.marketTab;
        document.querySelectorAll("[data-market-tab]").forEach((b) => b.classList.toggle("active", b === tabBtn));
        renderMarket();
        return;
      }
      const autoCk = e.target.closest("[data-market-auto]");
      if (autoCk) {
        const idx = autoCk.dataset.marketAuto.indexOf(":");
        const kind = autoCk.dataset.marketAuto.slice(0, idx);
        const id = autoCk.dataset.marketAuto.slice(idx + 1);
        if (window.GameEngine && window.GameEngine.setAutoSellRule) window.GameEngine.setAutoSellRule(kind, id, autoCk.checked);
        return;
      }
      const sellBtn = e.target.closest("[data-market-sell]");
      if (sellBtn) {
        const key = sellBtn.dataset.marketSell;
        const idx = key.indexOf(":");
        const kind = key.slice(0, idx);
        const id = key.slice(idx + 1);
        const qtyEl = el("modal-market").querySelector(`input[data-market-qty="${key}"]`);
        const res = window.GameEngine && window.GameEngine.sellStack ? window.GameEngine.sellStack(kind, id, Number(qtyEl ? qtyEl.value : 0)) : { ok: false };
        if (res.ok && window.GameLog) window.GameLog(`Mercado: +${formatNum(res.gold)} ouro (${res.sold} unidade(s)).`, "loot");
        renderMarket();
      }
    });

    // Modais e Auth
    el("btn-account-modal")?.addEventListener("click", () => { updateAccountModal(); el("modal-account").classList.remove("hidden"); });
    el("btn-top-account")?.addEventListener("click", () => { updateAccountModal(); el("modal-account").classList.remove("hidden"); });
    el("btn-settings-modal")?.addEventListener("click", () => el("modal-settings").classList.remove("hidden"));
    el("btn-top-settings")?.addEventListener("click", () => el("modal-settings").classList.remove("hidden"));
    el("btn-top-bot")?.addEventListener("click", () => { if (window.BotUI) window.BotUI.toggleWindow(); });
    el("btn-hotbar-pot-hp")?.addEventListener("click", () => window.GameEngine.useBestPotion("hp"));
    el("btn-hotbar-pot-cosmo")?.addEventListener("click", () => window.GameEngine.useBestPotion("cosmo"));
    el("btn-hud-char-buff")?.addEventListener("click", () => window.GameEngine.triggerCharacterBuff && window.GameEngine.triggerCharacterBuff());
    el("btn-hotbar-knight-frame")?.addEventListener("click", () => openPanel("character"));
    document.querySelectorAll("[data-close-modal]").forEach((b) => b.addEventListener("click", () => el(b.dataset.closeModal).classList.add("hidden")));
    el("btn-sync-now")?.addEventListener("click", () => window.NetworkSync.saveProgress(state, false));

    el("auth-tab-login").addEventListener("click", () => { authMode = "login"; el("auth-tab-login").classList.add("active"); el("auth-tab-register").classList.remove("active"); });
    el("auth-tab-register").addEventListener("click", () => { authMode = "register"; el("auth-tab-register").classList.add("active"); el("auth-tab-login").classList.remove("active"); });
    el("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const user = el("auth-username").value.trim();
      const pass = el("auth-password").value;
      const url = el("auth-backend-url").value.trim();
      el("auth-feedback").textContent = "Conectando...";
      try {
        await window.NetworkSync.loginOrRegister(authMode, user, pass, url);
        // Não enviar o estado da sessão anterior à conta recém-autenticada.
        // Reabrir o jogo para carregar primeiro o salvamento dessa conta.
        if (window.SSAuthGate) window.SSAuthGate.setSessionCookie();
        el("auth-feedback").textContent = "Conta conectada. Carregando progresso...";
        window.location.reload();
      } catch (err) {
        el("auth-feedback").textContent = "Erro: " + err.message;
      }
    });

    el("btn-force-cloud-save").addEventListener("click", async () => { await window.NetworkSync.saveProgress(state, false); updateAccountModal(); });
    el("btn-force-cloud-load").addEventListener("click", async () => {
      try {
        const res = await window.NetworkSync.loadCloudSave();
        if (res && res.saveData) {
          if (!window.NetworkSync.backupLocal(state)) {
            el("auth-feedback").textContent = "Não foi possível preservar a cópia local. Exporte seu save antes de recuperar.";
            return;
          }
          const cloudState = Object.assign(C.createInitialState(), res.saveData, { accountName: window.NetworkSync.getAuthState().username });
          for (const key of Object.keys(state)) delete state[key];
          Object.assign(state, cloudState);
          window.NetworkSync.saveLocal(state);
          window.GameEngine.loadRegion(state.regionId, undefined, undefined, { preservePos: true });
          renderAll();
          el("modal-account").classList.add("hidden");
        } else el("auth-feedback").textContent = "Não há salvamento na nuvem para esta conta.";
      } catch (err) {
        el("auth-feedback").textContent = "Não foi possível carregar a nuvem: " + err.message;
      }
    });
    el("btn-logout").addEventListener("click", async () => {
      const btn = el("btn-logout");
      if (btn) { btn.disabled = true; btn.textContent = "Saindo..."; }
      // Salva o progresso e sai do mundo ANTES de encerrar a sessão; depois
      // volta para a tela de login (não existe continuar como convidado).
      const withTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(r, ms))]);
      try {
        await withTimeout(window.NetworkSync.saveProgress(state, true), 3500);
        if (window.WorldSync && window.WorldSync.leave) await withTimeout(window.WorldSync.leave(), 1500);
      } finally {
        window.NetworkSync.endSession();
      }
    });
    el("change-password-form")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fb = el("cp-feedback");
      const cur = el("cp-current").value;
      const nxt = el("cp-new").value;
      if (fb) { fb.textContent = "Trocando..."; fb.className = "auth-feedback"; }
      try {
        await window.NetworkSync.changePassword(cur, nxt);
        el("cp-current").value = "";
        el("cp-new").value = "";
        if (fb) { fb.textContent = "Senha trocada. Outras sessões foram encerradas."; fb.className = "auth-feedback ok"; }
      } catch (err) {
        if (fb) { fb.textContent = (err && err.message) || "Não foi possível trocar a senha."; fb.className = "auth-feedback error"; }
      }
    });
    el("btn-export-json").addEventListener("click", () => window.NetworkSync.exportJson(state));
    el("btn-export-backup")?.addEventListener("click", () => {
      const backup = window.NetworkSync.loadBackup();
      if (backup) window.NetworkSync.exportJson(backup);
      else el("auth-feedback").textContent = "Nenhuma cópia local anterior encontrada neste navegador.";
    });
    el("input-import-json").addEventListener("change", (e) => {
      const file = e.target.files[0]; if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          Object.assign(state, JSON.parse(r.result));
          window.GameEngine.loadRegion(state.regionId, undefined, undefined, { preservePos: true });
          renderAll();
          el("modal-account").classList.add("hidden");
        } catch (_) {}
      };
      r.readAsText(file);
    });

    el("setting-quality").addEventListener("change", (e) => window.GameEngine.setQualityMode(e.target.value));
    el("setting-postprocess").addEventListener("change", (e) => window.GameEngine.setPostProcessing(e.target.checked));
    const fpsModeSel = el("setting-fps-mode");
    if (fpsModeSel) {
      let savedFpsMode = "vsync";
      try { savedFpsMode = localStorage.getItem("ss_fps_mode") || "vsync"; } catch (_) {}
      fpsModeSel.value = savedFpsMode;
      fpsModeSel.addEventListener("change", (e) => {
        const mode = e.target.value === "vsync" ? "vsync" : "uncapped";
        try { localStorage.setItem("ss_fps_mode", mode); } catch (_) {}
        if (window.setGameFpsMode) window.setGameFpsMode(mode);
      });
    }
    el("setting-layout-override").addEventListener("change", (e) => window.ResponsiveAdapter.setOverride(e.target.value));

    // Restaurar e ligar controles da Mochila (filtros, busca, ordenação, organizar)
    document.querySelectorAll("[data-inv-filter]").forEach((b) => {
      b.classList.toggle("active", b.dataset.invFilter === invFilter);
      b.addEventListener("click", () => {
        invFilter = b.dataset.invFilter || "all";
        if (UI) UI.savePrefs({ invFilter });
        document.querySelectorAll("[data-inv-filter]").forEach((x) => x.classList.toggle("active", x === b));
        lastInvSig = "";
        renderInventory();
      });
    });
    el("inv-search-input")?.addEventListener("input", (e) => {
      invSearch = e.target.value || "";
      lastInvSig = "";
      renderInventory();
    });
    const sortSel = el("inv-sort-select");
    if (sortSel) {
      sortSel.value = invSort;
      sortSel.addEventListener("change", (e) => {
        invSort = e.target.value || "recent";
        if (UI) UI.savePrefs({ invSort });
        lastInvSig = "";
        renderInventory();
      });
    }
    el("btn-inv-organize")?.addEventListener("click", () => {
      const rarityOrder = { gold: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
      state.inventory.sort((a, b) => {
        const rd = (rarityOrder[b?.rarity] || 0) - (rarityOrder[a?.rarity] || 0);
        if (rd !== 0) return rd;
        const ld = (b?.level || 1) - (a?.level || 1);
        if (ld !== 0) return ld;
        return String(a?.slot || "").localeCompare(String(b?.slot || ""));
      });
      invSort = "recent";
      if (sortSel) sortSel.value = "recent";
      lastInvSig = "";
      window.NetworkSync.saveLocal(state);
      renderInventory();
    });

    // Sub-abas de Missões (História / Diárias / Semanais)
    document.querySelectorAll("[data-quest-subtab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.questSubtab === questSubtab);
      b.addEventListener("click", () => {
        questSubtab = b.dataset.questSubtab || "story";
        if (UI) UI.savePrefs({ questSubtab });
        document.querySelectorAll("[data-quest-subtab]").forEach((x) => x.classList.toggle("active", x === b));
        renderQuests();
      });
    });

    // Seção colapsável externa de Treino na aba Personagens
    const trainSec = document.querySelector('[data-char-section="training"]');
    if (trainSec) {
      trainSec.classList.toggle("collapsed", Boolean(collapsedSections.training));
      const arr = trainSec.querySelector(".sec-arrow");
      if (arr) arr.textContent = collapsedSections.training ? "▸" : "▾";
      trainSec.querySelector('[data-toggle-section="training"]')?.addEventListener("click", () => {
        collapsedSections.training = !collapsedSections.training;
        if (UI) UI.savePrefs({ collapsedSections });
        trainSec.classList.toggle("collapsed", collapsedSections.training);
        if (arr) arr.textContent = collapsedSections.training ? "▸" : "▾";
      });
    }

    el("btn-docked-chat-toggle")?.addEventListener("click", () => toggleDockedChat());
    el("btn-docked-chat-min")?.addEventListener("click", () => toggleDockedChat(false));
    document.querySelectorAll("[data-chat-tab]").forEach((b) => {
      b.addEventListener("click", () => switchChatChannel(b.dataset.chatTab));
    });
    el("docked-chat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const inp = el("docked-chat-input");
      const msg = inp ? inp.value.trim() : "";
      if (!msg) return;
      if (msg.toLowerCase() === "/debug") {
        inp.value = "";
        if (window.GameEngine && window.GameEngine.toggleCombatDebug) {
          window.GameEngine.toggleCombatDebug();
          switchChatChannel("log");
        }
        return;
      }
      if (activeChatChannel === "log") return;
      inp.value = "";
      const res = await window.NetworkSync.sendChat(state.playerName, msg, activeChatChannel);
      if (res && res.messages) appendChatMessages(res.messages, activeChatChannel);
    });

    el("mmo-rank-tabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rank-cat]");
      if (!btn) return;
      activeRankCategory = btn.dataset.rankCat || "level";
      document.querySelectorAll("#mmo-rank-tabs [data-rank-cat]").forEach((b) => b.classList.toggle("active", b === btn));
      refreshMmoPanel();
    });

    el("mmo-chat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const inp = el("mmo-chat-input");
      const msg = inp.value.trim();
      if (!msg) return;
      inp.value = "";
      const res = await window.NetworkSync.sendChat(state.playerName, msg, "general");
      if (res && res.messages) appendChatMessages(res.messages, "general");
    });

    el("btn-open-tutorial-review")?.addEventListener("click", () => {
      el("modal-settings")?.classList.add("hidden");
      if (window.TutorialUI) window.TutorialUI.open(state, false);
    });

    // Atalhos Desktop de painéis e navegação interna por abas
    window.addEventListener("keydown", (e) => {
      if (window.TutorialUI && window.TutorialUI.isActive && window.TutorialUI.isActive()) {
        if (e.code === "Escape") e.preventDefault();
        return;
      }
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
        if (e.code === "Escape") document.activeElement.blur();
        return;
      }
      const drawer = el("floating-drawer");
      const drawerOpen = drawer && !drawer.classList.contains("hidden");
      const k = e.key.toLowerCase();

      if (e.code === "Escape") {
        if (document.querySelector(".ds-modal-backdrop")) { UI?.closeConfirmModal(); return; }
        if (document.querySelector(".ds-context-menu")) { UI?.closeContextMenu(); return; }
        const openModal = document.querySelector(".modal-backdrop:not(.hidden)");
        if (openModal) { openModal.classList.add("hidden"); return; }
        if (drawerOpen) { closePanel(); return; }
      }

      if (drawerOpen && e.key === "Tab") {
        const tabs = Array.from(document.querySelectorAll(".drawer-tabs [data-panel-tab]")).filter((b) => !b.classList.contains("hidden"));
        const curIdx = Math.max(0, tabs.findIndex((b) => b.classList.contains("active")));
        const step = e.shiftKey ? -1 : 1;
        const nextTab = tabs[(curIdx + step + tabs.length) % tabs.length];
        if (nextTab) {
          e.preventDefault();
          switchPanelTab(nextTab.dataset.panelTab);
        }
        return;
      }

      // Atalhos alternam (mesma tecla abre e fecha — ex.: I abre e fecha a mochila)
      if (k === "c") togglePanelHotkey("character");
      else if (k === "e" || k === "i") togglePanelHotkey("inventory");
      else if (k === "q") togglePanelHotkey("quests");
      else if (k === "m") togglePanelHotkey("worldmap");
      else if (k === "t") window.ProezaWindowUI?.toggle?.();
      else if (e.code === "Enter") toggleDockedChat(true, true);
      else if (k === "r") { state.autoAssist = !state.autoAssist; renderAll(); }
      else if (k === "x" && !e.ctrlKey && !e.metaKey && !e.altKey && !(window.SkillKeybinds && window.SkillKeybinds.resolve(e) >= 0)) toggleAutoCombo();
    });
  }

  function formatOfflineDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const remS = s % 60;
    if (h > 0) return `${h}h ${m}min`;
    if (m > 0) return `${m} min${remS > 0 ? ` ${remS}s` : ""}`;
    return `${remS}s`;
  }

  function showOfflineModal(report) {
    if (!report) return;
    const durTxt = formatOfflineDuration(report.elapsedSeconds);
    const srcTxt = report.source === "server" ? "Servidor" : "Simulação Local";
    const whereTxt = report.mapName ? ` em ${report.mapName}` : "";
    el("offline-summary-text").textContent = report.mode === "trainer"
      ? `Tempo ausente: ${durTxt} (${srcTxt}) — Treino contínuo nos Trainers${whereTxt}.`
      : `Tempo ausente: ${durTxt} (${srcTxt}) — Caça contínua${whereTxt}${report.kills ? ` (${formatNum(report.kills)} monstros derrotados)` : ""}.`;

    const itemsHtml = [];
    if (report.xpEarned > 0) {
      let lvTag = "";
      if (report.levelsGained > 0) {
        lvTag = ` <span style="color:#ffd54f;">(⬆️ Nv. ${report.startLevel} → Nv. ${report.endLevel})</span>`;
      }
      itemsHtml.push(`<li>⭐ Experiência: <b>+${formatNum(report.xpEarned)} XP</b>${lvTag}</li>`);
    }
    if (report.talentPointsGained > 0) {
      itemsHtml.push(`<li>✦ Talentos: <b style="color:#72e6ff;">+${report.talentPointsGained} Ponto(s) de Talento [N]</b></li>`);
    }
    if (report.goldEarned > 0) {
      itemsHtml.push(`<li><img src="assets/ui/icon_gold.png" alt="" style="width:15px;height:15px;vertical-align:-2px;"> Ouro: <b>+${formatNum(report.goldEarned)}</b></li>`);
    }
    if (report.shardsEarned > 0) {
      itemsHtml.push(`<li>💠 Fragmentos Cósmicos: <b>+${formatNum(report.shardsEarned)}</b></li>`);
    }
    if (report.fragmentsEarned && typeof report.fragmentsEarned === "object") {
      const fragEntries = Object.values(report.fragmentsEarned);
      if (fragEntries.length > 0) {
        const fragTxt = fragEntries.map((f) => `+${f.qty}x ${escapeHtml(f.name)}`).join(", ");
        itemsHtml.push(`<li>★ Fragmentos de Cavaleiro: <b style="color:#ffd54f;">${fragTxt}</b></li>`);
      }
    }
    if (report.materialsEarned && typeof report.materialsEarned === "object") {
      const matEntries = Object.values(report.materialsEarned);
      if (matEntries.length > 0) {
        const totalMats = matEntries.reduce((acc, m) => acc + Number(m.qty || 0), 0);
        const topMats = matEntries.slice(0, 4).map((m) => `+${m.qty}x ${escapeHtml(m.name)}`).join(", ");
        itemsHtml.push(`<li>⚒ Materiais de Forja (${formatNum(totalMats)}): <b>${topMats}${matEntries.length > 4 ? "..." : ""}</b></li>`);
      }
    }
    if (report.consumablesEarned && typeof report.consumablesEarned === "object") {
      const potEntries = Object.values(report.consumablesEarned);
      if (potEntries.length > 0) {
        const totalPots = potEntries.reduce((acc, p) => acc + Number(p.qty || 0), 0);
        itemsHtml.push(`<li>🧪 Poções coletadas: <b>+${formatNum(totalPots)}</b></li>`);
      }
    }
    if (Array.isArray(report.skillUps) && report.skillUps.length > 0) {
      const skTxt = report.skillUps.map((s) => `${escapeHtml(s.skillName)} Nv.${s.oldLevel}→${s.newLevel}`).join(", ");
      itemsHtml.push(`<li>📊 Skills Evoluídas: <b style="color:#81c784;">${skTxt}</b></li>`);
    }
    if (itemsHtml.length === 0) {
      itemsHtml.push(`<li>✨ Progresso de habilidades avançado continuamente durante a ausência.</li>`);
    }

    el("offline-rewards-list").innerHTML = itemsHtml.join("");

    // Se veio de código legado que ainda não aplicou no state, aplica aqui; se alreadyApplied=true, apenas sincroniza HP/Cosmo e HUD!
    if (!report.alreadyApplied) {
      state.gold += Number(report.goldEarned || 0);
      if (window.GameEngine.applyXpGain) window.GameEngine.applyXpGain(Number(report.xpEarned || 0));
      else state.xp += Number(report.xpEarned || 0);
      state.shards += Number(report.shardsEarned || 0);
    } else if (window.GameEngine && window.GameEngine.getComputedStats && window.GameEngine.getPlayerRuntime) {
      const st = window.GameEngine.getComputedStats();
      const rt = window.GameEngine.getPlayerRuntime();
      if (st && rt) {
        rt.maxHp = st.maxHp;
        rt.maxCosmo = st.maxCosmo;
        if (report.levelsGained > 0) {
          rt.hp = st.maxHp;
          rt.cosmo = st.maxCosmo;
        }
      }
    }

    renderAll();
    el("modal-offline").classList.remove("hidden");
  }

  function init(initialState) {
    state = initialState;
    window.GameLog = addChatLog;
    bindEvents();
    setupHotkeyEditor();
    setupIdentitySettings();
    setupVersionSettings();
    renderAll();
    refreshMmoPanel();
    const isMobile = window.ResponsiveAdapter && window.ResponsiveAdapter.getInfo().mode === "mobile";
    toggleDockedChat(!isMobile);
    Promise.all([
      window.NetworkSync.fetchChat("general"),
      window.NetworkSync.fetchChat("help"),
      window.NetworkSync.fetchChat("trade")
    ]).then(([g, h, t]) => {
      if (g?.messages) chatCache.general = g.messages;
      if (h?.messages) chatCache.help = h.messages;
      if (t?.messages) chatCache.trade = t.messages;
      appendChatMessages(chatCache.general, "general");
    });
    setInterval(() => {
      refreshMmoPanel();
      if (activeChatChannel !== "log") {
        window.NetworkSync.fetchChat(activeChatChannel).then((r) => {
          if (r && r.messages) appendChatMessages(r.messages, activeChatChannel);
        });
      }
    }, 8000);
  }

  return { init, renderAll, updateHudRuntime, updatePrompt, openNpcDialog, openPanel, showOfflineModal, addChatLog, toggleDockedChat };
})();
