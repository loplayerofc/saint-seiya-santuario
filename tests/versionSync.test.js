"use strict";
/**
 * Testes da atualização em produção (js/versionSync.js + GET /api/version).
 *
 * Garante que, ao publicar/reiniciar o servidor, quem está conectado:
 *   - percebe a mudança de versão (ou o restart);
 *   - salva o progresso antes de sair;
 *   - vê o aviso "Servidor atualizado";
 *   - recarrega a página (voltando autenticado, com os arquivos novos).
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeEl(id) {
  const classes = new Set(id === "update-overlay" ? ["update-overlay", "hidden"] : []);
  const attrs = {};
  const kids = {};
  return {
    id,
    textContent: "",
    style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = v; },
    getAttribute: (k) => attrs[k],
    querySelector: (sel) => {
      const key = String(sel);
      if (!kids[key]) kids[key] = { textContent: "" };
      return kids[key];
    },
    _kids: kids
  };
}

function load(data) {
  const els = {
    "update-overlay": makeEl("update-overlay")
  };
  const bodyClasses = new Set();
  const doc = {
    getElementById: (id) => els[id] || null,
    querySelector: () => null,
    body: {
      classList: {
        add: (c) => bodyClasses.add(c),
        remove: (c) => bodyClasses.delete(c),
        contains: (c) => bodyClasses.has(c)
      }
    },
    addEventListener: () => {}
  };
  const saved = [];
  const window = {
    location: { reloadCalls: 0, reload() { this.reloadCalls += 1; } },
    NetworkSync: {
      saveLocal: (s) => saved.push(["local", s]),
      saveProgress: (s, force) => saved.push(["cloud", s, force]),
      getAuthState: () => ({ backendUrl: "/api" })
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    SSConfig: { BACKEND_URL_KEY: "ss_idle_mmorpg_backend_url", GAME_VERSION: "2.5.0-test" },
    addEventListener: () => {}
  };
  const logs = [];
  const logger = { info: (...a) => logs.push(["info", a]), warn: (...a) => logs.push(["warn", a]), error: (...a) => logs.push(["error", a]) };
  const ctx = {
    window,
    document: doc,
    fetch: (...args) => data.fetch(...args),
    AbortController: class { constructor() { this.signal = null; } abort() {} },
    setTimeout: (...a) => setTimeout(...a),
    clearTimeout: (...a) => clearTimeout(...a),
    setInterval: (...a) => setInterval(...a),
    clearInterval: (...a) => clearInterval(...a),
    console: logger
  };
  ctx.globalThis = ctx;
  const context = vm.createContext(ctx);
  vm.runInContext(read("web-export/js/versionSync.js"), context, { filename: "versionSync.js" });
  return { vs: window.VersionSync, els, bodyClasses, saved, window, logs };
}

function routeFetch(routes) {
  return {
    calls: 0,
    fetch: (url) => {
      const key = String(url);
      const entry = Object.keys(routes).find((k) => key.endsWith(k));
      const handler = entry ? routes[entry] : null;
      if (!handler) return Promise.reject(Object.assign(new Error("404 em " + key), { status: 404 }));
      const next = typeof handler === "function" ? handler() : handler;
      if (next instanceof Error) return Promise.reject(next);
      if (next === 404) return Promise.reject(Object.assign(new Error("HTTP 404"), { status: 404 }));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(next) });
    }
  };
}

function fetchOf(payloads) {
  const queue = Array.isArray(payloads) ? payloads.slice() : [payloads];
  return {
    calls: 0,
    fetch: () => {
      const next = queue.length > 1 ? queue.shift() : queue[0];
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(next) });
    }
  };
}

(async () => {
  // ---------- Cliente ----------
  {
    const f = fetchOf({ version: "aaa111", startedAt: 1000 });
    const h = load(f);
    const info = await h.vs.init({ playerName: "Seiya" }, { pollMs: 60000, reloadDelayMs: 10 });
    assert.strictEqual(info.version, "aaa111");
    assert.strictEqual(h.vs.getStatus().reloading, false, "não recarrega no boot");
    assert.strictEqual(h.window.location.reloadCalls, 0);
    h.vs.stop();
    console.log(`PASS: ${++passed}. boot apenas registra a versão atual (sem recarregar)`);
  }

  {
    // mesma versão/restart => recarrega e salva progresso
    let mode = "same";
    const f = {
      fetch: () => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(
          mode === "same"
            ? { version: "aaa111", startedAt: 1000 }
            : { version: "bbb222", startedAt: 2000 }
        )
      })
    };
    const h = load(f);
    const state = { playerName: "Seiya", level: 12 };
    await h.vs.init(state, { pollMs: 60000, reloadDelayMs: 10 });
    await h.vs.check();
    await sleep(30);
    assert.strictEqual(h.vs.getStatus().reloading, false, "sem mudança não recarrega");
    assert.strictEqual(h.saved.length, 0, "sem mudança não salva à toa");

    mode = "new";
    await h.vs.check();
    await sleep(40);
    assert.strictEqual(h.vs.getStatus().reloading, true, "deve entrar em modo de atualização");
    assert.deepStrictEqual(h.saved.map((s) => s[0]), ["local", "cloud"], "salva local + nuvem antes de recarregar");
    assert.strictEqual(h.saved[1][2], true, "saveProgress forçado (flush)");
    assert.strictEqual(h.window.location.reloadCalls, 1, "recarrega a página uma única vez");
    assert.strictEqual(h.els["update-overlay"].classList.contains("hidden"), false, "aviso aparece");
    assert.strictEqual(h.bodyClasses.has("is-updating"), true);
    const title = h.els["update-overlay"].querySelector("[data-update-title]").textContent;
    assert.strictEqual(title, "Servidor atualizado");
    h.vs.stop();
    console.log(`PASS: ${++passed}. versão nova: salva progresso, avisa e recarrega uma vez`);
  }

  {
    // só o restart (mesma build) também reconecta o jogador
    let startedAt = 1000;
    const f = { fetch: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: "ccc", startedAt }) }) };
    const h = load(f);
    await h.vs.init({}, { pollMs: 60000, reloadDelayMs: 5 });
    startedAt = 1500;
    await h.vs.check();
    await sleep(20);
    assert.strictEqual(h.window.location.reloadCalls, 1, "restart do processo também recarrega");
    h.vs.stop();
    console.log(`PASS: ${++passed}. reinício do servidor força reconexão dos clientes`);
  }

  {
    // falha de rede (servidor reiniciando) não recarrega nem quebra
    let calls = 0;
    const f = {
      fetch: () => {
        calls += 1;
        // init + 2 checks falham (servidor caindo); o 3º check encontra o servidor
        return calls <= 6 ? Promise.reject(new Error("ECONNREFUSED")) : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ version: "ddd", startedAt: 3000 }) });
      }
    };
    const h = load(f);
    await h.vs.init({}, { pollMs: 60000, reloadDelayMs: 5 });
    const first = await h.vs.check();
    const second = await h.vs.check();
    assert.strictEqual(first.result, "retry", "1ª falha: nova tentativa");
    assert.strictEqual(second.result, "offline", "2ª falha: offline");
    assert.strictEqual(h.vs.getStatus().offline, true, "marca offline após 2 falhas");
    assert.strictEqual(h.window.location.reloadCalls, 0, "não recarrega durante queda");
    const third = await h.vs.check();
    assert.strictEqual(third.result, "current");
    assert.strictEqual(h.vs.getStatus().offline, false, "volta a online ao conectar");
    h.vs.stop();
    console.log(`PASS: ${++passed}. queda do servidor não dispara reload; volta sozinho`);
  }

  {
    // /api/version ausente (build antiga) mas /api/health informa a versão
    let healthVersion = "hh1";
    const f = routeFetch({
      "/version": 404,
      "/health": () => ({ ok: true, version: healthVersion, startedAt: 4242 })
    });
    const h = load(f);
    const info = await h.vs.init({}, { pollMs: 60000, reloadDelayMs: 5 });
    assert.ok(info, "init funciona pelo fallback /health");
    assert.strictEqual(h.vs.getStatus().source, "health");
    assert.strictEqual(h.vs.getStatus().version, "hh1");
    healthVersion = "hh2";
    await h.vs.check();
    await sleep(20);
    assert.strictEqual(h.window.location.reloadCalls, 1, "fallback /health também detecta versão nova");
    h.vs.stop();
    console.log(`PASS: ${++passed}. build sem /api/version usa /api/health como fallback`);
  }

  {
    // servidor completamente antigo: sem versão em nenhum endpoint
    const f = routeFetch({ "/version": 404, "/health": { ok: true } });
    const h = load(f);
    const info = await h.vs.init({}, { pollMs: 60000, reloadDelayMs: 5 });
    assert.strictEqual(info, null, "sem versão não há baseline");
    const st = h.vs.getStatus();
    assert.strictEqual(st.unsupported, true, "marca build sem suporte a versão");
    const res = await h.vs.checkNow();
    assert.strictEqual(res.result, "unsupported");
    assert.strictEqual(h.window.location.reloadCalls, 0, "não recarrega sem informação de versão");
    assert.ok(
      h.logs.some((l) => l[0] === "warn" && /api\/version/.test(String(l[1].join(" ")))),
      "avisa no console o que fazer"
    );
    h.vs.stop();
    console.log(`PASS: ${++passed}. servidor antigo (sem /api/version) é diagnosticado, sem loop`);
  }

  {
    // checkNow: versões iguais => current (usado pelo botão das Configurações)
    const f = routeFetch({ "/version": { version: "zzz", startedAt: 1 } });
    const h = load(f);
    await h.vs.init({}, { pollMs: 60000, reloadDelayMs: 5 });
    const res = await h.vs.checkNow();
    assert.strictEqual(res.result, "current");
    assert.strictEqual(res.server.version, "zzz");
    assert.strictEqual(h.vs.getStatus().clientVersion, "2.5.0-test", "mostra a versão do cliente");
    h.vs.stop();
    console.log(`PASS: ${++passed}. checkNow informa 'já está atualizado' com a versão do servidor`);
  }

  {
    // backend separado (CDN): usa a URL configurada em Configurações > Backend
    const f = routeFetch({ "/version": { version: "cdn1", startedAt: 9 } });
    const h = load(f);
    h.window.localStorage.getItem = (k) => (k === "ss_idle_mmorpg_backend_url" ? "https://api.exemplo.com/api" : null);
    h.window.NetworkSync.getAuthState = () => ({ backendUrl: "https://api.exemplo.com/api" });
    await h.vs.init({}, { pollMs: 60000, reloadDelayMs: 5 });
    assert.strictEqual(h.vs.getStatus().api, "https://api.exemplo.com/api");
    h.vs.stop();
    console.log(`PASS: ${++passed}. respeita backend separado (CDN + API em outro domínio)`);
  }

  // ---------- Backend / markup ----------
  const serverJs = readBackendSource();
  test("backend expõe GET /api/version sem cache", () => {
    assert.ok(/method: "GET",\s*path: "\/api\/version"/.test(serverJs));
    assert.ok(/getVersionPayload\(\)/.test(serverJs));
    assert.ok(/no-store, no-cache, must-revalidate/.test(serverJs));
    assert.ok(/startedAt: SERVER_STARTED_AT/.test(serverJs));
  });

  test("build id muda quando os arquivos mudam", () => {
    assert.ok(/function computeBuildId\(\)/.test(serverJs));
    assert.ok(/readFileSync\(path\.join\(ROOT, rel\)\)/.test(serverJs), "hash do conteúdo dos arquivos");
    assert.ok(/process\.env\.BUILD_ID/.test(serverJs), "deploy pode fixar um BUILD_ID");
  });

  test("health informa a versão da build", () => {
    const healthBlock = serverJs.slice(serverJs.indexOf('path: "/api/health"'), serverJs.indexOf("// ==== backend/src/routes/world.js"));
    assert.ok(/version: BUILD_ID/.test(healthBlock));
    assert.ok(/startedAt: SERVER_STARTED_AT/.test(healthBlock));
  });

  const indexHtml = read("web-export/index.html");
  test("cliente carrega versionSync e tem o aviso de atualização", () => {
    assert.ok(/js\/versionSync\.js/.test(indexHtml));
    assert.ok(/id="update-overlay"/.test(indexHtml));
    assert.ok(/data-update-title/.test(indexHtml));
    const vs = indexHtml.indexOf("js/versionSync.js");
    const main = indexHtml.indexOf("js/main.js");
    assert.ok(vs > -1 && (main === -1 || vs < main), "versionSync antes do main");
  });

  test("main.js inicia o VersionSync depois do WorldSync", () => {
    const main = read("web-export/js/main.js");
    const world = main.indexOf("WorldSync.init(state)");
    const version = main.indexOf("VersionSync.init(state)");
    assert.ok(world > -1 && version > world, "ordem: WorldSync -> VersionSync");
  });

  test("CSS do aviso existe", () => {
    const css = read("web-export/css/base.css");
    assert.ok(/\.update-overlay\s*\{/.test(css));
    assert.ok(/body\.is-updating/.test(css));
  });

  test("servidor publica /status e injeta o BUILD_ID nos assets do jogo", () => {
    assert.ok(/cleanPath === "\/status"/.test(serverJs), "rota /status");
    assert.ok(/function withBuildCacheBusting/.test(serverJs), "cache-busting por build");
    assert.ok(/rel === "\/index.html" \? withBuildCacheBusting/.test(serverJs), "aplicado no HTML do jogo");
    assert.ok(/\?\.\(js\|css\)\\\?v=/.test(serverJs) || /js\|css/.test(serverJs), "reescreve ?v= de js/css");
    const statusHtml = read("web-export/status.html");
    ["st-build", "st-uptime", "st-db", "st-accounts", "st-online"].forEach((id) => {
      assert.ok(statusHtml.includes(id), `status.html precisa de #${id}`);
    });
    assert.ok(/api\/version/.test(statusHtml), "página consulta /api/version");
    // a página de status não pode cair no portão de acesso
    const gateBlock = serverJs.slice(serverJs.indexOf("const isGamePage"), serverJs.indexOf("const fullPath"));
    assert.ok(/isGamePage = normalizedRel === "\/index.html"/.test(gateBlock), "só index.html é barrado");
  });

  test("portal avisa e recarrega quando o servidor publica build nova", () => {
    const portal = read("web-export/portal.html");
    assert.ok(/watchBuild/.test(portal));
    assert.ok(/id="portal-update-banner"/.test(portal));
    assert.ok(/id="portal-update-reload"/.test(portal));
    assert.ok(/Nova versão do Santuário publicada/.test(portal));
    assert.ok(/href="\/status"/.test(portal), "link para /status no rodapé");
  });

  console.log(`\n${passed} testes de atualização em produção aprovados.`);
})();
