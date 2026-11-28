const assert = require("assert");
const path = require("path");

const PS = require("../web-export/js/progression.js");
const SS = require("../web-export/js/starSystem.js");
const FS = require("../web-export/js/fragmentSystem.js");
const CM = require("../web-export/js/characterManager.js");

const progData = require("../web-export/data/progression.json");
const mobData = require("../web-export/data/monsters.json");
const dropData = require("../web-export/data/drops.json");
const charsData = require("../web-export/data/characters.json");
const starsData = require("../web-export/data/stars.json");
const fragData = require("../web-export/data/fragment_drops.json");

PS.init(progData, mobData, dropData);
SS.init(starsData);
FS.init(fragData, charsData);
CM.init(charsData);

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed++;
}

test("1. StarSystem costs and 3-tier 1-7★ ranks (Bronze -> Prata -> Ouro)", () => {
  assert.strictEqual(SS.getMaxStars(), 21);
  assert.strictEqual(SS.getUnlockCost({ unlockFragments: 50 }), 50);
  assert.strictEqual(SS.getEvolutionCost(1), 60);
  assert.strictEqual(SS.getEvolutionCost(7), 260);
  assert.strictEqual(SS.getEvolutionCost(14), 780);
  assert.strictEqual(SS.getEvolutionCost(20), 2000);
  assert.strictEqual(SS.getEvolutionCost(21), null);

  assert.strictEqual(SS.getRankForStars(1).name, "Bronze");
  assert.strictEqual(SS.getRankForStars(7).name, "Bronze");
  assert.strictEqual(SS.getRankForStars(8).name, "Prata");
  assert.strictEqual(SS.getRankForStars(14).name, "Prata");
  assert.strictEqual(SS.getRankForStars(15).name, "Ouro");
  assert.strictEqual(SS.getRankForStars(21).name, "Ouro");

  assert.strictEqual(SS.getRankDisplay(7).label, "Bronze 7★");
  assert.strictEqual(SS.getRankDisplay(7).isPromotionNext, true);
  assert.strictEqual(SS.getRankDisplay(8).label, "Prata 1★");
  assert.strictEqual(SS.getRankDisplay(14).isPromotionNext, true);
  assert.strictEqual(SS.getRankDisplay(15).label, "Ouro 1★");
  assert.strictEqual(SS.getRankDisplay(21).label, "Ouro 7★");
  assert.strictEqual(SS.getUnlockGoldCost(), 15000);
  assert.strictEqual(SS.getEvolutionGoldCost(1), 5000);
  assert.strictEqual(SS.getEvolutionGoldCost(20), 3600000);
});

test("2. StarSystem weighted bonuses & milestones across Bronze/Prata/Ouro", () => {
  const seiya21 = SS.getStarBonus(21, "pegasus");
  const shiryu21 = SS.getStarBonus(21, "dragon");
  assert.ok(seiya21.dmgPct >= 1.85);
  assert.ok(shiryu21.hpPct > seiya21.hpPct, "Shiryu should weight HP higher than Seiya");
  assert.strictEqual(seiya21.skillSlotBonuses[1], 0.15);
  assert.ok(Math.abs(seiya21.cooldownReductionPct - 0.18) < 1e-6);
  assert.ok(Math.abs(seiya21.allSkillDmgBonusPct - 0.40) < 1e-6);
  assert.deepStrictEqual(seiya21.milestonesUnlocked.map((m) => m.star), [4, 8, 11, 15, 21]);
});

test("3. FragmentSystem protects fragments from auto-sell & tracks stackable inventory", () => {
  assert.strictEqual(FS.isProtectedFromAutoSell({ kind: "fragment", name: "Fragmento de Dragão" }), true);
  assert.strictEqual(FS.isProtectedFromAutoSell({ name: "Fragmento de Cisne" }), true);
  assert.strictEqual(FS.isProtectedFromAutoSell({ kind: "equipment", name: "Elmo de Treino" }), false);

  const st = { fragments: {}, fragmentPity: {} };
  FS.addFragments(st, "frag_dragon", 12);
  FS.addFragments(st, "frag_dragon", 8);
  assert.strictEqual(FS.getFragmentCount(st, "frag_dragon"), 20);
  assert.strictEqual(FS.consumeFragments(st, "frag_dragon", 5), true);
  assert.strictEqual(FS.getFragmentCount(st, "frag_dragon"), 15);
});

