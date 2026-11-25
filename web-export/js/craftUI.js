window.CraftUI = (function () {
  "use strict";

  let state = null;
  let selectedSetId = "dragon";
  let selectedSlotKey = "helm";
  let craftQty = 1;
  let viaNpc = false;
  let isForging = false;
  let historyOpen = false;
  let lastDialogueText = "";
  let lastDialogueTone = "normal";
  let lastForgeResult = null;
  let pendingConfirm = null;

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
        setDialogue(`Conjunto forjado com sucesso! ${res.items.length} peça(s) adicionada(s) à Mochila.`, "epic");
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
      matsSummary: [`${check.currentLabel} → ${check.nextLabel}`]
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

  async function executeTransmute(setId, fromTier) {
    if (isForging || !setId) return;
    const CM = window.CraftManager;
    if (!CM || !state || typeof CM.canTransmuteMaterial !== "function") return;

    const preCheck = CM.canTransmuteMaterial(state, setId, fromTier, 1);
    if (!preCheck.ok) {
      setDialogue(preCheck.reason || "Não foi possível transmutar o material.", "warn");
      render();
      return;
    }

    isForging = true;
    render();

    try {
      let res = null;
      const net = window.NetworkSync;
      const auth = net && net.getAuthState ? net.getAuthState() : null;

      if (net && net.transmuteMaterialRemote && auth && auth.onlineMode && auth.token) {
        try {
          const remote = await net.transmuteMaterialRemote(setId, fromTier, 1);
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
            setDialogue(err.message || "Transmutação rejeitada pelo servidor.", "warn");
            return;
          }
        }
      }

      if (!res) {
        res = CM.transmuteMaterial(state, setId, fromTier, 1);
      }

      if (!res || !res.ok) {
        setDialogue((res && res.reason) || "Transmutação indisponível.", "warn");
        return;
      }

      if (window.GameLog) {
        window.GameLog(`⚗️ Transmutado: ${res.consumedCount}x ${res.fromMatName} → ${res.gainedCount}x ${res.toMatName} (-${fmt(res.goldSpent)} Ouro)`, "loot");
      }
      setDialogue(`Transmutação concluída! ${res.consumedCount}x ${res.fromMatName} refinados em ${res.gainedCount}x ${res.toMatName}.`, "success");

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
      matsSummary: [`+${check.currentLevel} → +${check.nextLevel}`]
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

    const isSpecial = mode === "full_set" || Number(activeSet.unlockLevel || 1) >= 150;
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

    pendingConfirm = { mode, qtyToUse: 1, title, desc, goldCost: check.totalGoldCost, matsSummary };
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
          <span>♈ Confirmação de Forja</span>
          <button type="button" class="close-modal-btn" id="btn-craft-confirm-cancel-x">✕</button>
        </div>
        <h4>${escapeHtml(pendingConfirm.title)}</h4>
        <p>${escapeHtml(pendingConfirm.desc)}</p>
        <div class="craft-confirm-costs">
          <div><b>Moedas:</b> ${fmt(pendingConfirm.goldCost)} 💰</div>
          <div><b>Materiais:</b> ${escapeHtml(pendingConfirm.matsSummary.join(" • "))}</div>
        </div>
        <div class="craft-confirm-actions">
          <button type="button" id="btn-craft-confirm-no" class="action-btn secondary">Cancelar</button>
          <button type="button" id="btn-craft-confirm-yes" class="action-btn">⚒ Confirmar Forja</button>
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

  function renderUpgradeBoxHtml(CM, targetItem) {
    if (!targetItem) return "";
    const upCheck = CM.canUpgradeItemRarity(state, targetItem);
    const enhCheck = CM.canEnhanceItem(state, targetItem);
    const curMeta = getRarityMeta(targetItem.rarity);
    const curEnh = Math.max(0, Number(targetItem.enhanceLevel || 0));

    let rarityBlock = "";
    if (!upCheck.nextRarity) {
      rarityBlock = `
        <div class="craft-upgrade-head">
          <strong>✨ Raridade Máxima</strong>
          <span class="craft-upg-badge" style="color:${curMeta.color};border-color:${curMeta.color};">${escapeHtml(curMeta.label)}</span>
        </div>
        <small>${escapeHtml(targetItem.name)} já atingiu o grau máximo Lendário!</small>
      `;
    } else {
      const nextMeta = getRarityMeta(upCheck.nextRarity);
      const goldOk = (state.gold || 0) >= upCheck.goldCost;
      rarityBlock = `
        <div class="craft-upgrade-head">
          <strong>✨ Aprimorar Raridade (${escapeHtml(targetItem.name)})</strong>
          <div class="craft-upg-chain">
            <span class="craft-upg-badge" style="color:${curMeta.color};border-color:${curMeta.color};">${escapeHtml(curMeta.label)}</span>
            <span>→</span>
            <span class="craft-upg-badge" style="color:${nextMeta.color};border-color:${nextMeta.color};">${escapeHtml(nextMeta.label)}</span>
          </div>
        </div>
        <div class="craft-upg-stats">
          <span>ATK ${targetItem.atk} → <b class="up">${upCheck.preview.atk}</b></span>
          <span>DEF ${targetItem.def} → <b class="up">${upCheck.preview.def}</b></span>
          <span>HP ${targetItem.hp} → <b class="up">${upCheck.preview.hp}</b></span>
        </div>
        <button type="button" id="btn-craft-upgrade-rarity" class="action-btn full craft-upg-btn${goldOk ? "" : " miss"}" ${upCheck.ok && !isForging ? "" : "disabled"} data-upg-item-id="${escapeHtml(targetItem.id)}">
          ⬆ Aprimorar para ${escapeHtml(nextMeta.label)} (${fmt(upCheck.goldCost)} 💰)
        </button>
        ${!goldOk ? `<small class="miss-txt">Faltam ${fmt(upCheck.missingGold || 0)} moedas de Ouro</small>` : ""}
      `;
    }

    let enhanceBlock = "";
    if (!enhCheck.nextLevel) {
      enhanceBlock = `
        <div class="craft-upgrade-head" style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,213,79,0.2);">
          <strong>⚒ Fortalecimento Máximo</strong>
          <span class="craft-upg-badge" style="color:#4de89f;border-color:#4de89f;">+${curEnh} (+${curEnh * 8}%)</span>
        </div>
      `;
    } else {
      const enhGoldOk = (state.gold || 0) >= enhCheck.goldCost;
      enhanceBlock = `
        <div class="craft-upgrade-head" style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,213,79,0.2);">
          <strong>⚒ Fortalecer Peça (+${curEnh} → +${enhCheck.nextLevel})</strong>
          <span class="craft-upg-badge" style="color:#52c4ff;border-color:#52c4ff;">+${enhCheck.nextLevel * 8}% Poder</span>
        </div>
        <div class="craft-upg-stats">
          <span>ATK ${targetItem.atk} → <b class="up">${enhCheck.preview.atk}</b></span>
          <span>DEF ${targetItem.def} → <b class="up">${enhCheck.preview.def}</b></span>
          <span>HP ${targetItem.hp} → <b class="up">${enhCheck.preview.hp}</b></span>
        </div>
        <button type="button" id="btn-craft-enhance" class="action-btn full craft-upg-btn${enhGoldOk ? "" : " miss"}" ${enhCheck.ok && !isForging ? "" : "disabled"} data-enh-item-id="${escapeHtml(targetItem.id)}">
          ⚒ Fortalecer +${enhCheck.nextLevel} (${fmt(enhCheck.goldCost)} 💰)
        </button>
        ${!enhGoldOk ? `<small class="miss-txt">Faltam ${fmt(enhCheck.missingGold || 0)} moedas</small>` : ""}
      `;
    }

    return `<div class="craft-upgrade-box${!upCheck.nextRarity && !enhCheck.nextLevel ? " max" : ""}">${rarityBlock}${enhanceBlock}</div>`;
  }

  function render() {
    const modal = el("modal-craft");
    if (!modal || !state || !window.CraftManager) return;
    const CM = window.CraftManager;
    CM.ensureState(state);

    const sets = CM.getSets();
    const lv = getPlayerLevel();
    const nearMu = isNearMu() || viaNpc;

    if (!CM.getSetById(selectedSetId) && sets.length > 0) {
      selectedSetId = (sets.find((s) => s.craftable) || sets[0]).id;
    }
    const activeSet = CM.getSetById(selectedSetId) || sets[0];
    const eqCounts = CM.getEquippedSetCounts(state);
    const rarityWeights = CM.getCraftRarityWeights();

    // Header stats
    const hGold = el("craft-head-gold");
    const hBag = el("craft-head-bag");
    const hTotal = el("craft-head-total");
    const invLen = Array.isArray(state.inventory) ? state.inventory.length : 0;
    if (hGold) hGold.textContent = fmt(state.gold || 0);
    if (hBag) hBag.textContent = CM.MAX_INVENTORY_SLOTS >= 9999 ? `∞ (${invLen})` : `${invLen}/${CM.MAX_INVENTORY_SLOTS}`;
    if (hTotal) hTotal.textContent = String(state.craftStats?.totalCrafted || 0);

    // 1. Diálogo de Mu de Áries
    const dlgEl = el("craft-mu-dialogue");
    if (dlgEl) {
      dlgEl.textContent = lastDialogueText;
      dlgEl.dataset.tone = lastDialogueTone;
    }

    renderHistoryDrawer();

    // 2. ÁREA ESQUERDA — CONSTELAÇÕES E CONJUNTOS
    const setsListEl = el("craft-sets-list");
    if (setsListEl) {
      setsListEl.innerHTML = "";
      for (const s of sets) {
        const prog = CM.getSetCraftProgress(state, s.id);
        const ownedMap = CM.getOwnedSetSlotMap(state, s.id);
        const craftedCount = s.starterSet ? CM.SLOTS_ORDER.filter((sl) => ownedMap[sl]).length : prog.craftedCount;
        const eqCount = eqCounts[s.id] || 0;
        const prevSet = CM.getPreviousCraftableSet(s.id);
        const prevDone = !prevSet || CM.isSetCompleted(state, prevSet.id);
        const levelLocked = s.craftable && lv < Number(s.unlockLevel || 1);
        const lockedByPrev = s.craftable && !prevDone;
        const locked = levelLocked || lockedByPrev;
        const completed = s.craftable && prog.completed;
        const canAny = s.craftable && !locked && !completed && CM.SLOTS_ORDER.some((sl) => CM.canCraftPiece(state, s.id, sl, 1, { nearMu, playerLevel: lv }).ok);

        const statusTag = s.starterSet
          ? "Inicial"
          : completed
            ? "✓ Concluído"
            : lockedByPrev
              ? `🔒 ${prevSet.name}`
              : levelLocked
                ? `🔒 Nv.${s.unlockLevel}`
                : canAny
                  ? "Forjável!"
                  : "Disponível";
        const statusCls = s.starterSet ? "starter" : completed ? "complete" : locked ? "locked" : canAny ? "ready" : "open";
        const rarityTag = s.starterSet ? "Inicial • Aprimorável" : "Incomum–Lendário";
        const sigil = CONSTELLATION_SIGILS[s.id] || CONSTELLATION_SIGILS.pegasus;

        const pipsHtml = CM.SLOTS_ORDER.map((sl) => {
          const isEq = state.equipment && state.equipment[sl]?.setId === s.id;
          const isCraft = s.starterSet ? ownedMap[sl] : prog.craftedMap[sl];
          return `<span class="craft-pip${isEq ? " eq" : isCraft ? " own" : ""}"></span>`;
        }).join("");

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `craft-set-card${s.id === activeSet.id ? " active" : ""}${locked ? " is-locked" : ""}${completed ? " is-complete" : ""}`;
        btn.style.setProperty("--set-accent", s.color || "#d4a644");
        btn.innerHTML = `
          <div class="craft-set-ico-wrap">
            ${getArmorIconHtml(s.armorSheetCol, 1, 36)}
            <span class="craft-const-sigil" title="${escapeHtml(s.constellation || s.name)}">${sigil}</span>
          </div>
          <div class="craft-set-meta">
            <div class="craft-set-title-row">
              <strong>${escapeHtml(s.name)}</strong>
              <span class="craft-status-pill ${statusCls}">${statusTag}</span>
            </div>
            <div class="craft-set-sub-row">
              <span class="craft-rarity-chip ${s.starterSet ? "starter" : "crafted"}">${rarityTag}</span>
              <span>${craftedCount}/5 peças${eqCount > 0 ? ` • ${eqCount} eq.` : ""}</span>
            </div>
            <div class="craft-set-pips" aria-hidden="true">${pipsHtml}</div>
          </div>
        `;
        btn.onclick = () => {
          selectedSetId = s.id;
          craftQty = 1;
          lastForgeResult = null;
          render();
        };
        setsListEl.appendChild(btn);
      }
    }

    // 3. ÁREA CENTRAL — VISUALIZAÇÃO DO CONJUNTO
    const centerEl = el("craft-set-center");
    if (centerEl && activeSet) {
      const prog = CM.getSetCraftProgress(state, activeSet.id);
      const ownedMap = CM.getOwnedSetSlotMap(state, activeSet.id);
      const craftedCount = activeSet.starterSet ? CM.SLOTS_ORDER.filter((sl) => ownedMap[sl]).length : prog.craftedCount;
      const eqCount = eqCounts[activeSet.id] || 0;
      const prevSet = CM.getPreviousCraftableSet(activeSet.id);
      const prevDone = !prevSet || CM.isSetCompleted(state, prevSet.id);
      const levelLocked = activeSet.craftable && lv < Number(activeSet.unlockLevel || 1);
      const lockedByPrev = activeSet.craftable && !prevDone;
      const setCompleted = activeSet.craftable && prog.completed;
      const powerLv = Number(activeSet.powerLevel || (Number(activeSet.unlockLevel || 1) + Number(CM.getConfig().setsCfg?.powerBonusLevel ?? 50)));
      const setSigil = CONSTELLATION_SIGILS[activeSet.id] || CONSTELLATION_SIGILS.pegasus;
      const progressPct = Math.round((craftedCount / 5) * 100);

      const pedestalHtml = CM.SLOTS_ORDER.map((slotKey) => {
        const row = CM.SLOT_ROW_MAP[slotKey] ?? 0;
        const isEq = state.equipment && state.equipment[slotKey]?.setId === activeSet.id;
        const isCraft = activeSet.starterSet ? ownedMap[slotKey] : prog.craftedMap[slotKey];
        const cls = isEq ? "eq" : isCraft ? "own" : "miss";
        const stateLbl = isEq ? "Equipado" : isCraft ? "Concluído" : "Falta";
        return `
          <button type="button" class="craft-pedestal-slot ${cls}${selectedSlotKey === slotKey ? " selected" : ""}" data-craft-slot="${slotKey}" title="${escapeHtml(SLOT_LABELS[slotKey] || slotKey)} • ${stateLbl}">
            ${getArmorIconHtml(activeSet.armorSheetCol, row, 34)}
            <span class="craft-ped-tag">${stateLbl}</span>
          </button>
        `;
      }).join("");

      const slotsHtml = CM.SLOTS_ORDER.map((slotKey) => {
        const pieceName = (activeSet.slotNames && activeSet.slotNames[slotKey]) || slotKey;
        const row = CM.SLOT_ROW_MAP[slotKey] ?? 0;
        const isCraft = activeSet.starterSet ? ownedMap[slotKey] : prog.craftedMap[slotKey];
        const isEquipped = state.equipment && state.equipment[slotKey]?.setId === activeSet.id;
        const canPiece = activeSet.craftable && !isCraft && CM.canCraftPiece(state, activeSet.id, slotKey, 1, { nearMu, playerLevel: lv }).ok;

        const minSt = CM.getPiecePreviewStats(activeSet.id, slotKey, activeSet.starterSet ? "common" : "uncommon");
        const maxSt = CM.getPiecePreviewStats(activeSet.id, slotKey, activeSet.starterSet ? "common" : "epic");
        const atkTxt = activeSet.starterSet ? `${minSt.atk}` : `${minSt.atk}–${maxSt.atk}`;
        const defTxt = activeSet.starterSet ? `${minSt.def}` : `${minSt.def}–${maxSt.def}`;

        return `
          <button type="button" class="craft-piece-row${selectedSlotKey === slotKey ? " active" : ""}${isCraft ? " is-done" : ""}" data-craft-slot="${slotKey}">
            <div class="craft-piece-ico-box">${getArmorIconHtml(activeSet.armorSheetCol, row, 42)}</div>
            <div class="craft-piece-info">
              <div class="craft-piece-name-line">
                <strong>${escapeHtml(pieceName)}</strong>
                <span class="craft-lv-tag">Nv.${activeSet.unlockLevel}</span>
              </div>
              <small>Poder ${powerLv} • ATK ${atkTxt} • DEF ${defTxt}</small>
            </div>
            <div class="craft-piece-badges">
              <span class="craft-badge-pill ${isCraft || isEquipped ? "crafted" : "missing"}">${isCraft || isEquipped ? "✓ Concluído" : "Falta"}</span>
              <span class="craft-piece-state ${isEquipped ? "eq" : isCraft ? "own" : canPiece ? "ready" : ""}">
                ${isEquipped ? "★ Equipado" : isCraft ? "✓ Forjado (1/1)" : canPiece ? "⚡ Pronto" : "—"}
              </span>
            </div>
          </button>
        `;
      }).join("");

      const sb = activeSet.setBonuses || {};
      const renderBonusTier = (needCount, icon, tierObj, fallbackTitle) => {
        const active = eqCount >= needCount;
        const text = (tierObj && tierObj.label) || fallbackTitle;
        return `
          <div class="craft-bonus-card${active ? " active" : ""}">
            <span class="craft-bonus-ico">${icon}</span>
            <div class="craft-bonus-copy">
              <div class="craft-bonus-head">
                <strong>${needCount} Peças Equipadas</strong>
                <span class="craft-bonus-state">${active ? "✓ Ativo" : `(${eqCount}/${needCount})`}</span>
              </div>
              <p>${escapeHtml(text)}</p>
            </div>
          </div>
        `;
      };

      centerEl.innerHTML = `
        <div class="craft-set-banner" style="--set-accent:${activeSet.color};border-color:${activeSet.color}">
          <div class="craft-banner-top">
            <div class="craft-banner-crest">
              <span class="craft-banner-sigil">${setSigil}</span>
              ${getArmorIconHtml(activeSet.armorSheetCol, 1, 52)}
            </div>
            <div class="craft-banner-text">
              <div class="craft-banner-title-row">
                <h4 style="color:${activeSet.color};margin:0;">Armadura de ${escapeHtml(activeSet.name)}</h4>
                <span class="craft-eq-counter">${setCompleted ? "✓ CONCLUÍDO" : `${eqCount}/5 equipadas`}</span>
              </div>
              <div class="craft-banner-chips">
                <span class="craft-mini-chip">Constelação: ${escapeHtml(activeSet.constellation || activeSet.name)}</span>
                <span class="craft-mini-chip">Raridade: ${activeSet.starterSet ? "Inicial (Aprimorável)" : "Incomum–Lendário"}</span>
                <span class="craft-mini-chip">Requer Nv.${activeSet.unlockLevel}</span>
              </div>
              <p class="craft-set-desc">${escapeHtml(activeSet.desc || "")}</p>
            </div>
          </div>
          <div class="craft-set-progress-wrap">
            <div class="craft-set-progress-head">
              <span>Progresso de Fabricação do Conjunto (Peças Únicas)</span>
              <b>${craftedCount}/5 peças (${progressPct}%)</b>
            </div>
            <div class="craft-progress-track">
              <div class="craft-progress-fill" style="width:${progressPct}%;background:${activeSet.color};"></div>
            </div>
          </div>
        </div>

        <div class="craft-pedestal-box" aria-label="Visualização das peças equipadas e faltantes">
          <div class="craft-pedestal-head">
            <span>Armadura Montada</span>
            <small><b class="leg-eq">■ Equipado</b> • <b class="leg-own">■ Concluído</b> • <b class="leg-miss">□ Falta</b></small>
          </div>
          <div class="craft-pedestal-grid">${pedestalHtml}</div>
        </div>

        ${lockedByPrev ? `<div class="craft-lock-alert">🔒 Bloqueado: conclua todas as 5 peças do conjunto anterior (<b>${escapeHtml(prevSet.name)}</b>) para liberar este conjunto.</div>` : (levelLocked ? `<div class="craft-lock-alert">🔒 Desbloqueia no nível ${activeSet.unlockLevel} (seu nível atual: ${lv}).</div>` : "")}

        <div class="craft-pieces-list">${slotsHtml}</div>

        <div class="craft-bonuses-box">
          <div class="craft-bonuses-title">✦ Bônus da Constelação (${eqCount}/5 equipadas)</div>
          ${renderBonusTier(2, "🛡️", sb.twoPieces, "2 peças")}
          ${renderBonusTier(3, "⚔️", sb.threePieces, "3 peças")}
          ${renderBonusTier(5, "✨", sb.fivePieces, "5 peças")}
        </div>
      `;

      centerEl.querySelectorAll("[data-craft-slot]").forEach((btn) => {
        btn.onclick = () => {
          selectedSlotKey = btn.dataset.craftSlot;
          render();
        };
      });
    }

    // 4. ÁREA DIREITA — FABRICAÇÃO & APRIMORAMENTO DE RARIDADE
    const rightEl = el("craft-recipe-panel");
    if (rightEl && activeSet) {
      const slotRow = CM.SLOT_ROW_MAP[selectedSlotKey] ?? 0;
      const pieceName = (activeSet.slotNames && activeSet.slotNames[selectedSlotKey]) || selectedSlotKey;
      const eqItem = state.equipment ? state.equipment[selectedSlotKey] : null;
      const ownedPieceMatch = CM.findOwnedSetPiece(state, activeSet.id, selectedSlotKey);
      const upgradeTargetItem = (ownedPieceMatch && ownedPieceMatch.item) || eqItem;
      const isCrafted = activeSet.starterSet ? Boolean(ownedPieceMatch) : CM.isPieceCrafted(state, activeSet.id, selectedSlotKey);
      const upgradeHtml = renderUpgradeBoxHtml(CM, upgradeTargetItem);

      if (!activeSet.craftable || activeSet.starterSet) {
        const stPreview = CM.getPiecePreviewStats(activeSet.id, selectedSlotKey, "common");
        rightEl.innerHTML = `
          <div id="craft-forge-stage" class="craft-forge-stage" style="--set-accent:${activeSet.color};">
            <div class="craft-stage-preview">${getArmorIconHtml(activeSet.armorSheetCol, slotRow, 64)}</div>
            <div class="craft-stage-meta">
              <h4 style="margin:0;">${escapeHtml(pieceName)}</h4>
              <small>Conjunto Inicial de Atena • Nv.1</small>
              <div class="craft-stage-stats">
                <span>Poder ${stPreview.powerLv}</span>
                <span>ATK ~${stPreview.atk}</span>
                <span>DEF ~${stPreview.def}</span>
                <span>HP ~${stPreview.hp}</span>
                <span>+${(stPreview.hpRegenPct * 100).toFixed(2)}% HP/s</span>
                <span>+${(stPreview.cosmoRegenPct * 100).toFixed(2)}% Cosmo/s</span>
              </div>
            </div>
          </div>
          ${upgradeHtml}
          <div class="craft-starter-note">
            O conjunto de <b>Pégaso</b> é o único kit inicial — já vem equipado no personagem até o nível 99. Você pode <b>aprimorar a raridade</b> das suas peças com Ouro acima, ou selecionar <b>Dragão (Nv.100+)</b> para forjar novos conjuntos em sequência!
          </div>
          <button type="button" class="action-btn full" disabled>⛔ Fabricação indisponível (Kit Inicial)</button>
        `;
        const btnUpg = el("btn-craft-upgrade-rarity");
        if (btnUpg) btnUpg.onclick = () => requestRarityUpgrade(btnUpg.dataset.upgItemId);
        const btnEnh = el("btn-craft-enhance");
        if (btnEnh) btnEnh.onclick = () => requestEnhanceItem(btnEnh.dataset.enhItemId);
      } else {
        const rec = CM.getRecipe(activeSet.id, selectedSlotKey);
        const check = CM.canCraftPiece(state, activeSet.id, selectedSlotKey, 1, { nearMu, playerLevel: lv });
        const fullCheck = CM.canCraftFullSet(state, activeSet.id, { nearMu, playerLevel: lv });
        const minSt = CM.getPiecePreviewStats(activeSet.id, selectedSlotKey, "uncommon");
        const maxSt = CM.getPiecePreviewStats(activeSet.id, selectedSlotKey, "epic");

        const deltaStr = (lbl, est, cur) => {
          const d = est - (cur || 0);
          return `<span class="craft-cmp-chip">${lbl} ~${est} <b class="${d >= 0 ? "up" : "down"}">(${d >= 0 ? "+" : ""}${d})</b></span>`;
        };

        const matEntries = Object.entries((rec && rec.materials) || {});
        let readyMatTypes = 0;
        const matsHtml = matEntries.map(([matId, baseNeed]) => {
          const mat = CM.getMaterialById(matId);
          const need = Number(baseNeed || 1);
          const have = CM.getMaterialCount(state, matId);
          const missing = Math.max(0, need - have);
          const enough = have >= need;
          if (enough) readyMatTypes++;
          const rKey = mat?.rarity || "common";
          const rMeta = getRarityMeta(rKey);
          return `
            <div class="craft-mat-row ${enough ? "ok" : "miss"}" data-rarity="${escapeHtml(rKey)}">
              ${mat ? getMatIconHtml(mat.sheetCol, mat.sheetRow, 36) : ""}
              <div class="craft-mat-info">
                <div class="craft-mat-name-line">
                  <strong>${escapeHtml(mat ? mat.name : matId)}</strong>
                  <span class="craft-mat-rarity" style="color:${rMeta.color};">${escapeHtml(rMeta.label)}</span>
                </div>
                <small>Dropa Nv.${activeSet.dropMinLevel}–${activeSet.dropMaxLevel} • Possui: <b>${have}</b> • Nec.: <b>${need}</b>${missing > 0 ? ` • <span class="miss-txt">Faltam: ${missing}</span>` : ""}</small>
              </div>
              <span class="craft-mat-count ${enough ? "ok" : "miss"}">${have} / ${need}</span>
            </div>
          `;
        }).join("");

        const prevPieceInfo = typeof CM.findPreviousTierPiece === "function"
          ? CM.findPreviousTierPiece(state, activeSet.id, selectedSlotKey)
          : { required: false };
        const prevPieceRowHtml = (prevPieceInfo && prevPieceInfo.required)
          ? `<div class="craft-mat-row ${prevPieceInfo.found ? "ok" : "miss"}" data-rarity="rare">
              ${getArmorIconHtml(prevPieceInfo.prevSet.armorSheetCol, slotRow, 36)}
              <div class="craft-mat-info">
                <div class="craft-mat-name-line">
                  <strong>${escapeHtml(prevPieceInfo.prevPieceName)}</strong>
                  <span class="craft-mat-rarity" style="color:${prevPieceInfo.prevSet.color || "#ffd54f"};">Peça Anterior (Consumida)</span>
                </div>
                <small>${prevPieceInfo.found ? (prevPieceInfo.source === "equipment" ? "Equipada no personagem (será substituída pela evolução)" : "Na Mochila (será consumida na forja)") : `Necessário possuir ${escapeHtml(prevPieceInfo.prevPieceName)} para evoluir`}</small>
              </div>
              <span class="craft-mat-count ${prevPieceInfo.found ? "ok" : "miss"}">${prevPieceInfo.found ? "1 / 1" : "0 / 1"}</span>
            </div>`
          : "";

        const recipePct = matEntries.length > 0 ? Math.round((readyMatTypes / matEntries.length) * 100) : 100;
        const goldNeed = rec ? Number(rec.goldCost || 0) : 0;
        const goldOk = (state.gold || 0) >= goldNeed;
        const protectChecked = state.craftAutoSellProtect !== false;
        const btnState = getPieceButtonState(CM, activeSet, selectedSlotKey, check, isCrafted);

        const lastOutcomeHtml = lastForgeResult && Array.isArray(lastForgeResult.items) && lastForgeResult.items.length > 0
          ? `<div class="craft-outcome-banner${lastForgeResult.hasHighlight ? " rare" : ""}">
              <span>${lastForgeResult.hasHighlight ? "🌟 Despertar!" : "✓ Concluído:"}</span>
              <b>${lastForgeResult.items.map((it) => `${escapeHtml(it.name)} (${escapeHtml(getRarityMeta(it.rarity).label)})`).join(", ")}</b>
            </div>`
          : "";

        let transmuteHtml = "";
        if (typeof CM.getTransmuteInfo === "function") {
          const transRows = [1, 2, 3, 4].map((t) => {
            const trCheck = CM.canTransmuteMaterial(state, activeSet.id, t, 1);
            const info = trCheck.info || CM.getTransmuteInfo(activeSet.id, t);
            if (!info) return "";
            const haveFrom = CM.getMaterialCount(state, info.fromMat.id);
            const canDo = trCheck.ok && !isForging;
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 0;border-top:1px solid rgba(255,255,255,0.06);">
                <span style="font-size:11px;line-height:1.25;">
                  <b>${info.ratio}×</b> ${escapeHtml(info.fromMat.name)} <span style="opacity:.7">(${haveFrom})</span> → <b>1×</b> ${escapeHtml(info.toMat.name)}
                </span>
                <button type="button" class="action-btn secondary" style="padding:3px 8px;font-size:11px;white-space:nowrap;" data-transmute-tier="${t}" ${canDo ? "" : "disabled"} title="${escapeHtml(trCheck.reason || "")}">
                  ⚗️ Fundir (${fmt(info.goldCost)} 💰)
                </button>
              </div>
            `;
          }).filter(Boolean).join("");
          if (transRows) {
            transmuteHtml = `
              <div class="craft-compare-box" style="margin-top:8px;">
                <div class="craft-cmp-title">⚗️ Refinar Materiais Sobrando (3 → 1 superior)</div>
                ${transRows}
              </div>
            `;
          }
        }

        rightEl.innerHTML = `
          <div id="craft-forge-stage" class="craft-forge-stage" style="--set-accent:${activeSet.color};">
            <div class="craft-stage-preview">${getArmorIconHtml(activeSet.armorSheetCol, slotRow, 64)}</div>
            <div class="craft-stage-meta">
              <div class="craft-stage-title-row">
                <h4 style="margin:0;">${escapeHtml(pieceName)}</h4>
                <span class="craft-lv-tag">Nv.${activeSet.unlockLevel}+</span>
              </div>
              <div class="craft-stage-stats">
                <span>Poder ${minSt.powerLv}</span>
                <span>ATK ${minSt.atk}–${maxSt.atk}</span>
                <span>DEF ${minSt.def}–${maxSt.def}</span>
                <span>HP ${minSt.hp}–${maxSt.hp}</span>
                <span>Regen ${(minSt.hpRegenPct * 100).toFixed(2)}%–${(maxSt.hpRegenPct * 100).toFixed(2)}% HP/s</span>
                <span>Regen ${(minSt.cosmoRegenPct * 100).toFixed(2)}%–${(maxSt.cosmoRegenPct * 100).toFixed(2)}% Cosmo/s</span>
              </div>
              <div class="craft-chance-pills" title="Chances iniciais ao forjar (aprimore até Lendário com Ouro)">
                <span class="ch-pill unc">Incomum ${rarityWeights.uncommon}%</span>
                <span class="ch-pill rar">Raro ${rarityWeights.rare}%</span>
                <span class="ch-pill epi">Épico ${rarityWeights.epic}%</span>
              </div>
            </div>
          </div>

          ${lastOutcomeHtml}
          ${upgradeHtml}

          <div class="craft-compare-box">
            <div class="craft-cmp-title">Comparação vs. equipado (${eqItem ? escapeHtml(eqItem.name) : "Slot vazio"})</div>
            <div class="craft-cmp-row">
              ${deltaStr("ATK", minSt.atk, eqItem?.atk)}
              ${deltaStr("DEF", minSt.def, eqItem?.def)}
              ${deltaStr("HP", minSt.hp, eqItem?.hp)}
            </div>
          </div>

          <div class="craft-recipe-progress">
            <div class="craft-set-progress-head">
              <span>Materiais Necessários (Forja Única 1/1)</span>
              <b>${readyMatTypes}/${matEntries.length} prontos (${recipePct}%)</b>
            </div>
            <div class="craft-progress-track">
              <div class="craft-progress-fill" style="width:${recipePct}%;background:${recipePct === 100 ? "#4ade80" : "#52c4ff"};"></div>
            </div>
          </div>

          <div class="craft-mats-list">${prevPieceRowHtml}${matsHtml}</div>

          <div class="craft-cost-bar">
            <span>Custo: <b class="${goldOk ? "ok" : "miss"}">${fmt(goldNeed)} 💰</b> <small>(Possui ${fmt(state.gold)})</small></span>
            <span>Mochila: <b class="ok">${invLen} (∞)</b></span>
          </div>

          <div class="craft-actions-col">
            <button type="button" id="btn-craft-piece" class="action-btn full craft-main-btn ${btnState.cls}" ${btnState.disabled ? "disabled" : ""} title="${escapeHtml(check.reason)}">
              ${escapeHtml(btnState.label)}
            </button>
            <button type="button" id="btn-craft-full-set" class="action-btn secondary full" ${(fullCheck.ok && !isForging) ? "" : "disabled"} title="${escapeHtml(fullCheck.reason)}">
              ${fullCheck.reasonCode === "already_complete" ? "✓ Conjunto Concluído (5/5)" : `✨ Fabricar Set Completo (${fullCheck.missingSlots?.length || 0} faltando • ${fmt(fullCheck.totalGoldCost || 0)} 💰)`}
            </button>
          </div>
          ${!check.ok ? `<div class="craft-reason-note">${escapeHtml(check.reason)}</div>` : ""}

          <label class="craft-protect-toggle">
            <input type="checkbox" id="craft-autosell-protect" ${protectChecked ? "checked" : ""} />
            <span>Proteger materiais contra auto-venda do Bot</span>
          </label>
          ${transmuteHtml}
        `;

        const btnPiece = el("btn-craft-piece");
        if (btnPiece) btnPiece.onclick = () => requestForge("piece", 1);
        const btnFull = el("btn-craft-full-set");
        if (btnFull) btnFull.onclick = () => requestForge("full_set", 1);
        const btnUpg = el("btn-craft-upgrade-rarity");
        if (btnUpg) btnUpg.onclick = () => requestRarityUpgrade(btnUpg.dataset.upgItemId);
        const btnEnh = el("btn-craft-enhance");
        if (btnEnh) btnEnh.onclick = () => requestEnhanceItem(btnEnh.dataset.enhItemId);
        rightEl.querySelectorAll("[data-transmute-tier]").forEach((btn) => {
          btn.onclick = () => executeTransmute(activeSet.id, Number(btn.dataset.transmuteTier));
        });
        const chkProt = el("craft-autosell-protect");
        if (chkProt) {
          chkProt.onchange = (e) => {
            state.craftAutoSellProtect = Boolean(e.target.checked);
            if (window.NetworkSync) window.NetworkSync.saveLocal(state);
          };
        }
      }
    }

    renderConfirmOverlay();
    updateHudBadge();
  }

  function init(initialState) {
    state = initialState;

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
