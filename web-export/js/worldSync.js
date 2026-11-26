/**
 * Mundo compartilhado — sincronização de jogadores e instâncias (canais).
 *
 * Cada mapa do Santuário possui 5 instâncias:
 *   PvE 1, PvE 2, PvE 3, PvP 1 e PvP 2.
 *
 * Todos os jogadores entram na mesma instância do mapa (não é mais um jogo solo):
 * a posição, o nome do personagem, o nome do invocador (conta) e o nível de cada
 * jogador são enviados ao backend a cada ~260 ms e devolvidos com os demais
 * jogadores daquele mapa + canal.
 */
window.WorldSync = (function () {
  const STORAGE_CHANNEL = "ss_world_channel_v1";
  // Movimento fluido: envia/recebe a cada ~150 ms enquanto há movimento ou
  // outros jogadores no mapa; sozinho e parado, só o batimento a cada 1,1 s.
  const SYNC_INTERVAL_MS = 150;
  const PEER_WATCH_MS = 200;
  const HEARTBEAT_MS = 1100;
  const TICK_MS = 50;
  const STALE_MS = 6000;
  const MAX_CHANNELS = 5;

  const DEFAULT_CHANNELS = [
    { id: 1, type: "pve", label: "PvE 1", short: "P1", pvp: false },
    { id: 2, type: "pve", label: "PvE 2", short: "P2", pvp: false },
    { id: 3, type: "pve", label: "PvE 3", short: "P3", pvp: false },
    { id: 4, type: "pvp", label: "PvP 1", short: "V1", pvp: true },
    { id: 5, type: "pvp", label: "PvP 2", short: "V2", pvp: true }
  ];

  let state = null;
  let channel = readSavedChannel();
  let channelInfo = channelDef(channel);
  let channels = DEFAULT_CHANNELS.map((c) => Object.assign({}, c, { players: 0 }));
  let peers = [];
  let online = false;
  let lastSuccessAt = 0;
  let lastSentAt = 0;
  let lastPos = { x: null, y: null };
  let lastSent = { moving: false, dir: -1, atkSeq: 0, buff: 0 };
  let lastMapId = null;
  let inFlight = false;
  let lastError = "";
  let timer = null;
  let lastReconnectAt = 0;
  let warnedOffline = false;
  let lastChannelSwitchAt = 0;
  let pvpCombatUntil = 0;
  const CHANNEL_SWITCH_COOLDOWN_MS = 10000;
  const listeners = [];
  let initialized = false;

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function readSavedChannel() {
    try {
      const n = Math.floor(Number(localStorage.getItem(STORAGE_CHANNEL)));
      if (n >= 1 && n <= MAX_CHANNELS) return n;
    } catch (_) {}
    return 1;
  }

  function saveChannel(id) {
    try {
      localStorage.setItem(STORAGE_CHANNEL, String(id));
    } catch (_) {}
  }

  function channelDef(id) {
    return DEFAULT_CHANNELS[(Math.max(1, Math.min(MAX_CHANNELS, Math.floor(Number(id) || 1))) - 1)] || DEFAULT_CHANNELS[0];
  }

  function getGuestTag() {
    // Identidade de visitante por ABA (sessionStorage): permite abrir duas abas
    // do mesmo navegador e ver os dois personagens, sem duplicar contas logadas.
    try {
      let tag = sessionStorage.getItem("ss_guest_tag");
      if (!tag) {
        tag = "Visitante-" + Math.random().toString(36).slice(2, 6).toUpperCase();
        sessionStorage.setItem("ss_guest_tag", tag);
      }
      return tag;
    } catch (_) {
      return "Visitante";
    }
  }

  function getAccountName() {
    if (window.NetworkSync && window.NetworkSync.getAuthState) {
      const auth = window.NetworkSync.getAuthState();
      if (auth && auth.username) return String(auth.username);
    }
    // Sem conta: identidade de visitante exclusiva desta aba.
    return getGuestTag();
  }

  function getCharacterName() {
    return (state && state.playerName) || "Cavaleiro";
  }

  function getMapId() {
    const engine = window.GameEngine;
    const map = engine && engine.getCurrentMap ? engine.getCurrentMap() : null;
    return (map && map.id) || (state && state.regionId) || "sanctuary_athena";
  }

  function isPvp() {
    return Boolean(channelInfo && channelInfo.pvp);
  }

  function getPvpLockRemainingSec() {
    const rem = Math.ceil((pvpCombatUntil - Date.now()) / 1000);
    return rem > 0 ? rem : 0;
  }

  function isPvpLocked() {
    return getPvpLockRemainingSec() > 0;
  }

  function markPvpCombat(ms = 10000) {
    pvpCombatUntil = Math.max(pvpCombatUntil, Date.now() + ms);
  }

  function isActive() {
    return online && Date.now() - lastSuccessAt < STALE_MS;
  }

  function getStatus() {
    return {
      channel,
      channelInfo,
      channels,
      peers,
      online: isActive(),
      error: lastError,
      account: getAccountName(),
      character: getCharacterName(),
      mapId: getMapId(),
      pvp: isPvp()
    };
  }

  function notify(reason) {
    const status = getStatus();
    listeners.slice().forEach((cb) => {
      try {
        cb(status, reason);
      } catch (_) {}
    });
  }

  function onChange(cb) {
    if (typeof cb !== "function") return () => {};
    listeners.push(cb);
    return () => {
      const i = listeners.indexOf(cb);
      if (i !== -1) listeners.splice(i, 1);
    };
  }

  function applyPeers(list) {
    peers = Array.isArray(list) ? list : [];
    if (window.GameEngine && window.GameEngine.setPeerPlayers) {
      window.GameEngine.setPeerPlayers(peers);
    }
  }

  function buildPayload() {
    const engine = window.GameEngine;
    const p = engine && engine.getPlayerRuntime ? engine.getPlayerRuntime() : null;
    if (!p) return null;
    return {
      mapId: getMapId(),
      channel,
      name: getCharacterName(),
      account: getAccountName(),
      saintId: (state && state.saintId) || "pegasus",
      level: (state && state.level) || 1,
      stars: (state && state.stars) || 1,
      x: Math.round(p.x || 0),
      y: Math.round(p.y || 0),
      dir: Math.floor(p.facing || 0),
      hp: Math.round(p.hp || 0),
      maxHp: Math.round(p.maxHp || 1),
      moving: Boolean(p.moving),
      atkSeq: Math.max(0, Math.floor(Number(p.atkSeq) || 0)),
      atkDur: Math.round(Math.max(0.08, Math.min(0.6, Number(p.attackAnimDur) || 0.28)) * 1000),
      buff: p.charBuffTimer > 0 ? Math.ceil(p.charBuffTimer) : 0
    };
  }

  function applyResult(res, sentMapId, sentChannel) {
    if (!res || !res.self) return;
    // Descarta respostas atrasadas de um mapa/canal que o jogador já deixou.
    if (sentMapId && sentMapId !== getMapId()) return;
    if (sentChannel && Number(sentChannel) !== channel) return;
    online = true;
    lastSuccessAt = Date.now();
    lastError = "";
    if (res.channel && res.channel.id) {
      channelInfo = Object.assign({}, res.channel);
      if (Number(res.channel.id) !== channel) {
        channel = Number(res.channel.id);
        saveChannel(channel);
      }
    }
    if (Array.isArray(res.channels) && res.channels.length) {
      channels = res.channels;
    } else if (res.channel && res.channel.id) {
      channels = channels.map((c) => (c.id === channel ? Object.assign({}, c, { players: (res.players || []).length + 1 }) : c));
    }
    const mapId = sentMapId || getMapId();
    const enriched = (res.players || []).map((p) => ({
      key: p.key,
      account: p.account || "Convidado",
      name: p.name || "Cavaleiro",
      saintId: p.saintId || "pegasus",
      level: p.level || 1,
      stars: p.stars || 1,
      mapId: p.mapId || mapId,
      regionId: p.mapId || mapId,
      channel: p.channel || channel,
      channelType: p.channelType || channelDef(channel).type,
      x: Number(p.x) || 0,
      y: Number(p.y) || 0,
      dir: Number(p.dir) || 0,
      hp: Number(p.hp) || 0,
      maxHp: Number(p.maxHp) || 1,
      moving: Boolean(p.moving),
      atkSeq: Number(p.atkSeq) || 0,
      atkDur: Number(p.atkDur) || 280,
      charBuffActive: Number(p.buff) > 0,
      charBuffRemaining: Number(p.buff) || 0,
      // Horário do servidor da última posição: base da interpolação.
      updatedAt: Number(p.updatedAt) || 0
    }));
    if (Number.isFinite(Number(res.serverTime)) && window.GameEngine && window.GameEngine.observeServerTime) {
      window.GameEngine.observeServerTime(Number(res.serverTime));
    }
    applyPeers(enriched);
    if (res.inCombatUntil && res.inCombatUntil > Date.now()) {
      pvpCombatUntil = Math.max(pvpCombatUntil, Number(res.inCombatUntil));
    }
    if (Array.isArray(res.fxEvents) && res.fxEvents.length && window.GameEngine && window.GameEngine.onPeerFxEvents) {
      window.GameEngine.onPeerFxEvents(res.fxEvents);
    }
    if (Array.isArray(res.incomingHits) && res.incomingHits.length && window.GameEngine && window.GameEngine.onPeerIncomingHits) {
      window.GameEngine.onPeerIncomingHits(res.incomingHits);
    }
    if (warnedOffline) {
      warnedOffline = false;
      logWorld("🌐 Reconectado ao mundo compartilhado!", "info");
    }
    renderInstanceUi();
    notify("sync");
  }

  function logWorld(text, kind) {
    if (typeof window.GameLog === "function") window.GameLog(text, kind);
  }

  function onFailure(err) {
    online = false;
    lastError = err && err.message ? err.message : "sem conexão";
    if (Date.now() - lastSuccessAt > STALE_MS) {
      if (peers.length) applyPeers([]);
      if (!warnedOffline) {
        warnedOffline = true;
        logWorld("⚠ Sem conexão com o servidor: modo solo até reconectar.", "warn");
      }
    }
    renderInstanceUi();
    notify("error");
  }

  async function tick(force = false) {
    if (!state || !window.GameEngine) return;
    if (!window.NetworkSync || !window.NetworkSync.syncWorld) return;
    if (!online) {
      if (Date.now() - lastReconnectAt > 5000) {
        // Tenta reconectar sozinho quando o servidor volta a responder.
        lastReconnectAt = Date.now();
        if (window.NetworkSync.checkBackendHealth) window.NetworkSync.checkBackendHealth();
      }
      if (Date.now() - lastSentAt < 3000) return; // backoff enquanto offline
    }
    const mapId = getMapId();
    const payload = buildPayload();
    if (!payload) return;

    const now = Date.now();
    const changedMap = mapId !== lastMapId;
    if (changedMap) {
      lastMapId = mapId;
      lastPos = { x: null, y: null };
      applyPeers([]);
      force = true;
    }
    const moved = lastPos.x == null || Math.abs(payload.x - lastPos.x) > 1 || Math.abs(payload.y - lastPos.y) > 1;
    // Parar, virar ou golpear sai na hora: os outros veem o personagem parar no
    // ponto certo (sem "deslizar") e cada golpe do combo aparece uma vez.
    const urgent = payload.moving !== lastSent.moving || payload.dir !== lastSent.dir || payload.atkSeq !== lastSent.atkSeq ||
      (payload.buff > 0) !== (lastSent.buff > 0);
    if (inFlight) return;
    const watching = peers.length > 0;
    const interval = moved || urgent ? SYNC_INTERVAL_MS : (watching ? PEER_WATCH_MS : HEARTBEAT_MS);
    if (!force && now - lastSentAt < interval) return;

    inFlight = true;
    lastSentAt = now;
    lastPos = { x: payload.x, y: payload.y };
    lastSent = { moving: payload.moving, dir: payload.dir, atkSeq: payload.atkSeq, buff: payload.buff };
    try {
      const res = await window.NetworkSync.syncWorld(payload);
      applyResult(res, payload.mapId, payload.channel);
    } catch (err) {
      onFailure(err);
    } finally {
      inFlight = false;
    }
  }

  function setChannel(id, opts = {}) {
    const next = Math.max(1, Math.min(MAX_CHANNELS, Math.floor(Number(id) || 1)));
    if (next === channel) {
      renderInstanceUi();
      return channel;
    }
    if (!opts.force) {
      const lockSec = getPvpLockRemainingSec();
      if (lockSec > 0) {
        logWorld(`⚔️ Em combate PvP! Aguarde ${lockSec}s para trocar de instância.`, "warn");
        return channel;
      }
      const cdRem = Math.ceil((lastChannelSwitchAt + CHANNEL_SWITCH_COOLDOWN_MS - Date.now()) / 1000);
      if (lastChannelSwitchAt > 0 && cdRem > 0) {
        logWorld(`⏳ Aguarde ${cdRem}s para trocar de instância novamente.`, "warn");
        return channel;
      }
      lastChannelSwitchAt = Date.now();
    }
    channel = next;
    channelInfo = channelDef(next);
    saveChannel(next);
    applyPeers([]);
    if (opts.notice !== false && window.GameLog) {
      const def = channelDef(next);
      window.GameLog(`🔀 Você entrou na instância ${def.label} (${def.type.toUpperCase()}) de ${mapName(getMapId())}.`, "info");
    }
    renderInstanceUi();
    notify("channel");
    tick(true);
    return channel;
  }

  function mapName(mapId) {
    if (window.WorldMaps && window.WorldMaps.getMap) {
      const m = window.WorldMaps.getMap(mapId);
      if (m && m.name) return m.name;
    }
    return "Santuário";
  }

  function renderChannelRows() {
    const rows = channels.map((c) => {
      const def = channelDef(c.id);
      const isCurrent = Number(c.id) === channel;
      const pop = Number(c.players || 0);
      const popLabel = c.maxPlayers ? `${pop}/${c.maxPlayers}` : `${pop}`;
      return `<button type="button" class="instance-row ${isCurrent ? "is-current" : ""} ${def.pvp ? "is-pvp" : "is-pve"}" data-instance-id="${def.id}" title="${def.pvp ? "Instância JxP (máx. 20): +100% XP e Drop" : "Instância PvE: apenas monstros"}">
        <span class="inst-type ${def.pvp ? "pvp" : "pve"}">${def.pvp ? "PvP" : "PvE"}</span>
        <span class="inst-name">${escapeHtml(def.label)}</span>
        <span class="inst-pop">👥 ${popLabel}</span>
        ${isCurrent ? '<span class="inst-now">Atual</span>' : ""}
      </button>`;
    });
    return rows.join("");
  }

  function renderInstanceUi() {
    const def = channelDef(channel);
    const pill = el("world-instance-pill");
    if (pill) {
      pill.classList.toggle("is-pvp", def.pvp);
      pill.classList.toggle("is-pve", !def.pvp);
      pill.classList.toggle("is-offline", !isActive());
      const lbl = el("world-instance-label");
      if (lbl) lbl.textContent = def.label;
      const cnt = el("world-instance-count");
      const currentEntry = channels.find((c) => Number(c.id) === channel) || {};
      const pop = Math.max(0, Number(currentEntry.players || 0));
      if (cnt) cnt.textContent = isActive() ? `👥 ${pop}` : "offline";
      const bonusTxt = def.pvp ? " • Bônus PvP: +100% XP e +100% chance de drop" : "";
      pill.title = isActive()
        ? `${mapName(getMapId())} • Instância ${def.label} (${def.pvp ? "PvP" : "PvE"}) • ${pop} jogador(es) na instância${bonusTxt}`
        : "Sem conexão com o servidor — jogando sozinho nesta sessão até reconectar.";
    }

    const html = renderChannelRows();
    document.querySelectorAll("[data-instance-list]").forEach((node) => {
      if (node.dataset.lastHtml !== html) {
        node.dataset.lastHtml = html;
        node.innerHTML = html;
      }
    });
    const titleEl = el("instance-modal-map");
    if (titleEl) titleEl.textContent = mapName(getMapId());
    const wmMapEl = el("world-instances-map");
    if (wmMapEl) wmMapEl.textContent = mapName(getMapId());
    const bonusEl = el("instance-modal-bonus");
    if (bonusEl) {
      bonusEl.innerHTML = def.pvp
        ? '⚔️ Instância <b>PvP</b> ativa: <b>+100% XP</b> e <b>+100% chance de drop</b> por monstro.'
        : '🌿 Instância <b>PvE</b> ativa: XP e drops padrão (o bônus de +100% fica nas instâncias PvP 1 e 2).';
      bonusEl.classList.toggle("is-pvp", def.pvp);
    }
    const statusEl = el("instance-modal-status");
    if (statusEl) {
      statusEl.textContent = isActive()
        ? `Conectado • ${peers.length} jogador(es) visíveis nesta instância`
        : "Offline • o servidor não respondeu (modo local)";
      statusEl.classList.toggle("is-offline", !isActive());
    }

    const sel = el("setting-instance");
    if (sel) {
      if (sel.options.length !== channels.length) {
        sel.innerHTML = channels
          .map((c) => {
            const d = channelDef(c.id);
            return `<option value="${d.id}">${d.label} — ${d.pvp ? "PvP" : "PvE"}</option>`;
          })
          .join("");
      }
      if (sel.value !== String(channel)) sel.value = String(channel);
    }
    const pvpNote = el("setting-instance-note");
    if (pvpNote) {
      pvpNote.textContent = def.pvp
        ? "Instância PvP: jogadores aparecem como alvos e você recebe +100% de XP e +100% de chance de drop por monstro."
        : "Instância PvE: outros jogadores aparecem no mapa, mas não podem ser atacados (sem bônus de XP/drop).";
    }
  }

  function openInstanceModal(forceOpen) {
    const modal = el("modal-instances");
    if (!modal) return;
    const open = forceOpen === undefined ? modal.classList.contains("hidden") : Boolean(forceOpen);
    modal.classList.toggle("hidden", !open);
    if (open) {
      renderInstanceUi();
      tick(true);
    }
  }

  function bindUi() {
    el("world-instance-pill")?.addEventListener("click", () => openInstanceModal());
    el("btn-instances-close")?.addEventListener("click", () => openInstanceModal(false));
    el("btn-open-instances")?.addEventListener("click", () => openInstanceModal(true));
    el("setting-instance")?.addEventListener("change", (e) => setChannel(e.target.value));
    document.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-instance-id]") : null;
      if (!btn) return;
      e.preventDefault();
      setChannel(btn.dataset.instanceId);
    });
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const modal = el("modal-instances");
      if (modal && !modal.classList.contains("hidden")) openInstanceModal(false);
    });
  }

  /** Recalcula a identidade do invocador (login/logout) e reentra na instância. */
  function refreshIdentity() {
    if (!state) return;
    const auth = window.NetworkSync && window.NetworkSync.getAuthState ? window.NetworkSync.getAuthState() : null;
    state.accountName = (auth && auth.username) ? auth.username : getGuestTag();
    applyPeers([]);
    renderInstanceUi();
    notify("identity");
    tick(true);
  }

  async function leave() {
    if (!window.NetworkSync || !window.NetworkSync.leaveWorld) return;
    try {
      await window.NetworkSync.leaveWorld({
        account: getAccountName(),
        name: getCharacterName(),
        mapId: getMapId(),
        channel
      });
    } catch (_) {}
  }

  function init(gameState) {
    if (initialized) return;
    initialized = true;
    state = gameState;
    // Visitantes recebem um identificador de invocador único por aba.
    state.accountName = getAccountName();
    bindUi();
    renderInstanceUi();
    tick(true);
    timer = setInterval(() => tick(false), TICK_MS);
    window.addEventListener("online", () => tick(true));
    window.addEventListener("beforeunload", () => {
      leave();
      if (timer) clearInterval(timer);
    });
    // Reenvia imediatamente quando o jogador troca de mapa/região.
    window.addEventListener("ss:region-changed", () => tick(true));
  }

  return {
    init,
    tick,
    leave,
    setChannel,
    getStatus,
    refreshIdentity,
    isActive,
    isPvp,
    isPvpLocked,
    getPvpLockRemainingSec,
    markPvpCombat,
    onChange,
    getChannel: () => channel,
    getChannels: () => channels.map((c) => Object.assign({}, c)),
    getPeers: () => peers,
    openInstanceModal,
    renderInstanceUi
  };
})();
