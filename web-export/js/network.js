window.NetworkSync = (function () {
  const C = window.SSConfig;
  let token = localStorage.getItem(C.TOKEN_STORAGE_KEY) || "";
  let username = localStorage.getItem("ss_idle_username") || "";
  let backendUrl = localStorage.getItem(C.BACKEND_URL_KEY) || "/api";
  let onlineMode = false;
  let lastCloudSync = null;
  let statusCb = null;
  let cloudLoaded = false;
  let cloudRevision = null;
  let syncBlocked = false;
  let saveQueue = Promise.resolve();
  let boundSession = null; // identidade para a qual o estado em memória foi carregado
  // Sessão de navegação (por carregamento): permite ao servidor distinguir
  // "revision velha por corrida com resgate/forja/offline na MESMA aba"
  // (aceita e segue) de "outra aba/aparelho escrevendo na conta" (409).
  let navSessionId = "";
  try {
    navSessionId = "nav-" + (crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2));
  } catch (_) { navSessionId = "nav-" + String(Date.now()) + "-" + Math.random().toString(36).slice(2); }

  function backendScope() {
    try {
      const url = new URL(getApiBase(), window.location.href);
      return url.origin + url.pathname.replace(/\/+$/, "");
    } catch (_) { return getApiBase(); }
  }
  function sessionKey() { return backendScope() + "|" + username.toLowerCase() + "|" + token; }
  function accountKey() {
    return username ? C.SAVE_STORAGE_KEY + ":server:" + encodeURIComponent(backendScope()) + ":account:" + encodeURIComponent(username.toLowerCase()) : C.SAVE_STORAGE_KEY;
  }
  function baseKey() { return accountKey() + ":cloud-revision"; }
  function rememberRevision(revision) {
    try { localStorage.setItem(baseKey(), JSON.stringify(revision)); } catch (_) {}
  }
  function loadBackup() {
    try {
      const latest = localStorage.getItem(accountKey() + ":backup-latest");
      const raw = localStorage.getItem(latest || accountKey() + ":backup");
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }
  function backupLocal(state) {
    if (!state) return true;
    try {
      const data = JSON.stringify(state);
      const base = accountKey() + ":backup";
      const latest = localStorage.getItem(accountKey() + ":backup-latest") || base;
      const previous = localStorage.getItem(latest);
      if (previous === data) return true;
      const key = previous === null ? base : base + ":" + Date.now() + ":" + Math.random().toString(36).slice(2);
      localStorage.setItem(key, data);
      localStorage.setItem(accountKey() + ":backup-latest", key);
      return true;
    } catch (_) { return false; }
  }

  function setStatus(state, label) {
    const dot = document.getElementById("sync-dot");
    const txt = document.getElementById("sync-label");
    if (dot) {
      dot.className = "sync-dot " + state;
    }
    if (txt) {
      txt.textContent = label;
    }
    if (statusCb) statusCb({ state, label, onlineMode, username, lastCloudSync });
  }

  function getApiBase() {
    const clean = (backendUrl || "/api").replace(/\/+$/, "");
    return clean;
  }

  function setBackendUrl(url) {
    const oldScope = backendScope();
    backendUrl = (url || "/api").trim();
    localStorage.setItem(C.BACKEND_URL_KEY, backendUrl);
    if (backendScope() !== oldScope) {
      cloudLoaded = false;
      cloudRevision = null;
      syncBlocked = false;
    }
  }

  async function apiFetch(path, options = {}) {
    const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
    if (token) {
      headers["Authorization"] = "Bearer " + token;
      headers["X-Session-Token"] = token; // proxies de prévia podem descartar o Authorization
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(getApiBase() + path, Object.assign({}, options, { headers, signal: ctrl.signal }));
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const error = new Error(data.error || ("HTTP " + res.status));
        error.status = res.status;
        // Token recusado no meio do jogo (expirou, senha trocada em outro
        // aparelho, conta apagada num reset): sai do jogo em vez de virar convidado.
        if (res.status === 401 && headers["Authorization"] && !/^\/auth\/(login|register)\b/.test(path)) {
          endSession("Sua sessão foi encerrada. Entre novamente para continuar.");
        }
        throw error;
      }
      return data;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  function saveLocal(state) {
    try {
      if ((boundSession !== null && boundSession !== sessionKey()) ||
          (username && state.accountName && String(state.accountName).toLowerCase() !== username.toLowerCase())) return false;
      state.lastSavedAt = Date.now();
      localStorage.setItem(accountKey(), JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  // `accountCreatedAt` vem do servidor como o mais recente entre a criação da
  // conta e o último reset geral do mundo: save local anterior a isso (ou sem
  // data) é de antes do reset e não pode voltar como progresso.
  function isStaleLocal(local, accountCreatedAt) {
    const created = Number(accountCreatedAt) || 0;
    const savedAt = Number(local && local.lastSavedAt) || 0;
    return Boolean(local && created > 0 && savedAt < created);
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(accountKey());
      const data = raw ? JSON.parse(raw) : null;
      if (data && username && String(data.accountName || "").toLowerCase() !== username.toLowerCase()) return null;
      return data;
    } catch (_) { return null; }
  }

  // Saves anteriores não identificam o servidor. Nunca são enviados
  // automaticamente, mas ficam disponíveis para exportação e recuperação.
  function backupLegacy() {
    if (!username) return;
    try {
      const keys = [C.SAVE_STORAGE_KEY + ":account:" + encodeURIComponent(username.toLowerCase()), C.SAVE_STORAGE_KEY];
      for (const key of keys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const data = JSON.parse(raw);
        if (String(data.accountName || "").toLowerCase() === username.toLowerCase()) {
          backupLocal(data);
          break;
        }
      }
    } catch (_) {}
  }

  async function checkBackendHealth() {
    try {
      const res = await apiFetch("/health", { method: "GET" });
      onlineMode = Boolean(res && res.ok);
      if (onlineMode && token) {
        if (syncBlocked) setStatus("offline", "Conflito: salve uma cópia e recarregue");
        else if (!cloudLoaded) setStatus("offline", "Nuvem não carregada — progresso só local");
        else setStatus("online", username || "Nuvem");
      } else if (onlineMode) {
        setStatus("offline", "Visitante");
      } else {
        setStatus("offline", "Local");
      }
    } catch (_) {
      onlineMode = false;
      setStatus("offline", "Local");
    }
    return onlineMode;
  }

  async function loginOrRegister(mode, user, pass, customUrl) {
    if (customUrl) setBackendUrl(customUrl);
    const endpoint = mode === "register" ? "/auth/register" : "/auth/login";
    const data = await apiFetch(endpoint, {
      method: "POST",
      body: JSON.stringify({ username: user, password: pass })
    });
    token = data.token;
    username = data.username;
    cloudLoaded = false;
    cloudRevision = null;
    syncBlocked = false;
    onlineMode = true;
    localStorage.setItem(C.TOKEN_STORAGE_KEY, token);
    localStorage.setItem("ss_idle_username", username);
    setStatus("online", username);
    return data;
  }

  function authGate() {
    return (typeof window !== "undefined" && (window.SSAuthGate || window.AuthGate)) || null;
  }

  function logout() {
    token = "";
    username = "";
    cloudLoaded = false;
    cloudRevision = null;
    syncBlocked = false;
    localStorage.removeItem(C.TOKEN_STORAGE_KEY);
    localStorage.removeItem("ss_idle_username");
    setStatus("offline", onlineMode ? "Visitante" : "Local");
  }

  /**
   * Encerra a sessão DE VERDADE: limpa token/cookie e sai da página do jogo.
   * Regra do produto: não existe jogar como convidado — antes, "Sair" só
   * apagava o token e o jogo continuava rodando como "Visitante-XXXX" com o
   * personagem da conta (e o mesmo acontecia com sessão expirada/revogada).
   */
  let sessionEnded = false;
  function endSession(reason = "") {
    if (sessionEnded) return;
    sessionEnded = true;
    logout();
    const G = authGate();
    if (G && typeof G.logout === "function") G.logout();
    try {
      if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("ss:session-ended", { detail: { reason } }));
      }
    } catch (_) {}
    const target = G && typeof G.authUrl === "function" ? G.authUrl("login") : "/?entrar=1";
    try {
      if (reason && typeof sessionStorage !== "undefined") sessionStorage.setItem("ss_session_end_reason", String(reason));
    } catch (_) {}
    if (G && typeof G.showGate === "function") {
      try { G.showGate(reason || "Você saiu da conta. Entre novamente para jogar."); } catch (_) {}
    }
    if (window.location && typeof window.location.replace === "function") window.location.replace(target);
  }

  function isSessionEnded() {
    return sessionEnded;
  }

  // "Sair" em outra aba do mesmo navegador apaga o token: esta aba também sai.
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (e) => {
      if (e && e.key === C.TOKEN_STORAGE_KEY && !e.newValue && token) endSession("Você saiu da conta em outra aba.");
    });
  }

  // Renova a sessão ao abrir o jogo (tokens valem 30 dias). Roda ANTES de
  // fixar a sessão em memória, para a troca de token não bloquear os saves.
  async function refreshSession() {
    if (!token) return;
    try {
      const res = await apiFetch("/auth/refresh", { method: "POST", body: "{}" });
      if (res && res.renewed && res.token) {
        token = res.token;
        localStorage.setItem(C.TOKEN_STORAGE_KEY, token);
        if (authGate() && authGate().setSessionCookie) authGate().setSessionCookie(token);
      }
    } catch (err) {
      if (err && err.status === 401) {
        // Sessão expirada/encerrada (ex.: senha trocada em outro aparelho).
        endSession("Sua sessão expirou. Entre novamente para continuar.");
      }
    }
  }

  async function changePassword(currentPassword, newPassword) {
    const res = await apiFetch("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword })
    });
    if (res && res.token) {
      // As outras sessões caem; esta continua com o token novo. A identidade
      // (conta + servidor) é a mesma, então o save em memória continua válido.
      const wasBound = boundSession === sessionKey();
      token = res.token;
      localStorage.setItem(C.TOKEN_STORAGE_KEY, token);
      if (authGate() && authGate().setSessionCookie) authGate().setSessionCookie(token);
      if (wasBound) boundSession = sessionKey();
    }
    return res;
  }

  // Campos que o servidor pode corrigir (progresso impossível, nome reservado,
  // abates de PvP). Mapa/posição ficam com o motor do jogo.
  const CORRECTABLE = ["level", "xp", "xpToNext", "gold", "fragments", "characters", "stars", "saintId", "awakening", "playerName", "pvpKills",
    "equipment", "inventory", "materials", "consumables", "craftStats", "abyssRelics"];
  const CORRECTION_LABELS = { equipment: "equipamentos", inventory: "mochila", materials: "materiais", consumables: "poções", craftStats: "forja", abyssRelics: "Relíquias da Torre" };
  function applyServerCorrections(state, corrections) {
    if (!state || !corrections || typeof corrections !== "object") return [];
    const changed = [];
    for (const k of CORRECTABLE) {
      if (!Object.prototype.hasOwnProperty.call(corrections, k)) continue;
      state[k] = corrections[k];
      if (k !== "pvpKills" && k !== "xpToNext" && k !== "craftStats" && k !== "abyssRelics") changed.push(CORRECTION_LABELS[k] || k);
    }
    if (changed.length) {
      saveLocal(state);
      try {
        if (window.GameLog) window.GameLog("O servidor ajustou seu progresso para o valor válido (" + changed.join(", ") + ").", "warn");
        if (window.GameUI && typeof window.GameUI.renderAll === "function") window.GameUI.renderAll();
      } catch (_) {}
    }
    return changed;
  }

  async function initializeProgress() {
    await refreshSession();
    boundSession = sessionKey();
    const local = loadLocal();
    if (!token) return local;
    const currentSession = sessionKey();
    backupLegacy();
    try {
      const cloud = await loadCloudSave();
      if (!cloud.saveData) {
        // Save local mais antigo que a conta = de uma conta apagada com o mesmo
        // nome (reset geral do mundo). Guarda uma cópia e começa do zero.
        if (isStaleLocal(local, cloud.accountCreatedAt)) {
          backupLocal(local);
          return null;
        }
        return local;
      }
      // A conta na nuvem é a fonte de verdade, não o relógio do navegador.
      // Guarde um eventual progresso local divergente sem mesclá-lo.
      if (local && JSON.stringify(local) !== JSON.stringify(cloud.saveData) && !backupLocal(local)) {
        syncBlocked = true;
        setStatus("offline", "Sem espaço para preservar cópia local — exporte seu progresso");
        return local;
      }
      rememberRevision(cloudRevision);
      return cloud.saveData;
    } catch (err) {
      if (currentSession !== sessionKey()) throw err;
      cloudLoaded = false;
      setStatus("offline", "Nuvem indisponível — progresso só local");
      return local;
    }
  }

  // ===== Registro de abates (anti-trapaça etapa 3b) =====
  // Cada abate vai para uma fila e é enviado em lote ao servidor (a cada ~10 s
  // e sempre antes de salvar). O servidor confere monstro/mapa/respawn e só
  // aceita no save o XP, ouro e drops que esses abates permitem.
  const KILL_QUEUE_MAX = 3000;
  let killQueue = [];
  let killFlushing = null;
  function reportKill(kill) {
    if (!token || !kill || !kill.m || !kill.r) return;
    if (killQueue.length >= KILL_QUEUE_MAX) killQueue.shift();
    const k = { m: String(kill.m), r: String(kill.r), t: Math.round(Number(kill.t) || Date.now()) };
    if (kill.b500) k.b500 = 1;
    // Torre do Abismo: id da execução + tipo do inimigo (normal/elite/miniBoss/boss)
    if (kill.rf) { k.rf = String(kill.rf).slice(0, 40); k.rk = String(kill.rk || "normal").slice(0, 12); }
    // Masmorra (r8): id da run — o servidor valida pelo plano
    if (kill.dg) k.dg = String(kill.dg).slice(0, 40);
    killQueue.push(k);
  }
  async function flushKills(opts = null) {
    if (!token || !cloudLoaded || syncBlocked) return null;
    if (killFlushing) { try { await killFlushing; } catch (_) {} }
    if (!killQueue.length) return null;
    const batch = killQueue.splice(0, 600);
    const body = JSON.stringify({ kills: batch });
    killFlushing = apiFetch("/kills", { method: "POST", body, keepalive: Boolean(opts && opts.keepalive && body.length < 60000) })
      .catch((err) => {
        // Sem internet/servidor: devolve à fila (4xx = lote recusado, descarta)
        if (!err || !err.status || err.status >= 500 || err.status === 429) killQueue = batch.concat(killQueue).slice(-KILL_QUEUE_MAX);
        return null;
      });
    try { return await killFlushing; } finally { killFlushing = null; }
  }
  if (typeof setInterval === "function") {
    setInterval(() => { if (killQueue.length) flushKills().catch(() => {}); }, 10000);
  }
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pagehide", () => { if (killQueue.length) flushKills({ keepalive: true }).catch(() => {}); });
  }

  async function saveProgress(state, silent = true, opts = null) {
    if ((boundSession !== null && boundSession !== sessionKey()) ||
        (username && state.accountName && String(state.accountName).toLowerCase() !== username.toLowerCase())) {
      setStatus("offline", "Conta ou servidor mudou — recarregue antes de salvar");
      return { saved: "none", error: "Estado pertence a outra conta." };
    }
    saveLocal(state);
    if (!token) {
      if (!silent) setStatus("offline", onlineMode ? "Visitante (Local)" : "Salvo Local");
      return { saved: "local" };
    }
    // Jamais envie estado inicial quando a leitura da nuvem falhou.
    if (!cloudLoaded || syncBlocked) {
      setStatus("offline", syncBlocked ? "Conflito: salve uma cópia e recarregue" : "Nuvem não carregada — progresso só local");
      return { saved: "local", error: "Nuvem não sincronizada. Exporte o progresso local e recarregue." };
    }
    const snapshot = JSON.parse(JSON.stringify(state));
    const currentSession = sessionKey();
    const run = async () => {
      if (syncBlocked || currentSession !== sessionKey()) return { saved: "local", error: "Sincronização interrompida." };
      try {
        setStatus("syncing", "Salvando...");
        // Abates antes do save: o servidor precisa deles para aceitar o XP/ouro.
        while (killQueue.length) { const before = killQueue.length; await flushKills(opts); if (killQueue.length >= before) break; }
        if (killQueue.length) {
          // Abates não chegaram ao servidor: salvar agora cortaria o XP/ouro deles.
          setStatus("offline", "Servidor instável — tentando de novo em instantes");
          return { saved: "local", error: "Registro de abates pendente." };
        }
        const bodyStr = JSON.stringify({ saveData: snapshot, expectedServerTime: cloudRevision, sessionId: navSessionId });
        const useKeepalive = Boolean(opts && opts.keepalive && bodyStr.length < 60000);
        const res = await apiFetch("/save", {
          method: "POST",
          body: bodyStr,
          keepalive: useKeepalive
        });
        if (currentSession !== sessionKey()) return { saved: "local", error: "Sessão alterada durante a sincronização." };
        cloudRevision = res.serverTime;
        rememberRevision(cloudRevision);
        if (res.corrections) applyServerCorrections(state, res.corrections);
        lastCloudSync = new Date(res.serverTime || Date.now()).toLocaleTimeString();
        onlineMode = true;
        setStatus("online", username);
        return { saved: "cloud", serverTime: res.serverTime };
      } catch (err) {
        if (err.status === 409) {
          // 409 = outra sessão escreveu na conta (outra aba/aparelho). A MESMA
          // aba nunca recebe 409 em corrida com resgate/forja/offline: o
          // servidor aceita revision velha quando o saveAuthor é a própria
          // sessão (header sessionId no corpo do save).
          syncBlocked = true;
        }
        setStatus("offline", syncBlocked ? "Conflito: salve uma cópia e recarregue" : "Cache Local");
        return { saved: "local", error: err.message };
      }
    };
    const result = saveQueue.then(run, run);
    saveQueue = result.catch(() => {});
    return result;
  }

  async function loadCloudSave() {
    if (!token) throw new Error("Faça login para carregar da nuvem.");
    const currentSession = sessionKey();
    cloudLoaded = false;
    await saveQueue;
    if (currentSession !== sessionKey()) throw new Error("A conta ou o servidor mudou.");
    const res = await apiFetch("/save", { method: "GET" });
    if (currentSession !== sessionKey()) throw new Error("A conta ou o servidor mudou.");
    if (!res || !Object.prototype.hasOwnProperty.call(res, "saveData") ||
        (res.saveData !== null && (typeof res.saveData !== "object" || Array.isArray(res.saveData) ||
          (!Number.isFinite(Number(res.saveData.level)) && typeof res.saveData.regionId !== "string") ||
          !Number.isFinite(res.serverTime)))) {
      throw new Error("Resposta de salvamento inválida; sincronização bloqueada.");
    }
    cloudRevision = res.saveData ? res.serverTime : null;
    cloudLoaded = true;
    syncBlocked = false;
    return res;
  }

  async function claimOfflineProgress(localState) {
    const minSec = (window.OfflineSystem && window.OfflineSystem.MIN_OFFLINE_SEC) || 15;
    // Se autenticado no backend, o servidor simula a caça real e persiste autoritativamente
    if (token) {
      if (!cloudLoaded || syncBlocked) return null;
      try {
        const res = await apiFetch("/offline-progress", { method: "POST", body: JSON.stringify({ sessionId: navSessionId }) });
        if (res && res.elapsedSeconds >= minSec) {
          if (cloudLoaded && Number.isFinite(res.serverTime)) {
            cloudRevision = res.serverTime;
            rememberRevision(cloudRevision);
          }
          if (localState && res.saveData && typeof res.saveData === "object") {
            Object.assign(localState, res.saveData);
            saveLocal(localState);
          }
          return Object.assign({ source: "server" }, res, { alreadyApplied: Boolean(res.saveData) });
        }
        return null;
      } catch (_) {
        // fallback local abaixo apenas se o servidor não respondeu
      }
    }

    // Fallback local usando exatamente a mesma engine real de caça (OfflineSystem)
    if (localState && localState.lastSavedAt) {
      const elapsedSec = Math.floor((Date.now() - localState.lastSavedAt) / 1000);
      if (elapsedSec >= minSec) {
        if (window.OfflineSystem && typeof window.OfflineSystem.simulateAndApply === "function") {
          const sim = window.OfflineSystem.simulateAndApply(localState, elapsedSec);
          if (sim) {
            saveLocal(localState);
            return Object.assign({ source: "local" }, sim, { alreadyApplied: true });
          }
        }
      }
    }
    return null;
  }

  // Nível efetivo: a progressão compartilhada vive em state.level, mas saves
  // antigos podem ter só characters[saintId].level atualizado. Usa o maior.
  function resolveLevel(state) {
    if (!state) return 1;
    const sid = state.saintId || "pegasus";
    const entry = state.characters && state.characters[sid] ? state.characters[sid] : null;
    const a = Math.floor(Number(state.level) || 0);
    const b = Math.floor(Number(entry && entry.level) || 0);
    return Math.max(1, a, b);
  }

  function buildLocalLeaderboard(category, state) {
    const pz = (state && state.proezasByChar && state.proezasByChar[state.saintId]) || {};
    const MAXSK = (window.ProezaSystem && window.ProezaSystem.MAX_LEVEL) || 5;
    const TREEC = (window.ProezaSystem && window.ProezaSystem.TREE) || null;
    const treeAlloc = (TREEC && state && state.proezaTreeByChar && state.proezaTreeByChar[state.saintId]) || null;
    const getSk = (id) => {
      if (treeAlloc) {
        const lv = TREEC.levelFromAlloc(treeAlloc, id);
        if (lv > 0) return Math.min(MAXSK, lv);
      }
      return Math.max(1, Math.min(MAXSK, Number((pz[id] && pz[id].level) || 1)));
    };
    const selfRow = {
      rank: 1,
      name: (state?.playerName || "Cavaleiro") + " (Você)",
      account: username || "Convidado",
      saintId: state?.saintId || "pegasus",
      level: resolveLevel(state),
      cosmoLevel: getSk("pro_fluxo"),
      attackSpeedLevel: getSk("pro_folego"),
      meleeLevel: getSk("pro_pressao"),
      shieldingLevel: getSk("pro_guarda"),
      dodgeLevel: getSk("pro_contra_ataque")
    };
    const fieldMap = {
      level: "level",
      cosmo: "cosmoLevel",
      attackSpeed: "attackSpeedLevel",
      melee: "meleeLevel",
      shielding: "shieldingLevel",
      dodge: "dodgeLevel"
    };
    const field = fieldMap[category] || "level";
    const rows = [
      selfRow,
      { name: "Shiryu_Rozan", saintId: "dragon", level: Math.max(4, resolveLevel(state) + 2), cosmoLevel: 18, attackSpeedLevel: 16, meleeLevel: 24, shieldingLevel: 26, dodgeLevel: 14 },
      { name: "Hyoga_Siberia", saintId: "cygnus", level: Math.max(3, resolveLevel(state) + 1), cosmoLevel: 24, attackSpeedLevel: 19, meleeLevel: 18, shieldingLevel: 15, dodgeLevel: 22 },
      { name: "Ikki_Fenix", saintId: "phoenix", level: resolveLevel(state) + 5, cosmoLevel: 27, attackSpeedLevel: 23, meleeLevel: 25, shieldingLevel: 19, dodgeLevel: 20 }
    ].map((r) => ({ ...r, value: r[field] || 1 }));
    rows.sort((a, b) => b.value - a.value || b.level - a.level);
    return rows.map((r, i) => ({ ...r, rank: i + 1 }));
  }

  async function fetchLeaderboard(category = "level", limit = 50, state = null) {
    const cat = category || "level";
    if (onlineMode) {
      try {
        const res = await apiFetch(`/leaderboard?category=${encodeURIComponent(cat)}&limit=${Number(limit) || 50}`, { method: "GET" });
        return {
          category: res.category || cat,
          categoryLabel: res.categoryLabel || cat,
          leaderboard: res.leaderboard || [],
          myRank: res.myRank || null,
          serverStats: res.serverStats || null
        };
      } catch (_) {}
    }
    return {
      category: cat,
      categoryLabel: cat,
      leaderboard: buildLocalLeaderboard(cat, state),
      myRank: null,
      serverStats: null
    };
  }

  async function fetchMmoChannel(state, category = "level") {
    if (onlineMode) {
      try {
        const ws = window.WorldSync && window.WorldSync.getStatus ? window.WorldSync.getStatus() : null;
        const rt = window.GameEngine && window.GameEngine.getPlayerRuntime ? window.GameEngine.getPlayerRuntime() : null;
        const map = window.GameEngine && window.GameEngine.getCurrentMap ? window.GameEngine.getCurrentMap() : null;
        const [pres, lb] = await Promise.all([
          apiFetch("/presence", {
            method: "POST",
            body: JSON.stringify({
              name: state.playerName,
              account: username || (window.WorldSync && window.WorldSync.getStatus ? window.WorldSync.getStatus().account : "") || state.accountName || "Convidado",
              saintId: state.saintId,
              level: resolveLevel(state),
              stars: state.stars || 1,
              regionId: (map && map.id) || state.regionId || "sanctuary_athena",
              channel: ws ? ws.channel : 1,
              x: rt ? Math.round(rt.x) : 0,
              y: rt ? Math.round(rt.y) : 0,
              dir: rt ? rt.facing || 0 : 0,
              hp: rt ? Math.round(rt.hp) : 0,
              maxHp: rt ? Math.round(rt.maxHp) : 1
            })
          }),
          fetchLeaderboard(category, 50, state)
        ]);
        return {
          players: pres.players || [],
          leaderboard: lb.leaderboard || [],
          myRank: lb.myRank || null,
          category: lb.category || category
        };
      } catch (_) {
        // fallback simulado de canal MMO
      }
    }

    const selfRow = { name: state.playerName + " (Você)", account: username || "Convidado", saintId: state.saintId, level: resolveLevel(state), regionId: state.regionId };
    return { players: [selfRow], leaderboard: buildLocalLeaderboard(category, state), myRank: null, category };
  }

  // ===== Mundo compartilhado (instâncias/canais) =====
  async function syncWorld(payload = {}) {
    if (!onlineMode) {
      // Tenta reconectar silenciosamente; sem backend o jogo continua local.
      throw new Error("Servidor indisponível");
    }
    return apiFetch("/world/sync", {
      method: "POST",
      body: JSON.stringify(payload || {})
    });
  }

  async function attackPeer(payload = {}) {
    if (!onlineMode) return { ok: false, error: "Servidor indisponível" };
    return apiFetch("/world/attack", { method: "POST", body: JSON.stringify(payload) });
  }

  async function castPeerFx(payload = {}) {
    if (!onlineMode) return { ok: false };
    return apiFetch("/world/cast", { method: "POST", body: JSON.stringify(payload) });
  }

  async function leaveWorld(payload = {}) {
    if (!onlineMode) return null;
    try {
      return await apiFetch("/world/leave", {
        method: "POST",
        keepalive: true,
        body: JSON.stringify(payload || {})
      });
    } catch (_) {
      return null;
    }
  }

  async function fetchWorldChannels(mapId) {
    try {
      return await apiFetch(`/world/channels?mapId=${encodeURIComponent(mapId || "sanctuary_athena")}`, { method: "GET" });
    } catch (_) {
      return null;
    }
  }

  const localChatStore = {
    general: [{ name: "Grande Mestre", text: "Bem-vindo ao Santuário! Elevem seu Cosmo!", channel: "general", ts: Date.now() }],
    help: [{ name: "Marin", text: "Canal Help: tire dúvidas sobre regiões, armaduras e Bot!", channel: "help", ts: Date.now() }],
    trade: [{ name: "Kiki", text: "Canal de Trocas: procure ou anuncie itens com outros jogadores!", channel: "trade", ts: Date.now() }]
  };

  async function sendChat(name, text, channel = "general") {
    const ch = ["general", "help", "trade"].includes(channel) ? channel : "general";
    if (onlineMode) {
      try {
        return await apiFetch("/chat", {
          method: "POST",
          body: JSON.stringify({ name, text, channel: ch })
        });
      } catch (_) {}
    }
    localChatStore[ch].push({ name, text, channel: ch, ts: Date.now() });
    if (localChatStore[ch].length > 35) localChatStore[ch] = localChatStore[ch].slice(-35);
    return { channel: ch, messages: localChatStore[ch] };
  }

  async function fetchChat(channel = "general") {
    const ch = ["general", "help", "trade"].includes(channel) ? channel : "general";
    if (onlineMode) {
      try {
        return await apiFetch(`/chat?channel=${encodeURIComponent(ch)}`, { method: "GET" });
      } catch (_) {}
    }
    return { channel: ch, messages: localChatStore[ch] };
  }

  function exportJson(state) {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `saint-seiya-idle-save-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const lastTelemetryAt = { bot: 0, hit: 0, skill: 0 };

  function reportBotAction(actionType, payload = {}) {
    if (!onlineMode || !token) return;
    const now = Date.now();
    if (now - lastTelemetryAt.bot < 450) return;
    lastTelemetryAt.bot = now;
    apiFetch("/bot/action", {
      method: "POST",
      body: JSON.stringify({ actionType, ...payload })
    }).catch(() => {});
  }

  async function validateFragmentDrop(fragmentId, qty, monsterId, regionId) {
    if (!onlineMode || !token) return null;
    try {
      return await apiFetch("/characters/drop-validate", {
        method: "POST",
        body: JSON.stringify({ fragmentId, qty, monsterId, regionId })
      });
    } catch (_) {
      return null;
    }
  }

  async function unlockCharacterRemote(charId) {
    if (!onlineMode || !token) return null;
    return apiFetch("/characters/unlock", {
      method: "POST",
      body: JSON.stringify({ charId })
    });
  }

  async function evolveCharacterRemote(charId) {
    if (!onlineMode || !token) return null;
    return apiFetch("/characters/evolve", {
      method: "POST",
      body: JSON.stringify({ charId })
    });
  }

  /** Torre do Abismo: o servidor cobra a recarga e libera os abates da execução. */
  async function riftStartRemote(payload) {
    if (!onlineMode || !token) return null;
    return apiFetch("/rift/start", { method: "POST", body: JSON.stringify(payload || {}) });
  }

  async function riftFinishRemote(payload) {
    if (!onlineMode || !token) return null;
    try { await flushKills(); } catch (_) {}
    return apiFetch("/rift/finish", { method: "POST", body: JSON.stringify(payload || {}) });
  }

  async function riftRelicUpgradeRemote(id) {
    if (!onlineMode || !token) return null;
    return apiFetch("/rift/relic/upgrade", { method: "POST", body: JSON.stringify({ id }) });
  }

  async function craftRemote(payload) {
    if (!onlineMode || !token) return null;
    return apiFetch("/craft/forge", {
      method: "POST",
      body: JSON.stringify(payload || {})
    });
  }

  async function upgradeRarityRemote(itemId) {
    if (!onlineMode || !token) return null;
    return apiFetch("/craft/upgrade-rarity", {
      method: "POST",
      body: JSON.stringify({ itemId })
    });
  }

  async function enhanceItemRemote(itemId) {
    if (!onlineMode || !token) return null;
    return apiFetch("/craft/enhance", {
      method: "POST",
      body: JSON.stringify({ itemId })
    });
  }

  async function transmuteMaterialRemote(setId, fromTier, count = 1) {
    if (!onlineMode || !token) return null;
    return apiFetch("/craft/transmute", {
      method: "POST",
      body: JSON.stringify({ setId, fromTier, count })
    });
  }

  async function craftSurplusRemote(setId, mode) {
    if (!onlineMode || !token) return null;
    return apiFetch("/craft/surplus", {
      method: "POST",
      body: JSON.stringify({ setId, mode })
    });
  }

  async function confirmTalentsRemote(charId, draftAdditions) {
    if (!onlineMode || !token) return null;
    const res = await apiFetch("/talents/confirm", {
      method: "POST",
      body: JSON.stringify({ charId, draftAdditions, sessionId: navSessionId })
    });
    if (res && cloudLoaded && Number.isFinite(res.serverTime)) {
      cloudRevision = res.serverTime;
      rememberRevision(cloudRevision);
    }
    return res;
  }

  async function claimQuestRemote() {
    if (!onlineMode || !token) return null;
    const res = await apiFetch("/quests/claim", {
      method: "POST",
      body: JSON.stringify({ sessionId: navSessionId })
    });
    if (res && cloudLoaded && Number.isFinite(res.serverTime)) {
      cloudRevision = res.serverTime;
      rememberRevision(cloudRevision);
    }
    return res;
  }

  async function resetTalentsRemote(charId) {
    if (!onlineMode || !token) return null;
    const res = await apiFetch("/talents/reset", {
      method: "POST",
      body: JSON.stringify({ charId, sessionId: navSessionId })
    });
    if (res && cloudLoaded && Number.isFinite(res.serverTime)) {
      cloudRevision = res.serverTime;
      rememberRevision(cloudRevision);
    }
    return res;
  }

  function reportCombatHit(charId, stance, damage) {
    if (!onlineMode || !token) return;
    const now = Date.now();
    // Mesmo piso do servidor (/api/combat/hit: max(750, intervalo×800) ms) + folga:
    // com buffs de velocidade o golpe básico sai mais rápido que isso e o envio
    // anterior (450 ms) gerava 429 em sequência no console. É só telemetria,
    // então basta não enviar acima do ritmo aceito.
    const CMgr = window.CombatManager;
    const intervalSec = CMgr && CMgr.getAttackIntervalSec ? Number(CMgr.getAttackIntervalSec(charId)) || 2 : 2;
    const minGapMs = Math.max(750, Math.round(intervalSec * 800)) + 120;
    if (now - lastTelemetryAt.hit < minGapMs) return;
    lastTelemetryAt.hit = now;
    apiFetch("/combat/hit", {
      method: "POST",
      body: JSON.stringify({ charId, stance, damage })
    }).catch(() => {});
  }

  function reportCombatSkill(charId, slot) {
    if (!onlineMode || !token) return;
    const now = Date.now();
    if (now - lastTelemetryAt.skill < 450) return;
    lastTelemetryAt.skill = now;
    apiFetch("/combat/skill", {
      method: "POST",
      body: JSON.stringify({ charId, slot })
    }).catch(() => {});
  }

  async function dungeonStateRemote() {
    if (!onlineMode || !token) return null;
    try {
      const res = await apiFetch("/dungeon", { method: "GET" });
      return res && res.ok !== false ? res : null;
    } catch (_) { return null; }
  }
  async function dungeonStartRemote(dungeonId) {
    if (!onlineMode || !token) return { ok: false, error: "offline" };
    try {
      return await apiFetch("/dungeon/start", { method: "POST", body: JSON.stringify({ dungeonId, sessionId: navSessionId }) });
    } catch (err) { return { ok: false, error: err && err.message }; }
  }
  async function dungeonFinishRemote(dgId) {
    if (!onlineMode || !token) return { ok: false, error: "offline" };
    try {
      const res = await apiFetch("/dungeon/finish", { method: "POST", body: JSON.stringify({ dgId, sessionId: navSessionId }) });
      if (res && cloudLoaded && Number.isFinite(res.serverTime)) { cloudRevision = res.serverTime; rememberRevision(cloudRevision); }
      return res;
    } catch (err) { return { ok: false, error: err && err.message }; }
  }
  async function getContractRemote() {
    if (!onlineMode || !token) return null;
    try {
      const res = await apiFetch("/contract", { method: "GET" });
      return res || null;
    } catch (_) { return null; }
  }
  async function claimContractRemote() {
    if (!onlineMode || !token) return { ok: false, error: "offline" };
    try {
      const res = await apiFetch("/contract/claim", { method: "POST", body: JSON.stringify({ sessionId: navSessionId }) });
      if (res && cloudLoaded && Number.isFinite(res.serverTime)) { cloudRevision = res.serverTime; rememberRevision(cloudRevision); }
      return res;
    } catch (err) { return { ok: false, error: err && err.message }; }
  }

  return {
    checkBackendHealth,
    dungeonStateRemote,
    dungeonStartRemote,
    dungeonFinishRemote,
    getContractRemote,
    claimContractRemote,
    loginOrRegister,
    logout,
    endSession,
    isSessionEnded,
    saveLocal,
    loadLocal,
    isStaleLocal,
    initializeProgress,
    loadBackup,
    backupLocal,
    saveProgress,
    changePassword,
    loadCloudSave,
    claimOfflineProgress,
    fetchMmoChannel,
    syncWorld,
    attackPeer,
    castPeerFx,
    leaveWorld,
    fetchWorldChannels,
    fetchLeaderboard,
    sendChat,
    fetchChat,
    reportBotAction,
    reportCombatHit,
    reportCombatSkill,
    validateFragmentDrop,
    reportKill,
    flushKills,
    riftStartRemote,
    riftFinishRemote,
    riftRelicUpgradeRemote,
    unlockCharacterRemote,
    evolveCharacterRemote,
    craftRemote,
    upgradeRarityRemote,
    enhanceItemRemote,
    transmuteMaterialRemote,
    craftSurplusRemote,
    claimQuestRemote,
    confirmTalentsRemote,
    resetTalentsRemote,
    exportJson,
    setBackendUrl,
    getAuthState: () => ({ token, username, backendUrl, onlineMode, lastCloudSync }),
    onStatusChange: (cb) => { statusCb = cb; }
  };
})();
