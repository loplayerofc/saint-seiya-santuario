window.BotConfig = (function () {
  const STORAGE_KEY = "ss_openworld_bot_config_v1";

  function createDefault() {
    return {
      enabled: false,
      hotkey: "b",
      autoResumeSec: 5,
      windowPos: { x: null, y: null },
      activeTab: "skills",
      combo: {
        enabled: true,
        minEnemies: 1,
        hpBelowPct: 100
      },
      skills: [
        { slot: 0, enabled: true, priority: 0, minCosmoMode: "pct", minCosmoValue: 3, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 1, enabled: true, priority: 1, minCosmoMode: "pct", minCosmoValue: 3, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 2, enabled: true, priority: 2, minCosmoMode: "pct", minCosmoValue: 3, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 3, enabled: true, priority: 3, minCosmoMode: "pct", minCosmoValue: 4, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 4, enabled: true, priority: 4, minCosmoMode: "pct", minCosmoValue: 4, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 5, enabled: true, priority: 5, minCosmoMode: "pct", minCosmoValue: 4, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 6, enabled: true, priority: 6, minCosmoMode: "pct", minCosmoValue: 5, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 7, enabled: true, priority: 7, minCosmoMode: "pct", minCosmoValue: 5, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 8, enabled: true, priority: 8, minCosmoMode: "pct", minCosmoValue: 5, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 9, enabled: true, priority: 9, minCosmoMode: "pct", minCosmoValue: 6, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 10, enabled: true, priority: 10, minCosmoMode: "pct", minCosmoValue: 6, requireTarget: true, hpBelowPct: 100, minEnemies: 1 },
        { slot: 11, enabled: true, priority: 11, minCosmoMode: "pct", minCosmoValue: 7, requireTarget: true, hpBelowPct: 100, minEnemies: 1 }
      ],
      hunt: {
        enabled: true,
        roamFullMap: true,
        autoAdvanceRegion: false,
        followAttack: true,
        prioritizeBoss: true,
        lureEnabled: false,
        autoAbyssTower: false, // Torre do Abismo: o bot vai até o portal e ativa sozinho (só se o jogador marcar)
        lureMinMonsters: 4,
        targetPriority: "nearest", // "nearest" | "lowestHp"
        selectedMonsters: {}, // { "Recruta de Treino": true, ... } vazio = todos da região
        centerX: null,
        centerY: null,
        regionId: null,
        radiusTiles: 999,
        unreachableTimeoutSec: 3.0,
        stopHpPct: 0,
        stopOnFullInventory: false,
        keepDistance: false,
        retreatOnLowHp: false
      },
      potions: {
        hpEnabled: true,
        hpItemId: "hp_pot_s",
        hpThresholdPct: 60,
        hpCooldownSec: 3.5,
        hpPriorityOverSkills: false,
        cosmoEnabled: true,
        cosmoItemId: "cosmo_pot_s",
        cosmoThresholdPct: 35,
        cosmoCooldownSec: 3.5,
        stopOnEmpty: false
      },
      loot: {
        autoLoot: true,
        autoLootRangeTiles: 10,
        autoEquipBetter: true,
        filter: {
          collectConsumables: true,
          collectHpPotions: true,
          collectCosmoPotions: true,
          collectMaterials: true,
          materialRarities: {
            common: true,
            uncommon: true,
            rare: true,
            epic: true
          },
          collectFragments: true,
          collectEquips: true,
          equipRarities: {
            common: true,
            uncommon: true,
            rare: true,
            epic: true,
            gold: true
          },
          minEquipLevel: 0
        },
        rarities: {
          common: "sell",
          uncommon: "sell",
          rare: "keep",
          epic: "keep",
          gold: "keep"
        },
        protectedItems: "",
        alwaysSellItems: "",
        autoSellEnabled: true,
        autoSellThresholdPct: 85
      }
    };
  }

  const PRESETS = {
    balanced: {
      label: "Equilibrado",
      hunt: { targetPriority: "nearest", radiusTiles: 12, stopHpPct: 0, keepDistance: false, retreatOnLowHp: false },
      potions: { hpThresholdPct: 60, hpCooldownSec: 3.5, hpPriorityOverSkills: false, cosmoThresholdPct: 35, cosmoCooldownSec: 3.5, stopOnEmpty: false },
      loot: { autoLoot: true, autoEquipBetter: true, autoSellEnabled: true, autoSellThresholdPct: 85 }
    },
    aggressive: {
      label: "Farm Rápido",
      hunt: { targetPriority: "lowestHp", radiusTiles: 16, stopHpPct: 0, keepDistance: false, retreatOnLowHp: false },
      potions: { hpThresholdPct: 48, hpCooldownSec: 3.5, hpPriorityOverSkills: false, cosmoThresholdPct: 40, cosmoCooldownSec: 3.5, stopOnEmpty: false },
      loot: { autoLoot: true, autoEquipBetter: true, autoSellEnabled: true, autoSellThresholdPct: 90 }
    },
    safe: {
      label: "Sobrevivência",
      hunt: { targetPriority: "nearest", radiusTiles: 9, stopHpPct: 22, keepDistance: true, retreatOnLowHp: true },
      potions: { hpThresholdPct: 75, hpCooldownSec: 3.5, hpPriorityOverSkills: true, cosmoThresholdPct: 35, cosmoCooldownSec: 3.5, stopOnEmpty: false },
      loot: { autoLoot: true, autoEquipBetter: true, autoSellEnabled: true, autoSellThresholdPct: 75 }
    }
  };

  function normalize(raw) {
    const def = createDefault();
    if (!raw || typeof raw !== "object") return def;

    const merged = {
      ...def,
      enabled: Boolean(raw.enabled),
      hotkey: typeof raw.hotkey === "string" && raw.hotkey.length === 1 ? raw.hotkey.toLowerCase() : def.hotkey,
      autoResumeSec: Math.max(0, Math.min(60, Number(raw.autoResumeSec ?? def.autoResumeSec))),
      windowPos: {
        x: typeof raw.windowPos?.x === "number" ? raw.windowPos.x : null,
        y: typeof raw.windowPos?.y === "number" ? raw.windowPos.y : null
      },
      activeTab: ["skills", "hunt", "potions", "loot"].includes(raw.activeTab) ? raw.activeTab : def.activeTab,
      skills: def.skills.map((ds, i) => {
        const s = Array.isArray(raw.skills) ? raw.skills.find((x) => x && x.slot === ds.slot) || raw.skills[i] : null;
        let minCosmo = s ? Math.max(0, Number(s.minCosmoValue ?? ds.minCosmoValue)) : ds.minCosmoValue;
        if (s && s.minCosmoMode !== "val" && minCosmo > ds.minCosmoValue * 2) minCosmo = ds.minCosmoValue;
        return s ? {
          slot: ds.slot,
          enabled: Boolean(s.enabled),
          priority: Number.isFinite(Number(s.priority)) ? Number(s.priority) : ds.priority,
          minCosmoMode: s.minCosmoMode === "val" ? "val" : "pct",
          minCosmoValue: minCosmo,
          requireTarget: Boolean(s.requireTarget ?? ds.requireTarget),
          hpBelowPct: (ds.slot === 2 || ds.slot === 3 || ds.slot === 7) && Number(s.hpBelowPct) < 100 ? 100 : Math.max(5, Math.min(100, Number(s.hpBelowPct ?? ds.hpBelowPct))),
          minEnemies: Math.max(0, Math.min(10, Number(s.minEnemies ?? ds.minEnemies)))
        } : ds;
      }),
      hunt: {
        ...def.hunt,
        ...(raw.hunt || {}),
        roamFullMap: raw.hunt?.roamFullMap !== undefined ? Boolean(raw.hunt.roamFullMap) : def.hunt.roamFullMap,
        autoAdvanceRegion: raw.hunt?.autoAdvanceRegion !== undefined ? Boolean(raw.hunt.autoAdvanceRegion) : def.hunt.autoAdvanceRegion,
        followAttack: raw.hunt?.followAttack !== undefined ? Boolean(raw.hunt.followAttack) : def.hunt.followAttack,
        prioritizeBoss: raw.hunt?.prioritizeBoss !== undefined ? Boolean(raw.hunt.prioritizeBoss) : def.hunt.prioritizeBoss,
        lureEnabled: Boolean(raw.hunt?.lureEnabled ?? def.hunt.lureEnabled),
        autoAbyssTower: Boolean(raw.hunt?.autoAbyssTower ?? def.hunt.autoAbyssTower),
        lureMinMonsters: Math.max(2, Math.min(12, Number(raw.hunt?.lureMinMonsters ?? def.hunt.lureMinMonsters))),
        selectedMonsters: { ...(raw.hunt?.selectedMonsters || {}) },
        radiusTiles: Math.max(2, Math.min(999, Number(raw.hunt?.radiusTiles ?? def.hunt.radiusTiles))),
        unreachableTimeoutSec: Math.max(2, Math.min(20, Number(raw.hunt?.unreachableTimeoutSec ?? def.hunt.unreachableTimeoutSec))),
        stopHpPct: Math.max(0, Math.min(80, Number(raw.hunt?.stopHpPct ?? def.hunt.stopHpPct)))
      },
      combo: {
        ...def.combo,
        ...(raw.combo || {}),
        enabled: raw.combo?.enabled !== false,
        minEnemies: Math.max(1, Math.min(10, Number(raw.combo?.minEnemies ?? def.combo.minEnemies))),
        hpBelowPct: Math.max(10, Math.min(100, Number(raw.combo?.hpBelowPct ?? def.combo.hpBelowPct)))
      },
      potions: {
        ...def.potions,
        ...(raw.potions || {}),
        hpThresholdPct: Math.max(10, Math.min(95, Number(raw.potions?.hpThresholdPct ?? def.potions.hpThresholdPct))),
        hpCooldownSec: Math.max(3, Math.min(30, Number(raw.potions?.hpCooldownSec ?? def.potions.hpCooldownSec))),
        cosmoThresholdPct: Math.max(10, Math.min(95, Number(raw.potions?.cosmoThresholdPct ?? def.potions.cosmoThresholdPct))),
        cosmoCooldownSec: Math.max(3, Math.min(30, Number(raw.potions?.cosmoCooldownSec ?? def.potions.cosmoCooldownSec)))
      },
      loot: {
        ...def.loot,
        ...(raw.loot || {}),
        filter: {
          ...def.loot.filter,
          ...(raw.loot?.filter || {}),
          materialRarities: {
            ...def.loot.filter.materialRarities,
            ...(raw.loot?.filter?.materialRarities || {})
          },
          equipRarities: {
            ...def.loot.filter.equipRarities,
            ...(raw.loot?.filter?.equipRarities || {})
          },
          minEquipLevel: Math.max(0, Math.min(600, Number(raw.loot?.filter?.minEquipLevel ?? def.loot.filter.minEquipLevel)))
        },
        rarities: { ...def.loot.rarities, ...(raw.loot?.rarities || {}) },
        autoSellThresholdPct: Math.max(25, Math.min(100, Number(raw.loot?.autoSellThresholdPct ?? def.loot.autoSellThresholdPct)))
      }
    };
    return merged;
  }

  function load(gameState, charId = null) {
    const id = charId || (gameState && gameState.saintId) || "pegasus";
    if (gameState && gameState.botConfigsByChar && gameState.botConfigsByChar[id]) {
      return normalize(gameState.botConfigsByChar[id]);
    }
    try {
      const perCharRaw = localStorage.getItem(`${STORAGE_KEY}_${id}`);
      if (perCharRaw) return normalize(JSON.parse(perCharRaw));
    } catch (_) {}
    if (gameState && gameState.botConfig && (!charId || charId === gameState.saintId)) {
      return normalize(gameState.botConfig);
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (_) {}
    return createDefault();
  }

  function save(cfg, gameState, charId = null) {
    const clean = normalize(cfg);
    const id = charId || (gameState && gameState.saintId) || "pegasus";
    if (gameState) {
      gameState.botConfig = clean;
      if (!gameState.botConfigsByChar) gameState.botConfigsByChar = {};
      gameState.botConfigsByChar[id] = clean;
    }
    try {
      localStorage.setItem(`${STORAGE_KEY}_${id}`, JSON.stringify(clean));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {}
    return clean;
  }

  return { STORAGE_KEY, PRESETS, createDefault, normalize, load, save };
})();
