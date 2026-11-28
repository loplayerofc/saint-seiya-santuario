"use strict";
// Fase C — Slots de Runa (web-export/js/runeSystem.js + data/runes.json)
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const RUNES = JSON.parse(fs.readFileSync(path.join(ROOT, "web-export/data/runes.json"), "utf8"));
const CHARS = JSON.parse(fs.readFileSync(path.join(ROOT, "web-export/data/characters.json"), "utf8"));
const SE = require(path.join(ROOT, "web-export/js/skillEffects.js"));
const RS = require(path.join(ROOT, "web-export/js/runeSystem.js"));
const CM = require(path.join(ROOT, "web-export/js/characterManager.js"));

RS.init(RUNES);
CM.init(CHARS);

const pegSkills = CHARS.characters.find((c) => c.id === "pegasus").skills.map((s) => s.id);

// 1) Dados: slots 300/400/500/600, ids únicos e efeitos válidos dentro dos limites
{
  assert.deepStrictEqual(RS.getSlotLevels(), [300, 400, 500, 600]);
  const ids = RUNES.runes.map((r) => r.id);
  assert.strictEqual(new Set(ids).size, ids.length, "ids de runa únicos");
  assert.ok(ids.length >= 8, "catálogo com pelo menos 8 runas");
  for (const r of RUNES.runes) {
    assert.ok(r.name && r.effect && r.effect.type, `runa ${r.id} completa`);
    assert.deepStrictEqual(SE.validate([r.effect]), [], `efeito de ${r.id} dentro dos limites`);
    assert.ok(RS.describeRune(r).length > 3, `descrição de ${r.id}`);
  }
  assert.strictEqual(RS.unlockedSlotCount(1), 0);
  assert.strictEqual(RS.unlockedSlotCount(299), 0);
  assert.strictEqual(RS.unlockedSlotCount(300), 1);
  assert.strictEqual(RS.unlockedSlotCount(450), 2);
  assert.strictEqual(RS.unlockedSlotCount(600), 4);
}
console.log("PASS: catálogo de runas válido e slots nos níveis 300/400/500/600");

// 2) Equipar: nível, runa/skill repetida, skill de outro personagem
{
  const st = {};
  const opts = { level: 420, skillIds: pegSkills };
  assert.strictEqual(RS.setRune(st, "pegasus", 0, "rune_thunder", pegSkills[0], { level: 299, skillIds: pegSkills }).ok, false, "slot 1 bloqueado abaixo do 300");
  assert.ok(RS.setRune(st, "pegasus", 0, "rune_thunder", pegSkills[0], opts).ok);
  assert.ok(/já está/.test(RS.setRune(st, "pegasus", 1, "rune_thunder", pegSkills[1], opts).reason), "mesma runa duas vezes");
  assert.ok(/já tem runa/.test(RS.setRune(st, "pegasus", 1, "rune_wind", pegSkills[0], opts).reason), "duas runas na mesma skill");
  assert.strictEqual(RS.setRune(st, "pegasus", 1, "rune_wind", "dragon_fury", opts).ok, false, "skill de outro Cavaleiro");
  assert.strictEqual(RS.setRune(st, "pegasus", 2, "rune_wind", pegSkills[1], opts).ok, false, "slot 3 só no 500");
  assert.strictEqual(RS.setRune(st, "pegasus", 1, "rune_nada", pegSkills[1], opts).ok, false, "runa desconhecida");
  assert.ok(RS.setRune(st, "pegasus", 1, "rune_wind", pegSkills[1], opts).ok);
  // Trocar a runa do próprio slot é permitido
  assert.ok(RS.setRune(st, "pegasus", 0, "rune_crystal", pegSkills[0], opts).ok);
  assert.deepStrictEqual(RS.getLoadout(st, "pegasus").map((s) => s && s.runeId), ["rune_crystal", "rune_wind", null, null]);
  assert.ok(RS.clearSlot(st, "pegasus", 1).ok);
  assert.strictEqual(RS.getLoadout(st, "pegasus")[1], null);
  assert.deepStrictEqual(RS.getLoadout(st, "dragon"), [null, null, null, null], "runas são por personagem");
}
console.log("PASS: equipar valida nível, repetição e skill do personagem");

// 3) Efeitos entram na skill (characterManager) só com o slot liberado
{
  const st = { saintId: "pegasus", level: 320, xp: 0, characters: {} };
  CM.ensureState(st);
  const lv = CM.getEffectiveProgress(st, "pegasus").level;
  assert.ok(RS.setRune(st, "pegasus", 0, "rune_thunder", pegSkills[2], { level: lv, skillIds: pegSkills }).ok);
  const sk = CM.getCharacterSkills(st, "pegasus", 100).find((s) => s.id === pegSkills[2]);
  assert.deepStrictEqual(sk.effects.map((e) => e.type), ["stun"], "runa adiciona o atordoar à skill");
  assert.strictEqual(sk.runeEffects.length, 1);
  const other = CM.getCharacterSkills(st, "pegasus", 100).find((s) => s.id === pegSkills[0]);
  assert.deepStrictEqual(other.effects, [], "as outras skills não mudam");
  // Abaixo do nível (ex.: depois do Despertar) a runa fica guardada mas não vale
  const low = JSON.parse(JSON.stringify(st));
  low.level = 50;
  if (low.characters && low.characters.pegasus) low.characters.pegasus.level = 50;
  const lowLv = CM.getEffectiveProgress(low, "pegasus").level;
  assert.ok(lowLv < 300, "estado de teste abaixo do 300");
  const skLow = CM.getCharacterSkills(low, "pegasus", 100).find((s) => s.id === pegSkills[2]);
  assert.deepStrictEqual(skLow.effects, [], "slot bloqueado não aplica efeito");
  assert.strictEqual(RS.getLoadout(low, "pegasus")[0].runeId, "rune_thunder", "escolha continua guardada");
}
console.log("PASS: runa soma o efeito à skill e respeita o nível do slot");

