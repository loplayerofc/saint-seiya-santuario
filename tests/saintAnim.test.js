"use strict";
/**
 * Animação dos Cavaleiros + interpolação dos outros jogadores (movimento
 * fluido) + golpe sincronizado (combo limpo, sem golpe duplicado).
 */
const assert = require("assert");
const path = require("path");
const SA = require(path.join(__dirname, "..", "web-export", "js", "saintAnim.js"));
const { WorldInstances } = require(path.join(__dirname, "..", "backend", "src", "world", "worldInstances.js"));

// 1) Caminhada em 4 tempos: passo A → neutro → passo B → neutro.
assert.deepStrictEqual([0, 1, 2, 3, 4].map(SA.walkColumn), [1, 0, 2, 0, 1]);
console.log("PASS: ciclo de caminhada em 4 tempos");

// 2) Golpe: avanço/impacto na coluna 3 e recuo ao neutro antes do próximo.
const dur = 0.28;
assert.strictEqual(SA.attackPhase(dur, dur).col, 3);
assert.strictEqual(SA.attackPhase(dur * 0.5, dur).col, 3);
assert.strictEqual(SA.attackPhase(dur * 0.2, dur).col, 0, "fim do golpe volta ao neutro");
assert.strictEqual(SA.attackPhase(0, dur).active, false);
// Duração sempre cabe no intervalo: golpes rápidos não "grudam" na pose de ataque.
assert.ok(SA.attackDuration(0.22, 0.28) < 0.22);
assert.strictEqual(SA.attackDuration(0.9, 0.28), 0.28);
assert.strictEqual(SA.attackDuration(null, 0.35), 0.35);
// Quadro com avanço do corpo na direção do golpe (direita = +x).
const fr = SA.frameFor({ facing: 3, attackAnim: dur * 0.6, attackAnimDur: dur });
assert.strictEqual(fr.col, 3);
assert.strictEqual(fr.row, 3);
assert.ok(fr.dx > 0 && fr.dy === 0);
console.log("PASS: golpe em fases com retorno ao neutro (combo legível)");

// 3) Interpolação: posição entre dois pacotes, sem tranco.
{
  const tr = SA.createTrack(100, 100);
  SA.pushSnapshot(tr, 1000, 100, 100, true, 1000, 3);
  SA.pushSnapshot(tr, 1150, 130, 100, true, 1150, 3);
  SA.pushSnapshot(tr, 1300, 160, 100, true, 1300, 3);
  const mid = SA.sample(tr, 1225);
  assert.ok(Math.abs(mid.x - 145) < 1e-6, `x=${mid.x}`);
  assert.strictEqual(mid.dir, 3);
  // pacote repetido/fora de ordem é ignorado
  assert.strictEqual(SA.pushSnapshot(tr, 1150, 999, 999, true, 1400, 3), false);
  // atraso: previsão limitada a MAX_EXTRAP_MS
  const ahead = SA.sample(tr, 1300 + 1000);
  assert.ok(ahead.x <= 160 + 30 * (SA.MAX_EXTRAP_MS / 150) + 1e-6, `extrap=${ahead.x}`);
  // parado: não extrapola
  SA.pushSnapshot(tr, 1450, 170, 100, false, 1450, 3);
  assert.strictEqual(SA.sample(tr, 5000).x, 170);
  // teleporte (portal): não atravessa o mapa interpolando
  SA.pushSnapshot(tr, 1600, 3000, 2000, false, 1600, 0);
  assert.strictEqual(tr.snaps.length, 1);
  assert.strictEqual(SA.sample(tr, 1500).x, 3000);
}
console.log("PASS: interpolação entre pacotes, previsão curta e teleporte");

