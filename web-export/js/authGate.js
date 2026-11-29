/**
 * Portal de acesso do jogo (web).
 *
 * Regra do produto: só entra no Santuário quem criou conta de verdade.
 * Um jogador "convidado" (sem conta) não pode abrir o jogo — em vez do loader
 * ele vê a tela de acesso restrito com os botões de criar conta / entrar.
 *
 * Além da checagem no cliente, o backend barra `/play`, `/game` e
 * `/index.html` quando não existe sessão válida (cookie `ss_session`), então
 * nem digitando a URL direto o convidado entra.
 */
window.SSAuthGate = (function () {
  "use strict";

  const TOKEN_KEY = "ss_idle_mmorpg_token_v1";
  const USER_KEY = "ss_idle_username";
  const COOKIE_NAME = "ss_session";
  const COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 dias

  function safeGet(store, key) {
    try {
      return store.getItem(key) || "";
    } catch (_) {
      return "";
    }
  }

  function getToken() {
    return safeGet(window.localStorage, TOKEN_KEY);
  }

  function getUser() {
    return safeGet(window.localStorage, USER_KEY);
  }

  function isAuthenticated() {
    return Boolean(getToken() && getUser());
  }

  // O backend não lê localStorage: espelhamos o token em cookie para ele
  // conseguir liberar (ou barrar) a página do jogo.
  function setSessionCookie(token) {
    const value = token || getToken();
    if (!value) return;
    try {
      const embeddedHttps = window.location.protocol === "https:" && window.top !== window.self;
      const attrs = embeddedHttps ? "; samesite=none; secure; partitioned" : "; samesite=lax";
      document.cookie = `${COOKIE_NAME}=${encodeURIComponent(value)}; path=/; max-age=${COOKIE_MAX_AGE}${attrs}`;
    } catch (_) {}
  }

  function clearSessionCookie() {
    try {
      document.cookie = `${COOKIE_NAME}=; path=/; max-age=0; samesite=lax`;
      if (window.location.protocol === "https:") {
        document.cookie = `${COOKIE_NAME}=; path=/; max-age=0; samesite=none; secure; partitioned`;
      }
    } catch (_) {}
  }

  function logout() {
    try {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(USER_KEY);
    } catch (_) {}
    clearSessionCookie();
  }

  function authUrl(mode) {
    return mode === "register" ? "/?entrar=1&modo=cadastro" : "/?entrar=1";
  }

  function hideLoader() {
    const loader = document.getElementById("loading-screen");
    if (loader) {
      loader.style.display = "none";
      loader.classList.add("hidden");
    }
    const app = document.getElementById("game-shell") || document.getElementById("app");
    if (app) app.setAttribute("aria-hidden", "true");
  }

  function showGate(reason) {
    const gate = document.getElementById("auth-gate");
    document.body.classList.add("auth-gated");
    hideLoader();
    if (!gate) {
      window.location.replace(authUrl("register"));
      return;
    }
    const note = document.getElementById("auth-gate-note");
    if (note) {
      note.textContent = reason || (getUser()
        ? "Sessão expirada. Entre novamente para continuar de onde parou."
        : "Você ainda não tem conta. Crie a sua para salvar o progresso e disputar o ranking.");
    }
    const reg = document.getElementById("auth-gate-register");
    const login = document.getElementById("auth-gate-login");
    if (reg) reg.setAttribute("href", authUrl("register"));
    if (login) login.setAttribute("href", authUrl("login"));
    gate.classList.remove("hidden");
    gate.setAttribute("aria-hidden", "false");
    const focusTarget = document.getElementById("auth-gate-register");
    if (focusTarget && typeof focusTarget.focus === "function") {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch (_) {}
    }
  }

  function hideGate() {
    const gate = document.getElementById("auth-gate");
    document.body.classList.remove("auth-gated");
    if (gate) {
      gate.classList.add("hidden");
      gate.setAttribute("aria-hidden", "true");
    }
  }

  // Se a sessão estiver válida, garante o cookie e mantém o jogo liberado.
  function ensureSession() {
    if (!isAuthenticated()) {
      clearSessionCookie();
      showGate();
      return false;
    }
    setSessionCookie();
    hideGate();
    return true;
  }

  try {
    if (document.cookie.indexOf(`${COOKIE_NAME}=`) === -1 && getToken()) setSessionCookie();
  } catch (_) {}

  // Entrou pelo ingresso de uso único (/play?ticket=...): tira da URL para um
  // recarregar não reenviar um ingresso já usado.
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has("ticket")) {
      params.delete("ticket");
      const qs = params.toString();
      window.history.replaceState(window.history.state, "", window.location.pathname + (qs ? "?" + qs : "") + window.location.hash);
    }
  } catch (_) {}

  return {
    TOKEN_KEY,
    USER_KEY,
    COOKIE_NAME,
    getToken,
    getUser,
    isAuthenticated,
    setSessionCookie,
    clearSessionCookie,
    logout,
    authUrl,
    showGate,
    hideGate,
    ensureSession
  };
})();
