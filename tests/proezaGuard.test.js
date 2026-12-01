"use strict";
/**
 * Proezas de Combate — validação server-side do save (backend/src/anticheat).
 * Garante que um save forjado não ganha proezas instantâneas, não equipa
 * proezas de outro Cavaleiro nem passa do limite de 3 slots.
 */
const assert = require("assert");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const { sanitizeIncomingSave } = require(path.join(ROOT, "backend", "src", "anticheat"));
const G = require(path.join(ROOT, "backend", "src", "game.js"));
const PZ = G.ProezaSystem;

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function baseSave(extra = {}) {
  return Object.assign({
    saintId: "pegasus",
    level: 50,
    stars: 3,
    gold: 1000,
    characters: { pegasus: { unlocked: true, stars: 3, level: 50 } },
    proezasByChar: {},
    proezaEquipByChar: {}
  }, extra);
}

test("1. Save forjado não pula proezas sem tempo de jogo (1→5 com elapsed≈0 é cortado)", () => {
  const prev = baseSave({ proezasByChar: { pegasus: { pro_pressao: { points: 0, level: 1 } } } });
  const incoming = baseSave({ proezasByChar: { pegasus: { pro_pressao: { points: 900, level: 5 } } } });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const slot = r.save.proezasByChar.pegasus.pro_pressao;
  assert.ok(slot.level <= 3, `nível cortado (${slot.level})`);
  assert.ok(slot.points <= PZ.getPointsRequired(slot.level), "pontos ≤ custo do próximo nível");
  // Com 10 min de jogo real entre saves, 1→5 é legítimo e passa
  const meta2 = { now: Date.now(), prevServerTime: Date.now() - 10 * 60 * 1000, accountName: "honest" };
  const r2 = sanitizeIncomingSave(JSON.parse(JSON.stringify(incoming)), prev, meta2);
  assert.strictEqual(r2.save.proezasByChar.pegasus.pro_pressao.level, 5, "jogada honesta passa");
});

test("2. Proeza de outro Cavaleiro é removida do bloco", () => {
  const incoming = baseSave({ proezasByChar: { pegasus: { pro_fen_chama: { points: 0, level: 5 }, pro_pressao: { points: 0, level: 2 } } } });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, baseSave(), meta);
  assert.strictEqual(r.save.proezasByChar.pegasus.pro_fen_chama, undefined, "Chama Imortal não é de Pégaso");
  assert.strictEqual(r.save.proezasByChar.pegasus.pro_pressao.level, 2, "proeza própria permanece");
});

test("3. Equip: no máximo 3 slots, sem duplicar e só do repertório", () => {
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { points: 0, level: 2 }, pro_guarda: { points: 0, level: 2 } } },
    proezaEquipByChar: { pegasus: ["pro_fen_chama", "pro_pressao", "pro_pressao", "pro_guarda", "pro_fluxo"] }
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, baseSave(), meta);
  const eq = r.save.proezaEquipByChar.pegasus;
  assert.strictEqual(eq.length, 3, "três slots");
  assert.strictEqual(eq[0], null, "proeira de outro Cavaleiro vira slot vazio");
  assert.strictEqual(eq[1], "pro_pressao");
  assert.strictEqual(eq[2], null, "duplicada vira slot vazio");
});

test("4. Estruturas inválidas são descartadas sem quebrar o save", () => {
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_pressao: "hack", lixo: null }, dragon: 42 },
    proezaEquipByChar: { pegasus: "hack", dragon: ["pro_drg_excalibur"] }
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, baseSave(), meta);
  assert.strictEqual(r.save.proezasByChar.pegasus.pro_pressao, undefined);
  assert.strictEqual(r.save.proezaEquipByChar.pegasus, undefined, "equip não-array descartado");
  assert.strictEqual(r.save.proezaEquipByChar.dragon[0], "pro_drg_excalibur", "equip válido do dragão permanece");
});

console.log(`\n${passed} testes da guarda de Proezas aprovados.`);
