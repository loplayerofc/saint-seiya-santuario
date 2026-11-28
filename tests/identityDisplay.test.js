/**
 * Identidade exibida: só o nome da conta e o nome do personagem, sem "@" nem "✦",
 * com as estrelas do Cavaleiro acima da placa no mapa.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "web-export");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const files = {
  "js/engine.js": read("js/engine.js"),
  "js/ui.js": read("js/ui.js"),
  "js/battleListUI.js": read("js/battleListUI.js"),
  "js/network.js": read("js/network.js"),
  "js/worldSync.js": read("js/worldSync.js"),
  "portal.html": read("portal.html"),
  "index.html": read("index.html")
};

let passed = 0;
function test(name, fn) { fn(); console.log("PASS:", name); passed++; }

test("1. nenhuma tela prefixa a conta com @ ou ✦", () => {
  for (const [name, src] of Object.entries(files)) {
    assert.ok(!/@\$\{\s*(escapeHtml\()?[\w.]*account/i.test(src), `${name}: conta exibida com "@"`);
    assert.ok(!src.includes("✦ @"), `${name}: ainda tem "✦ @"`);
  }
});

test("2. placa no mapa: estrelas acima da conta, conta acima do nome (você e outros jogadores)", () => {
  const eng = files["js/engine.js"];
  const self = eng.slice(eng.indexOf("const accountLabel = getInvokerLabel(state);"));
  assert.ok(self.indexOf("drawStarRow(state.stars") > -1, "estrelas do jogador");
  assert.ok(self.indexOf("drawStarRow(state.stars") < self.indexOf("drawWorldLabel(accountLabel"), "estrelas antes da conta");
  const peerAt = eng.indexOf("drawStarRow(peer.stars");
  assert.ok(peerAt > -1, "estrelas dos outros jogadores");
  assert.ok(peerAt < eng.indexOf("drawWorldLabel(String(peer.account)"), "estrelas antes da conta (peer)");
  assert.ok(/return account;\s*\n\s*\}/.test(eng), "getInvokerLabel devolve só o nome da conta");
});

test("3. Configurações: nome do personagem é só leitura", () => {
  assert.ok(!/<input id="setting-character-name"/.test(files["index.html"]), "campo editável ainda existe");
  assert.ok(/id="setting-character-name"/.test(files["index.html"]));
});

console.log(`\n${passed} testes de identidade exibida aprovados.`);
