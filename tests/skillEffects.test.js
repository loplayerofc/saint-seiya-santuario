"use strict";
// Sistema de efeitos de skill (web-export/js/skillEffects.js)
const assert = require("assert");
const path = require("path");
const SE = require(path.join(__dirname, "../web-export/js/skillEffects.js"));

// 1) Normalização: padrões, limites e tipos desconhecidos ignorados
{
  const l = SE.list({ effects: [{ type: "stun" }, { type: "weaken", pct: 0.9 }, { type: "voar" }, { type: "mark", stacks: 9, max: 9 }] });
  assert.deepStrictEqual(l.map((e) => e.type), ["stun", "weaken", "mark"]);
  assert.strictEqual(l[0].duration, SE.DEFAULTS.stun.duration);
  assert.strictEqual(l[1].pct, 0.4, "enfraquecer limitado a 40%");
  assert.strictEqual(l[2].stacks, 3);
  assert.strictEqual(l[2].max, 5);
  assert.deepStrictEqual(SE.list({}), []);
  assert.deepStrictEqual(SE.validate({ effects: [{ type: "stun", duration: 5 }, { type: "x" }, { type: "dash", px: 80, foo: 1 }] }), [
    "stun.duration=5 fora de 0.2..2", "efeito desconhecido: x", 'dash: campo desconhecido "foo"'
  ]);
  assert.strictEqual(SE.describeAll({ effects: [{ type: "stun", duration: 0.8 }, { type: "dash", px: 96 }] }), "Atordoa 0,8s • Avanço de 96 px");
}
console.log("PASS: efeitos normalizados com limites e descrição em português");

// 2) Atordoar: comum x chefe, imunidade depois (sem travar para sempre)
{
  const fx = SE.list({ effects: [{ type: "stun", duration: 1 }] });
  const mob = {};
  assert.strictEqual(SE.applyOnHit(mob, fx)[0].text, "ATORDOADO!");
  assert.strictEqual(mob.stunTimer, 1);
  assert.strictEqual(SE.tickMonster(mob, 0.5), true);
  assert.strictEqual(SE.tickMonster(mob, 0.6), true, "último quadro ainda conta");
  assert.strictEqual(mob.stunTimer, 0);
  assert.strictEqual(mob.stunImmune, SE.STUN_IMMUNE_SEC);
  SE.applyOnHit(mob, fx);
  assert.strictEqual(mob.stunTimer, 0, "imune logo depois");
  SE.tickMonster(mob, SE.STUN_IMMUNE_SEC + 0.01);
  SE.applyOnHit(mob, fx);
  assert.strictEqual(mob.stunTimer, 1);
  const boss = { isBoss: true };
  SE.applyOnHit(boss, fx);
  assert.ok(Math.abs(boss.stunTimer - 0.35) < 1e-9, "chefe: 35% da duração");
  const mini = { isMiniBoss: true };
  SE.applyOnHit(mini, fx);
  assert.ok(Math.abs(mini.stunTimer - 0.6) < 1e-9);
  // atordoar a cada 1 s por 30 s: no máximo ~30% do tempo parado
  const m = {};
  let stunned = 0;
  for (let i = 0; i < 600; i++) {
    if (i % 20 === 0) SE.applyOnHit(m, fx);
    if (SE.tickMonster(m, 0.05)) stunned += 0.05;
  }
  assert.ok(stunned / 30 < 0.32, `tempo atordoado ${(stunned / 30 * 100).toFixed(0)}%`);
}
console.log("PASS: atordoar com redução em chefes e imunidade");

// 3) Enfraquecer: reduz o dano do inimigo e expira
{
  const m = {};
  SE.applyOnHit(m, SE.list({ effects: [{ type: "weaken", pct: 0.25, duration: 2 }] }));
  assert.strictEqual(SE.monsterDamageMult(m), 0.75);
  SE.applyOnHit(m, SE.list({ effects: [{ type: "weaken", pct: 0.1, duration: 4 }] }));
  assert.strictEqual(SE.monsterDamageMult(m), 0.75, "não piora o enfraquecimento ativo");
  assert.strictEqual(m.weakenTimer, 4, "renova a duração");
  SE.tickMonster(m, 4.01);
  assert.strictEqual(SE.monsterDamageMult(m), 1);
}
console.log("PASS: enfraquecer reduz o dano e expira");

