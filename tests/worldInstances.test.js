const assert = require("assert");

const {
  WorldInstances,
  MAX_CHANNELS,
  PVE_CHANNELS,
  PVP_CHANNELS,
  listChannels,
  getChannelDef,
  toChannelId
} = require("../backend/src/world/worldInstances.js");

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed += 1;
}

test("1. Existem exatamente 5 instâncias por mapa: 3 PvE e 2 PvP", () => {
  assert.strictEqual(MAX_CHANNELS, 5);
  assert.deepStrictEqual(PVE_CHANNELS, [1, 2, 3]);
  assert.deepStrictEqual(PVP_CHANNELS, [4, 5]);
  assert.strictEqual(listChannels().length, 5);
  assert.strictEqual(getChannelDef(1).type, "pve");
  assert.strictEqual(getChannelDef(4).type, "pvp");
  assert.strictEqual(getChannelDef(4).pvp, true);
  assert.strictEqual(getChannelDef(3).pvp, false);
});

test("2. Canal inválido cai no canal PvE 1", () => {
  assert.strictEqual(toChannelId(0), 1);
  assert.strictEqual(toChannelId(9), 1);
  assert.strictEqual(toChannelId("abc"), 1);
  assert.strictEqual(toChannelId("4"), 4);
});

test("3. Jogadores do mesmo mapa e canal se enxergam", () => {
  let now = 1000;
  const world = new WorldInstances({ now: () => now, ttlMs: 12000 });
  const a = world.sync({ account: "loplayerofc", name: "Seiya", mapId: "sanctuary_athena", channel: 1, x: 100, y: 200, level: 12, saintId: "pegasus" });
  now += 300;
  const b = world.sync({ account: "marin_fan", name: "Shiryu", mapId: "sanctuary_athena", channel: 1, x: 150, y: 260, level: 9, saintId: "dragon" });

  assert.strictEqual(a.players.length, 0);
  assert.strictEqual(b.players.length, 1);
  assert.strictEqual(b.players[0].account, "loplayerofc");
  assert.strictEqual(b.players[0].name, "Seiya");
  assert.strictEqual(b.players[0].x, 100);
  assert.strictEqual(b.channel.id, 1);
  assert.strictEqual(b.channel.type, "pve");
});

test("4. Instâncias diferentes do mesmo mapa ficam isoladas", () => {
  const world = new WorldInstances();
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 1 });
  const other = world.sync({ account: "b", name: "B", mapId: "sanctuary_athena", channel: 4 });
  assert.strictEqual(other.players.length, 0);

  const pvpPeer = world.sync({ account: "c", name: "C", mapId: "sanctuary_athena", channel: 4 });
  assert.strictEqual(pvpPeer.players.length, 1);
  assert.strictEqual(pvpPeer.players[0].channelType, "pvp");
});

test("5. Mapas diferentes ficam isolados mesmo no mesmo canal", () => {
  const world = new WorldInstances();
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 2 });
  const forest = world.sync({ account: "b", name: "B", mapId: "death_forest", channel: 2 });
  assert.strictEqual(forest.players.length, 0);
});

test("6. Presenças expiradas são removidas automaticamente", () => {
  let now = 0;
  const world = new WorldInstances({ now: () => now, ttlMs: 5000 });
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 1 });
  now += 6000;
  const fresh = world.sync({ account: "b", name: "B", mapId: "sanctuary_athena", channel: 1 });
  assert.strictEqual(fresh.players.length, 0);
  assert.strictEqual(fresh.channels[0].players, 1);
  assert.strictEqual(world.players.size, 1);
});

test("7. Resumo de população por instância (3 PvE + 2 PvP)", () => {
  const world = new WorldInstances();
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 1 });
  world.sync({ account: "b", name: "B", mapId: "sanctuary_athena", channel: 1 });
  world.sync({ account: "c", name: "C", mapId: "sanctuary_athena", channel: 4 });
  const summary = world.summary("sanctuary_athena");
  assert.strictEqual(summary.length, 5);
  assert.deepStrictEqual(summary.map((c) => c.players), [2, 0, 0, 1, 0]);
  assert.deepStrictEqual(summary.map((c) => c.type), ["pve", "pve", "pve", "pvp", "pvp"]);
  assert.strictEqual(world.countFor("sanctuary_athena", 1), 2);
});

test("8. Canal PvE mais vazio é escolhido para entrada automática", () => {
  const world = new WorldInstances();
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 1 });
  world.sync({ account: "b", name: "B", mapId: "sanctuary_athena", channel: 1 });
  world.sync({ account: "c", name: "C", mapId: "sanctuary_athena", channel: 2 });
  const best = world.leastCrowded("sanctuary_athena", "pve");
  assert.strictEqual(best.channel, 3);
  assert.strictEqual(best.players, 0);
});

