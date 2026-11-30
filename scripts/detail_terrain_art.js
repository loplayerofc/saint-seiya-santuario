#!/usr/bin/env node
/**
 * Pisos detalhados de todos os mapas: troca os tiles "lisos" (ruído chapado)
 * por pixel art com relevo, no estilo do basalto rachado de lava (o piso de
 * referência aprovado).
 *
 * Princípios (iguais para todos os terrenos):
 *  - Luz única de cima/esquerda: cada piso tem um mapa de altura e é sombreado
 *    por relevo (bisel claro em cima/esquerda, sombra embaixo/direita).
 *  - Rampa de cor limitada (6-8 tons por terreno) com pontilhado ordenado 4x4,
 *    em vez de cor por pixel solta (que virava "chuvisco").
 *  - Sem costura: a base de cada terreno é periódica em 64 px e é a MESMA em
 *    todas as variações; as variações só acrescentam detalhes no miolo (margem
 *    de 6 px), então qualquer combinação de vizinhos encaixa.
 *  - Elementos com volume (pedrinhas, tufos, cristais) recebem sombra projetada
 *    para baixo/direita, como os objetos do mapa.
 *
 * Células (ids de tile do jogo; terreno.png = id-200, biomas.png = id-100):
 *   grama 222-227 · terra 228-231 · mármore 232-236 · estrada 237-240 ·
 *   terra escura 241-244 · estrada de terra 245-248 · gelo 206-209 ·
 *   trilha de Asgard 214-217 · água glacial 218-221 · calçamento 253-256 ·
 *   chão de cristal 257-260 · pedra de lava 265-268 · rocha do platô 269-272 ·
 *   rocha de Jamiel 281-284 · mármore de Poseidon 289-292 · areia carmim 293-296 ·
 *   planalto de Jamiel 297-299 · rio de magma 150.
 *   neve 200-205.
 * Mantidos como estão (já detalhados): água 249-252, basalto 261-264
 * e os tiles do Santuário 164-166.
 *
 * Determinístico e idempotente. Uso:
 *   npm i --no-save pngjs && node scripts/detail_terrain_art.js [--preview arquivo.png]
 */
"use strict";
const { PNG } = require("pngjs");
const fs = require("fs");
const path = require("path");

const ASSETS = path.join(__dirname, "..", "web-export", "assets");
const SHEETS = {
  terrain: [path.join(ASSETS, "remake", "mapa", "terreno.png"), path.join(ASSETS, "tiles", "terrain_atlas_64.png")],
  biome: [path.join(ASSETS, "remake", "mapa", "biomas.png"), path.join(ASSETS, "tiles", "biome_tiles_64.png")]
};
const T = 64;
const COLS = 8;

// =====================================================================
// utilidades
// =====================================================================
function hash(...n) {
  let h = 2166136261 >>> 0;
  for (const v of n) {
    h ^= (v | 0) + 0x9e3779b9 + (h << 6) + (h >>> 2);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mod = (a, n) => ((a % n) + n) % n;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const sstep = (a, b, v) => smooth(clamp((v - a) / (b - a), 0, 1));
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]].map((r) => r.map((v) => v / 16 - 0.47));

/** Ruído de valor periódico (período 64, grade g). */
function vnoise(x, y, g, seed) {
  const s = T / g;
  const fx = x / s, fy = y / s;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = smooth(fx - x0), ty = smooth(fy - y0);
  const v = (i, j) => hash(mod(i, g), mod(j, g), seed);
  return lerp(lerp(v(x0, y0), v(x0 + 1, y0), tx), lerp(v(x0, y0 + 1), v(x0 + 1, y0 + 1), tx), ty);
}
/** fBm periódico: soma de oitavas (g, 2g, 4g...). Resultado ~0..1. */
function fbm(x, y, g, oct, seed) {
  let s = 0, a = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += vnoise(x, y, g << o, seed + o * 31) * a; n += a; a *= 0.5; }
  return s / n;
}
/** Worley periódico: {f1, f2, id1, id2, px, py} (id da célula mais próxima e da 2ª). */
function worley(x, y, g, seed, jit = 0.8) {
  const s = T / g;
  const cx = Math.floor(x / s), cy = Math.floor(y / s);
  let f1 = 1e9, f2 = 1e9, id1 = 0, id2 = 0, p1x = 0, p1y = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gi = cx + i, gj = cy + j;
      const mi = mod(gi, g), mj = mod(gj, g);
      const px = (gi + 0.5 + (hash(mi, mj, seed) - 0.5) * jit) * s;
      const py = (gj + 0.5 + (hash(mi, mj, seed + 101) - 0.5) * jit) * s;
      const d = Math.hypot(x - px, y - py);
      const id = mj * g + mi;
      if (d < f1) { f2 = f1; id2 = id1; f1 = d; id1 = id; p1x = px; p1y = py; } else if (d < f2) { f2 = d; id2 = id; }
    }
  }
  return { f1, f2, id1, id2, px: p1x, py: p1y };
}

/** Superfície de trabalho 64x64 em RGB float, com acesso periódico. */
class Tile {
  constructor() { this.c = new Float32Array(T * T * 3); }
  set(x, y, rgb) { const i = (mod(y, T) * T + mod(x, T)) * 3; this.c[i] = rgb[0]; this.c[i + 1] = rgb[1]; this.c[i + 2] = rgb[2]; }
  get(x, y) { const i = (mod(y, T) * T + mod(x, T)) * 3; return [this.c[i], this.c[i + 1], this.c[i + 2]]; }
  blend(x, y, rgb, a) { this.set(x, y, mix(this.get(x, y), rgb, a)); }
  shade(x, y, k) { const c = this.get(x, y); this.set(x, y, [c[0] * k, c[1] * k, c[2] * k]); }
  clone() { const t = new Tile(); t.c.set(this.c); return t; }
  toPixels() {
    const out = new Array(T * T);
    for (let i = 0; i < T * T; i++) out[i] = [0, 1, 2].map((k) => clamp(Math.round(this.c[i * 3 + k]), 0, 255));
    return out;
  }
}

/** Cor de uma rampa (lista de tons) para t em 0..1, com pontilhado ordenado. */
function ramp(pal, t, x, y, dither = 0.55) {
  const f = clamp(t, 0, 1) * (pal.length - 1) + BAYER[mod(y, 4)][mod(x, 4)] * dither;
  return pal[clamp(Math.round(f), 0, pal.length - 1)];
}

/** Grade de altura periódica + iluminação por relevo (luz de cima/esquerda). */
function heightField(fn) {
  const h = new Float32Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) h[y * T + x] = fn(x, y);
  const at = (x, y) => h[mod(y, T) * T + mod(x, T)];
  const light = (x, y) => (at(x - 1, y - 1) - at(x + 1, y + 1)) * 0.7 + (at(x - 1, y) - at(x + 1, y)) * 0.3;
  return { at, light };
}

