#!/usr/bin/env node
/**
 * Acabamento gráfico dos mapas regionais (folha `mapa/terreno.png` + fallback).
 *
 * 1. MOLDURAS DOS TILESETS NOVOS (gravação do sheet original): grama 222-227,
 *    terra 228-231, estrada de pedra 237-240, estrada de terra 245-248 e
 *    calçamento 253-256 chegaram com uma moldura clara de ~3-4 px em volta de
 *    cada célula (e a grama com faixa lisa de 2 px). No jogo, moldura + vizinho
 *    = "quadrado solto" (as grades nos anéis de Rodório/Elísios/Ilha). Detectamos
 *    a banda por lado (linha clara demais OU lisa demais perto do miolo) e
 *    preenchemos com espelho do conteúdo interno — a textura real continua.
 * 2. ÁGUA (249-252): as 4 células têm um anel "lamacento" de ~8 px nas bordas
 *    (tons oliva/cinza do recorte do sheet) que desenhava umGrade escura entre
 *    tiles. Recolore os pixels com R ≥ B para a haste azul do próprio tile e
 *    devolve o cinza sem saturação para a mediana azul do miolo. As cáusticas
 *    do miolo (aprovadas) ficam intactas.
 * 3. TRILHA DE ASGARD (214-217): refeita — neve batida com cascalho, sulcos,
 *    placas de neve e brilhos de gelo, base periódica de 64 px (sem rejunte
 *    branco em grade, que lia como "muro" no anel de caça e nas estradas).
 * 4. CHÃO DE CRISTAL (257-260): refeito — ametista escura com veios suaves e
 *    brilhos, base periódica (sem as emendas azuis brilhantes por tile que
 *    marcavam o Mausoléu de Hades em blocos).
 *
 * Determinístico e idempotente. Uso:
 *   npm i --no-save pngjs && node scripts/polish_regional_art.js [--preview arquivo.png]
 */
"use strict";
const { PNG } = require("pngjs");
const fs = require("fs");
const path = require("path");

