"use strict";
// Teste de integração: Casas 12/12 → spawn do GM → kill → bônus + defeated
const path = require("path");
const WEB = path.join(__dirname, "../../home/user/saint-seiya-santuario/web-export");
const HousesSystem = require("/home/user/saint-seiya-santuario/web-export/js/housesSystem.js");
const CFG = JSON.parse(require("fs").readFileSync("/home/user/saint-seiya-santuario/web-export/data/meta/houses.json", "utf8"));

const state = { level: 600 };
HousesSystem.ensureState(state, CFG);
for (const h of CFG.houses) state.houses.cleared[h.id] = { count: 1, firstAt: Date.now() };

// canChallengeGrandMaster => true
if (!HousesSystem.canChallengeGrandMaster(state, CFG)) throw new Error("GM deveria estar liberado");

// helpers como no engine
const granted = { gold: 0, shards: 0, blood: 0 };
const msgs = HousesSystem.onMonsterKilled(state, { isBoss: true, isGrandMaster: true }, CFG.grandMaster.regionId, CFG, {
  rng: () => 0.5,
  grantGold: (n) => { granted.gold += n; },
  grantShards: (n) => { granted.shards += n; },
  grantMaterial: (id, qty) => { if (id === "mat_knights_blood") granted.blood += qty; },
  grantRandomShards: () => {}, grantRareItem: () => {}, grantConstellationShards: () => {}
});
if (!state.houses.grandMaster.defeated) throw new Error("GM não foi marcado como derrotado");
if (granted.gold !== CFG.grandMaster.firstClearLoot.gold) throw new Error("ouro do GM errado: " + granted.gold);
if (granted.shards !== CFG.grandMaster.firstClearLoot.shards) throw new Error("shards do GM errado");
if (granted.blood !== CFG.grandMaster.firstClearLoot.knightsBlood) throw new Error("sangue do GM errado");
const bonus = HousesSystem.getBonus(state, CFG);
if (bonus.atkPct !== 0.10) throw new Error("bônus final errado"); // 12 casas (Libra 5%) + GM 5%
console.log("✅ Fluxo Grande Mestre OK:", JSON.stringify({ gold: granted.gold, shards: granted.shards, blood: granted.blood, atkPct: bonus.atkPct }));
