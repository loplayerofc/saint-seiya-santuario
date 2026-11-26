"use strict";
/**
 * Anti-trapaça etapa 3c: abates PvP só pontuam no ranking quando não parecem
 * farm de conta alternativa (backend/src/anticheat/pvpGuard.js).
 */
const assert = require("assert");
const path = require("path");
const { createPvpKillGuard } = require(path.join(__dirname, "..", "backend", "src", "anticheat", "pvpGuard.js"));

let passed = 0;
function test(name, fn) {
  fn();
  console.log(`PASS: ${++passed}. ${name}`);
}

const base = { attackerLevel: 120, victimLevel: 110, attackerIp: "1.1.1.1", victimIp: "2.2.2.2" };

test("abate legítimo entre jogadores diferentes conta", () => {
  const g = createPvpKillGuard();
  assert.deepStrictEqual(g.check({ ...base, attacker: "ana", victim: "bia", now: 0 }), { counted: true });
});

test("mesma conta ou mesma rede não conta", () => {
  const g = createPvpKillGuard();
  assert.strictEqual(g.check({ ...base, attacker: "ana", victim: "ANA", now: 0 }).reason, "mesma conta");
  assert.strictEqual(g.check({ ...base, attacker: "ana", victim: "alt", victimIp: "1.1.1.1", now: 0 }).reason, "mesma rede");
});

test("vítima muito mais fraca não conta (mas nível próximo conta)", () => {
  const g = createPvpKillGuard();
  assert.strictEqual(g.check({ ...base, attacker: "ana", victim: "novato", victimLevel: 30, now: 0 }).reason, "vítima muito mais fraca");
  // nível baixo dos dois lados: diferença pequena em níveis absolutos ainda conta
  assert.strictEqual(g.check({ ...base, attacker: "ana", victim: "bia", attackerLevel: 20, victimLevel: 8, now: 0 }).counted, true);
});

test("mesmo par só pontua 1 vez a cada 30 min", () => {
  const g = createPvpKillGuard();
  const k = (now) => g.check({ ...base, attacker: "ana", victim: "bia", now });
  assert.strictEqual(k(0).counted, true);
  assert.strictEqual(k(60 * 1000).reason, "mesma vítima recente");
  assert.strictEqual(k(29 * 60 * 1000).counted, false);
  assert.strictEqual(k(30 * 60 * 1000 + 1).counted, true);
});

test("mesma vítima rende no máximo 3 pontos por janela (vários atacantes)", () => {
  const g = createPvpKillGuard();
  const ips = ["3.3.3.3", "4.4.4.4", "5.5.5.5", "6.6.6.6"];
  const res = ["a1", "a2", "a3", "a4"].map((attacker, i) => g.check({ ...base, attacker, attackerIp: ips[i], victim: "bia", now: i * 1000 }));
  assert.deepStrictEqual(res.map((r) => r.counted), [true, true, true, false]);
  assert.strictEqual(res[3].reason, "vítima abatida demais");
});

test("farm em massa de alt: 200 abates em 1 h rendem no máximo 2 pontos", () => {
  const g = createPvpKillGuard();
  let pts = 0;
  for (let i = 0; i < 200; i++) if (g.check({ ...base, attacker: "farmer", victim: "alt", victimIp: "9.9.9.9", now: i * 18000 }).counted) pts++;
  assert.ok(pts <= 2, `pontos: ${pts}`);
});

test("rota /api/world/attack usa a guarda e a rede da vítima", () => {
  const fs = require("fs");
  const src = fs.readFileSync(path.join(__dirname, "..", "backend", "src", "routes", "world.js"), "utf8");
  assert.ok(/PVP_GUARD\.check\(/.test(src));
  assert.ok(/verdict\.counted && entry && entry\.saveData/.test(src), "só soma no save quando conta");
  assert.ok(/lastIpByAccount\.set\(/.test(src), "registra a rede de quem sincroniza");
});

console.log(`\n${passed} testes da guarda de PvP aprovados.`);