// ---------- carimbos (detalhes com volume) ----------
/** Pedrinha elíptica sombreada pela normal, com sombra projetada. */
function pebble(tile, cx, cy, rx, ry, pal, opt = {}) {
  const shadow = opt.shadow != null ? opt.shadow : 0.62;
  const sh = opt.shadowOffset || 1;
  // sombra projetada (embaixo/direita)
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + sh + 1); y++) {
    for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + sh + 1); x++) {
      const dx = (x + 0.5 - cx - sh) / (rx + 0.3), dy = (y + 0.5 - cy - sh) / (ry + 0.3);
      if (dx * dx + dy * dy <= 1) tile.shade(x, y, shadow);
    }
  }
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      const r2 = dx * dx + dy * dy;
      if (r2 > 1) continue;
      const nz = Math.sqrt(1 - r2);
      let l = (-dx * 0.55 - dy * 0.65 + nz * 0.55);
      if (r2 > 0.62 && (dx + dy) > 0.2) l -= 0.35; // contorno escuro embaixo/direita
      tile.set(x, y, ramp(pal, clamp(0.38 + l * 0.6, 0, 1), x, y, 0.35));
    }
  }
}
/** Tufo de grama: lâminas de 1 px, base escura e ponta clara. */
function tuft(tile, bx, by, pal, seed, opt = {}) {
  const n = opt.blades || 3 + Math.floor(hash(seed, 1) * 3);
  const hmax = opt.h || 6;
  tile.shade(bx, by + 1, 0.72); tile.shade(bx + 1, by + 1, 0.72); tile.shade(bx - 1, by + 1, 0.8);
  for (let b = 0; b < n; b++) {
    const ox = Math.round((b - (n - 1) / 2) * 1.2 + (hash(seed, b, 2) - 0.5));
    const hgt = 2 + Math.floor(hash(seed, b, 3) * (hmax - 2));
    const lean = hash(seed, b, 4) < 0.33 ? -1 : hash(seed, b, 4) > 0.66 ? 1 : 0;
    for (let k = 0; k < hgt; k++) {
      const t = k / Math.max(1, hgt - 1);
      const x = bx + ox + (k >= hgt - 2 ? lean : 0);
      const y = by - k;
      tile.set(x, y, pal[clamp(Math.round(lerp(1, pal.length - 1, t)), 0, pal.length - 1)]);
    }
  }
}
/** Florzinha: 4 pétalas + miolo. */
function flower(tile, x, y, petal, core) {
  tile.shade(x + 1, y + 2, 0.7);
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) tile.set(x + dx, y + dy, petal);
  tile.set(x, y, core);
}
/** Trinca: caminhada aleatória com borda clara embaixo (relevo afundado). */
function crack(tile, sx, sy, len, seed, dark, lightC, bounds = [5, 58]) {
  let x = sx, y = sy;
  let dir = hash(seed, 0) * Math.PI * 2;
  for (let i = 0; i < len; i++) {
    if (x < bounds[0] || y < bounds[0] || x > bounds[1] || y > bounds[1]) break;
    tile.set(x, y, dark);
    if (lightC) tile.blend(x, y + 1, lightC, 0.5);
    dir += (hash(seed, i, 7) - 0.5) * 1.3;
    x = Math.round(x + Math.cos(dir)); y = Math.round(y + Math.sin(dir));
  }
}
const inner = (seed, k, axis, m = 6) => m + Math.floor(hash(seed, k, axis) * (T - 2 * m));

// =====================================================================
// terrenos
// =====================================================================

// ---------- GRAMA (222-227) ----------
const GRASS = ["#163a17", "#1f4f1e", "#2a6626", "#367e2d", "#469634", "#5aac3c", "#76c24b", "#9ad662"].map(hex);
const GRASS_BLADE = ["#1c4a1b", "#2f7029", "#4a9a35", "#6cbc45", "#9ddb66"].map(hex);
function grassBase() {
  const t = new Tile();
  const hf = heightField((x, y) => fbm(x, y, 4, 3, 11) * 6 + fbm(x, y, 16, 2, 12) * 2);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const patch = fbm(x, y, 2, 3, 13); // manchas grandes claras/escuras
      const v = 0.32 + (patch - 0.5) * 0.55 + hf.light(x, y) * 0.22 + (hash(x, y, 14) - 0.5) * 0.08;
      t.set(x, y, ramp(GRASS, v, x, y));
    }
  }
  // tufos periódicos (grade com jitter): dão a textura de gramado
  const g = 9, s = T / g;
  for (let j = 0; j < g; j++) {
    for (let i = 0; i < g; i++) {
      if (hash(i, j, 15) > 0.82) continue;
      const bx = Math.round((i + 0.2 + hash(i, j, 16) * 0.6) * s), by = Math.round((j + 0.3 + hash(i, j, 17) * 0.6) * s);
      tuft(t, bx, by, GRASS_BLADE, i * 31 + j, { h: 5 + Math.floor(hash(i, j, 18) * 3) });
    }
  }
  // folhinhas soltas
  for (let k = 0; k < 40; k++) {
    const x = Math.floor(hash(k, 19) * T), y = Math.floor(hash(k, 20) * T);
    t.set(x, y, hash(k, 21) > 0.5 ? GRASS_BLADE[4] : GRASS_BLADE[0]);
  }
  return t;
}
function grassTile(v) {
  const t = grassBase();
  const S = 300 + v;
  if (v === 1) { // trevo / folhagem mais escura
    for (let k = 0; k < 4; k++) {
      const cx = inner(S, k, 1, 10), cy = inner(S, k, 2, 10);
      for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, 1], [0, 1]]) t.set(cx + dx, cy + dy, GRASS[2 + ((dx + dy) & 1)]);
      t.set(cx - 1, cy - 1, GRASS[6]); t.set(cx + 1, cy + 2, GRASS[0]);
    }
  }
  if (v === 2) { // flores brancas e amarelas
    for (let k = 0; k < 6; k++) flower(t, inner(S, k, 1, 8), inner(S, k, 2, 8), k % 2 ? hex("#fbf6e4") : hex("#ffd84a"), k % 2 ? hex("#e8b830") : hex("#c4771c"));
  }
  if (v === 3) { // pedrinhas no gramado
    const P = ["#4c4a44", "#6b6860", "#8d8a80", "#b2aea2", "#d4d0c4"].map(hex);
    pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 3, 2.2, P);
    pebble(t, inner(S, 1, 1, 12), inner(S, 1, 2, 12), 2, 1.6, P);
    pebble(t, inner(S, 2, 1, 12), inner(S, 2, 2, 12), 1.6, 1.2, P);
    tuft(t, inner(S, 3, 1, 10), inner(S, 3, 2, 10), GRASS_BLADE, 77, { blades: 5, h: 7 });
  }
  if (v === 4) { // poucas flores amarelas (muito usado: discreto)
    for (let k = 0; k < 3; k++) flower(t, inner(S, k, 1, 10), inner(S, k, 2, 10), hex("#ffd84a"), hex("#c4771c"));
  }
  if (v === 5) { // flores lilás + cogumelo
    for (let k = 0; k < 4; k++) flower(t, inner(S, k, 1, 9), inner(S, k, 2, 9), hex("#c89af0"), hex("#fff2a0"));
    const mx = inner(S, 9, 1, 12), my = inner(S, 9, 2, 12);
    t.shade(mx + 1, my + 2, 0.6); t.set(mx, my + 1, hex("#efe6d0")); t.set(mx, my + 2, hex("#cfc4aa"));
    for (const dx of [-1, 0, 1]) t.set(mx + dx, my, hex("#c0392b"));
    t.set(mx - 1, my - 1, hex("#e2574a")); t.set(mx, my - 1, hex("#e2574a")); t.set(mx, my, hex("#ffffff"));
  }
  return t;
}

