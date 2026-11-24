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
    if (token) headers["Authorization"] = "Bearer " + token;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(getApiBase() + path, Object.assign({}, options, { headers, signal: ctrl.signal }));
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const error = new Error(data.error || ("HTTP " + res.status));
        error.status = res.status;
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

  async function initializeProgress() {
    boundSession = sessionKey();
    const local = loadLocal();
    if (!token) return local;
    const currentSession = sessionKey();
    backupLegacy();
    try {
      const cloud = await loadCloudSave();
      if (!cloud.saveData) return local;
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
        const bodyStr = JSON.stringify({ saveData: snapshot, expectedServerTime: cloudRevision });
        const useKeepalive = Boolean(opts && opts.keepalive && bodyStr.length < 60000);
        const res = await apiFetch("/save", {
          method: "POST",
          body: bodyStr,
          keepalive: useKeepalive
        });
        if (currentSession !== sessionKey()) return { saved: "local", error: "Sessão alterada durante a sincronização." };
        cloudRevision = res.serverTime;
        rememberRevision(cloudRevision);
        lastCloudSync = new Date(res.serverTime || Date.now()).toLocaleTimeString();
        onlineMode = true;
        setStatus("online", username);
        return { saved: "cloud", serverTime: res.serverTime };
      } catch (err) {
        if (err.status === 409) syncBlocked = true;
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
        const res = await apiFetch("/offline-progress", { method: "POST" });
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
    const tr = (state && state.trainingByChar && state.trainingByChar[state.saintId]) || (state && state.trainingShared) || {};
    const getSk = (k) => Math.max(1, Number((tr[k] && tr[k].level) || 1));
    const selfRow = {
      rank: 1,
      name: (state?.playerName || "Cavaleiro") + " (Você)",
      account: username || "Convidado",
      saintId: state?.saintId || "pegasus",
      level: resolveLevel(state),
      cosmoLevel: getSk("cosmo"),
      attackSpeedLevel: getSk("attackSpeed"),
      meleeLevel: getSk("melee"),
      shieldingLevel: getSk("shielding"),
      dodgeLevel: getSk("dodge")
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

  async function confirmTalentsRemote(charId, draftAdditions) {
    if (!onlineMode || !token) return null;
    const res = await apiFetch("/talents/confirm", {
      method: "POST",
      body: JSON.stringify({ charId, draftAdditions })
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
      body: JSON.stringify({ charId })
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
    if (now - lastTelemetryAt.hit < 450) return;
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

  return {
    checkBackendHealth,
    loginOrRegister,
    logout,
    saveLocal,
    loadLocal,
    initializeProgress,
    loadBackup,
    backupLocal,
    saveProgress,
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
    unlockCharacterRemote,
    evolveCharacterRemote,
    craftRemote,
    upgradeRarityRemote,
    enhanceItemRemote,
    transmuteMaterialRemote,
    confirmTalentsRemote,
    resetTalentsRemote,
    exportJson,
    setBackendUrl,
    getAuthState: () => ({ token, username, backendUrl, onlineMode, lastCloudSync }),
    onStatusChange: (cb) => { statusCb = cb; }
  };
})();