const ASSETS = path.join(__dirname, "..", "web-export", "assets");
const SHEETS = {
  terrain: [path.join(ASSETS, "remake", "mapa", "terreno.png"), path.join(ASSETS, "tiles", "terrain_atlas_64.png")]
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
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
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
/** fBm periódico: soma de oitavas. Resultado ~0..1. */
function fbm(x, y, g, oct, seed) {
  let s = 0, a = 1, n = 0;
  for (let o = 0; o < oct; o++) { s += vnoise(x, y, g << o, seed + o * 31) * a; n += a; a *= 0.5; }
  return s / n;
}
/** Worley periódico: {f1, f2, id1}. */
function worley(x, y, g, seed, jit = 0.8) {
  const s = T / g;
  const cx = Math.floor(x / s), cy = Math.floor(y / s);
  let f1 = 1e9, f2 = 1e9, id1 = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gi = cx + i, gj = cy + j;
      const mi = mod(gi, g), mj = mod(gj, g);
      const px = (gi + 0.5 + (hash(mi, mj, seed) - 0.5) * jit) * s;
      const py = (gj + 0.5 + (hash(mi, mj, seed + 101) - 0.5) * jit) * s;
      const d = Math.hypot(x - px, y - py);
      const id = mj * g + mi;
      if (d < f1) { f2 = f1; f1 = d; id1 = id; } else if (d < f2) f2 = d;
    }
  }
  return { f1, f2, id1 };
}
/** Superfície 64x64 RGB float com acesso periódico. */
class Tile {
  constructor() { this.c = new Float32Array(T * T * 3); }
  set(x, y, rgb) { const i = (mod(y, T) * T + mod(x, T)) * 3; this.c[i] = rgb[0]; this.c[i + 1] = rgb[1]; this.c[i + 2] = rgb[2]; }
  get(x, y) { const i = (mod(y, T) * T + mod(x, T)) * 3; return [this.c[i], this.c[i + 1], this.c[i + 2]]; }
  blend(x, y, rgb, a) { this.set(x, y, [lerp(this.get(x, y)[0], rgb[0], a), lerp(this.get(x, y)[1], rgb[1], a), lerp(this.get(x, y)[2], rgb[2], a)]); }
  shade(x, y, k) { const c = this.get(x, y); this.set(x, y, [c[0] * k, c[1] * k, c[2] * k]); }
  toPixels() {
    const out = new Array(T * T);
    for (let i = 0; i < T * T; i++) out[i] = [0, 1, 2].map((k) => clamp(Math.round(this.c[i * 3 + k]), 0, 255));
    return out;
  }
}
function ramp(pal, t, x, y, dither = 0.55) {
  const f = clamp(t, 0, 1) * (pal.length - 1) + BAYER[mod(y, 4)][mod(x, 4)] * dither;
  return pal[clamp(Math.round(f), 0, pal.length - 1)];
}
function heightField(fn) {
  const h = new Float32Array(T * T);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) h[y * T + x] = fn(x, y);
  const at = (x, y) => h[mod(y, T) * T + mod(x, T)];
  const light = (x, y) => (at(x - 1, y - 1) - at(x + 1, y + 1)) * 0.7 + (at(x - 1, y) - at(x + 1, y)) * 0.3;
  return { at, light };
}
/** Pedrinha elíptica sombreada, com sombra projetada. */
function pebble(tile, cx, cy, rx, ry, pal, opt = {}) {
  const shadow = opt.shadow != null ? opt.shadow : 0.62;
  const sh = 1;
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
      if (r2 > 0.62 && (dx + dy) > 0.2) l -= 0.35;
      tile.set(x, y, ramp(pal, clamp(0.38 + l * 0.6, 0, 1), x, y, 0.35));
    }
  }
}
/** Trinca: caminhada aleatória com borda clara embaixo. */
function crack(tile, sx, sy, len, seed, dark, lightC) {
  let x = sx, y = sy;
  let dir = hash(seed, 0) * Math.PI * 2;
  for (let i = 0; i < len; i++) {
    if (x < 5 || y < 5 || x > 58 || y > 58) break;
    tile.set(x, y, dark);
    if (lightC) tile.blend(x, y + 1, lightC, 0.5);
    dir += (hash(seed, i, 7) - 0.5) * 1.3;
    x = Math.round(x + Math.cos(dir)); y = Math.round(y + Math.sin(dir));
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
const inner = (seed, k, axis, m = 6) => m + Math.floor(hash(seed, k, axis) * (T - 2 * m));

// =====================================================================
// 1. TERRA / ESTRADA DE PEDRA / ESTRADA DE TERRA / CALÇAMENTO (228-231,
//    237-240, 245-248, 253-256): os tilesets novos vieram como cartões com
//    moldura branca, linha preta e marcas de registro gravadas em cada célula —
//    no jogo, cada tile vira um "quadrado solto". Regenerados com a MESMA
//    paleta (amostrada do miolo dos sheets), mas com piso contínuo periódico
//    (64 px), relevo no estilo dos pisos aprovados e variação por célula.
// =====================================================================
const DIRT_USER = ["#4a2c16", "#5e3820", "#784a28", "#8c5c33", "#a06e40", "#b48250", "#c99863", "#dcae74"].map(hex);
const SAND_USER = ["#7a4a1e", "#96702c", "#b28a3c", "#c69e4c", "#d8b25e", "#e6c476", "#f2d68e", "#fae6a8"].map(hex);
const GRAY_USER = ["#3c3640", "#4c4650", "#5e5862", "#706a74", "#847e88", "#99939d", "#b0aaba", "#c8c2cc"].map(hex);
const COBBLE_USER = ["#332e2a", "#443f3a", "#58524c", "#6c665f", "#827b74", "#9c948c", "#b8b0a8", "#d4ccc4"].map(hex);
const PEBBLE_WARM_U = ["#4a3524", "#6a4f37", "#8c6c4f", "#ad8d6c", "#cfb08e"].map(hex);
const PEBBLE_GRAY_U = ["#3f3a35", "#5d5750", "#7d766c", "#9e968a", "#c2b9aa"].map(hex);
/** Terra/areia batida: torrões (Worley) + relevo, cascalho opcional, sulcos. */
function soilUserTile(v, pal, seedBase, opt = {}) {
  const t = new Tile();
  const hf = heightField((x, y) => {
    const w = worley(x, y, 8, seedBase);
    return fbm(x, y, 4, 3, seedBase + 1) * 3.4 + (1 - clamp(w.f1 / 6, 0, 1)) * 2.2 + fbm(x, y, 16, 2, seedBase + 2) * 1.6;
  });
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const patch = fbm(x, y, 2, 2, seedBase + 3);
      let vv = 0.44 + (patch - 0.5) * 0.52 + hf.light(x, y) * 0.38;
      if (opt.ruts) {
        const rut = Math.sin((x + fbm(x, y, 4, 2, seedBase + 4) * 6) * 0.30);
        if (rut > 0.6) vv -= 0.09;
        if (rut < -0.6) vv += 0.06;
      }
      t.set(x, y, ramp(pal, clamp(vv, 0, 1), x, y, 0.85));
    }
  }
  // grãos soltos (pontos 1 px claro/escuro — o "sal e pimenta" da terra batida)
  for (let k = 0; k < 64; k++) {
    const x = inner(seedBase + 50, k, 1, 3), y = inner(seedBase + 50, k, 2, 3);
    const dark = hash(seedBase, k, 8) > 0.5;
    t.set(x, y, dark ? pal[0] : pal[pal.length - 2]);
    if (hash(seedBase, k, 9) > 0.72) t.set(x + 1, y, dark ? pal[1] : pal[pal.length - 3]);
  }
  for (let k = 0; k < (opt.pebbles || 0); k++) {
    pebble(t, inner(seedBase, k, 1, 7), inner(seedBase, k, 2, 7), 1.3 + hash(seedBase, k, 3) * 1.5, 1 + hash(seedBase, k, 4) * 1.2, opt.pebblePal || PEBBLE_WARM_U);
  }
  if (opt.sprigs) {
    for (let k = 0; k < 3; k++) tuft(t, inner(seedBase, k, 5, 8), inner(seedBase, k, 6, 8), GRASS_BLADE_PAL, seedBase + k, { blades: 3, h: 4 });
  }
  if (v >= 2) crack(t, inner(seedBase + 7, 0, 1, 12), inner(seedBase + 7, 0, 2, 12), 8, seedBase, pal[0], pal[5]);
  if (v === 3) pebble(t, inner(seedBase, 9, 1, 12), inner(seedBase, 9, 2, 12), 3.4, 2.4, opt.pebblePal || PEBBLE_WARM_U);
  return t;
}
/** Lajotas em "running bond" com bisel e rejunte — estrada de pedra cinza. */
const SLAB_ROWS = [0, 22, 42];
const SLAB_CUTS = [[0, 26, 44], [12, 34, 54], [6, 30, 50]];
function slabTile(v, pal, seedBase) {
  const t = new Tile();
  const rowOf = (y) => (mod(y, T) >= SLAB_ROWS[2] ? 2 : mod(y, T) >= SLAB_ROWS[1] ? 1 : 0);
  const isMortar = (x, y) => {
    const yy = mod(y, T), xx = mod(x, T);
    if (SLAB_ROWS.includes(yy)) return true;
    return SLAB_CUTS[rowOf(y)].includes(xx);
  };
  const grout = pal[1], groutHi = pal[2];
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      if (isMortar(x, y)) { t.set(x, y, hash(x, y, seedBase) > 0.7 ? groutHi : grout); continue; }
      const mU = isMortar(x, y - 1), mD = isMortar(x, y + 1), mL = isMortar(x - 1, y), mR = isMortar(x + 1, y);
      const id = rowOf(y) * 8 + SLAB_CUTS[rowOf(y)].filter((c) => c <= mod(x, T)).length;
      const tint = (hash(id, 13) - 0.5) * 0.18;
      const n = fbm(x, y, 16, 2, seedBase + id) - 0.5;
      let vv = 0.52 + tint + n * 0.16;
      if (mU) vv += 0.20; else if (mL) vv += 0.10;
      if (mD) vv -= 0.22; else if (mR) vv -= 0.12;
      t.set(x, y, ramp(pal, clamp(vv, 0, 1), x, y, 0.45));
    }
  }
  if (v === 1) crack(t, inner(seedBase, 2, 1, 12), inner(seedBase, 2, 2, 12), 9, seedBase, pal[0], pal[5]);
  if (v === 2) { for (let k = 0; k < 3; k++) pebble(t, inner(seedBase, k, 3, 10), inner(seedBase, k, 4, 10), 1.5, 1.1, PEBBLE_GRAY_U); crack(t, inner(seedBase, 5, 1, 12), inner(seedBase, 5, 2, 12), 7, seedBase + 1, pal[0], pal[5]); }
  if (v === 3) crack(t, inner(seedBase, 7, 1, 12), inner(seedBase, 7, 2, 12), 11, seedBase + 2, pal[0], pal[6]);
  return t;
}
/** Paralelepípedos: domos arredondados (Worley) com juntas escuras. */
function cobbleUserTile(v, pal, seedBase) {
  const t = new Tile();
  const G = 4;
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const w = worley(x, y, G, seedBase);
      const e = w.f2 - w.f1;
      const dome = clamp(1 - w.f1 / 16, 0, 1);
      let vv = 0.30 + dome * 0.52 + (fbm(x, y, 8, 2, seedBase + 1) - 0.5) * 0.14;
      if (e < 2.2) vv -= 0.16;             // junta
      if (e < 1.1) vv -= 0.12;             // fundo da junta
      if (e > 5.5) vv += 0.08;             // centro do domo
      t.set(x, y, ramp(pal, clamp(vv, 0, 1), x, y, 0.45));
    }
  }
  // juntas com areia clara (variação por célula, idêntica entre variações)
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const w = worley(x, y, G, seedBase);
      if (w.f2 - w.f1 >= 1.2 || w.f2 - w.f1 < 0.6) continue;
      if (hash(w.id1, seedBase) > 0.72) t.blend(x, y, pal[5], 0.5);
    }
  }
  if (v === 1) crack(t, inner(seedBase, 1, 1, 12), inner(seedBase, 1, 2, 12), 8, seedBase, pal[0], pal[5]);
  if (v === 2) for (let k = 0; k < 2; k++) pebble(t, inner(seedBase, k, 3, 11), inner(seedBase, k, 4, 11), 1.6, 1.2, PEBBLE_GRAY_U);
  if (v === 3) crack(t, inner(seedBase, 6, 1, 12), inner(seedBase, 6, 2, 12), 10, seedBase + 3, pal[0], pal[6]);
  return t;
}

