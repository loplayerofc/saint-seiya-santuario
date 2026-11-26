"use strict";
/**
 * Estado em memória do processo: presença, mundo compartilhado (canais),
 * limites de taxa por conta e travas por conta (save/forja).
 */
const WorldInstancesModule = require("./world/worldInstances");
const { pruneIpRates } = require("./http");

const { WorldInstances } = WorldInstancesModule;
const WORLD = new WorldInstances({ ttlMs: WorldInstancesModule.DEFAULT_TTL_MS });
const activePresence = new Map();
const botActionRateLog = new Map(); // username -> { lastActionAt, cooldowns: { key: readyAt } }
const fragDropRateLog = new Map(); // username -> { lastDropAt }
const combatRateLog = new Map(); // username -> { lastAttackAt, skillReadyAt: {}, groupReadyAt: {} }
const saveLocks = new Map(); // serializa gravações da mesma conta neste processo
const activeCraftUsers = new Set(); // lock por usuário contra forja simultânea duplicada
const lastIpByAccount = new Map(); // conta -> { ip, at } (anti-farm de PvP entre contas da mesma rede)

function pruneState() {
  const cutoffPresence = Date.now() - 60000;
  for (const [k, v] of activePresence.entries()) {
    if ((v.seenAt || 0) < cutoffPresence) activePresence.delete(k);
  }
  const cutoffRate = Date.now() - 300000;
  for (const [k, v] of botActionRateLog.entries()) {
    if ((v.lastActionAt || 0) < cutoffRate) botActionRateLog.delete(k);
  }
  for (const [k, v] of fragDropRateLog.entries()) {
    if ((v.lastDropAt || 0) < cutoffRate) fragDropRateLog.delete(k);
  }
  for (const [k, v] of combatRateLog.entries()) {
    if ((v.lastAttackAt || 0) < cutoffRate) combatRateLog.delete(k);
  }
  for (const [k, v] of lastIpByAccount.entries()) {
    if ((v.at || 0) < cutoffRate) lastIpByAccount.delete(k);
  }
  pruneIpRates(Date.now());
  require("./anticheat").PVP_GUARD.prune();
  WORLD.prune(true);
}
setInterval(pruneState, 60000).unref();

module.exports = {
  WorldInstancesModule,
  WorldInstances,
  WORLD,
  activePresence,
  botActionRateLog,
  fragDropRateLog,
  combatRateLog,
  saveLocks,
  activeCraftUsers,
  lastIpByAccount,
  pruneState
};
