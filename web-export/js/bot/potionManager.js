window.BotPotionManager = (function () {
  let hpCdTimer = 0;
  let cosmoCdTimer = 0;
  let lastWarnAt = 0;

  function updateTimers(dt) {
    if (hpCdTimer > 0) hpCdTimer = Math.max(0, hpCdTimer - dt);
    if (cosmoCdTimer > 0) cosmoCdTimer = Math.max(0, cosmoCdTimer - dt);
  }

  function getTotalPotions(inv, kind, preferredId) {
    const C = window.SSConfig;
    const defs = (C && Array.isArray(C.CONSUMABLES))
      ? C.CONSUMABLES.filter((c) => (c.type || c.kind) === kind)
      : [];
    let total = 0;
    const order = [];
    if (preferredId && (inv[preferredId] || 0) > 0) order.push(preferredId);
    for (const d of defs) {
      total += Math.max(0, Number(inv[d.id] || 0));
      if (d.id !== preferredId && (inv[d.id] || 0) > 0) order.push(d.id);
    }
    if (order.length === 0 && preferredId && (inv[preferredId] || 0) > 0) {
      order.push(preferredId);
      total = inv[preferredId];
    }
    return { total, bestId: order[0] || null };
  }

  function isHpCritical(cfg, player, state) {
    if (!cfg.potions.hpEnabled) return false;
    const hpPct = (player.hp / Math.max(1, player.maxHp)) * 100;
    const { total } = getTotalPotions(state.consumables || {}, "hp", cfg.potions.hpItemId);
    return hpPct < Math.min(35, cfg.potions.hpThresholdPct) && total > 0;
  }

  function tick(ctx) {
    const { cfg, state, player, engine, session, onAlert } = ctx;
    const pCfg = cfg.potions;
    const inv = state.consumables || {};

    // Regra de HP (independente — tenta poção preferida ou qualquer Poção Vital P/M/G disponível)
    if (pCfg.hpEnabled && hpCdTimer <= 0) {
      const hpPct = (player.hp / Math.max(1, player.maxHp)) * 100;
      if (hpPct < pCfg.hpThresholdPct) {
        const { total, bestId } = getTotalPotions(inv, "hp", pCfg.hpItemId);
        let usedId = null;
        if (bestId && engine.useConsumable && engine.useConsumable(bestId)) {
          usedId = bestId;
        } else if (total > 0 && engine.useBestPotion && engine.useBestPotion("hp")) {
          usedId = pCfg.hpItemId;
        }
        if (usedId) {
          hpCdTimer = Math.max(3.0, Number(pCfg.hpCooldownSec || 3.5));
          session.potionsUsed += 1;
          if (window.NetworkSync && window.NetworkSync.reportBotAction) {
            window.NetworkSync.reportBotAction("potion", { itemId: usedId, cooldown: hpCdTimer });
          }
          return { used: true, usedHp: true, stopped: false };
        } else if (total <= 0 && Date.now() - lastWarnAt > 8000) {
          lastWarnAt = Date.now();
          if (onAlert) onAlert("Poções de HP esgotadas!");
          if (pCfg.stopOnEmpty) return { used: false, stopped: true, reason: "Poções de HP acabaram" };
        }
      }
    }

    // Regra de Cosmo (independente — tenta elixir preferido ou qualquer Elixir P/M/G disponível)
    if (pCfg.cosmoEnabled && cosmoCdTimer <= 0) {
      const cPct = (player.cosmo / Math.max(1, player.maxCosmo)) * 100;
      if (cPct < pCfg.cosmoThresholdPct) {
        const { total, bestId } = getTotalPotions(inv, "cosmo", pCfg.cosmoItemId);
        let usedId = null;
        if (bestId && engine.useConsumable && engine.useConsumable(bestId)) {
          usedId = bestId;
        } else if (total > 0 && engine.useBestPotion && engine.useBestPotion("cosmo")) {
          usedId = pCfg.cosmoItemId;
        }
        if (usedId) {
          cosmoCdTimer = Math.max(3.0, Number(pCfg.cosmoCooldownSec || 3.5));
          session.potionsUsed += 1;
          if (window.NetworkSync && window.NetworkSync.reportBotAction) {
            window.NetworkSync.reportBotAction("potion", { itemId: usedId, cooldown: cosmoCdTimer });
          }
          return { used: true, usedCosmo: true, stopped: false };
        } else if (total <= 0 && Date.now() - lastWarnAt > 8000) {
          lastWarnAt = Date.now();
          if (onAlert) onAlert("Elixires de Cosmo esgotados!");
          if (pCfg.stopOnEmpty) return { used: false, stopped: true, reason: "Poções de Cosmo acabaram" };
        }
      }
    }

    return { used: false, stopped: false };
  }

  return { updateTimers, isHpCritical, tick };
})();
