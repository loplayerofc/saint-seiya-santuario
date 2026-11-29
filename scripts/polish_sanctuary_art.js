#!/usr/bin/env node
/**
 * Polimento gráfico do Santuário de Atena (folhas do remake usadas no jogo).
 *
 *  - Água (terreno idx 49..52): textura de cáusticas 100% contínua (período 64px,
 *    sem os raios de sol presos no canto de cada tile, que deixavam a grade 3x3
 *    visível). As 4 variações compartilham as bordas e só mudam brilhos internos,
 *    então qualquer combinação encaixa sem costura.
 *  - Caminho de pedra (terreno idx 37..40, inclusive a areia lisa 38 que virava quadrado solto): lajotas irregulares em "running bond"
 *    com bisel, rejunte e desgaste, no lugar dos retângulos vazados estilo UI.
 *  - Planalto de Jamiel (terreno idx 97..99, células livres): terra de montanha
 *    contínua em 3 variações (terreno `jamiel_highland` em maps.js).
 *  - Cipreste (objetos idx 104): redesenhado com volume (folhagem em tufos, rampa de
 *    5 verdes, luz de cima/esquerda, contorno) e sem a sombra embutida (o motor já
 *    desenha a sombra elíptica sob o objeto).
 *  - santuario_coluna_004 (atlas do santuário): remove a laje quadrada de mármore
 *    embutida em volta do plinto, que não casava com a grade do piso.
 *
 * Determinístico e idempotente (tudo procedural, nada depende do conteúdo anterior
 * das células). Uso: npm i --no-save pngjs && node scripts/polish_sanctuary_art.js
 */
"use strict";
const { PNG } = require("pngjs");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "web-export", "assets", "remake");
const TERRENO = path.join(ROOT, "mapa", "terreno.png");
const OBJETOS = path.join(ROOT, "mapa", "objetos.png");
const ATLAS_SANT = path.join(ROOT, "atlases", "santuario_atlas.png");
const T = 64;
const COLS = 8;

// ---------- utilidades ----------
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

