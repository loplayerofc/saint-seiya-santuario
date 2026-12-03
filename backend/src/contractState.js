"use strict";
/** Singleton do Contrato do Dia (compartilhado pelas rotas e pelo /api/kills). */
const { loadGameJson } = require("./game");
const { createContractSystem } = require("./contract");

const CONTRACTS_DATA = loadGameJson("contracts.json", { templates: [] });
const ProgressionSystem = require("./game").ProgressionSystem;

const CONTRACT_SYSTEM = createContractSystem({
  templates: CONTRACTS_DATA,
  xpReq: (lv) => Math.max(1, Math.floor(Number(ProgressionSystem && ProgressionSystem.getXpRequired ? ProgressionSystem.getXpRequired(lv) : lv * 120)))
});

module.exports = { CONTRACT_SYSTEM, CONTRACTS_DATA };
