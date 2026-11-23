/**
 * Atualização em produção sem F5 manual.
 *
 * O backend expõe `GET /api/version` com `version` (hash dos arquivos do
 * cliente/servidor), `startedAt` (quando o processo subiu) e `uptimeMs`.
 * Este módulo consulta o endpoint periodicamente e, quando o servidor é
 * reiniciado com arquivos novos — ou apenas reiniciado —:
 *
 *   1. salva o progresso na nuvem (nada é perdido);
 *   2. mostra o aviso "Servidor atualizado — reconectando...";
 *   3. recarrega a página, que já vem com os arquivos novos (HTML/JS/CSS são
 *      servidos com `Cache-Control: no-store`).
 *
 * Como a sessão vive no localStorage + cookie `ss_session`, o jogador volta
 * autenticado e o WorldSync reencontra a instância automaticamente.
 *
 * Diagnóstico (console): `[VersionSync]` informa a versão detectada, falhas e
 * o motivo de não recarregar. Também existe o botão "Verificar atualizações"
 * nas Configurações do jogo (`VersionSync.checkNow()`).
 */
window.VersionSync = (function () {
  "use strict";

  const DEFAULT_POLL_MS = 15000;
  const OFFLINE_POLL_MS = 5000;
  const FETCH_TIMEOUT_MS = 8000;
  const RELOAD_DELAY_MS = 1600;
  const DEFAULT_API_BASE = "/api";

  let state = null;
  let pollMs = DEFAULT_POLL_MS;
  let offlinePollMs = OFFLINE_POLL_MS;
  let timer = null;
  let bootedVersion = null;
  let bootedStartedAt = null;
  let serverInfo = null;
  let lastSeenAt = 0;
  let failures = 0;
  let reloading = false;
  let offline = false;
  let unsupported = false;
  let lastError = "";
  let savedForUpdate = false;
  let reloadFn = () => window.location.reload();
  let reloadDelayMs = RELOAD_DELAY_MS;

  function setReloadHandler(fn) {
    if (typeof fn === "function") reloadFn = fn;
  }

  function apiBase() {
    try {
      const fromNetwork = window.NetworkSync && typeof window.NetworkSync.getAuthState === "function"
        ? window.NetworkSync.getAuthState().backendUrl
        : "";
      const key = (window.SSConfig && window.SSConfig.BACKEND_URL_KEY) || "ss_idle_mmorpg_backend_url";
      const raw = fromNetwork || window.localStorage.getItem(key) || DEFAULT_API_BASE;
      const clean = String(raw || "").trim().replace(/\/+$/, "");
      if (!clean) return DEFAULT_API_BASE;
      // Aceita tanto "https://api.dom/api" quanto base do site.
      return /\/api$/.test(clean) ? clean : clean + "/api";
    } catch (_) {
      return DEFAULT_API_BASE;
    }
  }

  function fetchJson(path) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
    return fetch(apiBase() + path, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined
    })
      .then((res) => {
        if (!res.ok) {
          const err = new Error(`HTTP ${res.status} em ${apiBase() + path}`);
          err.status = res.status;
          throw err;
        }
        return res.json();
      })
      .finally(() => {
        if (timeout) clearTimeout(timeout);
      });
  }

  /**
   * Lê a versão publicada. Usa /api/version e, se a build do servidor for
   * antiga (404), cai para /api/health (que também informa version/startedAt).
   */
  async function readServerInfo() {
    let versionError = null;
    try {
      const v = await fetchJson("/version");
      const version = v.version || v.buildId || null;
      if (version || v.startedAt) {
        return { version, startedAt: v.startedAt || null, source: "version" };
      }
      versionError = new Error("/api/version respondeu sem os campos de versão");
    } catch (err) {
      versionError = err;
    }

    // Build antiga? /api/health também informa version/startedAt.
    let health = null;
    let healthFailed = null;
    try {
      health = await fetchJson("/health");
    } catch (err) {
      healthFailed = err;
    }
    if (health && (health.version || health.startedAt)) {
      return { version: health.version || null, startedAt: health.startedAt || null, source: "health" };
    }
    if (health) {
      const err = new Error("/api/version e /api/health sem informação de versão (build antiga)");
      err.unsupported = true;
      throw err;
    }
    // Backend inexistente/muito antigo (os dois endpoints em 404) também é
    // "build antiga"; qualquer outro erro é queda de rede e merece retry.
    const both404 = versionError && versionError.status === 404
      && healthFailed && healthFailed.status === 404;
    if (both404) {
      const err = new Error("backend não expõe /api/version (build antiga)");
      err.unsupported = true;
      throw err;
    }
    const netErr = new Error((versionError && versionError.message) || "sem conexão com o servidor");
    netErr.network = true;
    throw netErr;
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

  function doReloadNow() {
    if (!savedForUpdate) persistProgress();
    savedForUpdate = true;
    try {
      reloadFn();
    } catch (_) {}
  }

  function reloadForUpdate(info) {
    if (reloading) return;
    reloading = true;
    persistProgress();
    savedForUpdate = true;
    showOverlay(
      "Servidor atualizado",
      "Aplicando as novas atualizações e reconectando seu Cavaleiro..."
    );
    console.info("[VersionSync] Atualização detectada:", {
      antes: bootedVersion,
      agora: info && info.version,
      origem: info && info.source
    });
    setTimeout(doReloadNow, reloadDelayMs);
  }

  function markOffline(isOffline) {
    // O WorldSync já mostra a queda/reconexão na pílula de instância; aqui só
    // registramos o estado para não disparar reload no meio de um restart.
    offline = isOffline;
  }

  function evaluate(info) {
    if (!info) return false;
    const version = info.version || null;
    const startedAt = info.startedAt || null;
    lastSeenAt = Date.now();
    serverInfo = info;

    if (!bootedVersion && !bootedStartedAt) {
      bootedVersion = version;
      bootedStartedAt = startedAt;
      console.info("[VersionSync] versão inicial:", { version, startedAt, source: info.source });
      return false;
    }

    const versionChanged = Boolean(version && bootedVersion && version !== bootedVersion);
    const restartDetected = Boolean(
      startedAt && bootedStartedAt && startedAt !== bootedStartedAt
    );
    // Sem versão no servidor, só o restart serve de sinal.
    const versionMissingUpgrade = Boolean(version && !bootedVersion);

    if (versionChanged || restartDetected || versionMissingUpgrade) {
      bootedVersion = version || bootedVersion;
      bootedStartedAt = startedAt || bootedStartedAt;
      reloadForUpdate(info);
      return true;
    }
    return false;
  }

  function scheduleNext() {
    if (timer) clearInterval(timer);
    const delay = offline || unsupported ? offlinePollMs : pollMs;
    timer = setInterval(check, delay);
  }

  async function check() {
    if (reloading) return { result: "reloading", server: serverInfo };
    try {
      const info = await readServerInfo();
      failures = 0;
      markOffline(false);
      if (unsupported) {
        unsupported = false;
        scheduleNext();
      }
      const triggered = evaluate(info);
      return { result: triggered ? "update" : "current", server: info };
    } catch (err) {
      failures += 1;
      lastError = err && err.message ? err.message : String(err);
      if (err && err.unsupported) {
        if (!unsupported) {
          unsupported = true;
          console.warn(
            "[VersionSync] o servidor não informa /api/version — publique a build atual " +
            "(merge do PR + deploy/restart) para ativar o reload automático."
          );
          scheduleNext();
        }
        return { result: "unsupported", error: lastError };
      }
      if (failures >= 2) {
        if (!offline) {
          markOffline(true);
          scheduleNext();
          console.warn("[VersionSync] servidor indisponível, aguardando reconectar:", lastError);
        }
        return { result: "offline", error: lastError };
      }
      return { result: "retry", error: lastError };
    }
  }

  /** Checagem manual (botão das Configurações). */
  async function checkNow() {
    const out = await check();
    if (out.result === "current") {
      console.info("[VersionSync] já está na versão mais recente:", serverInfo);
    }
    return out;
  }

  function init(gameState, opts = {}) {
    state = gameState || null;
    if (opts.pollMs) pollMs = Math.max(2000, Number(opts.pollMs) || DEFAULT_POLL_MS);
    if (opts.offlinePollMs) offlinePollMs = Math.max(1000, Number(opts.offlinePollMs) || OFFLINE_POLL_MS);
    if (typeof opts.onReload === "function") setReloadHandler(opts.onReload);
    if (opts.reloadDelayMs !== undefined) reloadDelayMs = Math.max(0, Number(opts.reloadDelayMs) || 0);

    const wireReloadButton = () => {
      const btn = document.getElementById("btn-update-reload");
      if (btn && !btn.dataset.bound) {
        btn.dataset.bound = "1";
        btn.addEventListener("click", () => {
          reloading = true;
          doReloadNow();
        });
      }
    };

    // Primeiro check registra a versão atual como base (não recarrega nada).
    return readServerInfo()
      .then((info) => {
        bootedVersion = info.version || null;
        bootedStartedAt = info.startedAt || null;
        serverInfo = info;
        lastSeenAt = Date.now();
        failures = 0;
        unsupported = false;
        console.info("[VersionSync] monitorando atualizações:", {
          version: bootedVersion,
          startedAt: bootedStartedAt,
          api: apiBase()
        });
        return info;
      })
      .catch((err) => {
        unsupported = true;
        lastError = err && err.message ? err.message : String(err);
        console.warn(
          "[VersionSync] não foi possível ler a versão do servidor:", lastError,
          "— publique a build atual (merge + deploy/restart) para ativar o reload automático."
        );
        return null;
      })
      .then((info) => {
        wireReloadButton();
        scheduleNext();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && !reloading) check();
        });
        window.addEventListener("online", () => check());
        return info;
      });
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function getStatus() {
    const clientVersion = (window.SSConfig && window.SSConfig.GAME_VERSION) || null;
    return {
      version: bootedVersion,
      startedAt: bootedStartedAt,
      clientVersion,
      serverVersion: serverInfo ? serverInfo.version : null,
      serverStartedAt: serverInfo ? serverInfo.startedAt : null,
      source: serverInfo ? serverInfo.source : null,
      api: apiBase(),
      lastSeenAt,
      failures,
      offline,
      unsupported,
      reloading,
      lastError,
      pollMs
    };
  }

  return {
    init,
    stop,
    check,
    checkNow,
    getStatus,
    setReloadHandler,
    showOverlay,
    hideOverlay
  };
})();
