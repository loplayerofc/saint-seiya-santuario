/**
 * RiftRuntime — Torre do Abismo dentro do jogo (navegador).
 *
 *  1. Ao respawnar um GRUPO de monstros num mapa de caça há uma chance rara
 *     (data/rift.json → spawn) de surgir um portal/torre por alguns minutos.
 *  2. O jogador escolhe os modificadores (debuffs que aumentam XP/loot/dano)
 *     e entra: a área ao redor vira arena, os monstros normais somem dali.
 *  3. 12 waves (data/rift.json) com tempo (ou antecipadas ao limpar o campo); elites e
 *     mini-chefes usam ataques telegrafados (js/riftMechanics.js).
 *  4. Chefe final com mecânicas próprias, fase 2 e fúria por tempo.
 *  Falha: morrer, sair da arena, trocar de mapa ou deixar o campo transbordar.
 *
 * Regras puras e números: js/riftSystem.js (o servidor usa as mesmas).
 * Interface (painel de waves, escolha de modificadores, resultado): js/riftUI.js.
 * O engine cria com RiftRuntime.create(api) e chama update/draw/eventos.
 */
(function (root) {
  "use strict";

  const TAU = Math.PI * 2;

  function create(api) {
    const RS = root.RiftSystem;
    const RM = root.RiftMechanics;
    if (!RS || !RM) return null;
    const TS = api.TS;
    let portal = null;
    let run = null;
    let telegraphs = [];
    let uiTimer = 0;
    let time = 0;
    let modalOpen = false;
    let held = [];
    let mobSeq = 0;

    const cfg = () => RS.getConfig();
    const log = (msg, type = "warn") => { if (root.GameLog) root.GameLog(msg, type); };
    const ui = () => root.RiftUI || null;

    function riftState() {
      const st = api.getState();
      if (!st.rift || typeof st.rift !== "object") st.rift = { lastPortalAt: 0, runs: 0, cleared: 0, bestWave: 0 };
      return st.rift;
    }

    function isActive() {
      return Boolean(run && (run.phase === "countdown" || run.phase === "waves" || run.phase === "boss"));
    }

    function totals() {
      return run ? run.totals : null;
    }

    // ---------------- portal ----------------
    function arenaFits(x, y) {
      const R = cfg().arena.radiusTiles * TS;
      if (!api.canOccupy(x, y, 24) || api.isInSafeZone(x, y)) return false;
      let ok = 0;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        const px = x + Math.cos(a) * R * 0.6;
        const py = y + Math.sin(a) * R * 0.6;
        if (api.canOccupy(px, py, 16) && !api.isInSafeZone(px, py)) ok++;
      }
      return ok >= 8;
    }

    function findPortalSpot(nearX, nearY) {
      for (let ring = 0; ring <= 10; ring++) {
        const steps = ring === 0 ? 1 : 12;
        for (let s = 0; s < steps; s++) {
          const a = (s / steps) * TAU;
          const x = nearX + Math.cos(a) * ring * TS;
          const y = nearY + Math.sin(a) * ring * TS;
          if (arenaFits(x, y)) return { x, y };
        }
      }
      return null;
    }

    /** Chamado pelo engine quando um monstro respawna. */
    function onMonsterRespawn(m, monsters) {
      if (portal || run || !m || m.isTrainer || m.isRift) return;
      const c = cfg();
      const st = api.getState();
      const map = api.getMap();
      if (!map || Number(st.level || 1) < c.spawn.minLevel || !RS.isHuntingRegion(map)) return;
      const awLv = st.awakening && Number(st.awakening.level) || 0;
      if (RS.cooldownLeftMs(riftState().lastPortalAt, Date.now(), awLv) > 0) return;
      // "respawn de grupo": o 1º do grupo que volta depois do grupo inteiro limpo
      let chance = c.spawn.chancePerGroupRespawn;
      if (m.clusterId) {
        const mates = monsters.filter((o) => o !== m && o.clusterId === m.clusterId && !o.isTrainer);
        if (mates.some((o) => o.state !== "dead")) return;
      } else {
        chance /= 4;
      }
      if (Math.random() >= chance) return;
      spawnPortal(m.x, m.y);
    }

    function spawnPortal(x, y) {
      const spot = findPortalSpot(x, y);
      if (!spot) return null;
      const map = api.getMap();
      portal = { x: spot.x, y: spot.y, region: map.id, expiresAt: Date.now() + cfg().spawn.portalLifetimeSec * 1000, bornAt: Date.now() };
      riftState().lastPortalAt = Date.now();
      api.emitParticles(spot.x, spot.y - 40, "#ff1744", 40);
      api.triggerCameraShake(5, 0.4);
      const p = api.getPlayer();
      api.spawnFloatingText(p.x, p.y - 90, "🗼 UMA TORRE DO ABISMO SURGIU!", "#ff5252", 1.3);
      log(`🗼 Uma Torre do Abismo surgiu em ${map.name}! Ela some em ${Math.round(cfg().spawn.portalLifetimeSec / 60)} min. Chegue perto e aperte F para desafiá-la.`, "warn");
      return portal;
    }

    function nearPortal() {
      if (!portal || run) return null;
      const p = api.getPlayer();
      return Math.hypot(p.x - portal.x, p.y - portal.y) <= 90 ? portal : null;
    }

    /** F / toque perto do portal: abre a escolha de modificadores. */
    function tryInteract() {
      if (!nearPortal()) return false;
      if (modalOpen) return true;
      const U = ui();
      if (!U) { startRun([]); return true; }
      modalOpen = true;
      U.openModifiers({
        config: cfg(),
        totalsFor: (ids) => RS.modifierTotals(ids),
        expiresAt: portal.expiresAt,
        onConfirm: (ids) => { modalOpen = false; startRun(ids); },
        onCancel: () => { modalOpen = false; }
      });
      return true;
    }

    // ---------------- bot (só se o jogador marcar "Ativar Torre do Abismo sozinho") ----------------
    const LAST_MODS_KEY = "ss_rift_last_mods_v1";
    function loadLastMods() {
      try {
        const raw = root.localStorage ? JSON.parse(root.localStorage.getItem(LAST_MODS_KEY) || "[]") : [];
        const known = new Set(((cfg().modifiers) || []).map((m) => m.id));
        return Array.isArray(raw) ? raw.filter((id) => known.has(id)).slice(0, cfg().maxModifiers || 4) : [];
      } catch (e) { return []; }
    }
    function saveLastMods(ids) {
      try { if (root.localStorage) root.localStorage.setItem(LAST_MODS_KEY, JSON.stringify(ids || [])); } catch (e) { /* sem armazenamento */ }
    }
    function getPortal() {
      return portal && !run ? { x: portal.x, y: portal.y, region: portal.region, expiresAt: portal.expiresAt } : null;
    }
    function getArena() {
      return isActive() ? { x: run.center.x, y: run.center.y, r: run.R, phase: run.phase } : null;
    }
    /** Bot perto do portal: ativa direto (sem a janela), com os últimos modificadores escolhidos. */
    function botStart() {
      if (!nearPortal() || run) return false;
      if (modalOpen) {
        modalOpen = false;
        const U = ui();
        if (U && U.closeModifiers) U.closeModifiers();
      }
      const ids = loadLastMods();
      log(`🤖 Bot ativou a Torre do Abismo${ids.length ? ` (${ids.length} modificador(es) da última vez)` : " (sem modificadores)"}.`, "info");
      startRun(ids);
      return true;
    }

    // ---------------- execução ----------------
    async function startRun(modIds) {
      if (!portal || run) return;
      const tot = RS.modifierTotals(modIds);
      saveLastMods(tot.ids);
      const map = api.getMap();
      let id = `local-${Date.now().toString(36)}`;
      let seed = Math.floor(Math.random() * 1e9);
      let srvLevel = 0;
      const NS = root.NetworkSync;
      if (NS && NS.riftStartRemote) {
        try {
          const res = await NS.riftStartRemote({ region: map.id, mods: tot.ids });
          if (res && res.run) { id = res.run.id; seed = res.run.seed; srvLevel = Number(res.run.level) || 0; }
        } catch (err) {
          if (err && err.status && err.status < 500) {
            log(`🗼 A Torre recusou o desafio: ${err.message}`, "warn");
            const pl = api.getPlayer();
            if (pl) api.spawnFloatingText(pl.x, pl.y - 90, `🗼 ${err.message}`, "#ffab40", 1.1);
            portal = null;
            return;
          }
          // sem servidor: segue localmente (abates não contam no registro do servidor)
        }
      }
      if (!portal || run || api.getMap() !== map) return;
      const c = cfg();
      const rand = RS.rng(seed);
      const st = api.getState();
      // mesmo nível que o servidor usou (save salvo): XP e loot batem com o registro de abates
      const ref = RS.refMonster(srvLevel || st.level);
      const visuals = (map.spawners || []).filter((s) => !s.isBoss && !s.isMiniBoss && !s.isTrainer);
      run = {
        id, seed, rand, ref, visuals, totals: tot,
        region: map.id,
        center: { x: portal.x, y: portal.y },
        R: c.arena.radiusTiles * TS,
        plan: RS.wavePlan(tot),
        boss: RS.pickBoss(seed),
        phase: "countdown",
        timer: c.arena.countdownSec,
        wave: 0,
        queue: [],
        spawnTimer: 0,
        kills: 0,
        startedAt: Date.now(),
        outside: 0,
        bossMob: null,
        bossTimer: 0,
        result: null
      };
      riftState().runs = (riftState().runs || 0) + 1;
      holdNormalMobs();
      api.triggerCameraShake(6, 0.5);
      log(`🗼 Torre do Abismo ativada! ${tot.ids.length} modificador(es): +${Math.round(tot.rewards.xpPct * 100)}% XP, +${Math.round(tot.rewards.lootPct * 100)}% loot, +${Math.round(tot.rewards.dmgPct * 100)}% dano. Não saia da arena!`, "warn");
      if (ui()) ui().showPanel();
      pushUi(true);
    }

    function holdNormalMobs() {
      held = [];
      const R = run.R + 3 * TS;
      for (const m of api.getMonsters()) {
        if (m.isRift || m.isTrainer || m.state === "dead") continue;
        if (Math.hypot(m.x - run.center.x, m.y - run.center.y) > R) continue;
        m.state = "dead";
        m.respawnTimer = 1e9;
        m.riftHeld = true;
        held.push(m);
      }
      // os que estavam mortos perto da arena também esperam o fim
      for (const m of api.getMonsters()) {
        if (m.isRift || m.isTrainer || m.riftHeld || m.state !== "dead" || m.noRespawn) continue;
        if (Math.hypot(m.homeX - run.center.x, m.homeY - run.center.y) > R) continue;
        m.riftHeld = true;
        m.riftSavedTimer = m.respawnTimer;
        m.respawnTimer = 1e9;
        held.push(m);
      }
    }

    function releaseHeld() {
      for (const m of held) {
        if (!m.riftHeld) continue;
        m.riftHeld = false;
        m.respawnTimer = 3 + Math.random() * 6;
      }
      held = [];
    }

    function startWave() {
      run.wave += 1;
      const w = run.plan[run.wave - 1];
      const list = [];
      for (let i = 0; i < w.normal; i++) list.push("normal");
      // elites espalhados no meio da wave; mini-chefe por último
      for (let i = 0; i < w.elite; i++) list.splice(Math.floor(run.rand() * (list.length + 1)), 0, "elite");
      for (let i = 0; i < w.miniBoss; i++) list.push("miniBoss");
      for (const kind of list) run.queue.push({ kind, wave: run.wave });
      run.timer = cfg().waves.intervalSec;
      run.phase = "waves";
      const p = api.getPlayer();
      api.spawnFloatingText(p.x, p.y - 96, `WAVE ${run.wave} / ${cfg().waves.count}`, "#ffd54f", 1.35);
      if (w.miniBoss) log(`🗼 Wave ${run.wave}: um Arauto (mini-chefe) se aproxima!`, "warn");
      pushUi(true);
    }

    function aliveRift() {
      return api.getMonsters().filter((m) => m.isRift && m.state !== "dead");
    }

    function spawnPoint(minFromPlayer = 120) {
      const p = api.getPlayer();
      for (let i = 0; i < 30; i++) {
        const a = run.rand() * TAU;
        const r = run.R * (0.45 + run.rand() * 0.5);
        const x = run.center.x + Math.cos(a) * r;
        const y = run.center.y + Math.sin(a) * r;
        if (!api.canOccupy(x, y, 20) || api.isInSafeZone(x, y)) continue;
        if (Math.hypot(x - p.x, y - p.y) < minFromPlayer) continue;
        return { x, y };
      }
      return { x: run.center.x, y: run.center.y };
    }

    const KIND_PREFIX = { normal: "", elite: "Elite ", miniBoss: "Arauto ", boss: "" };
    const ELITE_ABILITIES = ["slam", "charge", "volley", "bomb"];

    function spawnMob(kind, wave, opts = {}) {
      const c = cfg();
      const map = api.getMap();
      const vis = opts.visual || (run.visuals.length ? run.visuals[Math.floor(run.rand() * run.visuals.length)] : { id: run.ref.id, name: run.ref.name, enemyRow: 0 });
      const s = RS.mobStats(kind, wave, run.ref, run.totals);
      const pos = opts.pos || spawnPoint(kind === "boss" ? 160 : 120);
      mobSeq += 1;
      let abilities = [];
      let cdRange = [6, 8];
      if (kind === "elite") {
        abilities = [ELITE_ABILITIES[Math.floor(run.rand() * ELITE_ABILITIES.length)]];
        cdRange = c.waves.elite.abilityCdSec || cdRange;
      } else if (kind === "miniBoss") {
        const a = Math.floor(run.rand() * ELITE_ABILITIES.length);
        abilities = [ELITE_ABILITIES[a], ELITE_ABILITIES[(a + 2) % ELITE_ABILITIES.length]];
        cdRange = c.waves.miniBoss.abilityCdSec || cdRange;
      } else if (kind === "boss") {
        abilities = (run.boss && run.boss.abilities) || ["slam"];
        cdRange = c.boss.abilityCdSec || cdRange;
      }
      const name = kind === "boss" && run.boss ? run.boss.name : `${opts.namePrefix || KIND_PREFIX[kind] || ""}${vis.name || "Sombra"}`;
      const m = {
        id: `rift_${run.id}_${mobSeq}`,
        templateId: vis.id || run.ref.id,
        zoneId: null,
        zoneName: "Torre do Abismo",
        name,
        level: s.level,
        enemyRow: vis.enemyRow != null ? vis.enemyRow : 0,
        sheetKey: vis.sheetKey || null,
        isBoss: s.isBoss,
        isMiniBoss: s.isMiniBoss,
        isTrainer: false,
        isRift: true,
        riftKind: kind,
        riftRunId: run.id,
        riftClone: Boolean(opts.clone),
        behavior: "boss",
        dropTableId: s.dropTableId,
        regionTag: map.id,
        homeX: run.center.x,
        homeY: run.center.y,
        x: pos.x,
        y: pos.y,
        radius: kind === "boss" ? 26 : (kind === "miniBoss" ? 22 : 18),
        hp: opts.hp || s.hp,
        maxHp: opts.hp || s.hp,
        atk: s.atk,
        def: s.def,
        attackIntervalSec: s.attackIntervalSec,
        speedMult: s.speedMult,
        gold: opts.clone ? 0 : s.gold,
        xpBase: opts.clone ? 1 : s.xpBase,
        xp: opts.clone ? 1 : s.xpBase,
        respawnSec: 0,
        noRespawn: true,
        patrolRadiusTiles: 1.5,
        aggroRadiusTiles: run.R / TS + 6,
        respawnMaxTimer: 0,
        spawnFade: 0.65,
        respawnTimer: 0,
        state: "chase",
        patrolTarget: null,
        patrolWait: 0.2,
        attackCooldown: 1.0,
        attackAnim: 0,
        hitFlash: 0,
        animTime: Math.random() * 4,
        facing: 0,
        moving: false,
        facingLeft: true,
        riftAbilities: abilities,
        riftCdRange: cdRange,
        riftAbilityCd: abilities.length ? cdRange[0] * (0.4 + run.rand() * 0.4) : 0,
        riftCast: 0,
        riftCastCount: 0
      };
      api.getMonsters().push(m);
      api.spawnFxBurst(pos.x, pos.y - 16, 1, "fx", kind === "boss" ? 140 : 82);
      api.emitParticles(pos.x, pos.y - 16, kind === "boss" ? (run.boss && run.boss.color) || "#ff5252" : (kind === "normal" ? "#ff8a80" : "#ff1744"), kind === "boss" ? 40 : 10);
      return m;
    }

    function spawnBoss() {
      // arte própria do chefe (assets/sprites/monsters/rift_<id>.png); sem ela, usa um monstro do mapa
      const sheetKey = run.boss ? `rift_${run.boss.id}` : null;
      const visual = sheetKey && root.GameEngine && root.GameEngine.hasMonsterSheet && root.GameEngine.hasMonsterSheet(sheetKey)
        ? { id: run.ref.id, name: run.boss.name, enemyRow: 0, sheetKey }
        : undefined;
      const m = spawnMob("boss", cfg().waves.count, { pos: spawnPoint(200), visual });
      m.riftBossId = run.boss ? run.boss.id : null;
      run.bossMob = m;
      run.phase = "boss";
      run.bossTimer = 0;
      run.enraged = false;
      api.triggerCameraShake(9, 0.8);
      const p = api.getPlayer();
      api.spawnFloatingText(p.x, p.y - 100, `👑 ${m.name.toUpperCase()}`, (run.boss && run.boss.color) || "#ff5252", 1.45);
      log(`👑 ${m.name} despertou! Fuja das áreas VERMELHAS e procure as áreas VERDES.`, "warn");
      pushUi(true);
    }

    function end(won, reason) {
      if (!run || run.result) return;
      const c = cfg();
      run.result = { won, reason, wave: run.wave, kills: run.kills, boss: run.boss ? run.boss.name : "", sec: Math.round((Date.now() - run.startedAt) / 1000) };
      run.phase = won ? "won" : "failed";
      const rs = riftState();
      rs.bestWave = Math.max(rs.bestWave || 0, won ? c.waves.count + 1 : Math.max(0, run.wave - 1));
      if (won) rs.cleared = (rs.cleared || 0) + 1;
      rs.lastRunAt = Date.now();
      // remove o que sobrou da Torre
      const mons = api.getMonsters();
      for (let i = mons.length - 1; i >= 0; i--) {
        if (mons[i].isRift) mons.splice(i, 1);
      }
      telegraphs = [];
      releaseHeld();
      portal = null;
      const result = Object.assign({}, run.result);
      const runId = run.id;
      const NS = root.NetworkSync;
      let resUi = null;
      if (ui()) { ui().hidePanel(); resUi = ui().showResult(result); }
      if (NS && NS.riftFinishRemote && !String(runId).startsWith("local-")) {
        NS.riftFinishRemote({ runId, won }).then((res) => {
          if (res && res.relics) {
            api.getState().abyssRelics = res.relics;
            if (res.relic && root.AbyssRelics) {
              const def = root.AbyssRelics.get(res.relic.id);
              if (def) log(res.relic.duplicate ? `🔮 ${def.name} repetida: +${res.relic.essence || 1} Essência do Abismo.` : `🔮 NOVA RELÍQUIA: ${def.name}! Equipe na Mochila → Talismã do Abismo.`, "loot");
            }
            if (root.GameUI && typeof root.GameUI.renderAll === "function") root.GameUI.renderAll();
          }
          if (won && resUi && resUi.setRelic) resUi.setRelic(res || null);
        }).catch(() => { if (won && resUi && resUi.setRelic) resUi.setRelic(null); });
      } else if (won && resUi && resUi.setRelic) {
        resUi.setRelic({ offline: true });
      }
      log(won
        ? `🏆 Torre do Abismo conquistada! ${result.kills} inimigos e ${result.boss} derrotados em ${Math.floor(result.sec / 60)}min${result.sec % 60}s.`
        : `💀 A Torre do Abismo venceu: ${reason}. Você chegou à wave ${result.wave}.`, won ? "loot" : "warn");
      run = null;
      api.uiSync();
    }

    // ---------------- IA das habilidades ----------------
    /**
     * Chamado pelo engine para cada monstro da Torre vivo. true = está
     * conjurando (fica parado e não ataca corpo a corpo neste quadro).
     */
    function tickMonster(m, dt, distPlayer) {
      if (!run || !m.isRift) return false;
      if (m.riftCast > 0) {
        m.riftCast -= dt;
        m.moving = false;
        return true;
      }
      if (!m.riftAbilities || !m.riftAbilities.length) return false;
      m.riftAbilityCd -= dt;
      const range = m.riftKind === "boss" ? run.R * 2.2 : 330;
      if (m.riftAbilityCd > 0 || distPlayer > range) return false;
      castAbility(m);
      return m.riftCast > 0;
    }

    function castAbility(m) {
      const c = cfg();
      const p = api.getPlayer();
      let id;
      if (m.riftKind === "boss" && run.boss) {
        const lowHp = m.hp / m.maxHp <= Number(run.boss.phase2At || 0.5);
        m.riftCastCount += 1;
        if (lowHp && (run.boss.phase2 || []).length && (m.riftCastCount % 3 === 0 || !m.riftPhase2Seen)) {
          const p2 = run.boss.phase2;
          id = p2[(m.riftPhase2Idx || 0) % p2.length];
          m.riftPhase2Idx = (m.riftPhase2Idx || 0) + 1;
          if (!m.riftPhase2Seen) {
            m.riftPhase2Seen = true;
            api.spawnFloatingText(m.x, m.y - 120, "FASE 2!", "#ff1744", 1.4);
            log(`👑 ${m.name} entrou na FASE 2!`, "warn");
          }
        } else {
          id = m.riftAbilities[Math.floor(run.rand() * m.riftAbilities.length)];
        }
      } else {
        id = m.riftAbilities[Math.floor(run.rand() * m.riftAbilities.length)];
      }
      const dmgTable = m.riftKind === "boss" ? c.mechanics.boss : (m.riftKind === "miniBoss" ? c.mechanics.miniBoss : c.mechanics.elite);
      const res = RM.cast(id, {
        self: { x: m.x, y: m.y },
        target: { x: p.x, y: p.y },
        arena: { x: run.center.x, y: run.center.y, R: run.R },
        rand: run.rand,
        fast: run.totals.effects.telegraphFastPct,
        dmg: dmgTable || {},
        scale: m.riftKind === "miniBoss" ? 1.3 : 1,
        isBoss: m.riftKind === "boss",
        safeCount: run.boss ? run.boss.wipeSafeCount : 2,
        canStand: (x, y) => api.canOccupy(x, y, 14) && !api.isInSafeZone(x, y)
      });
      const range = m.riftCdRange || [6, 8];
      const enrage = run.enraged && m.riftKind === "boss" ? 0.75 : 1;
      m.riftAbilityCd = (range[0] + run.rand() * Math.max(0, range[1] - range[0])) * enrage + res.castSec;
      m.riftCast = res.castSec;
      m.attackAnim = Math.max(m.attackAnim, 0.4);
      if (res.move && res.move.at === "start" && api.canOccupy(res.move.x, res.move.y, m.radius)) {
        api.emitParticles(m.x, m.y - 20, "#80deea", 14);
        m.x = res.move.x;
        m.y = res.move.y;
        api.emitParticles(m.x, m.y - 20, "#80deea", 14);
      }
      for (const t of res.telegraphs) {
        t.owner = m;
        if (res.move && res.move.at === "resolve" && t === res.telegraphs[0]) t.move = res.move;
        telegraphs.push(t);
      }
      if (res.summon) {
        const hp = Math.round(RS.mobStats("elite", cfg().waves.count, run.ref, run.totals).hp * 0.6);
        for (let i = 0; i < res.summon; i++) {
          spawnMob("elite", cfg().waves.count, { clone: true, hp, namePrefix: "Sombra de ", visual: { id: m.templateId, name: m.name, enemyRow: m.enemyRow, sheetKey: m.sheetKey } });
        }
        log(`👑 ${m.name} invocou sombras!`, "warn");
      }
      const label = res.telegraphs.find((t) => t.label);
      if (label) api.spawnFloatingText(m.x, m.y - (m.isBoss ? 118 : 92), label.label, m.riftKind === "boss" ? "#ff8a80" : "#ffab91", m.riftKind === "boss" ? 1.1 : 0.9);
    }

    function resolveTelegraphs(dt) {
      const p = api.getPlayer();
      const done = RM.update(telegraphs, dt, { x: p.x, y: p.y });
      if (!done.length) return;
      const tot = run.totals;
      for (const t of done) {
        const cx = t.shape === "line" ? (t.x1 + t.x2) / 2 : t.x;
        const cy = t.shape === "line" ? (t.y1 + t.y2) / 2 : t.y;
        api.emitParticles(cx, cy, t.shape === "wipe" ? "#ff1744" : "#ff5252", t.shape === "wipe" ? 40 : 14);
        if (t.shape === "wipe" || t.dmgPct >= 0.45) api.triggerCameraShake(t.shape === "wipe" ? 10 : 6, 0.35);
        if (t.move && t.owner && t.owner.state !== "dead" && api.canOccupy(t.move.x, t.move.y, t.owner.radius)) {
          t.owner.x = t.move.x;
          t.owner.y = t.move.y;
        }
        if (RM.hits(t, p.x, p.y)) {
          const enr = run.enraged && t.owner && t.owner.riftKind === "boss" ? 1 + Number(cfg().boss.enrageDmgPct || 0) : 1;
          api.hurtPlayerPct(t.dmgPct * enr * (1 + tot.effects.monsterDmgPct), t.label || "Golpe da Torre", cfg().mechanics.maxPlayerMitigation);
        } else if (t.shape === "wipe" || t.shape === "mark") {
          api.spawnFloatingText(p.x, p.y - 60, "SALVO!", "#69f0ae", 1.05);
        }
        if (!run) return; // morreu e a Torre acabou
      }
      telegraphs = telegraphs.filter((t) => !t.resolved);
    }

    // ---------------- laço principal ----------------
    function update(dt) {
      time += dt;
      if (portal && !run && Date.now() > portal.expiresAt) {
        log("🗼 A Torre do Abismo se desfez sem ser desafiada.", "info");
        portal = null;
        if (modalOpen && ui()) { ui().closeModifiers(); modalOpen = false; }
      }
      if (!run || run.result) return;
      const c = cfg();
      const map = api.getMap();
      if (!map || map.id !== run.region) { end(false, "você saiu do mapa"); return; }

      // fora da arena (ou na zona segura) por tempo demais
      const p = api.getPlayer();
      const out = Math.hypot(p.x - run.center.x, p.y - run.center.y) > run.R + TS || api.isInSafeZone(p.x, p.y);
      if (out) {
        const before = Math.ceil(c.arena.outsideGraceSec - run.outside);
        run.outside += dt;
        const left = Math.ceil(c.arena.outsideGraceSec - run.outside);
        if (left !== before && left > 0) api.spawnFloatingText(p.x, p.y - 70, `VOLTE PARA A ARENA! ${left}s`, "#ff5252", 1.05);
        if (run.outside >= c.arena.outsideGraceSec) { end(false, "você abandonou a arena"); return; }
      } else {
        run.outside = 0;
      }

      if (run.phase === "countdown") {
        run.timer -= dt;
        if (run.timer <= 0) startWave();
      } else if (run.phase === "waves") {
        run.timer -= dt;
        run.spawnTimer -= dt;
        const alive = aliveRift().length;
        if (run.queue.length && alive < c.waves.fieldCap && run.spawnTimer <= 0) {
          const next = run.queue.shift();
          spawnMob(next.kind, next.wave);
          run.spawnTimer = c.waves.spawnStaggerSec;
        }
        if (alive + run.queue.length > c.waves.overflowFail) { end(false, "a Torre transbordou de inimigos"); return; }
        const cleared = alive === 0 && run.queue.length === 0;
        if (run.wave < c.waves.count) {
          if (run.timer <= 0 || cleared) startWave();
        } else if (cleared) {
          const minSec = Number(c.boss.minRunSecBeforeBoss || 0);
          const elapsed = (Date.now() - run.startedAt) / 1000;
          run.bossWait = Math.max(0, minSec - elapsed);
          if (run.bossWait <= 0) spawnBoss();
        }
      } else if (run.phase === "boss") {
        run.bossTimer += dt;
        if (!run.enraged && run.bossTimer >= c.boss.enrageSec && run.bossMob && run.bossMob.state !== "dead") {
          run.enraged = true;
          run.bossMob.atk = Math.round(run.bossMob.atk * (1 + Number(c.boss.enrageDmgPct || 0)));
          api.spawnFloatingText(run.bossMob.x, run.bossMob.y - 120, "FÚRIA!", "#ff1744", 1.5);
          log(`👑 ${run.bossMob.name} entrou em FÚRIA: dano muito maior e ataques mais rápidos!`, "warn");
        }
      }
      resolveTelegraphs(dt);
      if (!run) return;
      uiTimer -= dt;
      if (uiTimer <= 0) pushUi(false);
    }

    function snapshot() {
      if (!run) return null;
      const c = cfg();
      const alive = aliveRift();
      const nextWave = run.plan[run.wave] || null;
      return {
        phase: run.phase,
        wave: run.wave,
        waves: c.waves.count,
        field: alive.length,
        queue: run.queue.length,
        nextWaveSize: nextWave ? nextWave.total : 0,
        nextWaveIndex: nextWave ? nextWave.index : 0,
        timer: Math.max(0, run.timer),
        interval: run.phase === "countdown" ? c.arena.countdownSec : c.waves.intervalSec,
        toClear: alive.length + run.queue.length,
        overflow: c.waves.overflowFail,
        bossWait: run.bossWait || 0,
        boss: run.bossMob && run.bossMob.state !== "dead" ? { name: run.bossMob.name, hp: run.bossMob.hp, maxHp: run.bossMob.maxHp, enraged: run.enraged, enrageIn: Math.max(0, c.boss.enrageSec - run.bossTimer) } : null,
        bossName: run.boss ? run.boss.name : "Chefe",
        rewards: run.totals.rewards,
        mods: run.totals.ids.map((id) => (c.modifiers.find((m) => m.id === id) || {}).name || id),
        outside: run.outside > 0 ? Math.max(0, c.arena.outsideGraceSec - run.outside) : 0
      };
    }

    function pushUi(force) {
      uiTimer = 0.2;
      const U = ui();
      if (U && run) U.updatePanel(snapshot(), force);
    }

    // ---------------- eventos do engine ----------------
    function onKill(m) {
      if (!run || !m.isRift || m.riftRunId !== run.id) return;
      run.kills += 1;
      if (m.riftKind === "boss") {
        end(true, "chefe derrotado");
      }
    }
    function onPlayerDeath() {
      if (run && !run.result) end(false, "você caiu em combate");
    }
    function onRegionChange() {
      if (run && !run.result) end(false, "você saiu do mapa");
      portal = null;
      telegraphs = [];
    }

    // ---------------- modificadores aplicados ao combate ----------------
    const fx = () => (isActive() ? run.totals.effects : null);
    function playerDmgMult(m) { return isActive() && m && m.isRift ? 1 + run.totals.rewards.dmgPct : 1; }
    function xpMult(m) { return m && m.isRift && run ? 1 + run.totals.rewards.xpPct : 1; }
    function lootMult(m) { return m && m.isRift && run ? 1 + run.totals.rewards.lootPct : 1; }
    function healMult() { const e = fx(); return e ? Math.max(0.1, 1 + e.healPct) : 1; }
    function cosmoCostMult() { const e = fx(); return e ? 1 + e.cosmoCostPct : 1; }
    function playerDefMult(m) { const e = fx(); return e && m && m.isRift ? Math.max(0.1, 1 + e.playerDefPct) : 1; }
    function dodgeAllowed(m) { const e = fx(); return !(e && m && m.isRift && e.noDodge); }
    function maxAttackers(def) { return isActive() ? Math.max(def, cfg().waves.maxSimultaneousAttackers || def) : def; }

    // ---------------- desenho ----------------
    function drawPortal(ctx) {
      if (!portal) return;
      const { x, y } = portal;
      const t = time;
      ctx.save();
      // brilho no chão
      const g = ctx.createRadialGradient(x, y, 4, x, y, 70);
      g.addColorStop(0, "rgba(255, 23, 68, 0.55)");
      g.addColorStop(1, "rgba(255, 23, 68, 0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, 70, 30, 0, 0, TAU); ctx.fill();
      // anel de runas girando
      ctx.strokeStyle = `rgba(255, 82, 82, ${0.55 + Math.sin(t * 3) * 0.25})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(x, y, 46, 18, 0, 0, TAU); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = t * 1.2 + (i / 8) * TAU;
        ctx.fillStyle = "rgba(255, 138, 128, 0.9)";
        ctx.fillRect(x + Math.cos(a) * 46 - 2, y + Math.sin(a) * 18 - 2, 4, 4);
      }
      // obelisco
      const bob = Math.sin(t * 2) * 3;
      ctx.fillStyle = "#1b0f14";
      ctx.strokeStyle = "#5d1f2a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 18, y);
      ctx.lineTo(x - 11, y - 92);
      ctx.lineTo(x, y - 108);
      ctx.lineTo(x + 11, y - 92);
      ctx.lineTo(x + 18, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // runas
      ctx.strokeStyle = `rgba(255, 64, 64, ${0.6 + Math.sin(t * 5) * 0.35})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const ry = y - 18 - i * 19;
        ctx.beginPath(); ctx.moveTo(x - 6, ry); ctx.lineTo(x, ry - 7); ctx.lineTo(x + 6, ry); ctx.stroke();
      }
      // cristal no topo
      ctx.fillStyle = "#ff1744";
      ctx.shadowColor = "#ff1744";
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.moveTo(x, y - 140 + bob); ctx.lineTo(x + 10, y - 124 + bob); ctx.lineTo(x, y - 112 + bob); ctx.lineTo(x - 10, y - 124 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      if (!run) {
        const left = Math.max(0, Math.ceil((portal.expiresAt - Date.now()) / 1000));
        api.drawWorldLabel(`🗼 Torre do Abismo  ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, x, y - 150, "#ff8a80");
      }
    }

    /** Chão: arena, auras dos elites/chefes e áreas vermelhas/verdes. */
    function drawGround(ctx) {
      if (run && !run.result) {
        const { x, y } = run.center;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 45, 45, ${0.45 + Math.sin(time * 2.5) * 0.2})`;
        ctx.lineWidth = 4;
        ctx.setLineDash([18, 10]);
        ctx.lineDashOffset = -time * 30;
        ctx.beginPath(); ctx.arc(x, y, run.R, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(60, 0, 10, 0.12)";
        ctx.beginPath(); ctx.arc(x, y, run.R, 0, TAU); ctx.fill();
        ctx.restore();
        for (const m of api.getMonsters()) {
          if (!m.isRift || m.state === "dead" || m.riftKind === "normal") continue;
          const col = m.riftKind === "boss" ? (run.boss && run.boss.color) || "#ff5252" : (m.riftKind === "miniBoss" ? "#d500f9" : "#ff6d00");
          const rr = m.riftKind === "boss" ? 46 : (m.riftKind === "miniBoss" ? 34 : 26);
          ctx.save();
          ctx.globalAlpha = 0.5 + Math.sin(time * 6 + m.x) * 0.2;
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.shadowColor = col;
          ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.ellipse(m.x, m.y + 4, rr, rr * 0.42, 0, 0, TAU); ctx.stroke();
          ctx.restore();
        }
      }
      for (const t of telegraphs) RM.draw(ctx, t, time);
    }

    /** Entidades com profundidade (o portal entra na ordenação por Y). */
    function addDrawables(list) {
      if (portal) list.push({ y: portal.y, kind: "rift", draw: drawPortal });
    }

    /** Por cima de tudo: seta até a área verde mais próxima quando há perigo. */
    function drawOverlay(ctx) {
      if (!run) return;
      const p = api.getPlayer();
      let best = null;
      for (const t of telegraphs) {
        if (!t.safe || (t.shape !== "wipe" && t.shape !== "mark")) continue;
        for (const s of t.safe) {
          const d = Math.hypot(s.x - p.x, s.y - p.y);
          if (d > s.r && (!best || d < best.d)) best = { s, d };
        }
      }
      if (!best) return;
      const a = Math.atan2(best.s.y - p.y, best.s.x - p.x);
      ctx.save();
      ctx.translate(p.x + Math.cos(a) * 54, p.y - 30 + Math.sin(a) * 54);
      ctx.rotate(a);
      ctx.fillStyle = "rgba(105, 240, 174, 0.95)";
      ctx.strokeStyle = "rgba(0, 60, 20, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, -11); ctx.lineTo(-3, 0); ctx.lineTo(-8, 11); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    function minimapMarker() {
      if (portal) return { x: portal.x / TS, y: portal.y / TS, color: "#ff1744", pulse: true };
      return null;
    }

    function getDebug() {
      return { portal, run: run ? Object.assign({}, run, { rand: undefined, visuals: run.visuals.length }) : null, telegraphs: telegraphs.length };
    }

    return {
      onMonsterRespawn, nearPortal, tryInteract, getPortal, getArena, botStart, update, tickMonster, onKill, onPlayerDeath, onRegionChange,
      isActive, totals, playerDmgMult, xpMult, lootMult, healMult, cosmoCostMult, playerDefMult, dodgeAllowed, maxAttackers,
      drawGround, addDrawables, drawOverlay, minimapMarker, snapshot, getDebug,
      // depuração / testes no navegador
      _forcePortal: () => { const p = api.getPlayer(); riftState().lastPortalAt = 0; return spawnPortal(p.x + 3 * TS, p.y); },
      _startRun: (ids) => startRun(ids || []),
      _skipToWave: (n) => { if (run) { run.wave = Math.max(0, n - 1); run.queue = []; startWave(); } },
      _spawnBoss: () => {
        if (!run) return;
        run.queue = [];
        const mons = api.getMonsters();
        for (let i = mons.length - 1; i >= 0; i--) if (mons[i].isRift) mons.splice(i, 1);
        run.wave = cfg().waves.count;
        spawnBoss();
      }
    };
  }

  root.RiftRuntime = { create };
}(typeof window !== "undefined" ? window : globalThis));
