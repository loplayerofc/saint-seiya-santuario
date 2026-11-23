window.BotSkillRotation = (function () {
  const C = window.SSConfig;
  let comboCursor = -1;

  const OPTIMAL_COMBO_ORDERS = {
    pegasus: {
      label: "Ritmo Meteórico (Burst + CD Rápido)",
      order: [11, 10, 9, 8, 5, 4, 3, 2, 7, 1, 6, 0]
    },
    dragon: {
      label: "Muralha & Cem Dragões (Defesa + Impacto)",
      order: [2, 8, 11, 10, 9, 7, 6, 5, 3, 1, 4, 0]
    },
    cygnus: {
      label: "Zero Absoluto (Controle + Estilhaçar)",
      order: [4, 11, 10, 9, 8, 7, 5, 3, 2, 1, 6, 0]
    },
    andromeda: {
      label: "Prisão Nebulosa (Área + Correntes)",
      order: [1, 7, 11, 10, 9, 8, 5, 4, 3, 2, 6, 0]
    },
    phoenix: {
      label: "Chama Imortal (Explosão AoE Máxima)",
      order: [11, 10, 9, 8, 7, 5, 4, 3, 2, 1, 6, 0]
    }
  };

  function getOptimalComboInfo(charId) {
    return OPTIMAL_COMBO_ORDERS[charId] || OPTIMAL_COMBO_ORDERS.pegasus;
  }

  function applyOptimalComboOrder(cfg, state) {
    if (!cfg || !Array.isArray(cfg.skills) || !state) return [];
    const charId = state.saintId || "pegasus";
    const info = getOptimalComboInfo(charId);
    const baseOrder = info.order;
    const rankMap = new Map(baseOrder.map((slot, idx) => [slot, idx]));
    const defs = cfg.skills.map((rule) => {
      const sk = getSkillDef(state, rule.slot, 100);
      return {
        rule,
        sk,
        unlocked: sk ? sk.unlocked !== false : true,
        unlockLv: sk ? Number(sk.unlockLevel || 1) : 1,
        rank: rankMap.has(rule.slot) ? rankMap.get(rule.slot) : rule.slot
      };
    });
    defs.sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (!a.unlocked && a.unlockLv !== b.unlockLv) return a.unlockLv - b.unlockLv;
      return a.rank - b.rank;
    });
    defs.forEach((entry, i) => {
      const r = entry.rule;
      r.enabled = true;
      r.priority = i;
      r.requireTarget = true;
      r.hpBelowPct = 100;
      r.minEnemies = 1;
      r.minCosmoMode = "pct";
      r.minCosmoValue = Math.max(2, Math.min(5, Math.round((entry.sk?.cosmoPct || 0.02) * 100)));
    });
    resetCursor();
    return defs.map((d) => d.rule.slot);
  }

  function resetCursor() {
    comboCursor = -1;
  }

  function getSkillDef(state, slotIdx, maxCosmo = 100) {
    if (window.SkillSystem) {
      return window.SkillSystem.getMergedSkills(state, state.saintId, maxCosmo, C.TILE_SIZE)[slotIdx] || null;
    }
    if (window.CharacterManager) {
      return window.CharacterManager.getCharacterSkills(state, state.saintId, maxCosmo)[slotIdx] || null;
    }
    const saint = C.SAINTS.find((s) => s.id === state.saintId) || C.SAINTS[0];
    if (window.ProgressionSystem) {
      return window.ProgressionSystem.getSkillsForSaint(saint, state.level || 1, undefined, maxCosmo)[slotIdx] || null;
    }
    return slotIdx === 0 ? saint.signatureSkill : C.SHARED_SKILLS[slotIdx - 1];
  }

  function tryCastRule(rule, ctx, skill, nearbyEnemies) {
    const { state, player, selectedMonster, engine } = ctx;
    const idx = rule.slot;
    const cds = engine.getSkillCooldowns();
    const hpPct = (player.hp / Math.max(1, player.maxHp)) * 100;
    const cosmoPct = (player.cosmo / Math.max(1, player.maxCosmo)) * 100;

    if (window.SkillSystem) {
      if (!window.SkillSystem.canCastSkill(idx, skill, player.cosmo)) return false;
    } else {
      if (cds[idx] > 0) return false;
      if (player.cosmo < skill.cost) return false;
    }

    if (rule.minCosmoMode === "pct") {
      if (cosmoPct < rule.minCosmoValue) return false;
    } else {
      if (player.cosmo < rule.minCosmoValue) return false;
    }

    if (rule.requireTarget) {
      const target = (selectedMonster && selectedMonster.state !== "dead")
        ? selectedMonster
        : (engine.findBestTarget ? engine.findBestTarget((skill.range || 240) + 48) : null);
      if (!target || target.state === "dead") return false;
      const maxSkillRange = Math.max(245, (skill.range || 240) + 48);
      if (Math.hypot(target.x - player.x, target.y - player.y) > maxSkillRange) return false;
      if (skill.requireLoS && window.CombatManager && engine.getCurrentMap && engine.getCurrentMap()) {
        if (!window.CombatManager.hasLineOfSight(engine.getCurrentMap(), player.x, player.y, target.x, target.y, C.TILE_SIZE)) {
          return false;
        }
      }
    }

    if (hpPct > rule.hpBelowPct) return false;
    if (rule.minEnemies > 0 && nearbyEnemies < rule.minEnemies) return false;

    if (engine.triggerSkill(idx)) {
      if (window.NetworkSync && window.NetworkSync.reportBotAction) {
        window.NetworkSync.reportBotAction("skill", { slot: idx, cooldown: skill.cooldown });
      }
      return true;
    }
    return false;
  }

  function tick(ctx) {
    const { cfg, state, player, monsters, selectedMonster, engine, isHpCriticalForPotion } = ctx;
    if (cfg.potions.hpPriorityOverSkills && isHpCriticalForPotion) {
      return false;
    }

    // Contagem de inimigos próximos em alcance de combo/AoE (~300px)
    let nearbyEnemies = 0;
    for (const m of monsters) {
      if (m.state !== "dead" && Math.hypot(m.x - player.x, m.y - player.y) <= 300) {
        nearbyEnemies++;
      }
    }

    const ordered = [...cfg.skills]
      .filter((r) => r && r.enabled)
      .sort((a, b) => a.priority - b.priority);

    if (ordered.length > 0) {
      // Rotação real de Combo pelas 12 magias: avança a partir da última magia usada, garantindo uso contínuo de TODAS!
      const startPos = (comboCursor + 1) % ordered.length;
      for (let offset = 0; offset < ordered.length; offset++) {
        const idx = (startPos + offset) % ordered.length;
        const rule = ordered[idx];
        const skill = getSkillDef(state, rule.slot, player.maxCosmo);
        if (!skill || skill.unlocked === false) continue;
        if (tryCastRule(rule, ctx, skill, nearbyEnemies)) {
          comboCursor = idx;
          return true;
        }
      }
    }

    // Fallback: ataque básico garantido (selecionado ou qualquer monstro vivo ao alcance)
    if (player.attackTimer <= 0) {
      let atkTarget = (selectedMonster && selectedMonster.state !== "dead") ? selectedMonster : null;
      if (!atkTarget || Math.hypot(atkTarget.x - player.x, atkTarget.y - player.y) > 210) {
        atkTarget = engine.findBestTarget ? engine.findBestTarget(210) : null;
      }
      if (atkTarget && Math.hypot(atkTarget.x - player.x, atkTarget.y - player.y) <= 210) {
        if (engine.performBasicAttack(atkTarget)) {
          if (window.NetworkSync && window.NetworkSync.reportBotAction) {
            window.NetworkSync.reportBotAction("attack", { cooldown: 0.45 });
          }
          return true;
        }
      }
    }
    return false;
  }

  return { tick, getSkillDef, resetCursor, getOptimalComboInfo, applyOptimalComboOrder };
})();