// =====================================================================
// 1b. GRAMA (222-227): regenerada com a PALETA dos tilesets novos — os sheets
// vieram como "quadrados de gramado" com borda escura em cada célula, que não
// encaixam entre si; o motor espera piso contínuo. Mesma paleta (verde vivo do
// sheet), textura contínua como a grama aprovada.
// =====================================================================
const GRASS_PAL = ["#245c22", "#2f7427", "#3a862a", "#469830", "#54aa3a", "#68bc46", "#82d250", "#9ad662"].map(hex);
const GRASS_BLADE_PAL = ["#2f7029", "#4a9a35", "#6cbc45", "#9ddb66"].map(hex);
const GRASS_DARK_BLADE = ["#1d4a1e", "#2a6024"].map(hex);
/** Lâmina solta de 1 px: fio claro ou escuro cravado no gramado. */
function bladeStroke(tile, x, y, pal, seed, hmax = 4) {
  const h = 2 + Math.floor(hash(seed, 11) * (hmax - 1));
  for (let k = 0; k < h; k++) {
    const c = pal[clamp(Math.round(lerp(0.6, pal.length - 1, k / Math.max(1, h - 1))), 0, pal.length - 1)];
    tile.set(x, y - k, c);
    if (k === h - 1 && hash(seed, 12) > 0.6) tile.set(x + (hash(seed, 13) > 0.5 ? 1 : -1), y - k, pal[0]);
  }
}
function grassTile(v) {
  const t = new Tile();
  const seedBase = 8220 + v;
  const hf = heightField((x, y) => fbm(x, y, 4, 3, seedBase) * 9 + fbm(x, y, 16, 2, seedBase + 1) * 3.4);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const h = hf.at(x, y);
      const light = clamp(hf.light(x, y) * 0.62 + 0.5, 0, 1);
      let lv = 0.30 + h * 0.062 + (light - 0.5) * 0.36;
      // manchas de relva viva/rala (contraste maior, periódicas)
      const patch = fbm(x, y, 3, 2, seedBase + 2);
      if (patch > 0.58) lv += (patch - 0.58) * 1.15;
      if (patch < 0.38) lv -= (0.38 - patch) * 0.85;
      t.set(x, y, ramp(GRASS_PAL, clamp(lv, 0, 1), x, y, 0.85));
    }
  }
  // fios soltos cravados (o principal sinal de "grama" de perto)
  for (let k = 0; k < 22; k++) {
    const x = inner(seedBase + 40, k, 1, 4), y = inner(seedBase + 40, k, 2, 6);
    bladeStroke(t, x, y, hash(seedBase, k, 9) > 0.42 ? GRASS_BLADE_PAL : GRASS_DARK_BLADE, seedBase * 7 + k, 4);
  }
  // tufos (base periódica cobre as bordas; detalhes só no miolo)
  for (let k = 0; k < 12; k++) tuft(t, inner(seedBase, k, 1, 8), inner(seedBase, k, 2, 8), GRASS_BLADE_PAL, seedBase * 3 + k, { blades: 3 + (k % 3), h: 6 });
  if (v === 1) for (let k = 0; k < 6; k++) tuft(t, inner(seedBase, k, 3, 10), inner(seedBase, k, 4, 10), GRASS_BLADE_PAL, seedBase * 5 + k, { blades: 5, h: 8 });
  if (v === 2) for (let k = 0; k < 5; k++) flower(t, inner(seedBase, k, 1, 8), inner(seedBase, k, 2, 8), k % 2 ? hex("#fbf6e4") : hex("#ffd84a"), k % 2 ? hex("#e8b830") : hex("#c4771c"));
  if (v === 3) {
    const P = ["#4c4a44", "#6b6860", "#8d8a80", "#b2aea2"].map(hex);
    pebble(t, inner(seedBase, 0, 1, 12), inner(seedBase, 0, 2, 12), 2.6, 1.9, P);
    pebble(t, inner(seedBase, 1, 1, 12), inner(seedBase, 1, 2, 12), 1.7, 1.3, P);
  }
  if (v === 4) for (let k = 0; k < 3; k++) flower(t, inner(seedBase, k, 1, 10), inner(seedBase, k, 2, 10), hex("#ffd84a"), hex("#c4771c"));
  if (v === 5) for (let k = 0; k < 4; k++) flower(t, inner(seedBase, k, 1, 9), inner(seedBase, k, 2, 9), hex("#c89af0"), hex("#fff2a0"));
  return t;
}