function cellOrigin(idx) { return [(idx % COLS) * T, Math.floor(idx / COLS) * T]; }
function put(img, x, y, rgb, a = 255) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = rgb[0]; img.data[i + 1] = rgb[1]; img.data[i + 2] = rgb[2]; img.data[i + 3] = a;
}
function get(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

// ---------- água ----------
const WATER = ["#0B3A86", "#0F4A9C", "#1458AE", "#1B68BE", "#2A80D0", "#4E9FE0", "#86C8F2", "#CBEFFF"].map(hex);
function waterTile(variant) {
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
  return px.map((i) => WATER[i]);
}

// ---------- caminho de pedra (lajotas) ----------
// Fileiras de alturas diferentes (22+20+22 = 64) e cortes desencontrados:
// lajotas grandes e irregulares (lê como calçamento, não como parede de tijolo).
const STONE_ROW_Y = [0, 22, 42];
const STONE_ROWS = [ // cortes verticais (x) por fileira, periódicos em 64
  [0, 26, 44],
  [12, 34, 54],
  [6, 30, 50]
];
function stoneRow(y) {
  const yy = mod(y, T);
  return yy >= STONE_ROW_Y[2] ? 2 : yy >= STONE_ROW_Y[1] ? 1 : 0;
}
function stoneId(x, y) {
  const r = stoneRow(y);
  const cuts = STONE_ROWS[r];
  const xx = mod(x, T);
  let k = cuts.length - 1;
  for (let i = 0; i < cuts.length; i++) if (xx >= cuts[i]) k = i;
  if (xx < cuts[0]) k = cuts.length - 1; // envolve a borda
  return r * 8 + k;
}
function stoneTile(variant) {
  const base = hex("#BDB596"), light = hex("#D3CCAF"), dark = hex("#9C9376"), mortar = hex("#7F735A"), mortarHi = hex("#958870");
  const moss = hex("#7E8452");
  const out = new Array(T * T);
  const isMortar = (x, y) => {
    const yy = mod(y, T);
    if (STONE_ROW_Y.includes(yy)) return true;
    const r = stoneRow(y);
    const xx = mod(x, T);
    return STONE_ROWS[r].some((c) => xx === c);
  };
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      if (isMortar(x, y)) {
        out[y * T + x] = hash(x, y, 77) > 0.7 ? mortarHi : mortar;
        continue;
      }
      // cantos das lajotas arredondados (lê como piso, não como tijolo)
      const mU = isMortar(x, y - 1), mD = isMortar(x, y + 1), mL = isMortar(x - 1, y), mR = isMortar(x + 1, y);
      if ((mU || mD) && (mL || mR)) { out[y * T + x] = mortarHi; continue; }
      const id = stoneId(x, y);
      const tint = (hash(id, 13) - 0.5) * 20;       // igual em todas as variações (bordas casam)
      const n = periodicNoise(x, y, 16, T, 31 + id) - 0.5;
      let c = base.map((v) => v + tint + n * 10);
      // bisel: luz em cima/esquerda, sombra embaixo/direita
      if (isMortar(x, y - 1)) c = light.map((v) => v + tint * 0.5);
      else if (isMortar(x - 1, y)) c = c.map((v, i) => lerp(v, light[i], 0.55));
      if (isMortar(x, y + 1)) c = dark.map((v) => v + tint * 0.5);
      else if (isMortar(x + 1, y)) c = c.map((v, i) => lerp(v, dark[i], 0.5));
      // granulado
      const g = hash(x, y, 91);
      if (g > 0.93) c = c.map((v) => v - 16);
      else if (g < 0.05) c = c.map((v) => v + 12);
      out[y * T + x] = c.map((v) => clamp(Math.round(v), 0, 255));
    }
  }
  // detalhes por variação no miolo (trincas, musgo no rejunte, pedrinhas)
  const crack = (sx, sy, len, dirSeed) => {
    let x = sx, y = sy;
    for (let i = 0; i < len; i++) {
      if (x < 3 || y < 3 || x > T - 4 || y > T - 4 || isMortar(x, y)) break;
      out[y * T + x] = dark;
      if (!isMortar(x + 1, y + 1)) out[(y + 1) * T + x + 1] = out[(y + 1) * T + x + 1].map((v) => v - 8);
      const h = hash(dirSeed, i);
      if (h < 0.45) x++; else if (h < 0.75) y++; else { x++; y++; }
    }
  };
  if (variant === 1) { crack(30, 20, 9, 5); crack(12, 37, 6, 6); }
  if (variant === 2) {
    for (let i = 0; i < 26; i++) {
      const x = 5 + Math.floor(hash(i, 2, 9) * 54), y = 5 + Math.floor(hash(i, 3, 9) * 54);
      if (isMortar(x, y) || isMortar(x, y - 1)) out[y * T + x] = moss;
    }
    crack(42, 52, 7, 8);
  }
  if (variant === 3) {
    crack(18, 4, 8, 11);
    for (let i = 0; i < 5; i++) {
      const x = 6 + Math.floor(hash(i, 7, 3) * 52), y = 6 + Math.floor(hash(i, 8, 3) * 52);
      if (!isMortar(x, y)) { out[y * T + x] = dark; out[y * T + x + 1] = light; }
    }
  }
  return out;
}