test("4. FragmentSystem boss/region/highHunt drops + pity guarantee & 500-kill Boss", () => {
  const st = { fragments: {}, fragmentPity: {} };
  const mob = { templateId: "asgard_wolf", name: "Lobo de Asgard", level: 170, isBoss: false };
  // Force miss until pity triggers (mobThresholdKills = 65)
  let dropped = false;
  for (let i = 0; i < 65; i++) {
    const res = FS.rollFragmentDrops(mob, "asgard", st, () => 0.99999);
    if (res.length > 0) {
      dropped = true;
      assert.strictEqual(res[0].characterId, "cygnus");
      assert.strictEqual(res[0].pityTriggered, true);
    }
  }
  assert.strictEqual(dropped, true, "Pity should guarantee fragment on 65th kill");
  assert.strictEqual(st.fragmentPity.frag_cygnus, 0, "Pity counter resets after drop");

  // 500-Kill Map Boss drop check (100% chance, 1..5 fragments)
  const boss500Min = FS.rollFragmentDrops(
    { templateId: "map_500_boss", name: "Guardião Supremo", level: 60, isBoss: true, isMap500Boss: true },
    "asgard",
    st,
    () => 0
  );
  const boss500Res = FS.rollFragmentDrops(
    { templateId: "map_500_boss", name: "Guardião Supremo", level: 60, isBoss: true, isMap500Boss: true },
    "asgard",
    st,
    () => 0.5
  );
  const boss500Max = FS.rollFragmentDrops(
    { templateId: "map_500_boss", name: "Guardião Supremo", level: 60, isBoss: true, isMap500Boss: true },
    "asgard",
    st,
    () => 0.99
  );
  assert.strictEqual(boss500Min.length, 1);
  assert.strictEqual(boss500Min[0].qty, 1);
  assert.strictEqual(boss500Res.length, 1);
  assert.strictEqual(boss500Res[0].characterId, "cygnus");
  assert.ok(boss500Res[0].qty >= 1 && boss500Res[0].qty <= 5);
  assert.strictEqual(boss500Max.length, 1);
  assert.strictEqual(boss500Max[0].qty, 5);

  // Boss source check (Shiryu boss in death_forest)
  const bossRes = FS.rollFragmentDrops(
    { templateId: "boss_rozan", name: "Guardião da Floresta", level: 48, isBoss: true },
    "death_forest",
    st,
    () => 0.01
  );
  assert.ok(bossRes.some((d) => d.characterId === "dragon"));

  // High hunt Lv 300+ check (Ikki)
  const highRes = FS.rollFragmentDrops(
    { templateId: "queen_elite", name: "Guardião da Ilha", level: 340, isBoss: false },
    "queen_island",
    st,
    () => 0.001
  );
  assert.ok(highRes.some((d) => d.characterId === "phoenix"));

  // Named mini-boss & all 5 saints drop check
  const capRes = FS.rollFragmentDrops({ name: "Capitão da Guarda", level: 15, isBoss: false }, "sanctuary_athena", st, () => 0.09);
  assert.ok(capRes.some((d) => d.characterId === "pegasus"), "Capitão da Guarda should drop pegasus via regra de boss");
  const jarlRes = FS.rollFragmentDrops({ name: "Jarl de Fenrir", level: 56, isBoss: false }, "asgard", st, () => 0.09);
  assert.ok(jarlRes.some((d) => d.characterId === "cygnus"), "Jarl de Fenrir should drop cygnus via regra de boss");
  const abyssRes = FS.rollFragmentDrops({ name: "Guardião do Abismo", level: 175, isBoss: false }, "secret_cavern", st, () => 0.09);
  assert.ok(abyssRes.some((d) => d.characterId === "andromeda"), "Guardião do Abismo should drop andromeda via regra de boss");
  const seaRes = FS.rollFragmentDrops({ name: "Comandante do Mar", level: 88, isBoss: false }, "queen_island", st, () => 0.09);
  assert.ok(seaRes.some((d) => d.characterId === "phoenix"), "Comandante do Mar should drop phoenix via regra de boss");
});

test("5. FragmentSystem NPC exchange disabled by default, works when enabled", () => {
  const st = { shards: 50, fragments: { frag_dragon: 0 } };
  const dis = FS.exchangeShardsForFragments(st, "frag_dragon", 1);
  assert.strictEqual(dis.ok, false);

  const customFragCfg = JSON.parse(JSON.stringify(fragData));
  customFragCfg.npcExchange.enabled = true;
  const okRes = FS.exchangeShardsForFragments(st, "frag_dragon", 2, customFragCfg);
  assert.strictEqual(okRes.ok, true);
  assert.strictEqual(st.shards, 20);
  assert.strictEqual(st.fragments.frag_dragon, 2);
});

