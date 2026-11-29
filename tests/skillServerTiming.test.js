/**
 * O servidor (/api/combat/skill) precisa aceitar o ritmo mais rápido que um
 * jogador honesto consegue no cliente (buffs no máximo) e continuar barrando
 * disparos acima disso. Antes ele usava os cooldowns antigos de
 * characters.json (1,8 s × 0,85 = 1,53 s) e devolvia 429 a cada skill rápida
 * (intervalo 1,5 s, ou 0,6 s com buffs).
 */
const assert = require("assert");
const SkS = require("../web-export/js/skillSystem.js");
const skillsData = require("../web-export/data/skills.json");
const charsData = require("../web-export/data/characters.json");
const { getSkillServerWindow } = require("../backend/src/skillTiming.js");

SkS.init(skillsData);

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed++;
}

const seiya = charsData.characters.find((c) => c.id === "pegasus");
// Buff máximo legítimo: Sétimo Sentido + Cosmo Ardente (0,8 × 0,8) e vel. de ataque alta.
const MAX_BUFF = { cdMult: 0.64, atkSpeedMult: 4 };

test("1. cada slot: intervalo mínimo do cliente (buff máximo) ≥ janela do servidor", () => {
  for (let slot = 0; slot < 6; slot++) {
    const client = SkS.getSkillTiming(slot, seiya.skills[slot], MAX_BUFF);
    const server = getSkillServerWindow(skillsData, slot, seiya.skills[slot]);
    assert.ok(client.cooldown * 1000 >= server.slotMs,
      `slot ${slot} (${client.type}): cliente ${client.cooldown}s < servidor ${server.slotMs}ms`);
  }
});

test("2. ritmo base (sem buff) também cabe com folga", () => {
  for (let slot = 0; slot < 6; slot++) {
    const client = SkS.getSkillTiming(slot, seiya.skills[slot], null);
    const server = getSkillServerWindow(skillsData, slot, seiya.skills[slot]);
    assert.ok(client.cooldown * 1000 > server.slotMs);
  }
});

test("3. fast tem grupo próprio; burst/especial/ultimate compartilham a exaustão heavy", () => {
  const fast = getSkillServerWindow(skillsData, 0, seiya.skills[0]);
  assert.strictEqual(fast.type, "fast");
  assert.strictEqual(fast.groupMs, 0);
  for (const slot of [1, 2, 3, 4, 5]) {
    const w = getSkillServerWindow(skillsData, slot, seiya.skills[slot]);
    assert.strictEqual(w.groupId, "heavy");
    const exhaust = skillsData.timing[w.type].exhaust;
    assert.ok(w.groupMs > 0 && w.groupMs <= exhaust * 1000, `exaustão ${w.type}`);
  }
});

test("4. continua barrando cliente adulterado (fast < 0,29 s, burst < 3,4 s)", () => {
  const fast = getSkillServerWindow(skillsData, 0, seiya.skills[0]);
  const burst = getSkillServerWindow(skillsData, 1, seiya.skills[1]);
  const ult = getSkillServerWindow(skillsData, 5, seiya.skills[5]);
  // Combate v4: piso da magia rápida 0,35 s × folga 0,85 ≈ 0,30 s
  assert.ok(fast.slotMs >= 290, `fast ${fast.slotMs}`);
  assert.ok(burst.slotMs >= 3400, `burst ${burst.slotMs}`);
  assert.ok(ult.slotMs >= 30000, `ultimate ${ult.slotMs}`);
});

test("5. config sem bloco timing cai no comportamento legado", () => {
  const legacy = { groups: { attack: { cooldownSec: 2 } }, slotDefaults: [{ group: "attack" }] };
  const w = getSkillServerWindow(legacy, 0, { cooldown: 1.8 });
  assert.strictEqual(w.type, "legacy");
  assert.strictEqual(w.groupId, "attack");
  assert.strictEqual(w.slotMs, Math.round(1800 * 0.85));
  assert.strictEqual(w.groupMs, Math.round(2000 * 0.85));
});

console.log(`\n${passed} testes do ritmo de skills no servidor aprovados.`);