// =====================================================================
// 2. ÁGUA (249-252): regenerada com o gerador APROVADO do Santuário
//    (cáusticas contínuas de período 64, scripts/polish_sanctuary_art.js) —
//    os sheets novos vieram com anel lamacento/marcas de grade em cada célula
//    e um miolo mais escuro que a borda, o que não fecha entre tiles.
// =====================================================================
/** Ruído de valor periódico (período P pixels, grade de g células). */
function periodicNoise(x, y, g, P, seed) {
  const s = P / g;
  const fx = x / s, fy = y / s;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = smooth(fx - x0), ty = smooth(fy - y0);
  const v = (i, j) => hash(mod(i, g), mod(j, g), seed);
  return lerp(lerp(v(x0, y0), v(x0 + 1, y0), tx), lerp(v(x0, y0 + 1), v(x0 + 1, y0 + 1), tx), ty);
}
/** Worley periódico: devolve [F1, F2]. */
function periodicWorley(x, y, g, P, seed) {
  const s = P / g;
  const cx = Math.floor(x / s), cy = Math.floor(y / s);
  let f1 = 1e9, f2 = 1e9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gi = cx + i, gj = cy + j;
      const px = (gi + 0.15 + 0.7 * hash(mod(gi, g), mod(gj, g), seed)) * s;
      const py = (gj + 0.15 + 0.7 * hash(mod(gi, g), mod(gj, g), seed + 101)) * s;
      const d = Math.hypot(x - px, y - py);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
  }
  return [f1, f2];
}

