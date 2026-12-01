"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");

const PS = require("../web-export/js/progression.js");
const SS = require("../web-export/js/starSystem.js");
const FS = require("../web-export/js/fragmentSystem.js");
const Craft = require("../web-export/js/craftManager.js");
const Tal = require("../web-export/js/talentSystem.js");
const CM = require("../web-export/js/characterManager.js");
const Maps = require("../web-export/js/maps.js");
const OfflineSystem = require("../web-export/js/offlineSystem.js");

const progData = require("../web-export/data/progression.json");
const mobData = require("../web-export/data/monsters.json");
const dropData = require("../web-export/data/drops.json");
const pacingData = require("../web-export/data/pacing.json");
const charsData = require("../web-export/data/characters.json");
const starsData = require("../web-export/data/stars.json");
const fragData = require("../web-export/data/fragment_drops.json");
const balData = require("../web-export/data/balance.json");
const zonesData = require("../web-export/data/zones.json");
const areasIdx = require("../web-export/data/areas/index.json");
const craftSets = require("../web-export/data/craft_sets.json");
const craftRecipes = require("../web-export/data/craft_recipes.json");
const craftMats = require("../web-export/data/craft_materials.json");

PS.init(progData, mobData, dropData, pacingData);
SS.init(starsData);
FS.init(fragData, charsData);
Craft.init(craftSets, craftRecipes, craftMats, dropData);
Tal.init(require("../web-export/data/talents/config.json"), {
  pegasus: require("../web-export/data/talents/pegasus.json"),
  dragon: require("../web-export/data/talents/dragon.json"),
  cygnus: require("../web-export/data/talents/cygnus.json"),
  andromeda: require("../web-export/data/talents/andromeda.json"),
  phoenix: require("../web-export/data/talents/phoenix.json")
});
CM.init(charsData);

const areaCfgs = Object.fromEntries(areasIdx.areas.map((a) => [a.id, require(path.join("../web-export/data/areas", a.file))]));
Maps.applyAreaConfigs(areaCfgs);
Maps.hydrateSpawnersFromData(mobData, balData, zonesData);
OfflineSystem.init({
  ProgressionSystem: PS,
  CharacterManager: CM,
  WorldMaps: Maps,
  CraftManager: Craft,
  FragmentSystem: FS,
  TalentSystem: Tal
});

async function freePort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}

let passed = 0;
async function test(name, fn) {
  await fn();
  console.log("PASS:", name);
  passed++;
}

