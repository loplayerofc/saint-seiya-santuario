(function () {
  const C = window.SSConfig;

  const ASSET_MANIFEST = [
    { key: "tiles", url: "assets/tiles/world_tiles_64.png?v=20261122ax", label: "Tileset Modular 64x64 do Santuário" },
    { key: "biomeTiles", url: "assets/tiles/biome_tiles_64.png?v=20261122ax", label: "Biomas Temáticos 64x64" },
    { key: "terrainTiles", url: "assets/tiles/terrain_atlas_64.png?v=20261122ax", label: "Terrenos Sem Emendas 64x64" },
    { key: "propTiles", url: "assets/tiles/props_atlas_64.png?v=20261122ax", label: "Cenário & Objetos 64x64" },
    { key: "saint_pegasus", url: "assets/sprites/saints/pegasus.png", label: "Spritesheet Pégaso (4 direções)" },
    { key: "saint_dragon", url: "assets/sprites/saints/dragon.png", label: "Spritesheet Dragão (4 direções)" },
    { key: "saint_cygnus", url: "assets/sprites/saints/cygnus.png", label: "Spritesheet Cisne (4 direções)" },
    { key: "saint_andromeda", url: "assets/sprites/saints/andromeda.png", label: "Spritesheet Andrômeda (4 direções)" },
    { key: "saint_phoenix", url: "assets/sprites/saints/phoenix.png", label: "Spritesheet Fênix (4 direções)" },
    { key: "enemies", url: "assets/sprites/enemies_sheet.png", label: "Spritesheet de Monstros e Chefes" },
    { key: "mob_black_knight", url: "assets/sprites/monsters/black_knight.png", label: "Cavaleiro Negro (4 direções)" },
    { key: "npcs", url: "assets/sprites/npcs_sheet.png", label: "Spritesheet de NPCs do Santuário" },
    { key: "npc_mu", url: "assets/sprites/npcs/mu_aries.png", label: "Mu de Áries (4 direções)" },
    { key: "npc_kiki", url: "assets/sprites/npcs/kiki.png?v=20261122ax", label: "Kiki (4 direções)" },
    { key: "npc_marin", url: "assets/sprites/npcs/marin.png?v=20261122ax", label: "Marin de Águia (4 direções)" },
    { key: "npc_athena", url: "assets/sprites/npcs/athena.png?v=20261122ax", label: "Saori / Atena (4 direções)" },
    { key: "npc_shina", url: "assets/sprites/npcs/shina.png?v=20261122ax", label: "Shina de Ofiúco (4 direções)" },
    { key: "fx", url: "assets/sprites/fx_sheet.png", label: "Efeitos de Cosmo" },
    { key: "seiyaFx", url: "assets/sprites/seiya_fx_sheet.png?v=20261122ax", label: "Efeitos Cósmicos de Pégaso" },
    { key: "dragonFx", url: "assets/sprites/dragon_fx_sheet.png?v=20261122ax", label: "Efeitos Cósmicos do Dragão" },
    { key: "cygnusFx", url: "assets/sprites/cygnus_fx_sheet.png?v=20261122ax", label: "Efeitos Cósmicos do Cisne" },
    { key: "andromedaFx", url: "assets/sprites/andromeda_fx_sheet.png?v=20261122ax", label: "Efeitos Cósmicos de Andrômeda" },
    { key: "phoenixFx", url: "assets/sprites/phoenix_fx_sheet.png?v=20261122ax", label: "Efeitos Cósmicos da Fênix" },
    { key: "items", url: "assets/sprites/items_sheet.png", label: "Ícones de Armaduras e Itens" },
    { key: "armorSets", url: "assets/sprites/armor_sets_sheet.png?v=20261122ax", label: "Conjuntos das Constelações" },
    { key: "craftMaterials", url: "assets/sprites/craft_materials_sheet.png?v=20261122ax", label: "Materiais de Forja" },
    { key: "characterFragments", url: "assets/sprites/character_fragments_sheet.png?v=20261122ax", label: "Fragmentos dos Cavaleiros (Quebra-Cabeça)" },
    { key: "lm_fire_clock", url: "assets/landmarks/fire_clock_giant.png?v=20261122ax", label: "Marco: Relógio de Fogo" },
    { key: "lm_athena_statue", url: "assets/landmarks/athena_statue_giant.png?v=20261122ax", label: "Marco: Estátua de Atena" },
    { key: "lm_zodiac_temple", url: "assets/landmarks/zodiac_temple_facade.png?v=20261122ax", label: "Marco: Fachada Dórica" },
    { key: "lm_rodorio_market", url: "assets/landmarks/rodorio_market_giant.png?v=20261122ax", label: "Marco: Mercado de Rodório" },
    { key: "lm_mu_tower", url: "assets/landmarks/mu_tower_giant.png?v=20261122ax", label: "Marco: Torre de Mu" },
    { key: "lm_queen_volcano", url: "assets/landmarks/queen_volcano_giant.png?v=20261122ax", label: "Marco: Vulcão Rainha da Morte" },
    { key: "lm_ikki_rock", url: "assets/landmarks/ikki_rock_giant.png?v=20261122ax", label: "Marco: Rochedo de Ikki" },
    { key: "lm_odin_statue", url: "assets/landmarks/odin_statue_giant.png?v=20261122ax", label: "Marco: Estátua de Odin" },
    { key: "lm_valhalla_palace", url: "assets/landmarks/valhalla_palace_giant.png?v=20261122ax", label: "Marco: Palácio Valhalla" },
    { key: "lm_poseidon_pillar", url: "assets/landmarks/poseidon_main_pillar.png?v=20261122ax", label: "Marco: Pilar Principal" },
    { key: "lm_hades_castle", url: "assets/landmarks/hades_castle_giant.png?v=20261122ax", label: "Marco: Castelo de Hades" },
    { key: "aura_pegasus", url: "assets/fx/aura-seiya-meteoro-de-pegaso.png?v=20261122ax", label: "Aura do Cosmo: Seiya de Pégaso" },
    { key: "aura_dragon", url: "assets/fx/aura-shiryu-escudo-do-dragao.png?v=20261122ax", label: "Aura do Cosmo: Shiryu de Dragão" },
    { key: "aura_cygnus", url: "assets/fx/aura-hyoga-po-de-diamante.png?v=20261122ax", label: "Aura do Cosmo: Hyoga de Cisne" },
    { key: "aura_andromeda", url: "assets/fx/aura-shun-corrente-nebulosa.png?v=20261122ax", label: "Aura do Cosmo: Shun de Andrômeda" },
    { key: "aura_phoenix", url: "assets/fx/aura-ikki-asas-da-fenix.png?v=20261122ax", label: "Aura do Cosmo: Ikki de Fênix" }
  ];

  // As folhas de remake são opcionais: o jogo original continua sendo o fallback.
  const REMAKE_ASSETS = {
    biomeTiles: "mapa/biomas.png", terrainTiles: "mapa/terreno.png", propTiles: "mapa/objetos.png",
    lm_fire_clock: "mapa/relogio.png", lm_zodiac_temple: "mapa/templos.png", lm_rodorio_market: "mapa/mercado.png",
    saint_pegasus: "personagens/pegasus.png", saint_dragon: "personagens/dragon.png",
    saint_cygnus: "personagens/cygnus.png", saint_andromeda: "personagens/andromeda.png",
    saint_phoenix: "personagens/phoenix.png",
    seiyaFx: "habilidades/seiya.png", dragonFx: "habilidades/dragon.png",
    cygnusFx: "habilidades/cygnus.png", andromedaFx: "habilidades/andromeda.png",
    phoenixFx: "habilidades/phoenix.png",
    aura_pegasus: "auras/pegasus.png", aura_dragon: "auras/dragon.png",
    aura_cygnus: "auras/cygnus.png", aura_andromeda: "auras/andromeda.png",
    aura_phoenix: "auras/phoenix.png"
  };

  function updateLoaderUI(percent, text) {
    const bar = document.getElementById("loading-bar-fill");
    const pct = document.getElementById("loading-percent-text");
    const st = document.getElementById("loading-status-text");
    if (bar) bar.style.width = percent + "%";
    if (pct) pct.textContent = Math.round(percent) + "%";
    if (st) st.textContent = text;
  }

  async function fetchImageWithProgress(url, onChunk) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Falha ao carregar " + url);
    const total = Number(res.headers.get("content-length")) || 40000;
    let loaded = 0;

    let blob;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        onChunk(Math.min(1, loaded / total));
      }
      blob = new Blob(chunks, { type: "image/png" });
    } else {
      blob = await res.blob();
      onChunk(1);
    }

    const objUrl = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = objUrl;
      if (img.decode) await img.decode();
      else await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
      return img;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async function loadAllAssetsProgressively() {
    const raw = {};
    // Até quatro downloads/decodificações simultâneos, evitando serializar
    // dezenas de arquivos sem sobrecarregar dispositivos de pouca memória.
    const fractions = new Array(ASSET_MANIFEST.length).fill(0);
    let next = 0;
    async function worker() {
      while (next < ASSET_MANIFEST.length) {
        const i = next++;
        const item = ASSET_MANIFEST[i];
        const progress = (frac) => {
          fractions[i] = Math.max(fractions[i], Math.min(1, frac));
          const done = fractions.reduce((sum, n) => sum + n, 0);
          updateLoaderUI(8 + 84 * done / ASSET_MANIFEST.length, `Carregando ${item.label}...`);
        };
        const remake = REMAKE_ASSETS[item.key];
        if (remake) {
          try {
            raw[item.key] = await fetchImageWithProgress(`assets/remake/${remake}?v=20261123-remake6`, progress);
            if (item.key.startsWith("aura_")) raw[item.key].remakeAura = true;
          } catch (err) {
            console.warn(`Remake indisponível para ${item.key}; usando o original.`, err);
            raw[item.key] = await fetchImageWithProgress(item.url, progress);
          }
        } else {
          raw[item.key] = await fetchImageWithProgress(item.url, progress);
        }
        progress(1);
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, ASSET_MANIFEST.length) }, () => worker()));
    return {
      tiles: raw.tiles,
      biomeTiles: raw.biomeTiles,
      terrainTiles: raw.terrainTiles,
      propTiles: raw.propTiles,
      enemies: raw.enemies,
      monsterSheets: {
        black_knight: raw.mob_black_knight
      },
      npcs: raw.npcs,
      npcSheets: {
        mu: raw.npc_mu,
        kiki: raw.npc_kiki,
        marin: raw.npc_marin,
        athena: raw.npc_athena,
        shina: raw.npc_shina
      },
      fx: raw.fx,
      auras: {
        pegasus: raw.aura_pegasus,
        dragon: raw.aura_dragon,
        cygnus: raw.aura_cygnus,
        andromeda: raw.aura_andromeda,
        phoenix: raw.aura_phoenix
      },
      seiyaFx: raw.seiyaFx,
      dragonFx: raw.dragonFx,
      cygnusFx: raw.cygnusFx,
      andromedaFx: raw.andromedaFx,
      phoenixFx: raw.phoenixFx,
      fxSheets: {
        seiya: raw.seiyaFx,
        dragon: raw.dragonFx,
        cygnus: raw.cygnusFx,
        andromeda: raw.andromedaFx,
        phoenix: raw.phoenixFx
      },
      items: raw.items,
      armorSets: raw.armorSets,
      craftMaterials: raw.craftMaterials,
      characterFragments: raw.characterFragments,
      landmarks: {
        fire_clock_giant: raw.lm_fire_clock,
        athena_statue_giant: raw.lm_athena_statue,
        zodiac_temple_facade: raw.lm_zodiac_temple,
        rodorio_market_giant: raw.lm_rodorio_market,
        mu_tower_giant: raw.lm_mu_tower,
        queen_volcano_giant: raw.lm_queen_volcano,
        ikki_rock_giant: raw.lm_ikki_rock,
        odin_statue_giant: raw.lm_odin_statue,
        valhalla_palace_giant: raw.lm_valhalla_palace,
        poseidon_main_pillar: raw.lm_poseidon_pillar,
        hades_castle_giant: raw.lm_hades_castle
      },
      saints: {
        pegasus: raw.saint_pegasus,
        dragon: raw.saint_dragon,
        cygnus: raw.saint_cygnus,
        andromeda: raw.saint_andromeda,
        phoenix: raw.saint_phoenix
      }
    };
  }

  async function bootstrap() {
    try {
      // Portão de acesso: sem conta criada o jogo não inicia (nem como convidado).
      if (window.SSAuthGate && !window.SSAuthGate.ensureSession()) {
        window.__SS_AUTH_BLOCKED = true;
        updateLoaderUI(100, "Acesso restrito: crie sua conta para jogar.");
        return;
      }
      updateLoaderUI(3, "Detectando tela e controles...");
      window.ResponsiveAdapter.init();

      const [loadedAssets, progRes, mobRes, dropRes, charRes, starRes, fragRes, combatRes, skillRes, trainRes, balanceRes, pacingRes, zonesRes, mapThemesRes, craftSetsRes, craftRecipesRes, craftMatsRes, areasIndexRes, talentCfgRes] = await Promise.all([
        loadAllAssetsProgressively(),
        fetch("data/progression.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/monsters.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/drops.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/characters.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/stars.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/fragment_drops.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/combat.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/skills.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/training.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/balance.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/pacing.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/zones.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/maps/theme.json?v=20261123aj").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/craft_sets.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/craft_recipes.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/craft_materials.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/areas/index.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/talents/config.json?v=20261124-tal1").then((r) => r.ok ? r.json() : null).catch(() => null)
      ]);
      // Descoberta 100% data-driven: carrega automaticamente data/talents/<charId>.json para cada personagem
      if (window.TalentSystem) {
        const charListForTalents = (charRes && Array.isArray(charRes.characters)) ? charRes.characters : [];
        const talentTreeEntries = await Promise.all(
          charListForTalents.map((ch) =>
            fetch(`data/talents/${ch.id}.json?v=20261124-tal1`)
              .then((r) => r.ok ? r.json() : null)
              .catch(() => null)
          )
        );
        const talentTreesMap = {};
        charListForTalents.forEach((ch, idx) => {
          const treeJson = talentTreeEntries[idx];
          if (treeJson && Array.isArray(treeJson.paths)) {
            talentTreesMap[treeJson.characterId || ch.id] = treeJson;
          }
        });
        window.TalentSystem.init(talentCfgRes, talentTreesMap);
      }
      if (areasIndexRes && Array.isArray(areasIndexRes.areas) && window.WorldMaps && window.WorldMaps.applyAreaConfigs) {
        const areaEntries = await Promise.all(
          areasIndexRes.areas.map((a) =>
            fetch(`data/areas/${a.file}?v=20261122ax`).then((r) => r.ok ? r.json() : null).catch(() => null)
          )
        );
        const areaCfgMap = {};
        for (const cfg of areaEntries) {
          if (cfg && cfg.id) areaCfgMap[cfg.id] = cfg;
        }
        window.WorldMaps.applyAreaConfigs(areaCfgMap);
      }
      if (window.BalanceSystem && balanceRes) {
        window.BalanceSystem.init(balanceRes);
      }
      if (window.ProgressionSystem) {
        window.ProgressionSystem.init(progRes, mobRes, dropRes, pacingRes);
      }
      if (window.CraftManager) {
        window.CraftManager.init(craftSetsRes, craftRecipesRes, craftMatsRes, dropRes);
      }
      if (window.StarSystem && starRes) {
        window.StarSystem.init(starRes);
      }
      if (window.FragmentSystem && fragRes) {
        window.FragmentSystem.init(fragRes, charRes);
      }
      if (window.TrainingSystem && trainRes) {
        window.TrainingSystem.init(trainRes);
      }
      if (window.SkillSystem && skillRes) {
        window.SkillSystem.init(skillRes);
      }
      if (window.CombatManager && combatRes) {
        window.CombatManager.init(combatRes);
      }
      if (window.CharacterManager && charRes) {
        window.CharacterManager.init(charRes);
      }
      if (window.GameEngine && window.GameEngine.setZonesConfig && zonesRes) {
        window.GameEngine.setZonesConfig(zonesRes);
      }
      if (window.GameEngine && window.GameEngine.setMapThemes && mapThemesRes) {
        window.GameEngine.setMapThemes(mapThemesRes);
      }
      if (window.WorldMaps && window.WorldMaps.hydrateSpawnersFromData && mobRes) {
        window.WorldMaps.hydrateSpawnersFromData(mobRes, balanceRes, zonesRes);
      }
      updateLoaderUI(95, "Sincronizando Santuário...");
      await window.NetworkSync.checkBackendHealth();

      // A data do estado inicial não deve competir com um save existente.
      // A leitura da nuvem acontece antes de qualquer salvamento automático.
      let state = await window.NetworkSync.initializeProgress() || C.createInitialState();
      if (!state.regionId) state = Object.assign(C.createInitialState(), state);
      if (!state.consumables) state.consumables = C.createInitialState().consumables;
      const activeAccount = window.NetworkSync.getAuthState();
      if (activeAccount.username) state.accountName = activeAccount.username;

      if (window.CharacterManager) {
        window.CharacterManager.ensureState(state);
        if (window.CharacterManager.reconcileStarterLocks) {
          window.CharacterManager.reconcileStarterLocks(state);
        }
      }
      if (window.TrainingSystem) {
        window.TrainingSystem.ensureTrainingState(state);
      }
      if (window.CraftManager) {
        window.CraftManager.ensureState(state);
      }
      if (window.TalentSystem) {
        window.TalentSystem.ensureState(state);
      }
      if (window.ProgressionSystem) {
        const maxLv = window.ProgressionSystem.getMaxLevel();
        const prog = window.CharacterManager
          ? window.CharacterManager.getEffectiveProgress(state)
          : { level: state.level, xpToNext: window.ProgressionSystem.getXpRequired(state.level || 1) };
        state.level = Math.max(1, Math.min(maxLv, Math.floor(prog.level || 1)));
        state.xpToNext = window.ProgressionSystem.getXpRequired(state.level);
      }

      const offlineReport = await window.NetworkSync.claimOfflineProgress(state);

      updateLoaderUI(100, "Entrando no Santuário de Atena...");
      window.GameEngine.init(
        document.getElementById("game-canvas"),
        document.getElementById("minimap-canvas"),
        state,
        loadedAssets,
        {
          onSync: () => window.GameUI.updateHudRuntime(),
          onPrompt: (p) => window.GameUI.updatePrompt(p),
          onNpcInteract: (npc) => window.GameUI.openNpcDialog(npc)
        }
      );
      if (!state.accountName) {
        const auth = window.NetworkSync.getAuthState ? window.NetworkSync.getAuthState() : null;
        if (auth && auth.username) state.accountName = auth.username;
      }
      window.BotManager.init(state, window.GameEngine);
      // Mundo compartilhado: entra na instância do mapa e sincroniza os jogadores.
      if (window.WorldSync) window.WorldSync.init(state);
      // Publicou no servidor? A página se atualiza e reconecta sozinha.
      if (window.VersionSync) {
        window.VersionSync.init(state).catch(() => {});
      }
      window.GameUI.init(state);
      if (window.CraftUI) window.CraftUI.init(state);
      if (window.TalentUI) window.TalentUI.init(state);
      window.BotUI.init(state);
      if (window.AutoLootUI) window.AutoLootUI.init(state);
      if (window.BattleListUI) window.BattleListUI.init(state);
      if (window.SkillsWindowUI) window.SkillsWindowUI.init(state);

      setTimeout(() => {
        document.getElementById("loading-screen").classList.add("hidden");
        document.getElementById("game-shell").classList.remove("hidden");
        window.ResponsiveAdapter.detect();
        window.GameEngine.resizeCanvas();
        if (offlineReport) window.GameUI.showOfflineModal(offlineReport);
        if (window.TutorialUI) window.TutorialUI.maybeStart(state);
      }, 150);

      let lastTs = performance.now();
      let hudTick = 0;
      let fpsMode = "vsync";
      try { fpsMode = localStorage.getItem("ss_fps_mode") || "vsync"; } catch (_) {}
      let loopGeneration = 0;

      function runFrame(now) {
        const dt = Math.min(0.1, Math.max(0.0001, (now - lastTs) / 1000));
        lastTs = now;

        try {
          window.GameEngine.update(dt);
          window.GameEngine.render();
          if (window.BattleListUI) window.BattleListUI.update(dt);
          if (window.SkillsWindowUI) window.SkillsWindowUI.update(dt);

          hudTick += dt;
          if (hudTick >= 0.20) {
            hudTick = 0;
            window.GameUI.updateHudRuntime();
          }
        } catch (loopErr) {
          console.error("[GameLoop] Erro recuperado no frame:", loopErr);
        }
      }

      function scheduleNext(gen) {
        if (gen !== loopGeneration) return;
        if (document.hidden || fpsMode === "vsync") {
          requestAnimationFrame((ts) => {
            if (gen !== loopGeneration) return;
            runFrame(ts);
            scheduleNext(gen);
          });
        } else {
          setTimeout(() => {
            if (gen !== loopGeneration) return;
            runFrame(performance.now());
            scheduleNext(gen);
          }, 0);
        }
      }

      window.setGameFpsMode = (mode) => {
        fpsMode = mode === "vsync" ? "vsync" : "uncapped";
        loopGeneration += 1;
        lastTs = performance.now();
        scheduleNext(loopGeneration);
      };

      scheduleNext(loopGeneration);

      setInterval(() => window.NetworkSync.saveProgress(state, true), C.AUTO_SAVE_INTERVAL_MS);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") window.NetworkSync.saveProgress(state, true);
      });
      window.addEventListener("pagehide", () => window.NetworkSync.saveLocal(state));
    } catch (err) {
      updateLoaderUI(100, "Erro ao inicializar mundo aberto: " + err.message);
      console.error(err);
    }
  }

  window.addEventListener("DOMContentLoaded", bootstrap);
})();
