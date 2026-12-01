// Pisos contínuos: as células dos tilesets novos em `mapa/terreno.png` (e no
// fallback `terrain_atlas_64.png`) não podem ter moldura branca, linha preta,
// marca de registro, anel de lama na água nem "faixa lisa" — cada um desses
// artefatos desenhava um "quadrado solto" entre tiles (grade visível nos anéis
// de caça, no mar de Poseidon e no gramado das Casas).
//
// Regenerados por scripts/polish_regional_art.js (determinístico). Este teste
// impede que uma futura re-splice dos sheets do usuário volte a gravar as
// molduras por cima (mesmo sintoma do commit 785c6bc).
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { PNG } = require(path.join(__dirname, "..", "node_modules", "pngjs"));

const ROOT = path.join(__dirname, "..");
const SHEETS = [
  path.join(ROOT, "web-export", "assets", "remake", "mapa", "terreno.png"),
  path.join(ROOT, "web-export", "assets", "tiles", "terrain_atlas_64.png")
];
const T = 64, COLS = 8;

function cellPixels(img, id) {
  const idx = id - 200;
  const ox = (idx % COLS) * T, oy = Math.floor(idx / COLS) * T;
  const px = [];
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const i = ((oy + y) * img.width + ox + x) * 4;
      px.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
    }
  }
  return px;
}
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const whiteish = (c) => lum(c) > 195 && Math.max(...c) - Math.min(...c) < 45;
const blackish = (c) => lum(c) < 14 && Math.max(...c) - Math.min(...c) < 14;

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL: ${name}\n  ${err.message}`);
  }
}

for (const file of SHEETS) {
  if (!fs.existsSync(file)) continue;
  const img = PNG.sync.read(fs.readFileSync(file));
  const label = path.basename(path.dirname(file)) + "/" + path.basename(file);

  test(`${label}: molduras brancas/pretas apagadas (terra 228, pedra 237, calçamento 253)`, () => {
    for (const id of [228, 229, 230, 231, 237, 238, 239, 240, 245, 246, 247, 248, 253, 254, 255, 256]) {
      const px = cellPixels(img, id);
      // nenhuma linha do topo pode ser ~toda moldura (banda branca do sheet)
      for (const y of [0, 1, 2, 3]) {
        let n = 0;
        for (let x = 0; x < T; x++) if (whiteish(px[y * T + x]) || blackish(px[y * T + x])) n++;
        assert.ok(n < T * 0.55, `célula ${id} linha y${y}: ${n}/${T} px de moldura — moldura branca/preta de volta?`);
      }
      // marcas em T (colunas centrais não podem descer mais que 6 px de moldura)
      for (const x of [20, 24, 28, 32]) {
        let d = 0;
        while (d < 20 && (whiteish(px[d * T + x]) || blackish(px[d * T + x]))) d++;
        assert.ok(d <= 6, `célula ${id} coluna x${x}: marca de registro com ${d} px`);
      }
    }
  });

  test(`${label}: água 249-252 sem anel lamacento (R ≥ B) nem linha branca`, () => {
    for (const id of [249, 250, 251, 252]) {
      const px = cellPixels(img, id);
      let olive = 0, whiteRows = 0;
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < T; x++) {
          const c = px[y * T + x];
          const dEdge = Math.min(x, y, T - 1 - x, T - 1 - y);
          if (dEdge < 6 && c[0] >= c[2] && c[0] > 60) olive++;
          if (whiteish(c)) whiteRows++;
        }
      }
      assert.ok(olive < 30, `célula ${id}: ${olive} px lamacentos na borda (anel do sheet de volta?)`);
      assert.ok(whiteRows < 40, `célula ${id}: ${whiteRows} px brancos (grade/marcas de volta?)`);
    }
  });

  test(`${label}: grama 222-227 sem faixa escura na borda (moldura do "gramado")`, () => {
    for (const id of [222, 223, 224, 225, 226, 227]) {
      const px = cellPixels(img, id);
      // as 4 primeiras linhas não podem ser bem mais escuras que o miolo
      // (a moldura do sheet era um retângulo escurecido em cada célula)
      const mean = (rows) => {
        let s = 0, n = 0;
        for (const y of rows) for (let x = 0; x < T; x++) { s += lum(px[y * T + x]); n++; }
        return s / n;
      };
      const topMean = mean([0, 1, 2, 3]);
      const midMean = mean([10, 11, 12, 13, 14, 15]);
      assert.ok(topMean > midMean * 0.72, `célula ${id}: topo ${topMean.toFixed(0)} vs miolo ${midMean.toFixed(0)} — faixa escura de volta?`);
    }
  });

  test(`${label}: trilha de Asgard 214-217 e cristal 257-260 sem costura por tile`, () => {
    for (const id of [214, 215, 216, 217, 257, 258, 259, 260]) {
      const px = cellPixels(img, id);
      for (const y of [0, 1, 2, 3]) {
        let n = 0;
        for (let x = 0; x < T; x++) if (whiteish(px[y * T + x]) || blackish(px[y * T + x])) n++;
        assert.ok(n < T * 0.55, `célula ${id} linha y${y}: ${n}/${T} px de moldura`);
      }
    }
  });
}

if (failed) process.exit(1);
console.log("\nTudo certo: pisos contínuos nos dois sheets.");
