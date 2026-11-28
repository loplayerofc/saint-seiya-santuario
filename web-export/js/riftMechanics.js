/**
 * RiftMechanics — ataques telegrafados da Torre do Abismo.
 *
 * Área VERMELHA = onde o golpe vai cair (preenche até explodir).
 * Área VERDE    = lugar seguro (no "varre arena" e na "marca da morte").
 *
 * Formas: circle {x,y,r} · ring {x,y,r0,r1} · line {x1,y1,x2,y2,w}
 *         cone {x,y,ang,arc,r} · wipe {x,y,R,safe[]} (arena toda menos os
 *         círculos verdes) · mark {follow,r,safe[]} (segue o jogador; só não
 *         machuca quem estiver dentro de um círculo verde ao explodir).
 *
 * cast(abilityId, ctx) devolve { telegraphs, move, summon, castSec } sem
 * mexer em nada do jogo; quem aplica é js/riftRuntime.js. Geometria pura,
 * testada em tests/riftMechanics.test.js.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RiftMechanics = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const TAU = Math.PI * 2;
  const PLAYER_R = 12;
  let seq = 0;

  const num = (v, d = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };

  function make(spec, ctx) {
    const fast = Math.max(0, Math.min(0.6, num(ctx && ctx.fast)));
    seq += 1;
    return Object.assign({ id: seq, elapsed: 0, resolved: false, lockAt: 1 }, spec, {
      windup: Math.max(0.35, num(spec.windup, 1) * (1 - fast))
    });
  }

  // ---------- geometria ----------
  function inCircle(px, py, cx, cy, r, pr = 0) {
    return Math.hypot(px - cx, py - cy) <= r + pr;
  }
  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
    return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
  }
  function angleDiff(a, b) {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return Math.abs(d);
  }
  function inSafe(t, px, py) {
    return (t.safe || []).some((s) => inCircle(px, py, s.x, s.y, s.r, -PLAYER_R * 0.5));
  }

  /** O jogador (px,py) é atingido quando o telegrafado explode? */
  function hits(t, px, py, pr = PLAYER_R) {
    switch (t.shape) {
      case "circle": return inCircle(px, py, t.x, t.y, t.r, pr);
      case "ring": {
        const d = Math.hypot(px - t.x, py - t.y);
        return d + pr >= t.r0 && d - pr <= t.r1;
      }
      case "line": return distToSegment(px, py, t.x1, t.y1, t.x2, t.y2) <= t.w / 2 + pr;
      case "cone": {
        const d = Math.hypot(px - t.x, py - t.y);
        if (d > t.r + pr) return false;
        if (d < pr) return true;
        return angleDiff(Math.atan2(py - t.y, px - t.x), t.ang) <= t.arc / 2;
      }
      case "wipe": return inCircle(px, py, t.x, t.y, t.R + 40, 0) && !inSafe(t, px, py);
      case "mark": return !inSafe(t, px, py);
      default: return false;
    }
  }

  /**
   * Avança o tempo. Telegrafados que seguem o jogador ("follow") acompanham
   * a posição até lockAt (fração do tempo de preparo).
   * @returns {Array} os que explodiram neste passo
   */
  function update(list, dt, target) {
    const done = [];
    for (const t of list) {
      if (t.resolved) continue;
      t.elapsed += dt;
      if (t.follow && target && t.elapsed / t.windup < t.lockAt) {
        t.x = target.x;
        t.y = target.y;
      }
      if (t.elapsed >= t.windup) {
        t.resolved = true;
        done.push(t);
      }
    }
    return done;
  }

  // ---------- posições auxiliares ----------
  function randomPointInArena(ctx, minFrom, minDist, tries = 24) {
    const a = ctx.arena;
    const rand = ctx.rand || Math.random;
    let best = null;
    let bestD = -1;
    for (let i = 0; i < tries; i++) {
      const ang = rand() * TAU;
      const r = Math.sqrt(rand()) * a.R * 0.82;
      const x = a.x + Math.cos(ang) * r;
      const y = a.y + Math.sin(ang) * r;
      if (ctx.canStand && !ctx.canStand(x, y)) continue;
      const d = minFrom ? Math.min(...minFrom.map((p) => Math.hypot(p.x - x, p.y - y))) : Infinity;
      if (d >= minDist) return { x, y };
      if (d > bestD) { bestD = d; best = { x, y }; }
    }
    return best || { x: a.x, y: a.y };
  }

  function dirTo(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d, ang: Math.atan2(dy, dx), d };
  }

  // ---------- habilidades ----------
  // ctx: { self:{x,y}, target:{x,y}, arena:{x,y,R}, rand, fast, dmg:{...}, scale, safeCount, canStand }
  const ABILITIES = {
    // Elites e mini-chefes
    slam(ctx) {
      const s = num(ctx.scale, 1);
      return { castSec: 1.1, telegraphs: [make({ shape: "circle", x: ctx.self.x, y: ctx.self.y, r: 80 * s, windup: 1.1, dmgPct: num(ctx.dmg.slam, 0.22), label: "Impacto" }, ctx)] };
    },
    charge(ctx) {
      const s = num(ctx.scale, 1);
      const big = Boolean(ctx.isBoss);
      const len = big ? 460 : 260 * s;
      const w = big ? 90 : 50 * s;
      const dir = dirTo(ctx.self, ctx.target);
      const x2 = ctx.self.x + dir.x * len;
      const y2 = ctx.self.y + dir.y * len;
      const t = make({ shape: "line", x1: ctx.self.x, y1: ctx.self.y, x2, y2, w, windup: big ? 1.1 : 0.9, dmgPct: num(big ? ctx.dmg.big : ctx.dmg.charge, 0.2), label: "Investida" }, ctx);
      return { castSec: t.windup, telegraphs: [t], move: { x: x2 - dir.x * 30, y: y2 - dir.y * 30, at: "resolve" } };
    },
    volley(ctx) {
      const s = num(ctx.scale, 1);
      const dir = dirTo(ctx.self, ctx.target);
      return { castSec: 1.0, telegraphs: [make({ shape: "cone", x: ctx.self.x, y: ctx.self.y, ang: dir.ang, arc: Math.PI / 3, r: 220 * s, windup: 1.0, dmgPct: num(ctx.dmg.volley, 0.18), label: "Rajada" }, ctx)] };
    },
    bomb(ctx) {
      const s = num(ctx.scale, 1);
      return { castSec: 0.5, telegraphs: [make({ shape: "circle", x: ctx.target.x, y: ctx.target.y, r: 70 * s, windup: 1.3, dmgPct: num(ctx.dmg.bomb, 0.24), label: "Bomba Cósmica" }, ctx)] };
    },

    // Colosso do Abismo
    quake_rings(ctx) {
      const { x, y } = ctx.self;
      const d = num(ctx.dmg.small, 0.3);
      return {
        castSec: 1.4,
        telegraphs: [
          make({ shape: "circle", x, y, r: 95, windup: 1.2, dmgPct: d, label: "Terremoto" }, ctx),
          make({ shape: "ring", x, y, r0: 95, r1: 190, windup: 2.0, dmgPct: d }, ctx),
          make({ shape: "ring", x, y, r0: 190, r1: 300, windup: 2.8, dmgPct: d }, ctx)
        ]
      };
    },
    meteor_on_player(ctx) {
      return { castSec: 0.7, telegraphs: [make({ shape: "circle", x: ctx.target.x, y: ctx.target.y, r: 115, windup: 1.4, dmgPct: num(ctx.dmg.big, 0.5), label: "Meteoro" }, ctx)] };
    },
    arena_wipe(ctx) {
      const n = Math.max(1, Math.floor(num(ctx.safeCount, 2)));
      const safe = [];
      for (let i = 0; i < n; i++) {
        const p = randomPointInArena(ctx, [ctx.self].concat(safe), 150);
        safe.push({ x: p.x, y: p.y, r: 62 });
      }
      return { castSec: 3.2, telegraphs: [make({ shape: "wipe", x: ctx.arena.x, y: ctx.arena.y, R: ctx.arena.R, safe, windup: 3.2, dmgPct: num(ctx.dmg.wipe, 0.85), label: "Fúria do Abismo — vá para o VERDE!" }, ctx)] };
    },

    // Feiticeira do Eclipse
    meteor_rain(ctx) {
      const rand = ctx.rand || Math.random;
      const list = [make({ shape: "circle", x: ctx.target.x, y: ctx.target.y, r: 75, windup: 1.3, dmgPct: num(ctx.dmg.small, 0.3), label: "Chuva de Meteoros" }, ctx)];
      for (let i = 0; i < 6; i++) {
        const p = randomPointInArena(ctx, null, 0);
        list.push(make({ shape: "circle", x: p.x, y: p.y, r: 70, windup: 1.2 + rand() * 1.0, dmgPct: num(ctx.dmg.small, 0.3) }, ctx));
      }
      return { castSec: 1.2, telegraphs: list };
    },
    beam_cross(ctx) {
      const { x, y } = ctx.self;
      const L = 600;
      const w = 70;
      const d = num(ctx.dmg.small, 0.3);
      const beams = [];
      [[0, 1.1], [Math.PI / 4, 2.0]].forEach(([off, wu], k) => {
        for (let i = 0; i < 4; i++) {
          const a = off + i * Math.PI / 2;
          beams.push(make({ shape: "line", x1: x, y1: y, x2: x + Math.cos(a) * L, y2: y + Math.sin(a) * L, w, windup: wu, dmgPct: d, label: k === 0 && i === 0 ? "Raios do Eclipse" : undefined }, ctx));
        }
      });
      return { castSec: 2.0, telegraphs: beams };
    },
    donut(ctx) {
      const { x, y } = ctx.self;
      return { castSec: 1.8, telegraphs: [make({ shape: "ring", x, y, r0: 110, r1: 330, windup: 1.8, dmgPct: num(ctx.dmg.big, 0.5), safe: [{ x, y, r: 110 }], label: "Anel Lunar — chegue perto!" }, ctx)] };
    },
    eclipse(ctx) {
      const p = randomPointInArena(ctx, [ctx.target], 220);
      return { castSec: 3.0, telegraphs: [make({ shape: "wipe", x: ctx.arena.x, y: ctx.arena.y, R: ctx.arena.R, safe: [{ x: p.x, y: p.y, r: 70 }], windup: 3.0, dmgPct: num(ctx.dmg.wipe, 0.85), label: "ECLIPSE — corra para o VERDE!" }, ctx)] };
    },

    // Cavaleiro Espectral
    cross_slash(ctx) {
      const { x, y } = ctx.target;
      const L = 320;
      const d = num(ctx.dmg.small, 0.3);
      return {
        castSec: 0.8,
        telegraphs: [
          make({ shape: "line", x1: x - L, y1: y, x2: x + L, y2: y, w: 64, windup: 1.0, dmgPct: d, label: "Corte em Cruz" }, ctx),
          make({ shape: "line", x1: x, y1: y - L, x2: x, y2: y + L, w: 64, windup: 1.0, dmgPct: d }, ctx)
        ]
      };
    },
    blink_cone(ctx) {
      const dir = dirTo(ctx.self, ctx.target);
      // reaparece atrás do jogador (do lado oposto ao que estava)
      let bx = ctx.target.x + dir.x * 80;
      let by = ctx.target.y + dir.y * 80;
      if (ctx.canStand && !ctx.canStand(bx, by)) { bx = ctx.self.x; by = ctx.self.y; }
      const ang = Math.atan2(ctx.target.y - by, ctx.target.x - bx);
      return {
        castSec: 0.9,
        move: { x: bx, y: by, at: "start" },
        telegraphs: [make({ shape: "cone", x: bx, y: by, ang, arc: Math.PI * 0.55, r: 210, windup: 0.85, dmgPct: num(ctx.dmg.big, 0.5), label: "Lâmina Fantasma" }, ctx)]
      };
    },
    death_mark(ctx) {
      const p = randomPointInArena(ctx, [ctx.target], 160);
      return {
        castSec: 0.6,
        telegraphs: [make({ shape: "mark", follow: true, x: ctx.target.x, y: ctx.target.y, r: 85, lockAt: 0.85, safe: [{ x: p.x, y: p.y, r: 72 }], windup: 4.0, dmgPct: num(ctx.dmg.mark, 0.6), label: "Marca da Morte — entre no VERDE!" }, ctx)]
      };
    },
    summon_clones() {
      return { castSec: 1.0, telegraphs: [], summon: 4 };
    }
  };

  function cast(abilityId, ctx) {
    const fn = ABILITIES[abilityId];
    if (!fn) return { castSec: 0, telegraphs: [] };
    const c = Object.assign({ dmg: {}, scale: 1, rand: Math.random }, ctx || {});
    const res = fn(c) || {};
    return { castSec: num(res.castSec, 0), telegraphs: res.telegraphs || [], move: res.move || null, summon: Math.max(0, Math.floor(num(res.summon))) };
  }

  // ---------- desenho (canvas 2D, coordenadas do mundo) ----------
  const RED = "255, 46, 46";
  const GREEN = "70, 230, 120";

  function strokeFill(ctx, alphaFill, alphaStroke, rgb, lw = 2) {
    ctx.fillStyle = `rgba(${rgb}, ${alphaFill})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${rgb}, ${alphaStroke})`;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  function drawSafe(ctx, s, time) {
    const pulse = 0.65 + Math.sin(time * 7) * 0.3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, TAU);
    strokeFill(ctx, 0.26, pulse, GREEN, 3);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * (0.55 + 0.4 * ((time * 1.4) % 1)), 0, TAU);
    ctx.strokeStyle = `rgba(${GREEN}, 0.45)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  function draw(ctx, t, time) {
    const p = Math.max(0, Math.min(1, t.elapsed / t.windup));
    const flash = p > 0.82 ? 0.25 + 0.25 * Math.sin(time * 40) : 0;
    ctx.save();
    switch (t.shape) {
      case "circle":
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); strokeFill(ctx, 0.16 + flash, 0.9, RED);
        ctx.beginPath(); ctx.arc(t.x, t.y, Math.max(1, t.r * p), 0, TAU); ctx.fillStyle = `rgba(${RED}, 0.32)`; ctx.fill();
        break;
      case "mark":
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, TAU); strokeFill(ctx, 0.14 + flash, 0.95, RED, 3);
        ctx.beginPath(); ctx.arc(t.x, t.y, Math.max(1, t.r * p), 0, TAU); ctx.fillStyle = `rgba(${RED}, 0.3)`; ctx.fill();
        // caveira simples no centro
        ctx.fillStyle = `rgba(255,230,230,${0.6 + flash})`;
        ctx.font = "bold 18px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("☠", t.x, t.y - t.r - 12);
        break;
      case "ring":
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r1, 0, TAU); ctx.arc(t.x, t.y, t.r0, 0, TAU, true);
        strokeFill(ctx, 0.16 + flash, 0.9, RED);
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r0 + (t.r1 - t.r0) * p, 0, TAU); ctx.arc(t.x, t.y, t.r0, 0, TAU, true);
        ctx.fillStyle = `rgba(${RED}, 0.3)`; ctx.fill();
        break;
      case "line": {
        const ang = Math.atan2(t.y2 - t.y1, t.x2 - t.x1);
        const len = Math.hypot(t.x2 - t.x1, t.y2 - t.y1);
        ctx.translate(t.x1, t.y1); ctx.rotate(ang);
        ctx.beginPath(); ctx.rect(0, -t.w / 2, len, t.w); strokeFill(ctx, 0.16 + flash, 0.9, RED);
        ctx.fillStyle = `rgba(${RED}, 0.32)`; ctx.fillRect(0, -t.w / 2, len * p, t.w);
        break;
      }
      case "cone":
        ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.arc(t.x, t.y, t.r, t.ang - t.arc / 2, t.ang + t.arc / 2); ctx.closePath();
        strokeFill(ctx, 0.16 + flash, 0.9, RED);
        ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.arc(t.x, t.y, Math.max(1, t.r * p), t.ang - t.arc / 2, t.ang + t.arc / 2); ctx.closePath();
        ctx.fillStyle = `rgba(${RED}, 0.32)`; ctx.fill();
        break;
      case "wipe":
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.R + 40, 0, TAU);
        for (const s of t.safe || []) { ctx.moveTo(s.x + s.r, s.y); ctx.arc(s.x, s.y, s.r, 0, TAU, true); }
        ctx.fillStyle = `rgba(${RED}, ${0.12 + 0.22 * p + flash})`;
        ctx.fill("evenodd");
        ctx.strokeStyle = `rgba(${RED}, 0.85)`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(t.x, t.y, t.R + 40, 0, TAU); ctx.stroke();
        break;
      default: break;
    }
    ctx.restore();
    if (t.safe) { ctx.save(); for (const s of t.safe) drawSafe(ctx, s, time); ctx.restore(); }
  }

  return { ABILITIES, cast, hits, update, draw, drawSafe, distToSegment, angleDiff, randomPointInArena, PLAYER_R };
}));
