"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");

function pngSizeAndType(relPath) {
  const b = fs.readFileSync(path.join(root, relPath));
  assert.strictEqual(b.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `PNG inválido: ${relPath}`);
  return {
    w: b.readUInt32BE(16),
    h: b.readUInt32BE(20),
    colorType: b.readUInt8(25) // 6 = RGBA
  };
}

const manifestPath = path.join(root, "web-export/data/maps/preprocessed_atlas.json");
assert.ok(fs.existsSync(manifestPath), "preprocessed_atlas.json deve existir");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

assert.strictEqual(manifest.tileSizePx, 64);
assert.strictEqual(manifest.sheets.length, 16, "Todas as 16 sheets devem estar catalogadas");
assert.ok(manifest.totalUniquePieces >= 500, "Deve haver mais de 500 peças únicas catalogadas");
assert.ok(manifest.totalDuplicatesRemoved >= 20, "Deduplicação deve ter removido peças repetidas");

// 1. Verifica as 16 sheets limpas em PNG RGBA
for (const sh of manifest.sheets) {
  assert.ok(fs.existsSync(path.join(root, sh.cleanSheetPng)), `Sheet limpa ausente: ${sh.cleanSheetPng}`);
  const meta = pngSizeAndType(sh.cleanSheetPng);
  assert.strictEqual(meta.w, sh.sourceSize.w);
  assert.strictEqual(meta.h, sh.sourceSize.h);
  assert.strictEqual(meta.colorType, 6, `Sheet limpa deve ser PNG RGBA real: ${sh.cleanSheetPng}`);
}

// 2. Verifica os 13 atlas empacotados
const expectedMaps = [
  "asgard", "colinaestrelas", "coliseu", "dozecasas", "elisio",
  "grandemestre", "hades", "ilharainha", "jamir", "poseidon",
  "rodorio", "rozan", "santuario"
];
const atlasDims = {};
for (const m of expectedMaps) {
  const am = manifest.atlases[m];
  assert.ok(am, `Atlas ausente para o mapa ${m}`);
  const meta = pngSizeAndType(am.atlasImage);
  assert.strictEqual(meta.colorType, 6, `Atlas ${m} deve ter canal alpha RGBA`);
  assert.strictEqual(meta.w, am.atlasSize.w);
  assert.strictEqual(meta.h, am.atlasSize.h);
  atlasDims[m] = meta;
}

// 3. Verifica cada peça (<mapa>_<categoria>_<numero>, recorte, âncora no pé e colisão)
const seenIds = new Set();
const idRegex = /^[a-z]+_(piso|borda|estrutura|coluna|estatua|objeto|vegetacao|efeito|fundo)_\d{3}$/;

for (const p of manifest.pieces) {
  assert.ok(idRegex.test(p.id), `Nome fora do padrão <mapa>_<categoria>_<numero>: ${p.id}`);
  assert.ok(!seenIds.has(p.id), `ID duplicado: ${p.id}`);
  seenIds.add(p.id);

  const pieceMeta = pngSizeAndType(p.piecePng);
  assert.strictEqual(pieceMeta.w, p.size.w);
  assert.strictEqual(pieceMeta.h, p.size.h);

  // Retângulo dentro do atlas
  const ad = atlasDims[p.mapSlug];
  assert.ok(p.atlasRect.x >= 0 && p.atlasRect.y >= 0);
  assert.strictEqual(p.atlasRect.w, p.size.w);
  assert.strictEqual(p.atlasRect.h, p.size.h);
  assert.ok(p.atlasRect.x + p.atlasRect.w <= ad.w, `atlasRect ultrapassa largura em ${p.id}`);
  assert.ok(p.atlasRect.y + p.atlasRect.h <= ad.h, `atlasRect ultrapassa altura em ${p.id}`);

  // Âncora no pé
  assert.ok(p.anchor.x >= 0 && p.anchor.x <= p.size.w, `anchor.x inválido em ${p.id}`);
  assert.ok(p.anchor.y > 0 && p.anchor.y <= p.size.h, `anchor.y inválido em ${p.id}`);
  assert.ok(p.anchor.normY >= 0.5, `Âncora deve ficar na metade inferior/pé da peça em ${p.id}`);

  // Footprint de colisão coerente com a categoria
  if (["piso", "efeito", "fundo"].includes(p.category)) {
    assert.strictEqual(p.collision.solid, false);
  } else {
    assert.strictEqual(p.collision.solid, true);
    const fp = p.collision.footprintPx;
    assert.ok(fp && fp.w > 0 && fp.h > 0, `Footprint ausente em estrutura sólida ${p.id}`);
    assert.ok(fp.x >= 0 && fp.y >= 0 && fp.x + fp.w <= p.size.w && fp.y + fp.h <= p.size.h, `Footprint fora da peça em ${p.id}`);
  }
}

// 4. Verifica ASSET_REPORT.md
const reportPath = path.join(root, "ASSET_REPORT.md");
assert.ok(fs.existsSync(reportPath), "ASSET_REPORT.md deve existir na raiz");
const repTxt = fs.readFileSync(reportPath, "utf8");
for (const kw of ["vila_grega.webp", "objetos_mistos.webp", "jamiel.webp", "arena.webp", "relogio_fogo.webp"]) {
  assert.ok(repTxt.includes(kw), `ASSET_REPORT.md deve mencionar ${kw}`);
}

console.log(`PASS: ${manifest.sheets.length} sheets limpas, ${manifest.totalUniquePieces} peças recortadas, ${Object.keys(manifest.atlases).length} atlas + JSON + ASSET_REPORT validados!`);