// ---------- TERRA (228-231) / TERRA ESCURA (241-244) / ESTRADA DE TERRA (245-248) / AREIA CARMIM (293-296) ----------
const DIRT = ["#3a2313", "#4d3019", "#623e20", "#784e29", "#8d5f33", "#a3713e", "#b98650", "#cf9e66"].map(hex);
const DARK_EARTH = ["#18200f", "#223016", "#2d401c", "#3a5124", "#4a632d", "#5c7638", "#728c46", "#8ca358"].map(hex);
const CRIMSON = ["#4a1612", "#621d17", "#7c271e", "#963227", "#ae4031", "#c4553f", "#d76f55", "#e8906f"].map(hex);
const PEBBLE_GRAY = ["#3f3a35", "#5d5750", "#7d766c", "#9e968a", "#c2b9aa"].map(hex);
const PEBBLE_WARM = ["#4a3524", "#6a4f37", "#8c6c4f", "#ad8d6c", "#cfb08e"].map(hex);
function soilBase(pal, seed, opt = {}) {
  const t = new Tile();
  // torrões: Worley pequeno vira relevo de terra batida
  const hf = heightField((x, y) => {
    const w = worley(x, y, 8, seed);
    return fbm(x, y, 4, 3, seed + 1) * 3 + (1 - clamp(w.f1 / 6, 0, 1)) * 1.6 + fbm(x, y, 16, 2, seed + 2) * 1.2;
  });
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const patch = fbm(x, y, 2, 2, seed + 3);
      let v = 0.42 + (patch - 0.5) * 0.4 + hf.light(x, y) * 0.32;
      if (opt.ruts) { // sulcos de roda/pegadas (horizontais e verticais fracos)
        const r = Math.min(Math.abs(mod(y, 32) - 10), Math.abs(mod(x, 32) - 22));
        if (r < 2) v -= 0.08;
      }
      t.set(x, y, ramp(pal, v, x, y));
    }
  }
  // grânulos e furinhos (periódicos)
  for (let k = 0; k < 70; k++) {
    const x = Math.floor(hash(k, seed, 4) * T), y = Math.floor(hash(k, seed, 5) * T);
    if (hash(k, seed, 6) > 0.5) { t.set(x, y, pal[0]); t.set(x, y - 1, pal[2]); }
    else { t.set(x, y, pal[pal.length - 1]); t.set(x + 1, y + 1, pal[2]); }
  }
  // pedrinhas compartilhadas (periódicas: desenhadas com envolvimento)
  const pp = opt.pebbles || PEBBLE_WARM;
  for (let k = 0; k < (opt.nPebbles != null ? opt.nPebbles : 7); k++) {
    const x = hash(k, seed, 7) * T, y = hash(k, seed, 8) * T;
    const r = 1 + hash(k, seed, 9) * 1.4;
    pebble(t, x, y, r + 0.3, r, pp, { shadow: 0.7 });
  }
  return t;
}
function soilTile(pal, seed, v, opt = {}) {
  const t = soilBase(pal, seed, opt);
  const S = seed * 10 + v;
  const pp = opt.pebbles || PEBBLE_WARM;
  if (v === 1) { // trincas de terra seca
    crack(t, inner(S, 0, 1, 14), inner(S, 0, 2, 14), 14, S, pal[0], pal[6]);
    crack(t, inner(S, 1, 1, 14), inner(S, 1, 2, 14), 9, S + 1, pal[0], pal[6]);
  }
  if (v === 2) { // pedras maiores
    pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 4, 3, pp);
    pebble(t, inner(S, 1, 1, 12), inner(S, 1, 2, 12), 2.4, 1.8, PEBBLE_GRAY);
    pebble(t, inner(S, 2, 1, 12), inner(S, 2, 2, 12), 1.8, 1.4, pp);
  }
  if (v === 3 && opt.sprigs !== false) { // brotos de grama
    for (let k = 0; k < 3; k++) tuft(t, inner(S, k, 1, 10), inner(S, k, 2, 10), opt.sprigPal || ["#2c4a1a", "#46702a", "#6a9a3a", "#93c056"].map(hex), S + k, { h: 5 });
  }
  if (v === 3 && opt.sprigs === false) { // raiz/galho seco
    crack(t, inner(S, 5, 1, 14), inner(S, 5, 2, 14), 12, S + 5, pal[1], pal[7]);
    pebble(t, inner(S, 6, 1, 12), inner(S, 6, 2, 12), 2.6, 2, pp);
  }
  return t;
}

