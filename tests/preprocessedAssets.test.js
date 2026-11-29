"use strict";
/**
 * Atlas do remake usados pelo jogo: confere as peças de web-export/js/remakePieces.js
 * (o que o motor realmente desenha) contra os PNGs reais em assets/remake/atlases.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const RP = require(path.join(root, "web-export/js/remakePieces.js"));

function pngSizeAndType(relPath) {
  const b = fs.readFileSync(path.join(root, relPath));
  assert.strictEqual(b.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `PNG inválido: ${relPath}`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b.readUInt8(25) };
}

// 1. Os 14 atlas existem (13 de mapa + "casas", monumentos das Casas do Zodíaco), são RGBA e têm o tamanho declarado
const expectedMaps = [
  "asgard", "colinaestrelas", "coliseu", "dozecasas", "elisio",
  "grandemestre", "hades", "ilharainha", "jamir", "poseidon",
  "rodorio", "rozan", "santuario", "casas"
];
assert.deepStrictEqual(Object.keys(RP.ATLASES).sort(), expectedMaps.slice().sort(), "atlas declarados");
const atlasDims = {};
for (const m of expectedMaps) {
  const a = RP.ATLASES[m];
  const meta = pngSizeAndType(path.posix.join("web-export", a.image));
  assert.strictEqual(meta.colorType, 6, `Atlas ${m} deve ter canal alpha RGBA`);
  assert.strictEqual(meta.w, a.w, `largura do atlas ${m}`);
  assert.strictEqual(meta.h, a.h, `altura do atlas ${m}`);
  atlasDims[m] = meta;
}

// 2. Cada peça: nome padrão, recorte dentro do atlas, âncora no pé e colisão coerente
const idRegex = /^[a-z]+_(piso|borda|estrutura|coluna|estatua|objeto|vegetacao|efeito|fundo)_\d{3}$/;
const ids = RP.ids();
assert.ok(ids.length >= 500, "Deve haver mais de 500 peças únicas");
assert.strictEqual(new Set(ids).size, ids.length, "IDs duplicados");
for (const id of ids) {
  const p = RP.get(id);
  assert.ok(idRegex.test(id), `Nome fora do padrão <mapa>_<categoria>_<numero>: ${id}`);
  const ad = atlasDims[p.atlas];
  assert.ok(ad, `Atlas desconhecido em ${id}`);
  assert.ok(p.w > 0 && p.h > 0, `Tamanho inválido em ${id}`);
  assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= ad.w && p.y + p.h <= ad.h, `Recorte fora do atlas em ${id}`);
  assert.ok(p.ax >= 0 && p.ax <= p.w, `anchor.x inválido em ${id}`);
  assert.ok(p.ay > 0 && p.ay <= p.h && p.ay >= p.h * 0.5, `Âncora deve ficar no pé da peça em ${id}`);
  if (["piso", "efeito", "fundo"].includes(p.category)) {
    assert.strictEqual(p.solid, false, `Peça de chão não pode bloquear: ${id}`);
  } else if (p.solid) {
    const fp = p.fp;
    assert.ok(fp && fp.w > 0 && fp.h > 0, `Footprint ausente em estrutura sólida ${id}`);
    assert.ok(fp.x >= 0 && fp.y >= 0 && fp.x + fp.w <= p.w && fp.y + fp.h <= p.h, `Footprint fora da peça em ${id}`);
  }
}

console.log(`PASS: ${expectedMaps.length} atlas RGBA e ${ids.length} peças do remake validadas.`);
