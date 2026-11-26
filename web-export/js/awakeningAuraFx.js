/**
 * Auras do Despertar (Oitavo Sentido) — efeito procedural em camadas.
 *
 * Cada nível ACUMULA as camadas dos anteriores (5 = tudo):
 *   1 Chama Dourada      — brilho no chão, halo no corpo e brasas subindo
 *   2 Fagulhas Estelares — estrelas cintilantes orbitando a cintura
 *   3 Anel Rotativo      — anel duplo de runas girando nos pés (metade atrás / metade na frente)
 *   4 Asas de Luz        — par de asas de luz batendo devagar atrás do corpo
 *   5 Estrela Radiante   — estrela de 8 pontas girando atrás + coluna de luz
 *
 * Passes: "back" (antes do sprite do personagem) e "front" (depois).
 * Custo: formas pesadas (asas, estrela, brilhos) são pré-renderizadas UMA vez
 * em canvas offscreen e só reposicionadas por frame; partículas são quadrados
 * de 2–3 px (estilo pixel art). Qualidade "low" corta partículas pela metade.
 *
 * UMD: window.AwakeningAuraFx / module.exports (preview offline com node-canvas).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.AwakeningAuraFx = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const PALETTES = {
    1: { core: [255, 196, 64], hi: [255, 243, 196], accent: [255, 140, 30], spark: [255, 214, 110] },
    2: { core: [255, 214, 100], hi: [255, 255, 255], accent: [120, 230, 255], spark: [190, 245, 255] },
    3: { core: [255, 190, 60], hi: [255, 246, 214], accent: [255, 120, 30], spark: [255, 225, 150] },
    4: { core: [255, 214, 120], hi: [255, 250, 225], accent: [255, 170, 60], spark: [225, 245, 255] },
    5: { core: [255, 226, 140], hi: [255, 255, 245], accent: [255, 180, 60], spark: [255, 240, 180] }
  };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

  let canvasFactory = null; // (w, h) => canvas
  function makeCanvas(w, h) {
    if (canvasFactory) return canvasFactory(w, h);
    if (typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      return c;
    }
    return null;
  }
  const cache = new Map();
  function cached(key, w, h, paint) {
    if (cache.has(key)) return cache.get(key);
    const c = makeCanvas(w, h);
    if (!c) return null;
    paint(c.getContext("2d"), w, h);
    cache.set(key, c);
    return c;
  }

  // ---------- sprites pré-renderizados ----------
  function glowSprite(lv, kind) {
    const P = PALETTES[lv];
    return cached(`glow:${lv}:${kind}`, 128, 128, (g) => {
      const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      if (kind === "hot") {
        grad.addColorStop(0, rgba(P.hi, 0.95));
        grad.addColorStop(0.25, rgba(P.core, 0.7));
        grad.addColorStop(0.6, rgba(P.accent, 0.22));
      } else {
        grad.addColorStop(0, rgba(P.core, 0.75));
        grad.addColorStop(0.5, rgba(P.core, 0.28));
      }
      grad.addColorStop(1, rgba(P.core, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    });
  }

  /** Asa direita (a esquerda é espelhada). Origem = ombro em (8, 96). */
  function wingSprite(lv) {
    const P = PALETTES[lv];
    return cached(`wing:${lv}`, 150, 128, (g) => {
      const ox = 8, oy = 96;
      // 6 penas longas em leque + camada de penas curtas
      const feathers = [
        { a: -1.28, len: 112, w: 15 }, { a: -1.02, len: 118, w: 16 }, { a: -0.76, len: 112, w: 16 },
        { a: -0.52, len: 100, w: 15 }, { a: -0.3, len: 84, w: 14 }, { a: -0.1, len: 64, w: 12 }
      ];
      const drawFeather = (f, scale, alpha) => {
        const len = f.len * scale;
        const tipX = ox + Math.cos(f.a) * len;
        const tipY = oy + Math.sin(f.a) * len;
        const nx = -Math.sin(f.a), ny = Math.cos(f.a);
        const w = f.w * scale;
        const grad = g.createLinearGradient(ox, oy, tipX, tipY);
        grad.addColorStop(0, rgba(P.core, alpha * 0.95));
        grad.addColorStop(0.55, rgba(P.hi, alpha * 0.8));
        grad.addColorStop(1, rgba(P.accent, alpha * 0.15));
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(ox, oy);
        g.quadraticCurveTo(ox + Math.cos(f.a) * len * 0.5 + nx * w, oy + Math.sin(f.a) * len * 0.5 + ny * w, tipX, tipY);
        g.quadraticCurveTo(ox + Math.cos(f.a) * len * 0.5 - nx * w * 0.35, oy + Math.sin(f.a) * len * 0.5 - ny * w * 0.35, ox, oy);
        g.fill();
        // haste da pena
        g.strokeStyle = rgba(P.hi, alpha * 0.55);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(ox, oy);
        g.lineTo(ox + Math.cos(f.a) * len * 0.92, oy + Math.sin(f.a) * len * 0.92);
        g.stroke();
      };
      for (const f of feathers) drawFeather(f, 1, 0.75);
      for (const f of feathers) drawFeather({ a: f.a + 0.08, len: f.len, w: f.w * 0.8 }, 0.62, 0.9);
      // brilho no ombro
      const sh = g.createRadialGradient(ox, oy, 1, ox, oy, 26);
      sh.addColorStop(0, rgba(P.hi, 0.9));
      sh.addColorStop(1, rgba(P.core, 0));
      g.fillStyle = sh;
      g.fillRect(ox - 26, oy - 26, 52, 52);
    });
  }

  function starSprite(lv) {
    const P = PALETTES[lv];
    return cached(`star:${lv}`, 192, 192, (g) => {
      const c = 96;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const len = i % 2 === 0 ? 92 : 58;
        const w = i % 2 === 0 ? 9 : 6;
        const tx = c + Math.cos(a) * len, ty = c + Math.sin(a) * len;
        const nx = -Math.sin(a) * w, ny = Math.cos(a) * w;
        const grad = g.createLinearGradient(c, c, tx, ty);
        grad.addColorStop(0, rgba(P.hi, 0.95));
        grad.addColorStop(0.4, rgba(P.core, 0.55));
        grad.addColorStop(1, rgba(P.accent, 0));
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(c + nx, c + ny);
        g.lineTo(tx, ty);
        g.lineTo(c - nx, c - ny);
        g.closePath();
        g.fill();
      }
      const core = g.createRadialGradient(c, c, 1, c, c, 34);
      core.addColorStop(0, rgba(P.hi, 0.95));
      core.addColorStop(1, rgba(P.core, 0));
      g.fillStyle = core;
      g.fillRect(c - 34, c - 34, 68, 68);
    });
  }

  function pillarSprite(lv) {
    const P = PALETTES[lv];
    return cached(`pillar:${lv}`, 64, 256, (g) => {
      const grad = g.createLinearGradient(0, 0, 64, 0);
      grad.addColorStop(0, rgba(P.core, 0));
      grad.addColorStop(0.5, rgba(P.hi, 0.55));
      grad.addColorStop(1, rgba(P.core, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 256);
      // some suavemente nas pontas
      g.globalCompositeOperation = "destination-in";
      const v = g.createLinearGradient(0, 0, 0, 256);
      v.addColorStop(0, "rgba(0,0,0,0)");
      v.addColorStop(0.45, "rgba(0,0,0,1)");
      v.addColorStop(0.9, "rgba(0,0,0,0.7)");
      v.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = v;
      g.fillRect(0, 0, 64, 256);
    });
  }

  // ---------- helpers ----------
  const frac = (x) => x - Math.floor(x);
  const hash = (i, s) => frac(Math.sin(i * 127.1 + s * 311.7) * 43758.5453);

  function twinkle(ctx, x, y, r, col, a) {
    ctx.fillStyle = rgba(col, a);
    const t = Math.max(1, Math.round(r * 0.34));
    ctx.fillRect(Math.round(x - r), Math.round(y - t / 2), Math.round(r * 2), t);
    ctx.fillRect(Math.round(x - t / 2), Math.round(y - r), t, Math.round(r * 2));
    ctx.fillStyle = rgba([255, 255, 255], Math.min(1, a * 1.1));
    ctx.fillRect(Math.round(x - 1), Math.round(y - 1), 2, 2);
  }

  /**
   * Desenha um pass da aura.
   * @param ctx      contexto 2D do mundo (já com a câmera aplicada)
   * @param pass     "back" | "front"
   * @param level    1..5
   * @param cx, cy   centro do corpo do personagem (px de mundo)
   * @param size     tamanho de desenho do sprite do personagem (88 no jogo)
   * @param t        tempo em segundos
   * @param opts     { quality: "low"|"medium"|"high" }
   */
  function draw(ctx, pass, level, cx, cy, size, t, opts = {}) {
    const lv = Math.max(1, Math.min(5, Math.floor(level || 0)));
    if (!lv) return false;
    const P = PALETTES[lv];
    const low = opts.quality === "low";
    const S = size / 88;
    const feetY = cy + size * 0.46;
    const back = pass === "back";
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.1);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    // ===== 1. Chama Dourada (base de todos os níveis) =====
    if (back) {
      const gGround = glowSprite(lv, "soft");
      if (gGround) {
        const gw = size * (1.15 + lv * 0.08) * (0.94 + pulse * 0.08);
        ctx.globalAlpha = 0.5 + 0.12 * pulse;
        ctx.drawImage(gGround, cx - gw / 2, feetY - gw * 0.17, gw, gw * 0.34);
      }
      const gBody = glowSprite(lv, "hot");
      if (gBody) {
        const bw = size * (0.74 + lv * 0.05);
        const bh = size * (1.05 + lv * 0.07);
        ctx.globalAlpha = 0.16 + 0.025 * lv + 0.06 * pulse;
        ctx.drawImage(gBody, cx - bw / 2, cy - bh * 0.56, bw, bh);
      }
      // Línguas de chama: glows alongados subindo e sumindo (ciclo contínuo)
      const flame = glowSprite(lv, "hot");
      if (flame) {
        const tongues = low ? 3 : 5;
        for (let i = 0; i < tongues; i++) {
          const ph = frac(t * (0.8 + hash(i, 11) * 0.4) + i / tongues);
          const fx = cx + (hash(i, 13) * 2 - 1) * size * 0.2 + Math.sin(t * 3 + i) * 2 * S;
          const fw = size * (0.3 + 0.06 * lv) * (1 - ph * 0.5);
          const fh = size * (0.62 + 0.06 * lv) * (0.7 + ph * 0.5);
          const fy = feetY - fh * 0.62 - ph * size * 0.42;
          ctx.globalAlpha = Math.sin(ph * Math.PI) * (0.34 + 0.03 * lv);
          ctx.drawImage(flame, fx - fw / 2, fy, fw, fh);
        }
      }
    }

    // ===== 5. Estrela Radiante (atrás de tudo) =====
    if (lv >= 5 && back) {
      const pil = pillarSprite(lv);
      if (pil) {
        ctx.globalAlpha = 0.14 + 0.1 * pulse;
        const pw = size * 0.62;
        ctx.drawImage(pil, cx - pw / 2, feetY - size * 2.4, pw, size * 2.5);
      }
      const st = starSprite(lv);
      if (st) {
        const ss = size * (1.35 + 0.06 * Math.sin(t * 2.3));
        ctx.save();
        ctx.translate(cx, cy - size * 0.08);
        ctx.rotate(t * 0.35);
        ctx.globalAlpha = 0.34 + 0.12 * pulse;
        ctx.drawImage(st, -ss / 2, -ss / 2, ss, ss);
        ctx.rotate(-t * 0.8 + Math.PI / 8);
        ctx.globalAlpha = 0.2;
        ctx.drawImage(st, -ss * 0.36, -ss * 0.36, ss * 0.72, ss * 0.72);
        ctx.restore();
      }
    }

    // ===== 4. Asas de Luz =====
    if (lv >= 4 && back) {
      const wing = wingSprite(lv);
      if (wing) {
        const flap = Math.sin(t * 2.2) * 0.13;
        const ws = S * 0.66;
        const shY = cy - size * 0.12;
        for (const side of [1, -1]) {
          ctx.save();
          ctx.translate(cx + side * size * 0.06, shY);
          ctx.scale(side * ws, ws);
          ctx.rotate(-flap);
          ctx.globalAlpha = 0.42 + 0.1 * pulse;
          ctx.drawImage(wing, -8, -96);
          ctx.restore();
        }
      }
    }

    // ===== 3. Anel Rotativo (metade de trás no back, metade da frente no front) =====
    if (lv >= 3) {
      const rx = size * 0.5, ry = size * 0.16;
      const a0 = back ? Math.PI : 0, a1 = back ? Math.PI * 2 : Math.PI;
      ctx.globalAlpha = back ? 0.55 : 0.75;
      ctx.lineWidth = Math.max(1.5, 2.2 * S);
      ctx.strokeStyle = rgba(P.core, 0.85);
      ctx.beginPath();
      ctx.ellipse(cx, feetY, rx, ry, 0, a0, a1);
      ctx.stroke();
      ctx.lineWidth = Math.max(1, 1.2 * S);
      ctx.strokeStyle = rgba(P.hi, 0.7);
      ctx.beginPath();
      ctx.ellipse(cx, feetY, rx * 0.78, ry * 0.78, 0, a0, a1);
      ctx.stroke();
      // runas girando: 12 marcas no anel externo, 8 no interno (sentido contrário)
      const runes = low ? 8 : 12;
      for (let i = 0; i < runes; i++) {
        const a = t * 0.9 + (i / runes) * Math.PI * 2;
        const s = Math.sin(a);
        if ((s < 0) !== back) continue;
        const x = cx + Math.cos(a) * rx, y = feetY + s * ry;
        ctx.fillStyle = rgba(i % 3 === 0 ? P.hi : P.accent, 0.95);
        const r = i % 3 === 0 ? 3 : 2;
        ctx.fillRect(Math.round(x - r / 2), Math.round(y - r / 2), r, r);
      }
      for (let i = 0; i < 8; i++) {
        const a = -t * 1.4 + (i / 8) * Math.PI * 2;
        const s = Math.sin(a);
        if ((s < 0) !== back) continue;
        ctx.fillStyle = rgba(P.hi, 0.8);
        ctx.fillRect(Math.round(cx + Math.cos(a) * rx * 0.78 - 1), Math.round(feetY + s * ry * 0.78 - 1), 2, 2);
      }
    }

    // ===== 2. Fagulhas Estelares (órbita na cintura, profundidade por seno) =====
    if (lv >= 2) {
      const n = (low ? 2 : 3) + lv;
      const rx = size * 0.44, ry = size * 0.13;
      for (let i = 0; i < n; i++) {
        const a = t * (1.5 + (i % 2) * 0.35) + (i / n) * Math.PI * 2;
        const s = Math.sin(a);
        if ((s < 0) !== back) continue;
        const yy = cy - size * (0.02 + 0.22 * hash(i, 3)) + s * ry;
        const tw = 0.55 + 0.45 * Math.sin(t * 7 + i * 1.7);
        twinkle(ctx, cx + Math.cos(a) * rx, yy, (2.5 + tw * 2.2) * S * (back ? 0.85 : 1), P.spark, (back ? 0.55 : 0.9) * tw);
      }
    }

    // ===== 1b. Brasas subindo (metade atrás / metade na frente) =====
    {
      const n = Math.round((6 + lv * 3) * (low ? 0.5 : 1));
      for (let i = 0; i < n; i++) {
        if ((i % 2 === 0) !== back) continue;
        const speed = 0.45 + hash(i, 1) * 0.35;
        const ph = frac(t * speed + hash(i, 2));
        const spread = size * (0.28 + lv * 0.03);
        const x = cx + (hash(i, 5) * 2 - 1) * spread + Math.sin(t * 2 + i) * 3 * S;
        const y = feetY - ph * size * (0.95 + lv * 0.08);
        const a = Math.sin(ph * Math.PI) * (back ? 0.6 : 0.85);
        const r = hash(i, 7) > 0.7 ? 3 : 2;
        ctx.fillStyle = rgba(ph < 0.5 ? P.hi : P.core, a);
        ctx.fillRect(Math.round(x), Math.round(y), r, r);
      }
    }

    // Brilho frontal bem leve (dá "volume" sem cobrir o sprite)
    if (!back && lv >= 2) {
      const gf = glowSprite(lv, "soft");
      if (gf) {
        const fw = size * 0.9;
        ctx.globalAlpha = 0.06 + 0.02 * lv + 0.04 * pulse;
        ctx.drawImage(gf, cx - fw / 2, feetY - fw * 0.22, fw, fw * 0.3);
      }
    }

    ctx.restore();
    return true;
  }

  return {
    draw,
    PALETTES,
    setCanvasFactory(fn) { canvasFactory = fn; cache.clear(); },
    clearCache() { cache.clear(); }
  };
}));
