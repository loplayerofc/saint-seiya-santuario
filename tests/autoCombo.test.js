"use strict";
/**
 * Auto-Combo (botão ⚡ / tecla X): liga/desliga, conjura magias + buff no alvo ao
 * alcance e NUNCA mexe no movimento do jogador.
 * O trecho real do engine.js é extraído e executado com dependências simuladas.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..", "web-export");
const engineSrc = fs.readFileSync(path.join(ROOT, "js", "engine.js"), "utf8");
const uiSrc = fs.readFileSync(path.join(ROOT, "js", "ui.js"), "utf8");
const cfgSrc = fs.readFileSync(path.join(ROOT, "js", "config.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed += 1;
}

const start = engineSrc.indexOf("  const AUTO_COMBO_TICK = 0.08;");
const end = engineSrc.indexOf("  function getComputedStats() {", start);
assert.ok(start > 0 && end > start, "bloco do Auto-Combo não encontrado no engine.js");
const block = engineSrc.slice(start, end);

function makeSandbox({ playerSafe = false, monsterSafe = false, monsters, selectedId = null, botCfg = null, charBuffCooldown = 0 }) {
  const calls = { rotation: [], buff: 0, skills: [], basic: [] };
  const player = { x: 500, y: 500, hp: 100, maxHp: 100, cosmo: 100, maxCosmo: 100, attackTimer: 0, charBuffTimer: 0, charBuffCooldown };
  const sandbox = {
    player,
    monsters,
    selectedMonsterId: selectedId,
    state: { autoCombo: true, level: 10, saintId: "pegasus" },
    skillCooldowns: [0, 0, 0],
    moveTarget: null,
    botMoveTarget: null,
    combatChaseTarget: null,
    isInSafeZone: (x, y) => (x === player.x && y === player.y ? playerSafe : monsterSafe),
    triggerCharacterBuff: () => { calls.buff += 1; player.charBuffTimer = 30; return true; },
    getActiveSkills: () => [{ unlocked: true, cost: 5, range: 240 }, { unlocked: true, cost: 5, range: 240 }],
    triggerSkill: (i) => { calls.skills.push(i); return true; },
    performBasicAttack: (t) => { calls.basic.push(t.id); return true; },
    window: {
      GameEngine: { tag: "engine" },
      SkillSystem: { canCastSkill: () => true },
      BotManager: botCfg ? { getConfig: () => botCfg } : null,
      BotSkillRotation: { tick: (ctx) => { calls.rotation.push(ctx); return true; } }
    }
  };
  vm.createContext(sandbox);
  // `let` no topo do script não vira propriedade do contexto: expõe via funções
  vm.runInContext(
    block.replace(/^ {2}const /gm, "var ").replace(/^ {2}let /gm, "var ") +
      "\nthis.__tick = tickAutoCombo; this.__pick = pickAutoComboTarget;",
    sandbox
  );
  return { sandbox, calls, player };
}

const BOT_CFG = {
  combo: { enabled: true, minEnemies: 1, hpBelowPct: 100 },
  potions: { hpPriorityOverSkills: true },
  skills: [{ slot: 0, enabled: true, priority: 0 }]
};

test("1. Botão no HUD (desktop + mobile), tecla X e padrão DESLIGADO em saves novos", () => {
  assert.ok(/id="btn-auto-combo"/.test(html), "botão desktop ausente");
  assert.ok(/id="btn-mobile-auto-combo"/.test(html), "botão mobile ausente");
  // fica ao lado do botão de Assistência de Combate, no mesmo dock
  const dock = html.slice(html.indexOf('class="minimap-bot-dock'), html.indexOf("</div>", html.indexOf('class="minimap-bot-dock')));
  assert.ok(dock.includes('id="btn-auto-assist"') && dock.includes('id="btn-auto-combo"'));
  assert.ok(/autoCombo:\s*false/.test(cfgSrc), "padrão do estado deve ser autoCombo: false");
  assert.ok(/function toggleAutoCombo\(\)\s*{\s*state\.autoCombo = !state\.autoCombo;/.test(uiSrc), "toggle liga/desliga");
  assert.ok(/k === "x"[^\n]*toggleAutoCombo\(\)/.test(uiSrc), "atalho X");
  assert.ok(/el\("btn-auto-combo"\)\?\.addEventListener\("click", \(\) => toggleAutoCombo\(\)\)/.test(uiSrc));
  assert.ok(/el\("btn-mobile-auto-combo"\)\?\.addEventListener\("click", \(\) => toggleAutoCombo\(\)\)/.test(uiSrc));
});

test("2. Só roda com o Auto-Combo ligado e o Bot completo parado/pausado", () => {
  assert.ok(/if \(state\.autoCombo && !botRunning\) {\s*tickAutoCombo\(dt\);/.test(engineSrc));
});

test("3. Nunca define destino de movimento nem pausa/controla o andar do jogador", () => {
  for (const forbidden of ["moveTarget =", "botMoveTarget =", "combatChaseTarget =", "notifyPlayerInput", "player.x =", "player.y =", "keys."]) {
    assert.ok(!block.includes(forbidden), `bloco do Auto-Combo não pode conter "${forbidden}"`);
  }
  const mob = { id: "m1", x: 600, y: 500, state: "patrol" };
  const { sandbox, player } = makeSandbox({ monsters: [mob], botCfg: BOT_CFG });
  sandbox.__tick(0.1);
  assert.strictEqual(sandbox.moveTarget, null);
  assert.strictEqual(sandbox.botMoveTarget, null);
  assert.strictEqual(sandbox.combatChaseTarget, null);
  assert.strictEqual(player.x, 500);
  assert.strictEqual(player.y, 500);
});

test("4. Alvo ao alcance: buff do Cavaleiro + rotação de magias do Bot no alvo (seleciona o alvo)", () => {
  const near = { id: "near", x: 620, y: 520, state: "patrol" };
  const far = { id: "far", x: 1500, y: 1500, state: "patrol" };
  const { sandbox, calls } = makeSandbox({ monsters: [far, near], selectedId: "far", botCfg: BOT_CFG });
  sandbox.__tick(0.1);
  assert.strictEqual(calls.buff, 1, "buff deve disparar");
  assert.strictEqual(calls.rotation.length, 1, "rotação deve ser chamada");
  assert.strictEqual(calls.rotation[0].selectedMonster, near, "mira no mob ao alcance");
  assert.strictEqual(calls.rotation[0].cfg, BOT_CFG, "usa as regras do card Auto-Combo do Bot");
  assert.strictEqual(sandbox.selectedMonsterId, "near", "seleção troca para o alvo ao alcance");
  // segundo tick: buff já ativo, não dispara de novo
  sandbox.__tick(0.1);
  assert.strictEqual(calls.buff, 1);
  assert.strictEqual(calls.rotation.length, 2);
});

test("5. Sem alvo ao alcance, mortos, ou Zona Segura: não conjura nada", () => {
  const far = { id: "far", x: 1500, y: 1500, state: "patrol" };
  const dead = { id: "dead", x: 520, y: 500, state: "dead" };
  let r = makeSandbox({ monsters: [far, dead], botCfg: BOT_CFG });
  r.sandbox.__tick(0.1);
  assert.strictEqual(r.calls.rotation.length + r.calls.buff, 0);

  const near = { id: "near", x: 560, y: 500, state: "patrol" };
  r = makeSandbox({ playerSafe: true, monsters: [near], botCfg: BOT_CFG });
  r.sandbox.__tick(0.1);
  assert.strictEqual(r.calls.rotation.length + r.calls.buff, 0, "jogador na PZ");

  r = makeSandbox({ monsterSafe: true, monsters: [near], botCfg: BOT_CFG });
  r.sandbox.__tick(0.1);
  assert.strictEqual(r.calls.rotation.length + r.calls.buff, 0, "alvo na PZ");
});

test("6. Trainer selecionado na PZ: treina magias (sem gastar o buff)", () => {
  const trainer = { id: "tr", x: 560, y: 500, state: "trainer", isTrainer: true };
  const { sandbox, calls } = makeSandbox({ playerSafe: true, monsters: [trainer], selectedId: "tr", botCfg: BOT_CFG });
  sandbox.__tick(0.1);
  assert.strictEqual(calls.rotation.length, 1);
  assert.strictEqual(calls.buff, 0);
});

test("7. Respeita o ritmo de 0.08s e funciona sem o módulo do Bot (reserva própria)", () => {
  const near = { id: "near", x: 560, y: 500, state: "patrol" };
  const { sandbox, calls } = makeSandbox({ monsters: [near], botCfg: null, charBuffCooldown: 20 });
  sandbox.__tick(0.03);
  assert.strictEqual(calls.skills.length, 0, "antes de 0.08s não age");
  sandbox.__tick(0.06);
  assert.deepStrictEqual(calls.skills, [0], "primeira magia pronta");
  assert.strictEqual(calls.buff, 0, "buff em recarga não dispara");
});

console.log(`\n${passed} testes do Auto-Combo aprovados.`);
