window.CraftUI = (function () {
  "use strict";

  let state = null;
  let selectedSetId = null;
  let selectedSlotKey = "helm";
  let craftQty = 1;
  let viaNpc = false;
  let isForging = false;
  let historyOpen = false;
  let lastDialogueText = "";
  let lastDialogueTone = "normal";
  let lastForgeResult = null;
  let pendingConfirm = null;
  let activeTab = "forge";
  let upgradeItemId = null;

  const SLOT_LABELS = {
    helm: "Elmo / Diadema",
    chest: "Peitoral",
    gauntlets: "Manoplas",
    greaves: "Grevas",
    relic: "Relíquia"
  };

  const CONSTELLATION_SIGILS = {
    pegasus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 17c4-2 6-6 7-11l3 3 5-2-3 5 4 3-6 2-3 4-3-4-4 0z"/></svg>`,
    dragon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 18c2-6 4-10 9-12l3 2-2 3 4 2-4 3c-2 2-6 3-10 2z"/><circle cx="15" cy="9" r="1"/></svg>`,
    cygnus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M4 11h16M7 6l5 5 5-5"/></svg>`,
    andromeda: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="8" cy="12" r="4"/><circle cx="16" cy="12" r="4"/><path d="M11.5 12h1"/></svg>`,
    unicorn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l2.5 8.5L20 14l-6 2-2 6-2-6-6-2 5.5-3.5z"/></svg>`,
    lion_minor: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/></svg>`,
    phoenix: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3c3 4 6 6 6 10a6 6 0 1 1-12 0c0-4 3-6 6-10z"/><path d="M9 15c1-2 2-3 3-5 1 2 2 3 3 5"/></svg>`
  };

  const el = (id) => document.getElementById(id);

  function fmt(n) {
    return Number(n || 0).toLocaleString("pt-BR");
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getRarityMeta(rarity) {
    const r = (window.SSConfig && window.SSConfig.RARITIES && window.SSConfig.RARITIES[rarity]) || null;
    const colors = {
      common: "#cbd5e1",
      uncommon: "#4ade80",
      rare: "#52c4ff",
      epic: "#c792ff",
      gold: "#ffd54f"
    };
    const labels = {
      common: "Comum",
      uncommon: "Incomum",
      rare: "Raro",
      epic: "Épico",
      gold: "Lendário"
    };
    return {
      label: (r && r.label) || labels[rarity] || "Comum",
      color: (r && r.color) || colors[rarity] || colors.common
    };
  }

  function getArmorIconHtml(col, row, sizePx = 42) {
    const scale = sizePx / 64;
    const bgW = Math.round(448 * scale);
    const bgH = Math.round(320 * scale);
    const ox = -Math.round((col || 0) * sizePx);
    const oy = -Math.round((row || 0) * sizePx);
    return `<span class="craft-armor-ico" style="width:${sizePx}px;height:${sizePx}px;background-size:${bgW}px ${bgH}px;background-position:${ox}px ${oy}px;"></span>`;
  }

  function getMatIconHtml(col, row, sizePx = 36) {
    const scale = sizePx / 64;
    const bgW = Math.round(384 * scale);
    const bgH = Math.round(320 * scale);
    const ox = -Math.round((col || 0) * sizePx);
    const oy = -Math.round((row || 0) * sizePx);
    return `<span class="craft-mat-ico" style="width:${sizePx}px;height:${sizePx}px;background-size:${bgW}px ${bgH}px;background-position:${ox}px ${oy}px;"></span>`;
  }

  function getPlayerLevel() {
    if (!state) return 1;
    if (window.CharacterManager && typeof window.CharacterManager.getEffectiveProgress === "function") {
      return Number(window.CharacterManager.getEffectiveProgress(state).level || state.level || 1);
    }
    return Math.max(1, Number(state.level || 1));
  }

  function isNearMu() {
    if (window.GameEngine && typeof window.GameEngine.isNearNpc === "function") {
      return window.GameEngine.isNearNpc("forge");
    }
    return viaNpc;
  }

  function isOpen() {
    const modal = el("modal-craft");
    return Boolean(modal && !modal.classList.contains("hidden"));
  }

  function setDialogue(text, tone = "normal") {
    lastDialogueText = text;
    lastDialogueTone = tone;
  }

  function open(opts = {}) {
    if (!state || !window.CraftManager) return;
    viaNpc = Boolean(opts.viaNpc);
    pendingConfirm = null;
    const CMo = window.CraftManager;
    if (!selectedSetId || !CMo.getSetById(selectedSetId)) selectedSetId = pickDefaultSet(CMo);
    if (opts.setId && CMo.getSetById(opts.setId)) {
      selectedSetId = opts.setId;
      // material de set já completo: o que interessa é o excedente
      if (!opts.tab && CMo.isSetCompleted(state, opts.setId)) opts.tab = "refine";
      else if (!opts.tab) opts.tab = "forge";
    }
    if (opts.tab && ["forge", "upgrade", "refine"].includes(opts.tab)) activeTab = opts.tab;
    if (opts.itemId) upgradeItemId = opts.itemId;
    const cfg = window.CraftManager.getConfig().setsCfg || {};
    const dlg = cfg.muDialogues || {};
    if (!lastDialogueText || opts.viaNpc) {
      setDialogue(dlg.greeting || "Bem-vindo à Ferraria de Áries! Traga os materiais da constelação para forjar armaduras lendárias.", "normal");
    }
    const modal = el("modal-craft");
    if (modal) modal.classList.remove("hidden");
    render();
  }

  function close() {
    pendingConfirm = null;
    const ov = el("craft-confirm-overlay");
    if (ov) ov.classList.add("hidden");
    const modal = el("modal-craft");
    if (modal) modal.classList.add("hidden");
  }

  function toggle(opts = {}) {
    if (isOpen()) close();
    else open(opts);
  }

  let lastCraftBadgeCheckMs = 0;
  let lastCraftBadgeCount = -1;
  function updateHudBadge(force = false) {
    const badge = el("top-craft-badge");
    if (!badge || !state || !window.CraftManager) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!force && now - lastCraftBadgeCheckMs < 750) return;
    lastCraftBadgeCheckMs = now;
    const count = window.CraftManager.hasAnyCraftablePiece(state, { nearMu: isNearMu() || viaNpc });
    if (count === lastCraftBadgeCount) return;
    lastCraftBadgeCount = count;
    badge.textContent = count > 9 ? "9+" : String(count);
    badge.classList.toggle("hidden", count <= 0);
    const btn = el("btn-top-craft");
    if (btn) btn.classList.toggle("has-craft-ready", count > 0);
  }

  function spawnForgeParticles(highlight) {
    const stage = el("craft-forge-stage");
    if (!stage) return;
    const oldBurst = stage.querySelector(".craft-spark-layer");
    if (oldBurst) oldBurst.remove();
    const layer = document.createElement("div");
    layer.className = "craft-spark-layer";
    const count = highlight ? 18 : 11;
    for (let i = 0; i < count; i++) {
      const sp = document.createElement("span");
      sp.className = `craft-spark${highlight ? " rare" : ""}`;
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
      const dist = (highlight ? 54 : 38) + Math.random() * 24;
      sp.style.setProperty("--dx", `${Math.round(Math.cos(ang) * dist)}px`);
      sp.style.setProperty("--dy", `${Math.round(Math.sin(ang) * dist)}px`);
      sp.style.setProperty("--delay", `${(i % 4) * 28}ms`);
      layer.appendChild(sp);
    }
    stage.appendChild(layer);
    setTimeout(() => layer.remove(), 820);
  }

  function triggerForgeVfx(highlight) {
    const stage = el("craft-forge-stage");
    if (!stage) return;
    stage.classList.remove("forging", "highlight", "success-flash");
    void stage.offsetWidth;
    stage.classList.add("forging", "success-flash");
    if (highlight) stage.classList.add("highlight");
    spawnForgeParticles(highlight);
    setTimeout(() => stage.classList.remove("forging", "highlight", "success-flash"), 920);
  }

  function playHammerTone(highlight) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(highlight ? 880 : 620, now);
      osc.frequency.exponentialRampToValueAtTime(highlight ? 1320 : 280, now + 0.18);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.24);
      if (highlight) {
        const osc2 = ac.createOscillator();
        const gain2 = ac.createGain();
        osc2.type = "sine";
        osc2.frequency.setValueAtTime(1046, now + 0.08);
        osc2.frequency.exponentialRampToValueAtTime(1568, now + 0.34);
        gain2.gain.setValueAtTime(0.08, now + 0.08);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc2.connect(gain2);
        gain2.connect(ac.destination);
        osc2.start(now + 0.08);
        osc2.stop(now + 0.4);
      }
    } catch (_) {}
  }

  function applyRemoteResult(remoteRes, setId) {
    if (!remoteRes || !remoteRes.ok || !Array.isArray(remoteRes.items)) return false;
    if (Array.isArray(remoteRes.inventory)) {
      state.inventory = remoteRes.inventory;
    } else {
      for (const it of remoteRes.items) {
        state.inventory.push(it);
      }
    }
    if (remoteRes.equipment && typeof remoteRes.equipment === "object") {
      state.equipment = remoteRes.equipment;
    }
    if (typeof remoteRes.goldRemaining === "number") state.gold = remoteRes.goldRemaining;
    if (remoteRes.materials && typeof remoteRes.materials === "object") state.materials = remoteRes.materials;
    if (remoteRes.craftStats && typeof remoteRes.craftStats === "object") state.craftStats = remoteRes.craftStats;
    else {
      window.CraftManager.ensureState(state);
      state.craftStats.totalCrafted = (state.craftStats.totalCrafted || 0) + remoteRes.items.length;
    }
    return {
      ok: true,
      items: remoteRes.items,
      item: remoteRes.items[0],
      consumedGold: remoteRes.consumedGold || 0,
      consumedMaterials: remoteRes.consumedMaterials || {},
      hasHighlight: Boolean(remoteRes.hasHighlight),
      setId
    };
  }

  async function executeForge(mode, qtyToUse = 1) {
    if (isForging) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;

    const cfg = CM.getConfig().setsCfg || {};
    const dlg = cfg.muDialogues || {};
    const opts = { nearMu: isNearMu() || viaNpc, playerLevel: getPlayerLevel() };

    const preCheck = mode === "full_set"
      ? CM.canCraftFullSet(state, selectedSetId, opts)
      : CM.canCraftPiece(state, selectedSetId, selectedSlotKey, qtyToUse, opts);

    if (!preCheck.ok) {
      if (preCheck.reasonCode === "full_inventory") setDialogue(dlg.fullInventory || preCheck.reason, "warn");
      else if (preCheck.reasonCode === "locked_level") setDialogue(dlg.lockedLevel || preCheck.reason, "warn");
      else if (preCheck.reasonCode === "no_materials" || preCheck.reasonCode === "no_gold") setDialogue(dlg.noMaterials || preCheck.reason, "warn");
      else setDialogue(preCheck.reason || dlg.fail || "Forja indisponível.", "warn");
      render();
      return;
    }

    isForging = true;
    render();

    try {
      let res = null;
      const net = window.NetworkSync;
      const auth = net && net.getAuthState ? net.getAuthState() : null;

      if (net && net.craftRemote && auth && auth.onlineMode && auth.token) {
        try {
          const remote = await net.craftRemote({
            mode,
            setId: selectedSetId,
            slotKey: selectedSlotKey,
            qty: qtyToUse,
            nearMu: opts.nearMu
          });
          if (remote && remote.ok) {
            res = applyRemoteResult(remote, selectedSetId);
          } else if (remote && remote.error) {
            setDialogue(remote.error, "warn");
            return;
          }
        } catch (err) {
          if (err && err.status && err.status >= 400 && err.status < 500) {
            setDialogue(err.message || dlg.fail || "Forja rejeitada pelo servidor.", "warn");
            return;
          }
        }
      }

      if (!res) {
        res = mode === "full_set"
          ? CM.craftFullSet(state, selectedSetId, opts, Math.random, { ProgressionSystem: window.ProgressionSystem })
          : CM.craftItem(state, selectedSetId, selectedSlotKey, qtyToUse, opts, Math.random, { ProgressionSystem: window.ProgressionSystem });
      }

      if (!res || !res.ok) {
        setDialogue((res && res.reason) || dlg.fail || "Forja indisponível.", "warn");
        return;
      }

      lastForgeResult = {
        items: res.items,
        hasHighlight: res.hasHighlight,
        ts: Date.now()
      };

      if (window.GameEngine && window.GameEngine.onCraftCompleted) {
        window.GameEngine.onCraftCompleted(res);
      }
      if (window.GameLog) {
        const names = res.items.map((it) => `${it.name} (${getRarityMeta(it.rarity).label})`).join(", ");
        window.GameLog(`⚒ Mu de Áries forjou: ${names}`, "loot");
      }

      if (mode === "full_set") {
        setDialogue(`Conjunto forjado com sucesso! ${res.items.length} peça(s) nova(s) equipada(s).`, "epic");
      } else {
        setDialogue(
          res.hasHighlight
            ? `${dlg.successHighlight || "Brilho raro!"} (${res.items.map((it) => it.name).join(", ")})`
            : `${dlg.success || "Peça forjada!"} (${res.items.map((it) => it.name).join(", ")})`,
          res.hasHighlight ? "epic" : "success"
        );
      }

      if (net) net.saveLocal(state);
      if (window.GameUI) window.GameUI.renderAll();

      isForging = false;
      render();
      triggerForgeVfx(mode === "full_set" || res.hasHighlight);
      playHammerTone(mode === "full_set" || res.hasHighlight);
    } finally {
      if (isForging) {
        isForging = false;
        render();
      }
      const btnPiece = el("btn-craft-piece");
      const btnFull = el("btn-craft-full-set");
      if (btnPiece) btnPiece.classList.remove("is-busy");
      if (btnFull) btnFull.classList.remove("is-busy");
    }
  }

  async function executeRarityUpgrade(itemId) {
    if (isForging || !itemId) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;

    const preCheck = CM.canUpgradeItemRarity(state, itemId);
    if (!preCheck.ok) {
      setDialogue(preCheck.reason || "Não foi possível aprimorar a raridade.", "warn");
      render();
      return;
    }

    isForging = true;
    render();

    try {
      let res = null;
      const net = window.NetworkSync;
      const auth = net && net.getAuthState ? net.getAuthState() : null;

      if (net && net.upgradeRarityRemote && auth && auth.onlineMode && auth.token) {
        try {
          const remote = await net.upgradeRarityRemote(itemId);
          if (remote && remote.ok && remote.item) {
            const found = CM.findOwnedItemById(state, itemId);
            if (found) Object.assign(found.item, remote.item);
            if (typeof remote.goldRemaining === "number") state.gold = remote.goldRemaining;
            if (remote.craftStats && typeof remote.craftStats === "object") state.craftStats = remote.craftStats;
            res = { ok: true, item: remote.item, prevRarity: remote.prevRarity, newRarity: remote.newRarity, goldSpent: remote.goldSpent };
          } else if (remote && remote.error) {
            setDialogue(remote.error, "warn");
            return;
          }
        } catch (err) {
          if (err && err.status && err.status >= 400 && err.status < 500) {
            setDialogue(err.message || "Aprimoramento rejeitado pelo servidor.", "warn");
            return;
          }
        }
      }

      if (!res) {
        res = CM.upgradeItemRarity(state, itemId, { ProgressionSystem: window.ProgressionSystem });
      }

      if (!res || !res.ok) {
        setDialogue((res && res.reason) || "Aprimoramento indisponível.", "warn");
        return;
      }

      const rMeta = getRarityMeta(res.newRarity);
      lastForgeResult = {
        items: [res.item],
        hasHighlight: res.newRarity === "epic" || res.newRarity === "gold",
        ts: Date.now()
      };
      if (window.GameLog) {
        window.GameLog(`✨ Raridade aprimorada: ${res.item.name} agora é ${rMeta.label}! (-${fmt(res.goldSpent)} Ouro)`, "loot");
      }
      setDialogue(`Raridade elevada! ${res.item.name} atingiu o grau ${rMeta.label}!`, "epic");

      if (net) net.saveLocal(state);
      if (window.GameUI) window.GameUI.renderAll();

      isForging = false;
      render();
      triggerForgeVfx(true);
      playHammerTone(true);
    } finally {
      if (isForging) {
        isForging = false;
        render();
      }
    }
  }

  function requestRarityUpgrade(itemId) {
    if (isForging || !itemId) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;
    const found = CM.findOwnedItemById(state, itemId);
    if (!found) return;
    const check = CM.canUpgradeItemRarity(state, found.item);
    if (!check.ok) {
      setDialogue(check.reason || "Ouro insuficiente para aprimorar.", "warn");
      render();
      return;
    }
    pendingConfirm = {
      mode: "upgrade_rarity",
      itemId,
      title: `Aprimorar Raridade — ${found.item.name}`,
      desc: `Elevar raridade de ${check.currentLabel} para ${check.nextLabel}. Novo poder: ATK ${check.preview.atk} • DEF ${check.preview.def} • HP ${check.preview.hp}.`,
      goldCost: check.goldCost,
      matsSummary: [`${check.currentLabel} → ${check.nextLabel}`],
      confirmLabel: "⬆ Aprimorar"
    };
    renderConfirmOverlay();
  }

  async function executeEnhanceItem(itemId) {
    if (isForging || !itemId) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;

    const preCheck = CM.canEnhanceItem(state, itemId);
    if (!preCheck.ok) {
      setDialogue(preCheck.reason || "Não foi possível fortalecer a peça.", "warn");
      render();
      return;
    }

    isForging = true;
    render();

    try {
      let res = null;
      const net = window.NetworkSync;
      const auth = net && net.getAuthState ? net.getAuthState() : null;

      if (net && net.enhanceItemRemote && auth && auth.onlineMode && auth.token) {
        try {
          const remote = await net.enhanceItemRemote(itemId);
          if (remote && remote.ok && remote.item) {
            const found = CM.findOwnedItemById(state, itemId);
            if (found) Object.assign(found.item, remote.item);
            if (typeof remote.goldRemaining === "number") state.gold = remote.goldRemaining;
            if (remote.craftStats && typeof remote.craftStats === "object") state.craftStats = remote.craftStats;
            res = { ok: true, item: remote.item, prevLevel: remote.prevLevel, newLevel: remote.newLevel, goldSpent: remote.goldSpent };
          } else if (remote && remote.error) {
            setDialogue(remote.error, "warn");
            return;
          }
        } catch (err) {
          if (err && err.status && err.status >= 400 && err.status < 500) {
            setDialogue(err.message || "Fortalecimento rejeitado pelo servidor.", "warn");
            return;
          }
        }
      }

      if (!res) {
        res = CM.enhanceItem(state, itemId, { ProgressionSystem: window.ProgressionSystem });
      }

      if (!res || !res.ok) {
        setDialogue((res && res.reason) || "Fortalecimento indisponível.", "warn");
        return;
      }

      lastForgeResult = {
        items: [res.item],
        hasHighlight: res.newLevel >= 3,
        ts: Date.now()
      };
      if (window.GameLog) {
        window.GameLog(`⚒ Peça fortalecida: ${res.item.name} (+${res.newLevel * 8}% bônus)! (-${fmt(res.goldSpent)} Moedas)`, "loot");
      }
      setDialogue(`Forja concluída! ${res.item.name} agora está no nível +${res.newLevel}!`, "epic");

      if (net) net.saveLocal(state);
      if (window.GameUI) window.GameUI.renderAll();

      isForging = false;
      render();
      triggerForgeVfx(res.newLevel >= 3);
      playHammerTone(res.newLevel >= 3);
    } finally {
      if (isForging) {
        isForging = false;
        render();
      }
    }
  }

  // Excedente: refino automático, venda ou conversão (servidor quando online).
  async function executeSurplus(setId, mode) {
    if (isForging || !setId) return;
    const CM = window.CraftManager;
    if (!CM || !state || typeof CM.applySurplusAction !== "function") return;

    isForging = true;
    render();

    try {
      let res = null;
      const net = window.NetworkSync;
      const auth = net && net.getAuthState ? net.getAuthState() : null;

      if (net && net.craftSurplusRemote && auth && auth.onlineMode && auth.token) {
        try {
          const remote = await net.craftSurplusRemote(setId, mode);
          if (remote && remote.ok) {
            if (typeof remote.goldRemaining === "number") state.gold = remote.goldRemaining;
            if (remote.materials && typeof remote.materials === "object") state.materials = remote.materials;
            res = remote;
          } else if (remote && remote.error) {
            setDialogue(remote.error, "warn");
            return;
          }
        } catch (err) {
          if (err && err.status && err.status >= 400 && err.status < 500) {
            setDialogue(err.message || "Ação rejeitada pelo servidor.", "warn");
            return;
          }
        }
      }

      if (!res) res = CM.applySurplusAction(state, setId, mode);

      if (!res || !res.ok) {
        setDialogue((res && res.reason) || "Não foi possível usar o excedente.", "warn");
        return;
      }

      const setName = (CM.getSetById(setId) || {}).name || setId;
      let msg = "";
      if (mode === "auto_refine") {
        const made = (res.steps || []).reduce((a, s) => a + Number(s.count || 0), 0);
        msg = `Refino concluído: ${made} material(is) superior(es) de ${setName} (-${fmt(res.goldSpent)} ouro).`;
      } else if (mode === "sell") {
        msg = `Excedente de ${setName} vendido: ${fmt(res.soldCount)} material(is) por ${fmt(res.goldGained)} ouro.`;
      } else {
        const made = (res.steps || []).reduce((a, s) => a + Number(s.count || 0), 0);
        msg = `Conversão concluída: ${made} material(is) de ${res.targetName || "próximo set"} (-${fmt(res.goldSpent)} ouro).`;
      }
      if (window.GameLog) window.GameLog(`⚗️ ${msg}`, "loot");
      setDialogue(msg, "success");

      if (net) net.saveLocal(state);
      if (window.GameUI) window.GameUI.renderAll();

      isForging = false;
      render();
      triggerForgeVfx(false);
      playHammerTone(false);
    } finally {
      if (isForging) {
        isForging = false;
        render();
      }
    }
  }

  function requestSurplus(setId, mode) {
    if (isForging) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;
    const s = CM.getSetById(setId);
    if (!s) return;
    let title = "";
    let desc = "";
    let goldCost = 0;
    let lines = [];
    let confirmLabel = "Confirmar";
    if (mode === "auto_refine") {
      const plan = CM.planAutoRefine(state, setId);
      if (!plan.ok) { setDialogue("O excedente deste set não cobre nenhum material que falta.", "warn"); render(); return; }
      title = `Refino automático: ${s.name}`;
      desc = "Mu funde o excedente dos tiers baixos (3 → 1) para completar o que falta nos tiers altos.";
      goldCost = plan.goldCost;
      lines = plan.steps.map((st) => `${st.consume}× ${st.fromMat.name} → ${st.count}× ${st.toMat.name}`);
      confirmLabel = "⚗️ Refinar";
    } else if (mode === "convert") {
      const plan = CM.planSurplusConversion(state, setId);
      if (!plan.ok) { setDialogue(plan.reason, "warn"); render(); return; }
      title = `Converter excedente: ${s.name} → ${plan.target.name}`;
      desc = `Troca ${plan.ratio} materiais deste set por 1 do mesmo tier do set ${plan.target.name}. O que sobrar da divisão continua com você.`;
      goldCost = plan.goldCost;
      lines = plan.steps.map((st) => `${st.consume}× ${st.fromMat.name} → ${st.count}× ${st.toMat.name}`);
      confirmLabel = "🔁 Converter";
    } else {
      const st = CM.getSetMaterialStatus(state, setId);
      if (st.surplusCount <= 0) return;
      title = `Vender excedente: ${s.name}`;
      desc = st.completed
        ? "O set já está completo, então estes materiais não têm mais uso na forja."
        : "Só o que passa do necessário para as peças que faltam será vendido.";
      lines = st.rows.filter((r) => r.surplus > 0).map((r) => `${r.surplus}× ${r.mat.name} (+${fmt(r.surplus * r.sellUnit)})`);
      lines.push(`Total: +${fmt(st.surplusGold)} ouro`);
      confirmLabel = "💰 Vender";
    }
    pendingConfirm = { mode: "surplus", surplusMode: mode, setId, title, desc, goldCost, matsSummary: lines, confirmLabel, listMode: true };
    renderConfirmOverlay();
  }

  function requestEnhanceItem(itemId) {
    if (isForging || !itemId) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;
    const found = CM.findOwnedItemById(state, itemId);
    if (!found) return;
    const check = CM.canEnhanceItem(state, found.item);
    if (!check.ok) {
      setDialogue(check.reason || "Moedas insuficientes para fortalecer.", "warn");
      render();
      return;
    }
    pendingConfirm = {
      mode: "enhance_item",
      itemId,
      title: `Fortalecer Peça — ${found.item.name}`,
      desc: `Elevar fortalecimento de +${check.currentLevel} para +${check.nextLevel} (+8% atributos). Novo poder: ATK ${check.preview.atk} • DEF ${check.preview.def} • HP ${check.preview.hp}.`,
      goldCost: check.goldCost,
      matsSummary: [`+${check.currentLevel} → +${check.nextLevel}`],
      confirmLabel: "⚒ Fortalecer"
    };
    renderConfirmOverlay();
  }

  function requestForge(mode, qtyToUse = 1) {
    if (isForging) return;
    const CM = window.CraftManager;
    if (!CM || !state) return;
    const activeSet = CM.getSetById(selectedSetId);
    if (!activeSet) return;
    const opts = { nearMu: isNearMu() || viaNpc, playerLevel: getPlayerLevel() };

    const check = mode === "full_set"
      ? CM.canCraftFullSet(state, selectedSetId, opts)
      : CM.canCraftPiece(state, selectedSetId, selectedSlotKey, 1, opts);

    if (!check.ok) {
      executeForge(mode, 1);
      return;
    }

    const isSpecial = mode === "full_set" || Number(activeSet.costLevel || activeSet.unlockLevel || 1) >= 150;
    if (!isSpecial) {
      executeForge(mode, 1);
      return;
    }

    const pieceName = (activeSet.slotNames && activeSet.slotNames[selectedSlotKey]) || selectedSlotKey;
    const title = mode === "full_set"
      ? `Forjar Conjunto ${activeSet.name}`
      : `Forja Especial — ${pieceName}`;
    const desc = mode === "full_set"
      ? `Você está prestes a forjar ${check.missingSlots.length} peça(s) faltante(s) do conjunto ${activeSet.name}.`
      : `Confirmar a fabricação única de ${pieceName} (${activeSet.name})?`;

    const matsSummary = Object.entries(check.materialCosts || {}).map(([matId, need]) => {
      const m = CM.getMaterialById(matId);
      return `${m ? m.name : matId}: ${need}`;
    });

    pendingConfirm = { mode, qtyToUse: 1, title, desc, goldCost: check.totalGoldCost, matsSummary, confirmLabel: "⚒ Forjar" };
    renderConfirmOverlay();
  }

  function renderConfirmOverlay() {
    const ov = el("craft-confirm-overlay");
    if (!ov) return;
    if (!pendingConfirm) {
      ov.classList.add("hidden");
      ov.innerHTML = "";
      return;
    }
    ov.classList.remove("hidden");
    ov.innerHTML = `
      <div class="craft-confirm-card">
        <div class="craft-confirm-head">
          <span>♈ Confirmação</span>
          <button type="button" class="close-modal-btn" id="btn-craft-confirm-cancel-x">✕</button>
        </div>
        <h4>${escapeHtml(pendingConfirm.title)}</h4>
        <p>${escapeHtml(pendingConfirm.desc)}</p>
        <div class="craft-confirm-costs">
          ${pendingConfirm.listMode
            ? `<ul class="fg-confirm-list">${pendingConfirm.matsSummary.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`
            : `<div><b>Materiais:</b> ${escapeHtml(pendingConfirm.matsSummary.join(" • "))}</div>`}
          ${pendingConfirm.goldCost > 0 ? `<div><b>Custo:</b> ${fmt(pendingConfirm.goldCost)} ouro</div>` : ""}
        </div>
        <div class="craft-confirm-actions">
          <button type="button" id="btn-craft-confirm-no" class="action-btn secondary">Cancelar</button>
          <button type="button" id="btn-craft-confirm-yes" class="action-btn">${escapeHtml(pendingConfirm.confirmLabel || "⚒ Confirmar")}</button>
        </div>
      </div>
    `;
    const closeConfirm = () => {
      pendingConfirm = null;
      renderConfirmOverlay();
    };
    el("btn-craft-confirm-no").onclick = closeConfirm;
    el("btn-craft-confirm-cancel-x").onclick = closeConfirm;
    el("btn-craft-confirm-yes").onclick = () => {
      const cur = pendingConfirm;
      pendingConfirm = null;
      renderConfirmOverlay();
      if (!cur) return;
      if (cur.mode === "upgrade_rarity") executeRarityUpgrade(cur.itemId);
      else if (cur.mode === "enhance_item") executeEnhanceItem(cur.itemId);
      else if (cur.mode === "surplus") executeSurplus(cur.setId, cur.surplusMode);
      else executeForge(cur.mode, cur.qtyToUse || 1);
    };
  }

  function renderHistoryDrawer() {
    const box = el("craft-history-drawer");
    if (!box || !state) return;
    box.classList.toggle("hidden", !historyOpen);
    if (!historyOpen) return;

    const hist = (state.craftStats && Array.isArray(state.craftStats.history)) ? state.craftStats.history : [];
    if (hist.length === 0) {
      box.innerHTML = `<div class="craft-hist-empty">Nenhuma peça foi forjada nesta oficina ainda.</div>`;
      return;
    }
    box.innerHTML = `
      <div class="craft-hist-head">
        <strong>📜 Histórico Recente da Oficina (últimas ${hist.length} ações)</strong>
        <button type="button" id="btn-craft-hist-close" class="mini-btn">Fechar</button>
      </div>
      <div class="craft-hist-list">
        ${hist.slice(0, 12).map((h) => {
          const rm = getRarityMeta(h.rarity);
          const timeStr = h.ts ? new Date(h.ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
          const actionTag = h.action === "upgrade" ? "⬆ Aprim." : "⚒ Forja";
          return `
            <div class="craft-hist-row">
              <span class="craft-rarity-dot" style="background:${rm.color};"></span>
              <strong style="color:${rm.color};">${escapeHtml(h.pieceName)}</strong>
              <span class="craft-hist-tag">${actionTag} • ${escapeHtml(rm.label)}</span>
              <small>ATK ${h.atk} • DEF ${h.def} • HP ${h.hp}</small>
              <small class="craft-hist-time">${timeStr}</small>
            </div>
          `;
        }).join("")}
      </div>
    `;
    el("btn-craft-hist-close")?.addEventListener("click", () => {
      historyOpen = false;
      renderHistoryDrawer();
    });
  }

  function getPieceButtonState(CM, activeSet, slotKey, check, isCrafted) {
    if (!activeSet.craftable || activeSet.starterSet) {
      return { label: "⛔ Fabricação indisponível", cls: "disabled", disabled: true };
    }
    if (isForging) {
      return { label: "⏳ Forjando...", cls: "busy", disabled: true };
    }
    if (isCrafted || check.reasonCode === "already_crafted") {
      return { label: "✓ Concluído (Peça Única 1/1)", cls: "complete", disabled: true };
    }
    if (check.reasonCode === "locked_prev_set") {
      return { label: `🔒 Conclua o set ${check.prevSetName || "anterior"} primeiro`, cls: "locked", disabled: true };
    }
    if (check.reasonCode === "missing_prev_piece") {
      return { label: `🛡️ Requer ${check.prevPieceName || "peça anterior"}`, cls: "missing", disabled: true };
    }
    if (check.ok) {
      return {
        label: `⚒ Fabricar ${(activeSet.slotNames && activeSet.slotNames[slotKey]) || slotKey}`,
        cls: "ready",
        disabled: false
      };
    }
    if (check.reasonCode === "locked_level") {
      return { label: `🔒 Nível insuficiente (Nv.${activeSet.unlockLevel})`, cls: "locked", disabled: true };
    }
    if (check.reasonCode === "no_materials") {
      return { label: "🧱 Materiais insuficientes", cls: "missing", disabled: true };
    }
    if (check.reasonCode === "no_gold") {
      return { label: "💰 Moedas insuficientes", cls: "missing", disabled: true };
    }
    if (check.reasonCode === "full_inventory") {
      return { label: "🎒 Mochila cheia (24/24)", cls: "missing", disabled: true };
    }
    if (check.reasonCode === "need_npc") {
      return { label: "⛔ Aproxime-se de Mu de Áries", cls: "disabled", disabled: true };
    }
    return { label: "⛔ Fabricação indisponível", cls: "disabled", disabled: true };
  }

  // ===========================================================================
  // RENDERIZAÇÃO — 3 abas: Forjar / Aprimorar / Refinar
  // ===========================================================================
  const SLOT_SHORT = { helm: "Elmo", chest: "Peitoral", gauntlets: "Manoplas", greaves: "Grevas", relic: "Relíquia" };
  const TAB_IDS = ["forge", "upgrade", "refine"];

  function pickDefaultSet(CM) {
    const lv = getPlayerLevel();
    const craftables = CM.getSets().filter((s) => s.craftable && !s.starterSet);
    return (craftables.find((s) => !CM.isSetCompleted(state, s.id) && lv >= Number(s.unlockLevel || 1)) ||
      craftables.find((s) => !CM.isSetCompleted(state, s.id)) ||
      craftables[craftables.length - 1] || CM.getSets()[0] || {}).id;
  }

  function pieceStatus(CM, set, slotKey, nearMu, lv) {
    const ownedMap = CM.getOwnedSetSlotMap(state, set.id);
    const isEq = Boolean(state.equipment && state.equipment[slotKey] && state.equipment[slotKey].setId === set.id);
    const isDone = set.starterSet ? Boolean(ownedMap[slotKey]) : CM.isPieceCrafted(state, set.id, slotKey);
    if (isEq) return { key: "eq", label: "Equipada", done: true };
    if (isDone) return { key: "own", label: "Forjada", done: true };
    if (set.starterSet || !set.craftable) return { key: "miss", label: "—", done: false };
    const ok = CM.canCraftPiece(state, set.id, slotKey, 1, { nearMu, playerLevel: lv }).ok;
    return ok ? { key: "ready", label: "Pronta", done: false } : { key: "miss", label: "Falta", done: false };
  }

  function getSurplusActionable(CM, setId) {
    const st = CM.getSetMaterialStatus(state, setId);
    const refine = !st.completed && st.missingCount > 0 ? CM.planAutoRefine(state, setId) : { ok: false };
    const convert = st.completed && st.surplusCount > 0 ? CM.planSurplusConversion(state, setId) : { ok: false };
    return { st, refine, convert, any: refine.ok || convert.ok || (st.completed && st.surplusCount > 0) };
  }

  function statLine(it) {
    return `ATK <b>${fmt(it.atk)}</b> · DEF <b>${fmt(it.def)}</b> · HP <b>${fmt(it.hp)}</b>`;
  }

  function render() {
    const modal = el("modal-craft");
    if (!modal || !state || !window.CraftManager) return;
    const CM = window.CraftManager;
    CM.ensureState(state);

    if (!CM.getSetById(selectedSetId)) selectedSetId = pickDefaultSet(CM);
    if (!TAB_IDS.includes(activeTab)) activeTab = "forge";

    const hGold = el("craft-head-gold");
    const hTotal = el("craft-head-total");
    if (hGold) hGold.textContent = fmt(state.gold || 0);
    if (hTotal) hTotal.textContent = String(state.craftStats?.totalCrafted || 0);

    const dlgEl = el("craft-mu-dialogue");
    if (dlgEl) {
      dlgEl.textContent = lastDialogueText;
      dlgEl.dataset.tone = lastDialogueTone;
    }
    renderHistoryDrawer();

    // Abas + selos
    const nearMu = isNearMu() || viaNpc;
    const forgeCount = CM.hasAnyCraftablePiece(state, { nearMu });
    const refineCount = CM.getSets().filter((s) => s.craftable && !s.starterSet && getSurplusActionable(CM, s.id).any).length;
    modal.querySelectorAll("[data-fg-tab]").forEach((btn) => {
      const on = btn.dataset.fgTab === activeTab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    const setBadge = (id, n) => {
      const b = el(id);
      if (!b) return;
      b.textContent = n > 9 ? "9+" : String(n);
      b.classList.toggle("hidden", !(n > 0));
    };
    setBadge("fg-badge-forge", forgeCount);
    setBadge("fg-badge-refine", refineCount);

    const body = el("craft-body");
    if (body) {
      body.dataset.tab = activeTab;
      if (activeTab === "upgrade") renderUpgradeTab(CM, body);
      else if (activeTab === "refine") renderRefineTab(CM, body);
      else renderForgeTab(CM, body);
    }

    renderConfirmOverlay();
    updateHudBadge();
  }

  function renderSetStrip(CM, lv, nearMu) {
    return `<div class="fg-set-strip" role="list">${CM.getSets().map((s) => {
      const prog = CM.getSetCraftProgress(state, s.id);
      const owned = CM.getOwnedSetSlotMap(state, s.id);
      const count = s.starterSet ? CM.SLOTS_ORDER.filter((sl) => owned[sl]).length : prog.craftedCount;
      const prev = CM.getPreviousCraftableSet(s.id);
      const locked = s.craftable && (lv < Number(s.unlockLevel || 1) || (prev && !CM.isSetCompleted(state, prev.id)));
      const done = s.craftable && prog.completed;
      const ready = s.craftable && !locked && !done && CM.SLOTS_ORDER.some((sl) => CM.canCraftPiece(state, s.id, sl, 1, { nearMu, playerLevel: lv }).ok);
      const tag = s.starterSet ? "Inicial" : done ? "✓" : locked ? `🔒 ${s.unlockLevel}` : `${count}/5`;
      return `
        <button type="button" role="listitem" class="fg-set-chip${s.id === selectedSetId ? " active" : ""}${locked ? " locked" : ""}${done ? " done" : ""}${ready ? " ready" : ""}"
          data-fg-set="${escapeHtml(s.id)}" style="--set-accent:${s.color || "#d4a644"}" title="${escapeHtml(`${s.name} • Nv.${s.unlockLevel}`)}">
          ${getArmorIconHtml(s.armorSheetCol, 1, 26)}
          <span class="fg-set-name">${escapeHtml(s.name)}</span>
          <span class="fg-set-tag">${tag}</span>
        </button>`;
    }).join("")}</div>`;
  }

  function renderForgeTab(CM, body) {
    const lv = getPlayerLevel();
    const nearMu = isNearMu() || viaNpc;
    const set = CM.getSetById(selectedSetId) || CM.getSets()[0];
    if (!set) return;
    if (!CM.SLOTS_ORDER.includes(selectedSlotKey)) selectedSlotKey = CM.SLOTS_ORDER[0];
    const prog = CM.getSetCraftProgress(state, set.id);
    const owned = CM.getOwnedSetSlotMap(state, set.id);
    const count = set.starterSet ? CM.SLOTS_ORDER.filter((sl) => owned[sl]).length : prog.craftedCount;
    const eqCount = CM.getEquippedSetCounts(state)[set.id] || 0;
    const prevSet = CM.getPreviousCraftableSet(set.id);
    const lockedByPrev = set.craftable && prevSet && !CM.isSetCompleted(state, prevSet.id);
    const levelLocked = set.craftable && lv < Number(set.unlockLevel || 1);
    const pct = Math.round((count / 5) * 100);

    const pieces = CM.SLOTS_ORDER.map((slotKey) => {
      const ps = pieceStatus(CM, set, slotKey, nearMu, lv);
      return `
        <button type="button" class="fg-piece ${ps.key}${selectedSlotKey === slotKey ? " selected" : ""}" data-fg-slot="${slotKey}" title="${escapeHtml((set.slotNames && set.slotNames[slotKey]) || slotKey)}">
          <span class="fg-piece-ico">${getArmorIconHtml(set.armorSheetCol, CM.SLOT_ROW_MAP[slotKey] ?? 0, 46)}</span>
          <span class="fg-piece-name">${SLOT_SHORT[slotKey] || slotKey}</span>
          <span class="fg-piece-state">${ps.key === "eq" ? "★ " : ps.key === "own" ? "✓ " : ps.key === "ready" ? "⚡ " : ""}${ps.label}</span>
        </button>`;
    }).join("");

    const sb = set.setBonuses || {};
    const bonusRow = (n, tier) => {
      const on = eqCount >= n;
      return `<li class="${on ? "on" : ""}"><span class="fg-bonus-n">${n}</span><span>${escapeHtml((tier && tier.label) || `${n} peças`)}</span><span class="fg-bonus-st">${on ? "✓" : `${Math.min(eqCount, n)}/${n}`}</span></li>`;
    };

    const lockHtml = lockedByPrev
      ? `<div class="fg-alert">🔒 Complete as 5 peças de <b>${escapeHtml(prevSet.name)}</b> para liberar este set.</div>`
      : levelLocked ? `<div class="fg-alert">🔒 Libera no nível ${set.unlockLevel} (você está no ${lv}).</div>` : "";

    body.innerHTML = `
      ${renderSetStrip(CM, lv, nearMu)}
      <div class="fg-forge-grid">
        <section class="fg-panel fg-set-panel" style="--set-accent:${set.color || "#d4a644"}">
          <header class="fg-set-head">
            <div class="fg-set-crest">${getArmorIconHtml(set.armorSheetCol, 1, 44)}</div>
            <div class="fg-set-title">
              <h4>Armadura de ${escapeHtml(set.name)}</h4>
              <small>${set.starterSet ? "Kit inicial" : `Requer Nv.${set.unlockLevel} • materiais de monstros Nv.${set.dropMinLevel}–${set.dropMaxLevel}`}</small>
            </div>
            <div class="fg-set-count"><b>${count}</b>/5</div>
          </header>
          <div class="fg-progress"><span style="width:${pct}%"></span></div>
          ${lockHtml}
          <div class="fg-pieces">${pieces}</div>
          <div class="fg-bonuses">
            <div class="fg-sub">Bônus do conjunto <small>(${eqCount}/5 equipadas)</small></div>
            <ul>${bonusRow(2, sb.twoPieces)}${bonusRow(3, sb.threePieces)}${bonusRow(5, sb.fivePieces)}</ul>
          </div>
        </section>
        <section class="fg-panel fg-detail" id="craft-forge-stage" style="--set-accent:${set.color || "#d4a644"}">
          ${renderPieceDetail(CM, set, lv, nearMu)}
        </section>
      </div>
    `;

    body.querySelectorAll("[data-fg-set]").forEach((b) => {
      b.onclick = () => { selectedSetId = b.dataset.fgSet; lastForgeResult = null; render(); };
    });
    body.querySelectorAll("[data-fg-slot]").forEach((b) => {
      b.onclick = () => { selectedSlotKey = b.dataset.fgSlot; lastForgeResult = null; render(); };
    });
    const btnPiece = el("btn-craft-piece");
    if (btnPiece) btnPiece.onclick = () => requestForge("piece", 1);
    const btnFull = el("btn-craft-full-set");
    if (btnFull) btnFull.onclick = () => requestForge("full_set", 1);
    body.querySelectorAll("[data-fg-goto-upgrade]").forEach((b) => {
      b.onclick = () => { upgradeItemId = b.dataset.fgGotoUpgrade; activeTab = "upgrade"; render(); };
    });
    body.querySelectorAll("[data-fg-goto-refine]").forEach((b) => {
      b.onclick = () => { activeTab = "refine"; render(); };
    });
  }

  function renderPieceDetail(CM, set, lv, nearMu) {
    const slotKey = selectedSlotKey;
    const slotRow = CM.SLOT_ROW_MAP[slotKey] ?? 0;
    const pieceName = (set.slotNames && set.slotNames[slotKey]) || slotKey;
    const ps = pieceStatus(CM, set, slotKey, nearMu, lv);
    const ownedMatch = CM.findOwnedSetPiece(state, set.id, slotKey);
    const ownedItem = ownedMatch && ownedMatch.item;

    const outcome = lastForgeResult && Array.isArray(lastForgeResult.items) && lastForgeResult.items.length
      ? `<div class="fg-outcome${lastForgeResult.hasHighlight ? " rare" : ""}">${lastForgeResult.hasHighlight ? "🌟" : "✓"} ${lastForgeResult.items.map((it) => `<b style="color:${getRarityMeta(it.rarity).color}">${escapeHtml(it.name)}</b>`).join(", ")}</div>`
      : "";

    const head = (sub) => `
      <div class="fg-detail-head">
        <div class="fg-detail-ico">${getArmorIconHtml(set.armorSheetCol, slotRow, 60)}</div>
        <div>
          <h4>${escapeHtml(pieceName)}</h4>
          <small>${sub}</small>
        </div>
        <span class="fg-state-chip ${ps.key}">${ps.label}</span>
      </div>`;

    // Peça já forjada (ou kit inicial): mostra a peça real e leva ao aprimoramento.
    if (ps.done || set.starterSet || !set.craftable) {
      if (!ownedItem) {
        return `${head(set.starterSet ? "Kit inicial" : `Nv.${set.unlockLevel}`)}
          <p class="fg-note">${set.starterSet ? "Esta peça do kit inicial já foi substituída por uma evolução." : "Esta peça foi forjada e depois evoluída para o próximo set."}</p>`;
      }
      const rm = getRarityMeta(ownedItem.rarity);
      const enh = Math.max(0, Number(ownedItem.enhanceLevel || 0));
      return `${head(`<span style="color:${rm.color}">${escapeHtml(rm.label)}</span>${enh ? ` · +${enh}` : ""} · ${ownedMatch.location === "equipment" || ps.key === "eq" ? "equipada" : "na mochila"}`)}
        ${outcome}
        <div class="fg-stats">${statLine(ownedItem)}</div>
        <p class="fg-note">${set.starterSet ? "O kit inicial não é forjado, mas pode ser aprimorado." : "Cada peça é forjada uma única vez. Para deixá-la mais forte, aprimore a raridade ou o nível."}</p>
        <button type="button" class="action-btn full fg-main-btn" data-fg-goto-upgrade="${escapeHtml(ownedItem.id)}">✨ Aprimorar esta peça</button>
        ${set.starterSet ? `<p class="fg-note small">O primeiro set forjável é <b>Dragão</b> (Nv.50).</p>` : ""}`;
    }

    const check = CM.canCraftPiece(state, set.id, slotKey, 1, { nearMu, playerLevel: lv });
    const fullCheck = CM.canCraftFullSet(state, set.id, { nearMu, playerLevel: lv });
    const rec = CM.getRecipe(set.id, slotKey);
    const minSt = CM.getPiecePreviewStats(set.id, slotKey, "uncommon");
    const maxSt = CM.getPiecePreviewStats(set.id, slotKey, "epic");
    const w = CM.getCraftRarityWeights();
    const eqItem = state.equipment ? state.equipment[slotKey] : null;
    const delta = (lbl, v, cur) => {
      const d = Math.round(v - Number(cur || 0));
      return `<span class="${d >= 0 ? "up" : "down"}">${lbl} ${d >= 0 ? "+" : ""}${fmt(d)}</span>`;
    };

    const prevInfo = typeof CM.findPreviousTierPiece === "function" ? CM.findPreviousTierPiece(state, set.id, slotKey) : { required: false };
    const prevRow = prevInfo && prevInfo.required
      ? `<li class="${prevInfo.found ? "ok" : "miss"}">
          ${getArmorIconHtml(prevInfo.prevSet.armorSheetCol, slotRow, 26)}
          <span class="fg-mat-name">${escapeHtml(prevInfo.prevPieceName)} <small>(evolui)</small></span>
          <span class="fg-mat-qty">${prevInfo.found ? "✓" : "0/1"}</span>
        </li>`
      : "";
    const matRows = Object.entries((rec && rec.materials) || {}).map(([matId, q]) => {
      const mat = CM.getMaterialById(matId);
      const need = Number(q || 1);
      const have = CM.getMaterialCount(state, matId);
      const ok = have >= need;
      return `<li class="${ok ? "ok" : "miss"}" title="${escapeHtml(mat ? mat.desc || "" : "")}">
          ${mat ? getMatIconHtml(mat.sheetCol, mat.sheetRow, 26) : ""}
          <span class="fg-mat-name">${escapeHtml(mat ? mat.name : matId)}</span>
          <span class="fg-mat-qty">${fmt(Math.min(have, need))}/${fmt(need)}</span>
        </li>`;
    }).join("");
    const goldNeed = rec ? Number(rec.goldCost || 0) : 0;
    const goldOk = Number(state.gold || 0) >= goldNeed;
    const btn = getPieceButtonState(CM, set, slotKey, check, false);
    const refinePlan = check.reasonCode === "no_materials" ? CM.planAutoRefine(state, set.id) : { ok: false };

    return `${head(`Nv.${set.unlockLevel} · Incomum ${w.uncommon}% · Raro ${w.rare}% · Épico ${w.epic}%`)}
      ${outcome}
      <div class="fg-stats">ATK <b>${fmt(minSt.atk)}–${fmt(maxSt.atk)}</b> · DEF <b>${fmt(minSt.def)}–${fmt(maxSt.def)}</b> · HP <b>${fmt(minSt.hp)}–${fmt(maxSt.hp)}</b></div>
      ${eqItem ? `<div class="fg-delta" title="Comparado com a peça mínima (Incomum)">vs. ${escapeHtml(eqItem.name)}: ${delta("ATK", minSt.atk, eqItem.atk)} ${delta("DEF", minSt.def, eqItem.def)} ${delta("HP", minSt.hp, eqItem.hp)}</div>` : ""}
      <div class="fg-sub">Materiais</div>
      <ul class="fg-mats">${prevRow}${matRows}</ul>
      <div class="fg-cost ${goldOk ? "ok" : "miss"}"><span>Custo</span><b>${fmt(goldNeed)} ouro</b></div>
      ${refinePlan.ok ? `<button type="button" class="fg-hint" data-fg-goto-refine="1">⚗️ Você tem material sobrando que pode ser refinado para cobrir parte do que falta →</button>` : ""}
      <button type="button" id="btn-craft-piece" class="action-btn full fg-main-btn craft-main-btn ${btn.cls}" ${btn.disabled ? "disabled" : ""} title="${escapeHtml(check.reason || "")}">${escapeHtml(btn.label)}</button>
      ${fullCheck.ok && (fullCheck.missingSlots || []).length > 1 ? `<button type="button" id="btn-craft-full-set" class="action-btn secondary full" ${isForging ? "disabled" : ""}>Forjar as ${fullCheck.missingSlots.length} peças restantes (${fmt(fullCheck.totalGoldCost || 0)} ouro)</button>` : ""}
    `;
  }

  function listUpgradeItems(CM) {
    const out = [];
    for (const slot of CM.SLOTS_ORDER) {
      const it = state.equipment && state.equipment[slot];
      if (it && it.id) out.push({ item: it, where: "eq" });
    }
    for (const it of Array.isArray(state.inventory) ? state.inventory : []) {
      if (it && it.id && it.slot && CM.SLOTS_ORDER.includes(it.slot)) out.push({ item: it, where: "bag" });
    }
    return out;
  }

  function renderUpgradeTab(CM, body) {
    const items = listUpgradeItems(CM);
    if (!items.find((e) => e.item.id === upgradeItemId)) upgradeItemId = items.length ? items[0].item.id : null;

    const list = items.map(({ item, where }) => {
      const rm = getRarityMeta(item.rarity);
      const set = item.setId ? CM.getSetById(item.setId) : null;
      const enh = Math.max(0, Number(item.enhanceLevel || 0));
      const up = CM.canUpgradeItemRarity(state, item);
      const en = CM.canEnhanceItem(state, item);
      const canDo = (up.ok || en.ok) && !isForging;
      return `
        <button type="button" class="fg-upg-item${item.id === upgradeItemId ? " selected" : ""}" data-fg-item="${escapeHtml(item.id)}" style="--rar:${rm.color}">
          ${set ? getArmorIconHtml(set.armorSheetCol, CM.SLOT_ROW_MAP[item.slot] ?? 0, 36) : `<span class="fg-ico-ph"></span>`}
          <span class="fg-upg-meta">
            <b>${escapeHtml(item.name)}${enh ? ` <span class="fg-enh">+${enh}</span>` : ""}</b>
            <small><span style="color:${rm.color}">${escapeHtml(rm.label)}</span> · ${where === "eq" ? "Equipada" : "Mochila"}</small>
          </span>
          ${canDo ? `<span class="fg-dot" title="Pode aprimorar"></span>` : ""}
        </button>`;
    }).join("");

    let detail = `<p class="fg-note">Nenhuma peça para aprimorar.</p>`;
    const found = upgradeItemId ? CM.findOwnedItemById(state, upgradeItemId) : null;
    if (found && found.item) {
      const it = found.item;
      const rm = getRarityMeta(it.rarity);
      const set = it.setId ? CM.getSetById(it.setId) : null;
      const enh = Math.max(0, Number(it.enhanceLevel || 0));
      const up = CM.canUpgradeItemRarity(state, it);
      const en = CM.canEnhanceItem(state, it);
      const preview = (p) => `ATK ${fmt(it.atk)} → <b class="up">${fmt(p.atk)}</b> · DEF ${fmt(it.def)} → <b class="up">${fmt(p.def)}</b> · HP ${fmt(it.hp)} → <b class="up">${fmt(p.hp)}</b>`;

      const rarBox = !up.nextRarity
        ? `<div class="fg-upg-box max"><div class="fg-upg-title">Raridade <span style="color:${rm.color}">${escapeHtml(rm.label)}</span></div><small>Raridade máxima.</small></div>`
        : (() => {
          const nm = getRarityMeta(up.nextRarity);
          const goldOk = Number(state.gold || 0) >= up.goldCost;
          return `<div class="fg-upg-box">
            <div class="fg-upg-title">Raridade <span style="color:${rm.color}">${escapeHtml(rm.label)}</span> → <span style="color:${nm.color}">${escapeHtml(nm.label)}</span></div>
            <div class="fg-upg-prev">${preview(up.preview)}</div>
            <button type="button" id="btn-craft-upgrade-rarity" class="action-btn full${goldOk ? "" : " miss"}" ${up.ok && !isForging ? "" : "disabled"} data-upg-item-id="${escapeHtml(it.id)}">⬆ Aprimorar raridade · ${fmt(up.goldCost)} ouro</button>
            ${!goldOk ? `<small class="miss-txt">Faltam ${fmt(up.missingGold || (up.goldCost - Number(state.gold || 0)))} de ouro</small>` : ""}
          </div>`;
        })();

      const enhBox = !en.nextLevel
        ? `<div class="fg-upg-box max"><div class="fg-upg-title">Nível +${enh}</div><small>Nível máximo de fortalecimento.</small></div>`
        : (() => {
          const goldOk = Number(state.gold || 0) >= en.goldCost;
          return `<div class="fg-upg-box">
            <div class="fg-upg-title">Fortalecer +${enh} → +${en.nextLevel} <small>(+8% por nível)</small></div>
            <div class="fg-upg-prev">${preview(en.preview)}</div>
            <button type="button" id="btn-craft-enhance" class="action-btn full${goldOk ? "" : " miss"}" ${en.ok && !isForging ? "" : "disabled"} data-enh-item-id="${escapeHtml(it.id)}">⚒ Fortalecer · ${fmt(en.goldCost)} ouro</button>
            ${!goldOk ? `<small class="miss-txt">Faltam ${fmt(en.missingGold || (en.goldCost - Number(state.gold || 0)))} de ouro</small>` : ""}
          </div>`;
        })();

      const outcome = lastForgeResult && Array.isArray(lastForgeResult.items) && lastForgeResult.items.some((x) => x && x.id === it.id)
        ? `<div class="fg-outcome${lastForgeResult.hasHighlight ? " rare" : ""}">✓ Aprimorado!</div>` : "";

      detail = `
        <div class="fg-detail-head">
          <div class="fg-detail-ico">${set ? getArmorIconHtml(set.armorSheetCol, CM.SLOT_ROW_MAP[it.slot] ?? 0, 60) : ""}</div>
          <div>
            <h4 style="color:${rm.color}">${escapeHtml(it.name)}${enh ? ` +${enh}` : ""}</h4>
            <small>${escapeHtml(rm.label)} · ${escapeHtml(SLOT_LABELS[it.slot] || it.slot)}${set ? ` · ${escapeHtml(set.name)}` : ""}</small>
          </div>
        </div>
        ${outcome}
        <div class="fg-stats">${statLine(it)}</div>
        ${rarBox}
        ${enhBox}
      `;
    }

    body.innerHTML = `
      <div class="fg-upg-grid">
        <section class="fg-panel fg-upg-list">
          <div class="fg-sub">Suas peças</div>
          ${list || `<p class="fg-note">Você ainda não tem peças.</p>`}
        </section>
        <section class="fg-panel fg-detail" id="craft-forge-stage">${detail}</section>
      </div>
    `;
    body.querySelectorAll("[data-fg-item]").forEach((b) => {
      b.onclick = () => { upgradeItemId = b.dataset.fgItem; lastForgeResult = null; render(); };
    });
    const btnUpg = el("btn-craft-upgrade-rarity");
    if (btnUpg) btnUpg.onclick = () => requestRarityUpgrade(btnUpg.dataset.upgItemId);
    const btnEnh = el("btn-craft-enhance");
    if (btnEnh) btnEnh.onclick = () => requestEnhanceItem(btnEnh.dataset.enhItemId);
  }

  function renderRefineTab(CM, body) {
    const lv = getPlayerLevel();
    const sets = CM.getSets().filter((s) => s.craftable && !s.starterSet);
    const cards = [];
    let totalSurplus = 0;
    let totalGold = 0;
    for (const s of sets) {
      const a = getSurplusActionable(CM, s.id);
      const st = a.st;
      const haveAny = st.rows.some((r) => r.have > 0);
      const isCurrent = s.id === pickDefaultSet(CM);
      if (!haveAny && !isCurrent) continue;
      totalSurplus += st.surplusCount;
      totalGold += st.surplusGold;
      const prog = CM.getSetCraftProgress(state, s.id);
      const prevS = CM.getPreviousCraftableSet(s.id);
      const status = st.completed
        ? "✓ Completo: tudo é excedente"
        : prevS && !CM.isSetCompleted(state, prevS.id)
          ? `🔒 Depois de ${prevS.name} · ${prog.craftedCount}/5`
          : lv < Number(s.unlockLevel || 1)
            ? `🔒 Nv.${s.unlockLevel} · ${prog.craftedCount}/5`
            : `Em andamento · ${prog.craftedCount}/5`;
      const chips = st.rows.map((r) => `
        <div class="fg-mat-chip${r.missing > 0 ? " miss" : ""}${r.surplus > 0 ? " extra" : ""}" title="${escapeHtml(`${r.mat.name}: possui ${r.have}${st.completed ? "" : `, precisa ${r.need}`}`)}">
          ${getMatIconHtml(r.mat.sheetCol, r.mat.sheetRow, 30)}
          <b>${fmt(r.have)}</b>
          <small>${st.completed ? `T${r.tier}` : `/${fmt(r.need)}`}</small>
          ${r.surplus > 0 && !st.completed ? `<em>+${fmt(r.surplus)}</em>` : ""}
        </div>`).join("");

      const actions = [];
      if (!st.completed) {
        if (a.refine.ok) {
          const made = a.refine.steps.map((x) => `+${x.count} ${escapeHtml(x.toMat.name)}`).join(", ");
          actions.push(`<button type="button" class="action-btn" data-fg-surplus="auto_refine" data-set="${escapeHtml(s.id)}" ${isForging ? "disabled" : ""}>⚗️ Refino automático <small>${made} · ${fmt(a.refine.goldCost)} ouro</small></button>`);
        } else if (st.missingCount > 0) {
          actions.push(`<span class="fg-note small">Refino 3→1: ainda não há excedente suficiente para cobrir o que falta.</span>`);
        }
      } else if (a.convert.ok) {
        const made = a.convert.steps.reduce((x, y) => x + y.count, 0);
        actions.push(`<button type="button" class="action-btn" data-fg-surplus="convert" data-set="${escapeHtml(s.id)}" ${isForging ? "disabled" : ""}>🔁 Converter para ${escapeHtml(a.convert.target.name)} <small>${a.convert.ratio}:1 · ${made} materiais · ${fmt(a.convert.goldCost)} ouro</small></button>`);
      } else if (st.surplusCount > 0 && a.convert.reasonCode === "no_target") {
        actions.push(`<span class="fg-note small">Todos os sets seguintes já estão completos.</span>`);
      }
      if (st.surplusCount > 0) {
        actions.push(`<button type="button" class="action-btn secondary" data-fg-surplus="sell" data-set="${escapeHtml(s.id)}" ${isForging ? "disabled" : ""}>💰 Vender excedente <small>+${fmt(st.surplusGold)} ouro</small></button>`);
      }

      cards.push(`
        <article class="fg-panel fg-refine-card${st.completed ? " done" : ""}" style="--set-accent:${s.color || "#d4a644"}">
          <header>
            ${getArmorIconHtml(s.armorSheetCol, 1, 30)}
            <div><b>${escapeHtml(s.name)}</b><small>${status}</small></div>
            ${st.surplusCount > 0 ? `<span class="fg-surplus-pill">${fmt(st.surplusCount)} sobrando</span>` : ""}
          </header>
          <div class="fg-mat-chips">${chips}</div>
          ${actions.length ? `<div class="fg-refine-actions">${actions.join("")}</div>` : ""}
        </article>`);
    }

    const protectChecked = state.craftAutoSellProtect !== false;
    body.innerHTML = `
      <div class="fg-refine-top">
        <div>
          <b>Materiais sobrando</b>
          <small>${totalSurplus > 0 ? `${fmt(totalSurplus)} material(is) além do que suas próximas peças precisam (vale ${fmt(totalGold)} ouro na venda).` : "Nada sobrando no momento: tudo que você tem ainda será usado."}</small>
        </div>
        <label class="fg-toggle" title="Quando ligado, o bot não vende materiais de forja automaticamente">
          <input type="checkbox" id="craft-autosell-protect" ${protectChecked ? "checked" : ""} />
          <span>Bot não vende materiais</span>
        </label>
      </div>
      <p class="fg-note small fg-refine-help"><b>Refino automático</b>: transforma 3 materiais de um tier em 1 do tier acima, só o necessário para as peças que faltam. <b>Converter</b>: depois que um set fica completo, troca o material dele pelo do próximo set. <b>Vender</b>: só vende o que já não tem uso.</p>
      <div class="fg-refine-list">${cards.join("") || `<p class="fg-note">Você ainda não tem materiais de forja.</p>`}</div>
    `;
    body.querySelectorAll("[data-fg-surplus]").forEach((b) => {
      b.onclick = () => requestSurplus(b.dataset.set, b.dataset.fgSurplus);
    });
    const chk = el("craft-autosell-protect");
    if (chk) {
      chk.onchange = (e) => {
        state.craftAutoSellProtect = Boolean(e.target.checked);
        if (window.NetworkSync) window.NetworkSync.saveLocal(state);
      };
    }
  }

  function init(initialState) {
    state = initialState;

    const repairBtn = el("btn-fg-repair");
    if (repairBtn) {
      repairBtn.addEventListener("click", () => {
        close();
        if (window.MetaUI && window.MetaUI.openArmorRepair) window.MetaUI.openArmorRepair();
      });
    }
    const closeBtn = el("btn-close-craft");
    if (closeBtn) closeBtn.onclick = close;
    const modal = el("modal-craft");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) close();
      });
    }
    const topBtn = el("btn-top-craft");
    if (topBtn) {
      topBtn.addEventListener("click", () => toggle({ viaNpc: false }));
    }
    if (modal) {
      modal.querySelectorAll("[data-fg-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeTab = btn.dataset.fgTab;
          lastForgeResult = null;
          render();
        });
      });
    }
    const histBtn = el("btn-craft-history-toggle");
    if (histBtn) {
      histBtn.addEventListener("click", () => {
        historyOpen = !historyOpen;
        renderHistoryDrawer();
      });
    }

    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.key === "Escape" && isOpen()) {
        if (pendingConfirm) {
          pendingConfirm = null;
          renderConfirmOverlay();
        } else {
          close();
        }
        return;
      }
      const cfg = window.CraftManager ? window.CraftManager.getConfig().setsCfg : null;
      const shortcut = ((cfg && cfg.shortcutKey) || "k").toLowerCase();
      if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === shortcut) {
        e.preventDefault();
        toggle({ viaNpc: false });
      }
    });

    updateHudBadge();
  }

  return { init, open, close, toggle, isOpen, render, updateHudBadge };
})();