// 4) SkillSystem mantém as runas mesmo quando o skills.json sobrescreve os efeitos
{
  const SS = require(path.join(ROOT, "web-export/js/skillSystem.js"));
  const skillsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "web-export/data/skills.json"), "utf8"));
  skillsCfg.characterSkillMeta = skillsCfg.characterSkillMeta || {};
  skillsCfg.characterSkillMeta.pegasus = Object.assign({}, skillsCfg.characterSkillMeta.pegasus, {
    2: Object.assign({}, (skillsCfg.characterSkillMeta.pegasus || {})["2"], { effects: [{ type: "mark" }] })
  });
  SS.init(skillsCfg);
  const st = { saintId: "pegasus", level: 320, xp: 0, characters: {} };
  CM.ensureState(st);
  RS.setRune(st, "pegasus", 0, "rune_thunder", pegSkills[2], { level: 320, skillIds: pegSkills });
  const merged = SS.getMergedSkills(st, "pegasus", 100, 64, { CharacterManager: CM });
  assert.deepStrictEqual(merged[2].effects.map((e) => e.type), ["mark", "stun"]);
}
console.log("PASS: skills.json + runa somam os dois efeitos");

// 5) Anti-cheat: runas inexistentes, repetidas ou skills alheias saem do save
{
  const st = {
    runesByChar: {
      pegasus: [
        { runeId: "rune_thunder", skillId: pegSkills[0] },
        { runeId: "rune_thunder", skillId: pegSkills[1] }, // runa repetida
        { runeId: "rune_hack", skillId: pegSkills[2] },    // runa inexistente
        { runeId: "rune_wind", skillId: "dragon_fury" },   // skill de outro
        { runeId: "rune_star", skillId: pegSkills[3] }     // slot extra
      ],
      hacker: [{ runeId: "rune_star", skillId: "x" }],
      dragon: "lixo"
    }
  };
  const skillsBy = Object.fromEntries(CHARS.characters.map((c) => [c.id, c.skills.map((s) => s.id)]));
  const res = RS.sanitize(st, skillsBy);
  assert.strictEqual(res.changed, true);
  assert.deepStrictEqual(Object.keys(st.runesByChar), ["pegasus"]);
  assert.deepStrictEqual(st.runesByChar.pegasus, [{ runeId: "rune_thunder", skillId: pegSkills[0] }, null, null, null]);
  assert.strictEqual(RS.sanitize({}).changed, false, "save sem runas fica intacto");
  st.runesByChar = [];
  RS.sanitize(st, skillsBy);
  assert.deepStrictEqual(st.runesByChar, {});
}
console.log("PASS: anti-cheat limpa runas inválidas");

// 6) Servidor: sanitizeIncomingSave aplica a limpeza e mantém slots ainda bloqueados
{
  process.env.TOKEN_SECRET = process.env.TOKEN_SECRET || "teste-runas";
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const AC = require(path.join(ROOT, "backend/src/anticheat/index.js"));
    const incoming = {
      saintId: "pegasus", level: 10, xp: 0, gold: 0,
      runesByChar: { pegasus: [{ runeId: "rune_comet", skillId: pegSkills[1] }, { runeId: "rune_falsa", skillId: pegSkills[2] }] }
    };
    const out = AC.sanitizeIncomingSave(incoming, null, { accountName: "teste" });
    const sd = out.save;
    assert.ok(sd.runesByChar && Array.isArray(sd.runesByChar.pegasus), "runas preservadas no save do servidor");
    assert.deepStrictEqual(sd.runesByChar.pegasus[0], { runeId: "rune_comet", skillId: pegSkills[1] }, "slot bloqueado guarda a escolha");
    assert.strictEqual(sd.runesByChar.pegasus[1], null, "runa falsa removida");
  } finally {
    console.warn = origWarn;
  }
}
console.log("PASS: servidor limpa runas no save e mantém a escolha guardada");

// 7) Despertar guarda as runas
{
  const src = fs.readFileSync(path.join(ROOT, "web-export/js/awakeningSystem.js"), "utf8");
  assert.ok(/next\.runesByChar = keep\.runesByChar/.test(src), "Despertar copia runesByChar");
}
console.log("PASS: Despertar mantém a escolha de runas");
