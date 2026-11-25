/**
 * SagasSystem — campanha por capítulos (Torneio Galáctico → Elísio).
 * - Capítulo em ordem: só abre após o anterior e com o nível requisitado.
 * - Tipos: kills_region | miniboss_region | boss_region | map500.
 * - Concluir capítulo: pequeno bônus permanente de HP/Cosmo (JSON).
 * - Concluir saga: bônus maior. Reseta no Despertar.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SagasSystem = factory();
  }
}(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const DEFAULT_CFG = {
    chapterBonus: { hpPct: 0.015, cosmoPct: 0.015 },
    sagaBonus: { hpPct: 0.08, cosmoPct: 0.08 },
    sagas: []
  };

  function normalizeCfg(cfg) {
    const c = cfg || DEFAULT_CFG;
    return {
      chapterBonus: Object.assign({}, DEFAULT_CFG.chapterBonus, c.chapterBonus || {}),
      sagaBonus: Object.assign({}, DEFAULT_CFG.sagaBonus, c.sagaBonus || {}),
      sagas: Array.isArray(c.sagas) ? c.sagas : []
    };
  }

  function ensureState(state, cfg) {
    if (!state) return state;
    if (!state.sagas || typeof state.sagas !== "object") {
      state.sagas = { chapters: {}, sagaCompleted: [], progress: {} };
    }
    const s = state.sagas;
    if (!s.chapters || typeof s.chapters !== "object") s.chapters = {};
    if (!Array.isArray(s.sagaCompleted)) s.sagaCompleted = [];
    if (!s.progress || typeof s.progress !== "object") s.progress = {};
    return state;
  }

  function getSaga(cfg, sagaId) {
    return normalizeCfg(cfg).sagas.find((s) => s.id === sagaId) || null;
  }

  function isChapterDone(state, chapterId) {
    return Boolean(state && state.sagas && state.sagas.chapters && state.sagas.chapters[chapterId]);
  }

  /** 1º capítulo não concluído de cada saga (o "ativo"), respeitando a ordem. */
  function getActiveChapter(state, cfg, saga) {
    const c = normalizeCfg(cfg);
    const sag = saga || null;
    const chapters = sag ? sag.chapters : (c.sagas || []).flatMap((sg) => sg.chapters || []);
    for (const ch of chapters) {
      if (!isChapterDone(state, ch.id)) return ch;
    }
    return null;
  }

  function getChapterStatus(state, cfg, chapter, previousDone) {
    const level = Math.max(1, Math.floor(Number(state && state.level) || 1));
    if (isChapterDone(state, chapter.id)) return "cleared";
    if (!previousDone) return "locked";
    if (level < Number(chapter.reqLevel || 1)) return "level_locked";
    return "available";
  }

  function getSagaStatus(state, cfg, saga) {
    const chapters = saga.chapters || [];
    const done = chapters.filter((ch) => isChapterDone(state, ch.id)).length;
    if (done >= chapters.length) return "completed";
    const first = chapters[0];
    const level = Math.max(1, Math.floor(Number(state && state.level) || 1));
    if (!isChapterDone(state, first.id) && level < Number(first.reqLevel || 1)) return "locked";
    return "in_progress";
  }

  function getSagaProgress(state, cfg, chapter) {
    ensureState(state, cfg);
    const key = chapter.id;
    const target = chapter.type === "kills_region" ? Number(chapter.targetCount || 0) : 0;
    if (target <= 0) return { count: 0, target: 0 };
    return {
      count: Math.min(target, Math.floor(Number(state.sagas.progress[key]) || 0)),
      target
    };
  }

  /**
   * Gancho de morte de monstro. helpers: { rng, grantConstellationShards }
   * Retorna mensagens de conclusão de capítulo/saga.
   */
  function onMonsterKilled(state, monster, regionId, cfg, helpers) {
    const c = normalizeCfg(cfg);
    if (!state || !monster) return [];
    ensureState(state, cfg);
    const messages = [];
    const level = Math.max(1, Math.floor(Number(state.level) || 1));
    const h = helpers || {};
    const rng = h.rng || Math.random;

    for (const saga of c.sagas) {
      const status = getSagaStatus(state, c, saga);
      if (status === "completed") continue;
      const chapters = saga.chapters || [];
      let previousDone = true;
      for (const ch of chapters) {
        const st = getChapterStatus(state, c, ch, previousDone);
        previousDone = isChapterDone(state, ch.id);
        if (st !== "available") continue;

        let done = false;
        if (ch.type === "kills_region" && ch.regionId === regionId) {
          const key = ch.id;
          state.sagas.progress[key] = Math.floor(Number(state.sagas.progress[key]) || 0) + 1;
          const target = Number(ch.targetCount || 1);
          if (Number(state.sagas.progress[key]) >= target) done = true;
        } else if (ch.type === "miniboss_region" && ch.regionId === regionId && (monster.isMiniBoss || monster.isBoss)) {
          done = true;
        } else if (ch.type === "boss_region" && ch.regionId === regionId && monster.isBoss && !monster.isGrandMaster) {
          done = true;
        } else if (ch.type === "map500" && monster.isMap500Boss) {
          const key = ch.id;
          state.sagas.progress[key] = Math.floor(Number(state.sagas.progress[key]) || 0) + 1;
          if (Number(state.sagas.progress[key]) >= Number(ch.targetCount || 1)) done = true;
        }

        if (done && level >= Number(ch.reqLevel || 1)) {
          state.sagas.chapters[ch.id] = { at: Date.now() };
          delete state.sagas.progress[ch.id];
          messages.push(`📜 Capítulo "${ch.name}" (${saga.name}) concluído! ${c.chapterBonus.label || ""}`);
          if (h.grantConstellationShards) h.grantConstellationShards(ch.id);
          if (chapters.every((x) => isChapterDone(state, x.id)) && !state.sagas.sagaCompleted.includes(saga.id)) {
            state.sagas.sagaCompleted.push(saga.id);
            messages.push(`🏆 SAGA COMPLETA: ${saga.name}! ${c.sagaBonus.label || ""}`);
          }
        }
        break; // progresso estritamente em ordem
      }
    }
    return messages;
  }

  /** Bônus agregado: capítulos + sagas completas. */
  function getBonus(state, cfg) {
    const c = normalizeCfg(cfg);
    const out = {};
    if (!state || !state.sagas) return out;
    for (const saga of c.sagas) {
      for (const ch of saga.chapters || []) {
        if (isChapterDone(state, ch.id)) {
          out.hpPct = (out.hpPct || 0) + Number(c.chapterBonus.hpPct || 0);
          out.cosmoPct = (out.cosmoPct || 0) + Number(c.chapterBonus.cosmoPct || 0);
        }
      }
      if (state.sagas.sagaCompleted.includes(saga.id)) {
        out.hpPct = (out.hpPct || 0) + Number(c.sagaBonus.hpPct || 0);
        out.cosmoPct = (out.cosmoPct || 0) + Number(c.sagaBonus.cosmoPct || 0);
      }
    }
    return out;
  }

  function countCompleted(state) {
    return state && state.sagas && Array.isArray(state.sagas.sagaCompleted)
      ? state.sagas.sagaCompleted.length : 0;
  }

  return {
    ensureState,
    getSaga,
    isChapterDone,
    getActiveChapter,
    getChapterStatus,
    getSagaStatus,
    getSagaProgress,
    onMonsterKilled,
    getBonus,
    countCompleted
  };
}));
