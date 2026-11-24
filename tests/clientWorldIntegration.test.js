"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const CM = require("../web-export/js/combatManager.js");
const read = (name) => fs.readFileSync(path.join(__dirname, "../web-export/js", name), "utf8");
const store = { getItem: () => null, setItem() {} };
const makeElement = () => ({ dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, addEventListener(type, fn) { this[type] = fn; } });
const root = makeElement(), entries = makeElement();
const document = { getElementById(id) { return id === "battle-list-window" ? root : id === "battle-list-entries" ? entries : null; }, querySelectorAll: () => [], addEventListener() {} };
let selectedMonster = null, selectedPeer = null, interactedNpc = null;
const monster = { id: 'mob"1', name: "Treino", x: 10, y: 10, hp: 100, maxHp: 100, state: "patrol" };
const npc = { id: "npc-1", name: "NPC", x: 20, y: 10 };
const peer = { key: "account-1", name: "Jogador", x: 25, y: 10, hp: 100, maxHp: 100, channelType: "pvp" };
const engine = {
  getPlayerRuntime: () => ({ x: 0, y: 0 }), getMonsters: () => [monster], getCurrentMap: () => ({ npcs: [npc] }),
  getSelectedMonster: () => selectedMonster ? monster : null, selectMonster: (id) => { selectedMonster = id; },
  getPeerPlayers: () => [peer], getSelectedPeerKey: () => selectedPeer, selectPeer: (key) => { selectedPeer = key; },
  walkOrInteractNpc: (n) => { interactedNpc = n; }
};
const window = { GameEngine: engine, CombatManager: CM, addEventListener() {}, innerWidth: 1200, innerHeight: 800 };
vm.runInNewContext(read("battleListUI.js"), { window, document, localStorage: store, console });
window.BattleListUI.init({ level: 1 });
assert.strictEqual(typeof entries.click, "function", "clique deve ser ligado ao container real");
assert.ok(entries.innerHTML.includes('data-bl-id="mob&quot;1"'), "ID de atributo deve ser escapado");
function click(kind, id) { entries.click({ target: { closest: () => ({ dataset: { blId: id, blKind: kind } }) } }); }
click("monster", monster.id); assert.strictEqual(selectedMonster, monster.id);
click("monster", monster.id); assert.strictEqual(selectedMonster, null);
click("player", peer.key); assert.strictEqual(selectedPeer, peer.key);
click("npc", npc.id); assert.strictEqual(interactedNpc, npc);
const row = CM.getBattleListEntries({ player: { x: 0, y: 0 }, peers: [peer], filters: { monsters: false, players: true }, selectedPeerKey: peer.key })[0];
assert.strictEqual(row.id, peer.key); assert.strictEqual(row.isTarget, true);

(async () => {
  let sent;
  const doc = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {} };
  const player = { x: 100, y: 100, hp: 100, maxHp: 100, vx: 0, vy: 0, moving: true };
  const win = { addEventListener() {}, GameEngine: { getPlayerRuntime: () => player, getCurrentMap: () => ({ id: "sanctuary_athena" }), setPeerPlayers() {} }, NetworkSync: {
    getAuthState: () => ({ username: "tester" }), checkBackendHealth() {},
    syncWorld: async (payload) => { sent = payload; return { self: {}, players: [] }; }
  } };
  vm.runInNewContext(read("worldSync.js"), { window: win, document: doc, localStorage: store, sessionStorage: store, setInterval: () => 1, clearInterval() {}, console, Date });
  win.WorldSync.init({ playerName: "Teste" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(sent.moving, true, "movimento real deve ser enviado mesmo com velocidades zero");
  console.log("PASS: Battle List seleciona monstro, NPC e chave de jogador; movimento é sincronizado.");
})().catch((err) => { console.error(err); process.exitCode = 1; });
