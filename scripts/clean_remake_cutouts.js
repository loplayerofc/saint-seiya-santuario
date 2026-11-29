#!/usr/bin/env node
/**
 * Limpa os recortes das peças dos atlas do remake (web-export/assets/remake/atlases).
 *
 * Problemas corrigidos (só dentro do retângulo de cada peça de remakePieces.js):
 *  1. "Névoa" clara semitransparente em volta da peça (resto do fundo do recorte):
 *     pixels de FORA da silhueta (alcançáveis pela borda do recorte passando só por
 *     pixels não opacos), claros e dessaturados, com alpha < 215 => alpha 0.
 *     Véu/sombra semitransparente do lado de fora (alpha < 110) também sai — o motor
 *     já desenha a sombra elíptica; em Elísio/Hades (brilhos mágicos) só alpha < 40.
 *  2. Furos pequenos DENTRO da silhueta (o fundo aparecendo pela peça): componentes
 *     não opacos sem ligação com a borda e com até MAX_HOLE pixels => opacos, com a
 *     cor dos vizinhos opacos quando o pixel era quase transparente.
 *
 *  3. Vãos internos grandes (arcos, espaço entre postes): sem véu — alpha >= 150 vira
 *     sólido, o resto vira transparente.
 *
 * Fica de fora: efeito (brilhos/fumaça de propósito), fundo e piso.
 * Convergente (a 2ª passada só fecha poucos pixels; a 3ª não muda nada). Uso: npm i --no-save pngjs && node scripts/clean_remake_cutouts.js [--dry] [atlas...]
 */
"use strict";
const { PNG } = require("pngjs");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "web-export");
const RP = require(path.join(ROOT, "js", "remakePieces.js"));
const SKIP_CATEGORIES = new Set(["efeito", "fundo", "piso"]);
const OPAQUE = 235;
const MAX_HOLE = 90;
const MAGIC_ATLASES = new Set(["elisio", "hades"]);

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const only = args.filter((a) => !a.startsWith("--"));

function cleanPiece(img, p) {
  // sombra/véu semitransparente do lado de fora (o motor já desenha a sombra);
  // nos atlas mágicos (Elísio/Hades) os brilhos são de propósito: só tira poeira.
  const minAlpha = MAGIC_ATLASES.has(p.atlas) ? 40 : 110;
  const W = p.w, H = p.h;
  const at = (x, y) => ((p.y + y) * img.width + (p.x + x)) * 4;
  const d = img.data;
  const ext = new Uint8Array(W * H);
  const q = [];
  const push = (x, y) => {
    const k = y * W + x;
    if (ext[k] || d[at(x, y) + 3] >= OPAQUE) return;
    ext[k] = 1; q.push(k);
  };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (q.length) {
    const k = q.pop(), x = k % W, y = (k - x) / W;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
  let haze = 0, filled = 0;
  // 1) névoa externa
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!ext[y * W + x]) continue;
      const i = at(x, y), a = d[i + 3];
      if (a === 0) continue;
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      if (a < minAlpha || (a < 215 && mx > 150 && mx - mn < 60)) { d[i + 3] = 0; haze++; }
    }
  }
  // 2) furos internos pequenos
  const seen = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k0 = y * W + x;
      if (ext[k0] || seen[k0] || d[at(x, y) + 3] >= OPAQUE) continue;
      const comp = [k0];
      seen[k0] = 1;
      for (let c = 0; c < comp.length; c++) {
        const k = comp[c], cx = k % W, cy = (k - cx) / W;
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const nk = ny * W + nx;
          if (seen[nk] || ext[nk] || d[at(nx, ny) + 3] >= OPAQUE) continue;
          seen[nk] = 1; comp.push(nk);
        }
      }
      if (comp.length > MAX_HOLE) {
        // vão grande de verdade (arco, espaço entre postes): sem meio-termo —
        // o que é quase opaco vira sólido, o resto vira transparente (sem véu)
        for (const k of comp) {
          const cx = k % W, cy = (k - cx) / W, i = at(cx, cy);
          if (d[i + 3] === 0) continue;
          if (d[i + 3] >= 150) { d[i + 3] = 255; filled++; } else { d[i + 3] = 0; haze++; }
        }
        continue;
      }
      // preenche de fora para dentro com a média dos vizinhos já opacos
      let pending = comp.slice();
      for (let guard = 0; pending.length && guard < 40; guard++) {
        const next = [];
        const writes = [];
        for (const k of pending) {
          const cx = k % W, cy = (k - cx) / W;
          const i = at(cx, cy);
          if (d[i + 3] >= 90) { writes.push([i, d[i], d[i + 1], d[i + 2]]); continue; }
          let r = 0, g = 0, b = 0, n = 0;
          for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const j = at(nx, ny);
            if (d[j + 3] >= OPAQUE) { r += d[j]; g += d[j + 1]; b += d[j + 2]; n++; }
          }
          if (n) writes.push([i, r / n, g / n, b / n]); else next.push(k);
        }
        for (const [i, r, g, b] of writes) { d[i] = Math.round(r); d[i + 1] = Math.round(g); d[i + 2] = Math.round(b); d[i + 3] = 255; filled++; }
        if (next.length === pending.length) break;
        pending = next;
      }
    }
  }
  return { haze, filled };
}

const byAtlas = {};
for (const id of RP.ids()) {
  const p = RP.get(id);
  if (SKIP_CATEGORIES.has(p.category)) continue;
  if (only.length && !only.includes(p.atlas)) continue;
  (byAtlas[p.atlas] = byAtlas[p.atlas] || []).push([id, p]);
}
for (const [atlas, pieces] of Object.entries(byAtlas)) {
  const file = path.join(ROOT, RP.ATLASES[atlas].image);
  const img = PNG.sync.read(fs.readFileSync(file));
  let haze = 0, filled = 0, touched = 0;
  for (const [, p] of pieces) {
    const r = cleanPiece(img, p);
    haze += r.haze; filled += r.filled;
    if (r.haze + r.filled) touched++;
  }
  if (!dry) fs.writeFileSync(file, PNG.sync.write(img));
  console.log(`${atlas}: ${touched}/${pieces.length} peças, névoa removida ${haze} px, furos fechados ${filled} px${dry ? " (dry)" : ""}`);
}
