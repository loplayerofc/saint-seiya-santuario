#!/usr/bin/env node
/**
 * Processa os spritesheets enviados para a Árvore de Talentos:
 * - image-1.png: Kit visual da interface (molduras de nós, conector grego, brasões e painel de pedra/ouro)
 * - image-2.png: Ícones 3x5 de Ikki de Fênix (phoenix)
 * - image-3.png: Ícones 3x5 de Shun de Andrômeda (andromeda)
 * - image-4.png: Ícones 3x5 de Hyoga de Cisne (cygnus)
 * - image-5.png: Ícones 3x5 de Shiryu de Dragão (dragon)
 * - image-6.png: Ícones 3x5 de Seiya de Pégaso (pegasus)
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const SRC_DIR = process.env.TALENT_SRC_DIR || "/tmp/arena-coding-uploads";
const OUT_DIR = path.resolve(__dirname, "..", "web-export", "assets", "ui", "talents");

fs.mkdirSync(OUT_DIR, { recursive: true });

function loadRgba(filePath) {
  const info = execFileSync("identify", ["-format", "%w %h", filePath], { encoding: "utf8" }).trim().split(/\s+/);
  const w = Number(info[0]);
  const h = Number(info[1]);
  const buf = execFileSync("convert", [filePath, "-depth", "8", "rgba:-"], { maxBuffer: 128 * 1024 * 1024 });
  return { w, h, data: new Uint8Array(buf) };
}

function saveRgba(img, outPath, resizeTo = null) {
  const args = ["-size", `${img.w}x${img.h}`, "-depth", "8", "rgba:-"];
  if (resizeTo) {
    args.push("-filter", "Box", "-resize", `${resizeTo.w}x${resizeTo.h}!`);
  }
  args.push("-define", "png:compression-level=9", `PNG32:${outPath}`);
  execFileSync("convert", args, { input: Buffer.from(img.data), maxBuffer: 64 * 1024 * 1024 });
}

function cropImg(src, x0, y0, x1, y1) {
  const cx0 = Math.max(0, Math.floor(x0));
  const cy0 = Math.max(0, Math.floor(y0));
  const cx1 = Math.min(src.w, Math.ceil(x1));
  const cy1 = Math.min(src.h, Math.ceil(y1));
  const cw = Math.max(1, cx1 - cx0);
  const ch = Math.max(1, cy1 - cy0);
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcOff = ((cy0 + y) * src.w + cx0) * 4;
    const dstOff = y * cw * 4;
    out.set(src.data.subarray(srcOff, srcOff + cw * 4), dstOff);
  }
  return { w: cw, h: ch, data: out };
}

function isNeutralChecker(r, g, b, a, minLum = 188, maxSatDiff = 14) {
  if (a < 16) return true;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  // Warm golden glow (r > b + 14) must NOT be treated as checkerboard!
  if (r - b > 13 || b - r > 14 || g - r > 14) return false;
  return mn >= minLum && (mx - mn) <= maxSatDiff;
}

function floodRemoveCheckerboard(img, opts = {}) {
  const minLum = opts.minLum ?? 186;
  const maxSatDiff = opts.maxSatDiff ?? 14;
  const removeGridDarkBorder = opts.removeGridDarkBorder !== false;
  const { w, h, data } = img;
  const visited = new Uint8Array(w * h);
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  function canSeedOrWalk(x, y, fromEdge = false) {
    const i = (y * w + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (isNeutralChecker(r, g, b, a, minLum, maxSatDiff)) return true;
    // Allow walking across thin 1-3px neutral grid residue right on the outer border
    if (fromEdge && removeGridDarkBorder && (x < 4 || x >= w - 4 || y < 4 || y >= h - 4)) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if ((mx - mn) <= 18) return true;
    }
    return false;
  }

  function push(x, y) {
    const idx = y * w + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    qx[tail] = x;
    qy[tail] = y;
    tail++;
  }

  for (let x = 0; x < w; x++) {
    if (canSeedOrWalk(x, 0, true)) push(x, 0);
    if (canSeedOrWalk(x, h - 1, true)) push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    if (canSeedOrWalk(0, y, true)) push(0, y);
    if (canSeedOrWalk(w - 1, y, true)) push(w - 1, y);
  }

  while (head < tail) {
    const x = qx[head];
    const y = qy[head];
    head++;
    const i = (y * w + x) * 4;
    data[i + 3] = 0;
    if (x > 0 && canSeedOrWalk(x - 1, y, false)) push(x - 1, y);
    if (x + 1 < w && canSeedOrWalk(x + 1, y, false)) push(x + 1, y);
    if (y > 0 && canSeedOrWalk(x, y - 1, false)) push(x, y - 1);
    if (y + 1 < h && canSeedOrWalk(x, y + 1, false)) push(x, y + 1);
  }

  // Pocket removal: clear enclosed checkerboard pockets (regions >= 36px with alternating light & gray neutral squares)
  if (opts.clearPockets !== false) {
    const pocketMin = opts.pocketMinLum ?? Math.max(138, minLum);
    const seen = new Uint8Array(w * h);
    const comp = [];
    for (let sy = 1; sy < h - 1; sy++) {
      for (let sx = 1; sx < w - 1; sx++) {
        const sidx = sy * w + sx;
        if (seen[sidx] || visited[sidx]) continue;
        const si = sidx * 4;
        if (!isNeutralChecker(data[si], data[si + 1], data[si + 2], data[si + 3], pocketMin, 10)) continue;
        comp.length = 0;
        let chHead = 0;
        seen[sidx] = 1;
        comp.push(sidx);
        let minSeenLum = 255;
        let maxSeenLum = 0;
        while (chHead < comp.length) {
          const cur = comp[chHead++];
          const cx = cur % w;
          const cy = (cur / w) | 0;
          const ci = cur * 4;
          const lum = (data[ci] + data[ci + 1] + data[ci + 2]) / 3;
          if (lum < minSeenLum) minSeenLum = lum;
          if (lum > maxSeenLum) maxSeenLum = lum;
          const nbs = [cur - 1, cur + 1, cur - w, cur + w];
          for (const nb of nbs) {
            const nx = nb % w;
            const ny = (nb / w) | 0;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
            if (Math.abs(nx - cx) + Math.abs(ny - cy) !== 1) continue;
            if (seen[nb] || visited[nb]) continue;
            const ni = nb * 4;
            if (isNeutralChecker(data[ni], data[ni + 1], data[ni + 2], data[ni + 3], pocketMin, 10)) {
              seen[nb] = 1;
              comp.push(nb);
            }
          }
        }
        // Remove enclosed pockets that show distinct checkerboard contrast (light vs gray)
        if ((maxSeenLum - minSeenLum) >= 24 && maxSeenLum >= 195 && comp.length >= 42) {
          for (const cidx of comp) data[cidx * 4 + 3] = 0;
        }
      }
    }
  }

  // Soft defringe 1px neutral halo next to transparent pixels
  const alphaCopy = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) alphaCopy[p] = data[p * 4 + 3];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (alphaCopy[p] === 0) continue;
      if (alphaCopy[p - 1] === 0 || alphaCopy[p + 1] === 0 || alphaCopy[p - w] === 0 || alphaCopy[p + w] === 0) {
        const i = p * 4;
        if (isNeutralChecker(data[i], data[i + 1], data[i + 2], data[i + 3], Math.max(115, minLum - 8), 16)) {
          data[i + 3] = Math.round(data[i + 3] * 0.18);
        }
      }
    }
  }

  // Remove tiny isolated neutral speckles (<= 16px) left over from noisy checkerboard compression
  {
    const seenS = new Uint8Array(w * h);
    const compS = [];
    for (let sy = 0; sy < h; sy++) {
      for (let sx = 0; sx < w; sx++) {
        const sidx = sy * w + sx;
        if (seenS[sidx] || data[sidx * 4 + 3] === 0) continue;
        compS.length = 0;
        let hd = 0;
        seenS[sidx] = 1;
        compS.push(sidx);
        let allNeutral = true;
        while (hd < compS.length && compS.length <= 24) {
          const cur = compS[hd++];
          const cx = cur % w, cy = (cur / w) | 0;
          const ci = cur * 4;
          const mx = Math.max(data[ci], data[ci + 1], data[ci + 2]);
          const mn = Math.min(data[ci], data[ci + 1], data[ci + 2]);
          if (mx - mn > 22) allNeutral = false;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dy) continue;
              const nx = cx + dx, ny = cy + dy;
              if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
              const nb = ny * w + nx;
              if (!seenS[nb] && data[nb * 4 + 3] > 0) {
                seenS[nb] = 1;
                compS.push(nb);
              }
            }
          }
        }
        if (compS.length <= 16 && allNeutral) {
          for (const cidx of compS) data[cidx * 4 + 3] = 0;
        }
      }
    }
  }
  return img;
}

function floodRemoveDarkBg(img, thresh = 28) {
  const { w, h, data } = img;
  const visited = new Uint8Array(w * h);
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  let head = 0, tail = 0;

  function isBg(x, y) {
    const i = (y * w + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (a < 16) return true;
    return r <= thresh && g <= thresh && b <= thresh;
  }

  function push(x, y) {
    const idx = y * w + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    qx[tail] = x;
    qy[tail] = y;
    tail++;
  }

  for (let x = 0; x < w; x++) {
    if (isBg(x, 0)) push(x, 0);
    if (isBg(x, h - 1)) push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    if (isBg(0, y)) push(0, y);
    if (isBg(w - 1, y)) push(w - 1, y);
  }

  while (head < tail) {
    const x = qx[head], y = qy[head];
    head++;
    data[(y * w + x) * 4 + 3] = 0;
    if (x > 0 && isBg(x - 1, y)) push(x - 1, y);
    if (x + 1 < w && isBg(x + 1, y)) push(x + 1, y);
    if (y > 0 && isBg(x, y - 1)) push(x, y - 1);
    if (y + 1 < h && isBg(x, y + 1)) push(x, y + 1);
  }
  return img;
}

function getTightBBox(img, alphaMin = 20) {
  let minX = img.w, minY = img.h, maxX = -1, maxY = -1;
  for (let y = 0; y < img.h; y++) {
    for (let x = 0; x < img.w; x++) {
      if (img.data[(y * img.w + x) * 4 + 3] >= alphaMin) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  return { minX, minY, maxX: maxX + 1, maxY: maxY + 1 };
}

function fitCellToSquare(cellImg, targetSize = 128, pad = 4) {
  const bbox = getTightBBox(cellImg, 24);
  if (!bbox) return { w: targetSize, h: targetSize, data: new Uint8Array(targetSize * targetSize * 4) };
  const tight = cropImg(cellImg, bbox.minX, bbox.minY, bbox.maxX, bbox.maxY);
  const avail = targetSize - pad * 2;
  const scale = Math.min(avail / tight.w, avail / tight.h);
  const nw = Math.max(1, Math.round(tight.w * scale));
  const nh = Math.max(1, Math.round(tight.h * scale));

  // Resize tight via ImageMagick Lanczos/Mitchell for clean pixel preservation
  const resizedBuf = execFileSync(
    "convert",
    ["-size", `${tight.w}x${tight.h}`, "-depth", "8", "rgba:-", "-filter", "Box", "-resize", `${nw}x${nh}!`, "-depth", "8", "rgba:-"],
    { input: Buffer.from(tight.data), maxBuffer: 32 * 1024 * 1024 }
  );
  const out = new Uint8Array(targetSize * targetSize * 4);
  const ox = Math.floor((targetSize - nw) / 2);
  const oy = Math.floor((targetSize - nh) / 2);
  for (let y = 0; y < nh; y++) {
    const srcOff = y * nw * 4;
    const dstOff = ((oy + y) * targetSize + ox) * 4;
    out.set(resizedBuf.subarray(srcOff, srcOff + nw * 4), dstOff);
  }
  return { w: targetSize, h: targetSize, data: out };
}

function buildSaintSheet({ file, outName, rowRanges, colRanges, mode, cellSize = 128 }) {
  const srcPath = path.join(SRC_DIR, file);
  if (!fs.existsSync(srcPath)) {
    console.warn(`[skip] ${srcPath} não encontrado.`);
    return;
  }
  const src = loadRgba(srcPath);
  const sheetW = cellSize * 5;
  const sheetH = cellSize * 3;
  const sheet = new Uint8Array(sheetW * sheetH * 4);

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 5; c++) {
      const [y0, y1] = rowRanges[r];
      const [x0, x1] = colRanges[c];
      let cell = cropImg(src, x0, y0, x1, y1);
      if (mode === "checker") {
        cell = floodRemoveCheckerboard(cell, { minLum: 118, pocketMinLum: 124, maxSatDiff: 15, clearPockets: true });
      } else if (mode === "dark") {
        cell = floodRemoveDarkBg(cell, 26);
      } else if (mode === "alpha_dark") {
        cell = floodRemoveDarkBg(cell, 45);
      }
      const fitted = fitCellToSquare(cell, cellSize, 4);
      for (let py = 0; py < cellSize; py++) {
        const sOff = py * cellSize * 4;
        const dOff = ((r * cellSize + py) * sheetW + c * cellSize) * 4;
        sheet.set(fitted.data.subarray(sOff, sOff + cellSize * 4), dOff);
      }
    }
  }

  const outPath = path.join(OUT_DIR, outName);
  saveRgba({ w: sheetW, h: sheetH, data: sheet }, outPath);
  console.log(`✓ Gerado ${outName} (${sheetW}x${sheetH})`);
}

function buildUiKit() {
  const srcPath = path.join(SRC_DIR, "image-1.png");
  if (!fs.existsSync(srcPath)) {
    console.warn(`[skip] ${srcPath} não encontrado.`);
    return;
  }
  const src = loadRgba(srcPath);

  const extractUi = (x0, y0, x1, y1, outFile, size = 128, pad = 4, clearPockets = false) => {
    let cell = cropImg(src, x0, y0, x1, y1);
    cell = floodRemoveCheckerboard(cell, { minLum: 188, maxSatDiff: 13, clearPockets });
    const sq = fitCellToSquare(cell, size, pad);
    saveRgba(sq, path.join(OUT_DIR, outFile));
    console.log(`✓ Gerado UI ${outFile} (${size}x${size})`);
  };

  // Molduras circulares dos nós (Row 1 de image-1.png)
  extractUi(6, 312, 236, 720, "node_locked.png", 128, 6, false);
  extractUi(246, 312, 496, 720, "node_available.png", 128, 6, false);
  extractUi(506, 312, 761, 720, "node_glow.png", 128, 4, false);
  extractUi(771, 312, 1019, 720, "node_unlocked.png", 128, 6, false);
  // Moldura laureada alada do Talento Final (Nível 5) — limpa linha de grade horizontal em y~306
  {
    let capCell = cropImg(src, 1782, 314, 2044, 722);
    capCell = floodRemoveCheckerboard(capCell, { minLum: 188, maxSatDiff: 13, clearPockets: false });
    const sq = fitCellToSquare(capCell, 160, 4);
    saveRgba(sq, path.join(OUT_DIR, "node_capstone.png"));
    console.log("✓ Gerado UI node_capstone.png (160x160)");
  }

  // Brasões de rank (Row 3 de image-1.png)
  extractUi(12, 1222, 235, 1492, "badge_rank_1.png", 72, 2, false);
  extractUi(248, 1222, 495, 1492, "badge_rank_2.png", 72, 2, false);
  {
    let bCap = cropImg(src, 1030, 1140, 1285, 1495);
    // apaga eventual linha fina de grade horizontal por volta de y = 1216-1140 = 76
    for (let y = 72; y <= 80; y++) {
      for (let x = 0; x < bCap.w; x++) {
        const i = (y * bCap.w + x) * 4;
        const r = bCap.data[i], g = bCap.data[i + 1], b = bCap.data[i + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) <= 14) {
          bCap.data[i] = 242; bCap.data[i + 1] = 242; bCap.data[i + 2] = 242;
        }
      }
    }
    bCap = floodRemoveCheckerboard(bCap, { minLum: 188, maxSatDiff: 13, clearPockets: false });
    saveRgba(fitCellToSquare(bCap, 96, 2), path.join(OUT_DIR, "badge_capstone.png"));
    saveRgba(fitCellToSquare(bCap, 64, 2), path.join(OUT_DIR, "icon_talents_hud.png"));
    console.log("✓ Gerado UI badge_capstone.png & icon_talents_hud.png");
  }

  // Barras verticais puras de conexão em Meandro Grego (apenas a haste vertical reta de cada conector)
  const extractConnectorBar = (x0, y0, x1, y1, outFile) => {
    let seg = cropImg(src, x0, y0, x1, y1);
    seg = floodRemoveCheckerboard(seg, { minLum: 188, maxSatDiff: 13, clearPockets: false });
    const bbox = getTightBBox(seg, 30);
    if (bbox) seg = cropImg(seg, bbox.minX, bbox.minY, bbox.maxX, bbox.maxY);
    saveRgba(seg, path.join(OUT_DIR, outFile), { w: 26, h: 96 });
    console.log(`✓ Gerado conector ${outFile} (26x96)`);
  };
  extractConnectorBar(1050, 488, 1118, 718, "conn_locked.png");
  extractConnectorBar(1293, 488, 1349, 718, "conn_unlocked.png");
  extractConnectorBar(1539, 488, 1595, 718, "conn_glow.png");

  // Textura de pedra escura rachada do Santuário (interior do painel inferior direito de image-1.png)
  const stoneTile = cropImg(src, 1560, 1170, 2040, 1650);
  saveRgba(stoneTile, path.join(OUT_DIR, "sanctuary_stone_bg.png"), { w: 256, h: 256 });
  console.log("✓ Gerado sanctuary_stone_bg.png (256x256)");
}

// 1. UI Kit
buildUiKit();

// 2. Seiya de Pégaso (image-6.png, 1619x971)
buildSaintSheet({
  file: "image-6.png",
  outName: "pegasus_icons.png",
  rowRanges: [[5, 319], [327, 643], [650, 966]],
  colRanges: [[5, 320], [328, 644], [651, 967], [975, 1290], [1298, 1614]],
  mode: "checker"
});

// 3. Shiryu de Dragão (image-5.png, 1619x971)
buildSaintSheet({
  file: "image-5.png",
  outName: "dragon_icons.png",
  rowRanges: [[4, 332], [339, 634], [641, 966]],
  colRanges: [[4, 296], [303, 604], [612, 918], [925, 1218], [1225, 1614]],
  mode: "checker"
});

// 4. Hyoga de Cisne (image-4.png, 2464x1632 — 3 linhas completas abaixo do topo parcial)
buildSaintSheet({
  file: "image-4.png",
  outName: "cygnus_icons.png",
  rowRanges: [[180, 598], [622, 1045], [1069, 1510]],
  colRanges: [[57, 500], [523, 965], [991, 1435], [1466, 1915], [1946, 2388]],
  mode: "dark"
});

// 5. Shun de Andrômeda (image-3.png, 2613x1568)
buildSaintSheet({
  file: "image-3.png",
  outName: "andromeda_icons.png",
  rowRanges: [[6, 518], [528, 1038], [1048, 1558]],
  colRanges: [[6, 518], [529, 1039], [1048, 1560], [1572, 2081], [2096, 2603]],
  mode: "alpha_dark"
});

// 6. Ikki de Fênix (image-2.png, 1619x971)
buildSaintSheet({
  file: "image-2.png",
  outName: "phoenix_icons.png",
  rowRanges: [[4, 318], [324, 624], [630, 966]],
  colRanges: [[4, 321], [327, 645], [651, 968], [975, 1292], [1298, 1615]],
  mode: "checker"
});