// ---------- cipreste ----------
const LEAF = ["#0C2414", "#12341D", "#1A4826", "#245C30", "#33733C", "#4E8E48", "#78B05E"].map(hex);
const OUTLINE = hex("#0A1A10");
const BARK = ["#2A1A0E", "#4A2F18", "#6B4524", "#8A5E34"].map(hex);
function cypress() {
  const W = T, H = T;
  const cx = 31.5, top = 1, bot = 55;
  const halfW = (y) => {
    if (y < top || y > bot) return -1;
    const t = (y - top) / (bot - top);
    let w = 12.5 * Math.pow(t, 0.62);
    if (t > 0.78) w *= Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.78) / 0.22, 2)) * 0.55 + 0.45);
    return w;
  };
  // tufos de folhagem na silhueta: ondas diferentes à esquerda e à direita
  const tuftL = (y) => (Math.sin(y * 0.83) * 1.0 + Math.sin(y * 0.31 + 1.3) * 0.7) * Math.min(1, (y - top) / 14);
  const tuftR = (y) => (Math.sin(y * 0.77 + 2.1) * 1.0 + Math.sin(y * 0.29 + 0.4) * 0.7) * Math.min(1, (y - top) / 14);
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const hw = halfW(y);
    if (hw <= 0) continue;
    const skew = (y - top) * -0.02; // leve curvatura natural
    for (let x = 0; x < W; x++) {
      const d = x - (cx + skew);
      if (d <= 0 ? -d <= hw + tuftL(y) : d <= hw + tuftR(y)) mask[y * W + x] = 1;
    }
  }
  // tronco
  for (let y = bot - 2; y < 61; y++) for (let x = 29; x <= 34; x++) mask[y * W + x] = mask[y * W + x] || 2;
  const col = new Array(W * H).fill(null);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const m = mask[y * W + x];
      if (!m) continue;
      if (m === 2) {
        const t = (x - 29) / 5;
        let i = t < 0.25 ? 3 : t < 0.55 ? 2 : t < 0.85 ? 1 : 0;
        if (hash(x, y, 4) > 0.8) i = Math.max(0, i - 1);
        col[y * W + x] = BARK[i];
        continue;
      }
      const hw = Math.max(1, halfW(y));
      const nx = (x - cx) / hw;                       // -1 esquerda .. 1 direita
      const ny = (y - top) / (bot - top);
      // tufos: células de Worley achatadas formam escamas de folhagem
      const [f1] = periodicWorley(x * 1.15, y * 0.85, 16, 64, 3);
      const tuft = clamp(1 - f1 / 4.2, 0, 1);         // 1 no centro do tufo
      let l = 3.0 - nx * 2.1 - ny * 0.5 + tuft * 1.5 - (1 - tuft) * 1.1;
      l += (hash(x, y, 8) - 0.5) * 0.25;
      const i = clamp(Math.round(l), 0, LEAF.length - 1);
      col[y * W + x] = LEAF[i];
    }
  }
  // contorno de 1px por fora (selout: mais claro no lado iluminado do topo)
  const out = col.slice();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const xx = x + dx, yy = y + dy;
        return xx >= 0 && yy >= 0 && xx < W && yy < H && mask[yy * W + xx];
      });
      if (nb) out[y * W + x] = OUTLINE;
    }
  }
  // brilho de ponta e raiz escurecida
  out[(top + 1) * W + 31] = LEAF[6];
  for (let x = 28; x <= 35; x++) if (out[60 * W + x]) out[60 * W + x] = BARK[0];
  return out; // null = transparente
}

// ---------- planalto de Jamiel (terreno idx 97..99, células livres) ----------
// Terra avermelhada da montanha com manchas de poeira, pedrinhas com volume e
// tufos de capim seco. Base periódica comum às 3 variações (encaixam entre si);
// as variações só mudam detalhes no miolo. Substitui o bioma 164, um tile único
// com pedrinhas em grade diagonal que se repetia igual no mapa inteiro.
const HIGH = ["#4E2E1C", "#5E3823", "#6E432A", "#7D4E31", "#8C5B3A", "#9C6A46", "#AE7C56"].map(hex);
const PEBBLE = ["#3C3330", "#5A4D46", "#7A6A5E", "#9A8A7C", "#B9AA9A"].map(hex);
const TUFT = ["#5E5A2A", "#7E7838", "#A09848"].map(hex);
function highlandTile(variant) {
  const out = new Array(T * T);
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const n = periodicNoise(x, y, 4, T, 61) * 0.55 + periodicNoise(x, y, 8, T, 67) * 0.3 + periodicNoise(x, y, 16, T, 71) * 0.15;
      const bayer = [[0, 0.5], [0.75, 0.25]][y & 1][x & 1];
      let lv = 1.2 + n * 4.2 + (bayer - 0.4) * 0.7;
      // estrias de erosão diagonais suaves
      lv += Math.sin((x + y * 0.6) * 0.35 + periodicNoise(x, y, 4, T, 73) * 4) * 0.25;
      out[y * T + x] = HIGH[clamp(Math.floor(lv), 0, HIGH.length - 1)];
    }
  }
  // pedrinhas com volume (periódicas: centros de Worley com período 64)
  const stone = (cx, cy, r, seed) => {
    for (let dy = -r - 1; dy <= r + 1; dy++) {
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        const d = Math.hypot(dx * 0.9, dy * 1.15);
        const xx = mod(Math.round(cx + dx), T), yy = mod(Math.round(cy + dy), T);
        if (d <= r + 0.6 && d > r - 0.4 && dy >= 0) { out[yy * T + xx] = PEBBLE[0]; continue; } // contorno/sombra embaixo
        if (d > r) continue;
        const l = 2.2 - (dx + dy) / Math.max(1, r) * 1.1 + (hash(xx, yy, seed) - 0.5) * 0.6;
        out[yy * T + xx] = PEBBLE[clamp(Math.round(l), 1, 4)];
      }
    }
    // sombra projetada para baixo/direita
    for (let dx = -r + 1; dx <= r + 1; dx++) {
      const xx = mod(Math.round(cx + dx), T), yy = mod(Math.round(cy + r + 1), T);
      const c = out[yy * T + xx];
      if (!PEBBLE.includes(c)) out[yy * T + xx] = c.map((v) => Math.max(0, v - 22));
    }
  };
  for (let k = 0; k < 9; k++) {
    const cx = hash(k, 1, 81) * T, cy = hash(k, 2, 81) * T;
    stone(cx, cy, hash(k, 3, 81) > 0.7 ? 2 : 1, 90 + k);
  }
  const tuft = (cx, cy, seed) => {
    for (let i = -2; i <= 2; i++) {
      const h = 2 + Math.floor(hash(seed, i) * 3) - Math.abs(i);
      for (let j = 0; j < h; j++) {
        const xx = mod(cx + i, T), yy = mod(cy - j, T);
        out[yy * T + xx] = TUFT[clamp(j, 0, 2)];
      }
    }
  };
  for (let k = 0; k < 4; k++) tuft(Math.floor(hash(k, 5, 83) * T), Math.floor(hash(k, 6, 83) * T), 100 + k);
  // detalhes do miolo por variação (longe das bordas => sem costura)
  if (variant >= 1) {
    for (let k = 0; k < 5; k++) stone(10 + hash(variant, k, 7) * 44, 10 + hash(variant, k, 8) * 44, 1, 200 + k);
    tuft(14 + Math.floor(hash(variant, 9, 9) * 36), 16 + Math.floor(hash(variant, 10, 9) * 34), 300 + variant);
  }
  if (variant === 2) {
    stone(32, 30, 4, 400);   // laje de pedra maior
    stone(40, 36, 2, 401);
  }
  return out;
}