// 4) Simulação: jogador andando a 200 px/s, pacotes a cada 150 ms com
// oscilação de rede. O desenho deve avançar de forma contínua (sem voltar
// nem dar saltos) e terminar parado no ponto certo.
{
  const tr = SA.createTrack(0, 0);
  const peer = { x: 0, y: 0, walkTime: 0 };
  const clock = SA.createClock();
  let sendT = 0;
  const arrivals = [];
  for (let i = 0; i <= 20; i++) {
    sendT = i * 150;
    const moving = i < 20;
    const x = Math.min(i, 19) * 30; // 200 px/s
    const jitter = (i * 37) % 90; // 0..89 ms
    arrivals.push({ at: sendT + 40 + jitter, t: sendT, x, moving });
  }
  arrivals.sort((a, b) => a.at - b.at);
  let prevX = 0;
  let maxJump = 0;
  let back = 0;
  let k = 0;
  for (let now = 0; now <= 4500; now += 16) {
    while (k < arrivals.length && arrivals[k].at <= now) {
      const a = arrivals[k++];
      clock.observe(a.at - 20, now); // horário do servidor ao responder
      SA.pushSnapshot(tr, a.t, a.x, 0, a.moving, clock.now(now), 3);
    }
    SA.stepPeer(peer, tr, clock.now(now), 0.016);
    const d = peer.x - prevX;
    if (d < -0.01) back += 1;
    maxJump = Math.max(maxJump, Math.abs(d));
    prevX = peer.x;
  }
  assert.strictEqual(back, 0, "não pode andar para trás");
  assert.ok(maxJump < 9, `salto máximo por quadro ${maxJump.toFixed(2)} px`);
  assert.strictEqual(Math.round(peer.x), 570, "para exatamente onde o jogador parou");
  assert.strictEqual(peer.moving, false);
  assert.ok(Math.abs(peer.walkTime - 570 / SA.stepLengthFor(200)) < 2, `passos acompanham a distância percorrida (${peer.walkTime.toFixed(1)})`);
  assert.ok(tr.delay >= SA.INTERP_DELAY_MS && tr.delay <= SA.MAX_DELAY_MS);
}
console.log("PASS: movimento remoto contínuo com rede oscilando");

// 5) Golpe remoto entra junto com a posição atrasada e só uma vez.
{
  const tr = SA.createTrack(0, 0);
  const peer = { x: 0, y: 0, pendingAtk: { t: 1000, dur: 0.2, dir: 2 } };
  SA.pushSnapshot(tr, 900, 0, 0, false, 900, 0);
  SA.pushSnapshot(tr, 1000, 0, 0, false, 1000, 0);
  SA.stepPeer(peer, tr, 1000, 0.016); // renderT ainda antes do golpe
  assert.ok(!(peer.attackAnim > 0));
  SA.stepPeer(peer, tr, 1000 + tr.delay + 1, 0.016);
  assert.ok(peer.attackAnim > 0 && peer.facing === 2 && peer.pendingAtk === null);
  for (let i = 0; i < 20; i++) SA.stepPeer(peer, tr, 1400 + i * 16, 0.016);
  assert.strictEqual(peer.attackAnim, 0);
}
console.log("PASS: golpe remoto sincronizado com a posição, tocado uma vez");

// 6) Servidor repassa o contador de golpes e aceita combo no ritmo do cliente.
{
  let t = 10000;
  const w = new WorldInstances({ now: () => t });
  w.sync({ account: "a", name: "A", mapId: "m", channel: 4, x: 100, y: 100, atkSeq: 7, atkDur: 200, hp: 100, maxHp: 100 });
  const r = w.sync({ account: "b", name: "B", mapId: "m", channel: 4, x: 120, y: 100, hp: 100000, maxHp: 100000 });
  const a = r.players.find((p) => p.account === "a");
  assert.strictEqual(a.atkSeq, 7);
  assert.strictEqual(a.atkDur, 200);
  assert.strictEqual(a.updatedAt, 10000);
  // golpes a 220 ms (mínimo do cliente) com a rede adiantando 30 ms: nenhum perdido
  let ok = 0;
  for (let i = 0; i < 6; i++) {
    t += i % 2 ? 190 : 250;
    const res = w.attackPeer({ attackerAccount: "a", targetKey: r.self.key, rawDamage: 10 });
    if (res.ok) ok++;
  }
  assert.strictEqual(ok, 6);
  // spam (macro) continua barrado
  t += 50;
  assert.strictEqual(w.attackPeer({ attackerAccount: "a", targetKey: r.self.key, rawDamage: 10 }).throttled, true);
}
console.log("PASS: servidor repassa golpes e mantém o anti-spam");

// 7) Buff do cavaleiro chega aos outros jogadores (só visual, limitado a 0..30 s).
{
  const w = new WorldInstances({ now: () => 5000 });
  w.sync({ account: "a", name: "A", mapId: "m", channel: 1, x: 10, y: 10, buff: 24.4, hp: 1, maxHp: 1 });
  w.sync({ account: "c", name: "C", mapId: "m", channel: 1, x: 12, y: 10, buff: 9999, hp: 1, maxHp: 1 });
  const r = w.sync({ account: "b", name: "B", mapId: "m", channel: 1, x: 20, y: 10, hp: 1, maxHp: 1 });
  assert.strictEqual(r.players.find((p) => p.account === "a").buff, 24);
  assert.strictEqual(r.players.find((p) => p.account === "c").buff, 30);
  assert.strictEqual(r.self.buff, 0);
}
console.log("PASS: buff do cavaleiro sincronizado para os outros jogadores");

