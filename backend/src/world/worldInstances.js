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
const PVP_MAX_PLAYERS = 20;
const PVP_COMBAT_LOCK_MS = 10000;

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
    atkSeq: entry.atkSeq || 0,
    atkDur: entry.atkDur || 280,
    buff: entry.buff || 0,
    updatedAt: entry.updatedAt
  };
}

const PVP_MIN_ATTACK_GAP_MS = 180;

class WorldInstances {
  constructor(options = {}) {
    this.ttlMs = Math.max(2000, Number(options.ttlMs) || DEFAULT_TTL_MS);
    this.now = typeof options.now === "function" ? options.now : () => Date.now();
    /** @type {Map<string, object>} */
    this.players = new Map();
    this.castEvents = [];
    this.pendingHits = new Map();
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
        this.pendingHits.delete(key);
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
      moving: Boolean(raw.moving),
      atkSeq: Math.floor(clampNum(raw.atkSeq, 0, 2147483647, 0)),
      atkDur: Math.round(clampNum(raw.atkDur, 80, 600, 280)),
      buff: Math.round(clampNum(raw.buff, 0, 30, 0))
    };
  }

  /** Registra/atualiza a presença do jogador e devolve o estado da instância. */
  sync(raw = {}) {
    const normalized = this.normalize(raw);
    const now = this.now();
    this.prune();

    const previous = this.players.get(normalized.key);
    const chDef = getChannelDef(normalized.channel);
    const alreadyInTarget = previous && previous.mapId === normalized.mapId && previous.channel === normalized.channel;
    if (chDef.pvp && !alreadyInTarget) {
      const currentCount = this.countFor(normalized.mapId, normalized.channel);
      if (currentCount >= PVP_MAX_PLAYERS) {
        return {
          ok: false,
          full: true,
          maxPlayers: PVP_MAX_PLAYERS,
          error: `Instância ${chDef.label} lotada (${currentCount}/${PVP_MAX_PLAYERS} jogadores).`,
          channels: this.summary(normalized.mapId)
        };
      }
    }

    const entry = Object.assign({}, previous, normalized, {
      updatedAt: now,
      inCombatUntil: previous && previous.inCombatUntil > now ? previous.inCombatUntil : 0,
      pvpKills: (previous && previous.pvpKills) || 0,
      pvpDeaths: (previous && previous.pvpDeaths) || 0
    });
    // Se acabou de levar dano no servidor, preserva o HP autoritativo enquanto não respawna
    if (previous && previous.serverHpOverride != null && now - (previous.serverHpAt || 0) < 1200) {
      entry.hp = previous.serverHpOverride;
    } else {
      entry.serverHpOverride = null;
    }
    this.players.set(entry.key, entry);

    const fxEvents = this.castEvents.filter(
      (ev) => ev.mapId === entry.mapId && ev.channel === entry.channel && ev.fromKey !== entry.key && now - ev.at <= 2500
    );
    const incomingHits = this.pendingHits.get(entry.key) || [];
    if (incomingHits.length) this.pendingHits.delete(entry.key);

    return {
      ok: true,
      serverTime: now,
      self: publicPlayer(entry),
      channel: Object.assign({}, chDef),
      mapId: entry.mapId,
      inCombatUntil: entry.inCombatUntil || 0,
      players: this.peersOf(entry),
      channels: this.summary(entry.mapId),
      fxEvents,
      incomingHits
    };
  }

  recordCast(raw = {}) {
    const now = this.now();
    this.prune();
    const fromKey = WorldInstances.keyOf(raw.account);
    const entry = this.players.get(fromKey);
    if (!entry) return { ok: false, error: "Jogador fora da instância." };
    if (entry.lastCastAt && now - entry.lastCastAt < 250) {
      return { ok: true, throttled: true };
    }
    entry.lastCastAt = now;
    this.castEvents.push({
      id: `${fromKey}_${now}`,
      fromKey,
      mapId: entry.mapId,
      channel: entry.channel,
      fxSheet: clampText(raw.fxSheet || "fx", 32),
      fxRow: Math.floor(clampNum(raw.fxRow, 0, 32, 0)),
      color: clampText(raw.color || "#52c4ff", 24),
      x: Math.round(clampNum(raw.x, 0, 200000, entry.x)),
      y: Math.round(clampNum(raw.y, 0, 200000, entry.y)),
      tx: Math.round(clampNum(raw.tx, 0, 200000, entry.x)),
      ty: Math.round(clampNum(raw.ty, 0, 200000, entry.y)),
      at: now
    });
    this.castEvents = this.castEvents.filter((ev) => now - ev.at <= 2500).slice(-24);
    return { ok: true };
  }

  attackPeer({ attackerAccount, targetKey, rawDamage = 10, isSkill = false, skillName = "" }) {
    const now = this.now();
    this.prune();
    const atkKey = WorldInstances.keyOf(attackerAccount);
    const attacker = this.players.get(atkKey);
    const target = this.players.get(String(targetKey || "").toLowerCase());
    if (!attacker || !target) return { ok: false, error: "Alvo não encontrado na instância." };
    if (attacker.key === target.key) return { ok: false, error: "Não pode atacar a si mesmo." };
    if (attacker.mapId !== target.mapId || attacker.channel !== target.channel) {
      return { ok: false, error: "Alvo em outra instância." };
    }
    if (!getChannelDef(attacker.channel).pvp) {
      return { ok: false, error: "PvP desativado em instância PvE." };
    }
    if (target.serverHpOverride === 0 || target.hp <= 0) {
      return { ok: false, error: "Alvo já derrotado." };
    }
    // Intervalo mínimo do cliente é 220 ms; 180 ms absorve a oscilação da rede
    // sem perder golpes legítimos do combo (e ainda barra macros/spam).
    if (attacker.lastAttackAt && now - attacker.lastAttackAt < PVP_MIN_ATTACK_GAP_MS) {
      return { ok: false, throttled: true };
    }
    const dist = Math.hypot((attacker.x || 0) - (target.x || 0), (attacker.y || 0) - (target.y || 0));
    if (dist > 340) return { ok: false, error: "Alvo muito distante." };

    attacker.lastAttackAt = now;
    const dmg = Math.max(1, Math.min(500000, Math.round(Number(rawDamage) || 1)));
    const curHp = target.serverHpOverride != null ? target.serverHpOverride : (Number(target.hp) || 1);
    const nextHp = Math.max(0, curHp - dmg);
    target.hp = nextHp;
    target.serverHpOverride = nextHp;
    target.serverHpAt = now;

    attacker.inCombatUntil = now + PVP_COMBAT_LOCK_MS;
    target.inCombatUntil = now + PVP_COMBAT_LOCK_MS;

    let killed = false;
    if (nextHp <= 0) {
      killed = true;
      attacker.pvpKills = (attacker.pvpKills || 0) + 1;
      target.pvpDeaths = (target.pvpDeaths || 0) + 1;
    }

    const q = this.pendingHits.get(target.key) || [];
    q.push({
      fromKey: attacker.key,
      fromName: attacker.name,
      fromAccount: attacker.account,
      damage: dmg,
      isSkill: Boolean(isSkill),
      skillName: clampText(skillName, 40),
      killed,
      at: now
    });
    this.pendingHits.set(target.key, q.slice(-12));

    return {
      ok: true,
      damage: dmg,
      targetHp: nextHp,
      targetMaxHp: target.maxHp,
      killed,
      inCombatUntil: attacker.inCombatUntil,
      pvpKills: attacker.pvpKills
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
      maxPlayers: def.pvp ? PVP_MAX_PLAYERS : null,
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
    const key = WorldInstances.keyOf(account);
    this.pendingHits.delete(key);
    return this.players.delete(key);
  }

  removeByKey(key) {
    const normalized = String(key || "");
    this.pendingHits.delete(normalized);
    return this.players.delete(normalized);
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
  PVP_MAX_PLAYERS,
  PVP_COMBAT_LOCK_MS,
  listChannels,
  getChannelDef,
  toChannelId,
  WorldInstances
};