// ---------- MÁRMORE (232-236) ----------
const MARBLE = ["#8a7b62", "#a3937a", "#bcad92", "#d2c4a8", "#e3d8bf", "#efe6d2", "#f8f2e4", "#fffcf4"].map(hex);
/** Lajes 32x32 alinhadas à grade: rejunte, bisel e veios contínuos. */
function slabFloor(pal, seed, opt) {
  const t = new Tile();
  const grout = opt.grout, groutHi = opt.groutHi;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const lx = mod(x, 32), ly = mod(y, 32);
      const slab = Math.floor(mod(x, T) / 32) + Math.floor(mod(y, T) / 32) * 2;
      if (lx === 0 || ly === 0) { t.set(x, y, grout); continue; }
      // veios: cristas de ruído (finas, contínuas na peça inteira)
      const turb = fbm(x, y, 4, 3, seed + 7) * 9;
      const r = Math.abs(Math.sin(2 * Math.PI * (x + y) / 64 * 1 + turb));
      const r2 = Math.abs(Math.sin(2 * Math.PI * (2 * x - y) / 64 + fbm(x, y, 8, 2, seed + 9) * 7));
      const tint = (hash(slab, seed, 1) - 0.5) * 0.14;
      // brilho polido: diagonal clara no canto superior esquerdo de cada laje
      const sheen = 1 - (lx + ly) / 62;
      let v = 0.62 + tint + sheen * 0.16 + (fbm(x, y, 8, 2, seed + 5) - 0.5) * 0.12;
      if (r < 0.06) v -= 0.3; else if (r < 0.13) v -= 0.1;
      if (r2 < 0.05) v -= 0.12;
      // bisel: borda de cima/esquerda clara, de baixo/direita escura
      if (ly === 1 || lx === 1) v += 0.2;
      if (ly === 31 || lx === 31) v -= 0.24;
      else if (ly === 30 || lx === 30) v -= 0.08;
      t.set(x, y, ramp(pal, v, x, y, 0.45));
      if ((lx === 1 && ly === 1)) t.set(x, y, groutHi);
    }
  }
  return t;
}
function marbleTile(v) {
  const t = slabFloor(MARBLE, 41, { grout: hex("#7a6c55"), groutHi: hex("#9d8e74") });
  const S = 410 + v;
  if (v === 1) { // laje trincada
    crack(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), 16, S, hex("#7d6f58"), hex("#fffaf0"));
  }
  if (v === 2) { // poeira/terra no rejunte + folha
    for (let k = 0; k < 30; k++) {
      const a = 6 + Math.floor(hash(S, k, 1) * 52);
      const side = hash(S, k, 2) > 0.5;
      const x = side ? 32 + (hash(S, k, 3) > 0.5 ? 1 : -1) : a, y = side ? a : 32 + (hash(S, k, 3) > 0.5 ? 1 : -1);
      t.blend(x, y, hex("#8d7556"), 0.55);
    }
    tuft(t, 33, 40, ["#3e5a22", "#5c7f32", "#86a84a", "#b0cc6a"].map(hex), S, { blades: 3, h: 5 });
  }
  if (v === 3) { // canto lascado
    const cx = inner(S, 0, 1, 12), cy = inner(S, 0, 2, 12);
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (Math.abs(x) + Math.abs(y) <= 3) t.set(cx + x, cy + y, MARBLE[2 + ((x + y) > 0 ? -1 : 1)]);
    t.set(cx - 2, cy - 1, MARBLE[7]); t.set(cx + 2, cy + 1, MARBLE[0]);
  }
  if (v === 4) { // mancha de desgaste
    for (let y = 8; y < 56; y++) for (let x = 8; x < 56; x++) {
      const d = Math.hypot(x - 30, y - 34) / 18 + (fbm(x, y, 8, 2, S) - 0.5);
      if (d < 0.8 && mod(x, 32) && mod(y, 32)) t.blend(x, y, hex("#bfa985"), 0.25);
    }
  }
  return t;
}

// ---------- ESTRADA / CAMINHO DE LAJOTAS (237-240) e CALÇAMENTO (253-256) ----------
const SANDSTONE = ["#55462f", "#6e5c42", "#887458", "#a28d6e", "#b9a585", "#ccbb9b", "#ddcfb2", "#ece3cc"].map(hex);
const COBBLE = ["#1f2230", "#2b2f40", "#393e52", "#4a5066", "#5c637b", "#717892", "#8a91aa", "#a7adc2"].map(hex);
/** Pedras irregulares (Worley) com bisel arredondado e rejunte com terra/musgo. */
function flagstones(pal, seed, opt) {
  const t = new Tile();
  const g = opt.g, gap = opt.gap;
  const cells = new Array(T * T);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const w = worley(x, y, g, seed, opt.jit || 0.75);
      cells[y * T + x] = w;
    }
  }
  const edgeAt = (x, y) => { const w = cells[mod(y, T) * T + mod(x, T)]; return (w.f2 - w.f1) * 0.5; };
  const hf = heightField((x, y) => {
    const e = edgeAt(x, y);
    const w = cells[y * T + x];
    return e < gap ? -1 : Math.sqrt(clamp((e - gap) / opt.round, 0, 1)) * 2 + fbm(x, y, 16, 2, seed + w.id1) * 0.5;
  });
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const w = cells[y * T + x];
      const e = edgeAt(x, y);
      if (e < gap) {
        // rejunte: escuro, com grãos de terra
        const m = opt.mortar;
        t.set(x, y, hash(x, y, seed + 3) > 0.8 ? m[1] : m[0]);
        continue;
      }
      const tint = (hash(w.id1, seed, 2) - 0.5) * opt.tint;
      let v = opt.base + tint + hf.light(x, y) * opt.relief + (fbm(x, y, 16, 2, seed + 9) - 0.5) * 0.14;
      // desgaste: pontinhos
      const g2 = hash(x, y, seed + 4);
      if (g2 > 0.965) v -= 0.18; else if (g2 < 0.025) v += 0.12;
      t.set(x, y, ramp(pal, v, x, y, 0.4));
    }
  }
  // sombra do rejunte colada à borda de baixo/direita das pedras (afunda o rejunte)
  const sh = t.clone();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (edgeAt(x, y) < gap && edgeAt(x - 1, y - 1) >= gap) sh.shade(x, y, 0.8);
  }
  t.c.set(sh.c);
  return { t, cells, gapAt: (x, y) => edgeAt(x, y) < gap };
}
function roadTile(v) {
  const { t, gapAt } = flagstones(SANDSTONE, 61, { g: 3, gap: 0.7, round: 3.2, base: 0.6, tint: 0.16, relief: 0.26, jit: 0.62, mortar: [hex("#7a6649"), hex("#927d5e")] });
  const S = 610 + v;
  if (v === 1) { crack(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), 10, S, SANDSTONE[1], SANDSTONE[7]); crack(t, inner(S, 1, 1, 10), inner(S, 1, 2, 10), 7, S + 1, SANDSTONE[1], SANDSTONE[7]); }
  if (v === 2) { // musgo no rejunte
    for (let y = 6; y < 58; y++) for (let x = 6; x < 58; x++) {
      if (gapAt(x, y) && fbm(x, y, 8, 2, S) > 0.56) t.set(x, y, hash(x, y, S) > 0.5 ? hex("#5e7a32") : hex("#7e9a44"));
    }
  }
  if (v === 3) { // pedrinhas soltas + tufo no rejunte
    pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 1.8, 1.4, PEBBLE_WARM);
    pebble(t, inner(S, 1, 1, 12), inner(S, 1, 2, 12), 1.4, 1.1, PEBBLE_WARM);
    for (let k = 0; k < 60; k++) {
      const x = inner(S, k, 3, 8), y = inner(S, k, 4, 8);
      if (gapAt(x, y) && gapAt(x, y - 1)) { tuft(t, x, y, ["#2c4a1a", "#46702a", "#6a9a3a", "#93c056"].map(hex), S + k, { blades: 3, h: 4 }); break; }
    }
  }
  return t;
}
function cobbleTile(v) {
  const { t, gapAt } = flagstones(COBBLE, 71, { g: 4, gap: 0.75, round: 2.6, base: 0.5, tint: 0.2, relief: 0.28, jit: 0.7, mortar: [hex("#20222c"), hex("#30323f")] });
  const S = 710 + v;
  if (v === 1) crack(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), 8, S, COBBLE[1], COBBLE[6]);
  if (v === 2) { // cinza/poeira no rejunte
    for (let y = 6; y < 58; y++) for (let x = 6; x < 58; x++) if (gapAt(x, y) && fbm(x, y, 8, 2, S) > 0.58) t.set(x, y, hex("#4b4a50"));
  }
  if (v === 3) pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 2, 1.5, PEBBLE_GRAY);
  return t;
}

