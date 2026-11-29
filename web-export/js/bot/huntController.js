window.BotHuntController = (function () {
  const C = window.SSConfig;
  const TS = C.TILE_SIZE;
  const ignoredUntil = new Map(); // monsterId -> timestamp
  let currentTargetId = null;
  let targetChaseElapsed = 0;
  let lastDistToTarget = Infinity;
  let pathWaypoints = [];
  let pathRecalcTimer = 0;
  let lastPlayerX = null;
  let lastPlayerY = null;
  let stuckWatchTimer = 0;
  let patrolIdx = 0;
  let currentPatrolGoal = null;
  let patrolTimer = 0;
  let manualTownHold = false;
  let lureRoamElapsed = 0;
  let lureHoldTimer = 0;

  function setManualTownHold(flag) {
    manualTownHold = Boolean(flag);
  }

  function reset() {
    currentTargetId = null;
    targetChaseElapsed = 0;
    lastDistToTarget = Infinity;
    pathWaypoints = [];
    pathRecalcTimer = 0;
    lastPlayerX = null;
    lastPlayerY = null;
    stuckWatchTimer = 0;
    patrolIdx = 0;
    currentPatrolGoal = null;
    patrolTimer = 0;
    lureRoamElapsed = 0;
    lureHoldTimer = 0;
    ignoredUntil.clear();
  }

  function ensureCenter(cfg, player, map) {
    if (!map) return null;
    cfg.hunt.regionId = map.id;
    cfg.hunt.roamFullMap = true;
    if (cfg.hunt.centerX === null || cfg.hunt.centerY === null) {
      cfg.hunt.centerX = Math.floor(player.x / TS);
      cfg.hunt.centerY = Math.floor(player.y / TS);
    }
    return {
      tx: cfg.hunt.centerX,
      ty: cfg.hunt.centerY,
      px: cfg.hunt.centerX * TS + 32,
      py: cfg.hunt.centerY * TS + 32,
      radiusPx: Infinity
    };
  }

  function isMonsterAllowed(cfg, monster) {
    const sel = cfg.hunt.selectedMonsters || {};
    const keys = Object.keys(sel);
    if (keys.length === 0) return true;
    return sel[monster.name] !== false;
  }

  function stepAlongPath(map, player, goalTx, goalTy, engine, dt) {
    pathRecalcTimer -= dt;
    const ptx = Math.floor(player.x / TS);
    const pty = Math.floor(player.y / TS);

    if (ptx === goalTx && pty === goalTy) {
      pathWaypoints = [];
      engine.setBotMoveTarget(goalTx * TS + 32, goalTy * TS + 32);
      return true;
    }

    if (pathRecalcTimer <= 0 || pathWaypoints.length === 0) {
      const path = window.GridPathfinder.findPath(map, ptx, pty, goalTx, goalTy, 3600);
      if (!path || path.length === 0) return false;
      pathWaypoints = path;
      pathRecalcTimer = 0.50;
    }

    while (pathWaypoints.length > 0) {
      const wp = pathWaypoints[0];
      const wx = wp.x * TS + 32;
      const wy = wp.y * TS + 32;
      if (Math.hypot(wx - player.x, wy - player.y) <= 22) {
        pathWaypoints.shift();
      } else {
        engine.setBotMoveTarget(wx, wy);
        return true;
      }
    }
    return true;
  }

  function countClusterNeighbors(monster, monsters, radiusPx = 190) {
    let n = 0;
    for (const o of monsters) {
      if (o !== monster && o.state !== "dead" && Math.hypot(o.x - monster.x, o.y - monster.y) <= radiusPx) {
        n++;
      }
    }
    return n;
  }

  function pickTarget(cfg, player, monsters, center, map) {
    const now = Date.now();
    const ptx = Math.floor(player.x / TS);
    const pty = Math.floor(player.y / TS);

    const gatherOrdered = () => {
      // Só foca nos bonecos de treino se o jogador estiver bem dentro do Campo dos Trainers (<= 175px)
      const inTrainerArea = monsters.some((x) => x.isTrainer && Math.hypot(x.x - player.x, x.y - player.y) <= 175);
      const candidates = [];
      for (const m of monsters) {
        if (m.state === "dead") continue;
        if (m.isTrainer && !inTrainerArea) continue;
        if (!m.isTrainer && inTrainerArea) continue;
        if ((ignoredUntil.get(m.id) || 0) > now) continue;
        if (!isMonsterAllowed(cfg, m)) continue;
        const dPlayer = Math.hypot(m.x - player.x, m.y - player.y);
        const packNeighbors = countClusterNeighbors(m, monsters, 190);
        // Bônus de proximidade para puxar grupos (AoE) em vez de mobs isolados
        const effectiveDist = dPlayer - Math.min(3, packNeighbors) * 38;
        candidates.push({ m, dPlayer, effectiveDist, hp: m.hp });
      }
      candidates.sort((a, b) => {
        if (cfg.hunt.targetPriority === "lowestHp") {
          return a.hp !== b.hp ? a.hp - b.hp : a.effectiveDist - b.effectiveDist;
        }
        return a.effectiveDist - b.effectiveDist;
      });
      return candidates.map((c) => c.m);
    };

    // Caça sempre por todo o mapa atual (limita testes de A* por tick para zero travamentos em mapas com água)
    const ordered = gatherOrdered();
    let pathChecks = 0;
    for (const m of ordered) {
      const mtx = Math.floor(m.x / TS);
      const mty = Math.floor(m.y / TS);
      if (pathChecks < 5) {
        pathChecks++;
        const path = window.GridPathfinder.findPath(map, ptx, pty, mtx, mty, 3600);
        if (path !== null) return m;
        ignoredUntil.set(m.id, now + 6000);
      }
    }
    return null;
  }

  function isNearPortalTile(map, tx, ty, minTileDist = 2) {
    if (!map || !Array.isArray(map.portals)) return false;
    for (const p of map.portals) {
      if (Math.hypot((p.x || 0) - tx, (p.y || 0) - ty) <= minTileDist) return true;
    }
    return false;
  }

  // Rota do Bot opcional (data/spawns/<mapa>.json → botRoute): circuito fechado
  // que passa por todos os clusters. Sem rota, mantém a varredura por setores.
  let botRouteIdx = -1;
  let botRouteMapId = null;
  function pickBotRouteGoal(player, map) {
    const route = map && map.spawnFile && map.spawnFile.botRoute;
    const pts = route && Array.isArray(route.points) ? route.points.slice() : null;
    if (!pts || pts.length < 2) return null;
    if (route.loop && pts.length > 2) {
      const a = pts[0], b = pts[pts.length - 1];
      if (a[0] === b[0] && a[1] === b[1]) pts.pop();
    }
    if (botRouteMapId !== map.id || botRouteIdx < 0) {
      // Começa pelo waypoint mais próximo do jogador
      const ptx = player.x / TS, pty = player.y / TS;
      let best = 0, bestD = Infinity;
      pts.forEach(([x, y], i) => { const d = Math.hypot(x - ptx, y - pty); if (d < bestD) { bestD = d; best = i; } });
      botRouteIdx = best;
      botRouteMapId = map.id;
    } else {
      botRouteIdx = (botRouteIdx + 1) % pts.length;
    }
    for (let attempt = 0; attempt < pts.length; attempt++) {
      const [tx, ty] = pts[(botRouteIdx + attempt) % pts.length];
      if (window.GridPathfinder.isWalkable(map, tx, ty)) {
        botRouteIdx = (botRouteIdx + attempt) % pts.length;
        return { tx, ty };
      }
    }
    return null;
  }

  function pickFullMapPatrolGoal(cfg, player, map) {
    const routeGoal = pickBotRouteGoal(player, map);
    if (routeGoal) return routeGoal;
    const rawSpawners = (map.spawners || []).filter((s) => !s.isTrainer && isMonsterAllowed(cfg, s));
    const list = rawSpawners.length > 0 ? rawSpawners : (map.spawners || []).filter((s) => !s.isTrainer);
    if (list.length > 0) {
      // Agrupa por setores de 8x8 tiles para varrer todas as áreas do mapa em sequência sem ficar preso num único canto
      const sectorMap = new Map();
      for (const sp of list) {
        const sx = Math.floor((sp.x ?? 10) / 8);
        const sy = Math.floor((sp.y ?? 10) / 8);
        const skey = `${sx},${sy}`;
        if (!sectorMap.has(skey)) sectorMap.set(skey, sp);
      }
      const sectors = Array.from(sectorMap.values());
      const pool = sectors.length > 0 ? sectors : list;
      for (let attempt = 0; attempt < pool.length; attempt++) {
        const sp = pool[(patrolIdx + attempt) % pool.length];
        const tx = Math.max(1, Math.min((map.width || 40) - 2, Math.floor(sp.x ?? 10)));
        const ty = Math.max(1, Math.min((map.height || 30) - 2, Math.floor(sp.y ?? 10)));
        if (window.GridPathfinder.isWalkable(map, tx, ty) && !isNearPortalTile(map, tx, ty, 2)) {
          patrolIdx = (patrolIdx + attempt + 1) % pool.length;
          return { tx, ty };
        }
      }
    }
    // Fallback: ponto caminhável aleatório no mapa longe de portais
    const w = map.width || 40;
    const h = map.height || 30;
    for (let i = 0; i < 20; i++) {
      const tx = 2 + Math.floor(Math.random() * Math.max(1, w - 4));
      const ty = 2 + Math.floor(Math.random() * Math.max(1, h - 4));
      if (window.GridPathfinder.isWalkable(map, tx, ty) && !isNearPortalTile(map, tx, ty, 2)) return { tx, ty };
    }
    return { tx: Math.floor(player.x / TS), ty: Math.floor(player.y / TS) };
  }

  function checkAntiStuck(map, player, engine, tickDt, isMovingCmd) {
    if (!isMovingCmd) {
      lastPlayerX = player.x;
      lastPlayerY = player.y;
      stuckWatchTimer = 0;
      return false;
    }
    if (lastPlayerX === null || lastPlayerY === null) {
      lastPlayerX = player.x;
      lastPlayerY = player.y;
      return false;
    }
    const moved = Math.hypot(player.x - lastPlayerX, player.y - lastPlayerY);
    if (moved < 10) {
      stuckWatchTimer += tickDt;
      if (stuckWatchTimer >= 0.60) {
        stuckWatchTimer = 0;
        pathWaypoints = [];
        pathRecalcTimer = 0;
        if (currentTargetId) {
          ignoredUntil.set(currentTargetId, Date.now() + 8000);
          currentTargetId = null;
        }
        currentPatrolGoal = null;
        patrolTimer = 0;
        if (engine.unstuckStep) engine.unstuckStep();
        return true;
      }
    } else {
      lastPlayerX = player.x;
      lastPlayerY = player.y;
      stuckWatchTimer = 0;
    }
    return false;
  }

  function maybeAutoAdvanceRegion(cfg, state, player, monsters, map, engine) {
    if (!cfg.hunt.autoAdvanceRegion || !map || !state || !engine.loadRegion) return false;
    // Se o jogador teleportou manualmente para a cidade principal (Santuário de Atena), NÃO retira ele da cidade!
    if (manualTownHold && map.id === "sanctuary_athena") return false;
    if (map.id !== "sanctuary_athena") manualTownHold = false;
    // Não troca se o jogador estiver nos Trainers ou em combate ativo
    const nearTrainer = (monsters || []).some((m) => m.isTrainer && Math.hypot(m.x - player.x, m.y - player.y) <= 240);
    if (nearTrainer) return false;
    if (engine.isInCombat && engine.isInCombat()) return false;

    const lv = window.CharacterManager
      ? Number(window.CharacterManager.getEffectiveProgress(state).level || state.level || 1)
      : Number(state.level || 1);
    const regions = (C.WORLD_REGIONS || []).filter((r) => r.playable);
    const curReg = regions.find((r) => r.id === map.id);
    if (!curReg) return false;

    // Só avança se o nível atual já superou a faixa recomendada do mapa atual
    if (lv <= (curReg.maxRecommendedLevel || 999)) return false;

    const candidates = regions.filter((r) => r.id !== map.id && lv >= (r.reqLevel || 1) && lv <= (r.maxRecommendedLevel || 600));
    const bestNext = candidates.length > 0 ? candidates[0] : null;
    if (!bestNext) return false;

    reset();
    cfg.hunt.regionId = bestNext.id;
    cfg.hunt.centerX = null;
    cfg.hunt.centerY = null;
    cfg.hunt.selectedMonsters = {};
    const targetMap = window.WorldMaps && window.WorldMaps.getMap ? window.WorldMaps.getMap(bestNext.id) : null;
    const sp = (targetMap && (targetMap.defaultSpawn || targetMap.startTile)) || null;
    engine.loadRegion(bestNext.id, sp ? sp.x : undefined, sp ? sp.y : undefined);
    if (window.GameLog) {
      window.GameLog(`🤖 Bot avançou automaticamente para ${bestNext.name} (Nv.${lv})!`, "info");
    }
    return true;
  }

  /**
   * Torre do Abismo:
   *  - durante a Torre (ativada pelo bot OU pelo jogador): luta só dentro da arena, chefe primeiro, e volta ao centro entre as waves;
   *  - com "Ativar Torre do Abismo sozinho" marcado: anda até o portal e ativa (sem a janela de modificadores).
   */
  function handleAbyssTower(cfg, player, monsters, map, engine, tickDt) {
    const rift = engine && engine.getRift ? engine.getRift() : null;
    if (!rift || !map) return null;
    const arena = rift.getArena ? rift.getArena() : null;
    if (arena) {
      const ax = arena.x;
      const ay = arena.y;
      const R = Math.max(TS * 2, arena.r);
      const foes = monsters.filter((m) => m.state !== "dead" && m.isRift && Math.hypot(m.x - ax, m.y - ay) <= R + TS);
      foes.sort((a, b) => {
        const ra = a.isBoss ? 0 : (a.isMiniBoss ? 1 : 2);
        const rb = b.isBoss ? 0 : (b.isMiniBoss ? 1 : 2);
        if (ra !== rb) return ra - rb;
        return Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y);
      });
      currentPatrolGoal = null;
      lureHoldTimer = 0;
      const t = foes[0];
      if (t) {
        if (currentTargetId !== t.id) {
          currentTargetId = t.id;
          pathWaypoints = [];
          pathRecalcTimer = 0;
        }
        engine.selectMonster(t.id);
        const d = Math.hypot(t.x - player.x, t.y - player.y);
        const engage = cfg.hunt.keepDistance ? 148 : 88;
        if (d <= engage) {
          engine.clearBotMoveTarget();
          return { stopped: false, movingToTarget: false, activity: `🗼 Torre: atacando ${t.name}` };
        }
        // aproxima sem sair da arena
        const ang = Math.atan2(t.y - ay, t.x - ax);
        const dc = Math.min(Math.hypot(t.x - ax, t.y - ay), R - 24);
        const gx = ax + Math.cos(ang) * dc;
        const gy = ay + Math.sin(ang) * dc;
        if (!stepAlongPath(map, player, Math.floor(gx / TS), Math.floor(gy / TS), engine, tickDt)) engine.setBotMoveTarget(gx, gy);
        return { stopped: false, movingToTarget: true, activity: `🗼 Torre: indo até ${t.name}` };
      }
      if (Math.hypot(player.x - ax, player.y - ay) > R * 0.45) {
        if (!stepAlongPath(map, player, Math.floor(ax / TS), Math.floor(ay / TS), engine, tickDt)) engine.setBotMoveTarget(ax, ay);
        return { stopped: false, movingToTarget: true, activity: "🗼 Torre: voltando ao centro da arena" };
      }
      engine.clearBotMoveTarget();
      return { stopped: false, movingToTarget: false, activity: arena.phase === "countdown" ? "🗼 Torre: preparando..." : "🗼 Torre: aguardando a próxima wave" };
    }
    if (!cfg.hunt.autoAbyssTower || !rift.getPortal) return null;
    const portal = rift.getPortal();
    if (!portal || portal.region !== map.id || portal.expiresAt <= Date.now()) return null;
    if (rift.nearPortal && rift.nearPortal()) {
      engine.clearBotMoveTarget();
      if (rift.botStart) rift.botStart();
      return { stopped: false, movingToTarget: false, activity: "🗼 Ativando a Torre do Abismo..." };
    }
    const ok = stepAlongPath(map, player, Math.floor(portal.x / TS), Math.floor((portal.y + 40) / TS), engine, tickDt);
    if (!ok) return null; // portal inalcançável: segue caçando
    currentPatrolGoal = null;
    return { stopped: false, movingToTarget: true, activity: "🗼 Indo até a Torre do Abismo" };
  }

  function tick(ctx) {
    const { cfg, state, player, monsters, map, engine, tickDt } = ctx;
    if (!cfg.hunt.enabled) return { stopped: false };

    const stopHp = Number(cfg.hunt.stopHpPct || 0);
    const hpPct = (player.hp / Math.max(1, player.maxHp)) * 100;
    if (stopHp > 0 && hpPct < stopHp) {
      engine.clearBotMoveTarget();
      return { stopped: true, retreatNeeded: Boolean(cfg.hunt.retreatOnLowHp), reason: `HP abaixo de ${stopHp}%` };
    }
    if (cfg.hunt.stopOnFullInventory && state.inventory.length >= 100) {
      engine.clearBotMoveTarget();
      return { stopped: true, reason: "Inventário atingiu 100 itens" };
    }

    const center = ensureCenter(cfg, player, map);
    if (!center) return { stopped: false, activity: "Ocioso" };

    const towerRes = handleAbyssTower(cfg, player, monsters, map, engine, tickDt);
    if (towerRes) return towerRes;

    if (maybeAutoAdvanceRegion(cfg, state, player, monsters, map, engine)) {
      return { stopped: false, activity: "Avançando para nova região..." };
    }

    const followAttack = cfg.hunt.followAttack !== false;
    const prioritizeBoss = cfg.hunt.prioritizeBoss !== false;
    const lureEnabled = Boolean(cfg.hunt.lureEnabled);
    const lureMin = Math.max(2, Math.min(12, Number(cfg.hunt.lureMinMonsters || 4)));

    // Prioridade absoluta aos Chefes spawnados (para o Lure/patrulha, segue o Boss e ataca até derrotá-lo)
    if (prioritizeBoss) {
      const nowMs = Date.now();
      const bossesAlive = monsters.filter(
        (m) => m.state !== "dead" && !m.isTrainer && (m.isMap500Boss || m.isBoss) && (ignoredUntil.get(m.id) || 0) <= nowMs
      );
      if (bossesAlive.length > 0) {
        bossesAlive.sort((a, b) => {
          if (Boolean(a.isMap500Boss) !== Boolean(b.isMap500Boss)) return a.isMap500Boss ? -1 : 1;
          return Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y);
        });
        const ptx = Math.floor(player.x / TS);
        const pty = Math.floor(player.y / TS);
        let activeBoss = null;
        for (const b of bossesAlive) {
          const btx = Math.floor(b.x / TS);
          const bty = Math.floor(b.y / TS);
          if (window.GridPathfinder.findPath(map, ptx, pty, btx, bty, 3600) !== null) {
            activeBoss = b;
            break;
          }
          ignoredUntil.set(b.id, nowMs + 6000);
        }
        if (activeBoss) {
          if (currentTargetId !== activeBoss.id) {
            currentTargetId = activeBoss.id;
            targetChaseElapsed = 0;
            lastDistToTarget = Infinity;
            pathWaypoints = [];
            pathRecalcTimer = 0;
          }
          // Cancela Lure / Patrulha aleatória imediatamente para focar no Chefe
          currentPatrolGoal = null;
          lureRoamElapsed = 0;
          lureHoldTimer = 0;
          engine.selectMonster(activeBoss.id);

          const bDist = Math.hypot(activeBoss.x - player.x, activeBoss.y - player.y);
          const engageRange = cfg.hunt.keepDistance ? 148 : 88;

          if (cfg.hunt.keepDistance && bDist < 88) {
            const awayAng = Math.atan2(player.y - activeBoss.y, player.x - activeBoss.x);
            const kx = Math.floor((player.x + Math.cos(awayAng) * TS) / TS);
            const ky = Math.floor((player.y + Math.sin(awayAng) * TS) / TS);
            if (window.GridPathfinder.isWalkable(map, kx, ky)) {
              engine.setBotMoveTarget(kx * TS + 32, ky * TS + 32);
              checkAntiStuck(map, player, engine, tickDt, true);
              return { stopped: false, movingToTarget: true, activity: `👑 Kiting Chefe: ${activeBoss.name}` };
            }
          }

          if (bDist <= engageRange) {
            engine.clearBotMoveTarget();
            targetChaseElapsed = 0;
            lastDistToTarget = bDist;
            checkAntiStuck(map, player, engine, tickDt, false);
            return { stopped: false, movingToTarget: false, activity: `👑 Atacando Chefe: ${activeBoss.name}` };
          }

          if (bDist >= lastDistToTarget - 4) targetChaseElapsed += tickDt;
          else targetChaseElapsed = Math.max(0, targetChaseElapsed - tickDt * 0.5);
          lastDistToTarget = bDist;
          checkAntiStuck(map, player, engine, tickDt, true);

          const mtx = Math.floor(activeBoss.x / TS);
          const mty = Math.floor(activeBoss.y / TS);
          const ok = stepAlongPath(map, player, mtx, mty, engine, tickDt);
          if (!ok) {
            ignoredUntil.set(activeBoss.id, Date.now() + 5000);
            currentTargetId = null;
            engine.clearBotMoveTarget();
          }
          return { stopped: false, movingToTarget: true, activity: `👑 Seguindo Chefe: ${activeBoss.name}` };
        }
      }
    }

    // Modo Lure: anda pelo mapa juntando monstros na tela e atacando durante o trajeto!
    if (lureEnabled && map.id !== "sanctuary_athena") {
      const onScreenMobs = monsters.filter(
        (m) => m.state !== "dead" && !m.isTrainer && isMonsterAllowed(cfg, m) && Math.hypot(m.x - player.x, m.y - player.y) <= 340
      );
      if (lureHoldTimer > 0) {
        lureHoldTimer = Math.max(0, lureHoldTimer - tickDt);
      }
      const packReady = onScreenMobs.length >= lureMin || (lureHoldTimer > 0 && onScreenMobs.length > 0);
      if (onScreenMobs.length > 0) {
        onScreenMobs.sort((a, b) => Math.hypot(a.x - player.x, a.y - player.y) - Math.hypot(b.x - player.x, b.y - player.y));
        const nearestOnScreen = onScreenMobs[0];
        currentTargetId = nearestOnScreen.id;
        engine.selectMonster(nearestOnScreen.id);
      }
      if (packReady) {
        if (onScreenMobs.length >= lureMin) lureHoldTimer = Math.max(lureHoldTimer, 2.2);
        lureRoamElapsed = 0;
        if (cfg.hunt.keepDistance && onScreenMobs[0] && Math.hypot(onScreenMobs[0].x - player.x, onScreenMobs[0].y - player.y) < 88) {
          const awayAng = Math.atan2(player.y - onScreenMobs[0].y, player.x - onScreenMobs[0].x);
          const kx = Math.floor((player.x + Math.cos(awayAng) * TS) / TS);
          const ky = Math.floor((player.y + Math.sin(awayAng) * TS) / TS);
          if (window.GridPathfinder.isWalkable(map, kx, ky)) {
            engine.setBotMoveTarget(kx * TS + 32, ky * TS + 32);
            checkAntiStuck(map, player, engine, tickDt, true);
            return { stopped: false, movingToTarget: true, activity: `Lure (${onScreenMobs.length}/${lureMin}) • Kiting` };
          }
        }
        engine.clearBotMoveTarget();
        checkAntiStuck(map, player, engine, tickDt, false);
        return { stopped: false, movingToTarget: false, activity: `Lure: abatendo grupo (${onScreenMobs.length}/${lureMin})` };
      }

      // Ainda reunindo monstros -> segue patrulha contínua pelo mapa enquanto as skills disparam!
      if (onScreenMobs.length > 0) {
        lureRoamElapsed += tickDt;
        if (lureRoamElapsed >= 7.0) {
          lureRoamElapsed = 0;
          lureHoldTimer = 2.5;
        }
      } else {
        lureRoamElapsed = 0;
      }
      patrolTimer -= tickDt;
      const ptx = Math.floor(player.x / TS);
      const pty = Math.floor(player.y / TS);
      if (!currentPatrolGoal || patrolTimer <= 0 || (Math.abs(ptx - currentPatrolGoal.tx) <= 1 && Math.abs(pty - currentPatrolGoal.ty) <= 1)) {
        currentPatrolGoal = pickFullMapPatrolGoal(cfg, player, map);
        patrolTimer = 7.0;
        pathWaypoints = [];
      }
      if (currentPatrolGoal) {
        checkAntiStuck(map, player, engine, tickDt, true);
        const ok = stepAlongPath(map, player, currentPatrolGoal.tx, currentPatrolGoal.ty, engine, tickDt);
        if (!ok) {
          currentPatrolGoal = null;
          patrolTimer = 0;
        }
      }
      return { stopped: false, movingToTarget: true, activity: `Lure: juntando (${onScreenMobs.length}/${lureMin})` };
    }

    // Verifica alvo atual
    const roamFull = cfg.hunt.roamFullMap !== false;
    let target = currentTargetId ? monsters.find((m) => m.id === currentTargetId && m.state !== "dead") : null;
    if (target) {
      const dCenter = Math.hypot(target.x - center.px, target.y - center.py);
      if ((!roamFull && dCenter > Math.max(center.radiusPx * 2.8, 1900)) || !isMonsterAllowed(cfg, target)) {
        target = null;
      }
    }

    if (!target) {
      target = pickTarget(cfg, player, monsters, center, map);
      currentTargetId = target ? target.id : null;
      targetChaseElapsed = 0;
      lastDistToTarget = Infinity;
      pathWaypoints = [];
      pathRecalcTimer = 0;
    }

    if (target) {
      engine.selectMonster(target.id);
      const dist = Math.hypot(target.x - player.x, target.y - player.y);
      const engageRange = cfg.hunt.keepDistance ? 148 : 82;

      // Kiting: se estiver muito colado e Manter Distância estiver ativo, recua um passo
      if (cfg.hunt.keepDistance && dist < 88) {
        const awayAng = Math.atan2(player.y - target.y, player.x - target.x);
        const kx = Math.floor((player.x + Math.cos(awayAng) * TS) / TS);
        const ky = Math.floor((player.y + Math.sin(awayAng) * TS) / TS);
        if (window.GridPathfinder.isWalkable(map, kx, ky)) {
          engine.setBotMoveTarget(kx * TS + 32, ky * TS + 32);
          checkAntiStuck(map, player, engine, tickDt, true);
          return { stopped: false, movingToTarget: true, activity: `Kiting: ${target.name}` };
        }
      }

      // Opcional "Atacar Seguindo": quando desligado, ataca sem perseguir o alvo pelo mapa
      if (!followAttack) {
        engine.clearBotMoveTarget();
        targetChaseElapsed = 0;
        lastDistToTarget = dist;
        checkAntiStuck(map, player, engine, tickDt, false);
        return { stopped: false, movingToTarget: false, activity: dist <= 280 ? `Atacando parado: ${target.name}` : "Aguardando alvo no alcance" };
      }

      if (dist <= engageRange) {
        engine.clearBotMoveTarget();
        targetChaseElapsed = 0;
        lastDistToTarget = dist;
        checkAntiStuck(map, player, engine, tickDt, false);
      } else {
        // Detecta alvo preso / inalcançável após timeout configurável
        if (dist >= lastDistToTarget - 4) {
          targetChaseElapsed += tickDt;
        } else {
          targetChaseElapsed = Math.max(0, targetChaseElapsed - tickDt * 0.5);
        }
        lastDistToTarget = dist;

        checkAntiStuck(map, player, engine, tickDt, true);

        const maxTimeout = Math.max(2.5, Number(cfg.hunt.unreachableTimeoutSec || 3.5));
        if (targetChaseElapsed >= maxTimeout) {
          ignoredUntil.set(target.id, Date.now() + 6500);
          currentTargetId = null;
          engine.selectMonster(null);
          engine.clearBotMoveTarget();
          return { stopped: false, activity: "Buscando alvo..." };
        }

        const mtx = Math.floor(target.x / TS);
        const mty = Math.floor(target.y / TS);
        const ok = stepAlongPath(map, player, mtx, mty, engine, tickDt);
        if (!ok) {
          ignoredUntil.set(target.id, Date.now() + 6500);
          currentTargetId = null;
          engine.clearBotMoveTarget();
        }
      }
      return { stopped: false, movingToTarget: dist > engageRange, activity: `Caçando: ${target.name}` };
    }

    // Sem alvos no momento -> se roamFullMap ativo, patrulha spawners pelo mapa todo; senão volta ao centro
    if (roamFull) {
      patrolTimer -= tickDt;
      const ptx = Math.floor(player.x / TS);
      const pty = Math.floor(player.y / TS);
      if (!currentPatrolGoal || patrolTimer <= 0 || (Math.abs(ptx - currentPatrolGoal.tx) <= 1 && Math.abs(pty - currentPatrolGoal.ty) <= 1)) {
        currentPatrolGoal = pickFullMapPatrolGoal(cfg, player, map);
        patrolTimer = 8.0;
        pathWaypoints = [];
      }
      if (currentPatrolGoal) {
        checkAntiStuck(map, player, engine, tickDt, true);
        const ok = stepAlongPath(map, player, currentPatrolGoal.tx, currentPatrolGoal.ty, engine, tickDt);
        if (!ok) {
          currentPatrolGoal = null;
          patrolTimer = 0;
        }
        return { stopped: false, movingToTarget: true, activity: "Patrulhando todo o mapa" };
      }
    } else {
      const distCenter = Math.hypot(center.px - player.x, center.py - player.y);
      if (distCenter > 48) {
        checkAntiStuck(map, player, engine, tickDt, true);
        stepAlongPath(map, player, center.tx, center.ty, engine, tickDt);
        return { stopped: false, activity: "Voltando ao centro" };
      } else {
        engine.clearBotMoveTarget();
        checkAntiStuck(map, player, engine, tickDt, false);
      }
    }

    return { stopped: false, activity: "Patrulhando área" };
  }

  return { reset, tick, ensureCenter, setManualTownHold };
})();
