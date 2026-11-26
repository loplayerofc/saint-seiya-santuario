"use strict";
// Atlas único de buffs (web-export/assets/fx/buff_auras.png): recortes, envelope e desenho.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const BAF = require(path.join(__dirname, "../web-export/js/buffAuraFx.js"));

// 10 efeitos, índices únicos 0..9, incluindo os 5 buffs de personagem
assert.strictEqual(Object.keys(BAF.EFFECTS).length, 10);
assert.deepStrictEqual(Object.values(BAF.EFFECTS).sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
for (const id of ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"]) assert.ok(id in BAF.EFFECTS, id);

// Recortes dentro do atlas 768×1600, sem sobreposição entre anel e partículas
for (let e = 0; e < 10; e++) {
  for (let f = 0; f < 4; f++) {
    const r = BAF.cell(e, f, false);
    const p = BAF.cell(e, f, true);
    assert.ok(r.sx >= 0 && r.sx + r.sw <= 768 && r.sy >= 0 && r.sy + r.sh <= 1600, `anel ${e}/${f}`);
    assert.ok(p.sx + p.sw <= 768 && p.sy + p.sh <= 1600, `partículas ${e}/${f}`);
    assert.strictEqual(p.sy, r.sy + r.sh);
  }
}
assert.deepStrictEqual(BAF.cell(3, 2, false), { sx: 384 + 192, sy: 320, sw: 96, sh: 192 });
assert.deepStrictEqual(BAF.cell(0, 5, false), BAF.cell(0, 1, false), "quadros em laço");
assert.deepStrictEqual(BAF.cell(0, -1, false), BAF.cell(0, 3, false), "quadro negativo");

// Envelope: cresce no início, cheio no meio, pisca no fim, some no fade
const start = BAF.envelope(0, 30, 0);
assert.ok(start.scale < 0.6 && start.alpha < 0.4);
assert.deepStrictEqual(BAF.envelope(10, 20, 0), { alpha: 1, scale: 1 });
let minA = 1;
for (let t = 25; t < 30; t += 0.05) minA = Math.min(minA, BAF.envelope(t, 30 - t, 0).alpha);
assert.ok(minA < 0.5, "pisca nos últimos 5 s");
assert.strictEqual(BAF.envelope(30, 0, 0.25).alpha, 0.5);
assert.strictEqual(BAF.envelope(30, 0, 0.0001).alpha < 0.01, true);

// Desenho: chama drawImage nas duas passadas, ignora efeito desconhecido e alpha 0
const calls = [];
const ctx = new Proxy({}, {
  get: (_, k) => (k === "drawImage" ? (...a) => calls.push(a) : (typeof k === "string" && /^(save|restore|beginPath|rect|clip)$/.test(k) ? () => {} : undefined)),
  set: () => true
});
const img = {};
assert.strictEqual(BAF.draw(ctx, img, "back", "nope", { cx: 0, feetY: 0 }), false);
assert.strictEqual(BAF.draw(ctx, null, "back", "pegasus", { cx: 0, feetY: 0 }), false);
assert.strictEqual(BAF.draw(ctx, img, "back", "pegasus", { cx: 100, feetY: 200, alpha: 0 }), true);
assert.strictEqual(calls.length, 0);
BAF.draw(ctx, img, "back", "pegasus", { cx: 100, feetY: 200, size: 88, t: 1 });
assert.strictEqual(calls.length, 2, "anel + brilho");
const [, sx, sy, sw, sh, dx, dy, dw, dh] = calls[0];
assert.strictEqual(sy, 0); assert.strictEqual(sw, 96); assert.strictEqual(sh, 192);
assert.ok(sx >= 384 && sx < 768, "pegasus fica na coluna direita");
assert.ok(dh > 88 * 1.4 && dh < 88 * 1.7, "anel ~1,5× o sprite");
assert.ok(Math.abs(dx + dw / 2 - 100) <= 1, "centrado no jogador");
assert.ok(dy + dh > 200 - 30 && dy < 200 - 88, "envolve o corpo");
calls.length = 0;
BAF.draw(ctx, img, "front", "pegasus", { cx: 100, feetY: 200, t: 1 });
assert.strictEqual(calls.length, 2, "arco da frente + partículas");
calls.length = 0;
BAF.draw(ctx, img, "front", "gold_halo", { cx: 100, feetY: 200, particles: false });
assert.strictEqual(calls.length, 1);

// O jogo carrega o atlas e o script antes do engine
const html = fs.readFileSync(path.join(__dirname, "../web-export/index.html"), "utf8");
assert.ok(html.indexOf("js/buffAuraFx.js") > 0 && html.indexOf("js/buffAuraFx.js") < html.indexOf("js/engine.js"));
assert.ok(fs.readFileSync(path.join(__dirname, "../web-export/js/main.js"), "utf8").includes("assets/fx/buff_auras.png"));
console.log("PASS: atlas de buffs (recortes, envelope, desenho e carregamento)");
