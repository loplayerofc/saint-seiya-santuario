/**
 * Auras de buff (assets/fx/buff_auras.png).
 *
 * Atlas 768×1600: 10 efeitos em 2 colunas × 5 linhas. Cada efeito ocupa
 * 4 quadros de 96 px de largura: um anel (96×192) e, logo abaixo, as
 * partículas (96×128).
 *
 *   0 Fênix (fogo)      1 Pégaso (meteoros)   2 Dragão (dragão verde)
 *   3 Cisne (gelo)      4 Andrômeda (correntes)
 *   5 halo dourado      6 relâmpago dourado   7 runas violeta
 *   8 chama vermelha    9 cristais azul/ouro
 *
 * O anel fica ATRÁS do cavaleiro (com o arco de baixo na frente das
 * pernas, para parecer que o envolve) e as partículas por cima. Só desenho:
 * nenhum número do jogo passa por aqui.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BuffAuraFx = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const CW = 96;
  const RING_H = 192;
  const PART_H = 128;
  const EFFECT_H = RING_H + PART_H;

  const EFFECTS = {
    phoenix: 0,
    pegasus: 1,
    dragon: 2,
    cygnus: 3,
    andromeda: 4,
    gold_halo: 5,
    lightning: 6,
    runes: 7,
    flame: 8,
    crystal: 9
  };

  /** Recorte (sx, sy) do quadro `frame` do efeito `idx`; part=true → partículas. */
  function cell(idx, frame, part) {
    const i = Math.max(0, Math.min(9, Math.floor(idx)));
    const f = ((Math.floor(frame) % 4) + 4) % 4;
    return {
      sx: (i % 2) * 4 * CW + f * CW,
      sy: Math.floor(i / 2) * EFFECT_H + (part ? RING_H : 0),
      sw: CW,
      sh: part ? PART_H : RING_H
    };
  }

  /**
   * Entrada/saída do buff: cresce em 0,25 s, pisca nos últimos 5 s e some em
   * 0,5 s depois que acaba. Retorna { alpha, scale }.
   */
  function envelope(elapsedSec, remainingSec, fadeSec) {
    const t = Math.max(0, Number(elapsedSec) || 0);
    if (fadeSec > 0) {
      const k = Math.max(0, Math.min(1, fadeSec / 0.5));
      return { alpha: k, scale: 0.9 + 0.1 * k };
    }
    let alpha = 1;
    let scale = 1;
    if (t < 0.25) {
      const k = t / 0.25;
      scale = 0.55 + 0.45 * k;
      alpha = 0.3 + 0.7 * k;
    }
    if (remainingSec > 0 && remainingSec <= 5) alpha *= 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 6));
    return { alpha, scale };
  }

  /**
   * Desenha uma passada ("back" ou "front") do efeito.
   * opts: { cx, feetY, size (lado do sprite, 88), t (s), alpha, scale, particles }
   */
  function draw(ctx, img, pass, effect, opts) {
    if (!ctx || !img) return false;
    const idx = typeof effect === "number" ? effect : EFFECTS[effect];
    if (idx == null) return false;
    const o = opts || {};
    const size = Number(o.size) || 88;
    const t = Number(o.t) || 0;
    const alpha = Math.max(0, Math.min(1, o.alpha == null ? 1 : o.alpha));
    if (alpha <= 0.01) return true;
    const sc = (Number(o.scale) || 1) * (1 + 0.025 * Math.sin(t * 3.2));
    const cx = Math.round(o.cx);
    // Anel: ~1,5× a altura do sprite, centrado no tronco
    const rh = size * 1.55 * sc;
    const rw = rh * (CW / RING_H);
    const rcy = o.feetY - size * 0.44;
    const rx = Math.round(cx - rw / 2);
    const ry = Math.round(rcy - rh / 2);
    const ring = cell(idx, t * 8, false);

    ctx.save();
    if (pass === "back") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.86 * alpha;
      ctx.drawImage(img, ring.sx, ring.sy, ring.sw, ring.sh, rx, ry, Math.round(rw), Math.round(rh));
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.28 * alpha;
      ctx.drawImage(img, ring.sx, ring.sy, ring.sw, ring.sh, rx, ry, Math.round(rw), Math.round(rh));
    } else {
      // arco de baixo na frente das pernas
      ctx.beginPath();
      ctx.rect(rx - 4, o.feetY - size * 0.2, Math.round(rw) + 8, Math.round(rh));
      ctx.clip();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.62 * alpha;
      ctx.drawImage(img, ring.sx, ring.sy, ring.sw, ring.sh, rx, ry, Math.round(rw), Math.round(rh));
      ctx.restore();
      ctx.save();
      if (o.particles !== false) {
        const part = cell(idx, t * 6 + 2, true);
        const ph = size * 1.05 * sc;
        const pw = ph * (CW / PART_H);
        const drift = ((t * 0.6) % 1) * 4; // sobe devagar
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.78 * alpha;
        ctx.drawImage(img, part.sx, part.sy, part.sw, part.sh,
          Math.round(cx - pw / 2), Math.round(rcy - ph / 2 - drift), Math.round(pw), Math.round(ph));
      }
    }
    ctx.restore();
    return true;
  }

  return { CW, RING_H, PART_H, EFFECT_H, EFFECTS, cell, envelope, draw };
}));