test("6. CharacterManager state init, unlock, 7-star evolution with Gold, and stat comparison", () => {
  const state = {
    saintId: "pegasus",
    level: 50,
    xp: 0,
    stars: 1,
    gold: 50000000,
    tier: 0,
    ascension: 0,
    upgrades: { atkLevel: 5, hpLevel: 5, cosmoLevel: 5 },
    equipment: {},
    fragments: { frag_dragon: 150, frag_pegasus: 10000 }
  };
  CM.ensureState(state);
  assert.strictEqual(state.characters.pegasus.unlocked, true, "pegasus should be unlocked by default");
  assert.ok(state.characters.pegasus.stars >= 1);
  for (const id of ["dragon", "cygnus", "andromeda", "phoenix"]) {
    assert.strictEqual(state.characters[id].unlocked, false, `${id} should start locked requiring 50 fragments`);
    assert.strictEqual(SS.getUnlockCost(CM.getCharacterDef(id)), 50);
  }
  const uDragon = CM.unlockCharacter(state, "dragon");
  assert.strictEqual(uDragon.ok, true);
  assert.strictEqual(uDragon.goldSpent, 15000);
  assert.strictEqual(state.characters.dragon.unlocked, true);

  // Test fragment + gold guard on unlock
  const lockedCfg = JSON.parse(JSON.stringify(charsData));
  lockedCfg.characters.find((c) => c.id === "dragon").unlockedByDefault = false;
  const poorState = { saintId: "pegasus", level: 50, xp: 0, stars: 1, gold: 100, fragments: { frag_dragon: 150 } };
  CM.ensureState(poorState, lockedCfg);
  assert.strictEqual(CM.unlockCharacter(poorState, "dragon", lockedCfg).ok, false, "Unlock must fail when gold is insufficient");

  const lockedState = {
    saintId: "pegasus",
    level: 50,
    xp: 0,
    stars: 1,
    gold: 100000,
    fragments: { frag_dragon: 150 }
  };
  CM.ensureState(lockedState, lockedCfg);
  assert.strictEqual(lockedState.characters.dragon.unlocked, false);
  const uRes = CM.unlockCharacter(lockedState, "dragon", lockedCfg);
  assert.strictEqual(uRes.ok, true);
  assert.strictEqual(lockedState.characters.dragon.unlocked, true);
  assert.strictEqual(lockedState.characters.dragon.stars, 1);
  assert.strictEqual(lockedState.fragments.frag_dragon, 100);
  assert.strictEqual(lockedState.gold, 85000);

  const eRes = CM.evolveCharacterStar(state, "dragon");
  assert.strictEqual(eRes.ok, true);
  assert.strictEqual(eRes.newStars, 2);
  assert.strictEqual(eRes.goldSpent, 5000);
  assert.strictEqual(state.fragments.frag_dragon, 40);

  const eFail = CM.evolveCharacterStar(state, "dragon");
  assert.strictEqual(eFail.ok, false);

  const st1 = CM.computeCharacterStats(state, "pegasus", { hpMult: 1, atkMult: 1, defMult: 1 }, []);
  state.fragments.frag_pegasus = 20000;
  for (let s = 1; s < 21; s++) {
    assert.strictEqual(CM.evolveCharacterStar(state, "pegasus").ok, true);
  }
  const st21 = CM.computeCharacterStats(state, "pegasus", { hpMult: 1, atkMult: 1, defMult: 1 }, []);
  assert.strictEqual(st21.stars, 21);
  assert.strictEqual(st21.rank.id, "gold");
  assert.strictEqual(st21.rankDisplay.label, "Ouro 7★");
  assert.ok(st21.withStars.atk > st21.withoutStars.atk * 2.7, "Ouro 7★ ATK must include +185% star bonus");
  assert.ok(st21.withStars.maxHp > st1.withStars.maxHp * 2.2);
});