// 8) Andar sem "deslizar": ritmo das pernas, golpe andando e direção estável.
{
  // ritmo: 6..8 trocas de quadro por segundo do Nv 1 andando (150 px/s) até o
  // teto (260 px/s correndo): acima de ~176 px/s o passo alonga em vez de acelerar
  for (const v of [150, 150 * 1.2, 210, 260, 260 * 1.2]) {
    const perSec = v / SA.stepLengthFor(v);
    assert.ok(perSec >= 6 && perSec <= SA.MAX_STEPS_PER_SEC + 1e-9, `ritmo das pernas ${perSec.toFixed(1)}/s a ${v.toFixed(0)} px/s`);
  }
  assert.strictEqual(SA.stepLengthFor(0), SA.STEP_PX);
  assert.strictEqual(SA.stepLengthFor(NaN), SA.STEP_PX);
  // golpe parado mostra a pose de ataque; andando, as pernas continuam no passo
  const still = SA.frameFor({ facing: 3, attackAnim: 0.2, attackAnimDur: 0.28, moving: false, walkTime: 1 });
  assert.strictEqual(still.col, 3);
  const walking = SA.frameFor({ facing: 3, attackAnim: 0.2, attackAnimDur: 0.28, moving: true, walkTime: 0 });
  assert.deepStrictEqual(walking, { col: SA.walkColumn(0), row: 3, dx: 0, dy: 0 });
  // direção: retas, diagonal mantém o lado anterior, diagonal nova = perfil
  assert.strictEqual(SA.facingFor(1, 0, 0), 3);
  assert.strictEqual(SA.facingFor(-1, 0.2, 0), 2);
  assert.strictEqual(SA.facingFor(0, -1, 3), 1);
  assert.strictEqual(SA.facingFor(0.7071, -0.7071, 1), 1, "diagonal cima-direita andando para cima continua de costas");
  assert.strictEqual(SA.facingFor(0.7071, -0.7071, 3), 3, "... e andando para a direita continua de perfil");
  assert.strictEqual(SA.facingFor(0.7071, 0.7071, 2), 3, "diagonal nova vira perfil");
  assert.strictEqual(SA.facingFor(0, 0, 2), 2, "parado mantém");
  // joystick oscilando perto de 45°: nenhuma troca de direção
  let flips = 0, f = 3;
  for (let i = 0; i < 120; i++) {
    const a = Math.PI / 4 + Math.sin(i * 0.7) * 0.12;
    const nf = SA.facingFor(Math.cos(a), Math.sin(a), f);
    if (nf !== f) flips++;
    f = nf;
  }
  assert.strictEqual(flips, 0, "sem piscar entre perfil e frente na diagonal");
}
console.log("PASS: pernas no ritmo, golpe andando sem congelar e direção estável");

// 9) Quina: andando reto contra a ponta de um bloco, contorna em vez de travar.
{
  const TS = 64, R = 18;
  // corredor vertical de 1 tile (x 64..128) entre paredes; o jogador chega por baixo, desalinhado
  const grid = [
    [1, 0, 1],
    [1, 0, 1],
    [0, 0, 0]
  ];
  const canOcc = (px, py) => {
    for (let ty = Math.floor((py - R) / TS); ty <= Math.floor((py + R) / TS); ty++) {
      for (let tx = Math.floor((px - R) / TS); tx <= Math.floor((px + R) / TS); tx++) {
        if (ty < 0 || tx < 0 || ty >= 3 || tx >= 3 || grid[ty][tx] === 1) return false;
      }
    }
    return true;
  };
  // centro x=78 (corredor livre só para x em 82..110): subindo direto trava
  let x = 78, y = 160;
  const step = 3.5;
  let stuck = 0;
  for (let i = 0; i < 60 && y > 60; i++) {
    if (canOcc(x, y - step)) { y -= step; continue; }
    const n = SA.cornerAssist(canOcc, x, y, 0, -step, SA.CORNER_PX);
    if (!n) { stuck++; continue; }
    x += n.dx; y += n.dy;
  }
  assert.strictEqual(stuck, 0, "não trava na entrada do corredor");
  assert.ok(y < 100 && x >= 82 && x <= 110, `entrou no corredor (x=${x}, y=${y})`);
  // parede inteira (sem quina por perto): não empurra
  assert.strictEqual(SA.cornerAssist(() => false, 0, 0, 3, 0, 22), null);
  // diagonal não usa o contorno
  assert.strictEqual(SA.cornerAssist(canOcc, 78, 160, 2.5, -2.5, 22), null);
}
console.log("PASS: contorna quinas de 1 tile sem travar");
