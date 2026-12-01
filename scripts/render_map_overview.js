#!/usr/bin/env node
/**
 * Visão geral dos mapas (headless) — mesma ideia de `GameEngine.renderMapOverview`,
 * mas em Node: desenha terreno, pisos do remake, props e objetos dos atlas
 * direto nos PNGs, para revisão sem abrir o jogo.
 *
 * Uso:
 *   node scripts/render_map_overview.js                 # todos os mapas em /tmp/map_overview
 *   node scripts/render_map_overview.js asgard elysium  # só alguns
 *   node scripts/render_map_overview.js --out docs      # salva em docs/
 */
"use strict";
const path = require("path");
const fs = require("fs");
const MK = require("/home/user/saint-seiya-santuario/node_modules/pngjs");
const { PNG } = MK;

const ROOT = path.join(__dirname, "..");
const ASSETS = path.join(ROOT, "web-export", "assets");
const WorldMaps = require(path.join(ROOT, "web-export", "js", "maps.js"));
const RemakePieces = require(path.join(ROOT, "web-export", "js", "remakePieces.js"));
const { ATLASES } = RemakePieces;

const T = 64;
const sheets = {};
function sheetFor(file) {
  if (!sheets[file]) sheets[file] = PNG.sync.read(fs.readFileSync(file));
  return sheets[file];
}
function atlasImg(name) { return sheetFor(path.join(ROOT, "web-export", ATLASES[name].image)); }
const terrainImg = () => sheetFor(path.join(ASSETS, "remake", "mapa", "terreno.png"));
const biomeImg = () => sheetFor(path.join(ASSETS, "remake", "mapa", "biomas.png"));
const propsImg = () => sheetFor(path.join(ASSETS, "tiles", "props_atlas_64.png"));

function drawCell(out, img, sx, sy, sw, sh, dx, dy, dw, dh, rot, flip) {
  const S = out.scale;
  dw = Math.round(dw * S); dh = Math.round(dh * S);
  dx = Math.round(dx * S); dy = Math.round(dy * S);
  const tmp = { w: sw, h: sh, data: new Uint8Array(sw * sh * 4) };
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const si = ((sy + y) * img.width + (sx + x)) * 4;
      const di = (y * sw + x) * 4;
      for (let k = 0; k < 4; k++) tmp.data[di + k] = img.data[si + k];
    }
  }
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      // coordenada de origem (com flip horizontal em torno do centro)
      let u = Math.floor((x / dw) * sw), v = Math.floor((y / dh) * sh);
      if (flip) u = sw - 1 - u;
      let uu = u, vv = v;
      for (let r = 0; r < (rot || 0) / 90; r++) { const t = uu; uu = vv; vv = sw - 1 - t; }
      if (uu < 0 || vv < 0 || uu >= sw || vv >= sh) continue;
      const si = (vv * sw + uu) * 4;
      const a = tmp.data[si + 3] / 255;
      if (a <= 0) continue;
      const di = ((dy + y) * out.width + (dx + x)) * 4;
      for (let c = 0; c < 3; c++) out.data[di + c] = Math.round(tmp.data[si + c] * a + out.data[di + c] * (1 - a));
      out.data[di + 3] = 255;
    }
  }
}

function drawGid(out, gid, tx, ty) {
  const px = tx * T, py = ty * T;
  if (gid >= 1100 && gid < 1200) {
    const idx = gid - 1100;
    const img = biomeImg();
    const ox = (idx % 8) * T, oy = Math.floor(idx / 8) * T;
    drawCell(out, img, ox, oy, T, 36, px, py + T - 36, T, 36, 0, false);
    return;
  }
  if (gid >= 300 && gid < 1000) {
    const idx = gid - 300;
    const img = propsImg();
    if ((Math.floor(idx / 8) + 1) * T > img.height) return;
    drawCell(out, img, (idx % 8) * T, Math.floor(idx / 8) * T, T, T, px, py, T, T, 0, false);
    return;
  }
  if (gid >= 200 && gid < 300) {
    const idx = gid - 200;
    const img = terrainImg();
    if ((Math.floor(idx / 8) + 1) * T > img.height) return;
    drawCell(out, img, (idx % 8) * T, Math.floor(idx / 8) * T, T, T, px, py, T, T, 0, false);
    return;
  }
  if (gid >= 100 && gid < 200) {
    const idx = gid - 100;
    const img = biomeImg();
    if ((Math.floor(idx / 8) + 1) * T > img.height) return;
    drawCell(out, img, (idx % 8) * T, Math.floor(idx / 8) * T, T, T, px, py, T, T, 0, false);
    return;
  }
}