// 4) Marcas + finalizador
{
  const mark = SE.list({ effects: [{ type: "mark", stacks: 1, max: 5, duration: 6 }] });
  const fin = SE.list({ effects: [{ type: "consume_marks", perStackPct: 0.15 }] });
  const m = {};
  for (let i = 0; i < 7; i++) SE.applyOnHit(m, mark);
  assert.strictEqual(m.markStacks, 5, "máximo de 5 marcas");
  const r = SE.preHit(m, fin);
  assert.strictEqual(r.consumed, 5);
  assert.ok(Math.abs(r.mult - 1.75) < 1e-9);
  assert.strictEqual(m.markStacks, 0);
  assert.deepStrictEqual(SE.preHit(m, fin), { mult: 1, consumed: 0 }, "sem marcas = dano normal");
  SE.applyOnHit(m, mark);
  SE.tickMonster(m, 6.01);
  assert.strictEqual(m.markStacks, 0, "marcas expiram");
  SE.applyOnHit(m, mark);
  SE.clearMonster(m);
  assert.strictEqual(m.markStacks, 0);
}
console.log("PASS: marcas acumulam até 5 e o finalizador consome");

// 5) No Cavaleiro: escudo, super armadura, cura, cosmo e buffs temporários
{
  const p = { hp: 50, maxHp: 200, cosmo: 10, maxCosmo: 100, shieldTimer: 0, shieldMitigation: 0.45 };
  const texts = SE.applyOnCast(p, SE.list({ effects: [
    { type: "shield", pct: 0.3, duration: 3 }, { type: "heal", pct: 0.1 }, { type: "cosmo_restore", pct: 0.2 },
    { type: "atk_speed", pct: 0.25, duration: 5 }, { type: "crit_window", pct: 0.2, duration: 2 }
  ] }), { maxHp: 200, maxCosmo: 100 });
  assert.strictEqual(texts.length, 5);
  assert.strictEqual(p.shieldMitigation, 0.3);
  assert.strictEqual(p.shieldTimer, 3);
  assert.strictEqual(p.shieldFx, "crystal");
  assert.strictEqual(p.hp, 70);
  assert.strictEqual(p.cosmo, 30);
  assert.deepStrictEqual(SE.statMods(p), { atkSpeedPct: 0.25, critPct: 0.2 });
  const sigOn = SE.signature(p);
  SE.tickPlayer(p, 2.5);
  assert.deepStrictEqual(SE.statMods(p), { atkSpeedPct: 0.25, critPct: 0 });
  assert.notStrictEqual(SE.signature(p), sigOn, "assinatura muda: cache de atributos recalcula");
  SE.tickPlayer(p, 3);
  assert.deepStrictEqual(SE.statMods(p), { atkSpeedPct: 0, critPct: 0 });
  SE.applyOnCast(p, SE.list({ effects: [{ type: "super_armor", pct: 0.2, duration: 2 }] }), {});
  assert.strictEqual(p.shieldMitigation, 0.3, "não reduz um escudo mais forte ativo");
  assert.strictEqual(p.shieldFx, "gold_halo");
  const q = { hp: 199, maxHp: 200 };
  SE.applyOnCast(q, SE.list({ effects: [{ type: "heal", pct: 0.2 }] }), { maxHp: 200 });
  assert.strictEqual(q.hp, 200, "cura não passa do máximo");
}
console.log("PASS: escudo, cura, cosmo e buffs temporários no Cavaleiro");

// 6) Avanço e golpes múltiplos
{
  const dash = SE.list({ effects: [{ type: "dash", px: 100 }] });
  assert.deepStrictEqual(SE.dashVector(0, 0, 300, 0, dash), { dx: 100, dy: 0 });
  const near = SE.dashVector(0, 0, 80, 0, dash);
  assert.ok(Math.abs(near.dx - 24) < 1e-9, "para antes do alvo");
  assert.strictEqual(SE.dashVector(0, 0, 50, 0, dash), null, "já colado: não avança");
  assert.strictEqual(SE.dashVector(0, 0, 300, 0, []), null);
  assert.strictEqual(SE.multiHitCount(SE.list({ effects: [{ type: "multi_hit", count: 3 }] })), 3);
  assert.deepStrictEqual(SE.splitDamage(100, 3), [34, 33, 33]);
  assert.strictEqual(SE.splitDamage(7, 3).reduce((a, b) => a + b, 0), 7, "mesmo dano total");
}
console.log("PASS: avanço respeita a distância do alvo; golpes múltiplos mantêm o total");
