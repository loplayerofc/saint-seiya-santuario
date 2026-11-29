window.TalentUI = (function () {
  "use strict";

  let state = null;
  let isOpen = false;
  let activeCharId = null;
  let draftByChar = {};
  let busy = false;
  let feedbackTimer = null;

  const DEFAULT_PATH_EMBLEMS = [
    "assets/ui/talents/emblem_star.png",
    "assets/ui/talents/emblem_wings.png",
    "assets/ui/talents/emblem_sun.png"
  ];

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  }

  function highlightDescNumbers(safeEscapedHtml) {
    return safeEscapedHtml.replace(/([+-]?\d+(?:[.,]\d+)?%|\+\d+\b)/g, "<span class=\"talent-desc-num\">$1</span>");
  }

  function formatGold(n) {
    return Math.floor(Number(n) || 0).toLocaleString("pt-BR");
  }

  function formatCompactGold(n) {
    const val = Math.floor(Number(n) || 0);
    if (val >= 1000000000) return `${(val / 1000000000).toFixed(val % 1000000000 === 0 ? 0 : 2).replace(".", ",")}B`;
    if (val >= 1000000) return `${(val / 1000000).toFixed(val % 1000000 === 0 ? 0 : 2).replace(".", ",")}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 0)}K`;
    return String(val);
  }

  function buildSkillNamesMap(chDef) {
    const map = {};
    if (chDef && Array.isArray(chDef.skills)) {
      for (const sk of chDef.skills) {
        if (sk && sk.id && sk.name) map[sk.id] = sk.name;
      }
    }
    return map;
  }

  function getDraft(charId) {
    const id = String(charId || (state && state.saintId) || "pegasus");
    if (!draftByChar[id]) draftByChar[id] = {};
    return draftByChar[id];
  }

  function clearDraft(charId) {
    const id = String(charId || activeCharId || (state && state.saintId) || "pegasus");
    draftByChar[id] = {};
  }

  function countDraftEntries(draft) {
    if (!draft) return 0;
    return Object.values(draft).reduce((s, v) => s + Math.max(0, Math.floor(Number(v || 0))), 0);
  }

  function mergeEffectiveRanks(charId, draft) {
    const TS = window.TalentSystem;
    const entry = TS ? TS.ensureCharacterTalentState(state, charId) : { ranks: {} };
    const merged = Object.assign({}, entry.ranks || {});
    if (draft && typeof draft === "object") {
      for (const [nid, addRaw] of Object.entries(draft)) {
        const add = Math.max(0, Math.floor(Number(addRaw || 0)));
        if (add > 0) merged[nid] = Math.max(0, Number(merged[nid] || 0)) + add;
      }
    }
    return merged;
  }

  function showFeedback(msg, tone = "info") {
    const box = el("talent-feedback-banner");
    if (!box) return;
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    if (!msg) {
      box.classList.add("hidden");
      box.textContent = "";
      return;
    }
    box.textContent = msg;
    box.className = "talent-feedback-banner" + (tone === "error" ? " is-error" : (tone === "success" ? " is-success" : ""));
    feedbackTimer = setTimeout(() => {
      box.classList.add("hidden");
    }, 4200);
  }

  function showTooltip(html, clientX, clientY) {
    const tip = el("game-tooltip");
    if (!tip) return;
    tip.innerHTML = html;
    tip.style.maxWidth = "330px";
    tip.classList.remove("hidden");
    const rect = tip.getBoundingClientRect();
    let nx = clientX + 16;
    let ny = clientY + 14;
    if (nx + rect.width > window.innerWidth - 10) nx = Math.max(10, clientX - rect.width - 14);
    if (ny + rect.height > window.innerHeight - 10) ny = Math.max(10, clientY - rect.height - 12);
    tip.style.left = `${Math.round(nx)}px`;
    tip.style.top = `${Math.round(ny)}px`;
  }

  function hideTooltip() {
    const tip = el("game-tooltip");
    if (tip) {
      tip.classList.add("hidden");
      tip.style.maxWidth = "";
    }
  }

  function stateLabelInfo(snap) {
    if (snap.isMaxed && snap.pendingAdd === 0) return { cls: "st-unlocked", text: "★ Máximo", color: "#ffd54f" };
    if (snap.visualState === "unlocked") return { cls: "st-unlocked", text: "Ativo", color: "#ffd54f" };
    if (snap.visualState === "available") return { cls: "st-available", text: "Disponível", color: "#4fc3f7" };
    return { cls: "st-locked", text: "Bloqueado", color: "#cfd8dc" };
  }

  function buildNodeTooltipHtml(snap, tree) {
    const TS = window.TalentSystem;
    const node = snap.node;
    const stInfo = stateLabelInfo(snap);
    const curDesc = snap.currentRank > 0
      ? TS.formatNodeDescription(node, snap.currentRank)
      : null;
    const nextDesc = !snap.isMaxed
      ? TS.formatNodeDescription(node, snap.currentRank + 1)
      : null;

    let html = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">`;
    html += `<b style="color:#ffd54f;font-size:13px;">${escapeHtml(node.name)}</b>`;
    html += `<span style="font-size:11px;font-weight:800;color:${stInfo.color};">${stInfo.text}</span>`;
    html += `</div>`;

    html += `<div style="font-size:11px;color:#9fb7e4;margin-bottom:6px;">`;
    html += `${escapeHtml(snap.path.name)} • <b>Nível ${node.tier}</b>${snap.isCapstone ? ` <b style="color:#ffd54f;">(Talento Final)</b>` : ""}`;
    html += ` • Rank: <b>${snap.currentRank}/${snap.maxRanks}</b>`;
    if (snap.pendingAdd > 0) {
      html += ` <span style="color:#4fc3f7;">(+${snap.pendingAdd} pendente)</span>`;
    }
    html += `</div>`;

    if (curDesc) {
      html += `<div style="margin-bottom:6px;padding:5px 7px;border-radius:6px;background:rgba(46,125,50,0.18);border:1px solid rgba(102,187,106,0.35);">`;
      html += `<div style="font-size:10.5px;color:#81c784;font-weight:800;">Efeito Atual (Rank ${snap.currentRank}):</div>`;
      html += `<div style="font-size:11.5px;line-height:1.35;">${escapeHtml(curDesc)}</div>`;
      html += `</div>`;
    }

    if (nextDesc) {
      html += `<div style="margin-bottom:6px;padding:5px 7px;border-radius:6px;background:rgba(25,52,98,0.32);border:1px solid rgba(130,195,255,0.28);">`;
      html += `<div style="font-size:10.5px;color:#4fc3f7;font-weight:800;">${snap.currentRank === 0 ? "Efeito (Rank 1):" : `Próximo Rank (${snap.currentRank + 1}/${snap.maxRanks}):`}</div>`;
      html += `<div style="font-size:11.5px;line-height:1.35;">${escapeHtml(nextDesc)}</div>`;
      html += `</div>`;
    }

    if (!snap.isMaxed) {
      const costOk = snap.canAddRank;
      html += `<div style="font-size:11.5px;margin-top:4px;">`;
      html += `Custo próx. rank: <b>1 Ponto</b> + <b style="color:${costOk ? "#81c784" : "#ff8a80"};">${formatGold(snap.nextRankGoldCost)} Ouro</b>`;
      html += `</div>`;
    }

    if (!snap.prereqMet && snap.prereqReason) {
      html += `<div style="font-size:11px;color:#ff8a80;margin-top:4px;">🔒 ${escapeHtml(snap.prereqReason)}</div>`;
    } else if (!snap.isMaxed && snap.blockReason && !snap.canAddRank) {
      html += `<div style="font-size:11px;color:#ffb74d;margin-top:4px;">⚠️ ${escapeHtml(snap.blockReason)}</div>`;
    } else if (snap.canAddRank) {
      html += `<div style="font-size:10.5px;color:#81c784;margin-top:5px;">✦ Clique ou [+] para alocar • Clique direito ou [−] para remover</div>`;
    } else if (snap.pendingAdd > 0) {
      html += `<div style="font-size:10.5px;color:#4fc3f7;margin-top:5px;">↺ Clique direito ou [−] para desfazer rank pendente</div>`;
    }

    return html;
  }

  function renderIconStyle(tree, node, isCapstone) {
    const icon = node.icon || {};
    if (icon.url) {
      return `background-image:url('${escapeHtml(icon.url)}');background-size:cover;background-position:center;`;
    }
    const sheetUrl = icon.sheet || tree.iconSheet;
    if (sheetUrl && typeof icon.sheetCol === "number" && typeof icon.sheetRow === "number") {
      const cols = Math.max(1, Number(tree.iconGrid?.cols || 5));
      const rows = Math.max(1, Number(tree.iconGrid?.rows || 3));
      const dispSize = isCapstone ? 48 : 44;
      const bgW = cols * dispSize;
      const bgH = rows * dispSize;
      const posX = -icon.sheetCol * dispSize;
      const posY = -icon.sheetRow * dispSize;
      return `background-image:url('${escapeHtml(sheetUrl)}');background-size:${bgW}px ${bgH}px;background-position:${posX}px ${posY}px;`;
    }
    return "";
  }

  function getCrestUrlForTier(tier, isCapstone) {
    if (isCapstone || tier >= 5) return "assets/ui/talents/crest_tier_5.png";
    const clamped = Math.max(1, Math.min(4, Math.floor(Number(tier || 1))));
    return `assets/ui/talents/crest_tier_${clamped}.png`;
  }

  function syncRuntimeAfterTalentChange() {
    if (window.GameEngine && window.GameEngine.getComputedStats && window.GameEngine.getPlayerRuntime) {
      const st = window.GameEngine.getComputedStats();
      const rt = window.GameEngine.getPlayerRuntime();
      if (rt && st) {
        rt.maxHp = st.maxHp;
        rt.maxCosmo = st.maxCosmo;
      }
    }
    if (window.GameUI && window.GameUI.renderAll) window.GameUI.renderAll();
    if (window.SkillsWindowUI && window.SkillsWindowUI.render) window.SkillsWindowUI.render();
    refreshBadge();
  }

  function refreshBadge() {
    const badge = el("top-talents-badge");
    const mBadge = el("m-talents-badge");
    if (!state || !window.TalentSystem) return;
    const summary = window.TalentSystem.getCharacterPointsSummary(state, state.saintId);
    const pts = Math.max(0, Number(summary.availablePoints || 0));
    if (badge) {
      badge.textContent = String(pts);
      badge.classList.toggle("hidden", pts <= 0);
    }
    if (mBadge) {
      mBadge.textContent = pts > 0 ? `(${pts})` : "";
    }
  }

  function closeResetConfirm() {
    const ov = el("talent-confirm-overlay");
    if (ov) {
      ov.classList.add("hidden");
      ov.innerHTML = "";
    }
  }

  function openResetConfirm() {
    if (!state || !window.TalentSystem) return;
    const charId = activeCharId || state.saintId;
    const summary = window.TalentSystem.getCharacterPointsSummary(state, charId);
    const chDef = window.CharacterManager ? window.CharacterManager.getCharacterDef(charId) : { fullName: charId, name: charId };
    const ov = el("talent-confirm-overlay");
    if (!ov) return;

    const haveGold = Math.max(0, Math.floor(Number(state.gold || 0)));
    const cost = summary.resetCostGold;
    const canAfford = summary.spentPoints > 0 && haveGold >= cost;

    ov.innerHTML = `
      <div class="talent-confirm-box">
        <h4>↺ Resetar Árvore de ${escapeHtml(chDef?.name || charId)}</h4>
        <p>Todos os <b>${summary.spentPoints} ponto(s)</b> alocados nesta árvore voltarão para você redistribuir livremente.</p>
        <p>
          Custo do Reset (#${(summary.resetCount || 0) + 1}): <b style="color:#ffd54f;">${formatGold(cost)} Ouro</b><br/>
          Seu Ouro atual: <b style="color:${canAfford ? "#81c784" : "#ff8a80"};">${formatGold(haveGold)} Ouro</b>
        </p>
        <p style="font-size:11px;opacity:0.82;">Nota: o ouro investido anteriormente nos nós não é reembolsado, e o próximo reset deste Cavaleiro terá custo maior.</p>
        <div class="talent-confirm-actions">
          <button type="button" id="btn-talent-reset-cancel" class="talent-clear-btn">Cancelar</button>
          <button type="button" id="btn-talent-reset-exec" class="talent-reset-btn" ${!canAfford || busy ? "disabled" : ""}>
            Confirmar Reset (${formatCompactGold(cost)} Ouro)
          </button>
        </div>
      </div>
    `;
    ov.classList.remove("hidden");
    el("btn-talent-reset-cancel")?.addEventListener("click", closeResetConfirm);
    el("btn-talent-reset-exec")?.addEventListener("click", executeResetTree);
  }

  async function executeResetTree() {
    if (busy || !state || !window.TalentSystem) return;
    const charId = activeCharId || state.saintId;
    busy = true;
    try {
      let result = null;
      if (window.NetworkSync && window.NetworkSync.resetTalentsRemote) {
        try {
          const remote = await window.NetworkSync.resetTalentsRemote(charId);
          if (remote && remote.ok) {
            state.gold = remote.remainingGold;
            if (!state.talentsByChar) state.talentsByChar = {};
            state.talentsByChar[charId] = remote.talentState;
            window.NetworkSync.saveLocal(state);
            result = remote;
          }
        } catch (err) {
          if (err && err.message && !/Failed to fetch|NetworkError|offline/i.test(err.message)) {
            showFeedback(err.message, "error");
            closeResetConfirm();
            render();
            return;
          }
        }
      }
      if (!result) {
        result = window.TalentSystem.resetCharacterTree(state, charId);
        if (!result.ok) {
          showFeedback(result.error, "error");
          closeResetConfirm();
          render();
          return;
        }
        if (window.NetworkSync) window.NetworkSync.saveProgress(state, true);
      }
      clearDraft(charId);
      closeResetConfirm();
      syncRuntimeAfterTalentChange();
      showFeedback(`↺ Talentos resetados! +${result.refundedPoints} ponto(s) livres (-${formatGold(result.goldSpent)} Ouro).`, "success");
      if (window.GameLog) {
        window.GameLog(`↺ Árvore de Talentos resetada (+${result.refundedPoints} pts livres, -${formatGold(result.goldSpent)} Ouro).`, "info");
      }
      render();
    } finally {
      busy = false;
    }
  }

  async function executeConfirmDraft() {
    if (busy || !state || !window.TalentSystem) return;
    const charId = activeCharId || state.saintId;
    const draft = getDraft(charId);
    const check = window.TalentSystem.validateAndPriceDraft(state, charId, draft);
    if (!check.ok) {
      showFeedback(check.error, "error");
      render();
      return;
    }

    busy = true;
    render();
    try {
      let committed = null;
      if (window.NetworkSync && window.NetworkSync.confirmTalentsRemote) {
        try {
          const remote = await window.NetworkSync.confirmTalentsRemote(charId, draft);
          if (remote && remote.ok) {
            state.gold = remote.remainingGold;
            if (!state.talentsByChar) state.talentsByChar = {};
            state.talentsByChar[charId] = remote.talentState;
            window.NetworkSync.saveLocal(state);
            committed = remote;
          }
        } catch (err) {
          if (err && err.message && !/Failed to fetch|NetworkError|offline/i.test(err.message)) {
            showFeedback(err.message, "error");
            return;
          }
        }
      }
      if (!committed) {
        committed = window.TalentSystem.confirmAllocations(state, charId, draft);
        if (!committed.ok) {
          showFeedback(committed.error, "error");
          return;
        }
        if (window.NetworkSync) window.NetworkSync.saveProgress(state, true);
      }

      clearDraft(charId);
      syncRuntimeAfterTalentChange();
      showFeedback(`✦ Talentos confirmados! ${committed.pointsSpentNow} pt(s) aplicados (-${formatGold(committed.goldSpentNow)} Ouro).`, "success");
      if (window.GameLog) {
        window.GameLog(`✦ Talentos confirmados: +${committed.pointsSpentNow} rank(s) por ${formatGold(committed.goldSpentNow)} Ouro!`, "loot");
      }
    } finally {
      busy = false;
      render();
    }
  }

  function handleNodeClick(nodeId) {
    if (busy || !state || !window.TalentSystem) return;
    const charId = activeCharId || state.saintId;
    const draft = getDraft(charId);
    const snap = window.TalentSystem.getNodeSnapshot(state, charId, nodeId, draft);
    if (!snap) return;

    if (!snap.canAddRank) {
      showFeedback(snap.blockReason || "Não é possível alocar neste talento agora.", "error");
      return;
    }
    draft[nodeId] = Math.max(0, Math.floor(Number(draft[nodeId] || 0))) + 1;
    render();
  }

  function handleNodeRemoveDraft(nodeId) {
    if (busy || !state || !window.TalentSystem) return;
    const charId = activeCharId || state.saintId;
    const draft = getDraft(charId);
    if (!draft[nodeId]) return;
    const check = window.TalentSystem.canRemoveDraftRank(state, charId, nodeId, draft);
    if (!check.ok) {
      showFeedback(check.reason, "error");
      return;
    }
    draftByChar[charId] = check.nextDraft;
    render();
  }

  function renderActiveBonusesBar(charId, draft, pendingCount, skillNamesMap) {
    const bar = el("talent-active-bonuses-bar");
    if (!bar || !window.TalentSystem) return;
    const TS = window.TalentSystem;
    const effRanks = mergeEffectiveRanks(charId, draft);
    const bonuses = TS.computeTalentBonuses(state, charId, effRanks);
    const items = typeof TS.summarizeActiveBonuses === "function"
      ? TS.summarizeActiveBonuses(bonuses, skillNamesMap)
      : [];

    if (!items.length) {
      bar.innerHTML = `
        <span class="talent-bonuses-title">✦ Bônus da Árvore:</span>
        <span class="talent-bonuses-empty">Nenhum talento ativo ainda — clique em qualquer nó disponível ou no botão <b>[+]</b> para ver os efeitos da sua build.</span>
      `;
      return;
    }

    const label = pendingCount > 0
      ? `<span class="talent-bonuses-title is-preview">✦ Prévia da Build (${bonuses.spentPoints} pts c/ +${pendingCount} pendente):</span>`
      : `<span class="talent-bonuses-title">✦ Bônus Ativos (${bonuses.spentPoints} pts):</span>`;

    const chipsHtml = items.map((it) => (
      `<span class="talent-summary-chip kind-${escapeHtml(it.kind || "stat")}">${escapeHtml(it.text)}</span>`
    )).join("");

    bar.innerHTML = `${label}<div class="talent-bonuses-list">${chipsHtml}</div>`;
  }

  function buildNodeInlineDescHtml(snap, skillNamesMap) {
    const TS = window.TalentSystem;
    const node = snap.node;
    const shownRank = snap.currentRank > 0 ? snap.currentRank : 1;
    const mainDesc = TS.formatNodeDescription(node, shownRank);

    let subHintHtml = "";
    if (snap.currentRank === 0 && snap.maxRanks > 1) {
      const maxChips = typeof TS.describeNodeEffects === "function"
        ? TS.describeNodeEffects(node, snap.maxRanks, skillNamesMap)
        : [];
      if (maxChips.length > 0) {
        subHintHtml = `<span class="talent-node-next-hint">No Rank máx. (${snap.maxRanks}/${snap.maxRanks}): <b>${escapeHtml(maxChips.map((c) => c.text).join(" • "))}</b></span>`;
      }
    } else if (snap.currentRank > 0 && !snap.isMaxed) {
      const nextChips = typeof TS.describeNodeEffects === "function"
        ? TS.describeNodeEffects(node, snap.currentRank + 1, skillNamesMap)
        : [];
      if (nextChips.length > 0) {
        subHintHtml = `<span class="talent-node-next-hint">Próx. Rank (${snap.currentRank + 1}/${snap.maxRanks}): <b>${escapeHtml(nextChips.map((c) => c.text).join(" • "))}</b></span>`;
      }
    }

    return `
      <div class="talent-node-desc-box">
        <p class="talent-node-desc">${highlightDescNumbers(escapeHtml(mainDesc))}</p>
        ${subHintHtml}
      </div>
    `;
  }

  function render() {
    if (!isOpen || !state || !window.TalentSystem) return;
    activeCharId = state.saintId || "pegasus";

    const TS = window.TalentSystem;
    const CM = window.CharacterManager;
    const chDef = CM ? CM.getCharacterDef(activeCharId) : { id: activeCharId, name: activeCharId, fullName: activeCharId };
    const skillNamesMap = buildSkillNamesMap(chDef);
    const summary = TS.getCharacterPointsSummary(state, activeCharId);
    const tree = TS.getTree(activeCharId);
    const draft = getDraft(activeCharId);
    const pendingCount = countDraftEntries(draft);
    const draftCheck = pendingCount > 0 ? TS.validateAndPriceDraft(state, activeCharId, draft) : null;
    const pendingGold = draftCheck && draftCheck.ok ? draftCheck.totalGoldCost : 0;
    const haveGold = Math.max(0, Math.floor(Number(state.gold || 0)));

    // Header & Hero Bar
    const titleEl = el("talent-modal-title");
    if (titleEl) titleEl.textContent = `✦ Árvore de Talentos — ${chDef?.fullName || chDef?.name || activeCharId}`;

    const goldEl = el("talent-head-gold");
    if (goldEl) goldEl.textContent = formatGold(haveGold);

    const ptsEl = el("talent-head-pts");
    if (ptsEl) {
      const remPts = Math.max(0, summary.availablePoints - pendingCount);
      ptsEl.textContent = `${remPts} disp. (${summary.spentPoints}/${summary.totalPoints})`;
    }

    const portraitEl = el("talent-hero-portrait");
    if (portraitEl && chDef?.portraitUrl) {
      portraitEl.src = chDef.portraitUrl;
    }

    const heroNameEl = el("talent-hero-name");
    if (heroNameEl) {
      heroNameEl.textContent = `${chDef?.fullName || chDef?.name || activeCharId} • Nv. ${summary.level}`;
    }

    const heroSubEl = el("talent-hero-sub");
    if (heroSubEl) {
      const nextTxt = summary.nextPointLevel
        ? `Próximo ponto no Nv. ${summary.nextPointLevel} (faltam ${summary.levelsToNextPoint} nv.)`
        : "Todos os marcos de nível conquistados (Nv. 600)";
      heroSubEl.textContent = `${chDef?.role || "Cavaleiro de Atena"} • ${nextTxt}`;
    }

    const ruleChipEl = el("talent-rule-chip");
    if (ruleChipEl) {
      const lvRule = TS.getConfig()?.pointsRule?.levelsPerPoint || 20;
      ruleChipEl.innerHTML = `Ganha <b>+1 Ponto</b> a cada <b>${lvRule} Níveis</b> • Nível 5 exige caminho completo`;
    }

    renderActiveBonusesBar(activeCharId, draft, pendingCount, skillNamesMap);

    const viewport = el("talent-paths-viewport");
    if (!viewport) return;

    if (!tree || !Array.isArray(tree.paths) || tree.paths.length === 0) {
      viewport.innerHTML = `
        <div class="talent-empty-tree">
          <h4>🌌 Constelação de ${escapeHtml(chDef?.name || activeCharId)} em Preparação</h4>
          <p>Árvore de Atributos global e compartilhada: <code>data/talents/attributes.json</code> define os 3 caminhos (Combate, Sobrevivência, Misticismo). Seus pontos são ancorados por Cavaleiro em <code>state.talentsByChar</code>.</p>
          <p style="margin-top:8px;color:#ffd54f;">Pontos acumulados de ${escapeHtml(chDef?.name || activeCharId)}: <b>${summary.totalPoints}</b></p>
        </div>
      `;
    } else {
      const colsHtml = tree.paths.map((pathDef, pathIdx) => {
        let pathSpent = 0;
        let pathMax = 0;
        const snaps = pathDef.nodes.map((n) => {
          const sn = TS.getNodeSnapshot(state, activeCharId, n.id, draft);
          pathSpent += sn.currentRank;
          pathMax += sn.maxRanks;
          return sn;
        });

        const pctFill = pathMax > 0 ? Math.min(100, Math.round((pathSpent / pathMax) * 100)) : 0;
        const emblemUrl = pathDef.emblem || DEFAULT_PATH_EMBLEMS[pathIdx % DEFAULT_PATH_EMBLEMS.length];

        const nodesHtml = snaps.map((snap, idx) => {
          const node = snap.node;
          const stInfo = stateLabelInfo(snap);
          const stepClasses = [
            "talent-tier-step",
            `state-${snap.visualState}`,
            snap.isMaxed ? "is-maxed" : "",
            snap.isCapstone ? "is-capstone" : "",
            snap.pendingAdd > 0 ? "has-pending" : "",
            snap.canAddRank ? "can-add" : ""
          ].filter(Boolean).join(" ");

          const rowClasses = [
            "talent-node-row",
            `state-${snap.visualState}`,
            snap.isMaxed ? "is-maxed" : "",
            snap.isCapstone ? "is-capstone" : "",
            snap.pendingAdd > 0 ? "has-pending" : "",
            snap.canAddRank ? "can-add" : ""
          ].filter(Boolean).join(" ");

          // Segmentos da espinha vertical ligando centro-a-centro os medalhões
          let topSpineHtml = "";
          if (idx > 0) {
            const topState = snap.currentRank > 0
              ? "state-unlocked"
              : (snap.prereqMet ? "state-available" : "state-locked");
            topSpineHtml = `<div class="talent-spine-line is-top ${topState}" aria-hidden="true"></div>`;
          }

          let bottomSpineHtml = "";
          if (idx < snaps.length - 1) {
            const nextSnap = snaps[idx + 1];
            const botState = nextSnap.currentRank > 0
              ? "state-unlocked"
              : (nextSnap.prereqMet ? "state-available" : "state-locked");
            bottomSpineHtml = `<div class="talent-spine-line is-bottom ${botState}" aria-hidden="true"></div>`;
          }

          const iconStyle = renderIconStyle(tree, node, snap.isCapstone);
          const fallbackEmoji = !iconStyle ? escapeHtml(node.icon?.fallback || "✦") : "";
          const crestUrl = getCrestUrlForTier(node.tier, snap.isCapstone);

          const perRankChips = typeof TS.describeNodeEffects === "function"
            ? TS.describeNodeEffects(node, 1, skillNamesMap)
            : [];
          const chipsHtml = perRankChips.length > 0
            ? `<div class="talent-effect-chips">${perRankChips.map((c) => (
                `<span class="talent-eff-chip kind-${escapeHtml(c.kind)}">${escapeHtml(c.text)}${snap.maxRanks > 1 ? "/rk" : ""}</span>`
              )).join("")}</div>`
            : "";

          const costHtml = snap.isMaxed
            ? `<span class="talent-gold-tag">✦ Rank Máximo</span>`
            : `<span class="talent-gold-tag ${haveGold - pendingGold < snap.nextRankGoldCost ? "miss" : ""}">1 pt + <img src="assets/ui/icon_gold.png" alt="" style="width:12px;height:12px;vertical-align:-2px;"> ${formatCompactGold(snap.nextRankGoldCost)} Ouro</span>`;

          const statusRightHtml = (!snap.prereqMet && snap.prereqReason)
            ? `<span class="talent-prereq-inline">🔒 ${escapeHtml(snap.prereqReason)}</span>`
            : `<span class="talent-state-badge ${stInfo.cls}">${stInfo.text}</span>`;

          return `
            <div class="${stepClasses}" data-talent-node="${escapeHtml(node.id)}" role="button" tabindex="0" aria-label="${escapeHtml(node.name)} (${snap.currentRank}/${snap.maxRanks})">
              <div class="talent-spine-col">
                ${topSpineHtml}
                <div class="talent-medallion">
                  <span class="talent-medallion-disc"></span>
                  <span class="talent-icon-sprite" style="${iconStyle}">${fallbackEmoji}</span>
                  <span class="talent-medallion-frame"></span>
                  <span class="talent-tier-crest" style="background-image:url('${escapeHtml(crestUrl)}');"></span>
                  ${snap.pendingAdd > 0 ? `<span class="talent-pending-pill">+${snap.pendingAdd}</span>` : ""}
                </div>
                <span class="talent-card-bridge" aria-hidden="true"></span>
                ${bottomSpineHtml}
              </div>

              <div class="${rowClasses}">
                <div class="talent-node-top">
                  <div class="talent-node-headings">
                    <div class="talent-tier-line">
                      <span class="talent-tier-tag">${snap.isCapstone ? "★ Nível 5 • Final" : `Nível ${node.tier}`}</span>
                      ${node.roleHint ? `<span class="talent-role-hint">• ${escapeHtml(node.roleHint)}</span>` : ""}
                    </div>
                    <strong class="talent-node-name">${escapeHtml(node.name)}</strong>
                  </div>
                  <div class="talent-rank-controls">
                    <button type="button" class="talent-step-btn is-minus" data-talent-minus="${escapeHtml(node.id)}" ${snap.pendingAdd > 0 ? "" : "disabled"} title="Remover 1 ponto pendente">−</button>
                    <span class="talent-rank-pill">${snap.currentRank}/${snap.maxRanks}</span>
                    <button type="button" class="talent-step-btn is-plus" data-talent-plus="${escapeHtml(node.id)}" ${snap.canAddRank ? "" : "disabled"} title="Adicionar 1 ponto">+</button>
                  </div>
                </div>

                ${buildNodeInlineDescHtml(snap, skillNamesMap)}
                ${chipsHtml}

                <div class="talent-node-cost">
                  ${costHtml}
                  ${statusRightHtml}
                </div>
              </div>
            </div>
          `;
        }).join("");

        return `
          <section class="talent-path-col" style="--path-accent:${escapeHtml(pathDef.color || tree.themeColor || "#ffd54f")};">
            <span class="talent-greek-corner is-tl" aria-hidden="true"></span>
            <span class="talent-greek-corner is-tr" aria-hidden="true"></span>
            <header class="talent-path-head">
              <div class="talent-path-head-top">
                <div class="talent-path-identity">
                  <span class="talent-path-emblem" style="background-image:url('${escapeHtml(emblemUrl)}');" aria-hidden="true"></span>
                  <div class="talent-path-title-wrap">
                    <h4 class="talent-path-title">${escapeHtml(pathDef.name)}</h4>
                    <span class="talent-path-sub">${escapeHtml(pathDef.subtitle || "")}</span>
                  </div>
                </div>
                <span class="talent-path-pts">${pathSpent}/${pathMax} pts</span>
              </div>
              <div class="talent-path-progress-row">
                <div class="talent-path-progress-track" title="Progresso do caminho (${pathSpent}/${pathMax})">
                  <div class="talent-path-progress-fill" style="width:${pctFill}%;"></div>
                </div>
                <span class="talent-path-archetype">${escapeHtml(pathDef.archetype || (pathSpent >= pathMax - 1 ? "★ Final liberado" : `Faltam ${Math.max(0, (pathMax - 1) - Math.min(pathMax - 1, pathSpent))} p/ Nv.5`))}</span>
              </div>
            </header>
            <div class="talent-path-meander" aria-hidden="true"></div>
            <div class="talent-nodes-stack">
              ${nodesHtml}
            </div>
          </section>
        `;
      }).join("");

      viewport.innerHTML = `<div class="talent-paths-grid">${colsHtml}</div>`;

      // Eventos de nós (clique, botões +/-, clique direito, hover tooltip)
      viewport.querySelectorAll("[data-talent-node]").forEach((stepEl) => {
        const nid = stepEl.getAttribute("data-talent-node");
        stepEl.addEventListener("click", (e) => {
          if (e.target.closest("[data-talent-minus]")) return;
          hideTooltip();
          handleNodeClick(nid);
        });
        stepEl.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          hideTooltip();
          handleNodeRemoveDraft(nid);
        });
        stepEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleNodeClick(nid);
          }
        });
        stepEl.addEventListener("mouseenter", (e) => {
          const sn = TS.getNodeSnapshot(state, activeCharId, nid, getDraft(activeCharId));
          if (sn) showTooltip(buildNodeTooltipHtml(sn, tree), e.clientX, e.clientY);
        });
        stepEl.addEventListener("mousemove", (e) => {
          const sn = TS.getNodeSnapshot(state, activeCharId, nid, getDraft(activeCharId));
          if (sn) showTooltip(buildNodeTooltipHtml(sn, tree), e.clientX, e.clientY);
        });
        stepEl.addEventListener("mouseleave", hideTooltip);
      });

      viewport.querySelectorAll("[data-talent-minus]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          hideTooltip();
          handleNodeRemoveDraft(btn.getAttribute("data-talent-minus"));
        });
      });

      viewport.querySelectorAll("[data-talent-plus]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          hideTooltip();
          handleNodeClick(btn.getAttribute("data-talent-plus"));
        });
      });
    }

    // Footer Buttons & Summary
    const summaryEl = el("talent-footer-summary");
    if (summaryEl) {
      if (pendingCount > 0 && draftCheck && draftCheck.ok) {
        summaryEl.innerHTML = `Seleção pendente: <b>${draftCheck.pointsToSpend} pt(s)</b> • Custo total: <b>${formatGold(draftCheck.totalGoldCost)} Ouro</b>`;
      } else if (pendingCount > 0 && draftCheck && !draftCheck.ok) {
        summaryEl.innerHTML = `<span style="color:#fca5a5;">${escapeHtml(draftCheck.error)}</span>`;
      } else {
        summaryEl.innerHTML = `Clique nos nós ou nos botões <b>[+]</b> para planejar sua build e pressione <b>Confirmar Talentos</b>.`;
      }
    }

    const btnReset = el("btn-talents-reset");
    if (btnReset) {
      btnReset.textContent = `↺ Resetar (${formatCompactGold(summary.resetCostGold)} Ouro)`;
      btnReset.title = `Resetar árvore de ${chDef?.name || activeCharId} por ${formatGold(summary.resetCostGold)} Ouro`;
      btnReset.disabled = busy || summary.spentPoints <= 0;
    }

    const btnClear = el("btn-talents-clear");
    if (btnClear) {
      btnClear.disabled = busy || pendingCount <= 0;
    }

    const btnConfirm = el("btn-talents-confirm");
    if (btnConfirm) {
      btnConfirm.disabled = busy || !(draftCheck && draftCheck.ok);
      btnConfirm.textContent = pendingCount > 0 && draftCheck && draftCheck.ok
        ? `✦ Confirmar Talentos (${formatCompactGold(draftCheck.totalGoldCost)} Ouro)`
        : "✦ Confirmar Talentos";
    }
  }

  function open() {
    if (!state) return;
    const modal = el("modal-talents");
    if (!modal) return;
    isOpen = true;
    activeCharId = state.saintId || "pegasus";
    closeResetConfirm();
    showFeedback("");
    modal.classList.remove("hidden");
    el("btn-top-talents")?.classList.add("active");
    el("m-btn-talents")?.classList.add("active");
    render();
  }

  function close() {
    const modal = el("modal-talents");
    if (modal) modal.classList.add("hidden");
    isOpen = false;
    hideTooltip();
    closeResetConfirm();
    el("btn-top-talents")?.classList.remove("active");
    el("m-btn-talents")?.classList.remove("active");
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  function init(gameState) {
    state = gameState;
    const modal = el("modal-talents");
    if (!modal) return;

    el("btn-top-talents")?.addEventListener("click", () => toggle());
    el("m-btn-talents")?.addEventListener("click", () => toggle());
    el("btn-close-talents")?.addEventListener("click", () => close());
    el("btn-talents-clear")?.addEventListener("click", () => {
      clearDraft(activeCharId || state?.saintId);
      render();
    });
    el("btn-talents-confirm")?.addEventListener("click", () => executeConfirmDraft());
    el("btn-talents-reset")?.addEventListener("click", () => openResetConfirm());

    modal.addEventListener("click", (e) => {
      if (e.target === modal) close();
    });

    window.addEventListener("keydown", (e) => {
      if (window.TutorialUI && window.TutorialUI.isActive && window.TutorialUI.isActive()) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;

      if (e.code === "Escape" && isOpen) {
        const ov = el("talent-confirm-overlay");
        if (ov && !ov.classList.contains("hidden")) {
          closeResetConfirm();
        } else {
          close();
        }
        e.stopPropagation();
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "n") {
        if (window.SkillKeybinds && window.SkillKeybinds.resolve(e) >= 0) return;
        e.preventDefault();
        toggle();
      }
    });

    refreshBadge();
  }

  return {
    init,
    open,
    close,
    toggle,
    render,
    refreshBadge,
    isOpen: () => isOpen
  };
})();
