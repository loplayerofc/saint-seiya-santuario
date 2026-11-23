"use strict";
/**
 * Instâncias de mundo compartilhado (canais) do Santuário.
 *
 * Cada mapa do jogo possui 5 instâncias fixas:
 *   - Canais 1, 2 e 3 → PvE (jogadores não podem se atacar)
 *   - Canais 4 e 5    → PvP (jogadores aparecem como alvos)
 *
 * A lógica aqui é pura (sem HTTP) para poder ser testada de forma isolada.
 */

const INSTANCE_DEFS = [
  { id: 1, type: "pve", label: "PvE 1", short: "P1", pvp: false },
  { id: 2, type: "pve", label: "PvE 2", short: "P2", pvp: false },
  { id: 3, type: "pve", label: "PvE 3", short: "P3", pvp: false },
  { id: 4, type: "pvp", label: "PvP 1", short: "V1", pvp: true },
  { id: 5, type: "pvp", label: "PvP 2", short: "V2", pvp: true }
];

const MAX_CHANNELS = INSTANCE_DEFS.length;
const PVE_CHANNELS = INSTANCE_DEFS.filter((c) => c.type === "pve").map((c) => c.id);
const PVP_CHANNELS = INSTANCE_DEFS.filter((c) => c.type === "pvp").map((c) => c.id);
const DEFAULT_TTL_MS = 12000;

function toChannelId(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 && n <= MAX_CHANNELS ? n : 1;
}

function getChannelDef(value) {
  return INSTANCE_DEFS[toChannelId(value) - 1];
}

function listChannels() {
  return INSTANCE_DEFS.map((c) => Object.assign({}, c));
}

function clampText(value, maxLen) {
  const clean = String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, maxLen);
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function publicPlayer(entry) {
  return {
    key: entry.key,
    account: entry.account,
    name: entry.name,
    level: entry.level,
    stars: entry.stars,
    saintId: entry.saintId,
    mapId: entry.mapId,
    channel: entry.channel,
    channelType: entry.channelType,
    x: entry.x,
    y: entry.y,
    dir: entry.dir,
    hp: entry.hp,
    maxHp: entry.maxHp,
    moving: entry.moving,
    updatedAt: entry.updatedAt
  };
}

class WorldInstances {
  constructor(options = {}) {
    this.ttlMs = Math.max(2000, Number(options.ttlMs) || DEFAULT_TTL_MS);
    this.now = typeof options.now === "function" ? options.now : () => Date.now();
    /** @type {Map<string, object>} */
    this.players = new Map();
    this.lastPruneAt = 0;
  }

  /**
   * A identidade no mundo é a CONTA (invocador), não o personagem: assim trocar
   * de Cavaleiro não deixa um "fantasma" do jogador anterior na instância.
   */
  static keyOf(account) {
    const key = String(account || "").trim().toLowerCase();
    return key || "convidado";
  }

  prune(force = false) {
    const now = this.now();
    if (!force && now - this.lastPruneAt < 500) return 0;
    this.lastPruneAt = now;
    let removed = 0;
    for (const [key, entry] of this.players.entries()) {
      if (now - entry.updatedAt > this.ttlMs) {
        this.players.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  normalize(raw = {}) {
    const channel = getChannelDef(raw.channel);
    const account = clampText(raw.account || raw.username || raw.invoker || "Invocador", 24) || "Invocador";
    const name = clampText(raw.name || raw.characterName || "Cavaleiro", 24) || "Cavaleiro";
    const mapId = clampText(raw.mapId || raw.regionId || "sanctuary_athena", 48) || "sanctuary_athena";
    return {
      key: WorldInstances.keyOf(account, name),
      account,
      name,
      mapId,
      channel: channel.id,
      channelType: channel.type,
      saintId: clampText(raw.saintId || "pegasus", 24) || "pegasus",
      level: Math.floor(clampNum(raw.level, 1, 9999, 1)),
      stars: Math.floor(clampNum(raw.stars, 1, 21, 1)),
      x: Math.round(clampNum(raw.x, 0, 200000, 0)),
      y: Math.round(clampNum(raw.y, 0, 200000, 0)),
      dir: Math.floor(clampNum(raw.dir, 0, 3, 0)),
      hp: Math.round(clampNum(raw.hp, 0, 10000000, 100)),
      maxHp: Math.round(clampNum(raw.maxHp, 1, 10000000, 100)),
      moving: Boolean(raw.moving)
    };
  }

  /** Registra/atualiza a presença do jogador e devolve o estado da instância. */
  sync(raw = {}) {
    const normalized = this.normalize(raw);
    const now = this.now();
    this.prune();

    const previous = this.players.get(normalized.key);
    const entry = Object.assign({}, previous, normalized, { updatedAt: now });
    this.players.set(entry.key, entry);

    return {
      ok: true,
      serverTime: now,
      self: publicPlayer(entry),
      channel: Object.assign({}, getChannelDef(entry.channel)),
      mapId: entry.mapId,
      players: this.peersOf(entry),
      channels: this.summary(entry.mapId)
    };
  }

  /** Jogadores da mesma instância (mapa + canal), exceto o próprio. */
  peersOf(entry) {
    const now = this.now();
    const out = [];
    for (const other of this.players.values()) {
      if (!other || other.key === entry.key) continue;
      if (now - other.updatedAt > this.ttlMs) continue;
      if (other.mapId !== entry.mapId || other.channel !== entry.channel) continue;
      out.push(publicPlayer(other));
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  /** População de cada instância de um mapa. */
  summary(mapId) {
    const now = this.now();
    const counts = {};
    for (const def of INSTANCE_DEFS) counts[def.id] = 0;
    for (const entry of this.players.values()) {
      if (!entry || entry.mapId !== mapId) continue;
      if (now - entry.updatedAt > this.ttlMs) continue;
      counts[entry.channel] = (counts[entry.channel] || 0) + 1;
    }
    return INSTANCE_DEFS.map((def) => ({
      id: def.id,
      type: def.type,
      label: def.label,
      short: def.short,
      pvp: def.pvp,
      players: counts[def.id] || 0
    }));
  }

  countFor(mapId, channelId) {
    const id = toChannelId(channelId);
    const now = this.now();
    let total = 0;
    for (const entry of this.players.values()) {
      if (!entry || entry.mapId !== mapId || entry.channel !== id) continue;
      if (now - entry.updatedAt > this.ttlMs) continue;
      total += 1;
    }
    return total;
  }

  /** Canal mais vazio de um tipo (usado para entrada automática). */
  leastCrowded(mapId, type = "pve") {
    const defs = INSTANCE_DEFS.filter((c) => c.type === type);
    let best = defs[0];
    let bestCount = Infinity;
    for (const def of defs) {
      const count = this.countFor(mapId, def.id);
      if (count < bestCount) {
        best = def;
        bestCount = count;
      }
    }
    return { channel: best.id, players: bestCount };
  }

  remove(account) {
    return this.players.delete(WorldInstances.keyOf(account));
  }

  removeByKey(key) {
    return this.players.delete(String(key || ""));
  }

  stats() {
    this.prune(true);
    const perMap = {};
    for (const entry of this.players.values()) {
      perMap[entry.mapId] = (perMap[entry.mapId] || 0) + 1;
    }
    return {
      total: this.players.size,
      perMap,
      channels: listChannels()
    };
  }
}

module.exports = {
  INSTANCE_DEFS,
  MAX_CHANNELS,
  PVE_CHANNELS,
  PVP_CHANNELS,
  DEFAULT_TTL_MS,
  listChannels,
  getChannelDef,
  toChannelId,
  WorldInstances
};
