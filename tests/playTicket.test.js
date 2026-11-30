"use strict";
// Ingresso de uso único (/api/auth/play-ticket → /play?ticket=...): abre o jogo
// sem cookie e sem formulário (prévia embutida/iframe que descarta o cookie
// na navegação causava laço portal ↔ /play).
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "play-ticket-"));
process.env.DATA_DIR = path.relative(path.join(ROOT, "backend"), tmp);
process.env.DATABASE_URL = "";
fs.writeFileSync(path.join(tmp, "db.json"), JSON.stringify({ users: {}, saves: {}, chat: [] }));

const { createServer } = require(path.join(ROOT, "backend", "src", "app.js"));
const auth = require(path.join(ROOT, "backend", "src", "auth.js"));
const { db } = require(path.join(ROOT, "backend", "src", "storage.js"));

function request(port, method, p, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers }, (res) => {
      let data = "";
      res.on("data", (c) => { data += c; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

(async () => {
  // Unidade: uso único, validade e conta apagada
  db.users.ana = { email: "", passwordHash: auth.hashPassword("senha123"), createdAt: Date.now() };
  const t1 = auth.issuePlayTicket("ana", 1000);
  assert.strictEqual(auth.consumePlayTicket(t1, 1001), "ana");
  assert.strictEqual(auth.consumePlayTicket(t1, 1002), null, "ingresso só vale uma vez");
  const t2 = auth.issuePlayTicket("ana", 1000);
  assert.strictEqual(auth.consumePlayTicket(t2, 1000 + auth.PLAY_TICKET_TTL_MS + 1), null, "ingresso vencido");
  const t3 = auth.issuePlayTicket("ana");
  assert.ok(t3.length >= 30 && !t3.includes(".") && !t3.includes(auth.signToken("ana").slice(0, 20)), "não é o token da sessão");
  assert.strictEqual(auth.consumePlayTicket("x".repeat(200)), null);

  // Integração: rota + /play
  const server = createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  try {
    const noAuth = await request(port, "POST", "/api/auth/play-ticket");
    assert.strictEqual(noAuth.status, 401, "sem sessão não ganha ingresso");

    const token = auth.signToken("ana");
    const got = await request(port, "POST", "/api/auth/play-ticket", { headers: { Authorization: "Bearer " + token } });
    assert.strictEqual(got.status, 200);
    const ticket = JSON.parse(got.body).ticket;
    assert.ok(ticket);

    const open = await request(port, "GET", "/play?ticket=" + encodeURIComponent(ticket));
    assert.strictEqual(open.status, 200, "ingresso abre o jogo sem cookie");
    assert.match(open.body, /js\/authGate\.js/);

    const again = await request(port, "GET", "/play?ticket=" + encodeURIComponent(ticket));
    assert.strictEqual(again.status, 302, "ingresso usado volta para o portão");
    assert.strictEqual(again.headers.location, "/?entrar=1");

    // Proxy de prévia que descarta Authorization e Cookie: o cabeçalho próprio basta
    const viaOwn = await request(port, "POST", "/api/auth/play-ticket", { headers: { "X-Session-Token": token } });
    assert.strictEqual(viaOwn.status, 200, "X-Session-Token autentica sem Authorization");
    const refresh = await request(port, "POST", "/api/auth/refresh", { headers: { "X-Session-Token": token, "Content-Type": "application/json" }, body: "{}" });
    assert.strictEqual(refresh.status, 200, "renovação aceita o cabeçalho próprio");
    const badOwn = await request(port, "POST", "/api/auth/play-ticket", { headers: { "X-Session-Token": "falso.token" } });
    assert.strictEqual(badOwn.status, 401);

    const bogus = await request(port, "GET", "/play?ticket=inventado");
    assert.strictEqual(bogus.status, 302);

    const plain = await request(port, "GET", "/play");
    assert.strictEqual(plain.status, 302, "portão continua valendo sem ingresso");
  } finally {
    server.close();
  }

  // Cliente: portal usa o ingresso primeiro e o jogo tira o ingresso da URL
  const portal = fs.readFileSync(path.join(ROOT, "web-export", "portal.html"), "utf8");
  assert.ok(portal.indexOf("/auth/play-ticket") > -1 && portal.indexOf("/auth/play-ticket") < portal.indexOf('form.method = "post"'), "ingresso antes do POST");
  assert.match(portal, /ss_play_hops/, "trava contra laço portal ↔ jogo");
  assert.match(portal, /a\[href="\/play"\]/, "links Jogar usam o ingresso");
  const gate = fs.readFileSync(path.join(ROOT, "web-export", "js", "authGate.js"), "utf8");
  assert.match(gate, /params\.delete\("ticket"\)/);
  assert.match(gate, /history\.replaceState/);
  const net = fs.readFileSync(path.join(ROOT, "web-export", "js", "network.js"), "utf8");
  assert.match(net, /headers\["X-Session-Token"\] = token/, "cliente envia o cabeçalho próprio");
  assert.match(fs.readFileSync(path.join(ROOT, "backend", "src", "http.js"), "utf8"), /X-Session-Token/, "CORS libera o cabeçalho");

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("playTicket OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
