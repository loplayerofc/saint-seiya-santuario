window.BotLootManager = (function () {
  const C = window.SSConfig;
  const TS = C.TILE_SIZE;

  function parseNameList(str) {
    return String(str || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function shouldSellItem(item, cfg, state = null) {
    if (!item) return false;
    if (item.locked || item.autoSellProtected) return false;
    if (window.FragmentSystem && window.FragmentSystem.isProtectedFromAutoSell(item)) return false;
    if (window.CraftManager && window.CraftManager.isMaterialProtected(item, state)) return false;
    const name = (item.name || "").toLowerCase();
    if (name.includes("fragmento de") || item.kind === "fragment" || item.kind === "material" || item.isCraftMaterial || item.autoSellProtected) return false;
    const protectedList = parseNameList(cfg.loot.protectedItems);
    if (protectedList.some((p) => name.includes(p))) return false;

    const alwaysSellList = parseNameList(cfg.loot.alwaysSellItems);
    if (alwaysSellList.some((s) => name.includes(s))) return true;

    const action = (cfg.loot.rarities && cfg.loot.rarities[item.rarity]) || "keep";
    return action === "sell";
  }

  function itemPower(it) {
    if (!it) return 0;
    return (it.atk || 0) * 3 + (it.hp || 0) * 0.4 + (it.def || 0) * 2;
  }

  function tryAutoEquip(item, state, engine, onAlert) {
    if (!item || !item.slot || !engine.equipItemById) return;
    const current = state.equipment && state.equipment[item.slot];
    if (!current || itemPower(item) > itemPower(current)) {
      if (engine.equipItemById(item.id) && onAlert) {
        onAlert(`Equipou melhoria: ${item.name}`);
      }
    }
  }

  function shouldPickDrop(drop, cfg) {
    if (!drop) return false;
    const f = (cfg && cfg.loot && cfg.loot.filter) || {};
    const name = String(drop.name || "").toLowerCase();
    const alwaysSellList = parseNameList(cfg?.loot?.alwaysSellItems);
    const protectedList = parseNameList(cfg?.loot?.protectedItems);

    if (drop.kind === "fragment" || name.includes("fragmento de")) {
      return f.collectFragments !== false;
    }
    if (drop.kind === "material" || drop.isCraftMaterial) {
      if (f.collectMaterials === false) return false;
      const mrKey = drop.rarity || "common";
      if (f.materialRarities && f.materialRarities[mrKey] === false) return false;
      return true;
    }
    if (drop.kind === "consumable") {
      if (f.collectConsumables === false) return false;
      const cid = String(drop.consumableId || "").toLowerCase();
      const isCosmo = cid.includes("cosmo") || name.includes("elixir") || name.includes("cosmo");
      if (isCosmo) return f.collectCosmoPotions !== false;
      return f.collectHpPotions !== false;
    }
    if (drop.kind === "equip" || drop.slot) {
      if (protectedList.some((p) => name.includes(p))) return true;
      if (f.collectEquips === false) return false;
      const minLv = Math.max(0, Number(f.minEquipLevel || 0));
      if (Number(drop.level || 0) < minLv) return false;
      const rKey = drop.rarity || "common";
      if (f.equipRarities && f.equipRarities[rKey] === false) return false;
      if (alwaysSellList.some((s) => name.includes(s)) && !cfg?.loot?.autoSellEnabled) return false;
      return true;
    }
    return true;
  }

  function sellMarkedNow(cfg, engine, session, onAlert, state = null) {
    const res = engine.sellItemsByFilter((item) => shouldSellItem(item, cfg, state));
    if (res.soldCount > 0) {
      session.goldEarned += res.goldEarned;
      if (onAlert) onAlert(`Vendeu ${res.soldCount} itens (+${res.goldEarned} Ouro)`);
    }
    return res;
  }

  function tick(ctx) {
    const { cfg, state, player, map, engine, session, onAlert } = ctx;

    // Auto Venda por ocupação relativa do inventário (% de 100 slots virtuais)
    if (cfg.loot.autoSellEnabled) {
      const occPct = (state.inventory.length / 100) * 100;
      if (occPct >= cfg.loot.autoSellThresholdPct) {
        const hasSellable = state.inventory.some((it) => shouldSellItem(it, cfg, state));
        if (hasSellable) {
          const merchant = (map.npcs || []).find((n) => n.action === "shop");
          if (merchant) {
            const distM = Math.hypot(merchant.x - player.x, merchant.y - player.y);
            if (distM <= 110) {
              sellMarkedNow(cfg, engine, session, onAlert, state);
            } else {
              const ptx = Math.floor(player.x / TS);
              const pty = Math.floor(player.y / TS);
              const mtx = Math.floor(merchant.x / TS);
              const mty = Math.floor((merchant.y + 32) / TS);
              const path = window.GridPathfinder.findPath(map, ptx, pty, mtx, mty, 550);
              if (path && path.length > 0) {
                engine.setBotMoveTarget(path[0].x * TS + 32, path[0].y * TS + 32);
                return { busy: true };
              }
            }
          } else {
            // Em mapas sem mercador próximo, vende via mensageiro do Santuário
            sellMarkedNow(cfg, engine, session, onAlert, state);
          }
        }
      }
    }

    return { busy: false };
  }

  return { shouldSellItem, shouldPickDrop, sellMarkedNow, tick };
})();