test("9. Dados do cliente são saneados (texto, coordenadas e nível)", () => {
  const world = new WorldInstances();
  const res = world.sync({
    account: "  Invocador\u0000  ",
    name: "<Seiya>\n\tPégaso",
    mapId: "sanctuary_athena",
    channel: 99,
    x: -500,
    y: "abc",
    level: 99999,
    stars: 0,
    dir: 7,
    hp: -3,
    maxHp: 0
  });
  assert.strictEqual(res.self.account, "Invocador");
  assert.strictEqual(res.self.name, "<Seiya> Pégaso");
  assert.strictEqual(res.self.channel, 1);
  assert.strictEqual(res.self.x, 0);
  assert.strictEqual(res.self.y, 0);
  assert.strictEqual(res.self.level, 9999);
  assert.strictEqual(res.self.stars, 1);
  assert.strictEqual(res.self.dir, 3);
  assert.strictEqual(res.self.hp, 0);
  assert.strictEqual(res.self.maxHp, 1);
});

test("10. Saída do jogador remove a presença da instância", () => {
  const world = new WorldInstances();
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 3 });
  assert.strictEqual(world.countFor("sanctuary_athena", 3), 1);
  assert.strictEqual(world.remove("a", "A"), true);
  assert.strictEqual(world.countFor("sanctuary_athena", 3), 0);
  assert.strictEqual(world.remove("a", "A"), false);
});

test("11. Atualizações do mesmo jogador não duplicam presença", () => {
  let now = 0;
  const world = new WorldInstances({ now: () => now, ttlMs: 5000 });
  world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 1, x: 10, y: 10 });
  now += 250;
  const res = world.sync({ account: "a", name: "A", mapId: "sanctuary_athena", channel: 1, x: 40, y: 55, moving: true });
  assert.strictEqual(world.players.size, 1);
  assert.strictEqual(res.self.x, 40);
  assert.strictEqual(res.self.y, 55);
  assert.strictEqual(res.self.moving, true);
});

test("12. Trocar de personagem na mesma conta não cria fantasma na instância", () => {
  const world = new WorldInstances();
  world.sync({ account: "invocador", name: "Seiya", mapId: "sanctuary_athena", channel: 1 });
  const res = world.sync({ account: "invocador", name: "Shiryu", mapId: "sanctuary_athena", channel: 1 });
  assert.strictEqual(world.players.size, 1);
  assert.strictEqual(res.self.name, "Shiryu");
  assert.strictEqual(res.players.length, 0);
  assert.strictEqual(world.remove("invocador"), true);
  assert.strictEqual(world.players.size, 0);
});

test("13. Derrota não é contada repetidamente; alvo pode voltar após respawn", () => {
  let now = 1000;
  const world = new WorldInstances({ now: () => now, ttlMs: 5000 });
  const a = { account: "a", channel: 4, mapId: "sanctuary_athena", x: 100, y: 100, hp: 100, maxHp: 100 };
  const b = { ...a, account: "b" };
  world.sync(a); world.sync(b);
  assert.strictEqual(world.attackPeer({ attackerAccount: "a", targetKey: "b", rawDamage: 100 }).pvpKills, 1);
  now += 300;
  assert.strictEqual(world.attackPeer({ attackerAccount: "a", targetKey: "b", rawDamage: 100 }).ok, false);
  assert.strictEqual(world.players.get("a").pvpKills, 1);
  now += 1200;
  world.sync(b);
  assert.strictEqual(world.attackPeer({ attackerAccount: "a", targetKey: "b", rawDamage: 10 }).ok, true);
});

test("14. Saída e expiração removem hits pendentes", () => {
  let now = 1000;
  const world = new WorldInstances({ now: () => now, ttlMs: 5000 });
  const a = { account: "a", channel: 4, x: 100, y: 100, hp: 100 };
  const b = { ...a, account: "b" };
  world.sync(a); world.sync(b);
  world.attackPeer({ attackerAccount: "a", targetKey: "b", rawDamage: 10 });
  assert.ok(world.pendingHits.has("b"));
  world.remove("b");
  assert.ok(!world.pendingHits.has("b"));
  world.sync(b); now += 300;
  world.attackPeer({ attackerAccount: "a", targetKey: "b", rawDamage: 10 });
  assert.ok(world.pendingHits.has("b"));
  now += 6000; world.prune(true);
  assert.ok(!world.pendingHits.has("b"));
});

console.log(`\n${passed} testes de instâncias aprovados.`);