// ---------- água ----------
const WATER_SEA = ["#0B3A86", "#0F4A9C", "#1458AE", "#1B68BE", "#2A80D0", "#4E9FE0", "#86C8F2", "#CBEFFF"].map(hex);
// água glacial de Asgard: mesma rede de cáusticas, paleta mais clara/verde-gelo
const WATER_GLACIAL = ["#1D5A96", "#2A6AA6", "#3A7CB4", "#4C8EC2", "#60A2D0", "#7AB8DE", "#A0D2EC", "#D2EEFA"].map(hex);
function waterTile(variant, pal = WATER_SEA) {
  const px = new Array(T * T);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      // leve distorção periódica para as linhas não ficarem retas
      const wx = x + (periodicNoise(x, y, 4, T, 11) - 0.5) * 7;
      const wy = y + (periodicNoise(x, y, 4, T, 23) - 0.5) * 7;
      const [f1, f2] = periodicWorley(mod(wx, T), mod(wy, T), 4, T, 7);
      const edge = f2 - f1; // ~0 nas linhas da rede de cáusticas
      const [g1, g2] = periodicWorley(mod(wx * 1 + 21, T), mod(wy + 37, T), 8, T, 19);
      const edge2 = g2 - g1;
      const depth = periodicNoise(x, y, 2, T, 5) * 0.6 + periodicNoise(x, y, 4, T, 9) * 0.4;
      let lv = 1.3 + depth * 2.2;               // fundo: 1..3.5
      if (edge2 < 1.2) lv += 0.9;               // malha fina, discreta
      if (edge < 2.6) lv += 1.2;                // cáustica principal (halo)
      if (edge < 1.3) lv += 1.3;                // núcleo da linha
      // pontilhado ordenado 2x2 para transições de tom em pixel art
      const bayer = [[0, 0.5], [0.75, 0.25]][y & 1][x & 1];
      let idx = Math.floor(lv + (bayer - 0.4) * 0.6);
      px[y * T + x] = clamp(idx, 0, 6);
    }
  }
  // brilhos internos por variação (longe das bordas => continuam sem costura)
  const n = 3 + variant;
  for (let k = 0; k < n; k++) {
    const sx = 8 + Math.floor(hash(variant, k, 3) * 46);
    const sy = 8 + Math.floor(hash(variant, k, 4) * 46);
    if (px[sy * T + sx] < 4) continue;
    px[sy * T + sx] = 7;
    if (hash(variant, k, 5) > 0.5) { px[sy * T + sx + 1] = 6; px[sy * T + sx - 1] = 6; }
  }
  return px.map((i) => pal[i]);
}