// ---------- PEDRA DE LAVA (265-268) e CHÃO DE CRISTAL (257-260) ----------
const LAVA_ROCK = ["#120a08", "#1e100c", "#2c1711", "#3b1f16", "#4c281c", "#5f3324", "#74402d", "#8c5038"].map(hex);
const GLOW = ["#5c1206", "#9a2208", "#d4420c", "#f8761c", "#ffad3a", "#ffe07a"].map(hex);
const GLOW_DIM = ["#3a0c06", "#62180a", "#94280c", "#c84010", "#ec6a1c", "#ff9a3a"].map(hex);
const CRYSTAL_ROCK = ["#120b1e", "#1b1230", "#251a42", "#312355", "#3e2d6a", "#4e3a80", "#624a98", "#7a5eb2"].map(hex);
const CRYSTAL_GLOW = ["#2a1450", "#4a2490", "#7444d0", "#a070f0", "#cba6ff", "#f0e2ff"].map(hex);
/** Placas de rocha (Worley) separadas por fendas; parte das fendas brilha. */
function fissuredRock(rock, glow, seed, opt) {
  const t = new Tile();
  const cells = new Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) cells[y * T + x] = worley(x, y, opt.g, seed, 0.85);
  const edgeAt = (x, y) => { const w = cells[mod(y, T) * T + mod(x, T)]; return (w.f2 - w.f1) * 0.5; };
  // fenda acesa? (por par de placas: igual dos dois lados)
  const lit = (w) => hash(Math.min(w.id1, w.id2), Math.max(w.id1, w.id2), seed + 5) < opt.litRatio;
  const hf = heightField((x, y) => {
    const e = edgeAt(x, y);
    return Math.sqrt(clamp(e / 3.5, 0, 1)) * 2 + fbm(x, y, 8, 3, seed + 1) * 1.2;
  });
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const w = cells[y * T + x];
      const e = edgeAt(x, y);
      const on = lit(w);
      if (e < opt.crack) {
        if (on) t.set(x, y, glow[e < opt.crack * 0.45 ? glow.length - 1 : glow.length - 2]);
        else t.set(x, y, rock[0]);
        continue;
      }
      const tint = (hash(w.id1, seed, 2) - 0.5) * 0.12;
      let v = opt.base + tint + hf.light(x, y) * opt.relief + (fbm(x, y, 16, 2, seed + 9) - 0.5) * 0.16;
      // estrias da rocha
      if (Math.abs(fbm(x, y, 8, 2, seed + 11) - 0.5) < 0.02) v -= 0.12;
      let c = ramp(rock, v, x, y, 0.45);
      // brilho do calor perto das fendas acesas
      if (on && e < opt.crack + opt.halo) {
        const k = 1 - (e - opt.crack) / opt.halo;
        c = mix(c, glow[k > 0.66 ? 3 : k > 0.33 ? 2 : 1], (opt.haloMix || 0.25) + k * 0.5);
      }
      t.set(x, y, c);
    }
  }
  return { t, cells, edgeAt };
}
function lavaStoneTile(v) {
  const { t } = fissuredRock(LAVA_ROCK, GLOW_DIM, 91, { g: 4, crack: 0.7, halo: 1.6, litRatio: 0.16, base: 0.46, relief: 0.3, haloMix: 0.3 });
  const S = 910 + v;
  // cinza vulcânica (pontinhos claros)
  for (let k = 0; k < 26; k++) t.set(Math.floor(hash(k, 92) * T), Math.floor(hash(k, 93) * T), hex("#8a7a70"));
  if (v === 1) { // fissura grande acesa
    let x = inner(S, 0, 1, 12), y = inner(S, 0, 2, 12), dir = hash(S, 3) * 6.28;
    for (let i = 0; i < 22; i++) {
      if (x < 6 || y < 6 || x > 57 || y > 57) break;
      t.set(x, y, GLOW[5]); t.blend(x + 1, y, GLOW[3], 0.8); t.blend(x, y + 1, GLOW[2], 0.6);
      for (const [dx, dy] of [[-1, 0], [0, -1], [2, 0], [0, 2], [1, 1]]) t.blend(x + dx, y + dy, GLOW[1], 0.35);
      dir += (hash(S, i, 5) - 0.5) * 1.2; x = Math.round(x + Math.cos(dir)); y = Math.round(y + Math.sin(dir));
    }
  }
  if (v === 2) { // brasas
    for (let k = 0; k < 5; k++) { const x = inner(S, k, 1, 8), y = inner(S, k, 2, 8); t.set(x, y, GLOW[4]); t.blend(x + 1, y, GLOW[2], 0.6); t.blend(x, y + 1, GLOW[1], 0.5); }
  }
  if (v === 3) { // estilhaço de obsidiana
    const OBS = ["#07060a", "#141220", "#262338", "#3e3a58", "#7a74a8"].map(hex);
    pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 3, 2.2, OBS);
    pebble(t, inner(S, 1, 1, 12), inner(S, 1, 2, 12), 1.8, 1.4, OBS);
  }
  return t;
}
function crystalTile(v) {
  const { t } = fissuredRock(CRYSTAL_ROCK, CRYSTAL_GLOW, 81, { g: 4, crack: 0.7, halo: 2.2, litRatio: 0.28, base: 0.5, relief: 0.38 });
  const S = 810 + v;
  const shard = (cx, cy, h) => { // prisma de cristal com brilho
    t.shade(cx + 2, cy + 1, 0.55); t.shade(cx + 3, cy + 1, 0.6);
    for (let k = 0; k < h; k++) {
      const wdt = k < 2 ? 1 : 2;
      for (let dx = 0; dx < wdt; dx++) t.set(cx + dx, cy - k, CRYSTAL_GLOW[dx === 0 ? 4 : 2]);
      t.set(cx - 1, cy - k, CRYSTAL_GLOW[1]);
    }
    t.set(cx, cy - h, CRYSTAL_GLOW[5]);
  };
  const n = [2, 3, 1, 4][v];
  for (let k = 0; k < n; k++) shard(inner(S, k, 1, 10), inner(S, k, 2, 12), 3 + Math.floor(hash(S, k, 3) * 4));
  for (let k = 0; k < 6; k++) t.set(inner(S, k, 5, 6), inner(S, k, 6, 6), CRYSTAL_GLOW[4]); // faíscas
  return t;
}