// ---------- execução ----------
function writeCells(file, cells) {
  const img = PNG.sync.read(fs.readFileSync(file));
  for (const [idx, pixels] of cells) {
    const [ox, oy] = cellOrigin(idx);
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const c = pixels[y * T + x];
        if (c) put(img, ox + x, oy + y, c, 255);
        else put(img, ox + x, oy + y, [0, 0, 0], 0);
      }
    }
  }
  fs.writeFileSync(file, PNG.sync.write(img));
}

writeCells(TERRENO, [
  [49, waterTile(0)], [50, waterTile(1)], [51, waterTile(2)], [52, waterTile(3)],
  [37, stoneTile(0)], [38, stoneTile(3)], [39, stoneTile(1)], [40, stoneTile(2)],
  [97, highlandTile(0)], [98, highlandTile(1)], [99, highlandTile(2)]
]);
// as células novas também na folha original (fallback quando o remake não carrega)
writeCells(path.join(__dirname, "..", "web-export", "assets", "tiles", "terrain_atlas_64.png"), [
  [97, highlandTile(0)], [98, highlandTile(1)], [99, highlandTile(2)]
]);
writeCells(OBJETOS, [[104, cypress()]]);

// coluna_004: apaga a laje de piso embutida, mantém fuste + plinto quadrado.
{
  const img = PNG.sync.read(fs.readFileSync(ATLAS_SANT));
  const X = 852, Y = 630, W = 77, H = 86; // recorte da peça em remakePieces.js
  for (let y = 48; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const inPlinth = x >= 17 && x <= 59 && y >= 52 && y <= 82;
      const inShaft = x >= 24 && x <= 53;
      if (!inPlinth && !inShaft) put(img, X + x, Y + y, [0, 0, 0], 0);
      if (y >= 83) put(img, X + x, Y + y, [0, 0, 0], 0);
    }
  }
  // sanidade: garante que não sobrou laje (pixels opacos fora do plinto na base)
  const a = get(img, X + 5, Y + 75)[3] + get(img, X + 70, Y + 75)[3];
  if (a !== 0) throw new Error("laje da coluna_004 não removida");
  fs.writeFileSync(ATLAS_SANT, PNG.sync.write(img));
}
console.log("OK: água/pedra/planalto (terreno), cipreste (objetos) e coluna_004 (atlas do santuário) atualizados.");
