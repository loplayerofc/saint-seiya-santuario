window.BotManager = (function () {
  const TICK_INTERVAL = 0.08; // ~12.5 ticks/seg — combo fluido sem gaps entre magias

  let state = null;
  let engine = null;
  let cfg = null;
  let tickAccum = 0;

  let pausedByPlayer = false;
  let resumeCountdown = 0;
  let stopReason = "";
  let lastAlert = "";
  let currentActivity = "Ocioso";

  const listeners = new Set();

  const session = {
    startedAt: Date.now(),
    kills: 0,
    xpGained: 0,
    itemsLooted: 0,
    goldEarned: 0,
    potionsUsed: 0
  };

  function emitChange() {
    for (const cb of listeners) {
      try { cb(getStatus()); } catch (_) {}
    }
  }

  function alertUser(msg) {
    lastAlert = msg;
    emitChange();
  }

  function saveConfig() {
    cfg = window.BotConfig.save(cfg, state, state ? state.saintId : null);
    if (state) state.autoAssist = cfg.enabled;
    emitChange();
  }

  function init(gameState, gameEngine) {
    state = gameState;
    engine = gameEngine;
    cfg = window.BotConfig.load(state, state ? state.saintId : null);
    state.botConfig = cfg;
    state.autoAssist = cfg.enabled;
    pausedByPlayer = false;
    resumeCountdown = 0;
    stopReason = "";
    resetSession();
    emitChange();
  }

  function onCharacterSwitched(prevId, nextId) {
    if (!state) return;
    if (cfg && prevId) {
      window.BotConfig.save(cfg, state, prevId);
    }
    cfg = window.BotConfig.load(state, nextId || state.saintId);
    state.botConfig = cfg;
    state.autoAssist = cfg.enabled;
    pausedByPlayer = false;
    resumeCountdown = 0;
    currentActivity = cfg.enabled ? "Iniciando..." : "Desligado";
    if (window.BotUI && window.BotUI.refresh) window.BotUI.refresh();
    emitChange();
  }

  function resetSession() {
    session.startedAt = Date.now();
    session.kills = 0;
    session.xpGained = 0;
    session.itemsLooted = 0;
    session.goldEarned = 0;
    session.potionsUsed = 0;
    emitChange();
  }

  function setEnabled(flag, reason = "") {
    cfg.enabled = Boolean(flag);
    pausedByPlayer = false;
    resumeCountdown = 0;
    stopReason = cfg.enabled ? "" : reason;
    if (!cfg.enabled) {
      currentActivity = "Desligado";
      if (engine) {
        engine.clearBotMoveTarget();
        if (engine.selectMonster) engine.selectMonster(null);
      }
      window.BotHuntController.reset();
      if (window.BotSkillRotation && window.BotSkillRotation.resetCursor) {
        window.BotSkillRotation.resetCursor();
      }
    } else {
      currentActivity = "Iniciando...";
      const p = engine ? engine.getPlayerRuntime() : null;
      const m = engine ? engine.getCurrentMap() : null;
      if (m && state) state.regionId = m.id;
      if (p && m) {
        cfg.hunt.regionId = m.id;
        cfg.hunt.centerX = Math.floor(p.x / (window.SSConfig ? window.SSConfig.TILE_SIZE : 64));
        cfg.hunt.centerY = Math.floor(p.y / (window.SSConfig ? window.SSConfig.TILE_SIZE : 64));
        window.BotHuntController.ensureCenter(cfg, p, m);
      }
    }
    saveConfig();
  }

  function toggleEnabled() {
    setEnabled(!cfg.enabled);
  }

  function resumeFromPause() {
    if (!cfg.enabled) return;
    pausedByPlayer = false;
    resumeCountdown = 0;
    emitChange();
  }

  function notifyPlayerInput() {
    if (!cfg || !cfg.enabled) return;
    if (engine) engine.clearBotMoveTarget();
    pausedByPlayer = true;
    resumeCountdown = cfg.autoResumeSec > 0 ? cfg.autoResumeSec : 0;
    emitChange();
  }

  function onMonsterKilled(monster) {
    if (!cfg || !cfg.enabled || pausedByPlayer) return;
    session.kills += 1;
    session.goldEarned += monster.gold || 0;
  }

  function onXpGained(xp) {
    if (!cfg || !cfg.enabled || pausedByPlayer) return;
    session.xpGained += xp || 0;
  }

  function onPlayerDeath(penalty) {
    const lossTxt = penalty && penalty.xpLost > 0 ? ` (-${penalty.xpLost} XP)` : "";
    const msg = `Você morreu em combate${lossTxt}! Bot desligado.`;
    if (cfg && cfg.enabled) {
      setEnabled(false, msg);
    } else {
      stopReason = msg;
    }
    alertUser(msg);
  }

  function update(dt) {
    if (!cfg || !engine || !state) return;

    window.BotPotionManager.updateTimers(dt);

    if (!cfg.enabled) return;

    // Pausa por controle manual do jogador com retomada configurável
    if (pausedByPlayer) {
      if (cfg.autoResumeSec > 0) {
        resumeCountdown -= dt;
        if (resumeCountdown <= 0) {
          pausedByPlayer = false;
          resumeCountdown = 0;
          emitChange();
        }
      }
      return;
    }

    tickAccum += dt;
    if (tickAccum < TICK_INTERVAL) return;
    const tickDt = tickAccum;
    tickAccum = 0;

    const player = engine.getPlayerRuntime();
    const map = engine.getCurrentMap();
    const monsters = engine.getMonsters ? engine.getMonsters() : [];
    const selectedMonster = engine.getSelectedMonster();

    // 1. Poções (independente e com opção de prioridade sobre skills)
    const hpCritBefore = window.BotPotionManager.isHpCritical(cfg, player, state);
    const potRes = window.BotPotionManager.tick({
      cfg, state, player, engine, session, onAlert: alertUser
    });
    if (potRes.stopped) {
      if (cfg.hunt.retreatOnLowHp && engine.retreatToSanctuary) engine.retreatToSanctuary();
      setEnabled(false, potRes.reason);
      return;
    }

    const isHpCriticalForPotion = (cfg.potions.hpPriorityOverSkills && potRes.usedHp) || hpCritBefore;

    // 2. Loot e Auto-Venda
    const lootRes = window.BotLootManager.tick({
      cfg, state, player, map, engine, session, onAlert: alertUser
    });
    if (lootRes.activity) currentActivity = lootRes.activity;

    // 3. Caçar Automático (se não estiver ocupando movimento em coleta/venda prioritária)
    if (!lootRes.busy) {
      const huntRes = window.BotHuntController.tick({
        cfg, state, player, monsters, map, engine, tickDt
      });
      if (huntRes.activity) currentActivity = huntRes.activity;
      if (huntRes.stopped) {
        if (huntRes.retreatNeeded && engine.retreatToSanctuary) engine.retreatToSanctuary();
        setEnabled(false, huntRes.reason);
        return;
      }
    }

    // 4. Auto-Combo Cósmico (Aura do Cavaleiro) + Rotação de Skills + Ataque Básico
    const activeTarget = engine.getSelectedMonster() || selectedMonster;
    const comboCfg = cfg.combo || { enabled: true, minEnemies: 1, hpBelowPct: 100 };
    const hpPctNow = player.maxHp > 0 ? (player.hp / player.maxHp) * 100 : 100;
    const nearbyEnemies = monsters.filter((m) => m.state !== "dead" && !m.isTrainer && Math.hypot(m.x - player.x, m.y - player.y) <= 250).length;
    if (
      comboCfg.enabled !== false &&
      activeTarget &&
      activeTarget.state !== "dead" &&
      !activeTarget.isTrainer &&
      player.charBuffCooldown <= 0 &&
      hpPctNow <= Number(comboCfg.hpBelowPct ?? 100) &&
      nearbyEnemies >= Number(comboCfg.minEnemies ?? 1) &&
      engine.triggerCharacterBuff &&
      Math.hypot(activeTarget.x - player.x, activeTarget.y - player.y) <= 250
    ) {
      engine.triggerCharacterBuff();
    }

    window.BotSkillRotation.tick({
      cfg,
      state,
      player,
      monsters,
      selectedMonster: activeTarget,
      engine,
      isHpCriticalForPotion
    });
  }

  function getSessionSummary() {
    const elapsedHr = Math.max(1 / 3600, (Date.now() - session.startedAt) / 3600000);
    return {
      ...session,
      xpPerHour: Math.round(session.xpGained / elapsedHr)
    };
  }

  function getStatus() {
    return {
      enabled: Boolean(cfg && cfg.enabled),
      pausedByPlayer,
      resumeCountdown: Math.max(0, resumeCountdown),
      stopReason,
      lastAlert,
      activity: !cfg?.enabled ? "Desligado" : (pausedByPlayer ? "Pausado (Manual)" : currentActivity)
    };
  }

  function applyPreset(presetKey) {
    const p = window.BotConfig.PRESETS && window.BotConfig.PRESETS[presetKey];
    if (!p || !cfg) return;
    Object.assign(cfg.hunt, p.hunt);
    Object.assign(cfg.potions, p.potions);
    Object.assign(cfg.loot, p.loot);
    saveConfig();
    alertUser(`Perfil "${p.label}" aplicado!`);
  }

  function applyOptimalCombo() {
    if (!cfg || !state || !window.BotSkillRotation || !window.BotSkillRotation.applyOptimalComboOrder) return [];
    const order = window.BotSkillRotation.applyOptimalComboOrder(cfg, state);
    const info = window.BotSkillRotation.getOptimalComboInfo
      ? window.BotSkillRotation.getOptimalComboInfo(state.saintId)
      : { label: "Melhor Ordem" };
    saveConfig();
    alertUser(`Melhor combo aplicado: ${info.label}`);
    if (window.GameLog) window.GameLog(`⚡ Bot: ${info.label} aplicada ao personagem!`, "info");
    return order;
  }

  return {
    init,
    update,
    setEnabled,
    toggleEnabled,
    resumeFromPause,
    notifyPlayerInput,
    onMonsterKilled,
    onXpGained,
    onPlayerDeath,
    onCharacterSwitched,
    resetSession,
    saveConfig,
    applyPreset,
    applyOptimalCombo,
    getConfig: () => cfg,
    getStatus,
    getSessionSummary,
    sellNow: () => window.BotLootManager.sellMarkedNow(cfg, engine, session, alertUser),
    useCurrentHuntPos: () => {
      if (!engine || !cfg) return;
      const p = engine.getPlayerRuntime();
      const m = engine.getCurrentMap();
      if (!p || !m) return;
      cfg.hunt.regionId = m.id;
      cfg.hunt.centerX = Math.floor(p.x / window.SSConfig.TILE_SIZE);
      cfg.hunt.centerY = Math.floor(p.y / window.SSConfig.TILE_SIZE);
      saveConfig();
    },
    onChange: (cb) => listeners.add(cb)
  };
})();
