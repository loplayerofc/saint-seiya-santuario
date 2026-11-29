(function () {
  const C = window.SSConfig;

  const ASSET_MANIFEST = [
    { key: "tiles", url: "assets/tiles/world_tiles_64.png?v=20261122ax", label: "Tileset Modular 64x64 do Santuário" },
    { key: "biomeTiles", url: "assets/tiles/biome_tiles_64.png?v=20261122ax", label: "Biomas Temáticos 64x64" },
    { key: "terrainTiles", url: "assets/tiles/terrain_atlas_64.png?v=20261122ax", label: "Terrenos Sem Emendas 64x64" },
    { key: "propTiles", url: "assets/tiles/props_atlas_64.png?v=20261122ax", label: "Cenário & Objetos 64x64" },
    { key: "saint_pegasus", url: "assets/sprites/saints/pegasus.png?v=20261126-b1", label: "Spritesheet Pégaso (4 direções)" },
    { key: "saint_dragon", url: "assets/sprites/saints/dragon.png?v=20261126-b1", label: "Spritesheet Dragão (4 direções)" },
    { key: "saint_cygnus", url: "assets/sprites/saints/cygnus.png?v=20261126-b1", label: "Spritesheet Cisne (4 direções)" },
    { key: "saint_andromeda", url: "assets/sprites/saints/andromeda.png?v=20261126-b1", label: "Spritesheet Andrômeda (4 direções)" },
    { key: "saint_phoenix", url: "assets/sprites/saints/phoenix.png?v=20261126-b1", label: "Spritesheet Fênix (4 direções)" },
    { key: "enemies", url: "assets/sprites/enemies_sheet.png", label: "Spritesheet de Monstros e Chefes" },
    { key: "mob_black_knight", url: "assets/sprites/monsters/black_knight.png", label: "Cavaleiro Negro (4 direções)" },
    { key: "mob_rift_colossus", url: "assets/sprites/monsters/rift_colossus.png?v=20261126-r2", label: "Colosso do Abismo (Torre)" },
    { key: "mob_rift_eclipse", url: "assets/sprites/monsters/rift_eclipse.png?v=20261126-r2", label: "Feiticeira do Eclipse (Torre)" },
    { key: "mob_rift_specter", url: "assets/sprites/monsters/rift_specter.png?v=20261126-r2", label: "Cavaleiro Espectral (Torre)" },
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
    { key: "buffAuras", url: "assets/fx/buff_auras.png?v=20261126-b1", label: "Auras de Buff dos Cavaleiros" },
    { key: "aura_awakening", url: "assets/fx/awakening_auras.png?v=20261126-b1", label: "Aura do Oitavo Sentido" },
    { key: "iconFx_seiya", url: "assets/fx/icons/seiya_fx_sheet.png?v=20261126-skillbar2", label: "Folha de Ícones de Skills — Pégaso" },
    { key: "iconFx_dragon", url: "assets/fx/icons/dragon_fx_sheet.png?v=20261126-skillbar2", label: "Folha de Ícones de Skills — Dragão" },
    { key: "iconFx_cygnus", url: "assets/fx/icons/cygnus_fx_sheet.png?v=20261126-skillbar2", label: "Folha de Ícones de Skills — Cisne" },
    { key: "iconFx_andromeda", url: "assets/fx/icons/andromeda_fx_sheet.png?v=20261126-skillbar2", label: "Folha de Ícones de Skills — Andrômeda" },
    { key: "iconFx_phoenix", url: "assets/fx/icons/phoenix_fx_sheet.png?v=20261126-skillbar2", label: "Folha de Ícones de Skills — Fênix" }
  ];

  // As folhas de remake são opcionais: o jogo original continua sendo o fallback.
  const REMAKE_ASSETS = {
    biomeTiles: "mapa/biomas.png", terrainTiles: "mapa/terreno.png", propTiles: "mapa/objetos.png",
    lm_fire_clock: "mapa/relogio.png", lm_zodiac_temple: "mapa/templos.png", lm_rodorio_market: "mapa/mercado.png",
    seiyaFx: "habilidades/seiya.png", dragonFx: "habilidades/dragon.png",
    cygnusFx: "habilidades/cygnus.png", andromedaFx: "habilidades/andromeda.png",
    phoenixFx: "habilidades/phoenix.png"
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
            raw[item.key] = await fetchImageWithProgress(`assets/remake/${remake}?v=20261129-polimento`, progress);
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
        black_knight: raw.mob_black_knight,
        rift_colossus: raw.mob_rift_colossus,
        rift_eclipse: raw.mob_rift_eclipse,
        rift_specter: raw.mob_rift_specter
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
        awakening: raw.aura_awakening
      },
      buffAuras: raw.buffAuras || null,
      seiyaFx: raw.seiyaFx,
      dragonFx: raw.dragonFx,
      cygnusFx: raw.cygnusFx,
      andromedaFx: raw.andromedaFx,
      phoenixFx: raw.phoenixFx,
      iconFxSheets: {
        seiya: raw.iconFx_seiya,
        dragon: raw.iconFx_dragon,
        cygnus: raw.iconFx_cygnus,
        andromeda: raw.iconFx_andromeda,
        phoenix: raw.iconFx_phoenix
      },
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
        fetch("data/progression.json?v=20261128-fases").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/monsters.json?v=20261129-polimento").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/drops.json?v=20261125-mkt1").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/characters.json?v=20261128-bar6").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/stars.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/fragment_drops.json?v=20261125-mkt1").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/combat.json?v=20261128-treino").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/skills.json?v=20261128-combate4").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/training.json?v=20261128-treino").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/balance.json?v=20261128-combate4").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/pacing.json?v=20261129-polimento").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/zones.json?v=20261129-polimento").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/maps/theme.json?v=20261123aj").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/craft_sets.json?v=20261128-rebal").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/craft_recipes.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/craft_materials.json?v=20261122ax").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/areas/index.json?v=20261129-polimento").then((r) => r.ok ? r.json() : null).catch(() => null),
        fetch("data/talents/config.json?v=20261128-rebal").then((r) => r.ok ? r.json() : null).catch(() => null)
      ]);
      // Descoberta 100% data-driven: carrega automaticamente data/talents/<charId>.json para cada personagem
      if (window.TalentSystem) {
        const charListForTalents = (charRes && Array.isArray(charRes.characters)) ? charRes.characters : [];
        const talentTreeEntries = await Promise.all(
          charListForTalents.map((ch) =>
            fetch(`data/talents/${ch.id}.json?v=20261128-rebal`)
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
            fetch(`data/areas/${a.file}?v=20261129-polimento`).then((r) => r.ok ? r.json() : null).catch(() => null)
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
        if (window.StatPipeline) window.StatPipeline.init(balanceRes);
      }
      if (window.ProgressionSystem) {
        window.ProgressionSystem.init(progRes, mobRes, dropRes, pacingRes);
      }
      // Torre do Abismo: regras em data/rift.json (o servidor lê o mesmo arquivo)
      if (window.RiftSystem) {
        const riftRes = await fetch("data/rift.json?v=20261126-r2").then((r) => r.ok ? r.json() : null).catch(() => null);
        window.RiftSystem.init(riftRes, mobRes);
        if (window.AbyssRelics) window.AbyssRelics.init(riftRes && riftRes.relics);
      }
      if (window.CraftManager) {
        window.CraftManager.init(craftSetsRes, craftRecipesRes, craftMatsRes, dropRes);
      }
      // Essência dos monstros: mecânica única por mob/chefe (data/essences.json)
      if (window.MobEssence) {
        const essRes = await fetch("data/essences.json?v=20261128-combate4").then((r) => r.ok ? r.json() : null).catch(() => null);
        window.MobEssence.init(essRes, mobRes);
      }
      // Runas (Fase C): slots nos níveis 300/400/500/600 (o servidor lê o mesmo arquivo)
      if (window.RuneSystem) {
        const runesRes = await fetch("data/runes.json?v=20261128-runas").then((r) => r.ok ? r.json() : null).catch(() => null);
        window.RuneSystem.init(runesRes);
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
      // Spawn por pontos: data/spawns/<mapa>.json (mapas sem arquivo usam zones.json)
      if (window.WorldMaps && window.WorldMaps.setSpawnFiles) {
        try {
          const idx = await fetch("data/spawns/index.json?v=20261129-polimento").then((r) => r.ok ? r.json() : null).catch(() => null);
          const files = (idx && Array.isArray(idx.files)) ? idx.files : [];
          const loaded = await Promise.all(files.map((f) => fetch(`data/spawns/${f}?v=20261129-polimento`)
            .then((r) => r.ok ? r.json() : null)
            .catch((err) => { console.warn(`[Spawns] ${f}: falha ao carregar`, err); return null; })));
          const byMap = {};
          for (const cfg of loaded) if (cfg && cfg.mapId) byMap[cfg.mapId] = cfg;
          window.WorldMaps.setSpawnFiles(byMap);
        } catch (err) {
          console.warn("[Spawns] índice indisponível; usando zones.json.", err);
        }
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
      // migração: toggles de AUTO das skills (saves antigos não têm os campos)
      if (state.skillAutoEnabled === undefined) state.skillAutoEnabled = true;
      if (!state.skillAutoPerSkill || typeof state.skillAutoPerSkill !== "object") state.skillAutoPerSkill = {};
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
      // Sistemas meta (Despertar, Atlas Celeste, Casas, Sagas, Armadura):
      // carrega os JSONs data-driven e migra o estado de saves antigos.
      try {
        const metaIds = ["awakening", "constellations", "armorRepair", "houses", "sagas"];
        const metaCfgs = {};
        for (const id of metaIds) {
          try {
            const res = await fetch(`data/meta/${id}.json?v=20261125-meta1`);
            if (res.ok) metaCfgs[id] = await res.json();
          } catch (_) {}
        }
        if (window.MetaBonus) {
          window.MetaBonus.init(metaCfgs);
          window.MetaBonus.ensureAll(state);
        }
      } catch (metaErr) {
        console.warn("[Meta] configs indisponíveis:", metaErr);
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
      if (window.SkillBar) window.SkillBar.init();
      if (window.CraftUI) window.CraftUI.init(state);
      if (window.TalentUI) window.TalentUI.init(state);
      window.BotUI.init(state);
      if (window.MetaUI) window.MetaUI.init(state);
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
      let lastWallMs = Date.now();
      let hudTick = 0;
      let resumePending = false;
      let fpsMode = "vsync";
      try { fpsMode = localStorage.getItem("ss_fps_mode") || "vsync"; } catch (_) {}
      let loopGeneration = 0;

      function handleLongSuspension(suspendedSec) {
        if (resumePending || suspendedSec < 30) return;
        resumePending = true;
        Promise.resolve().then(async () => {
          try {
            let report = null;
            const auth = window.NetworkSync.getAuthState ? window.NetworkSync.getAuthState() : null;
            if (auth && auth.token) {
              // Online: o servidor simula o tempo fora (o save local não tem abates registrados).
              if (window.NetworkSync.flushKills) await window.NetworkSync.flushKills().catch(() => null);
              report = await window.NetworkSync.claimOfflineProgress(state);
            } else if (window.OfflineSystem && typeof window.OfflineSystem.simulateAndApply === "function") {
              report = window.OfflineSystem.simulateAndApply(state, suspendedSec);
              if (report) {
                report.source = "local";
                await window.NetworkSync.saveProgress(state, true);
              }
            }
            if (report && window.GameUI && window.GameUI.showOfflineModal) {
              window.GameUI.showOfflineModal(report);
            }
          } catch (e) {
            console.warn("[OfflineResume] Aviso ao retomar suspensão:", e);
          } finally {
            resumePending = false;
          }
        });
      }

      function runFrame(now) {
        const wallNow = Date.now();
        const perfElapsed = Math.max(0.0001, (now - lastTs) / 1000);
        const wallElapsed = Math.max(0.0001, (wallNow - lastWallMs) / 1000);
        // Em celulares/notebooks suspensos, performance.now() pode pausar enquanto Date.now() avança
        const rawElapsed = Math.max(perfElapsed, wallElapsed);
        lastTs = now;
        lastWallMs = wallNow;

        const isHidden = Boolean(document.hidden);

        try {
          if (rawElapsed > 1800.0) {
            // Suspensão profunda do SO (>30 min): aplica simulação 1:1 de paridade online sem travar a thread
            window.GameEngine.update(0.1);
            handleLongSuspension(rawElapsed);
          } else if (rawElapsed > 30.0 && window.GameEngine.fastForward) {
            // Aba oculta / tela bloqueada (30s a 30 min): avança o próprio GameEngine + BotManager em tempo real!
            window.GameEngine.fastForward(rawElapsed);
            window.NetworkSync.saveProgress(state, true);
            if (window.GameUI && window.GameUI.refreshAll) window.GameUI.refreshAll();
          } else if (rawElapsed > 0.12) {
            // Timer em segundo plano com throttling (ex.: 0.25s a 30s): executa sub-passos reais de 0.1s sem perder farm/XP!
            let rem = rawElapsed;
            let guard = 0;
            while (rem > 0.0005 && guard < 300) {
              const step = Math.min(0.1, rem);
              window.GameEngine.update(step);
              rem -= step;
              guard += 1;
            }
          } else {
            window.GameEngine.update(rawElapsed);
          }

          if (!isHidden) {
            window.GameEngine.render();
            if (window.BattleListUI) window.BattleListUI.update( Math.min(0.1, rawElapsed) );
            if (window.SkillsWindowUI) window.SkillsWindowUI.update( Math.min(0.1, rawElapsed) );

            hudTick += Math.min(0.1, rawElapsed);
            if (hudTick >= 0.20) {
              hudTick = 0;
              window.GameUI.updateHudRuntime();
            }
          }
        } catch (loopErr) {
          console.error("[GameLoop] Erro recuperado no frame:", loopErr);
        }
      }

      function scheduleNext(gen) {
        if (gen !== loopGeneration) return;
        // Quando a aba está oculta, requestAnimationFrame congela em 0 FPS nos navegadores.
        // O worker/intervalo de segundo plano assume o loop e aqui retomamos assim que ficar visível.
        if (document.hidden) return;

        if (fpsMode === "vsync") {
          requestAnimationFrame((ts) => {
            if (gen !== loopGeneration || document.hidden) return;
            runFrame(ts);
            scheduleNext(gen);
          });
        } else {
          setTimeout(() => {
            if (gen !== loopGeneration || document.hidden) return;
            runFrame(performance.now());
            scheduleNext(gen);
          }, 0);
        }
      }

      // Web Lock keepalive: reduz o congelamento agressivo de abas em 2º plano em navegadores Chromium
      try {
        if (navigator && navigator.locks && typeof navigator.locks.request === "function") {
          navigator.locks.request("ss_santuario_realtime_active", { mode: "shared" }, () => new Promise(() => {})).catch(() => {});
        }
      } catch (_) {}

      // Heartbeat em Web Worker para manter o boneco caçando e upando em tempo real mesmo fora da aba!
      let bgWorkerStarted = false;
      try {
        if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
          const blob = new Blob(
            ["setInterval(function(){ postMessage(1); }, 100);"],
            { type: "application/javascript" }
          );
          const bgWorker = new Worker(URL.createObjectURL(blob));
          bgWorker.onmessage = () => {
            if (document.hidden) {
              runFrame(performance.now());
            }
          };
          bgWorkerStarted = true;
        }
      } catch (_) {}

      // Watchdog + fallback em segundo plano: se o navegador reduzir o Worker, continua rodando sub-passos reais!
      setInterval(() => {
        if (document.hidden && (!bgWorkerStarted || (Date.now() - lastWallMs) > 900)) {
          runFrame(performance.now());
        }
      }, 250);

      window.setGameFpsMode = (mode) => {
        fpsMode = mode === "vsync" ? "vsync" : "uncapped";
        loopGeneration += 1;
        lastTs = performance.now();
        lastWallMs = Date.now();
        scheduleNext(loopGeneration);
      };

      scheduleNext(loopGeneration);

      setInterval(() => window.NetworkSync.saveProgress(state, true), C.AUTO_SAVE_INTERVAL_MS);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          window.NetworkSync.saveProgress(state, true, { keepalive: true });
        } else {
          // Retomou a aba: processa imediatamente qualquer tempo decorrido e religa o loop visual
          runFrame(performance.now());
          loopGeneration += 1;
          scheduleNext(loopGeneration);
        }
      });
      window.addEventListener("pagehide", () => {
        window.NetworkSync.saveProgress(state, true, { keepalive: true });
      });
    } catch (err) {
      updateLoaderUI(100, "Erro ao inicializar mundo aberto: " + err.message);
      console.error(err);
    }
  }

  window.addEventListener("DOMContentLoaded", bootstrap);
})();