function repairWaterTile(px) {
  return null; // substituída por waterTile (gerador aprovado)
}

// =====================================================================
// 3. TRILHA DE ASGARD (214-217): neve batida + cascalho, sem rejunte
// =====================================================================
const PACKED = ["#525e6e", "#647284", "#78849a", "#8c98ac", "#a2aec2", "#bcc6d8", "#d8e2ee", "#f2f6fc"].map(hex);
const PEBBLE_GRAY = ["#4c5666", "#647080", "#8290a0", "#a2b0c0", "#c6d2e0"].map(hex);
function trailTile(v) {
  const t = new Tile();
  const hf = heightField((x, y) => fbm(x, y, 4, 3, 2141) * 6 + fbm(x, y, 16, 2, 2142) * 2);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const h = hf.at(x, y), light = clamp(hf.light(x, y) * 0.5 + 0.5, 0, 1);
      let lv = 0.22 + h * 0.055 + (light - 0.5) * 0.18;
      // sulcos de pisada (ondas alongadas, periódicas)
      const rut = Math.sin((y + fbm(x, y, 4, 2, 2143) * 6) * 0.32) * Math.sin(x * 0.11 + 1.2);
      if (rut > 0.55) lv -= 0.09;
      // neve batida: manchas claras suaves
      const snow = fbm(x, y, 6, 3, 2144);
      if (snow > 0.62) lv += (snow - 0.62) * 0.9;
      t.set(x, y, ramp(PACKED, clamp(lv, 0, 1), x, y, 0.5));
    }
  }
  // cascalho (sempre ≥ 7 px do bordo: base periódica cobre a costura)
  for (let k = 0; k < 9; k++) {
    pebble(t, inner(2140 + v, k, 1, 7), inner(2140 + v, k, 2, 7), 1.4 + hash(v, k, 3) * 1.2, 1 + hash(v, k, 4) * 0.9, PEBBLE_GRAY);
  }
  const S = 2140 + v;
  // brilhos de gelo (cruzinhas de 1 px)
  for (let k = 0; k < 4 + v; k++) {
    const x = inner(S, k, 5, 6), y = inner(S, k, 6, 6);
    t.set(x, y, PACKED[7]);
    if (hash(S, k, 7) > 0.5) { t.set(x - 1, y, PACKED[6]); t.set(x + 1, y, PACKED[6]); t.set(x, y - 1, PACKED[6]); t.set(x, y + 1, PACKED[6]); }
  }
  if (v === 1) crack(t, inner(S, 9, 1, 12), inner(S, 9, 2, 12), 11, S, PACKED[1], PACKED[6]);
  if (v === 2) pebble(t, inner(S, 0, 1, 12), inner(S, 0, 2, 12), 3.2, 2.2, PEBBLE_GRAY);
  if (v === 3) for (let k = 0; k < 2; k++) {
    pebble(t, inner(S, k, 4, 14), inner(S, k, 5, 14), 4, 2.4, PACKED.slice(2), { shadow: 0.8 }); // monte de neve
  }
  return t;
}

