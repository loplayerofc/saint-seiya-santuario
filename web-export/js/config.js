window.SSConfig = {
  GAME_VERSION: "2.6.0-meta-sistemas",
  TILE_SIZE: 64,
  // Ritmo de XP: XP_RATE_MULT 3.0x (level rápido — progressão constante). A curva base de requisitos
  // continua a de pacing.json; o multiplicador é aplicado em TODAS as fontes de
  // XP (monstros, missões e offline) e acelera o leveling sem tocar na curva.
  // Zonas PvP mantêm +100% (2.0x) SOBRE o XP padrão — o risco/recompensa segue equilibrado.
  XP_RATE_MULT: 3.0,

  // Ritmo de Caça (streak): abates em sequência (janela de 8 s) aceleram a XP.
  // Cliente e servidor usam ESTES números (killLedger autoriza o claim).
  KILL_STREAK: { windowSec: 8, step: 0.008, maxSteps: 40 }, // cap ×1.32
  streakMultFor(count) {
    const s = (typeof count === "number" && count > 0) ? count : 0;
    return 1 + Math.min(Math.max(0, s - 1), this.KILL_STREAK.maxSteps) * this.KILL_STREAK.step;
  },

  // Missões escaláveis: alvo cresce com o nível na ATIVAÇÃO da missão
  // (quests.scaledTarget no save; o cliente e o /api/quests/claim usam o mesmo número).
  questScaledTarget(quest, level) {
    if (!quest || !quest.scaleTarget) return Math.max(1, Number(quest && quest.targetCount) || 1);
    const lv = Math.max(1, Number(level) || 1);
    const mult = Math.min(Number(quest.scaleCap) || 2.5, 1 + (lv - 1) * Number(quest.scaleTarget));
    return Math.max(1, Math.round(Number(quest.targetCount) * mult));
  },
  POTION_COOLDOWN_SEC: 3.5,
  SAVE_STORAGE_KEY: "ss_openworld_mmorpg_save_v3",
  TOKEN_STORAGE_KEY: "ss_idle_mmorpg_token_v1",
  BACKEND_URL_KEY: "ss_idle_mmorpg_backend_url",
  AUTO_SAVE_INTERVAL_MS: 15000,

  ARMOR_TIERS: [
    { id: 0, name: "Bronze", color: "#cd8c52", atkMult: 1.0, hpMult: 1.0, costGold: 0, costShards: 0 },
    { id: 1, name: "Prata", color: "#b8d0eb", atkMult: 1.12, hpMult: 1.12, costGold: 1800, costShards: 12 },
    { id: 2, name: "Ouro", color: "#f5c84c", atkMult: 1.26, hpMult: 1.26, costGold: 18000, costShards: 45 },
    { id: 3, name: "Divina", color: "#8be9ff", atkMult: 1.42, hpMult: 1.42, costGold: 120000, costShards: 140 }
  ],

  SAINTS: [
    {
      id: "pegasus",
      name: "Pégaso",
      title: "Cavaleiro de Atena",
      spriteUrl: "assets/sprites/saints/pegasus.png",
      color: "#52c4ff",
      baseAtk: 18,
      baseDef: 7,
      baseHp: 205,
      baseSpeed: 152,
      signatureSkill: {
        name: "Meteoro de Pégaso",
        icon: "☄️",
        cost: 18,
        cooldown: 3.5,
        mult: 2.7,
        range: 240,
        desc: "Dispara meteoros de Cosmo à distância contra o alvo selecionado."
      }
    },
    {
      id: "dragon",
      name: "Dragão",
      title: "Escudo de Rozan",
      spriteUrl: "assets/sprites/saints/dragon.png",
      color: "#4de89f",
      baseAtk: 15,
      baseDef: 13,
      baseHp: 250,
      baseSpeed: 142,
      signatureSkill: {
        name: "Cólera do Dragão",
        icon: "🐉",
        cost: 20,
        cooldown: 4.0,
        mult: 3.0,
        range: 170,
        desc: "Impacto massivo frontal que repele inimigos próximos."
      }
    },
    {
      id: "cygnus",
      name: "Cisne",
      title: "Mestre do Gelo",
      spriteUrl: "assets/sprites/saints/cygnus.png",
      color: "#9ae5ff",
      baseAtk: 21,
      baseDef: 5,
      baseHp: 185,
      baseSpeed: 148,
      signatureSkill: {
        name: "Pó de Diamante",
        icon: "❄️",
        cost: 18,
        cooldown: 3.8,
        mult: 2.8,
        range: 230,
        desc: "Onda glacial que causa dano e reduz a velocidade do inimigo."
      }
    },
    {
      id: "andromeda",
      name: "Andrômeda",
      title: "Correntes Nebulosas",
      spriteUrl: "assets/sprites/saints/andromeda.png",
      color: "#ff80b5",
      baseAtk: 16,
      baseDef: 8,
      baseHp: 225,
      baseSpeed: 146,
      signatureSkill: {
        name: "Corrente Nebulosa",
        icon: "⛓️",
        cost: 16,
        cooldown: 3.6,
        mult: 2.5,
        range: 220,
        desc: "Atinge inimigos ao redor e drena energia vital para curar HP."
      }
    },
    {
      id: "phoenix",
      name: "Fênix",
      title: "Chama Imortal",
      spriteUrl: "assets/sprites/saints/phoenix.png",
      color: "#ff9b42",
      baseAtk: 22,
      baseDef: 5,
      baseHp: 180,
      baseSpeed: 156,
      signatureSkill: {
        name: "Ave Fênix",
        icon: "🔥",
        cost: 24,
        cooldown: 4.5,
        mult: 3.4,
        range: 230,
        desc: "Explosão flamejante em área ao redor do alvo."
      }
    }
  ],

  SHARED_SKILLS: [
    {
      id: "cosmo_burst",
      name: "Explosão de Cosmo",
      icon: "🌌",
      cost: 28,
      cooldown: 7.0,
      mult: 3.2,
      range: 190,
      desc: "Onda de Cosmo em área ao redor do Cavaleiro."
    },
    {
      id: "athena_shield",
      name: "Escudo de Atena",
      icon: "🛡️",
      cost: 24,
      cooldown: 10.0,
      mult: 0,
      range: 0,
      desc: "Restaura 35% do HP e reduz dano recebido por 6s."
    },
    {
      id: "seventh_sense",
      name: "Sétimo Sentido",
      icon: "✨",
      cost: 40,
      cooldown: 16.0,
      mult: 1.5,
      range: 210,
      desc: "Desperta poder máximo e velocidade por 8 segundos."
    }
  ],

  WORLD_REGIONS: [
    { id: "sanctuary_athena", name: "Santuário de Atena", reqLevel: 1, recommendedLevel: 1, maxRecommendedLevel: 15, playable: true, desc: "Praça segura, treino e campos externos (Nv. 1–15)." },
    { id: "death_forest", name: "Rodório & Vila de Jamiel", reqLevel: 15, recommendedLevel: 15, maxRecommendedLevel: 35, playable: true, desc: "Vila, trilhas de montanha e ruínas de Jamiel (Nv. 15–35)." },
    { id: "asgard", name: "Terras Gélidas de Asgard", reqLevel: 35, recommendedLevel: 35, maxRecommendedLevel: 60, playable: true, desc: "Montanhas nevadas, lobos de Fenrir e Valhalla (Nv. 35–60)." },
    { id: "queen_island", name: "Ilha da Rainha da Morte & Templo do Mar", reqLevel: 60, recommendedLevel: 60, maxRecommendedLevel: 100, playable: true, desc: "Costa vulcânica e santuário submerso (Nv. 60–100)." },
    { id: "secret_cavern", name: "Caverna Secreta & Abismo", reqLevel: 100, recommendedLevel: 100, maxRecommendedLevel: 250, playable: true, desc: "Masmorra subterrânea e Pilares dos 7 Mares (Nv. 100–250)." },
    { id: "twelve_houses", name: "1ª Casa: Áries & Escadaria", reqLevel: 250, recommendedLevel: 250, maxRecommendedLevel: 270, playable: true, desc: "Escadaria sagrada e 1ª Casa do Zodíaco (Nv. 250–270)." },
    { id: "house_taurus", name: "2ª Casa: Touro", reqLevel: 265, recommendedLevel: 265, maxRecommendedLevel: 285, playable: true, desc: "Salão de Aldebaran de Touro — Grande Chifre (Nv. 265–285)." },
    { id: "house_gemini", name: "3ª Casa: Gêmeos", reqLevel: 285, recommendedLevel: 285, maxRecommendedLevel: 305, playable: true, desc: "Labirinto ilusório de Luz e Trevas de Gêmeos (Nv. 285–305)." },
    { id: "house_cancer", name: "4ª Casa: Câncer", reqLevel: 305, recommendedLevel: 305, maxRecommendedLevel: 325, playable: true, desc: "Templo espectral das chamas de Seki Shiki (Nv. 305–325)." },
    { id: "house_leo", name: "5ª Casa: Leão", reqLevel: 325, recommendedLevel: 325, maxRecommendedLevel: 345, playable: true, desc: "Câmara solar de Aiolia — Relâmpago de Plasma (Nv. 325–345)." },
    { id: "house_virgo", name: "6ª Casa: Virgem", reqLevel: 345, recommendedLevel: 345, maxRecommendedLevel: 365, playable: true, desc: "Jardim das Árvores Sala Gêmeas de Shaka (Nv. 345–365)." },
    { id: "house_libra", name: "7ª Casa: Libra", reqLevel: 365, recommendedLevel: 365, maxRecommendedLevel: 380, playable: true, desc: "Santuário da Balança e das 12 Armas Douradas (Nv. 365–380)." },
    { id: "house_scorpio", name: "8ª Casa: Escorpião", reqLevel: 380, recommendedLevel: 380, maxRecommendedLevel: 400, playable: true, desc: "Salão escarlate de Milo — Antares (Nv. 380–400)." },
    { id: "house_sagittarius", name: "9ª Casa: Sagitário", reqLevel: 395, recommendedLevel: 395, maxRecommendedLevel: 415, playable: true, desc: "Templo do Testamento de Aiolos (Nv. 395–415)." },
    { id: "house_capricorn", name: "10ª Casa: Capricórnio", reqLevel: 410, recommendedLevel: 410, maxRecommendedLevel: 430, playable: true, desc: "Santuário da Lâmina Excalibur de Shura (Nv. 410–430)." },
    { id: "house_aquarius", name: "11ª Casa: Aquário", reqLevel: 425, recommendedLevel: 425, maxRecommendedLevel: 445, playable: true, desc: "Templo glacial do Zero Absoluto de Camus (Nv. 425–445)." },
    { id: "house_pisces", name: "12ª Casa: Peixes & Salão do Mestre", reqLevel: 440, recommendedLevel: 440, maxRecommendedLevel: 460, playable: true, desc: "Jardim das Rosas Diabólicas de Afrodite (Nv. 440–460)." },
    { id: "elysium", name: "Campos Elísios", reqLevel: 450, recommendedLevel: 450, maxRecommendedLevel: 600, playable: true, desc: "Reino divino extremo de Hypnos, Thanatos e Hades (Nv. 450–600)." }
  ],

  SLOTS: [
    { key: "helm", label: "Diadema / Elmo", iconRow: 0 },
    { key: "chest", label: "Peitoral", iconRow: 1 },
    { key: "gauntlets", label: "Manoplas", iconRow: 2 },
    { key: "greaves", label: "Grevas", iconRow: 3 },
    { key: "relic", label: "Relíquia", iconRow: 7 }
  ],

  RARITIES: {
    common: { label: "Comum", mult: 1.0, price: 22, iconCol: 2 },
    uncommon: { label: "Incomum", mult: 1.22, price: 45, iconCol: 3 },
    rare: { label: "Raro", mult: 1.48, price: 95, iconCol: 0 },
    epic: { label: "Épico", mult: 1.82, price: 230, iconCol: 5 },
    gold: { label: "Lendário", mult: 2.25, price: 560, iconCol: 1 }
  },

  CONSUMABLES: [
    { id: "hp_pot_s", name: "Poção Vital P", type: "hp", amount: 75, pct: 0.12, price: 25, icon: "🧪" },
    { id: "hp_pot_m", name: "Poção Vital M", type: "hp", amount: 220, pct: 0.20, price: 75, icon: "❤️‍🩹" },
    { id: "hp_pot_l", name: "Poção Vital G", type: "hp", amount: 520, pct: 0.30, price: 220, icon: "🍷" },
    { id: "cosmo_pot_s", name: "Elixir de Cosmo P", type: "cosmo", amount: 30, pct: 0.15, price: 25, icon: "💧" },
    { id: "cosmo_pot_m", name: "Elixir de Cosmo M", type: "cosmo", amount: 80, pct: 0.24, price: 70, icon: "🔷" },
    { id: "cosmo_pot_l", name: "Elixir de Cosmo G", type: "cosmo", amount: 160, pct: 0.35, price: 190, icon: "🔮" }
  ],

  QUESTS: [
    {
      id: "q_sanctuary_trial",
      title: "1. Batismo do Santuário",
      desc: "Derrote 35 inimigos nos arredores externos do Santuário de Atena para despertar seu Cosmo.",
      targetType: "kill",
      targetCount: 35,
      minLevel: 1,
      maxRewardLevel: 12,
      grantLevels: 5,
      rewardGold: 3500,
      rewardXp: 700,
      rewardShards: 18,
      rewardFragChar: "pegasus",
      rewardFragQty: 10,
      rewardPotions: { hp_pot_s: 6, cosmo_pot_s: 5 }
    },
    {
      id: "q_sanctuary_guard",
      title: "2. Provação dos Guardiões do Santuário",
      desc: "Derrote guardas e veteranos na fronteira do Santuário de Atena (prepare-se para a Armadura de Dragão).",
      scaleTarget: 0.02,
      targetType: "kill_region",
      targetRegion: "sanctuary_athena",
      targetCount: 75,
      minLevel: 5,
      maxRewardLevel: 18,
      grantLevels: 5,
      rewardGold: 9500,
      rewardXp: 2800,
      rewardShards: 28,
      rewardFragChar: "pegasus",
      rewardFragQty: 14,
      rewardPotions: { hp_pot_m: 4, cosmo_pot_m: 4 },
      rewardMaterials: { mat_dragon_1: 2, mat_dragon_2: 2, mat_dragon_3: 1 }
    },
    {
      id: "q_first_forge",
      title: "3. O Martelo de Mu de Áries",
      desc: "Evolua 3 peças de Pégaso para a Armadura de Dragão na Ferraria de Mu de Áries (atalho K).",
      targetType: "craft",
      targetCount: 3,
      minLevel: 15,
      maxRewardLevel: 26,
      grantLevels: 5,
      rewardGold: 18000,
      rewardXp: 6500,
      rewardShards: 36,
      rewardFragChar: "dragon",
      rewardFragQty: 16,
      rewardPotions: { hp_pot_m: 5, cosmo_pot_m: 5 },
      rewardMaterials: { mat_dragon_4: 2, mat_dragon_5: 1 }
    },
    {
      id: "q_rozan_hunt",
      title: "4. Provação de Rozan & Jamiel",
      desc: "Derrote 130 inimigos em Rodório & Vila de Jamiel (Nv.15–35).",
      targetType: "kill_region",
      targetRegion: "death_forest",
      targetCount: 130,
      minLevel: 18,
      maxRewardLevel: 40,
      grantLevels: 5,
      rewardGold: 36000,
      rewardXp: 22000,
      rewardShards: 50,
      rewardFragChar: "dragon",
      rewardFragQty: 20,
      rewardPotions: { hp_pot_m: 7, cosmo_pot_m: 6 },
      rewardMaterials: { mat_cygnus_1: 2, mat_cygnus_2: 2 }
    },
    {
      id: "q_asgard_frost",
      title: "5. Gelo Eterno de Asgard",
      desc: "Derrote 200 guerreiros nas Terras Gélidas de Asgard (Nv.35–60).",
      targetType: "kill_region",
      targetRegion: "asgard",
      targetCount: 200,
      minLevel: 35,
      maxRewardLevel: 65,
      grantLevels: 5,
      rewardGold: 78000,
      rewardXp: 68000,
      rewardShards: 68,
      rewardFragChar: "cygnus",
      rewardFragQty: 24,
      rewardPotions: { hp_pot_m: 9, cosmo_pot_m: 7 },
      rewardMaterials: { mat_cygnus_3: 2, mat_cygnus_4: 2, mat_cygnus_5: 1 }
    },
    {
      id: "q_queen_island",
      title: "6. Chamas da Ilha da Rainha",
      desc: "Derrote 280 inimigos na Ilha da Rainha da Morte & Templo do Mar (Nv.60–100).",
      targetType: "kill_region",
      targetRegion: "queen_island",
      targetCount: 280,
      minLevel: 60,
      maxRewardLevel: 105,
      grantLevels: 5,
      rewardGold: 155000,
      rewardXp: 190000,
      rewardShards: 95,
      rewardFragChar: "phoenix",
      rewardFragQty: 26,
      rewardPotions: { hp_pot_l: 5, cosmo_pot_l: 4 },
      rewardMaterials: { mat_andromeda_1: 2, mat_andromeda_2: 2, mat_andromeda_3: 1 }
    },
    {
      id: "q_boss_slayer",
      title: "7. Caçador de Guardiões",
      desc: "Derrote 6 Chefes ou Mini-Chefes em qualquer região do mundo.",
      targetType: "boss",
      targetCount: 6,
      minLevel: 70,
      maxRewardLevel: 135,
      grantLevels: 4,
      rewardGold: 220000,
      rewardXp: 290000,
      rewardShards: 115,
      rewardFragChar: "active",
      rewardFragQty: 28,
      rewardPotions: { hp_pot_l: 7, cosmo_pot_l: 6 }
    },
    {
      id: "q_abyss_crawl",
      title: "8. Profundezas do Abismo",
      desc: "Derrote 400 inimigos no Santuário Submarino & Abismo (Nv.100–250).",
      targetType: "kill_region",
      targetRegion: "secret_cavern",
      targetCount: 400,
      minLevel: 100,
      maxRewardLevel: 190,
      grantLevels: 5,
      rewardGold: 380000,
      rewardXp: 620000,
      rewardShards: 150,
      rewardFragChar: "andromeda",
      rewardFragQty: 32,
      rewardPotions: { hp_pot_l: 9, cosmo_pot_l: 7 },
      rewardMaterials: { mat_unicorn_1: 2, mat_unicorn_2: 2, mat_unicorn_3: 1 }
    },
    {
      id: "q_abyss_depths",
      title: "9. Soberano dos Sete Mares",
      desc: "Derrote mais 550 espectros e guardiões no Santuário Submarino para forjar Unicórnio.",
      targetType: "kill_region",
      targetRegion: "secret_cavern",
      targetCount: 550,
      minLevel: 150,
      maxRewardLevel: 260,
      grantLevels: 5,
      rewardGold: 560000,
      rewardXp: 1100000,
      rewardShards: 185,
      rewardFragChar: "andromeda",
      rewardFragQty: 36,
      rewardMaterials: { mat_unicorn_4: 2, mat_unicorn_5: 2 }
    },
    {
      id: "q_zodiac_ascension",
      title: "10. Ascensão das Doze Casas",
      desc: "Derrote 600 guardiões através das Doze Casas do Zodíaco (Nv.250–450).",
      targetType: "kill_zodiac",
      targetCount: 600,
      minLevel: 250,
      maxRewardLevel: 365,
      grantLevels: 5,
      rewardGold: 860000,
      rewardXp: 2100000,
      rewardShards: 230,
      rewardFragChar: "pegasus",
      rewardFragQty: 40,
      rewardPotions: { hp_pot_l: 12, cosmo_pot_l: 9 },
      rewardMaterials: { mat_lion_minor_1: 2, mat_lion_minor_2: 2, mat_lion_minor_3: 1 }
    },
    {
      id: "q_zodiac_master",
      title: "11. Juízo dos Cavaleiros de Ouro",
      desc: "Derrote mais 800 guardiões nas Doze Casas do Zodíaco rumo à Armadura de Fênix.",
      targetType: "kill_zodiac",
      targetCount: 800,
      minLevel: 320,
      maxRewardLevel: 460,
      grantLevels: 5,
      rewardGold: 1300000,
      rewardXp: 3600000,
      rewardShards: 280,
      rewardFragChar: "active",
      rewardFragQty: 44,
      rewardMaterials: { mat_phoenix_1: 2, mat_phoenix_2: 2, mat_phoenix_3: 1 }
    },
    {
      id: "q_map500_conqueror",
      title: "12. Lenda dos 500 Abates",
      desc: "Invoque e derrote 2 Guardiões Supremos (Chefe de 500 Abates de mapa).",
      targetType: "map500_boss",
      targetCount: 2,
      minLevel: 350,
      maxRewardLevel: 530,
      grantLevels: 4,
      rewardGold: 1650000,
      rewardXp: 4800000,
      rewardShards: 330,
      rewardFragChar: "active",
      rewardFragQty: 48,
      rewardPotions: { hp_pot_l: 14, cosmo_pot_l: 12 }
    },
    {
      id: "q_elysium_endgame",
      title: "13. Juízo dos Campos Elísios (Repetível)",
      desc: "Derrote 1.000 inimigos divinos nos Campos Elísios (Nv.450–600). Missão de fim de jogo: pode ser resgatada quantas vezes quiser.",
      targetType: "kill_region",
      targetRegion: "elysium",
      targetCount: 1000,
      minLevel: 450,
      maxRewardLevel: 599,
      grantLevels: 5,
      repeatable: true,
      rewardGold: 2600000,
      rewardXp: 8500000,
      rewardShards: 420,
      rewardFragChar: "active",
      rewardFragQty: 60,
      rewardMaterials: { mat_phoenix_4: 2, mat_phoenix_5: 2 }
    }
  ],

  createInitialState() {
    return {
      version: this.GAME_VERSION,
      // Nome do personagem (exibido no mundo) e nome do invocador/conta (exibido acima dele).
      playerName: "Seiya",
      accountName: "",
      saintId: "pegasus",
      regionId: "sanctuary_athena",
      posX: 19 * 64 + 32,
      posY: 20 * 64 + 32,
      level: 1,
      xp: 0,
      xpToNext: window.ProgressionSystem ? window.ProgressionSystem.getXpRequired(1) : 65,
      gold: 80,
      shards: 6,
      stars: 1,
      tier: 0,
      ascension: 0,
      autoAssist: true,
      autoCombo: false,
      skillAutoEnabled: true,
      skillAutoPerSkill: {},
      tutorialCompleted: false,
      openedChests: [],
      upgrades: {
        atkLevel: 1,
        hpLevel: 1,
        cosmoLevel: 1
      },
      equipment: {
        helm: { id: "starter_helm", name: "Diadema de Pégaso", slot: "helm", rarity: "common", atk: 2, def: 1, hp: 12, hpRegenPct: 0.0065, cosmoRegenPct: 0.0090, setId: "pegasus", setName: "Pégaso", constellation: "Pegasus", armorSheetCol: 0, armorSheetRow: 0 },
        chest: { id: "starter_chest", name: "Peitoral de Pégaso", slot: "chest", rarity: "common", atk: 3, def: 2, hp: 25, hpRegenPct: 0.0080, cosmoRegenPct: 0.0115, setId: "pegasus", setName: "Pégaso", constellation: "Pegasus", armorSheetCol: 0, armorSheetRow: 1 },
        gauntlets: { id: "starter_gloves", name: "Manoplas de Pégaso", slot: "gauntlets", rarity: "common", atk: 2, def: 0, hp: 10, hpRegenPct: 0.0065, cosmoRegenPct: 0.0090, setId: "pegasus", setName: "Pégaso", constellation: "Pegasus", armorSheetCol: 0, armorSheetRow: 2 },
        greaves: { id: "starter_greaves", name: "Grevas de Pégaso", slot: "greaves", rarity: "common", atk: 1, def: 1, hp: 10, hpRegenPct: 0.0065, cosmoRegenPct: 0.0090, setId: "pegasus", setName: "Pégaso", constellation: "Pegasus", armorSheetCol: 0, armorSheetRow: 3 },
        relic: { id: "starter_relic", name: "Insígnia de Pégaso", slot: "relic", rarity: "common", atk: 2, def: 1, hp: 10, hpRegenPct: 0.0080, cosmoRegenPct: 0.0115, setId: "pegasus", setName: "Pégaso", constellation: "Pegasus", armorSheetCol: 0, armorSheetRow: 4 }
      },
      inventory: [],
      materials: {},
      craftAutoSellProtect: true,
      craftStats: { totalCrafted: 0, setsCrafted: {} },
      consumables: {
        hp_pot_s: 6,
        hp_pot_m: 2,
        cosmo_pot_s: 5,
        cosmo_pot_m: 1
      },
      fragments: {},
      fragmentPity: {},
      characters: {},
      talentsByChar: {},
      combatStance: "balanced",
      combatChase: "stand",
      botConfigsByChar: {},
      lastCharSwitchAt: 0,
      quests: {
        activeId: "q_sanctuary_trial",
        progress: 0,
        completed: []
      },
      stats: {
        monstersDefeated: 0,
        bossesDefeated: 0,
        totalDamage: 0
      },
      lastSavedAt: Date.now()
    };
  }
};
