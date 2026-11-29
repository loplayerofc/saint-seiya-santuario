"use strict";
// "Sair" e sessão recusada encerram o jogo (sem continuar como convidado).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const script = fs.readFileSync(path.join(__dirname, "../web-export/js/network.js"), "utf8");

function makeClient({ fetchImpl } = {}) {
  const data = new Map([["token", "tok-123"], ["ss_idle_username", "Malandrinho"]]);
  const storage = { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  const calls = { replace: [], gateLogout: 0, gateShown: [] };
  const listeners = {};
  const window = {
    location: { href: "http://x/play", replace: (u) => calls.replace.push(u) },
    SSConfig: { TOKEN_STORAGE_KEY: "token", SAVE_STORAGE_KEY: "save", BACKEND_URL_KEY: "backend" },
    SSAuthGate: { logout: () => { calls.gateLogout++; }, authUrl: (m) => (m === "login" ? "/?entrar=1" : "/?entrar=1&modo=cadastro"), showGate: (r) => calls.gateShown.push(r) },
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    dispatchEvent: () => true
  };
  const fetch = fetchImpl || (() => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }));
  vm.runInNewContext(script, { window, document: { getElementById: () => null }, localStorage: storage, sessionStorage: storage, fetch, AbortController, setTimeout, clearTimeout, setInterval: () => 0, Date, JSON, URL, console });
  return { net: window.NetworkSync, data, calls, listeners };
}

let passed = 0;
const test = async (name, fn) => { await fn(); passed += 1; console.log(`PASS: ${passed}. ${name}`); };

(async () => {
  await test("endSession limpa token/cookie e volta para o login", () => {
    const c = makeClient();
    assert.strictEqual(c.net.getAuthState().username, "Malandrinho");
    c.net.endSession();
    assert.strictEqual(c.net.getAuthState().username, "");
    assert.ok(!c.data.has("token") && !c.data.has("ss_idle_username"));
    assert.strictEqual(c.calls.gateLogout, 1, "cookie de sessão apagado");
    assert.deepStrictEqual(c.calls.replace, ["/?entrar=1"]);
    assert.strictEqual(c.net.isSessionEnded(), true);
    c.net.endSession();
    assert.strictEqual(c.calls.replace.length, 1, "só redireciona uma vez");
  });

  await test("token recusado (401) no meio do jogo encerra a sessão", async () => {
    const c = makeClient({ fetchImpl: () => Promise.resolve({ ok: false, status: 401, json: async () => ({ error: "Não autenticado." }) }) });
    await assert.rejects(() => c.net.loadCloudSave());
    assert.deepStrictEqual(c.calls.replace, ["/?entrar=1"]);
    assert.ok(!c.data.has("token"));
  });

  await test("erro de login (401) não dispara saída", async () => {
    const c = makeClient({ fetchImpl: () => Promise.resolve({ ok: false, status: 401, json: async () => ({ error: "Senha incorreta." }) }) });
    await assert.rejects(() => c.net.loginOrRegister("login", "Malandrinho", "errada", ""));
    assert.deepStrictEqual(c.calls.replace, []);
  });

  await test("Sair em outra aba encerra esta também", () => {
    const c = makeClient();
    for (const fn of c.listeners.storage || []) fn({ key: "token", newValue: null });
    assert.deepStrictEqual(c.calls.replace, ["/?entrar=1"]);
  });

  await test("botão Sair usa endSession (não deixa o jogo rodando como convidado)", () => {
    const ui = fs.readFileSync(path.join(__dirname, "../web-export/js/ui.js"), "utf8");
    const i = ui.indexOf('el("btn-logout").addEventListener');
    assert.ok(i > 0);
    const block = ui.slice(i, i + 1200);
    assert.ok(/NetworkSync\.endSession\(\)/.test(block), block);
    assert.ok(!/refreshIdentity/.test(block), "não troca para identidade de visitante");
  });

  console.log(`\n${passed} testes passaram.`);
})().catch((err) => { console.error(err); process.exit(1); });
