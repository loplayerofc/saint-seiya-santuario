"use strict";
/**
 * Identidade pública dos jogadores: nome exibido, nome em uso e dados
 * enviados ao mundo compartilhado (limites vêm do servidor, não do cliente).
 */
const { db } = require("./storage");
const { CHARS_DATA } = require("./game");
const { getCombatCaps, validateDisplayName } = require("./anticheat");

/** Dados do jogador no mundo compartilhado: identidade e limites vêm do servidor. */
function worldPayload(username, body) {
  const caps = getCombatCaps(username);
  const maxHp = Math.max(1, Math.min(caps.maxHp, Math.round(Number(body.maxHp) || 100)));
  return {
    account: username,
    name: displayNameOf(username, caps.saintId),
    mapId: body.mapId || body.regionId,
    channel: body.channel,
    saintId: caps.saintId,
    level: caps.level,
    stars: caps.stars,
    x: body.x,
    y: body.y,
    dir: body.dir,
    hp: Math.max(0, Math.min(maxHp, Math.round(Number(body.hp) || 0))),
    maxHp,
    moving: body.moving,
    // Contador de golpes: os outros clientes tocam a animação de ataque uma vez por golpe.
    atkSeq: body.atkSeq,
    atkDur: body.atkDur,
    // Buff do cavaleiro (só visual para os outros: segundos restantes)
    buff: body.buff
  };
}

/** Nome do Cavaleiro (Seiya, Shiryu…) para um saintId; null se desconhecido. */
function characterNameOf(saintId) {
  const def = (CHARS_DATA.characters || []).find((c) => c && c.id === saintId);
  return def && def.name ? String(def.name) : null;
}

/**
 * Nome exibido de uma conta: o nome do Cavaleiro em uso (não editável).
 * Saves sem saintId conhecido caem no nome salvo validado ou no usuário.
 */
function displayNameOf(username, saintId) {
  const entry = db.saves[username];
  const sd = entry && entry.saveData;
  const byChar = characterNameOf(saintId || (sd && sd.saintId));
  if (byChar) return byChar;
  return validateDisplayName(sd && sd.playerName) || username;
}

function isNameTakenBy(username, name) {
  const target = String(name || "").trim().toLowerCase();
  if (!target) return false;
  // Nomes padrão dos Cavaleiros (ex.: "Seiya") podem se repetir.
  if ((CHARS_DATA.characters || []).some((c) => String(c.name || "").toLowerCase().split(/\s+/)[0] === target)) return false;
  if (["seiya", "cavaleiro"].includes(target)) return false;
  for (const u of Object.keys(db.users)) {
    if (u === username) continue;
    if (u.toLowerCase() === target) return true;
    const sd = db.saves[u] && db.saves[u].saveData;
    if (sd && String(sd.playerName || "").trim().toLowerCase() === target) return true;
  }
  return false;
}

module.exports = { worldPayload, displayNameOf, characterNameOf, isNameTakenBy };