(async () => {
  await test("1. Paridade XP/Ouro Offline vs Online (inclui XP_RATE_MULT 1x, mapas 1-600 e materiais/fragmentos)", () => {
    const scenarios = [
      { lv: 25, stars: 2, regionId: "death_forest", posX: 30 * 64, posY: 14 * 64 },
      { lv: 80, stars: 5, regionId: "queen_island", posX: 16 * 64, posY: 15 * 64 },
      { lv: 265, stars: 12, regionId: "twelve_houses", posX: 22 * 64, posY: 59 * 64 },
      { lv: 350, stars: 15, regionId: "house_virgo", posX: 22 * 64, posY: 45 * 64 }
    ];

    for (const sc of scenarios) {
      const st = {
        saintId: "pegasus",
        regionId: sc.regionId,
        posX: sc.posX,
        posY: sc.posY,
        level: sc.lv,
        xp: 0,
        gold: 0,
        shards: 0,
        stars: sc.stars,
        characters: { pegasus: { unlocked: true, stars: sc.stars, level: sc.lv, xp: 0 } }
      };

      const poolInfo = OfflineSystem.selectZoneMonsterPool(st, { ProgressionSystem: PS, WorldMaps: Maps });
      const sampleMob = poolInfo.pool[0];
      const onlineSingleKillXp = PS.computeMonsterXpGain(sc.lv, sampleMob).xp * 1.0;
      // Casas do Zodíaco: só 18 guardas por Casa, calibrados como regulares da fase (TTK ~10 s)
      const minKills = /^house_/.test(sc.regionId) ? 200 : 350;
      const expectedOnlineHourMin = onlineSingleKillXp * minKills;

      const rep = OfflineSystem.simulateAndApply(st, 3600, { xpRateMult: 1.0, seed: 42 });
      assert.ok(rep, `Relatório deve existir para ${sc.regionId}`);
      assert.ok(rep.kills >= minKills && rep.kills <= 7500, `Kills/h (${rep.kills}) em ${sc.regionId} deve refletir caça AoE online em tempo real`);
      assert.ok(rep.xpEarned >= expectedOnlineHourMin, `XP/h offline (${rep.xpEarned}) deve igualar o ritmo online em ${sc.regionId}`);
      assert.ok(rep.goldEarned > 0 && st.gold === rep.goldEarned, "Ouro offline deve ser creditado no save");
      assert.ok(Object.keys(rep.materialsEarned).length > 0, `Deve farmar materiais de craft offline em ${sc.regionId}`);
    }

    // Paridade roamFullMap: deslogar na entrada (12,12) de death_forest no Nv.35 caça a faixa de Jamiel (Nv.28-34), não os batedores Nv.16
    const entrance35 = {
      saintId: "phoenix", regionId: "death_forest", posX: 12 * 64, posY: 12 * 64,
      level: 35, xp: 0, gold: 0, stars: 3,
      characters: { phoenix: { unlocked: true, stars: 3, level: 35, xp: 0 } }
    };
    const pool35 = OfflineSystem.selectZoneMonsterPool(entrance35, { ProgressionSystem: PS, WorldMaps: Maps });
    const avgPoolLv = pool35.pool.reduce((s, m) => s + (m.level || 1), 0) / pool35.pool.length;
    assert.ok(avgPoolLv >= 28, `Pool em death_forest no Nv.35 deve focar Jamiel (média Nv.${avgPoolLv.toFixed(1)} >= 28)`);

    // Bônus de Canal PvP 2x XP/Drop também funciona offline em paridade com engine.js
    const pve35 = JSON.parse(JSON.stringify(entrance35));
    const pvp35 = Object.assign(JSON.parse(JSON.stringify(entrance35)), { inPvpChannel: true });
    const repPve = OfflineSystem.simulateAndApply(pve35, 300, { xpRateMult: 1.0, seed: 55 });
    const repPvp = OfflineSystem.simulateAndApply(pvp35, 300, { xpRateMult: 1.0, seed: 55 });
    assert.ok(repPvp.xpEarned > repPve.xpEarned * 1.4, `Canal PvP (${repPvp.xpEarned} XP) deve render significativamente mais XP que PvE (${repPve.xpEarned} XP)`);

    // Equipamentos e armadura aumentam o KPH offline igual ao modo online
    const naked265 = {
      saintId: "pegasus", regionId: "twelve_houses", posX: 22 * 64, posY: 59 * 64,
      level: 265, xp: 0, gold: 0, stars: 8, tier: 0,
      characters: { pegasus: { unlocked: true, stars: 8, level: 265, xp: 0 } }
    };
    const geared265 = {
      saintId: "pegasus", regionId: "twelve_houses", posX: 22 * 64, posY: 59 * 64,
      level: 265, xp: 0, gold: 0, stars: 14, tier: 3,
      equipment: {
        chest: { id: "eq1", slot: "chest", atk: 420, def: 260, hp: 2200 }
      },
      characters: { pegasus: { unlocked: true, stars: 14, level: 265, xp: 0 } }
    };
    const repNaked = OfflineSystem.simulateAndApply(naked265, 3600, { xpRateMult: 1.0, seed: 11 });
    const repGeared = OfflineSystem.simulateAndApply(geared265, 3600, { xpRateMult: 1.0, seed: 11 });
    assert.ok(repGeared.kills > repNaked.kills, `Personagem equipado (${repGeared.kills} KPH) deve farmar mais rápido que sem set (${repNaked.kills} KPH)`);
  });

  await test("2. Subida real de múltiplos níveis e pontos de talento durante caça offline (proezas NÃO evoluem offline)", () => {
    const st = {
      saintId: "pegasus",
      regionId: "death_forest",
      posX: 30 * 64,
      posY: 14 * 64,
      level: 16,
      xp: 0,
      gold: 500,
      shards: 0,
      stars: 2,
      characters: { pegasus: { unlocked: true, stars: 2, level: 16, xp: 0 } }
    };

    const rep = OfflineSystem.simulateAndApply(st, 2 * 3600, { xpRateMult: 1.0, seed: 777 });
    assert.ok(rep.endLevel >= 20, `Esperava subir além do Nv.20 em 2h em Rodório, obteve Nv.${rep.endLevel}`);
    assert.strictEqual(st.level, rep.endLevel);
    assert.strictEqual(st.characters.pegasus.level, rep.endLevel);
    assert.ok(rep.talentPointsGained >= 1, "Cruzar Nv.20 offline deve contabilizar ponto de talento");
    const pzSlots = Object.values((st.proezasByChar && st.proezasByChar.pegasus) || {});
    assert.ok(pzSlots.every((s) => (s.level || 1) === 1 && (s.points || 0) === 0), "Proezas NÃO evoluem offline (só em combate real)");
  });

  await test("3. Área dos antigos Trainers no Santuário não rende mais progresso parado", () => {
    const st = {
      saintId: "pegasus",
      regionId: "sanctuary_athena",
      posX: 5 * 64,
      posY: 19 * 64,
      level: 20,
      xp: 0,
      gold: 0,
      characters: { pegasus: { unlocked: true, stars: 1, level: 20, xp: 0 } }
    };
    const rep = OfflineSystem.simulateAndApply(st, 1800, { xpRateMult: 1.0, seed: 99 });
    assert.strictEqual(rep.mode, "trainer");
    assert.strictEqual(rep.kills, 0);
    const pzSlotsT = Object.values((st.proezasByChar && st.proezasByChar.pegasus) || {});
    assert.ok(pzSlotsT.every((s) => (s.level || 1) === 1 && (s.points || 0) === 0), "Trainers removidos: nada evolui parado");
  });

  await test("4. main.js mantém o loop ativo em segundo plano (sem congelar em requestAnimationFrame quando document.hidden)", () => {
    const mainSrc = fs.readFileSync(path.join(__dirname, "../web-export/js/main.js"), "utf8");
    assert.ok(!mainSrc.includes("if (document.hidden || fpsMode === \"vsync\")"), "Bug antigo que jogava aba oculta para requestAnimationFrame foi removido");
    assert.ok(mainSrc.includes("new Worker"), "Web Worker de segundo plano presente para manter caça fora da aba");
    assert.ok(mainSrc.includes("while (rem > 0.0005 && guard < 300)"), "Catch-up de sub-passos presente para absorver throttling sem perda de XP");
  });

  await test("5. Servidor /api/offline-progress persiste ganhos autoritativos e mantém /api/save sincronizado sem conflito 409", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ss-offline-e2e-"));
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const env = Object.assign({}, process.env, { PORT: String(port), HOST: "127.0.0.1", DATA_DIR: tmpDir });
    delete env.DATABASE_URL;
    const proc = spawn(process.execPath, [path.join(__dirname, "../backend/server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });

    try {
      for (let i = 0; i < 60; i++) {
        try {
          if ((await fetch(base + "/api/health")).ok) break;
        } catch (_) {}
        await new Promise((r) => setTimeout(r, 50));
      }

      const reg = await fetch(base + "/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "offhero", password: "password123" })
      }).then((r) => r.json());

      const initSave = await fetch(base + "/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + reg.token },
        body: JSON.stringify({
          saveData: {
            saintId: "pegasus",
            regionId: "sanctuary_athena",
            posX: 8 * 64,
            posY: 44 * 64,
            level: 1,
            xp: 0,
            gold: 100,
            stars: 1,
            characters: { pegasus: { unlocked: true, stars: 1, level: 1, xp: 0 } }
          }
        })
      }).then((r) => r.json());
      assert.strictEqual(initSave.ok, true);

      // Para o servidor, retrocede serverTime em 3 horas no db.json e reinicia para simular 3h offline real
      proc.kill("SIGTERM");
      await new Promise((r) => proc.once("exit", r));

      const dbPath = path.join(tmpDir, "db.json");
      const rawDb = JSON.parse(fs.readFileSync(dbPath, "utf8"));
      rawDb.saves.offhero.serverTime = Date.now() - (3 * 3600 * 1000);
      fs.writeFileSync(dbPath, JSON.stringify(rawDb, null, 2), "utf8");

      const proc2 = spawn(process.execPath, [path.join(__dirname, "../backend/server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
      try {
        for (let i = 0; i < 60; i++) {
          try {
            if ((await fetch(base + "/api/health")).ok) break;
          } catch (_) {}
          await new Promise((r) => setTimeout(r, 50));
        }

        const offRes = await fetch(base + "/api/offline-progress", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + reg.token }
        }).then((r) => r.json());

        assert.ok(offRes.elapsedSeconds >= 10700, "Deve contabilizar ~3h offline");
        assert.ok(offRes.xpEarned > 50000, `XP offline de 3h (${offRes.xpEarned}) deve ser substancial`);
        assert.ok(offRes.saveData.level > 5, `Servidor deve persistir subida real de nível (Nv.${offRes.saveData.level})`);

        // Próximo autosave do cliente usando expectedServerTime retornado não pode dar 409 nem perder níveis!
        const nextSave = await fetch(base + "/api/save", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + reg.token },
          body: JSON.stringify({
            saveData: offRes.saveData,
            expectedServerTime: offRes.serverTime
          })
        });
        assert.strictEqual(nextSave.status, 200);

        const verifyGet = await fetch(base + "/api/save", {
          headers: { Authorization: "Bearer " + reg.token }
        }).then((r) => r.json());
        assert.strictEqual(verifyGet.saveData.level, offRes.saveData.level);
        assert.strictEqual(verifyGet.saveData.gold, offRes.saveData.gold);
      } finally {
        proc2.kill("SIGTERM");
        await new Promise((r) => proc2.once("exit", r));
      }
    } finally {
      if (proc.exitCode === null) proc.kill("SIGTERM");
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  console.log(`\nALL ${passed} OFFLINE & BACKGROUND PROGRESSION TESTS PASSED!`);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