// ---------- ROCHA (platô 269-272, Jamiel 281-284) ----------
const CLIFF = ["#262a36", "#333846", "#424858", "#535a6c", "#666e82", "#7c8598", "#959eb0", "#b2bac8"].map(hex);
const JROCK = ["#2c3344", "#3a4357", "#4a546b", "#5c6780", "#707c96", "#8693ac", "#a0acc2", "#bec8d8"].map(hex);
function rockTile(pal, seed, v, opt = {}) {
  const { t, edgeAt } = fissuredRock(pal, pal, seed, { g: 3, crack: 0.7, halo: 0.01, litRatio: 0, base: 0.52, relief: 0.42 });
  // camadas horizontais (estratificação) e líquen
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    if (edgeAt(x, y) < 0.7) continue;
    if (Math.abs(mod(y + fbm(x, y, 4, 2, seed + 4) * 10, 16) - 8) < 0.5) t.blend(x, y, pal[1], 0.55);
    const lf = fbm(x, y, 4, 3, seed + 6);
    if (opt.lichen && lf > 0.71) t.set(x, y, lf > 0.75 ? opt.lichen[1] : opt.lichen[0]);
  }
  const S = seed * 10 + v;
  if (v === 1) crack(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), 14, S, pal[0], pal[6]);
  if (v === 2) { pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 3, 2.2, PEBBLE_GRAY); pebble(t, inner(S, 1, 1, 12), inner(S, 1, 2, 12), 1.8, 1.3, PEBBLE_GRAY); }
  if (v === 3 && opt.sprig) tuft(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), opt.sprig, S, { blades: 4, h: 6 });
  return t;
}

// ---------- PLANALTO DE JAMIEL (297-299) ----------
const HIGHLAND = ["#3a2416", "#4e311d", "#653f24", "#7b4f2d", "#915f37", "#a77142", "#bc8652", "#d09f68"].map(hex);
function highlandTile(v) {
  const t = soilTile(HIGHLAND, 97, 0, { nPebbles: 9, pebbles: PEBBLE_WARM });
  const S = 970 + v;
  // capim seco em tufos
  const DRY = ["#4a4020", "#6e6230", "#958a46", "#bdb160", "#ddd486"].map(hex);
  for (let k = 0; k < 4; k++) tuft(t, inner(97, k, 1, 8), inner(97, k, 2, 8), DRY, 900 + k, { h: 6 });
  if (v === 1) { pebble(t, inner(S, 0, 1, 14), inner(S, 0, 2, 14), 5, 3.6, PEBBLE_GRAY); pebble(t, inner(S, 1, 1, 12), inner(S, 1, 2, 12), 2, 1.5, PEBBLE_GRAY); }
  if (v === 2) { crack(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 14, S, HIGHLAND[0], HIGHLAND[6]); for (let k = 0; k < 3; k++) tuft(t, inner(S, k, 3, 10), inner(S, k, 4, 10), ["#2c4a1a", "#46702a", "#6a9a3a", "#93c056"].map(hex), S + k, { h: 5 }); }
  return t;
}

// ---------- NEVE (200-205) ----------
const SNOW = ["#8193b0", "#98abc8", "#b0c2dc", "#c6d5ea", "#d9e5f3", "#e8f0f9", "#f4f8fd", "#ffffff"].map(hex);
function snowTile(v) {
  const t = new Tile();
  // dunas de vento: relevo suave e alongado (cristas na diagonal)
  const hf = heightField((x, y) => fbm(x, y, 2, 3, 201) * 5 + Math.sin(2 * Math.PI * (x + 2 * y) / 64 + fbm(x, y, 4, 2, 202) * 5) * 0.9);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const v2 = 0.7 + hf.light(x, y) * 0.5 + (fbm(x, y, 8, 2, 203) - 0.5) * 0.12;
    t.set(x, y, ramp(SNOW, v2, x, y, 0.5));
  }
  // cintilância (periódica)
  for (let k = 0; k < 22; k++) { const x = Math.floor(hash(k, 204) * T), y = Math.floor(hash(k, 205) * T); t.set(x, y, SNOW[7]); t.set(x + 1, y + 1, SNOW[3]); }
  const S = 2000 + v;
  const ROCK = ["#2e3644", "#46505f", "#636e7e", "#8592a2", "#aab6c4"].map(hex);
  const capRock = (cx, cy, rx, ry) => { // pedra com capa de neve
    pebble(t, cx, cy, rx, ry, ROCK);
    for (let x = Math.floor(cx - rx + 1); x <= Math.ceil(cx + rx - 1); x++) {
      const top = Math.round(cy - ry * Math.sqrt(Math.max(0, 1 - ((x + 0.5 - cx) / rx) ** 2)));
      t.set(x, top, SNOW[7]); t.set(x, top + 1, SNOW[5]);
    }
  };
  if (v === 1) for (let k = 0; k < 3; k++) { const x = inner(S, k, 1, 10), y = inner(S, k, 2, 10); t.set(x, y, SNOW[2]); t.set(x + 1, y + 2, SNOW[2]); t.set(x - 1, y + 4, SNOW[2]); } // pegadas
  if (v === 2) capRock(inner(S, 0, 1, 12), inner(S, 0, 2, 12), 4, 3);
  if (v === 3) { capRock(inner(S, 0, 1, 12), inner(S, 0, 2, 12), 2.6, 2); capRock(inner(S, 1, 1, 12), inner(S, 1, 2, 12), 1.8, 1.4); }
  if (v === 4) { // galho seco
    const x0 = inner(S, 0, 1, 14), y0 = inner(S, 0, 2, 14);
    for (let i = 0; i < 9; i++) { t.set(x0 + i, y0 + (i >> 2), hex("#5a4636")); t.blend(x0 + i, y0 + (i >> 2) + 1, SNOW[1], 0.6); }
    t.set(x0 + 3, y0 - 1, hex("#5a4636")); t.set(x0 + 6, y0 + 3, hex("#5a4636"));
  }
  if (v === 5) { // tufo de capim congelado
    tuft(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), ["#4a5a52", "#6e8278", "#9aaea2", "#d8e6ee"].map(hex), S, { blades: 5, h: 6 });
    capRock(inner(S, 1, 1, 12), inner(S, 1, 2, 12), 2, 1.5);
  }
  return t;
}