function renderMap(id, pxPorTile) {
  const map = WorldMaps.getMap(id);
  const W = map.width, HH = map.height;
  const out = new PNG({ width: W * T, height: HH * T });
  out.scale = 1;
  for (let y = 0; y < HH; y++) {
    for (let x = 0; x < W; x++) {
      drawGid(out, map.ground[y][x], x, y);
      const dec = map.groundDecor && map.groundDecor[y][x];
      if (dec >= 0) drawGid(out, dec, x, y);
    }
  }
  // pisos do remake
  for (let y = 0; y < HH; y++) {
    for (let x = 0; x < W; x++) {
      const f = map.remake.floor[y][x];
      if (!f) continue;
      const p = RemakePieces.get(f.id);
      const img = atlasImg(p.atlas);
      drawCell(out, img, p.x, p.y, p.w, p.h, x * T, y * T + (T - p.h), p.w, p.h, f.rot || 0, false);
    }
  }
  // estruturas/props (autotile pode usar 1100+)
  for (let y = 0; y < HH; y++) {
    for (let x = 0; x < W; x++) {
      const st = map.structures[y][x];
      if (st >= 0) drawGid(out, st, x, y);
    }
  }
  // objetos do remake ordenados pelo pé
  const objs = map.remake.objects.slice().sort((a, b) => a.y - b.y);
  for (const o of objs) {
    const p = RemakePieces.get(o.id);
    if (!p) continue;
    const img = atlasImg(p.atlas);
    const w = o.bbox.w, h = o.bbox.h;
    drawCell(out, img, p.x, p.y, p.w, p.h, o.bbox.x, o.bbox.y, w, h, 0, o.flip);
    if (o.layer === "ground") continue;
  }
  // props por cima dos objetos? não: props de 1 tile ficam atrás conforme y — ordem simples:
  for (let y = 0; y < HH; y++) {
    for (let x = 0; x < W; x++) {
      const pr = map.props[y][x];
      if (pr >= 0) drawGid(out, pr, x, y);
    }
  }
  // miniatura (pxPorTile)
  const S = pxPorTile / T;
  const small = new PNG({ width: Math.round(out.width * S), height: Math.round(out.height * S) });
  small.scale = S;
  // re-render simples: nearest neighbor
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const sx = Math.min(out.width - 1, Math.floor(x / S)), sy = Math.min(out.height - 1, Math.floor(y / S));
      const si = (sy * out.width + sx) * 4, di = (y * small.width + x) * 4;
      for (let c = 0; c < 4; c++) small.data[di + c] = out.data[si + c];
    }
  }
  return small;
}

function main() {
  const args = process.argv.slice(2);
  let outDir = "/tmp/map_overview";
  const ids = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out") outDir = args[++i];
    else ids.push(args[i]);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const all = Object.keys(WorldMaps.MAPS);
  const list = ids.length ? ids : all;
  for (const id of list) {
    if (!WorldMaps.MAPS[id]) { console.error("mapa não encontrado:", id); continue; }
    const png = renderMap(id, 24);
    const file = path.join(outDir, `${id}.png`);
    fs.writeFileSync(file, PNG.sync.write(png));
    const v = WorldMaps.MAPS[id].validation;
    console.log(`${id}: ${WorldMaps.MAPS[id].width}x${WorldMaps.MAPS[id].height} -> ${file} (ok=${v.ok}${v.errors.length ? ", erros: " + v.errors.join(" | ") : ""})`);
  }
}
main();
