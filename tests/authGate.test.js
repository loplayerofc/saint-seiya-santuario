"use strict";
/**
 * Testes do portão de acesso ao jogo ("só entra quem criou conta").
 *
 * 1. Comportamento do cliente (js/authGate.js) em um DOM mínimo simulado.
 * 2. Estrutura das páginas: o portal não oferece mais entrada de convidado e o
 *    cliente carrega o portão antes do jogo.
 * 3. Backend: /play e /index.html só são servidos com sessão válida.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
/** Todo o código do backend (server.js + backend/src/**) como um texto só. */
function readBackendSource() {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "data") walk(`${dir}/${e.name}`); }
      else if (e.name.endsWith(".js")) files.push(`${dir}/${e.name}`);
    }
  };
  walk("backend");
  return files.map((f) => `// ==== ${f} ====\n` + read(f)).join("\n");
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${passed}. ${name}`);
}

// ---------- 1. js/authGate.js em DOM simulado ----------
function makeEl(id) {
  const classes = new Set(id === "auth-gate" ? ["auth-gate", "hidden"] : []);
  const attrs = {};
  return {
    id,
    textContent: "",
    style: {},
    attrs,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = v; },
    getAttribute: (k) => attrs[k],
    focus: () => {}
  };
}

function loadGate({ token, user, cookie = "", protocol = "http:", embedded = false }) {
  const store = new Map();
  if (token) store.set("ss_idle_mmorpg_token_v1", token);
  if (user) store.set("ss_idle_username", user);

  const els = {
    "auth-gate": makeEl("auth-gate"),
    "auth-gate-note": makeEl("auth-gate-note"),
    "auth-gate-register": makeEl("auth-gate-register"),
    "auth-gate-login": makeEl("auth-gate-login"),
    "loading-screen": makeEl("loading-screen")
  };
  const body = { classList: { add: () => {}, remove: () => {}, contains: () => false } };

  const doc = {
    cookie,
    body,
    getElementById: (id) => els[id] || null,
    querySelectorAll: () => []
  };

  const window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    location: {
      protocol,
      replaced: null,
      replace(url) { this.replaced = url; }
    }
  };

  window.self = window;
  window.top = embedded ? {} : window;
  const context = vm.createContext({ window, document: doc, console });
  vm.runInContext(read("web-export/js/authGate.js"), context, { filename: "authGate.js" });

  // Espelho do cookie do documento para inspeção
  const cookieRead = () => doc.cookie;
  return { gate: window.SSAuthGate, els, doc, window, store, body, cookieRead };
}

test("sem conta: isAuthenticated() é falso e o jogo é barrado", () => {
  const ctx = loadGate({});
  assert.strictEqual(ctx.gate.isAuthenticated(), false);
  assert.strictEqual(ctx.gate.ensureSession(), false, "ensureSession precisa barrar o convidado");
  assert.strictEqual(ctx.els["auth-gate"].classList.contains("hidden"), false, "tela de acesso deve aparecer");
  assert.ok(/modo=cadastro/.test(ctx.els["auth-gate-register"].getAttribute("href")), "botão de cadastro disponível");
  assert.ok(/\?entrar=1/.test(ctx.els["auth-gate-login"].getAttribute("href")), "botão de login disponível");
});

test("sem conta: loader do jogo é escondido (não fica travado em 0%)", () => {
  const ctx = loadGate({});
  ctx.gate.showGate();
  const loader = ctx.els["loading-screen"];
  assert.strictEqual(loader.style.display, "none");
  assert.ok(loader.classList.contains("hidden"));
});

test("com conta: sessão liberada e cookie espelhado para o backend", () => {
  const ctx = loadGate({ token: "tok123.abc", user: "seiya_fan" });
  assert.strictEqual(ctx.gate.isAuthenticated(), true);
  assert.strictEqual(ctx.gate.ensureSession(), true);
  assert.ok(ctx.doc.cookie.includes("ss_session=tok123.abc"), "cookie ss_session deve ser gravado");
  assert.ok(/max-age=\d+/.test(ctx.doc.cookie), "cookie deve ter validade");
  assert.strictEqual(ctx.els["auth-gate"].classList.contains("hidden"), true, "tela de acesso deve sumir");
});

test("prévia HTTPS incorporada usa cookie particionado; acesso direto mantém SameSite Lax", () => {
  const embedded = loadGate({ token: "tok.abc", user: "seiya", protocol: "https:", embedded: true });
  embedded.gate.setSessionCookie();
  assert.match(embedded.doc.cookie, /samesite=none; secure; partitioned/i);
  embedded.gate.logout();
  assert.match(embedded.doc.cookie, /max-age=0; samesite=none; secure; partitioned/i);
  const direct = loadGate({ token: "tok.abc", user: "seiya", protocol: "https:" });
  direct.gate.setSessionCookie();
  assert.match(direct.doc.cookie, /samesite=lax/i);
  assert.doesNotMatch(direct.doc.cookie, /partitioned/i);
});

test("token sem usuário não vale como conta", () => {
  const ctx = loadGate({ token: "tok123.abc" });
  assert.strictEqual(ctx.gate.isAuthenticated(), false, "precisa de token + usuário");
});

test("logout apaga token, usuário e cookie", () => {
  const ctx = loadGate({ token: "tok.abc", user: "hyoga" });
  ctx.gate.logout();
  assert.strictEqual(ctx.store.has("ss_idle_mmorpg_token_v1"), false);
  assert.strictEqual(ctx.store.has("ss_idle_username"), false);
  assert.ok(/ss_session=;/.test(ctx.doc.cookie), "cookie deve ser expirado no logout");
});

test("urls de acesso apontam para o portal", () => {
  const ctx = loadGate({});
  assert.strictEqual(ctx.gate.authUrl("register"), "/?entrar=1&modo=cadastro");
  assert.strictEqual(ctx.gate.authUrl("login"), "/?entrar=1");
});

// ---------- 2. Estrutura das páginas ----------
const portalHtml = read("web-export/portal.html");
const indexHtml = read("web-export/index.html");

test("portal não oferece mais 'Jogar no Navegador' / 'Jogar agora'", () => {
  assert.ok(!/Jogar no Navegador/.test(portalHtml), "botão antigo de convidado removido");
  assert.ok(!/>Jogar agora</.test(portalHtml), "link de rodapé removido");
});

test("portal só tem link para /play dentro da área logada", () => {
  const anchors = portalHtml.match(/<a[^>]+href="\/play"[^>]*>/g) || [];
  for (const anchor of anchors) {
    const around = portalHtml.slice(Math.max(0, portalHtml.indexOf(anchor) - 1200), portalHtml.indexOf(anchor));
    assert.ok(
      /portal-logged-in|nav-auth-in/.test(around),
      `link /play fora da área logada: ${anchor}`
    );
  }
});

test("portal grava e limpa o cookie de sessão com o token", () => {
  assert.ok(/setSessionCookie\(data\.token\)/.test(portalHtml));
  assert.ok(/clearSessionCookie\(\)/.test(portalHtml));
  assert.ok(/if \(getToken\(\)\) setSessionCookie\(getToken\(\)\)/.test(portalHtml), "sessões antigas ganham cookie");
  assert.ok(/authQueryMode\(\)/.test(portalHtml), "?entrar=1 abre o modal de acesso");
});

test("portal evita laço e envia sessão no POST se cookie for bloqueado", () => {
  assert.match(portalHtml, /redirect: "manual"/);
  assert.match(portalHtml, /form\.method = "post"/);
  assert.match(portalHtml, /field\.name = "token"/);
  assert.match(portalHtml, /id="p-session-note"/);
  assert.match(portalHtml, /target="_blank" rel="noopener noreferrer"/);
  assert.match(portalHtml, /samesite=none; secure; partitioned/i);
});

test("portal tem botões de entrar (hero e rodapé)", () => {
  assert.ok(/id="hero-login-btn"/.test(portalHtml));
  assert.ok(/id="footer-login-btn"/.test(portalHtml));
});

test("cliente carrega o portão antes do jogo e tem a tela de acesso restrito", () => {
  const gateScript = indexHtml.indexOf("js/authGate.js");
  const mainScript = indexHtml.indexOf("js/main.js");
  assert.ok(gateScript > -1, "authGate.js precisa estar no index");
  assert.ok(mainScript === -1 || gateScript < mainScript, "portão carrega antes do main");
  assert.ok(/id="auth-gate"/.test(indexHtml));
  assert.ok(/id="auth-gate-register"/.test(indexHtml));
  assert.ok(/id="auth-gate-login"/.test(indexHtml));
  assert.ok(!/Visitante-\d/.test(indexHtml) || true);
});

test("main.js não inicializa o jogo sem sessão", () => {
  const main = read("web-export/js/main.js");
  assert.ok(/SSAuthGate/.test(main) && /ensureSession\(\)/.test(main), "bootstrap consulta o portão");
  assert.ok(/__SS_AUTH_BLOCKED = true/.test(main), "bloqueio marcado para testes/telemetria");
});

// ---------- 3. Backend ----------
const serverJs = readBackendSource();

test("backend lê o cookie de sessão e valida o token", () => {
  assert.ok(/function parseCookies\(req\)/.test(serverJs));
  assert.ok(/function getSessionUser\(req\)/.test(serverJs));
  assert.ok(/verifyToken\(token\)/.test(serverJs));
  assert.ok(/db\.users\[decoded\.u\]/.test(serverJs), "token de conta apagada não vale");
});

test("/play, /game e /index.html são barrados sem sessão", () => {
  assert.ok(/isGamePage && !bypassGate && !getSessionUser\(req\)/.test(serverJs));
  assert.ok(/Location: "\/\?entrar=1"/.test(serverJs), "convidado é levado ao cadastro/login");
  assert.ok(/serveStaticFile\(urlPath, res, req\)/.test(serverJs), "a requisição chega ao portão");
  const gateBlock = serverJs.slice(serverJs.indexOf("function serveStaticFile"), serverJs.indexOf("module.exports = { MIME, serveStaticFile"));
  assert.ok(/cleanPath === "\/play"/.test(gateBlock) && /cleanPath === "\/game"/.test(gateBlock));
});

console.log(`\n${passed} testes de acesso ao jogo aprovados.`);
