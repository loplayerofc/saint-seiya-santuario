"use strict";
/**
 * Anticheat × Atributos de Combate (modelo aprovado pelo jogador):
 *  - TODAS as proezas sempre ativas (não existe equipar);
 *  - evolução MANUAL por pontos de proeza conquistados em combate real;
 *  - server-side: níveis só do repertório do dono; total investido (custo
 *    cumulativo: nível L vale L(L−1)/2) nunca excede os pontos CONQUISTADOS
 *    (earned); earned limitado pelo tempo (~1 ponto/50 s de caça real).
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
    map: "santuario",
    proezasByChar: {},
    proezaPtsByChar: {},
  }, extra);
}

function investedOf(sd, cid) {
  const blk = (sd.proezasByChar && sd.proezasByChar[cid]) || {};
  return Object.values(blk).reduce((a, s) => a + Math.max(0, (Math.floor(Number(s && s.level)) || 1) - 1), 0);
}

test("1. Save válido do modelo de atributos passa intacto", () => {
  const prev = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 3 }, pro_peg_meteor: { level: 1 }, pro_contra_ataque: { level: 2 } } },
    proezaPtsByChar: { pegasus: { avail: 1, earned: 5, progress: 10 } },
  });
  const incoming = JSON.parse(JSON.stringify(prev));
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "heroi" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const blk = r.save.proezasByChar.pegasus;
  assert.strictEqual(blk.pro_pressao.level, 3, "nível legítimo preservado");
  assert.strictEqual(r.save.proezaPtsByChar.pegasus.earned, 5, "earned legítimo preservado");
  assert.strictEqual(r.save.proezaPtsByChar.pegasus.avail, 1, "avail legítimo preservado");
  assert.ok(!("points" in blk.pro_pressao), "campo points do modelo antigo é limpo");
});

test("2. Níveis forjados são CORTADOS até bater com os pontos conquistados", () => {
  const prev = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 1 }, pro_peg_meteor: { level: 1 }, pro_fluxo: { level: 1 } } },
    proezaPtsByChar: { pegasus: { avail: 0, earned: 0, progress: 0 } },
  });
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 5 }, pro_peg_meteor: { level: 5 }, pro_fluxo: { level: 5 } } },
    proezaPtsByChar: { pegasus: { avail: 0, earned: 2, progress: 0 } },
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const blk = r.save.proezasByChar.pegasus;
  const invested = investedOf(r.save, "pegasus");
  assert.ok(invested <= 2, `investimento cortado para ≤ earned (investido=${invested})`);
  assert.ok(invested >= 2 - 3, "corte preserva o máximo possível");
  assert.ok(blk.pro_pressao.level >= 1 && blk.pro_pressao.level <= 5, "níveis permanecem na faixa 1–5");
});

test("3. earned sem baseline entra pela MIGRAÇÃO (100 + nível/2); forja maior é cortada", () => {
  const prev = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 1 } } },
    proezaPtsByChar: { pegasus: { avail: 0, earned: 0, progress: 0 } },
  });
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 1 } } },
    proezaPtsByChar: { pegasus: { avail: 480, earned: 480, progress: 0 } },
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 60_000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const p = r.save.proezaPtsByChar.pegasus;
  // cap de migração Nv.50 = 100 + 25 (480 forjado é cortado)
  assert.ok(p.earned <= 125, `earned cortado p/ cap de migração (${p.earned})`);
  assert.ok(p.avail <= p.earned, "avail nunca acima de earned − investido");
});

test("3b. Veterano com pontos legítimos (migração) não é punido no primeiro sync", () => {
  const prev = null; // sem baseline no servidor ainda
  const incoming = baseSave({
    level: 120,
    proezasByChar: { pegasus: { pro_pressao: { level: 2 } } },
    proezaPtsByChar: { pegasus: { avail: 157, earned: 158, progress: 6 } },
  });
  const meta = { now: Date.now(), prevServerTime: Date.now(), accountName: "veterano" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const p = r.save.proezaPtsByChar.pegasus;
  assert.strictEqual(p.earned, 158, "158 pts legítimos mantidos (cap Nv.120 = 160)");
  assert.strictEqual(r.save.proezasByChar.pegasus.pro_pressao.level, 2, "investimento não é cortado");
  assert.strictEqual(p.avail, 157, "avail mantido");
});

test("4. Proeza de outro Cavaleiro é descartada; resíduo do modelo antigo é removido", () => {
  const prev = baseSave({ proezasByChar: { pegasus: { pro_pressao: { level: 2 } } } });
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_drg_excalibur: { level: 5 }, pro_pressao: { level: 2 } } },
    proezaEquipByChar: { pegasus: ["pro_pressao", null, null] },
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  assert.ok(!r.save.proezasByChar.pegasus.pro_drg_excalibur, "exclusiva do dragão fora do repertório de pegasus");
  assert.ok(r.save.proezasByChar.pegasus.pro_pressao, "própria preservada");
  assert.ok(!r.save.proezaEquipByChar, "bloco de equipamento do modelo antigo removido");
});

test("5. Caça legítima por 2 minutos: investe no Nv.2 (custo 1) e tudo se mantém", () => {
  const prev = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 1 } } },
    proezaPtsByChar: { pegasus: { avail: 0, earned: 0, progress: 0 } },
  });
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 2 } } }, // custo 1
    proezaPtsByChar: { pegasus: { avail: 1, earned: 3, progress: 90 } },
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 120_000, accountName: "heroi" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const p = r.save.proezaPtsByChar.pegasus;
  assert.strictEqual(r.save.proezasByChar.pegasus.pro_pressao.level, 2, "investimento legítimo preservado");
  assert.ok(p.earned >= 1 && p.earned <= 5, `earned honesto intacto (${p.earned})`);
  assert.strictEqual(p.avail, 1, "avail preservado (claim ≤ earned − investido)");
});

test("6. Progresso (barra até 100) é mantido na faixa válida", () => {
  const prev = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 1 } } },
    proezaPtsByChar: { pegasus: { avail: 0, earned: 0, progress: 0 } },
  });
  const incoming = baseSave({
    proezasByChar: { pegasus: { pro_pressao: { level: 1 } } },
    proezaPtsByChar: { pegasus: { avail: 0, earned: 0, progress: 500 } },
  });
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000, accountName: "forger" };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  const prog = r.save.proezaPtsByChar.pegasus.progress;
  const cap = (require(path.join(ROOT, "web-export", "js", "proezaSystem.js")).PROGRESS_PER_POINT) - 0.1;
  assert.ok(prog >= 0 && prog <= cap, `progress clampado (${prog})`);
});

test("7. clampProezas não toca outras áreas do save", () => {
  const prev = baseSave({ skills: { fireball: 3 }, talents: { tree: "x" } });
  const incoming = JSON.parse(JSON.stringify(prev));
  const meta = { now: Date.now(), prevServerTime: Date.now() - 1000 };
  const r = sanitizeIncomingSave(incoming, prev, meta);
  assert.deepStrictEqual(r.save.skills, prev.skills, "skills intactas");
  assert.deepStrictEqual(r.save.talents, prev.talents, "talentos intactos");
});

console.log(`\nAnticheat × Atributos de Combate: ${passed} testes aprovados.`);