// ---------- GELO (206-209), TRILHA DE ASGARD (214-217), ÁGUA GLACIAL (218-221) ----------
const ICE = ["#2f6a9c", "#3f80b4", "#5396c8", "#6cacd8", "#8ac2e6", "#aad6f0", "#cbe8f8", "#effaff"].map(hex);
function iceTile(v) {
  const t = new Tile();
  const S = 2060 + v;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const w = worley(x, y, 3, 207, 0.9);
      const e = (w.f2 - w.f1) * 0.5;
      const depth = fbm(x, y, 2, 3, 208);
      let v2 = 0.44 + (depth - 0.5) * 0.5;
      // reflexo diagonal (faixas paralelas, contínuas em 64)
      const band = mod(x + y + fbm(x, y, 4, 1, 209) * 6, 32);
      if (band < 3) v2 += 0.22; else if (band < 5) v2 += 0.1;
      let c = ramp(ICE, v2, x, y, 0.5);
      const open = hash(Math.min(w.id1, w.id2), Math.max(w.id1, w.id2), 210) < 0.5;
      if (open && e < 0.55) c = ICE[7];                     // trinca branca
      else if (open && e < 1.3) c = mix(c, ICE[1], 0.4);    // sombra funda da trinca
      else if (!open && e < 0.5) c = mix(c, ICE[6], 0.35);  // emenda quase invisível
      t.set(x, y, c);
    }
  }
  // bolhas presas no gelo
  const n = [3, 5, 2, 6][v];
  for (let k = 0; k < n; k++) {
    const x = inner(S, k, 1, 8), y = inner(S, k, 2, 8);
    t.set(x, y, ICE[7]); t.blend(x + 1, y + 1, ICE[2], 0.6); if (hash(S, k, 3) > 0.5) { t.set(x + 2, y - 1, ICE[6]); }
  }
  if (v === 1) crack(t, inner(S, 9, 1, 12), inner(S, 9, 2, 12), 14, S, ICE[7], ICE[2]);
  return t;
}
const PACKED = ["#4e5c72", "#64748c", "#7c8ca4", "#95a5bc", "#afbed2", "#c8d5e4", "#dfe8f2", "#f5f9fd"].map(hex);
function trailTile(v) {
  const t = soilTile(PACKED, 214, 0, { nPebbles: 8, pebbles: PEBBLE_GRAY, sprigs: false });
  const S = 2140 + v;
  // cristais de gelo cintilando (cruzinhas)
  for (let k = 0; k < 5 + v; k++) { const x = inner(S, k, 1, 6), y = inner(S, k, 2, 6); t.set(x, y, hex("#ffffff")); if (hash(S, k, 3) > 0.5) { t.set(x - 1, y, PACKED[6]); t.set(x + 1, y, PACKED[6]); t.set(x, y - 1, PACKED[6]); t.set(x, y + 1, PACKED[6]); } }
  if (v === 1) crack(t, inner(S, 9, 1, 12), inner(S, 9, 2, 12), 12, S, PACKED[1], PACKED[7]);
  if (v === 2) pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 3.4, 2.4, PEBBLE_GRAY);
  if (v === 3) for (let k = 0; k < 2; k++) { // monte de neve
    const cx = inner(S, k, 4, 14), cy = inner(S, k, 5, 14);
    pebble(t, cx, cy, 4, 2.4, PACKED.slice(3), { shadow: 0.8 });
  }
  return t;
}
const GLACIAL = ["#0e3e70", "#155089", "#1d63a0", "#2a78b6", "#3f90c8", "#62acd8", "#92cce8", "#d2f0fb"].map(hex);
function glacialTile(v) {
  const t = new Tile();
  const S = 2180 + v;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const wx = x + (vnoise(x, y, 4, 2181) - 0.5) * 7, wy = y + (vnoise(x, y, 4, 2182) - 0.5) * 7;
      const w = worley(mod(wx, T), mod(wy, T), 4, 2183);
      const e = w.f2 - w.f1;
      const depth = fbm(x, y, 2, 2, 2184);
      let lv = 0.22 + depth * 0.3;
      if (e < 2.4) lv += 0.18;
      if (e < 1.1) lv += 0.2;
      t.set(x, y, ramp(GLACIAL, lv, x, y, 0.5));
    }
  }
  if (v >= 1) { // placas de gelo boiando
    const n = v;
    for (let k = 0; k < n; k++) {
      const cx = inner(S, k, 1, 14), cy = inner(S, k, 2, 14), r = 3 + hash(S, k, 3) * 3;
      for (let y = -6; y <= 6; y++) for (let x = -7; x <= 7; x++) {
        const d = Math.abs(x) / (r + 1.5) + Math.abs(y) / r;
        if (d < 1) t.set(cx + x, cy + y, (y < -r * 0.4 || x < -r * 0.6) ? ICE[7] : d > 0.75 ? ICE[4] : ICE[6]);
        else if (d < 1.25 && y >= 0) t.blend(cx + x, cy + y + 1, GLACIAL[0], 0.5);
      }
    }
  }
  for (let k = 0; k < 4; k++) { const x = inner(S, k, 7, 6), y = inner(S, k, 8, 6); t.set(x, y, GLACIAL[7]); t.set(x + 1, y, GLACIAL[6]); }
  return t;
}

// ---------- MÁRMORE DE POSEIDON (289-292) ----------
const AQUA = ["#0c3442", "#124858", "#185d6e", "#1f7484", "#2b8c98", "#45a6ac", "#6ec2c2", "#a6e0d8"].map(hex);
function poseidonTile(v) {
  const t = slabFloor(AQUA, 289, { grout: hex("#8a6a2a"), groutHi: hex("#e8c460") });
  // filete de ouro: rejunte dourado com brilho em cima/esquerda
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const lx = mod(x, 32), ly = mod(y, 32);
    if (lx === 0 || ly === 0) t.set(x, y, hash(x, y, 290) > 0.75 ? hex("#e8c460") : hex("#b48a36"));
  }
  const S = 2890 + v;
  // rosácea de concha no centro da peça (16,16) e (48,48): motivo do Templo
  const rosette = (cx, cy, gold) => {
    for (let a = 0; a < 8; a++) {
      const ang = a * Math.PI / 4;
      for (let r = 2; r <= 5; r++) t.set(Math.round(cx + Math.cos(ang) * r), Math.round(cy + Math.sin(ang) * r), r === 5 ? hex("#e8c460") : AQUA[6]);
    }
    t.set(cx, cy, gold ? hex("#ffe48a") : AQUA[7]);
  };
  if (v === 1 || v === 3) rosette(16, 16, true);
  if (v === 2 || v === 3) rosette(48, 48, v === 3);
  if (v === 2) crack(t, inner(S, 0, 1, 10), inner(S, 0, 2, 10), 12, S, AQUA[0], AQUA[7]);
  return t;
}

