#!/usr/bin/env node
/**
 * Atlas "casas": monumentos-assinatura das Casas do Zodíaco (estátua de Touro,
 * balança de Libra, escorpião, centauro, Excalibur, roseira de Peixes).
 *
 * Fonte: ilustrações em alta resolução sobre fundo magenta (#FF00FF) em
 * art/casas/ (versionadas). O script:
 *   1. recorta o magenta (com limpeza da franja rosada nas bordas);
 *   2. apara a caixa útil e reduz por média de área até a altura de jogo;
 *   3. binariza o alfa (bordas nítidas de pixel art, sem halo);
 *   4. empacota numa linha em assets/remake/atlases/casas_atlas.png e grava
 *      as entradas em js/remakePieces.js (atlas "casas", ids casas_*).
 *
 * Uso: npm i --no-save pngjs && node scripts/build_house_atlas.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "art", "casas");
const OUT = path.join(ROOT, "web-export", "assets", "remake", "atlases", "casas_atlas.png");
const PIECES = path.join(ROOT, "web-export", "js", "remakePieces.js");

// id, arquivo-fonte, altura no jogo (px), base sólida (fração da altura), categoria
const ITEMS = [
  ["casas_estatua_001", "touro_estatua.png", 150, 0.3, "estatua"],
  ["casas_estatua_002", "libra_balanca.png", 150, 0.22, "estatua"],
  ["casas_estatua_003", "escorpiao_estatua.png", 132, 0.3, "estatua"],
  ["casas_estatua_004", "sagitario_centauro.png", 160, 0.26, "estatua"],
  ["casas_objeto_001", "capricornio_excalibur.png", 112, 0.42, "objeto"],
  ["casas_vegetacao_001", "peixes_roseira.png", 76, 0.45, "vegetacao"]
];

function isKey(r, g, b) {
  // magenta e tons rosados de fundo (com ruído de compressão)
  return r > 150 && b > 150 && g < 110 && Math.abs(r - b) < 80;
}

function keyAndTrim(img) {
  const { width: W, height: H, data } = img;
  const a = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) a[i] = isKey(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) ? 0 : 255;
  // despill: pixels opacos vizinhos do fundo perdem o tom magenta
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!a[i]) continue;
    let edge = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !a[ny * W + nx]) { edge = true; break; }
    }
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const spill = Math.min(r, b) - g;
    if (edge && spill > 40) a[i] = 0;
    else if (spill > 30) { const m = (r + b) / 2 - spill * 0.5; data[i * 4] = Math.min(r, m); data[i * 4 + 2] = Math.min(b, m); }
  }
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { data, a, W, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function downscale(k, targetH) {
  const s = k.h / targetH;
  const w = Math.max(1, Math.round(k.w / s)), h = targetH;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx0 = k.x0 + x * s, sy0 = k.y0 + y * s;
    let r = 0, g = 0, b = 0, n = 0, tot = 0;
    for (let yy = Math.floor(sy0); yy < Math.ceil(sy0 + s); yy++) for (let xx = Math.floor(sx0); xx < Math.ceil(sx0 + s); xx++) {
      tot++;
      const i = yy * k.W + xx;
      if (!k.a[i]) continue;
      r += k.data[i * 4]; g += k.data[i * 4 + 1]; b += k.data[i * 4 + 2]; n++;
    }
    const o = (y * w + x) * 4;
    if (n / Math.max(1, tot) >= 0.5) { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255; }
  }
  // contorno escuro de 1px onde a peça encontra o vazio embaixo/direita (leitura no chão claro)
  return { w, h, px: out };
}

function main() {
  const parts = [];
  for (const [id, file, th, base, cat] of ITEMS) {
    const f = path.join(SRC, file);
    if (!fs.existsSync(f)) { console.error("fonte ausente:", f); process.exit(1); }
    const img = PNG.sync.read(fs.readFileSync(f));
    const k = keyAndTrim(img);
    parts.push(Object.assign(downscale(k, th), { id, base, cat }));
  }
  const pad = 2;
  const W = parts.reduce((s, p) => s + p.w + pad, pad);
  const H = Math.max(...parts.map((p) => p.h)) + pad * 2;
  const atlas = new PNG({ width: W, height: H });
  let x = pad;
  const raw = {};
  for (const p of parts) {
    for (let y = 0; y < p.h; y++) for (let xx = 0; xx < p.w; xx++) {
      const s = (y * p.w + xx) * 4, d = ((pad + y) * W + x + xx) * 4;
      for (let c = 0; c < 4; c++) atlas.data[d + c] = p.px[s + c];
    }
    const fh = Math.round(p.h * p.base), fw = Math.round(p.w * 0.66);
    raw[p.id] = ["casas", x, pad, p.w, p.h, Math.round(p.w / 2), p.h, 1, Math.round((p.w - fw) / 2), p.h - fh, fw, fh, 0, p.cat];
    x += p.w + pad;
  }
  fs.writeFileSync(OUT, PNG.sync.write(atlas));
  console.log("ok", path.relative(ROOT, OUT), `${W}x${H}`);

  // grava no remakePieces.js (idempotente: substitui entradas casas_* e o atlas)
  let js = fs.readFileSync(PIECES, "utf8");
  const atlasM = js.match(/const ATLASES = (\{.*?\});\n/);
  const rawM = js.match(/const RAW = (\{.*\});\n/);
  const atlases = JSON.parse(atlasM[1]);
  atlases.casas = { image: "assets/remake/atlases/casas_atlas.png", w: W, h: H };
  const RAW = JSON.parse(rawM[1]);
  for (const k of Object.keys(RAW)) if (k.startsWith("casas_")) delete RAW[k];
  Object.assign(RAW, raw);
  js = js.replace(atlasM[0], `const ATLASES = ${JSON.stringify(atlases)};\n`).replace(rawM[0], `const RAW = ${JSON.stringify(RAW)};\n`);
  fs.writeFileSync(PIECES, js);
  console.log("ok", path.relative(ROOT, PIECES), Object.keys(raw).join(", "));
}
main();
