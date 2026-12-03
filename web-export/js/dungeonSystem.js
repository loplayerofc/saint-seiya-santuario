/**
 * DungeonSystem — regras puras das Masmorras (desafios de ondas).
 *
 * Roda igual no navegador e no servidor (Node), como o RiftSystem:
 *  - defs: data/dungeons.json (init no boot dos dois lados);
 *  - buildPlan: o SERVIDOR monta o plano da masmorra (monstros do mapa-anfitrião,
 *    ondas escaladas pelo nível) e guarda em _srv.dungeon.active;
 *  - planTotals: totais por monstro (o servidor libera só isso por abate {dg});
 *  - expandSpawners: o CLIENTE espalha as ondas no mapa-anfitrião (posições só
 *    visuais; o servidor valida id/quantidade/tempo, não posição);
 *  - finishReward: bônus de conclusão (XP/nível + ouro/nível) creditado no
 *    livro-razão do servidor no finish.
 *
 * Nada aqui toca em DOM, canvas ou estado global do jogo.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DungeonSystem = factory();
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  let defs = [];

  function init(data) {
    defs = (data && Array.isArray(data.dungeons)) ? data.dungeons.slice() : [];
    return defs.length;
  }

  const all = () => defs.slice();
  const get = (id) => defs.find((d) => d.id === id) || null;

  /** Masmorras desbloqueadas para o nível (com o requisito atendido ou não). */
  function listFor(level) {
    const lv = Math.max(1, num(level, 1));
    return defs.map((d) => ({
      id: d.id, name: d.name, icon: d.icon, desc: d.desc,
      region: d.region, reqLevel: num(d.reqLevel, 1),
      unlocked: lv >= num(d.reqLevel, 1),
      cooldownMin: num(d.cooldownMin, 30),
      waves: (d.waves || []).reduce((a, w) => a + num(w.count, 0), 0),
      killXpMult: num(d.killXpMult, 1.5)
    }));
  }

  /**
   * Plano do servidor: escolhe monstros REAIS do mapa-anfitrião (templates de
   * spawner) e escala níveis pelas ondas. Determinístico por seed.
   * templates: Array de spawners do mapa (maps.MAPS[region].spawners).
   */
  function buildPlan(d, level, templates, seed = 1) {
    const band = d.levelBand || [num(d.reqLevel, 1), num(d.reqLevel, 1) + 20];
    const poolNormal = (templates || []).filter((t) => t && !t.isTrainer && !t.isBoss && !t.isMiniBoss);
    const poolBoss = (templates || []).filter((t) => t && !t.isTrainer && t.isBoss);
    const poolElite = (templates || []).filter((t) => t && !t.isTrainer && (t.isMiniBoss || t.isElite));
    if (!poolNormal.length) return null;

    // ordena por proximidade do nível alvo (seed desempata só a ordem de corte)
    const target = clamp(level + 1, band[0], band[1]);
    const rng = mulberry(seed >>> 0);
    const byProximity = (pool) => pool.slice().sort((a, b) =>
      (Math.abs(num(a.level, 1) - target) + rng() * 2) - (Math.abs(num(b.level, 1) - target) + rng() * 2));

    const normals = byProximity(poolNormal);
    const elites = poolElite.length ? byProximity(poolElite) : normals;
    const bosses = poolBoss.length ? poolBoss : normals.slice(-1);
    if (!normals.length) return null;

    const waves = [];
    (d.waves || []).forEach((w, wi) => {
      const kind = w.kind === "boss" ? "boss" : (w.kind === "elite" ? "elite" : "normal");
      const pool = kind === "boss" ? bosses : (kind === "elite" ? elites : normals);
      // rota entre os 3 mais próximos para variar a masmorra sem fugir da banda
      const src = pool.slice(0, Math.min(3, pool.length));
      const mid = (src[Math.floor(rng() * src.length)] || pool[0] || normals[0]);
      if (!mid) return;
      const lv = clamp(target + num(w.levelOffset, 0), band[0], band[1] + 4);
      waves.push({
        kind,
        mid: String(mid.id || mid.name).slice(0, 64),
        level: Math.round(lv),
        count: Math.max(1, Math.round(num(w.count, 5))),
        xpBase: Math.max(1, num(mid.xpBase ?? mid.xp, 20)),
        gold: Math.max(1, num(mid.gold, 30)),
        dropTableId: mid.dropTableId || (kind === "boss" ? "boss_map1" : "mob_map1"),
        name: mid.name || mid.id
      });
    });
    return waves.length ? { waves, total: waves.reduce((a, w) => a + w.count, 0) } : null;
  }

  /** Totais por monstro (teto de abates por id — o servidor libera só isso). */
  function planTotals(plan) {
    const out = Object.create(null);
    let total = 0;
    for (const w of ((plan && plan.waves) || [])) {
      out[w.mid] = (out[w.mid] || 0) + num(w.count, 0);
      total += num(w.count, 0);
    }
    return { byMob: out, total };
  }

  /**
   * Cliente: expande o plano em spawners do engine (posições em anel ao redor
   * da arena). Campos seguem exatamente o formato que loadRegion consome.
   */
  function expandSpawners(d, plan, templates) {
    const arena = d.arena || { x: 16, y: 20, radius: 6 };
    const tmplOf = (mid) => (templates || []).find((t) => (t.id || t.name) === mid) || null;
    const out = [];
    let ring = 0;
    for (const w of ((plan && plan.waves) || [])) {
      const t = tmplOf(w.mid) || {};
      const baseLv = num(t.level, w.level);
      // escala de combate: +5% hp e +4% atk por nível acima do template
      const lvGain = Math.max(0, w.level - baseLv);
      const hpMult = 1 + 0.05 * lvGain;
      const atkMult = 1 + 0.04 * lvGain;
      const hp = Math.max(30, Math.round(num(t.hp, 120) * hpMult));
      const atk = Math.max(5, Math.round(num(t.atk, 20) * atkMult));
      for (let i = 0; i < num(w.count, 1); i++) {
        const ang = (i * 2.399) + ring * 1.7; // golden angle: distribui sem grade
        const r = arena.radius * (0.35 + 0.65 * ((i % 8) / 8)) + ring * 1.1;
        const x = Math.round(arena.x + Math.cos(ang) * r);
        const y = Math.round(arena.y + Math.sin(ang) * r * 0.8);
        out.push({
          id: w.mid, name: t.name || w.name || w.mid,
          x, y,
          level: w.level,
          hp, atk,
          def: num(t.def, 0),
          enemyRow: num(t.enemyRow, w.kind === "boss" ? 3 : 1),
          sheetKey: t.sheetKey || null,
          isBoss: w.kind === "boss",
          isMiniBoss: false,
          isElite: w.kind === "elite",
          isDungeonMob: true,
          dungeonId: d.id,
          dropTableId: w.dropTableId,
          xpBase: Math.max(1, Math.round(num(w.xpBase, 20) * (w.kind === "boss" ? 3 : w.kind === "elite" ? 1.6 : 1))),
          gold: Math.max(1, Math.round(num(w.gold, 30) * (w.kind === "boss" ? 3.5 : w.kind === "elite" ? 1.8 : 1))),
          respawn: 9999, // masmorra não repõe onda: count é o teto
          respawnMin: 9999,
          respawnMax: 9999,
          behavior: w.kind === "boss" ? "boss" : "patrol",
          patrolRadiusTiles: 2.5,
          aggroRadiusTiles: w.kind === "boss" ? 6.5 : 5,
          regionTag: d.region
        });
        ring = (ring + 1) % 4;
      }
    }
    return out;
  }

  /** Bônus de conclusão: XP em níveis + ouro por nível (creditado no ledger). */
  function finishReward(d, level, xpReqFn) {
    const lv = Math.max(1, num(level, 1));
    const req = Math.max(1, typeof xpReqFn === "function" ? xpReqFn(lv) : num(lv, 1) * 120);
    return {
      xp: Math.round(num(d.reward && d.reward.xpLevels, 0.5) * req),
      gold: Math.round(num(d.reward && d.reward.goldPerLevel, 160) * lv)
    };
  }

  function mulberry(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  return { init, all, get, listFor, buildPlan, planTotals, expandSpawners, finishReward };
}));
