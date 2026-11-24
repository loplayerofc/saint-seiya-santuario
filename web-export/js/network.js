window.NetworkSync = (function () {
  const C = window.SSConfig;
  let token = localStorage.getItem(C.TOKEN_STORAGE_KEY) || "";
  let username = localStorage.getItem("ss_idle_username") || "";
  let backendUrl = localStorage.getItem(C.BACKEND_URL_KEY) || "/api";
  let onlineMode = false;
  let lastCloudSync = null;
  let statusCb = null;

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
    backendUrl = (url || "/api").trim();
    localStorage.setItem(C.BACKEND_URL_KEY, backendUrl);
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
      if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
      return data;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  function saveLocal(state) {
    try {
      state.lastSavedAt = Date.now();
      localStorage.setItem(C.SAVE_STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(C.SAVE_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  async function checkBackendHealth() {
    try {
      const res = await apiFetch("/health", { method: "GET" });
      onlineMode = Boolean(res && res.ok);
      if (onlineMode && token) {
        setStatus("online", username || "Nuvem");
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
    onlineMode = true;
    localStorage.setItem(C.TOKEN_STORAGE_KEY, token);
    localStorage.setItem("ss_idle_username", username);
    setStatus("online", username);
    return data;
  }

  function logout() {
    token = "";
    username = "";
    localStorage.removeItem(C.TOKEN_STORAGE_KEY);
    localStorage.removeItem("ss_idle_username");
    setStatus("offline", onlineMode ? "Visitante" : "Local");
  }

  async function saveProgress(state, silent = true) {
    saveLocal(state);
    if (!token) {
      if (!silent) setStatus("offline", onlineMode ? "Visitante (Local)" : "Salvo Local");
      return { saved: "local" };
    }
    try {
      setStatus("syncing", "Salvando...");
      const res = await apiFetch("/save", {
        method: "POST",
        body: JSON.stringify({ saveData: state })
      });
      lastCloudSync = new Date(res.serverTime || Date.now()).toLocaleTimeString();
      onlineMode = true;
      setStatus("online", username);
      return { saved: "cloud", serverTime: res.serverTime };
    } catch (err) {
      setStatus("offline", "Cache Local");
      return { saved: "local", error: err.message };
    }
  }

  async function loadCloudSave() {
    if (!token) throw new Error("Faça login para carregar da nuvem.");
    const res = await apiFetch("/save", { method: "GET" });
    return res;
  }

  async function claimOfflineProgress(localState) {
    // Se autenticado no backend, o servidor calcula o progresso offline com relógio autoritativo
    if (token) {
      try {
        const res = await apiFetch("/offline-progress", { method: "POST" });
        if (res && res.elapsedSeconds >= 30) {
          return { source: "server", ...res };
        }
        return null;
      } catch (_) {
        // fallback local abaixo
      }
    }

    // Fallback local quando rodando estático sem backend
    if (localState && localState.lastSavedAt) {
      const elapsedSec = Math.floor((Date.now() - localState.lastSavedAt) / 1000);
      if (elapsedSec >= 45) {
        const capped = Math.min(elapsedSec, 12 * 3600);
        const regionBonus = localState.regionId === "queen_island" ? 2.6 : (localState.regionId === "twelve_houses" ? 2.1 : (localState.regionId === "death_forest" ? 1.5 : 1.0));
        const levelMult = 1 + (localState.level || 1) * 0.18;
        const goldEarned = Math.max(10, Math.floor((capped / 12) * regionBonus * levelMult));
        const xpEarned = Math.max(12, Math.floor((capped / 10) * regionBonus * levelMult));
        const shardsEarned = Math.floor(capped / 600);
        return {
          source: "local",
          elapsedSeconds: capped,
          goldEarned,
          xpEarned,
          shardsEarned
        };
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
    exportJson,
    setBackendUrl,
    getAuthState: () => ({ token, username, backendUrl, onlineMode, lastCloudSync }),
    onStatusChange: (cb) => { statusCb = cb; }
  };
})();