test("7. CharacterManager out-of-combat + cooldown switch & independent mode", () => {
  const state = {
    saintId: "pegasus",
    level: 20,
    xp: 10,
    gold: 50000,
    fragments: { frag_cygnus: 50 },
    characters: {}
  };
  CM.ensureState(state);
  assert.strictEqual(CM.unlockCharacter(state, "cygnus").ok, true);

  const now = 100000;
  // Blocked in combat
  const inCombat = CM.switchCharacter(state, "cygnus", now, now - 1000);
  assert.strictEqual(inCombat.ok, false);

  // Allowed out of combat
  const okSw = CM.switchCharacter(state, "cygnus", now + 5000, now - 1000);
  assert.strictEqual(okSw.ok, true);
  assert.strictEqual(state.saintId, "cygnus");

  // Blocked by 10s cooldown right after
  const cdBlocked = CM.switchCharacter(state, "pegasus", now + 8000, 0);
  assert.strictEqual(cdBlocked.ok, false);

  // Allowed after cooldown expires
  const okBack = CM.switchCharacter(state, "pegasus", now + 16000, 0);
  assert.strictEqual(okBack.ok, true);

  // Unique skills per character (6 for all 5 saints with standardized unlock levels)
  const expectedUnlocks = [1, 1, 1, 5, 10, 18];
  for (const chId of ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"]) {
    const sks = CM.getCharacterSkills(state, chId, 200);
    assert.strictEqual(sks.length, 6, `${chId} must have 6 skills`);
    assert.deepStrictEqual(sks.map((s) => s.unlockLevel), expectedUnlocks, `${chId} unlock levels must be standardized`);
  }

  const hyogaSkills = CM.getCharacterSkills(state, "cygnus", 200);
  const shiryuSkills = CM.getCharacterSkills(state, "dragon", 200);
  const shunSkills = CM.getCharacterSkills(state, "andromeda", 200);
  const ikkiSkills = CM.getCharacterSkills(state, "phoenix", 200);
  assert.strictEqual(hyogaSkills[5].iconUrl, "assets/ui/cygnus_skill_5.png");
  assert.strictEqual(hyogaSkills[5].fxSheet, "cygnus");
  assert.strictEqual(hyogaSkills[4].fxMode, "prison");
  assert.ok(hyogaSkills[4].shatterBonus > 0, "Hyoga Freezing Coffin should have shatterBonus");
  assert.strictEqual(shiryuSkills[5].iconUrl, "assets/ui/dragon_skill_5.png");
  assert.strictEqual(shunSkills[5].iconUrl, "assets/ui/andromeda_skill_5.png");
  assert.strictEqual(shunSkills[5].fxSheet, "andromeda");
  assert.ok(shunSkills[3].healOnHitPct > 0, "Shun Andromeda Flare should heal on hit");
  assert.strictEqual(ikkiSkills[5].iconUrl, "assets/ui/phoenix_skill_5.png");
  assert.strictEqual(ikkiSkills[5].fxSheet, "phoenix");
  assert.strictEqual(ikkiSkills[5].fxRow, 5);
  assert.ok(ikkiSkills[1].slowPct > 0, "Ikki Phoenix Illusion should slow targets");
  assert.notStrictEqual(hyogaSkills[0].name, shiryuSkills[0].name);
  assert.notStrictEqual(ikkiSkills[0].name, hyogaSkills[0].name);
  assert.ok(hyogaSkills[0].slowPct > 0, "Hyoga should apply ice slow");

  // Reconcile legacy spritesheet-testing save back to Seiya starter only
  const legacyState = {
    saintId: "phoenix",
    stars: 1,
    fragments: { frag_dragon: 60 },
    characters: {
      pegasus: { unlocked: true, stars: 2 },
      dragon: { unlocked: true, stars: 1 },
      cygnus: { unlocked: true, stars: 1 },
      andromeda: { unlocked: true, stars: 1, unlockedViaFragments: true },
      phoenix: { unlocked: true, stars: 1 }
    }
  };
  CM.reconcileStarterLocks(legacyState);
  assert.strictEqual(legacyState.characters.pegasus.unlocked, true);
  assert.strictEqual(legacyState.characters.dragon.unlocked, false);
  assert.strictEqual(legacyState.characters.cygnus.unlocked, false);
  assert.strictEqual(legacyState.characters.andromeda.unlocked, true, "Legit fragment unlock must be preserved");
  assert.strictEqual(legacyState.characters.phoenix.unlocked, false);
  assert.strictEqual(legacyState.saintId, "pegasus");
});

test("8. Nome do personagem = Cavaleiro em uso (não editável, troca sozinho)", () => {
  const state = { saintId: "pegasus", playerName: "NomeCustom", level: 20, gold: 50000, fragments: { frag_dragon: 50 }, characters: {} };
  CM.ensureState(state);
  assert.strictEqual(state.playerName, "Seiya", "nome editado antigo é substituído pelo do Cavaleiro");
  assert.strictEqual(CM.unlockCharacter(state, "dragon").ok, true);
  const sw = CM.switchCharacter(state, "dragon", 1e9, 0);
  assert.strictEqual(sw.ok, true);
  assert.strictEqual(state.playerName, "Shiryu");
  assert.strictEqual(CM.getCharacterDisplayName("phoenix"), "Ikki");
  state.playerName = "Hacker";
  assert.strictEqual(CM.syncPlayerName(state), "Shiryu");
});

console.log(`\nALL ${passed} CHARACTER SYSTEM TESTS PASSED.`);
