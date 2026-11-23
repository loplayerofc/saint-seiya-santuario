const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "web-export", "js", "keybinds.js"), "utf8");

function createStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

function loadModule(storage = createStorage()) {
  const sandbox = { window: {}, console };
  sandbox.localStorage = storage;
  sandbox.window.localStorage = storage;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox);
  return { keybinds: sandbox.window.SkillKeybinds, storage };
}

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed += 1;
}

test("1. Atalhos padrão numeram 1–9, 0, - e = (12 slots)", () => {
  const { keybinds } = loadModule();
  const labels = keybinds.getSnapshot().map((k) => k.label);
  assert.deepStrictEqual(Array.from(labels), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="]);
  assert.strictEqual(keybinds.getSlotCount(), 12);
});

test("2. A numeração exibida corresponde à tecla real de disparo", () => {
  const { keybinds } = loadModule();
  for (let slot = 0; slot < 12; slot++) {
    const code = keybinds.getCode(slot);
    const evt = { code, key: keybinds.getLabel(slot) };
    assert.strictEqual(keybinds.resolve(evt), slot, `slot ${slot} (${code}) deveria resolver`);
  }
  // Tecla não mapeada não dispara nada.
  assert.strictEqual(keybinds.resolve({ code: "KeyQ", key: "q" }), -1);
});

test("3. resolve() ignora combinações com Alt/Ctrl/Meta", () => {
  const { keybinds } = loadModule();
  assert.strictEqual(keybinds.resolve({ code: "Digit1", key: "1", altKey: true }), -1);
  assert.strictEqual(keybinds.resolve({ code: "Digit1", key: "1", ctrlKey: true }), -1);
  assert.strictEqual(keybinds.resolve({ code: "Digit1", key: "1", metaKey: true }), -1);
  assert.strictEqual(keybinds.resolve({ code: "Digit1", key: "1" }), 0);
});

test("4. Atribuir uma tecla troca automaticamente com o slot que já a usava", () => {
  const { keybinds } = loadModule();
  const res = keybinds.setCode(4, "Digit1"); // habilidade 5 passa a usar "1"
  assert.strictEqual(res.ok, true);
  assert.strictEqual(keybinds.getLabel(4), "1");
  assert.strictEqual(keybinds.getLabel(0), "5"); // slot 1 herdou a tecla antiga do slot 5
  assert.strictEqual(keybinds.indexOfCode("Digit1"), 4);
  assert.strictEqual(keybinds.indexOfCode("Digit5"), 0);
});

test("5. Atalhos personalizados são persistidos e recarregados", () => {
  const storage = createStorage();
  const first = loadModule(storage);
  first.keybinds.setCode(0, "KeyQ");
  first.keybinds.setCode(1, "F1");
  const second = loadModule(storage);
  assert.strictEqual(second.keybinds.getLabel(0), "Q");
  assert.strictEqual(second.keybinds.getLabel(1), "F1");
  assert.strictEqual(second.keybinds.resolve({ code: "KeyQ", key: "q" }), 0);
  assert.strictEqual(second.keybinds.resolve({ code: "F1", key: "F1" }), 1);
});

test("6. Restaurar padrão devolve a numeração original", () => {
  const { keybinds } = loadModule();
  keybinds.setCode(3, "KeyZ");
  assert.strictEqual(keybinds.getLabel(3), "Z");
  keybinds.resetKeys();
  assert.strictEqual(keybinds.getLabel(3), "4");
  keybinds.setCode(9, "KeyX");
  keybinds.resetSlot(9);
  assert.strictEqual(keybinds.getLabel(9), "0");
});

test("7. Leitura de teclas para o editor ignora Tab e modificadores puros", () => {
  const { keybinds } = loadModule();
  assert.strictEqual(keybinds.codeFromEvent({ code: "Tab", key: "Tab" }), "");
  assert.strictEqual(keybinds.codeFromEvent({ code: "ShiftLeft", key: "Shift" }), "");
  assert.strictEqual(keybinds.codeFromEvent({ code: "KeyR", key: "r" }), "KeyR");
  assert.strictEqual(keybinds.codeFromEvent({ key: "7" }), "Digit7");
});

test("8. onChange é notificado em alterações de atalho", () => {
  const { keybinds } = loadModule();
  const events = [];
  const off = keybinds.onChange((payload) => events.push(payload.reason));
  keybinds.setCode(0, "KeyT");
  keybinds.resetKeys();
  off();
  keybinds.setCode(1, "KeyY");
  assert.deepStrictEqual(Array.from(events), ["set", "reset"]);
});

console.log(`\n${passed} testes de atalhos aprovados.`);