// =====================================================================
// 4. CHÃO DE CRISTAL (257-260): ametista escura contínua
// =====================================================================
const CRYSTAL = ["#120d1d", "#1c1430", "#271d42", "#332a56", "#41386c", "#54488a", "#6c5ea8", "#9480cc"].map(hex);
function crystalTile(v) {
  const t = new Tile();
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const wx = x + (fbm(x, y, 4, 2, 2571) - 0.5) * 8, wy = y + (fbm(x, y, 4, 2, 2572) - 0.5) * 8;
      const w = worley(mod(wx, T), mod(wy, T), 5, 2573);
      const e = w.f2 - w.f1;
      const depth = fbm(x, y, 2, 2, 2574);
      let lv = 0.16 + depth * 0.24;
      if (e < 2.6) lv += 0.10;              // veio suave (halo)
      if (e < 1.2) lv += 0.14;              // núcleo do veio
      if (hash(w.id1, 2575) > 0.82 && e > 2) lv += 0.06; // facetas
      t.set(x, y, ramp(CRYSTAL, clamp(lv, 0, 1), x, y, 0.5));
    }
  }
  const S = 2570 + v;
  for (let k = 0; k < 3 + v; k++) {
    const x = inner(S, k, 1, 7), y = inner(S, k, 2, 7);
    t.set(x, y, CRYSTAL[7]);
    t.set(x, y - 1, CRYSTAL[6]); t.set(x, y + 1, CRYSTAL[5]);
  }
  if (v === 2) pebble(t, inner(S, 0, 3, 12), inner(S, 0, 4, 12), 3.4, 2.4, CRYSTAL.slice(1, 6), { shadow: 0.7 });
  if (v === 3) crack(t, inner(S, 9, 1, 12), inner(S, 9, 2, 12), 10, S, CRYSTAL[0], CRYSTAL[5]);
  return t;
}