// ---------- RIO DE MAGMA (biomas 150) ----------
const MAGMA = ["#3a0a04", "#6a1406", "#a42608", "#d8420c", "#f86e18", "#ffa030", "#ffd05a", "#fff4b0"].map(hex);
function magmaTile() {
  const t = new Tile();
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const wx = x + (fbm(x, y, 2, 2, 1501) - 0.5) * 20, wy = y + (fbm(x, y, 2, 2, 1502) - 0.5) * 12;
      const flow = fbm(mod(wx, T), mod(wy, T), 4, 3, 1503);
      const w = worley(mod(wx, T), mod(wy, T), 4, 1504, 0.9);
      const e = (w.f2 - w.f1) * 0.5;
      const crust = hash(w.id1, 1505) < 0.42; // placas de crosta escura boiando
      let c;
      if (crust && e > 1.6) {
        const v = 0.15 + (fbm(x, y, 16, 2, 1506) - 0.5) * 0.2 + (e < 2.6 ? 0.18 : 0);
        c = ramp(MAGMA, v, x, y, 0.4);
        if (e < 2.4) c = MAGMA[4]; // borda incandescente da placa
      } else {
        const v = 0.55 + (flow - 0.5) * 0.7 + (e < 1 ? 0.2 : 0);
        c = ramp(MAGMA, v, x, y, 0.5);
      }
      t.set(x, y, c);
    }
  }
  return t;
}

// =====================================================================
// montagem
// =====================================================================
const TILE_GROUP = [
  [200, 205, "neve"],
  [222, 227, "grama"], [228, 231, "terra"], [232, 236, "marmore"], [237, 240, "estrada"], [241, 244, "terra_escura"],
  [245, 248, "estrada_terra"], [206, 209, "gelo"], [214, 217, "trilha_asgard"], [218, 221, "agua_glacial"],
  [253, 256, "calcamento"], [257, 260, "cristal"], [265, 268, "pedra_lava"], [269, 272, "rocha_plato"],
  [281, 284, "rocha_jamiel"], [289, 292, "marmore_poseidon"], [293, 296, "areia_carmim"], [297, 299, "planalto"], [150, 150, "magma"]
];
function cells() {
  const out = []; // [sheet, idx, Tile]
  let group = "";
  const add = (id, tile) => {
    const g = TILE_GROUP.find(([a, b]) => id >= a && id <= b);
    group = g ? g[2] : String(id);
    out.push(id >= 200 ? ["terrain", id - 200, tile, group] : ["biome", id - 100, tile, group]);
  };
  for (let v = 0; v < 6; v++) add(222 + v, grassTile(v));
  for (let v = 0; v < 4; v++) add(228 + v, soilTile(DIRT, 228, v));
  for (let v = 0; v < 5; v++) add(232 + v, marbleTile(v));
  for (let v = 0; v < 4; v++) add(237 + v, roadTile(v));
  for (let v = 0; v < 4; v++) add(241 + v, soilTile(DARK_EARTH, 241, v, { pebbles: PEBBLE_GRAY }));
  for (let v = 0; v < 4; v++) add(245 + v, soilTile(DIRT, 245, v, { ruts: true, sprigs: false }));
  for (let v = 0; v < 6; v++) add(200 + v, snowTile(v));
  for (let v = 0; v < 4; v++) add(206 + v, iceTile(v));
  for (let v = 0; v < 4; v++) add(214 + v, trailTile(v));
  for (let v = 0; v < 4; v++) add(218 + v, glacialTile(v));
  for (let v = 0; v < 4; v++) add(253 + v, cobbleTile(v));
  for (let v = 0; v < 4; v++) add(257 + v, crystalTile(v));
  for (let v = 0; v < 4; v++) add(265 + v, lavaStoneTile(v));
  const LICHEN = ["#8a9a5a", "#a8b46c"].map(hex);
  for (let v = 0; v < 4; v++) add(269 + v, rockTile(CLIFF, 269, v, { lichen: LICHEN, sprig: ["#2c4a1a", "#46702a", "#6a9a3a", "#93c056"].map(hex) }));
  for (let v = 0; v < 4; v++) add(281 + v, rockTile(JROCK, 281, v, { lichen: LICHEN }));
  for (let v = 0; v < 4; v++) add(289 + v, poseidonTile(v));
  for (let v = 0; v < 4; v++) add(293 + v, soilTile(CRIMSON, 293, v, { pebbles: PEBBLE_WARM, sprigs: false }));
  for (let v = 0; v < 3; v++) add(297 + v, highlandTile(v));
  add(150, magmaTile());
  return out;
}

function writeSheets(list) {
  for (const [sheet, files] of Object.entries(SHEETS)) {
    for (const file of files) {
      if (!fs.existsSync(file)) continue;
      const img = PNG.sync.read(fs.readFileSync(file));
      for (const [s, idx, tile] of list) {
        if (s !== sheet) continue;
        const ox = (idx % COLS) * T, oy = Math.floor(idx / COLS) * T;
        if (oy + T > img.height) continue;
        const px = tile.toPixels();
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
          const i = ((oy + y) * img.width + ox + x) * 4;
          const c = px[y * T + x];
          img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
        }
      }
      fs.writeFileSync(file, PNG.sync.write(img));
      console.log("ok", path.relative(path.join(__dirname, ".."), file));
    }
  }
}

/** Prévia: cada terreno em 3x3 tiles (variações sorteadas) para checar costura. */
function preview(list, file, only) {
  const groups = {};
  for (const it of list) (groups[it[3]] = groups[it[3]] || []).push(it[2]);
  const names = Object.keys(groups).filter((n) => !only || only.includes(n));
  const N = 3, gap = 6, per = Math.min(names.length, 3);
  const W = per * (N * T + gap), H = Math.ceil(names.length / per) * (N * T + gap);
  const img = new PNG({ width: W, height: H });
  names.forEach((name, gi) => {
    const tiles = groups[name];
    const ox = (gi % per) * (N * T + gap), oy = Math.floor(gi / per) * (N * T + gap);
    for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
      const pick = (tx * 2 + ty) % 4 === 0 ? 0 : Math.floor(hash(tx, ty, gi) * tiles.length);
      const px = tiles[pick].toPixels();
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
        const i = ((oy + ty * T + y) * W + ox + tx * T + x) * 4, c = px[y * T + x];
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
    }
  });
  fs.writeFileSync(file, PNG.sync.write(img));
  console.log("prévia", file, names.join(","));
}

const list = cells();
const pi = process.argv.indexOf("--preview");
if (pi > 0) preview(list, process.argv[pi + 1], process.argv[pi + 2] ? process.argv[pi + 2].split(",") : null);
else writeSheets(list);
