/**
 * Animação dos Cavaleiros (folhas 4×4 de 96 px) e interpolação dos outros
 * jogadores vindos do servidor.
 *
 * Folha: linhas = direção (0 baixo, 1 cima, 2 esquerda, 3 direita);
 *        colunas = 0 parado, 1 passo A, 2 passo B, 3 golpe.
 *
 *  - Caminhada em 4 tempos (passo A → neutro → passo B → neutro), avançando
 *    pela distância realmente percorrida: o pé não "patina" e para junto.
 *  - Golpe com 3 fases (avanço → impacto → recuo). Entre golpes seguidos o
 *    corpo volta ao neutro, então cada golpe do combo fica legível.
 *  - Outros jogadores: buffer de posições com o horário do SERVIDOR, desenhados
 *    ~160 ms no passado e interpolados entre dois pacotes (sem tranco nem
 *    "elástico"); se o pacote atrasar, prevê no máximo 140 ms à frente.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SaintAnim = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const CELL = 96;
  const WALK_CYCLE = [1, 0, 2, 0];
  // Um tempo da caminhada a cada 22 px andados: ~7 quadros/s andando e ~9,5
  // correndo. Com 12 px eram 17 quadros/s: em 30-40 fps as pernas "pulavam"
  // quadros e o boneco parecia deslizar.
  const STEP_PX = 22;
  // Teto da cadência: no máximo ~8 tempos de caminhada por segundo (2 ciclos
  // completos). Acima disso o passo fica mais longo em vez de mais rápido, e
  // as pernas não "metralham" a folha.
  const MAX_STEPS_PER_SEC = 8;
  /** Comprimento de um tempo da caminhada (px) para quem anda a `speedPx` px/s. */
  function stepLengthFor(speedPx) {
    const v = Number(speedPx);
    return Math.max(STEP_PX, Number.isFinite(v) && v > 0 ? v / MAX_STEPS_PER_SEC : STEP_PX);
  }
  const DIAGONAL_RATIO = 0.6; // eixo menor ≥ 60% do maior = diagonal
  const CORNER_PX = 22; // até quanto o boneco é empurrado para contornar uma quina
  const INTERP_DELAY_MS = 160;
  const MAX_EXTRAP_MS = 140;
  const SNAP_DIST = 260; // salto maior que isso = teleporte/portal: não interpola
  const MAX_SNAPS = 24;
  const MAX_DELAY_MS = 650;
  const CORRECT_PX = 7; // passo normal de um quadro (andar/correr) fica abaixo disso

  function walkColumn(walkTime) {
    const i = Math.floor(Math.max(0, Number(walkTime) || 0)) % WALK_CYCLE.length;
    return WALK_CYCLE[i];
  }

  /**
   * Fase do golpe. `left` = tempo restante, `dur` = duração total.
   * Retorna a coluna da folha e o avanço do corpo (px) na direção do golpe.
   */
  function attackPhase(left, dur) {
    const d = Math.max(0.05, Number(dur) || 0.28);
    const l = Math.max(0, Math.min(d, Number(left) || 0));
    if (l <= 0) return { active: false, col: 0, lunge: 0 };
    const p = 1 - l / d; // 0 → 1
    if (p < 0.18) return { active: true, col: 3, lunge: 4 * (p / 0.18) }; // avanço
    if (p < 0.62) return { active: true, col: 3, lunge: 4 }; // impacto
    return { active: true, col: 0, lunge: 4 * (1 - (p - 0.62) / 0.38) }; // recuo ao neutro
  }

  /** Duração do golpe que cabe no intervalo de ataque (nunca "gruda" entre hits). */
  function attackDuration(attackInterval, base) {
    const b = Number(base) || 0.28;
    const iv = Number(attackInterval);
    if (!(iv > 0)) return b;
    return Math.max(0.14, Math.min(b, iv * 0.85));
  }

  const DIR_VEC = [[0, 1], [0, -1], [-1, 0], [1, 0]];
  function lungeOffset(dir, lunge) {
    const v = DIR_VEC[Math.max(0, Math.min(3, Math.floor(Number(dir) || 0)))];
    return { x: v[0] * lunge, y: v[1] * lunge * 0.5 };
  }

  /**
   * Coluna/ofsete do quadro atual de um Cavaleiro. Andando, as pernas seguem o
   * passo mesmo durante o golpe (o golpe aparece pelos efeitos): a pose de
   * ataque parada com o corpo andando era o "deslize" em combate.
   */
  function frameFor(ent) {
    const atk = attackPhase(ent.attackAnim, ent.attackAnimDur);
    if (atk.active && !ent.moving) {
      const off = lungeOffset(ent.facing != null ? ent.facing : ent.dir, atk.lunge);
      return { col: atk.col, row: rowOf(ent), dx: off.x, dy: off.y };
    }
    return { col: ent.moving ? walkColumn(ent.walkTime) : 0, row: rowOf(ent), dx: 0, dy: 0 };
  }
  function rowOf(ent) {
    return Math.max(0, Math.min(3, Math.floor(Number(ent.facing != null ? ent.facing : ent.dir) || 0)));
  }

  /**
   * Direção (linha da folha) para um deslocamento dx/dy. Na diagonal mantém a
   * direção anterior se ela for um dos dois lados (sem piscar entre perfil e
   * costas); diagonal nova vira perfil.
   */
  function facingFor(dx, dy, prev) {
    const ax = Math.abs(Number(dx) || 0);
    const ay = Math.abs(Number(dy) || 0);
    const p = Math.floor(Number(prev));
    if (ax < 1e-6 && ay < 1e-6) return p >= 0 && p <= 3 ? p : 0;
    const h = dx >= 0 ? 3 : 2;
    const v = dy >= 0 ? 0 : 1;
    if (Math.min(ax, ay) / Math.max(ax, ay) >= DIAGONAL_RATIO) {
      return p === h || p === v ? p : h;
    }
    return ax > ay ? h : v;
  }

  /**
   * Contorno de quina: andando quase reto contra a ponta de um bloco, empurra
   * o boneco de lado (até CORNER_PX) para o lado livre mais próximo, em vez de
   * travar. `canOcc(x, y)` diz se a posição é livre. Retorna {dx, dy} ou null.
   */
  function cornerAssist(canOcc, x, y, dx, dy, maxPx) {
    const lim = Number(maxPx) || CORNER_PX;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    const horiz = ax > 0 && ay <= ax * 0.35;
    const vert = ay > 0 && ax <= ay * 0.35;
    if (!horiz && !vert) return null;
    const step = horiz ? ax : ay;
    const mx = horiz ? dx : 0, my = horiz ? 0 : dy;
    if (canOcc(x + mx, y + my)) return null; // não está bloqueado
    for (let off = 2; off <= lim; off += 2) {
      for (const sgn of [-1, 1]) {
        const ox = horiz ? 0 : sgn * off, oy = horiz ? sgn * off : 0;
        if (canOcc(x + ox, y + oy) && canOcc(x + ox + mx, y + oy + my)) {
          const push = Math.min(step, off);
          return horiz ? { dx: 0, dy: sgn * push } : { dx: sgn * push, dy: 0 };
        }
      }
    }
    return null;
  }

  // ---------------- Interpolação dos outros jogadores ----------------

  function createTrack(x, y) {
    return {
      snaps: [], x: Number(x) || 0, y: Number(y) || 0, lastT: -Infinity,
      delay: INTERP_DELAY_MS, age: null, gap: null, lastArrival: null
    };
  }

  /**
   * Atraso adaptativo: idade do dado ao chegar + intervalo entre chegadas.
   * Mantém o desenho sempre ENTRE dois pacotes conhecidos, mesmo com Wi-Fi ruim.
   */
  function noteArrival(track, t, serverNow) {
    const now = Number(serverNow);
    if (!Number.isFinite(now)) return;
    const age = Math.max(0, now - t);
    track.age = track.age == null ? age : track.age + (age - track.age) * 0.2;
    if (track.lastArrival != null) {
      const gap = Math.max(0, now - track.lastArrival);
      track.gap = track.gap == null ? gap : track.gap + (gap - track.gap) * 0.2;
    }
    track.lastArrival = now;
    const want = track.age + (track.gap == null ? INTERP_DELAY_MS : track.gap) + 40;
    track.delay = Math.max(INTERP_DELAY_MS, Math.min(MAX_DELAY_MS, want));
  }

  /** Guarda uma posição recebida (t = horário do servidor da última atualização do jogador). */
  function pushSnapshot(track, t, x, y, moving, serverNow, dir) {
    const tt = Number(t);
    if (!Number.isFinite(tt)) return false;
    if (tt <= track.lastT) {
      // Chegou fora de ordem: ainda serve se for do futuro do desenho.
      if (track.renderT != null && tt <= track.renderT) return false;
      if (track.snaps.some((sn) => sn.t === tt)) return false; // repetido
      const snap = { t: tt, x: Number(x) || 0, y: Number(y) || 0, moving: Boolean(moving), dir: Math.max(0, Math.min(3, Math.floor(Number(dir) || 0))) };
      const at = track.snaps.findIndex((sn) => sn.t > tt);
      track.snaps.splice(at < 0 ? track.snaps.length : at, 0, snap);
      return true;
    }
    noteArrival(track, tt, serverNow);
    const last = track.snaps[track.snaps.length - 1];
    if (last && Math.hypot(x - last.x, y - last.y) > SNAP_DIST) {
      track.snaps = []; // teleporte: recomeça sem atravessar o mapa
      track.x = x;
      track.y = y;
    }
    track.snaps.push({ t: tt, x: Number(x) || 0, y: Number(y) || 0, moving: Boolean(moving), dir: Math.max(0, Math.min(3, Math.floor(Number(dir) || 0))) });
    if (track.snaps.length > MAX_SNAPS) track.snaps.splice(0, track.snaps.length - MAX_SNAPS);
    track.lastT = tt;
    return true;
  }

  /** Posição no horário do servidor `renderT` (já descontado o atraso). */
  function sample(track, renderT) {
    const s = track.snaps;
    if (!s.length) return { x: track.x, y: track.y, moving: false, dir: null };
    if (renderT <= s[0].t) return { x: s[0].x, y: s[0].y, moving: false, dir: s[0].dir };
    for (let i = s.length - 1; i > 0; i--) {
      const a = s[i - 1], b = s[i];
      if (renderT >= a.t && renderT <= b.t) {
        const k = b.t > a.t ? (renderT - a.t) / (b.t - a.t) : 1;
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, moving: a.moving || b.moving, dir: k < 0.5 ? a.dir : b.dir };
      }
    }
    const last = s[s.length - 1];
    if (!last.moving || s.length < 2) return { x: last.x, y: last.y, moving: false, dir: last.dir };
    // Pacote atrasado: continua na mesma direção por pouco tempo.
    const prev = s[s.length - 2];
    const span = Math.max(1, last.t - prev.t);
    const ahead = Math.min(MAX_EXTRAP_MS, renderT - last.t);
    const k = ahead / span;
    return { x: last.x + (last.x - prev.x) * k, y: last.y + (last.y - prev.y) * k, moving: ahead < MAX_EXTRAP_MS, dir: last.dir };
  }

  /**
   * Avança o jogador remoto um quadro. `serverNow` = relógio do servidor estimado.
   * Atualiza x/y, moving e walkTime (passos pela distância percorrida).
   */
  function stepPeer(peer, track, serverNow, dt) {
    // O atraso aplicado segue o alvo devagar (≤25% do tempo do quadro): o
    // relógio de desenho nunca volta, só anda um pouco mais lento/rápido.
    const target = track.delay || INTERP_DELAY_MS;
    if (track.applied == null) track.applied = target;
    const room = Math.max(0, (Number(dt) || 0) * 1000 * 0.25);
    track.applied += Math.max(-room, Math.min(room, target - track.applied));
    const renderT = Math.max(track.renderT == null ? -Infinity : track.renderT, serverNow - track.applied);
    track.renderT = renderT;
    const pos = sample(track, renderT);
    pos.renderT = renderT;
    // Correção suave: se a previsão passou do ponto, o boneco "converge" em
    // poucos quadros em vez de pular (até ~6 px por quadro).
    const ex = pos.x - track.x, ey = pos.y - track.y;
    const err = Math.hypot(ex, ey);
    const fdt = Number(dt) || 0.016;
    const normalStep = Math.max(CORRECT_PX, 480 * fdt); // corrida rápida em 30 fps não conta como erro
    if (err > normalStep && err < SNAP_DIST && track.snaps.length > 1) {
      const k = 1 - Math.exp(-fdt * 14);
      const step = Math.max(normalStep, err * k);
      pos.x = track.x + ex * (step / err);
      pos.y = track.y + ey * (step / err);
    }
    const moved = Math.hypot(pos.x - track.x, pos.y - track.y);
    track.x = pos.x;
    track.y = pos.y;
    peer.x = pos.x;
    peer.y = pos.y;
    peer.moving = moved > 0.05 || (pos.moving && moved > 0);
    if (pos.dir != null && !(peer.attackAnim > 0)) peer.facing = pos.dir;
    if (moved > 0.05 && moved < SNAP_DIST) {
      // velocidade suavizada (a do quadro oscila com as correções de rede)
      const inst = moved / fdt;
      const a = 1 - Math.exp(-fdt * 5);
      track.speedEst = track.speedEst > 0 ? track.speedEst + (inst - track.speedEst) * a : inst;
      peer.walkTime = (peer.walkTime || 0) + moved / stepLengthFor(track.speedEst);
    }
    if (peer.attackAnim > 0) peer.attackAnim = Math.max(0, peer.attackAnim - (Number(dt) || 0));
    // Golpe recebido entra no mesmo instante (atrasado) da posição: corpo e golpe juntos.
    if (peer.pendingAtk && renderT >= peer.pendingAtk.t) {
      peer.attackAnimDur = peer.pendingAtk.dur;
      peer.attackAnim = peer.pendingAtk.dur;
      if (peer.pendingAtk.dir != null) peer.facing = peer.pendingAtk.dir;
      peer.pendingAtk = null;
    }
    return pos;
  }

  /** Estimativa do relógio do servidor (menor atraso visto = melhor amostra). */
  function createClock() {
    let offset = null; // clientNow - serverTime
    return {
      observe(serverTime, clientNow = Date.now()) {
        const st = Number(serverTime);
        if (!Number.isFinite(st)) return;
        const o = clientNow - st;
        // aceita melhoras na hora; piora só devagar (relógio do PC ajustado etc.)
        offset = offset == null || o < offset ? o : offset + (o - offset) * 0.02;
      },
      now(clientNow = Date.now()) { return offset == null ? clientNow : clientNow - offset; },
      get offset() { return offset; }
    };
  }

  return {
    CELL,
    WALK_CYCLE,
    STEP_PX,
    MAX_STEPS_PER_SEC,
    stepLengthFor,
    INTERP_DELAY_MS,
    MAX_EXTRAP_MS,
    MAX_DELAY_MS,
    CORNER_PX,
    walkColumn,
    facingFor,
    cornerAssist,
    attackPhase,
    attackDuration,
    lungeOffset,
    frameFor,
    createTrack,
    pushSnapshot,
    sample,
    stepPeer,
    createClock
  };
}));