// =====================================================================
// montagem
// =====================================================================
function cellOrigin(idx) { return [(idx % COLS) * T, Math.floor(idx / COLS) * T]; }
function readCells(img, ids) {
  const out = {};
  for (const id of ids) {
    const idx = id - 200;
    const [ox, oy] = cellOrigin(idx);
    const px = new Array(T * T);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const i = ((oy + y) * img.width + ox + x) * 4;
      px[y * T + x] = [img.data[i], img.data[i + 1], img.data[i + 2]];
    }
    out[id] = px;
  }
  return out;
}
function writeCells(img, cells) {
  for (const [id, px] of cells) {
    const idx = id - 200;
    const [ox, oy] = cellOrigin(idx);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const i = ((oy + y) * img.width + ox + x) * 4;
      const c = px[y * T + x];
      img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
    }
  }
}
/** Prévia: cada grupo em 3x3 tiles com variações misturadas (checa costura). */
function preview(groups, file) {
  const names = Object.keys(groups);
  const N = 3, gap = 6, per = Math.min(names.length, 3);
  const W = per * (N * T + gap) + gap, H = Math.ceil(names.length / per) * (N * T + gap) + gap;
  const img = new PNG({ width: W, height: H });
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 255; img.data[i + 1] = 0; img.data[i + 2] = 255; img.data[i + 3] = 255; }
  names.forEach((name, gi) => {
    const tiles = groups[name];
    const ox = gap + (gi % per) * (N * T + gap), oy = gap + Math.floor(gi / per) * (N * T + gap);
    for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
      const pick = tiles[(tx * 5 + ty * 3) % tiles.length];
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
        const i = ((oy + ty * T + y) * W + ox + tx * T + x) * 4, c = pick[y * T + x];
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
    }
  });
  fs.writeFileSync(file, PNG.sync.write(img));
  console.log("prévia", file, names.join(","));
}

function main() {
  const pi = process.argv.indexOf("--preview");
  const WATER_IDS = [249, 250, 251, 252];

  const results = [];
  for (const file of SHEETS.terrain) {
    if (!fs.existsSync(file)) continue;
    const img = PNG.sync.read(fs.readFileSync(file));
    const cells = readCells(img, WATER_IDS.concat([214, 215, 216, 217, 257, 258, 259, 260]));
    const out = new Map();
    for (let k = 0; k < 6; k++) out.set(222 + k, grassTile(k).toPixels());
    for (let k = 0; k < 4; k++) {
      out.set(228 + k, soilUserTile(k, DIRT_USER, 8228 + k, { pebbles: 6, pebblePal: PEBBLE_WARM_U }).toPixels());
      out.set(237 + k, slabTile(k, GRAY_USER, 8237 + k).toPixels());
      out.set(245 + k, soilUserTile(k, SAND_USER, 8245 + k, { pebbles: 4, ruts: true, pebblePal: PEBBLE_GRAY_U }).toPixels());
      out.set(253 + k, cobbleUserTile(k, COBBLE_USER, 8253 + k).toPixels());
    }
    for (let k = 0; k < 4; k++) out.set(218 + k, waterTile(k, WATER_GLACIAL));
    for (let k = 0; k < 4; k++) out.set(249 + k, waterTile(k));
    for (let k = 0; k < 4; k++) out.set(214 + k, trailTile(k).toPixels());
    for (let k = 0; k < 4; k++) out.set(257 + k, crystalTile(k).toPixels());
    if (pi > 0) {
      const groups = {
        "grama 222-227": [222, 223, 224, 225, 226, 227].map((id) => out.get(id) || cells[id]),
        "terra 228-231": [228, 229, 230, 231].map((id) => out.get(id) || cells[id]),
        "pedra 237-240": [237, 238, 239, 240].map((id) => out.get(id) || cells[id]),
        "estrada 245-248": [245, 246, 247, 248].map((id) => out.get(id) || cells[id]),
        "agua glacial 218-221": [218, 219, 220, 221].map((id) => out.get(id) || waterTile(id - 218, WATER_GLACIAL)),
        "agua 249-252": [249, 250, 251, 252].map((id) => out.get(id) || waterTile(id - 249)),
        "calcamento 253-256": [253, 254, 255, 256].map((id) => out.get(id) || cells[id]),
        "trilha 214-217": [214, 215, 216, 217].map((id) => out.get(id) || cells[id]),
        "cristal 257-260": [257, 258, 259, 260].map((id) => out.get(id) || cells[id])
      };
      preview(groups, process.argv[pi + 1] || "/tmp/polish_regional_preview.png");
      return;
    }
    writeCells(img, Array.from(out.entries()));
    fs.writeFileSync(file, PNG.sync.write(img));
    console.log("ok", path.relative(path.join(__dirname, ".."), file), `(${out.size} células)`);
    results.push(out.size);
  }
  console.log(`OK: molduras removidas, água limpa, trilha de Asgard e chão de cristal refeitos (${results.join("/")} células por folha).`);
}
main();
