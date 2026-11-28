"use strict";
// Deslocamento no mapa (velocidade suave e com teto) e combo sem riscos/cruzes.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PS = require(path.join(ROOT, "web-export", "js", "progression.js"));
PS.init(JSON.parse(fs.readFileSync(path.join(ROOT, "web-export", "data", "progression.json"), "utf8")));
const engineSrc = fs.readFileSync(path.join(ROOT, "web-export", "js", "engine.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log(`PASS: ${passed}. ${name}`); };
const speedAt = (lv, extraPct = 0) => {
  const st = PS.computePlayerStats({ level: lv }, { baseAtk: 18, baseDef: 6, baseHp: 210, baseSpeed: 152 }, null, []);
  return Math.round(st.speed * (1 + extraPct));
};

test("Velocidade no mapa: Nv 1 ≈ 150 px/s, cresce pouco e nunca passa de 260", () => {
  const lv1 = PS.getMoveSpeedPx(speedAt(1));
  const lv376 = PS.getMoveSpeedPx(speedAt(376));
  const lv600 = PS.getMoveSpeedPx(speedAt(600));
  assert.ok(lv1 >= 145 && lv1 <= 156, `Nv1 ${lv1}`);
  assert.ok(lv376 >= 195 && lv376 <= 225, `Nv376 ${lv376}`);
  assert.ok(lv600 > lv376 && lv600 <= 240, `Nv600 ${lv600}`);
  // tudo empilhado (sets, talentos, Sétimo Sentido, buff): teto suave
  const stacked = PS.getMoveSpeedPx(speedAt(600, 1.2));
  assert.ok(stacked > lv600 && stacked <= 260, `empilhado ${stacked}`);
  assert.strictEqual(PS.getMoveSpeedPx(99999), 260);
  assert.ok(PS.getMoveSpeedPx(NaN) >= 110);
});

test("Velocidade no mapa é monotônica (bônus de velocidade nunca piora)", () => {
  let prev = 0;
  for (let s = 0; s <= 2000; s += 5) {
    const v = PS.getMoveSpeedPx(s);
    assert.ok(v >= prev, `queda em ${s}`);
    prev = v;
  }
});

test("Corrida só com Shift (clique/Bot/teclado não correm sozinhos)", () => {
  assert.ok(!/\|\| mag > 0\.88/.test(engineSrc), "vetor de entrada não liga corrida");
  assert.ok(/const sprint = keys\.has\("ShiftLeft"\) \|\| keys\.has\("ShiftRight"\);/.test(engineSrc));
  assert.ok(/getMoveSpeedPx\(stats\.speed\)/.test(engineSrc), "movimento usa a curva suave");
  assert.ok(/stepLengthFor\(movePx\)/.test(engineSrc), "cadência das pernas segue a velocidade real");
});

test("Combo limpo: sem linha reta por cima da arte da magia, sem mira da folha genérica", () => {
  assert.ok(/if \(!hasCharFx\) spawnBeamArc\(player\.x/.test(engineSrc), "linha do golpe só sem arte própria");
  assert.ok(/if \(!peerHasArt\) spawnBeamArc\(/.test(engineSrc), "idem para outros jogadores");
  assert.ok(!/drawImage\(assets\.fx,/.test(engineSrc), "fx_sheet.png (mira com cruz) não é mais desenhada");
  assert.ok(/softGlowSprite\(/.test(engineSrc));
  assert.ok(/!hasFlightArt\)/.test(engineSrc), "projétil com sprite não ganha rastro reto");
});

console.log(`\n${passed} testes de deslocamento/efeitos passaram ✓`);
