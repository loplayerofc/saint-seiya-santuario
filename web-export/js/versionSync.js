/**
 * Atualização em produção sem F5 manual.
 *
 * O backend expõe `GET /api/version` com um `version` (hash dos arquivos do
 * cliente/servidor) e `startedAt` (quando o processo subiu). Este módulo
 * consulta o endpoint periodicamente. Quando o servidor é reiniciado com
 * arquivos novos — ou apenas reiniciado — o cliente:
 *
 *   1. salva o progresso na nuvem (nada é perdido);
 *   2. mostra o aviso "Servidor atualizado — reconectando...";
 *   3. recarrega a página, que já vem com os arquivos novos (o backend serve
 *      HTML/JS/CSS com `Cache-Control: no-store`).
 *
 * Como a sessão vive no localStorage + cookie `ss_session`, o jogador volta
 * autenticado e o WorldSync reencontra a instância automaticamente.
 */
window.VersionSync = (function () {
  "use strict";

  const VERSION_URL = "/api/version";
  const DEFAULT_POLL_MS = 15000;
  const FETCH_TIMEOUT_MS = 8000;
  const RELOAD_DELAY_MS = 1600;

  let state = null;
  let pollMs = DEFAULT_POLL_MS;
  let timer = null;
  let bootedVersion = null;
  let bootedStartedAt = null;
  let lastSeenAt = 0;
  let failures = 0;
  let reloading = false;
  let offline = false;
  let reloadFn = () => window.location.reload();
  let reloadDelayMs = RELOAD_DELAY_MS;

  function setReloadHandler(fn) {
    if (typeof fn === "function") reloadFn = fn;
  }

  function fetchVersion() {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
    return fetch(VERSION_URL, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .finally(() => {
        if (timeout) clearTimeout(timeout);
      });
  }

  function overlay() {
    return document.getElementById("update-overlay");
  }

  function showOverlay(title, detail) {
    const box = overlay();
    if (!box) return;
    const titleEl = box.querySelector("[data-update-title]");
    const detailEl = box.querySelector("[data-update-detail]");
    if (titleEl) titleEl.textContent = title;
    if (detailEl) detailEl.textContent = detail;
    box.classList.remove("hidden");
    box.setAttribute("aria-hidden", "false");
    document.body.classList.add("is-updating");
  }

  function hideOverlay() {
    const box = overlay();
    if (!box) return;
    box.classList.add("hidden");
    box.setAttribute("aria-hidden", "true");
    document.body.classList.remove("is-updating");
  }

  function persistProgress() {
    try {
      if (window.NetworkSync && state) {
        if (typeof window.NetworkSync.saveLocal === "function") window.NetworkSync.saveLocal(state);
        if (typeof window.NetworkSync.saveProgress === "function") window.NetworkSync.saveProgress(state, true);
      }
    } catch (_) {}
  }

  function reloadForUpdate(info) {
    if (reloading) return;
    reloading = true;
    persistProgress();
    showOverlay(
      "Servidor atualizado",
      "Aplicando as novas atualizações e reconectando seu Cavaleiro..."
    );
    setTimeout(() => {
      try {
        reloadFn();
      } catch (_) {}
    }, reloadDelayMs);
    void info;
  }

  function markOffline(isOffline) {
    // O WorldSync já mostra a queda/reconexão na pílula de instância; aqui só
    // registramos o estado para não disparar reload no meio de um restart.
    offline = isOffline;
  }

  function evaluate(info) {
    if (!info || !info.version) return;
    lastSeenAt = Date.now();
    if (!bootedVersion) {
      bootedVersion = info.version;
      bootedStartedAt = info.startedAt || null;
      return;
    }
    const versionChanged = info.version !== bootedVersion;
    const restarted = Boolean(
      info.startedAt && bootedStartedAt && info.startedAt !== bootedStartedAt
    );
    if (versionChanged || restarted) {
      bootedVersion = info.version;
      bootedStartedAt = info.startedAt || bootedStartedAt;
      reloadForUpdate(info);
    }
  }

  function check() {
    if (reloading) return Promise.resolve(false);
    return fetchVersion()
      .then((info) => {
        failures = 0;
        markOffline(false);
        evaluate(info);
        return true;
      })
      .catch(() => {
        failures += 1;
        if (failures >= 2) markOffline(true);
        return false;
      });
  }

  function startLoop() {
    if (timer) clearInterval(timer);
    timer = setInterval(check, pollMs);
  }

  function init(gameState, opts = {}) {
    state = gameState || null;
    if (opts.pollMs) pollMs = Math.max(2000, Number(opts.pollMs) || DEFAULT_POLL_MS);
    if (typeof opts.onReload === "function") setReloadHandler(opts.onReload);
    if (opts.reloadDelayMs !== undefined) reloadDelayMs = Math.max(0, Number(opts.reloadDelayMs) || 0);

    // Primeiro "check" registra a versão atual como base (não recarrega nada).
    return fetchVersion()
      .then((info) => {
        bootedVersion = info.version;
        bootedStartedAt = info.startedAt || null;
        lastSeenAt = Date.now();
        failures = 0;
        return info;
      })
      .catch(() => {
        // Sem versão inicial: o primeiro poll bem-sucedido define a base.
        return null;
      })
      .then((info) => {
        startLoop();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && !reloading) check();
        });
        return info;
      });
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function getStatus() {
    return {
      version: bootedVersion,
      startedAt: bootedStartedAt,
      lastSeenAt,
      failures,
      offline,
      reloading,
      pollMs
    };
  }

  return {
    init,
    stop,
    check,
    getStatus,
    setReloadHandler,
    showOverlay,
    hideOverlay
  };
})();
