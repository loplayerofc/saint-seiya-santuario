#!/usr/bin/env node
/**
 * Gera as folhas dos chefes da Torre do Abismo a partir das artes aprovadas
 * (art/rift_bosses/*.png, fundo branco) no formato dos monstros do jogo:
 * 384×384 = 4 colunas (parado, passo 1, passo 2, ataque) × 4 linhas
 * (frente, costas, esquerda, direita), quadros de 96 px.
 *
 * Ferramenta avulsa (não é dependência do jogo):
 *   npm i --prefix /tmp/imgtools @napi-rs/canvas
 *   NODE_PATH=/tmp/imgtools/node_modules node scripts/build_rift_boss_sheets.js
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { createCanvas, loadImage } = require("@napi-rs/canvas");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "art", "rift_bosses");
const OUT = path.join(ROOT, "web-export", "assets", "sprites", "monsters");
const BOSSES = ["colossus", "eclipse", "specter"];
const F = 96;
const FIT = 90;

/** Fundo claro ligado à borda vira transparente (preenchimento a partir das bordas). */
function removeBackground(img) {
  const c = createCanvas(img.width, img.height);
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  const W = c.width, H = c.height;
  const isBg = (i) => {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    const mn = Math.min(r, gg, b), mx = Math.max(r, gg, b);
    return mn > 214 && mx - mn < 48;
  };
  const seen = new Uint8Array(W * H);
  const stack = [];
  for (let x = 0; x < W; x++) { stack.push(x, (H - 1) * W + x); }
  for (let y = 0; y < H; y++) { stack.push(y * W, y * W + W - 1); }
  while (stack.length) {
    const p = stack.pop();
    if (seen[p]) continue;
    seen[p] = 1;
    if (!isBg(p * 4)) continue;
    px[p * 4 + 3] = 0;
    const x = p % W, y = (p / W) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < W - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - W);
    if (y < H - 1) stack.push(p + W);
  }
  // fundo preso dentro da figura (ex.: entre braço e tronco): regiões claras grandes
  const minArea = Math.round(W * H * 0.0012);
  for (let p0 = 0; p0 < W * H; p0++) {
    if (seen[p0] || !isBg(p0 * 4)) continue;
    const comp = [];
    stack.push(p0);
    seen[p0] = 1;
    while (stack.length) {
      const p = stack.pop();
      comp.push(p);
      const x = p % W, y = (p / W) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
        if (q >= 0 && !seen[q] && isBg(q * 4)) { seen[q] = 1; stack.push(q); }
      }
    }
    if (comp.length >= minArea) for (const p of comp) px[p * 4 + 3] = 0;
  }
  g.putImageData(d, 0, 0);
  return c;
}

function bbox(c) {
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (d[(y * c.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Reduz com suavização e depois endurece o alfa (visual pixelado, sem franja). */
function shrink(c) {
  const b = bbox(c);
  const k = Math.min(FIT / b.w, FIT / b.h);
  const w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k));
  // duas etapas: menos serrilhado que reduzir direto de ~1000 px para 90
  const mid = createCanvas(w * 3, h * 3);
  const mg = mid.getContext("2d");
  mg.imageSmoothingQuality = "high";
  mg.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, mid.width, mid.height);
  const s = createCanvas(w, h);
  const sg = s.getContext("2d");
  sg.imageSmoothingQuality = "high";
  sg.drawImage(mid, 0, 0, w, h);
  const d = sg.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) d.data[i + 3] = d.data[i + 3] >= 110 ? 255 : 0;
  sg.putImageData(d, 0, 0);
  // contorno escuro de 1 px (igual aos outros sprites)
  const o = createCanvas(w + 2, h + 2);
  const og = o.getContext("2d");
  const src = sg.getImageData(0, 0, w, h).data;
  const od = og.createImageData(w + 2, h + 2);
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
  for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
    const i = ((y + 1) * (w + 2) + (x + 1)) * 4;
    if (solid(x, y)) {
      const j = (y * w + x) * 4;
      od.data[i] = src[j]; od.data[i + 1] = src[j + 1]; od.data[i + 2] = src[j + 2]; od.data[i + 3] = 255;
    } else if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
      od.data[i] = 18; od.data[i + 1] = 12; od.data[i + 2] = 24; od.data[i + 3] = 255;
    }
  }
  og.putImageData(od, 0, 0);
  return o;
}

function frame(g, spr, col, row, opt) {
  const sx = opt.scale || 1;
  const w = Math.round(spr.width * sx), h = Math.round(spr.height * sx);
  const x = col * F + Math.round((F - w) / 2) + (opt.dx || 0);
  const y = row * F + (F - h) - 2 + (opt.dy || 0);
  g.save();
  g.beginPath();
  g.rect(col * F, row * F, F, F);
  g.clip();
  if (opt.flip) {
    g.translate(x + w, y);
    g.scale(-1, 1);
    g.drawImage(spr, 0, 0, w, h);
  } else {
    g.drawImage(spr, x, y, w, h);
  }
  if (opt.shade) {
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = opt.shade;
    g.fillRect(col * F, row * F, F, F);
  }
  g.restore();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const id of BOSSES) {
    const img = await loadImage(fs.readFileSync(path.join(SRC, `${id}.png`)));
    const spr = shrink(removeBackground(img));
    const sheet = createCanvas(F * 4, F * 4);
    const g = sheet.getContext("2d");
    g.imageSmoothingEnabled = false;
    const rows = [
      { flip: false },                                   // frente
      { flip: false, shade: "rgba(8, 4, 16, 0.32)" },    // costas (mais escuro)
      { flip: true },                                    // esquerda
      { flip: false }                                    // direita
    ];
    rows.forEach((r, row) => {
      const lean = row === 2 ? -4 : (row === 3 ? 4 : 0);
      frame(g, spr, 0, row, r);
      frame(g, spr, 1, row, Object.assign({}, r, { dy: -2, dx: lean ? lean / 2 : -1 }));
      frame(g, spr, 2, row, Object.assign({}, r, { dy: -2, dx: lean ? lean / 2 : 1 }));
      frame(g, spr, 3, row, Object.assign({}, r, { scale: 1.05, dx: lean * 1.5, dy: 1, shade: r.shade || "rgba(255, 255, 255, 0.10)" }));
    });
    const out = path.join(OUT, `rift_${id}.png`);
    fs.writeFileSync(out, sheet.toBuffer("image/png"));
    console.log("ok", path.relative(ROOT, out), `${spr.width}x${spr.height}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
