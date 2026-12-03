window.GameEngine = (function () {
  const C = window.SSConfig;
  const TS = C.TILE_SIZE;

  const assets = {
    saints: {},
    enemies: null,
    monsterSheets: {},
    npcs: null,
    npcSheets: {},
    fx: null,
    auras: {},
    buffAuras: null,
    seiyaFx: null,
    fxSheets: {},
    items: null,
    armorSets: null,
    craftMaterials: null,
    characterFragments: null,
    tiles: null,
    biomeTiles: null,
    terrainTiles: null,
    propTiles: null,
    landmarks: {}
  };

  const CHUNK_TILES = 8;
  const CHUNK_PX = CHUNK_TILES * TS;
  const TALL_PROPS = new Set([
    9, 15, 17, 23, 30, 31, 40, 41, 42, 43, 55, 56, 57, 58, 59,
    108, 109, 113, 115,
    121, 122, 123, 124, 126,
    136, 138, 140, 142, 143, 144, 147,
    153, 157, 158, 159, 160, 161, 162,
    168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178,
    // Props Atlas 64 (300..353) altos Y-sorted (exclui 311, 314, 321, 322, 323, 336, 337, 344 que ficam no chão)
    300, 302, 303, 304, 305, 306, 307, 308, 309, 310, 312, 313,
    315, 316, 317, 318, 319, 320,
    324, 325, 326, 327, 328, 329, 331, 332, 333, 334, 335,
    338, 339, 340, 341, 342, 343, 345,
    346, 347, 348, 349, 350, 351, 352, 353,
    354, 359, 360, 362, 363, 366, 367, 368, 370, 371, 373, 375, 376, 377, 378,
    380, 381, 382, 383, 384, 386, 387,
    388, 389, 390, 391, 392, 393, 396, 398, 399, 401, 403,
    404, 406, 407, 408, 409, 410, 411, 412, 413, 414, 416, 418, 419,
    420, 421, 422, 423, 424, 425, 427, 428, 429, 430, 431, 432, 433, 434
  ]);
  // Estruturas modulares que devem alinhar exatamente à grade 64x64 (casas, telhados, muros, cercas, penhascos, portais/arcos do bioma)
  const GRID_ALIGNED_TILES = new Set([
    104, 105, 106, 107, 115,
    119, 120, 122,
    137, 138, 139, 143,
    152, 155, 156, 157,
    168, 169, 170, 171, 174,
    354, 355, 357, 362, 363, 364, 365, 366, 367, 369, 373, 374, 407, 411, 418, 420, 423
  ]);
  let showGridDebug = false;
  // Modo debug de mapa (padrão F9; tecla editável em SSConfig.MAP_DEBUG_KEY / localStorage "ss_map_debug_key")
  let mapDebugOverlay = false;
  function getMapDebugKey() {
    try {
      const k = typeof localStorage !== "undefined" && localStorage.getItem("ss_map_debug_key");
      if (k) return k;
    } catch (_) {}
    return (window.SSConfig && window.SSConfig.MAP_DEBUG_KEY) || "F9";
  }
  function hexToRgba(hex, a) {
    const h = String(hex || "#ffffff").replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6), 16) || 0;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const SPAWN_DEBUG_COLORS = { common: "#4CAF50", elite: "#FF9800", miniboss: "#E040FB", boss: "#F44336" };
  const ZONE_DEBUG_COLORS = ["#42A5F5", "#FFCA28", "#EF5350", "#AB47BC", "#26A69A", "#8D6E63"];
  function drawMapDebugOverlay(viewLeft, viewTop, viewRight, viewBottom, label) {
    if (!currentMap) return;
    const tx0 = Math.max(0, Math.floor(viewLeft / TS)), tx1 = Math.min(currentMap.width - 1, Math.ceil(viewRight / TS));
    const ty0 = Math.max(0, Math.floor(viewTop / TS)), ty1 = Math.min(currentMap.height - 1, Math.ceil(viewBottom / TS));
    ctx.save();
    // Colisão
    ctx.fillStyle = "rgba(255, 40, 40, 0.30)";
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      if (currentMap.collision[y][x] === 1) ctx.fillRect(x * TS, y * TS, TS, TS);
    }
    // Zona segura
    for (const z of currentMap.safeZones || []) {
      ctx.fillStyle = "rgba(80, 200, 255, 0.16)";
      ctx.fillRect(z.x0 * TS, z.y0 * TS, (z.x1 - z.x0 + 1) * TS, (z.y1 - z.y0 + 1) * TS);
      ctx.strokeStyle = "#4FC3F7"; ctx.lineWidth = 4; ctx.setLineDash([14, 8]);
      ctx.strokeRect(z.x0 * TS, z.y0 * TS, (z.x1 - z.x0 + 1) * TS, (z.y1 - z.y0 + 1) * TS);
      ctx.setLineDash([]);
      label("ZONA SEGURA (PZ)", (z.x0 + z.x1 + 1) * TS / 2, z.y0 * TS + 18, "#4FC3F7");
    }
    // Zonas de spawn (envoltória dos pontos) + pontos por cor
    const sf = currentMap.spawnFile;
    if (sf && Array.isArray(sf.zones)) {
      sf.zones.forEach((z, zi) => {
        const col = ZONE_DEBUG_COLORS[zi % ZONE_DEBUG_COLORS.length];
        (z.clusters || []).forEach((cl, ci) => {
          const pts = cl.points || [];
          if (!pts.length) return;
          const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
          const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
          const r = Math.max(...pts.map((p) => Math.hypot(p.x - cx, p.y - cy))) + 1.3;
          ctx.beginPath();
          ctx.arc((cx + 0.5) * TS, (cy + 0.5) * TS, r * TS, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(col, 0.14);
          ctx.fill();
          ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.stroke();
          if (ci === 0) {
            const lr = z.levelRange ? ` Nv.${z.levelRange[0]}–${z.levelRange[1]}` : "";
            label(`${z.order || zi + 1}. ${z.name}${lr}`, (cx + 0.5) * TS, (cy + 0.5 - r) * TS - 6, col);
          }
        });
      });
    }
    for (const sp of currentMap.spawners || []) {
      if (sp.isTrainer) continue;
      const cx = sp.x * TS + 32, cy = sp.y * TS + 32;
      const type = sp.pointType || (sp.isBoss ? "boss" : (sp.isMiniBoss ? "miniboss" : "common"));
      ctx.beginPath();
      ctx.arc(cx, cy, type === "common" ? 12 : 16, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(SPAWN_DEBUG_COLORS[type] || "#fff", 0.85);
      ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.stroke();
      const mob = monsters.find((m) => m.homeX === cx && m.homeY === cy && m.templateId === sp.id);
      if (mob && mob.state === "dead" && mob.respawnTimer > 0) {
        label(`${Math.ceil(mob.respawnTimer)}s`, cx, cy - 18, "#ffffff");
      }
    }
    // Rota do Bot
    const route = sf && sf.botRoute && Array.isArray(sf.botRoute.points) ? sf.botRoute.points : null;
    if (route && route.length > 1) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)"; ctx.lineWidth = 4; ctx.setLineDash([18, 10]);
      ctx.beginPath();
      route.forEach(([x, y], i) => (i ? ctx.lineTo(x * TS + 32, y * TS + 32) : ctx.moveTo(x * TS + 32, y * TS + 32)));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Saídas
    for (const p of currentMap.portals || []) {
      ctx.fillStyle = "rgba(0, 230, 255, 0.45)";
      ctx.fillRect(p.x * TS, p.y * TS, TS, TS);
      ctx.strokeStyle = "#00E5FF"; ctx.lineWidth = 3; ctx.strokeRect(p.x * TS, p.y * TS, TS, TS);
      label(`SAÍDA → ${p.targetRegion}`, p.x * TS + 32, p.y * TS - 6, "#00E5FF");
    }
    ctx.restore();
  }
  let hazardTickTimer = 0;
  let hpPotionCd = 0;
  let cosmoPotionCd = 0;
  // Limita a memória de mapas explorados sem descartar chunks recentemente visíveis.
  const MIN_MAP_CHUNK_BUDGET = 96;
  let mapChunkBudget = MIN_MAP_CHUNK_BUDGET;
  const mapChunkCache = new Map();
  const silhouetteCache = new Map();
  const outlinedSpriteCache = new Map();
  const glowSpriteCache = new Map();
  const worldLabelCache = new Map();
  let screenAtmoCache = { key: "", overlayCanvas: null };
  let silhouetteScratch = null;
  let silhouetteScratchCtx = null;
  let minimapFrameTick = 0;
  let cosmicCombo = 0;
  let cosmicComboTimer = 0;
  let skillComboCount = 0;
  let skillComboTimer = 0;
  let skillComboLastSlot = -1;

  let mapThemesConfig = null;
  let activeTheme = null;
  let envTime = 0;
  let reducedMotionMedia = typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

  // Pool pré-alocado de partículas climáticas (zero GC)
  const MAX_WEATHER = 80;
  const weatherPool = Array.from({ length: MAX_WEATHER }, () => ({
    active: false, x: 0, y: 0, vx: 0, vy: 0, size: 2, alpha: 0.6, phase: 0, kind: "snow"
  }));
  const MAX_FLOES = 18;
  const iceFloePool = Array.from({ length: MAX_FLOES }, () => ({
    active: false, x: 0, y: 0, speed: 12, w: 18, h: 10, phase: 0
  }));

  function setMapThemes(cfg) {
    mapThemesConfig = cfg || null;
    if (currentMap) applyRegionTheme(currentMap.id);
  }

  function getActiveEffectsTier() {
    if (reducedMotionMedia && reducedMotionMedia.matches) return "low";
    if (qualityMode === "eco") return "low";
    if (qualityMode === "medium") return "medium";
    if (qualityMode === "high" || qualityMode === "ultra") return "high";
    const domTier = typeof document !== "undefined"
      ? document.documentElement.getAttribute("data-effects")
      : null;
    if (domTier === "low" || domTier === "medium" || domTier === "high") return domTier;
    return "high";
  }

  function applyRegionTheme(regionId) {
    const themes = mapThemesConfig && mapThemesConfig.themes ? mapThemesConfig.themes : null;
    activeTheme = (themes && (themes[regionId] || themes.asgard)) || null;
    seedRegionWeather();
    seedRegionIceFloes();
    if (minimapBaseCanvas) buildMinimapBase();
  }

  function seedRegionWeather() {
    const atmo = activeTheme && activeTheme.atmosphere ? activeTheme.atmosphere : null;
    const count = atmo ? Math.min(MAX_WEATHER, atmo.particleCount || 0) : 0;
    const vw = 1440;
    const vh = 900;
    for (let i = 0; i < MAX_WEATHER; i++) {
      const p = weatherPool[i];
      if (i < count && atmo) {
        p.active = true;
        p.kind = atmo.particleType || "snow";
        p.x = Math.random() * vw;
        p.y = Math.random() * vh;
        p.vx = (atmo.windX || 0) * (0.7 + Math.random() * 0.6);
        p.vy = (atmo.windY || 20) * (0.7 + Math.random() * 0.6);
        p.size = p.kind === "snow" ? 1.8 + Math.random() * 2.4 : p.kind === "petals" ? 2.5 + Math.random() * 2.2 : 1.6 + Math.random() * 2.0;
        p.alpha = 0.35 + Math.random() * 0.48;
        p.phase = Math.random() * Math.PI * 2;
      } else {
        p.active = false;
      }
    }
  }

  function seedRegionIceFloes() {
    const want = activeTheme && activeTheme.water && activeTheme.water.iceFloes
      ? Math.min(MAX_FLOES, activeTheme.water.floeCount || 12)
      : 0;
    for (let i = 0; i < MAX_FLOES; i++) {
      const fl = iceFloePool[i];
      if (i < want && currentMap) {
        fl.active = true;
        const ry = 4 + (i / Math.max(1, want)) * (currentMap.height - 8);
        const rx = 46.2 + Math.sin(ry * 0.14) * 1.45;
        fl.x = rx * TS + (Math.random() - 0.5) * 28;
        fl.y = ry * TS;
        fl.speed = 10 + Math.random() * 12;
        fl.w = 14 + Math.random() * 14;
        fl.h = 8 + Math.random() * 7;
        fl.phase = Math.random() * Math.PI * 2;
      } else {
        fl.active = false;
      }
    }
  }

  // Hook opcional de áudio ambiente (desativado por padrão via theme.json)
  let ambientAudioEnabled = false;
  let ambientAudioCtx = null;
  let ambientGain = null;
  function setAmbientAudioEnabled(enabled) {
    ambientAudioEnabled = Boolean(enabled);
    if (!ambientAudioEnabled && ambientGain && ambientAudioCtx) {
      ambientGain.gain.setTargetAtTime(0, ambientAudioCtx.currentTime, 0.25);
    } else if (ambientAudioEnabled && typeof window !== "undefined") {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!ambientAudioCtx) {
          ambientAudioCtx = new AC();
          const buf = ambientAudioCtx.createBuffer(1, ambientAudioCtx.sampleRate * 2, ambientAudioCtx.sampleRate);
          const data = buf.getChannelData(0);
          let last = 0;
          for (let i = 0; i < data.length; i++) {
            const white = Math.random() * 2 - 1;
            data[i] = (last + 0.02 * white) / 1.02;
            last = data[i];
          }
          const src = ambientAudioCtx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const filter = ambientAudioCtx.createBiquadFilter();
          filter.type = "lowpass";
          filter.frequency.value = 340;
          ambientGain = ambientAudioCtx.createGain();
          ambientGain.gain.value = 0;
          src.connect(filter);
          filter.connect(ambientGain);
          ambientGain.connect(ambientAudioCtx.destination);
          src.start();
        }
        if (ambientAudioCtx.state === "suspended") ambientAudioCtx.resume();
        const vol = (mapThemesConfig && mapThemesConfig.global && mapThemesConfig.global.ambientAudio && mapThemesConfig.global.ambientAudio.volume) || 0.14;
        ambientGain.gain.setTargetAtTime(vol, ambientAudioCtx.currentTime, 0.4);
      } catch (_) {}
    }
  }

  // Somente muda a imagem dos marcos; a geometria e as colisões do mapa não mudam.
  function drawLandmarkImage(img, lm, dx, dy, dw, dh, c = ctx) {
    if (lm.key === "zodiac_temple_facade" && img.width === 1536 && img.height === 768) {
      const signs = ["twelve_houses", "house_taurus", "house_gemini", "house_cancer",
        "house_leo", "house_virgo", "house_libra", "house_scorpio", "house_sagittarius",
        "house_capricorn", "house_aquarius", "house_pisces"];
      const index = Math.max(0, signs.indexOf(currentMap && currentMap.id));
      c.drawImage(img, (index % 4) * 384, Math.floor(index / 4) * 256, 384, 256, dx, dy, dw, dh);
    } else {
      c.drawImage(img, dx, dy, dw, dh);
    }
  }

  // Espelha uma borda de 1 px ao redor de cada célula do atlas; nenhum ID de
  // mapa muda e o mesmo caminho atende aos arquivos antigos de fallback.
  const extrudedAtlases = new WeakMap();
  function extrudedAtlas(img) {
    if (extrudedAtlases.has(img)) return extrudedAtlases.get(img);
    if (typeof document === "undefined" || !img.width || !img.height) return null;
    const rows = Math.floor(img.height / TS);
    const cols = Math.floor(img.width / TS);
    if (!rows || cols !== 8) return null;
    const canvas = document.createElement("canvas");
    const stride = TS + 2;
    canvas.width = cols * stride; canvas.height = rows * stride;
    const c = canvas.getContext("2d");
    c.imageSmoothingEnabled = false;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const sx = x * TS, sy = y * TS, dx = x * stride + 1, dy = y * stride + 1;
      c.drawImage(img, sx, sy, TS, TS, dx, dy, TS, TS);
      c.drawImage(img, sx, sy, TS, 1, dx, dy - 1, TS, 1);
      c.drawImage(img, sx, sy + TS - 1, TS, 1, dx, dy + TS, TS, 1);
      c.drawImage(img, sx, sy, 1, TS, dx - 1, dy, 1, TS);
      c.drawImage(img, sx + TS - 1, sy, 1, TS, dx + TS, dy, 1, TS);
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        c.drawImage(img, sx + ox * (TS - 1), sy + oy * (TS - 1), 1, 1,
          dx + (ox ? TS : -1), dy + (oy ? TS : -1), 1, 1);
      }
    }
    extrudedAtlases.set(img, canvas);
    return canvas;
  }
  function atlasCell(img, idx) {
    const expanded = extrudedAtlas(img);
    const stride = expanded ? TS + 2 : TS;
    const inset = expanded ? 1 : 0;
    return { image: expanded || img, x: (idx % 8) * stride + inset, y: Math.floor(idx / 8) * stride + inset };
  }

  function drawAtlasTile(targetCtx, tileId, dx, dy, dw, dh) {
    const ix = Math.round(dx);
    const iy = Math.round(dy);
    const iw = Math.round(dw);
    const ih = Math.round(dh);
    if (tileId >= 1100 && tileId < 1200 && assets.biomeTiles) {
      const baseId = tileId - 1000;
      const idx = baseId - 100;
      const cell = atlasCell(assets.biomeTiles, idx);
      const sx = cell.x, sy = cell.y;
      const imgH = assets.biomeTiles.height || 640;
      if (idx < 0 || (Math.floor(idx / 8) + 1) * TS > imgH) return false;
      const cropH = 36;
      const drawH = Math.round(dh * (cropH / TS));
      targetCtx.drawImage(cell.image, sx, sy, TS, cropH, ix, iy + ih - drawH, iw, drawH);
      return true;
    }
    if (tileId >= 300 && tileId < 1000 && assets.propTiles) {
      const idx = tileId - 300;
      const cell = atlasCell(assets.propTiles, idx);
      const sx = cell.x, sy = cell.y;
      const imgH = assets.propTiles.height || 1088;
      if ((Math.floor(idx / 8) + 1) * TS > imgH) return false;
      targetCtx.drawImage(cell.image, sx, sy, TS, TS, ix, iy, iw, ih);
      return true;
    }
    if (tileId >= 200 && tileId < 300 && assets.terrainTiles) {
      const idx = tileId - 200;
      const cell = atlasCell(assets.terrainTiles, idx);
      const sx = cell.x, sy = cell.y;
      const imgH = assets.terrainTiles.height || 832;
      if ((Math.floor(idx / 8) + 1) * TS > imgH) return false;
      targetCtx.drawImage(cell.image, sx, sy, TS, TS, ix, iy, iw, ih);
      return true;
    }
    if (tileId >= 100 && tileId < 200 && assets.biomeTiles) {
      const idx = tileId - 100;
      const cell = atlasCell(assets.biomeTiles, idx);
      const sx = cell.x, sy = cell.y;
      const imgH = assets.biomeTiles.height || 640;
      if ((Math.floor(idx / 8) + 1) * TS > imgH) return false;
      targetCtx.drawImage(cell.image, sx, sy, TS, TS, ix, iy, iw, ih);
      return true;
    }
    if (assets.tiles && tileId >= 0 && tileId < 100) {
      const cell = atlasCell(assets.tiles, tileId);
      const imgH = assets.tiles.height || 512;
      if ((Math.floor(tileId / 8) + 1) * TS > imgH) return false;
      targetCtx.drawImage(cell.image, cell.x, cell.y, TS, TS, ix, iy, iw, ih);
      return true;
    }
    return false;
  }

  function evictOldest(mapObj, maxSize, batch = 80) {
    if (mapObj.size <= maxSize) return;
    let n = 0;
    for (const k of mapObj.keys()) {
      mapObj.delete(k);
      if (++n >= batch) break;
    }
  }

  function getGlowSprite(cacheKey, innerColor, midColor = null) {
    if (glowSpriteCache.has(cacheKey)) return glowSpriteCache.get(cacheKey);
    if (typeof document === "undefined") return null;
    const sz = 128;
    const half = sz * 0.5;
    const c = document.createElement("canvas");
    c.width = sz;
    c.height = sz;
    const gctx = c.getContext("2d");
    const grad = gctx.createRadialGradient(half, half, 2, half, half, half);
    grad.addColorStop(0, innerColor);
    if (midColor) grad.addColorStop(0.45, midColor);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, sz, sz);
    evictOldest(glowSpriteCache, 64, 16);
    glowSpriteCache.set(cacheKey, c);
    return c;
  }

  function drawSpriteWithOutline(targetCtx, sheet, sx, sy, sw, sh, dx, dy, dw, dh, keyTag, alpha = 1) {
    if (!sheet) return;
    if (typeof document === "undefined") {
      targetCtx.drawImage(sheet, sx, sy, sw, sh, dx, dy, dw, dh);
      return;
    }
    const cacheKey = `${keyTag}_${sx}_${sy}_${sw}_${sh}`;
    let composed = outlinedSpriteCache.get(cacheKey);
    if (!composed) {
      if (!silhouetteScratch) {
        silhouetteScratch = document.createElement("canvas");
        silhouetteScratchCtx = silhouetteScratch.getContext("2d");
      }
      if (silhouetteScratch.width < sw || silhouetteScratch.height < sh) {
        silhouetteScratch.width = Math.max(sw, silhouetteScratch.width);
        silhouetteScratch.height = Math.max(sh, silhouetteScratch.height);
      }
      const sctx = silhouetteScratchCtx;
      sctx.clearRect(0, 0, sw, sh);
      sctx.imageSmoothingEnabled = false;
      sctx.globalCompositeOperation = "source-over";
      sctx.drawImage(sheet, sx, sy, sw, sh, 0, 0, sw, sh);
      sctx.globalCompositeOperation = "source-in";
      sctx.fillStyle = "#080A12";
      sctx.fillRect(0, 0, sw, sh);
      sctx.globalCompositeOperation = "source-over";

      composed = document.createElement("canvas");
      composed.width = sw + 2;
      composed.height = sh + 2;
      const cctx = composed.getContext("2d");
      cctx.imageSmoothingEnabled = false;
      cctx.drawImage(silhouetteScratch, 0, 0, sw, sh, 0, 1, sw, sh);
      cctx.drawImage(silhouetteScratch, 0, 0, sw, sh, 2, 1, sw, sh);
      cctx.drawImage(silhouetteScratch, 0, 0, sw, sh, 1, 0, sw, sh);
      cctx.drawImage(silhouetteScratch, 0, 0, sw, sh, 1, 2, sw, sh);
      cctx.drawImage(sheet, sx, sy, sw, sh, 1, 1, sw, sh);

      evictOldest(outlinedSpriteCache, 640, 140);
      outlinedSpriteCache.set(cacheKey, composed);
    }
    const pxPad = dw / Math.max(1, sw);
    const pyPad = dh / Math.max(1, sh);
    if (alpha < 0.999) {
      targetCtx.save();
      targetCtx.globalAlpha = alpha;
      targetCtx.drawImage(composed, Math.round(dx - pxPad), Math.round(dy - pyPad), Math.round(dw + pxPad * 2), Math.round(dh + pyPad * 2));
      targetCtx.restore();
    } else {
      targetCtx.drawImage(composed, Math.round(dx - pxPad), Math.round(dy - pyPad), Math.round(dw + pxPad * 2), Math.round(dh + pyPad * 2));
    }
  }

  // ===== Transições entre terrenos (autotile 8-vizinhos) =====
  // O terreno de prioridade maior "invade" o tile vizinho com a SUA textura real
  // (não mais com blocos de cor chapada), recortado por uma borda ondulada suave
  // em degraus de 2px. A onda é função da coordenada de mundo + da linha da grade,
  // então continua sem quebra de um tile para o outro; pontas sem continuação
  // afinam até zero. Água com pedra/mármore vira um meio-fio reto de cantaria.
  const EDGE_CELL = 2;
  const EDGE_N = TS / EDGE_CELL;
  const PAVED_TERRAINS = new Set(["stone_path", "marble", "cobble", "sanctuary_cobble", "asgard_trail", "poseidon_marble", "cliff_top"]);
  const WATER_TERRAINS = new Set(["water", "glacial_water"]);
  const edgeMask = new Uint8Array(EDGE_N * EDGE_N);
  function edgeHash(a, b) {
    let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return (h & 0xffff) / 65536;
  }
  function edgeWave(along, line, base, amp) {
    const p1 = edgeHash(line, 11) * 6.283, p2 = edgeHash(line, 29) * 6.283;
    const d = base + amp * Math.sin(along * 0.094 + p1) + amp * 0.45 * Math.sin(along * 0.233 + p2);
    return Math.max(0, Math.round(d / EDGE_CELL) * EDGE_CELL);
  }
  function edgeTaper(dist) {
    const t = Math.max(0, Math.min(1, dist / 26));
    return t * t * (3 - 2 * t);
  }
  function transitionTextureGid(tx, ty, terrainName) {
    const map = currentMap;
    if (map && map.terrain && map.ground) {
      const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];
      for (const [dx, dy] of dirs) {
        const nx = tx + dx, ny = ty + dy;
        if (ny < 0 || nx < 0 || ny >= map.height || nx >= map.width) continue;
        if (map.terrain[ny] && map.terrain[ny][nx] === terrainName && map.ground[ny]) return map.ground[ny][nx];
      }
    }
    const defs = window.WorldMaps && window.WorldMaps.TERRAIN_DEFS;
    const def = defs && defs[terrainName];
    return def && def.tiles && def.tiles.length ? def.tiles[(tx * 7 + ty * 13) % def.tiles.length] : -1;
  }

  function drawTileTransitionEdges(cctx, lx, ly, edges, worldTx = lx, worldTy = ly) {
    if (!edges || edges.length === 0) return;
    const px = lx * TS;
    const py = ly * TS;
    const curTerrain = currentMap && currentMap.terrain && currentMap.terrain[worldTy] ? currentMap.terrain[worldTy][worldTx] : null;
    const curIsWater = WATER_TERRAINS.has(curTerrain);

    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const m = e.mask8 != null ? e.mask8 : ((e.bit === 1 ? 1 : 0) | (e.bit === 2 ? 4 : 0) | (e.bit === 4 ? 16 : 0) | (e.bit === 8 ? 64 : 0));
      const hasN = (m & 1) !== 0, hasNE = (m & 2) !== 0, hasE = (m & 4) !== 0, hasSE = (m & 8) !== 0;
      const hasS = (m & 16) !== 0, hasSW = (m & 32) !== 0, hasW = (m & 64) !== 0, hasNW = (m & 128) !== 0;
      const coping = curIsWater && PAVED_TERRAINS.has(e.terrain);
      const paved = PAVED_TERRAINS.has(e.terrain);
      const base = coping ? 10 : paved ? 7 : 9;
      const amp = coping ? 0 : paved ? 1.6 : 2.8;
      const wx0 = worldTx * TS, wy0 = worldTy * TS;

      // 1) máscara em células de 2px
      edgeMask.fill(0);
      const depthN = new Array(EDGE_N), depthS = new Array(EDGE_N), depthW = new Array(EDGE_N), depthE = new Array(EDGE_N);
      for (let k = 0; k < EDGE_N; k++) {
        const a = k * EDGE_CELL;
        const tapN = coping ? 1 : (hasNE || hasE ? 1 : edgeTaper(TS - a - EDGE_CELL)) * (hasNW || hasW ? 1 : edgeTaper(a));
        const tapS = coping ? 1 : (hasSE || hasE ? 1 : edgeTaper(TS - a - EDGE_CELL)) * (hasSW || hasW ? 1 : edgeTaper(a));
        const tapW = coping ? 1 : (hasSW || hasS ? 1 : edgeTaper(TS - a - EDGE_CELL)) * (hasNW || hasN ? 1 : edgeTaper(a));
        const tapE = coping ? 1 : (hasSE || hasS ? 1 : edgeTaper(TS - a - EDGE_CELL)) * (hasNE || hasN ? 1 : edgeTaper(a));
        depthN[k] = hasN ? Math.round(edgeWave(wx0 + a, worldTy * 2 + 1, base, amp) * tapN / EDGE_CELL) : 0;
        depthS[k] = hasS ? Math.round(edgeWave(wx0 + a, (worldTy + 1) * 2 + 1, base, amp) * tapS / EDGE_CELL) : 0;
        depthW[k] = hasW ? Math.round(edgeWave(wy0 + a, worldTx * 2, base, amp) * tapW / EDGE_CELL) : 0;
        depthE[k] = hasE ? Math.round(edgeWave(wy0 + a, (worldTx + 1) * 2, base, amp) * tapE / EDGE_CELL) : 0;
      }
      const cornerR = base / EDGE_CELL;
      // Cantos só-diagonais: no modo natural as pontas afinadas dos vizinhos já
      // fecham o canto (um disco aqui virava um "pixel solto"); no meio-fio fecha o quadrado.
      const corner = (cx, cy, on) => {
        if (!on || !coping) return;
        for (let j = 0; j < EDGE_N; j++) for (let k = 0; k < EDGE_N; k++) {
          const dx = Math.abs(k + 0.5 - cx), dy = Math.abs(j + 0.5 - cy);
          const inside = coping ? (dx < cornerR && dy < cornerR && dx + dy < cornerR * 2 - 1) : Math.hypot(dx, dy) < cornerR;
          if (inside) edgeMask[j * EDGE_N + k] = 1;
        }
      };
      for (let j = 0; j < EDGE_N; j++) {
        for (let k = 0; k < EDGE_N; k++) {
          if (j < depthN[k] || (EDGE_N - 1 - j) < depthS[k] || k < depthW[j] || (EDGE_N - 1 - k) < depthE[j]) edgeMask[j * EDGE_N + k] = 1;
        }
      }
      corner(EDGE_N, 0, hasNE && !hasN && !hasE);
      corner(EDGE_N, EDGE_N, hasSE && !hasS && !hasE);
      corner(0, EDGE_N, hasSW && !hasS && !hasW);
      corner(0, 0, hasNW && !hasN && !hasW);

      const at = (k, j) => (k < 0 || j < 0 || k >= EDGE_N || j >= EDGE_N) ? -1 : edgeMask[j * EDGE_N + k];
      cctx.save();

      // 2) sombra / espuma do lado do terreno mais baixo (anéis de 1 e 2 células)
      const outer1 = coping ? "rgba(4, 18, 40, 0.42)" : curIsWater ? "rgba(205, 240, 255, 0.34)" : "rgba(22, 16, 8, 0.26)";
      const outer2 = coping ? "rgba(4, 18, 40, 0.20)" : curIsWater ? "rgba(6, 24, 48, 0.16)" : "rgba(22, 16, 8, 0.10)";
      for (let j = 0; j < EDGE_N; j++) {
        for (let k = 0; k < EDGE_N; k++) {
          if (edgeMask[j * EDGE_N + k]) continue;
          const n1 = at(k, j - 1) === 1 || at(k - 1, j) === 1 || at(k + 1, j) === 1 || at(k, j + 1) === 1;
          if (n1) { cctx.fillStyle = outer1; cctx.fillRect(px + k * EDGE_CELL, py + j * EDGE_CELL, EDGE_CELL, EDGE_CELL); continue; }
          const n2 = at(k, j - 2) === 1 || at(k - 2, j) === 1 || at(k + 2, j) === 1 || at(k, j + 2) === 1 ||
            at(k - 1, j - 1) === 1 || at(k + 1, j - 1) === 1 || at(k - 1, j + 1) === 1 || at(k + 1, j + 1) === 1;
          if (n2) { cctx.fillStyle = outer2; cctx.fillRect(px + k * EDGE_CELL, py + j * EDGE_CELL, EDGE_CELL, EDGE_CELL); }
        }
      }

      // 3) textura real do terreno invasor, recortada pela máscara (runs horizontais)
      cctx.beginPath();
      let any = false;
      for (let j = 0; j < EDGE_N; j++) {
        let k = 0;
        while (k < EDGE_N) {
          if (!edgeMask[j * EDGE_N + k]) { k++; continue; }
          const s = k;
          while (k < EDGE_N && edgeMask[j * EDGE_N + k]) k++;
          cctx.rect(px + s * EDGE_CELL, py + j * EDGE_CELL, (k - s) * EDGE_CELL, EDGE_CELL);
          any = true;
        }
      }
      if (any) {
        cctx.save();
        cctx.clip();
        const gid = transitionTextureGid(worldTx, worldTy, e.terrain);
        if (!(gid >= 0 && drawAtlasTile(cctx, gid, px, py, TS, TS))) {
          cctx.fillStyle = e.color;
          cctx.fillRect(px, py, TS, TS);
        }
        if (coping) {
          // meio-fio de cantaria: pedra mais clara + junta escura colada ao piso
          cctx.fillStyle = "rgba(255, 246, 222, 0.24)";
          cctx.fillRect(px, py, TS, TS);
          cctx.fillStyle = "rgba(70, 58, 40, 0.38)";
          if (hasN) cctx.fillRect(px, py, TS, 1);
          if (hasS) cctx.fillRect(px, py + TS - 1, TS, 1);
          if (hasW) cctx.fillRect(px, py, 1, TS);
          if (hasE) cctx.fillRect(px + TS - 1, py, 1, TS);
        }
        cctx.restore();
      }

      // 4) filete de luz na beirada do terreno invasor (bisel do meio-fio na água)
      cctx.fillStyle = e.highlight || e.color;
      cctx.globalAlpha = coping ? 0.7 : 0.32;
      for (let j = 0; j < EDGE_N; j++) {
        for (let k = 0; k < EDGE_N; k++) {
          if (!edgeMask[j * EDGE_N + k]) continue;
          if (at(k, j + 1) === 0 || at(k + 1, j) === 0 || at(k - 1, j) === 0 || at(k, j - 1) === 0) {
            cctx.fillRect(px + k * EDGE_CELL, py + j * EDGE_CELL, EDGE_CELL, EDGE_CELL);
          }
        }
      }
      cctx.restore();
    }
  }

  function clearMapChunks() {
    mapChunkCache.clear();
  }

  // ===== Peças dos atlas do remake (web-export/js/remakePieces.js) =====
  // Carregadas sob demanda só para os mapas compactos que as usam.
  const remakeAtlasImgs = {};
  function ensureRemakeAtlases(map) {
    const RP = window.RemakePieces;
    if (!RP || !map || !map.remake || typeof Image === "undefined") return;
    for (const slug of map.remake.atlases || []) {
      if (remakeAtlasImgs[slug]) continue;
      const meta = RP.ATLASES[slug];
      if (!meta) { console.warn(`[Remake] Atlas desconhecido: ${slug}`); continue; }
      const img = new Image();
      remakeAtlasImgs[slug] = { img, ready: false };
      img.onload = () => { remakeAtlasImgs[slug].ready = true; clearMapChunks(); scheduleMinimapRebuild(); };
      img.onerror = () => console.warn(`[Remake] Falha ao carregar ${meta.image}`);
      img.src = `${meta.image}?v=20261129-mapas2`;
    }
  }
  function remakeImg(slug) {
    const a = remakeAtlasImgs[slug];
    return a && a.ready ? a.img : null;
  }
  /** Desenha uma peça com âncora no pé (footX, footY). */
  function drawRemakeObject(c, o) {
    const RP = window.RemakePieces;
    const p = RP && RP.get(o.id);
    const img = p && remakeImg(p.atlas);
    if (!img) return false;
    const s = o.s || 1;
    const dw = p.w * s, dh = p.h * s;
    const left = o.x - p.ax * s, top = o.y - p.ay * s;
    if (o.flip) {
      c.save();
      c.translate(o.x * 2, 0);
      c.scale(-1, 1);
      // espelha em torno da âncora (o.x): a mesma colisão calculada em compactMaps.obj
      c.drawImage(img, p.x, p.y, p.w, p.h, Math.round(left), Math.round(top), Math.round(dw), Math.round(dh));
      c.restore();
    } else {
      c.drawImage(img, p.x, p.y, p.w, p.h, Math.round(left), Math.round(top), Math.round(dw), Math.round(dh));
    }
    return true;
  }
  function drawRemakeFloor(c, cell, dx, dy) {
    const RP = window.RemakePieces;
    const p = RP && RP.get(cell.id);
    const img = p && remakeImg(p.atlas);
    if (!img) return;
    if (cell.rot) {
      c.save();
      c.translate(dx + TS / 2, dy + TS / 2);
      c.rotate((cell.rot * Math.PI) / 180);
      c.drawImage(img, p.x, p.y, p.w, p.h, -TS / 2, -TS / 2, TS, TS);
      c.restore();
    } else {
      c.drawImage(img, p.x, p.y, p.w, p.h, dx, dy, TS, TS);
    }
  }

  function getOrBakeChunk(cx, cy) {
    if (!currentMap) return null;
    const key = `${currentMap.id}:${cx},${cy}:${showGridDebug ? 1 : 0}`;
    const existing = mapChunkCache.get(key);
    if (existing) {
      mapChunkCache.delete(key);
      mapChunkCache.set(key, existing);
      return existing;
    }

    const x0 = cx * CHUNK_TILES;
    const y0 = cy * CHUNK_TILES;
    const cw = Math.min(CHUNK_TILES, currentMap.width - x0);
    const ch = Math.min(CHUNK_TILES, currentMap.height - y0);
    if (cw <= 0 || ch <= 0) return null;

    const chunkCanvas = document.createElement("canvas");
    chunkCanvas.width = cw * TS;
    chunkCanvas.height = ch * TS;
    const cctx = chunkCanvas.getContext("2d", { alpha: false });
    cctx.imageSmoothingEnabled = false;

    const tallProps = [];
    const canopies = [];
    const waterTiles = [];
    const pulseTiles = [];
    const desat = activeTheme && activeTheme.palette && typeof activeTheme.palette.groundDesaturate === "number"
      ? activeTheme.palette.groundDesaturate
      : 1;

    for (let ly = 0; ly < ch; ly++) {
      const ty = y0 + ly;
      for (let lx = 0; lx < cw; lx++) {
        const tx = x0 + lx;
        const gid = currentMap.ground[ty][tx];
        // Camada 1: Terreno base (sem troca cara de ctx.filter por tile para evitar travamentos)
        drawAtlasTile(cctx, gid, lx * TS, ly * TS, TS, TS);
        if ((gid >= 218 && gid <= 221) || (gid >= 249 && gid <= 252)) {
          waterTiles.push({ tx, ty, gid });
        } else if (gid === 150) {
          pulseTiles.push({ tx, ty, gid, kind: "lava" });
        }
        // Camada 2: Detalhes de chão sem colisão (mosaicos, flores, pedrinhas, pontes, escadarias, portais)
        if (currentMap.groundDecor && currentMap.groundDecor[ty]) {
          const gdid = currentMap.groundDecor[ty][tx];
          if (gdid >= 0) {
            drawAtlasTile(cctx, gdid, lx * TS, ly * TS, TS, TS);
            if (gdid === 103 || gdid === 112 || gdid === 127 || gdid === 146 || gdid === 336 || gdid === 344) {
              pulseTiles.push({ tx, ty, gid: gdid, kind: "rune" });
            }
          }
        }
        // Camada 2b: Chão do remake (tapetes, medalhões, lajotas dos atlas)
        if (currentMap.remake && currentMap.remake.floor && currentMap.remake.floor[ty] && currentMap.remake.floor[ty][tx]) {
          drawRemakeFloor(cctx, currentMap.remake.floor[ty][tx], lx * TS, ly * TS);
        }
        // Camada 3: Transições orgânicas por autotile 8-vizinhos
        if (currentMap.transitions && currentMap.transitions[ty] && currentMap.transitions[ty][tx]) {
          drawTileTransitionEdges(cctx, lx, ly, currentMap.transitions[ty][tx], tx, ty);
        }
        // Camada 6 (base): Sombra suave de borda (não escurece o tile inteiro!)
        if (currentMap.shadows && currentMap.shadows[ty] && currentMap.shadows[ty][tx] > 0) {
          const shA = Math.min(0.24, currentMap.shadows[ty][tx] * 0.85);
          cctx.fillStyle = `rgba(6, 8, 12, ${shA.toFixed(2)})`;
          cctx.fillRect(lx * TS, ly * TS, TS, Math.round(TS * 0.34));
          cctx.fillRect(lx * TS, ly * TS, Math.round(TS * 0.28), TS);
        }
        // Camada 4: Estruturas modulares
        const sid = currentMap.structures && currentMap.structures[ty] ? currentMap.structures[ty][tx] : -1;
        if (sid >= 0) {
          if (sid === 113 || sid === 141 || sid === 159 || sid === 161 || sid === 170 || sid === 176 || sid === 408) {
            pulseTiles.push({ tx, ty, gid: sid, kind: "fire" });
          }
          if (TALL_PROPS.has(sid)) {
            tallProps.push({ tx, ty, pid: sid, y: (ty + 1) * TS - 6, gridAligned: GRID_ALIGNED_TILES.has(sid) });
          } else {
            drawAtlasTile(cctx, sid, lx * TS, ly * TS, TS, TS);
          }
        }
        // Camada 5: Objetos / Props
        const pid = currentMap.props[ty][tx];
        if (pid >= 0) {
          if (pid === 113 || pid === 141 || pid === 159 || pid === 161 || pid === 170 || pid === 176 || pid === 408) {
            pulseTiles.push({ tx, ty, gid: pid, kind: "fire" });
          }
          if (TALL_PROPS.has(pid)) {
            tallProps.push({ tx, ty, pid, y: (ty + 1) * TS - 6, gridAligned: GRID_ALIGNED_TILES.has(pid) });
          } else {
            drawAtlasTile(cctx, pid, lx * TS, ly * TS, TS, TS);
          }
        }
        // Camada 7: Overlay (telhados, copas de árvores, topo de muros, bordas de penhasco)
        const ovLayer = currentMap.overlay || currentMap.canopy;
        if (ovLayer && ovLayer[ty]) {
          const cid = ovLayer[ty][tx];
          // A oliveira já contém a copa completa no sprite ordenado por Y.
          // Repeti-la sobre todos os personagens quebraria a passagem à frente.
          if (cid >= 0 && !(cid === 330 && (sid === 329 || pid === 329))) {
            const isAlignedOv = GRID_ALIGNED_TILES.has(cid) || (cid >= 1100 && GRID_ALIGNED_TILES.has(cid - 1000));
            canopies.push({ tx, ty, cid, gridAligned: isAlignedOv });
          }
        }
        if (showGridDebug) {
          cctx.strokeStyle = "rgba(255,255,255,0.14)";
          cctx.strokeRect(lx * TS, ly * TS, TS, TS);
        }
      }
    }

    // Objetos do remake no nível do chão (decalques sob os personagens)
    if (currentMap.remake && Array.isArray(currentMap.remake.objects)) {
      const ox0 = x0 * TS, oy0 = y0 * TS, ox1 = ox0 + cw * TS, oy1 = oy0 + ch * TS;
      cctx.save();
      cctx.translate(-ox0, -oy0);
      for (const o of currentMap.remake.objects) {
        if (o.layer !== "ground") continue;
        const b = o.bbox;
        if (b.x > ox1 || b.y > oy1 || b.x + b.w < ox0 || b.y + b.h < oy0) continue;
        drawRemakeObject(cctx, o);
      }
      cctx.restore();
    }

    const entry = { canvas: chunkCanvas, x: x0 * TS, y: y0 * TS, w: cw * TS, h: ch * TS, tallProps, canopies, waterTiles, pulseTiles };
    mapChunkCache.set(key, entry);
    while (mapChunkCache.size > mapChunkBudget) mapChunkCache.delete(mapChunkCache.keys().next().value);
    return entry;
  }

  let canvas = null;
  let ctx = null;
  let minimapCanvas = null;
  let minimapCtx = null;
  let minimapBaseCanvas = null;
  let minimapZoomLocal = false; // false (padrão) = mapa inteiro; true = radar local ao redor do jogador
  let lastViewRect = null; // área visível da câmera (px de mundo), desenhada como moldura no minimapa
  let state = null;
  let currentMap = null;
  let regionFade = 0;
  let uiSyncCb = null;
  // Torre do Abismo (js/riftRuntime.js): criada no init()
  let rift = null;
  let relicFx = null; // Relíquia da Torre equipada (relicEffects.js), só PvE
  let riftLabelFn = null;
  let promptCb = null;
  let npcInteractCb = null;

  const camera = { x: 0, y: 0, zoom: 1.2, minZoom: 1.0, maxZoom: 1.8, shakeTimer: 0, shakeAmp: 0 };

  function triggerCameraShake(amp = 4, dur = 0.2) {
    camera.shakeAmp = Math.max(camera.shakeAmp, amp);
    camera.shakeTimer = Math.max(camera.shakeTimer, dur);
  }

  let qualityMode = "auto";
  let effectiveDpr = 1;
  let pixelScale = 0; // 0 = escolha automática; sempre inteiro em pixels físicos
  let postProcessing = true;
  let fpsCounter = 60;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let fpsBadgeEl = null;
  let minimapAccum = 0;
  let zonesConfig = null;
  let zonesGlobalCfg = {
    globalActiveMonsterCap: 280,
    cullUpdateRadiusTiles: 24,
    cullRenderRadiusTiles: 16,
    safePlayerRadiusTiles: 6,
    maxSimultaneousAttackers: 3,
    respawnSecMin: 15,
    respawnSecMax: 40
  };

  function setZonesConfig(zCfg) {
    zonesConfig = zCfg || null;
    if (zCfg && zCfg.globalConfig) {
      zonesGlobalCfg = Object.assign({}, zonesGlobalCfg, zCfg.globalConfig);
    }
  }

  // Input estado
  const keys = new Set();
  const joystick = { active: false, dx: 0, dy: 0 };
  let moveTarget = null; // Clique manual do jogador
  let botMoveTarget = null; // Movimento comandado pelo BotManager
  let combatChaseTarget = null; // Perseguição automática (Modo Chase)
  let activePinchDist = 0;
  const activePointers = new Map();

  // Entidade Jogador
  const player = {
    x: 19 * TS + 32,
    y: 18 * TS + 32,
    vx: 0,
    vy: 0,
    facing: 0, // 0=Down, 1=Up, 2=Left, 3=Right
    radius: 18,
    hp: 210,
    maxHp: 210,
    cosmo: 100,
    maxCosmo: 100,
    walkTime: 0,
    attackTimer: 0,
    attackAnim: 0,
    attackAnimDur: 0.28,
    atkSeq: 0, // cada golpe incrementa; os outros jogadores veem o golpe 1x
    hitFlash: 0,
    invulnTimer: 0,
    shieldTimer: 0,
    shieldMitigation: 0.45,
    seventhSenseTimer: 0,
    seventhSenseAtkMult: 1.45,
    seventhSenseSpeedMult: 1.25,
    charBuffTimer: 0,
    charBuffElapsed: 0,
    charBuffFadeTimer: 0,
    charBuffCooldown: 0,
    charBuffId: null,
    charBuffParticleAcc: 0,
    phoenixReviveUsed: false,
    moving: false,
    sprinting: false
  };

  let combatDebug = false;
  function toggleCombatDebug(force) {
    combatDebug = typeof force === "boolean" ? force : !combatDebug;
    if (window.GameLog) {
      window.GameLog(`[DEBUG COMBATE] ${combatDebug ? "ATIVADO (F9)" : "DESATIVADO"}`, "info");
    }
    if (combatDebug) skillTimeline.length = 0;
    return combatDebug;
  }

  // ETAPA 5: linha do tempo de tempo das skills (só grava em modo depuração)
  const MAX_TIMELINE = 400;
  const skillTimeline = [];
  let debugElapsed = 0;
  function recordSkillTimeline(evt) {
    if (!combatDebug) return;
    if (skillTimeline.length >= MAX_TIMELINE) skillTimeline.shift();
    skillTimeline.push({ t: debugElapsed, idx: evt.idx, phase: evt.phase, type: evt.type || null });
  }

  let lastCombatAt = 0;

  function markCombat() {
    const prevCombatAt = lastCombatAt;
    lastCombatAt = Date.now();
    // Recarrega os charges de revive por combate (Casa de Sagitário) ao iniciar um novo combate
    if (window.HousesSystem && typeof window.HousesSystem.beginCombat === "function" && state) {
      if (!state.houses || !state.houses._revive || (Date.now() - prevCombatAt) > 8000) {
        try { window.HousesSystem.beginCombat(state); } catch (_) {}
      }
    }
  }

  function isInCombat() {
    if (window.CharacterManager) {
      return window.CharacterManager.isInCombat(Date.now(), lastCombatAt);
    }
    return lastCombatAt > 0 && (Date.now() - lastCombatAt) < 4000;
  }

  let monsters = [];
  let groundDrops = [];
  let selectedMonsterId = null;
  let selectedPeerKey = null;
  const seenPeerFxIds = new Set();
  let peerPlayers = [];
  const SA = window.SaintAnim || null;
  const SE = window.SkillEffects || null;
  // Essência dos monstros (mobEssence.js + data/essences.json): mecânica única por mob/chefe
  const ESS = window.MobEssence || null;
  /** Estado da Essência do monstro nesta vida (criado sob demanda). */
  function essOf(m) {
    if (!ESS || !m || m.isTrainer || m.isRift) return null;
    if (m.essRt === undefined) m.essRt = ESS.createRuntime(m);
    return m.essRt;
  }
  /** Debuffs da Essência no jogador: quebra-armadura (pilhas) e veneno. */
  const essPlayer = { defStacks: [], dotLeft: 0, dotRate: 0, dotTextT: 0 };
  function essDefMult() {
    if (!essPlayer.defStacks.length) return 1;
    return Math.max(0.6, 1 - essPlayer.defStacks.reduce((a, d) => a + d.pct, 0));
  }
  function tickEssPlayer(dt) {
    for (let i = essPlayer.defStacks.length - 1; i >= 0; i--) {
      essPlayer.defStacks[i].t -= dt;
      if (essPlayer.defStacks[i].t <= 0) essPlayer.defStacks.splice(i, 1);
    }
    if (essPlayer.dotLeft > 0 && player.hp > 1) {
      // Veneno nunca mata: para em 1 de HP
      const d = Math.min(essPlayer.dotLeft, essPlayer.dotRate * dt, player.hp - 1);
      essPlayer.dotLeft -= d;
      player.hp -= d;
      essPlayer.dotTextT -= dt;
      if (essPlayer.dotTextT <= 0 && d > 0) {
        essPlayer.dotTextT = 1.0;
        spawnFloatingText(player.x + 14, player.y - 38, `☠ -${Math.max(1, Math.round(essPlayer.dotRate))}`, "#9ccc65", 0.8);
      }
    } else if (essPlayer.dotLeft > 0) {
      essPlayer.dotLeft = 0;
    }
  }
  function clearEssPlayer() {
    essPlayer.defStacks.length = 0;
    essPlayer.dotLeft = 0;
    essPlayer.dotRate = 0;
  }
  const peerTracks = new Map(); // key -> trilha de posições (horário do servidor)
  const serverClock = SA ? SA.createClock() : { observe() {}, now: () => Date.now() };

  // Auras de buff (atlas único buff_auras.png). Só visual.
  const BAF = window.BuffAuraFx || null;
  function buffAtlas() {
    return BAF && assets && assets.buffAuras ? assets.buffAuras : null;
  }
  /** Efeito de estado do jogador (revive/invulnerável/escudo), sem mexer na lógica. */
  function playerStatusFx() {
    if (player.invulnTimer > 0 && player.invulnFx) {
      return { id: player.invulnFx, alpha: Math.min(1, player.invulnTimer / 0.35) };
    }
    if (player.shieldTimer > 0) return { id: player.shieldFx || "crystal", alpha: Math.min(1, player.shieldTimer / 0.35) };
    return null;
  }

  /** Estados dos efeitos de skill sobre o monstro: atordoado, enfraquecido, marcas. */
  function drawMonsterEffectMarks(m) {
    if (!(m.stunTimer > 0 || m.weakenTimer > 0 || m.markStacks > 0)) return;
    const headY = m.y - (m.isBoss ? 100 : 82);
    ctx.save();
    if (m.stunTimer > 0) {
      const t = envTime * 5;
      for (let i = 0; i < 3; i++) {
        const a = t + i * (Math.PI * 2 / 3);
        ctx.fillStyle = i % 2 ? "#fff59d" : "#ffeb3b";
        ctx.beginPath();
        ctx.arc(m.x + Math.cos(a) * 13, headY + 8 + Math.sin(a) * 4, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (m.weakenTimer > 0) {
      ctx.globalAlpha = 0.55 + 0.25 * Math.sin(envTime * 6);
      ctx.strokeStyle = "#ba68c8";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(m.x, m.y + 4, 20, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (m.markStacks > 0) {
      const n = m.markStacks;
      const max = Math.max(n, m.markMax || 5);
      for (let i = 0; i < max; i++) {
        const x = m.x + (i - (max - 1) / 2) * 7;
        ctx.fillStyle = i < n ? "#ff1744" : "rgba(0,0,0,0.45)";
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, headY - 3);
        ctx.lineTo(x + 3, headY + 1);
        ctx.lineTo(x, headY + 5);
        ctx.lineTo(x - 3, headY + 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Inicia a animação de golpe: dura no máximo 85% do intervalo, então o combo "respira". */
  function startAttackAnim(base, interval) {
    const dur = SA ? SA.attackDuration(interval, base) : base;
    player.attackAnim = dur;
    player.attackAnimDur = dur;
    player.atkSeq = (player.atkSeq + 1) % 2147483647;
  }
  let nearbyNpc = null;
  let nearbyPortal = null;
  let nearbySignpost = null;
  let portalCooldown = 0;
  let portalTouchLock = null;

  // Pools pré-alocados (desempenho)
  const MAX_PARTICLES = 80;
  const particlePool = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 3, color: "#52c4ff"
  }));
  const MAX_TEXTS = 32;
  const floatingTexts = Array.from({ length: MAX_TEXTS }, () => ({
    active: false, x: 0, y: 0, vy: -32, life: 0, text: "", color: "#fff", scale: 1
  }));
  const projectiles = [];
  const beamArcs = [];
  const fxBursts = [];
  const skillCooldowns = Array(6).fill(0);
  // State machine de lançamento (ETAPA 2): PREPARAÇÃO -> IMPACTO -> RECUPERAÇÃO
  // Um slot com cast ativo bloqueia disparos repetidos; heavy em andamento bloqueia outros heavies.
  const skillCasts = Array(6).fill(null);

  // Multiplicadores de buff (ETAPA 3): Cosmo Ardente (charBuff) e Sétimo Sentido.
  function getBuffRuntime() {
    const stats = getComputedStats();
    const timing = window.SkillSystem ? (window.SkillSystem.getConfig() && window.SkillSystem.getConfig().timing) : null;
    const bm = (timing && timing.buffMults) || { attackSpeed: 0.2, cooldownReduction: 0.2 };
    let atkSpeedMult = Math.max(0.5, Number(stats.attackSpeedMult || 1));
    let cdMult = 1;
    const ssOn = player.seventhSenseTimer > 0;
    const cbOn = player.charBuffTimer > 0;
    if (ssOn) {
      atkSpeedMult *= Number(player.seventhSenseSpeedMult || 1.25);
      cdMult *= 1 - Number(bm.cooldownReduction || 0.2);
    }
    if (cbOn) {
      atkSpeedMult *= 1 + Number(bm.attackSpeed || 0.2);
      cdMult *= 1 - Number(bm.cooldownReduction || 0.2);
    }
    const pzSpeed = getProezaFx() ? getProezaFx().atkSpeedBuffMult() : 1;
    if (pzSpeed > 1) atkSpeedMult *= pzSpeed;
    return { cdMult, atkSpeedMult };
  }

  // Intervalo do Golpe Básico (s): progressivo com a Velocidade de Ataque total —
  // skill de treino "Vel. de Ataque" × talentos/meta × buffs ativos (Cosmo Ardente,
  // Sétimo Sentido). Mesma fórmula em CombatManager.getBasicAttackIntervalSec.
  function getBasicAttackIntervalSec() {
    const CM = window.CombatManager;
    const mult = getBuffRuntime().atkSpeedMult;
    if (CM && CM.getBasicAttackIntervalSec) return CM.getBasicAttackIntervalSec(state.saintId, mult);
    return Math.max(0.30, 0.90 / Math.max(0.5, mult));
  }

  // Sobra do frame em que o golpe ficou pronto (timer já negativo): descontada do
  // próximo intervalo para o ritmo real não perder ~meio frame a cada golpe.
  function carryAttackOvershoot() {
    return Math.max(-0.05, Math.min(0, Number(player.attackTimer) || 0));
  }

  function isHeavyCastActive() {
    for (const c of skillCasts) {
      if (c && c.isHeavy && (c.phase === "windup" || c.phase === "impact" || c.phase === "recovery")) return true;
    }
    return false;
  }

  // Processa a sequência de lançamento: PREPARAÇÃO -> IMPACTO -> RECUPERAÇÃO.
  // O dano/efeito é aplicado apenas no frame de IMPACTO (após a preparação).
  function updateSkillCasts(dt) {
    for (let i = 0; i < skillCasts.length; i++) {
      const c = skillCasts[i];
      if (!c) continue;
      c.timer -= dt;
      if (c.timer <= 0) {
        if (c.phase === "windup") {
          applySkillImpact(c.idx, c.skill, c.chainMult, c.skillMapScale);
          recordSkillTimeline({ idx: c.idx, phase: "impact", type: c.timing.type });
          c.phase = "recovery";
          c.timer = c.timing.effectDur;
        } else if (c.phase === "recovery") {
          recordSkillTimeline({ idx: c.idx, phase: "recovery-end", type: c.timing.type });
          skillCasts[i] = null;
        }
      }
    }
  }

  // Apenas linhas cujo sprite na folha é um projétil horizontal apontando para a direita (angle = 0)
  const DIRECTIONAL_FX_ROWS = {
    seiya: new Set([0, 1, 6]),
    dragon: new Set([0, 4]),
    cygnus: new Set([0, 1, 6]),
    andromeda: new Set([0, 2, 4, 6]),
    phoenix: new Set([5, 6])
  };

  function isDirectionalFx(fxSheet, fxRow, skillObj) {
    if (skillObj && typeof skillObj.rotateByAngle === "boolean") return skillObj.rotateByAngle;
    const set = DIRECTIONAL_FX_ROWS[fxSheet];
    return Boolean(set && set.has(Number(fxRow)));
  }

  function spawnBeamArc(x1, y1, x2, y2, color, width = 6, life = 0.22) {
    beamArcs.push({ x1, y1, x2, y2, color: color || "#52c4ff", width, life, maxLife: life });
    if (beamArcs.length > 24) beamArcs.shift();
  }

  function getSaintDef() {
    if (window.CharacterManager) {
      const ch = window.CharacterManager.getCharacterDef(state.saintId);
      if (ch) return ch;
    }
    return C.SAINTS.find((s) => s.id === state.saintId) || C.SAINTS[0];
  }

  const CHAR_BUFF_DEFS = {
    pegasus: {
      id: "pegasus",
      name: "Cosmos de Pégaso",
      icon: "☄️",
      color: "#52c4ff",
      rgb: "82, 196, 255",
      atkMult: 1.18,
      defMult: 1.05,
      critBonus: 0.08,
      speedMult: 1.15,
      desc: "+18% ATK, +8% Crítico, +15% Velocidade (30s)"
    },
    dragon: {
      id: "dragon",
      name: "Escudo de Rozan",
      icon: "🐉",
      color: "#4de89f",
      rgb: "77, 232, 159",
      atkMult: 1.10,
      defMult: 1.28,
      dmgReductionBonus: 0.12,
      speedMult: 1.05,
      desc: "+28% DEF, -12% Dano Recebido, +10% ATK (30s)"
    },
    cygnus: {
      id: "cygnus",
      name: "Aurora Boreal",
      icon: "❄️",
      color: "#9ae5ff",
      rgb: "154, 229, 255",
      atkMult: 1.16,
      defMult: 1.05,
      skillDmgBonus: 0.16,
      critBonus: 0.05,
      speedMult: 1.10,
      desc: "+16% ATK, +16% Dano de Skills, +10% Vel. (30s)"
    },
    andromeda: {
      id: "andromeda",
      name: "Nebulosa Protetora",
      icon: "⛓️",
      color: "#ff80b5",
      rgb: "255, 128, 181",
      atkMult: 1.12,
      defMult: 1.16,
      lifeStealBonus: 0.06,
      speedMult: 1.10,
      desc: "+12% ATK, +16% DEF, +6% Roubo de Vida (30s)"
    },
    phoenix: {
      id: "phoenix",
      name: "Asas da Fênix",
      icon: "🔥",
      color: "#ff9b42",
      rgb: "255, 155, 66",
      atkMult: 1.24,
      defMult: 1.0,
      critBonus: 0.10,
      critDmgBonus: 0.25,
      speedMult: 1.14,
      desc: "+24% ATK, +10% Crítico, +25% Dano Crítico (30s)"
    }
  };

  function getCharacterBuffDef(charId = null) {
    const id = charId || (state && state.saintId) || "pegasus";
    return CHAR_BUFF_DEFS[id] || CHAR_BUFF_DEFS.pegasus;
  }

  let auraDebugCrosshair = false;
  const AURA_CELL = 144;
  const prebakedAuraCache = new Map();
  const COSMO_AURA_SPECS = {
    pegasus: {
      assetKey: "pegasus",
      ax: 128,
      // A fonte tem uma silhueta vertical: sua base deve coincidir com os pés,
      // não com o centro da célula. Menor e sempre atrás do cavaleiro.
      ay: 165,
      sizeMult: 1.22,
      steadySize: true,
      backOnly: true,
      noDetachedParticles: true,
      backAlpha: 0.76,
      additiveAlpha: 0.08,
      rotateSec: 0,
      pulseMin: 0.99,
      pulseMax: 1.01,
      particleColors: ["#e3f2fd", "#64b5f6", "#ffd54f"]
    },
    dragon: {
      assetKey: "dragon",
      ax: 130,
      ay: 134,
      sizeMult: 2.05,
      rotateSec: 0,
      pulseMin: 0.99,
      pulseMax: 1.01,
      particleColors: ["#00e676", "#69f0ae", "#b9f6ca"]
    },
    cygnus: {
      assetKey: "cygnus",
      ax: 128,
      ay: 135,
      sizeMult: 1.98,
      rotateSec: 0,
      pulseMin: 0.99,
      pulseMax: 1.01,
      particleColors: ["#e1f5fe", "#80deea", "#40c4ff"]
    },
    andromeda: {
      assetKey: "andromeda",
      ax: 130,
      ay: 130,
      sizeMult: 1.98,
      rotateSec: 0,
      pulseMin: 0.99,
      pulseMax: 1.01,
      particleColors: ["#ff80ab", "#f48fb1", "#ea80fc"]
    },
    phoenix: {
      assetKey: "phoenix",
      ax: 128,
      ay: 146,
      sizeMult: 2.24,
      rotateSec: 0, // Não girar a do Ikki: as asas devem ficar sempre para cima
      pulseMin: 0.98,
      pulseMax: 1.02,
      particleColors: ["#ff5722", "#ff9100", "#ffd54f"]
    }
  };

  function getPrebakedAura(charId, rawImg, spec) {
    if (!rawImg || typeof document === "undefined") return null;
    const cached = prebakedAuraCache.get(charId);
    if (cached && cached.raw === rawImg) return cached;

    const total = AURA_CELL * 4;
    const backCanvas = document.createElement("canvas");
    backCanvas.width = total;
    backCanvas.height = total;
    const bctx = backCanvas.getContext("2d");
    bctx.imageSmoothingEnabled = false;
    bctx.drawImage(rawImg, 0, 0, rawImg.width || 1024, rawImg.height || 1024, 0, 0, total, total);

    // Realça saturação e vivacidade das cores preservando transparência (1x no carregamento)
    try {
      const imgData = bctx.getImageData(0, 0, total, total);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a < 6) continue;
        let r = d[i];
        let g = d[i + 1];
        let b = d[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        // Boost de saturação (+40%) + brilho controlado (+16%) sem estourar branco
        r = lum + (r - lum) * 1.42;
        g = lum + (g - lum) * 1.42;
        b = lum + (b - lum) * 1.42;
        d[i] = Math.max(0, Math.min(255, r * 1.14));
        d[i + 1] = Math.max(0, Math.min(255, g * 1.14));
        d[i + 2] = Math.max(0, Math.min(255, b * 1.14));
        d[i + 3] = Math.min(255, Math.round(a * 1.12));
      }
      bctx.putImageData(imgData, 0, 0);
    } catch (_) {}

    // Camada frontal suavizada no centro do personagem para destacar o anel sem apagar o cavaleiro
    const frontCanvas = document.createElement("canvas");
    frontCanvas.width = total;
    frontCanvas.height = total;
    const fctx = frontCanvas.getContext("2d");
    fctx.drawImage(backCanvas, 0, 0);
    try {
      const fData = fctx.getImageData(0, 0, total, total);
      const fd = fData.data;
      const cellAx = (spec.ax / 256) * AURA_CELL;
      const cellAy = (spec.ay / 256) * AURA_CELL;
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const ox = col * AURA_CELL;
          const oy = row * AURA_CELL;
          for (let ly = 0; ly < AURA_CELL; ly++) {
            const dy = (ly - cellAy) / 28;
            if (Math.abs(dy) > 1.1) continue;
            for (let lx = 0; lx < AURA_CELL; lx++) {
              const dx = (lx - cellAx) / 21;
              const dist2 = dx * dx + dy * dy;
              if (dist2 < 1.0) {
                const idx = ((oy + ly) * total + (ox + lx)) * 4 + 3;
                const keep = Math.max(0.06, dist2 * dist2 * 0.45);
                fd[idx] = Math.round(fd[idx] * keep);
              }
            }
          }
        }
      }
      fctx.putImageData(fData, 0, 0);
    } catch (_) {}

    const entry = { raw: rawImg, backCanvas, frontCanvas };
    prebakedAuraCache.set(charId, entry);
    return entry;
  }

  function getCharacterBuffStatus() {
    const def = getCharacterBuffDef();
    return {
      ...def,
      active: player.charBuffTimer > 0,
      remainingSec: Math.max(0, player.charBuffTimer),
      durationSec: 30,
      cooldownSec: Math.max(0, player.charBuffCooldown),
      maxCooldownSec: 60
    };
  }

  function triggerCharacterBuff() {
    if (!state) return false;
    const def = getCharacterBuffDef();
    if (player.charBuffTimer > 0) {
      return false;
    }
    if (player.charBuffCooldown > 0) {
      const rem = Math.ceil(player.charBuffCooldown);
      spawnFloatingText(player.x, player.y - 54, `Buff em recarga (${rem}s)`, "#ffb74d", 0.92);
      return false;
    }
    player.charBuffTimer = 30.0;
    player.charBuffElapsed = 0;
    player.charBuffFadeTimer = 0;
    player.charBuffCooldown = 0; // Recarga de 60s conta a partir do fim do buff
    player.charBuffParticleAcc = 0;
    player.charBuffId = def.id;
    const bodyCx = Math.round(player.x);
    const bodyCy = Math.round(player.y - 37);
    if (!buffAtlas() && !COSMO_AURA_SPECS[def.id]?.noDetachedParticles) emitParticles(bodyCx, bodyCy, def.color, 20);
    if (!COSMO_AURA_SPECS[def.id]) {
      spawnFxBurst(player.x, player.y - 20, 1, "fx", 96, {
        followPlayer: true,
        offsetY: -22,
        shockwaveColor: def.color,
        shockwaveRadius: 68
      });
    }
    spawnFloatingText(player.x, player.y - 62, `✦ ${def.name.toUpperCase()}! (30s)`, def.color, 1.15);
    if (window.GameLog) {
      window.GameLog(`✦ Buff ativado: ${def.name} — ${def.desc}`, "info");
    }
    if (uiSyncCb) uiSyncCb();
    return true;
  }

  let computedStatsCache = { sig: "", at: 0, val: null };

  /** Penalidade global por peças de armadura quebradas (5% por peça, máx. 25%). */
  function brokenGearPenaltyPct(st) {
    const AS = window.ArmorSystem;
    if (!AS || typeof AS.countBroken !== "function") return 0;
    try {
      return Math.min(0.25, AS.countBroken(st) * 0.05);
    } catch (_) { return 0; }
  }

  // Resistência extra de spawners gerados em código (Casas do Zodíaco): pacing.json >
  // mobDurability > houseGuardCurve/houseBossCurve (scripts/rebalance_difficulty_tiers.js),
  // calculada em ProgressionSystem.applySpawnerDurability (mesma conta do offline e do
  // anti-trapaça). Os monstros de monsters.json já vêm calibrados direto no JSON.
  function applySpawnerDurability(sp) {
    if (!sp || !sp.durabilityGroup || sp.isTrainer) return sp;
    const PS = window.ProgressionSystem;
    return PS && typeof PS.applySpawnerDurability === "function" ? PS.applySpawnerDurability(sp) : sp;
  }

  // ---------------------------------------------------------------------------
  // Auto-Combo manual (independente do Bot): só ESCOLHE alvo e CONJURA — nunca
  // define destino de movimento, então teclado/joystick/clique seguem livres.
  // Usa a mesma rotação/regras configuradas no card "Auto-Combo" da janela do Bot.
  // ---------------------------------------------------------------------------
  const AUTO_COMBO_TICK = 0.08;
  const AUTO_COMBO_RANGE = 300;
  let autoComboAccum = 0;

  // AUTO global / por-skill: controla se uma skill pode disparar automaticamente
  function isAutoSkillAllowed(idx, sk) {
    const s = state || {};
    if (s.skillAutoEnabled === false) return false;
    const per = s.skillAutoPerSkill;
    if (per && typeof per === "object") {
      const key = String(sk && sk.id != null ? sk.id : idx);
      if (key in per && per[key] === false) return false;
    }
    return true;
  }

  function pickAutoComboTarget() {
    const playerSafe = isInSafeZone(player.x, player.y);
    const sel = selectedMonsterId ? monsters.find((m) => m.id === selectedMonsterId && m.state !== "dead") : null;
    if (sel) {
      const d = Math.hypot(sel.x - player.x, sel.y - player.y);
      if (d <= AUTO_COMBO_RANGE) {
        if (!playerSafe && !isInSafeZone(sel.x, sel.y)) return sel;
        return null; // alvo escolhido pelo jogador está protegido pela Zona Segura
      }
    }
    if (playerSafe) return null;
    let best = null;
    let bestD = AUTO_COMBO_RANGE;
    for (const m of monsters) {
      if (m.state === "dead" || m.isTrainer) continue;
      if (isInSafeZone(m.x, m.y)) continue;
      const d = Math.hypot(m.x - player.x, m.y - player.y);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    // As magias miram no alvo selecionado: troca a seleção só quando a atual está fora de alcance
    if (best) selectedMonsterId = best.id;
    return best;
  }

  function tickAutoCombo(dt) {
    autoComboAccum += dt;
    if (autoComboAccum < AUTO_COMBO_TICK) return;
    autoComboAccum = 0;
    if (!state || player.hp <= 0) return;

    const target = pickAutoComboTarget();
    if (!target) return;
    const dist = Math.hypot(target.x - player.x, target.y - player.y);
    const botCfg = (window.BotManager && typeof window.BotManager.getConfig === "function") ? window.BotManager.getConfig() : null;

    // 1. Buff do Cavaleiro (mesmas regras do card Auto-Combo do Bot)
    const comboCfg = (botCfg && botCfg.combo) || { enabled: true, minEnemies: 1, hpBelowPct: 100 };
    if (comboCfg.enabled !== false && !target.isTrainer && dist <= 250 && player.charBuffTimer <= 0 && player.charBuffCooldown <= 0) {
      const hpPct = player.maxHp > 0 ? (player.hp / player.maxHp) * 100 : 100;
      let near = 0;
      for (const m of monsters) {
        if (m.state !== "dead" && !m.isTrainer && Math.hypot(m.x - player.x, m.y - player.y) <= 250) near++;
      }
      if (hpPct <= Number(comboCfg.hpBelowPct ?? 100) && near >= Number(comboCfg.minEnemies ?? 1)) {
        triggerCharacterBuff();
      }
    }

    // 2. Rotação de magias (com ataque básico de reserva quando nada está pronto)
    if (window.BotSkillRotation && botCfg && Array.isArray(botCfg.skills) && botCfg.potions) {
      window.BotSkillRotation.tick({
        cfg: botCfg,
        state,
        player,
        monsters,
        selectedMonster: target,
        engine: window.GameEngine,
        isHpCriticalForPotion: false
      });
      return;
    }
    // Reserva sem módulo do Bot: prioridade ultimate > especial > burst > fast.
    // O ataque físico só roda quando nenhuma skill (nem fast) está disponível.
    const skills = getActiveSkills();
    const SkSys = window.SkillSystem;
    const slotTypes = SkSys && typeof SkSys.getSlotTypes === "function" ? SkSys.getSlotTypes() : null;
    const typeRank = { ultimate: 0, special: 1, burst: 2, fast: 3 };
    const order = skills
      .map((sk, i) => ({ sk, i, rank: slotTypes ? typeRank[slotTypes[i]] : 3 }))
      .filter((o) => o.sk && o.sk.unlocked && isAutoSkillAllowed(o.i, o.sk))
      .sort((a, b) => a.rank - b.rank);
    for (const { i, sk } of order) {
      const ready = SkSys ? SkSys.canCastSkill(i, sk, player.cosmo) : (skillCooldowns[i] <= 0 && player.cosmo >= sk.cost);
      if (ready && dist <= Math.max(245, (sk.range || 240) + 48) && triggerSkill(i)) return;
    }
    if (player.attackTimer <= 0 && dist <= 210) performBasicAttack(target);
  }

  function getComputedStats() {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const saintId = state.saintId || "pegasus";
    const eq = state.equipment || {};
    const slotSig = (it) => (it ? `${it.id || ""}:${it.rarity || ""}:${it.enhanceLevel || 0}:${it.hpRegenPct || it.hpRegen || 0}:${it.cosmoRegenPct || it.cosmoRegen || 0}` : "");
    const equipSig = `${slotSig(eq.helm)}|${slotSig(eq.chest)}|${slotSig(eq.gauntlets)}|${slotSig(eq.greaves)}|${slotSig(eq.relic)}`;
    const upg = state.upgrades || {};
    const pzBlk = state.proezasByChar && state.proezasByChar[saintId];
    const trSig = pzBlk
      ? Object.keys(pzBlk).map((k) => `${k}lv${pzBlk[k].level || 1}`).join(",")
      : "";
    const talSig = (window.TalentSystem && typeof window.TalentSystem.getStateSignature === "function")
      ? window.TalentSystem.getStateSignature(state, saintId)
      : "";
    const metaSig = (window.MetaBonus && typeof window.MetaBonus.signature === "function")
      ? window.MetaBonus.signature(state)
      : "";
    const sig = `${saintId}|${state.level || 1}|${state.tier || 0}|${state.stars || 1}|${upg.atkLevel || 0}:${upg.defLevel || 0}:${upg.hpLevel || 0}:${upg.cosmoLevel || 0}|${trSig}|${talSig}|${player.charBuffTimer > 0 ? 1 : 0}|${equipSig}|${metaSig}|${SE ? SE.signature(player) : ""}`;
    if (computedStatsCache.val && computedStatsCache.sig === sig && (nowMs - computedStatsCache.at) < 200) {
      return computedStatsCache.val;
    }

    const saint = getSaintDef();
    const tierDef = C.ARMOR_TIERS[state.tier || 0] || C.ARMOR_TIERS[0];
    let res = null;
    if (window.CharacterManager) {
      res = window.CharacterManager.computeCharacterStats(
        state,
        saintId,
        tierDef,
        C.SLOTS,
        {
          seventhSenseTimer: 0,
          seventhSenseAtkMult: 1
        }
      );
    } else if (window.ProgressionSystem) {
      res = window.ProgressionSystem.computePlayerStats(
        state,
        saint,
        tierDef,
        C.SLOTS,
        { seventhSenseTimer: 0 }
      );
    } else {
      res = { atk: saint.baseAtk, def: saint.baseDef, maxHp: saint.baseHp, maxCosmo: 100, speed: saint.baseSpeed, critChance: 0.1, hpRegenPctSafe: 0.08, hpRegenPctWild: 0.005, cosmoRegenPerSec: 5 };
    }

    if (player.charBuffTimer > 0) {
      const b = getCharacterBuffDef(player.charBuffId || saintId);
      res = Object.assign({}, res, {
        atk: Math.round((res.atk || 10) * (b.atkMult || 1)),
        def: Math.round((res.def || 0) * (b.defMult || 1)),
        speed: Math.round((res.speed || 200) * (b.speedMult || 1)),
        critChance: Math.min(0.80, (res.critChance || 0.08) + (b.critBonus || 0)),
        critDmgBonus: (res.critDmgBonus || 0) + (b.critDmgBonus || 0),
        dmgReductionPct: Math.min(0.55, (res.dmgReductionPct || 0) + (b.dmgReductionBonus || 0)),
        skillDmgMult: (res.skillDmgMult || 1) + (b.skillDmgBonus || 0),
        lifeStealPct: (res.lifeStealPct || 0) + (b.lifeStealBonus || 0)
      });
    }

    // Etapa 2 (StatPipeline): Despertar, Constelações, Casas, Sagas, Armadura Renascida.
    // Guardamos o resultado ANTES dela para recalcular no PvP com pesos por fonte.
    computedStatsCache.preMeta = res;
    if (window.MetaBonus && typeof window.MetaBonus.getBonus === "function") {
      res = applyMetaBonus(res, window.MetaBonus.getBonus(state));
    }
    res = applySkillTempBuffs(res);
    computedStatsCache.sig = sig;
    computedStatsCache.at = nowMs;
    computedStatsCache.val = res;
    computedStatsCache.pvp = null;
    return res;
  }

  /** Etapa 2 sobre o resultado das etapas 1+3+4 (sempre multiplicativa, como antes). */
  function applyMetaBonus(res, meta) {
    if (!meta) return res;
    const bAtk = 1 + (meta.atkPct || 0);
    const bHp = 1 + (meta.hpPct || 0);
    const bDef = 1 + (meta.defPct || 0) * 0.6; // defesa acompanha 60% do bônus físico
    const brokenPenalty = 1 - Math.min(0.6, brokenGearPenaltyPct(state));
    return Object.assign({}, res, {
      atk: Math.round((res.atk || 10) * bAtk * brokenPenalty),
      def: Math.round((res.def || 5) * bDef * brokenPenalty),
      maxHp: Math.round((res.maxHp || 100) * bHp * brokenPenalty),
      maxCosmo: Math.round((res.maxCosmo || 100) * (1 + (meta.cosmoPct || 0))),
      critChance: Math.min(0.85, (res.critChance || 0.08) + (meta.critChancePct || 0)),
      critDmgBonus: (res.critDmgBonus || 0) + (meta.critDmgPct || 0),
      dodgeBonus: (res.dodgeBonus || 0) + (meta.dodgePct || 0),
      attackSpeedMult: Math.max(0.5, (res.attackSpeedMult || 1) * (1 + (meta.attackSpeedPct || 0))),
      lifeStealPct: (res.lifeStealPct || 0) + (meta.lifeDrainPct || 0),
      freezeChancePct: (res.freezeChancePct || 0) + (meta.freezeChancePct || 0),
      cosmoRegenPerSec: Number((((res.cosmoRegenPerSec || 5) * (1 + (meta.cosmoRegenPct || 0)))).toFixed(2))
    });
  }

  /** Buffs temporários de skill (velocidade de ataque, janela de crítico). */
  function applySkillTempBuffs(res) {
    if (!SE) return res;
    const tm = SE.statMods(player);
    if (!(tm.atkSpeedPct > 0 || tm.critPct > 0)) return res;
    return Object.assign({}, res, {
      critChance: Math.min(0.85, (res.critChance || 0.08) + tm.critPct),
      attackSpeedMult: Math.max(0.5, (res.attackSpeedMult || 1) * (1 + tm.atkSpeedPct))
    });
  }

  /**
   * Atributos para golpes PvP (etapa 5): a etapa 2 entra com os pesos de
   * balance.json → pvp.metaSourceWeights (ex.: Saga = 0, Despertar = 50%).
   */
  function getPvpStats() {
    const pve = getComputedStats();
    const SP = window.StatPipeline;
    const MB = window.MetaBonus;
    if (!SP || !MB || typeof MB.getBonus !== "function" || !computedStatsCache.preMeta) return pve;
    if (computedStatsCache.pvp) return computedStatsCache.pvp;
    const pvp = applySkillTempBuffs(applyMetaBonus(computedStatsCache.preMeta, MB.getBonus(state, SP.metaWeights("pvp"))));
    computedStatsCache.pvp = pvp;
    return pvp;
  }

  /** Dano enviado num golpe PvP: ATQ de PvP + fatores da etapa 5. */
  function pvpOutgoingDamage(pveDmg, isAoe) {
    const SP = window.StatPipeline;
    if (!SP) return Math.max(1, Math.round(pveDmg));
    const pveAtk = Math.max(1, getComputedStats().atk || 1);
    const ratio = Math.max(0, (getPvpStats().atk || pveAtk) / pveAtk);
    return SP.outgoingPvp(pveDmg * ratio, { isAoe: Boolean(isAoe) });
  }

  function getActiveSkills() {
    const stats = getComputedStats();
    if (window.SkillSystem) {
      return window.SkillSystem.getMergedSkills(state, state.saintId, stats.maxCosmo, TS);
    }
    if (window.CharacterManager) {
      return window.CharacterManager.getCharacterSkills(state, state.saintId, stats.maxCosmo);
    }
    const saint = getSaintDef();
    return window.ProgressionSystem
      ? window.ProgressionSystem.getSkillsForSaint(saint, state.level, undefined, stats.maxCosmo)
      : [saint.signatureSkill, ...C.SHARED_SKILLS].map((s, i) => Object.assign({ slot: i, unlockLevel: 1, unlocked: true }, s));
  }

  function awardProezaEvent(event, monsterLevel = null) {
    if (!window.ProezaSystem || !state) return null;
    const results = window.ProezaSystem.grantByEvent(state, state.saintId, event, monsterLevel);
    let gained = 0;
    for (const res of results || []) {
      if (res && res.pointGained) {
        gained += res.pointGained;
        spawnFxBurst(player.x, player.y - 16, 1);
        emitParticles(player.x, player.y - 16, "#72e6ff", 22);
        spawnFloatingText(player.x, player.y - 72, `+${res.pointGained} PONTO DE PROEZA! (T)`, "#72e6ff", 1.15);
        if (window.GameLog) window.GameLog(`Você conquistou ${res.pointGained} Ponto(s) de Proeza! Investa em Atributos de Combate [T].`, "loot");
        if (uiSyncCb) uiSyncCb();
      }
    }
    if (gained > 0 && window.ProezaWindowUI) window.ProezaWindowUI.update();
    return results;
  }

  // Runtime das Proezas de Combate (contadores/flags de sessão, não persistido).
  let proezaFxRuntime = null;
  function getProezaFx() {
    if (!window.ProezaSystem) return null;
    if (!proezaFxRuntime) {
      proezaFxRuntime = window.ProezaSystem.createRuntime({
        getState: () => state,
        getCharId: () => (state && state.saintId) || "pegasus",
        text: (m, msg, color, scale) => spawnFloatingText(m ? m.x : player.x, (m ? m.y - 58 : player.y - 58), msg, color || "#ffd54f", scale || 1.0),
        log: (msg, kind) => { if (window.GameLog) window.GameLog(msg, kind || "info"); },
        grantEvent: (event, monsterLevel) => { awardProezaEvent(event, monsterLevel); }
      });
    }
    return proezaFxRuntime;
  }

  function switchActiveCharacter(targetId) {
    if (!window.CharacterManager) return { ok: false, reason: "CharacterManager não carregado." };
    const prevHpRatio = player.maxHp > 0 ? Math.min(1, player.hp / player.maxHp) : 1;
    const prevCosmoRatio = player.maxCosmo > 0 ? Math.min(1, player.cosmo / player.maxCosmo) : 1;
    const res = window.CharacterManager.switchCharacter(state, targetId, Date.now(), lastCombatAt);
    if (!res.ok) {
      spawnFloatingText(player.x, player.y - 54, res.reason, "#ff8a80", 0.96);
      return res;
    }

    const newStats = getComputedStats();
    player.maxHp = newStats.maxHp;
    player.maxCosmo = newStats.maxCosmo;
    player.hp = Math.max(1, Math.min(newStats.maxHp, Math.round(newStats.maxHp * prevHpRatio)));
    player.cosmo = Math.max(0, Math.min(newStats.maxCosmo, Math.round(newStats.maxCosmo * prevCosmoRatio)));
    for (let i = 0; i < skillCooldowns.length; i++) skillCooldowns[i] = 0;
    if (window.SkillSystem) window.SkillSystem.resetCooldowns();
    player.shieldTimer = 0;
    player.shieldMitigation = 0.45;
    player.shieldFx = null;
    player.tempBuffs = null;
    player.seventhSenseTimer = 0;
    player.charBuffTimer = 0;
    player.charBuffElapsed = 0;
    player.charBuffFadeTimer = 0;
    player.charBuffCooldown = 0;
    player.charBuffId = null;

    if (window.BotManager && typeof window.BotManager.onCharacterSwitched === "function") {
      window.BotManager.onCharacterSwitched(res.prevId, res.activeId);
    }

    const rankColor = (newStats.rank && newStats.rank.color) || res.character.color || "#ffd54f";
    spawnFxBurst(player.x, player.y - 16, 1);
    emitParticles(player.x, player.y - 16, rankColor, 26);
    spawnFloatingText(player.x, player.y - 62, `${res.character.name.toUpperCase()}!`, rankColor, 1.18);
    if (window.GameLog) window.GameLog(`Trocou para ${res.character.name} (${newStats.rank ? newStats.rank.name : "Bronze"} ★${newStats.stars || 1}).`, "info");
    if (window.NetworkSync) window.NetworkSync.saveLocal(state);
    if (uiSyncCb) uiSyncCb();
    return res;
  }

  function isInSafeZone(px, py) {
    const tx = Math.floor(px / TS);
    const ty = Math.floor(py / TS);
    for (const sz of currentMap.safeZones || []) {
      if (tx >= sz.x0 && tx <= sz.x1 && ty >= sz.y0 && ty <= sz.y1) return true;
    }
    return false;
  }

  function canOccupy(px, py, rad) {
    const minX = Math.floor((px - rad) / TS);
    const maxX = Math.floor((px + rad) / TS);
    const minY = Math.floor((py - rad) / TS);
    const maxY = Math.floor((py + rad) / TS);
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (ty < 0 || ty >= currentMap.height || tx < 0 || tx >= currentMap.width) return false;
        if (currentMap.collision[ty][tx] === 1) return false;
      }
    }
    return true;
  }

  function moveWithSlide(entity, dx, dy, blockSafeZone = false) {
    if (dx !== 0 && canOccupy(entity.x + dx, entity.y, entity.radius)) {
      if (!blockSafeZone || !isInSafeZone(entity.x + dx, entity.y)) {
        entity.x += dx;
      }
    }
    if (dy !== 0 && canOccupy(entity.x, entity.y + dy, entity.radius)) {
      if (!blockSafeZone || !isInSafeZone(entity.x, entity.y + dy)) {
        entity.y += dy;
      }
    }
  }

  /**
   * Passo do jogador: desliza na parede, encosta até o contato quando o passo
   * inteiro bateria (sem ficar parado a alguns px da parede) e contorna quinas
   * de bloco andando quase reto (não trava na entrada de portas/corredores).
   */
  function movePlayerStep(dx, dy) {
    const x0 = player.x;
    const y0 = player.y;
    moveWithSlide(player, dx, dy);
    for (let k = 0.5; dx !== 0 && player.x === x0 && k >= 0.125; k *= 0.5) {
      if (canOccupy(player.x + dx * k, player.y, player.radius)) { player.x += dx * k; break; }
    }
    for (let k = 0.5; dy !== 0 && player.y === y0 && k >= 0.125; k *= 0.5) {
      if (canOccupy(player.x, player.y + dy * k, player.radius)) { player.y += dy * k; break; }
    }
    if (SA && SA.cornerAssist && Math.hypot(player.x - x0, player.y - y0) < Math.hypot(dx, dy) * 0.5) {
      const n = SA.cornerAssist((x, y) => canOccupy(x, y, player.radius), player.x, player.y, dx, dy, SA.CORNER_PX);
      if (n) moveWithSlide(player, n.dx, n.dy);
    }
  }

  function ensureFreePosition() {
    // Saves antigos (mapas grandes) podem apontar para fora dos mapas compactos:
    // volta para a entrada do mapa.
    const defSp = (currentMap && (currentMap.defaultSpawn || currentMap.startTile)) || { x: 19, y: 20 };
    if (currentMap && (player.x < 0 || player.y < 0 || player.x >= currentMap.width * TS || player.y >= currentMap.height * TS)) {
      player.x = defSp.x * TS + 32;
      player.y = defSp.y * TS + 32;
    }
    if (canOccupy(player.x, player.y, player.radius)) return;
    const startTx = Math.floor(player.x / TS);
    const startTy = Math.floor(player.y / TS);
    for (let rad = 1; rad <= 8; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const cx = (startTx + dx) * TS + 32;
          const cy = (startTy + dy) * TS + 32;
          if (canOccupy(cx, cy, player.radius)) {
            player.x = cx;
            player.y = cy;
            return;
          }
        }
      }
    }
    player.x = defSp.x * TS + 32;
    player.y = defSp.y * TS + 32;
  }

  const MINIMAP_TILE_PX = 6;
  const MINIMAP_PICTURE_PX = 8; // px por tile na miniatura "foto" dos mapas compactos
  let minimapPxPerTile = MINIMAP_TILE_PX;
  let minimapRebuildTimer = null;
  let minimapFitKey = "";

  function scheduleMinimapRebuild() {
    if (minimapRebuildTimer || typeof setTimeout === "undefined") return;
    minimapRebuildTimer = setTimeout(() => {
      minimapRebuildTimer = null;
      if (currentMap && minimapCanvas) buildMinimapBase();
    }, 150);
  }

  /**
   * Ajusta o <canvas> do minimapa à proporção do mapa atual (sem distorção),
   * ocupando toda a largura do quadro, com resolução nativa (devicePixelRatio).
   */
  function fitMinimapCanvas() {
    if (!minimapCanvas || !currentMap || typeof document === "undefined") return;
    const body = document.body;
    const mobile = Boolean(body && body.classList.contains("layout-mobile"));
    const portrait = mobile && body.classList.contains("orientation-portrait");
    const baseW = portrait ? 74 : (mobile ? 92 : 148);
    const maxH = portrait ? 74 : (mobile ? 92 : 148);
    const dpr = Math.max(1, Math.min(3, (typeof window !== "undefined" && window.devicePixelRatio) || 1));
    const key = `${currentMap.width}x${currentMap.height}|${baseW}|${dpr}`;
    if (key === minimapFitKey) return;
    minimapFitKey = key;
    const aspect = currentMap.width / Math.max(1, currentMap.height);
    let cssW = baseW;
    let cssH = Math.round(baseW / aspect);
    if (cssH > maxH) { cssH = maxH; cssW = Math.round(maxH * aspect); }
    minimapCanvas.style.width = `${cssW}px`;
    minimapCanvas.style.height = `${cssH}px`;
    minimapCanvas.width = Math.round(cssW * dpr);
    minimapCanvas.height = Math.round(cssH * dpr);
    if (minimapCtx) minimapCtx.imageSmoothingEnabled = true;
  }

  /**
   * Miniatura fiel do mapa (chão + objetos do remake + marcos) para mapas
   * compactos. Mapas grandes antigos continuam no minimapa de cores.
   */
  function buildMinimapPicture(target = minimapBaseCanvas, pxPerTile = MINIMAP_PICTURE_PX) {
    if (!currentMap || typeof document === "undefined") return false;
    if (target === minimapBaseCanvas && !(currentMap.compact || currentMap.width * currentMap.height <= 3600)) return false;
    const px = pxPerTile;
    const scale = px / TS;
    target.width = currentMap.width * px;
    target.height = currentMap.height * px;
    const bctx = target.getContext("2d");
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.fillStyle = "#080d1d";
    bctx.fillRect(0, 0, target.width, target.height);
    bctx.imageSmoothingEnabled = px < TS;
    if ("imageSmoothingQuality" in bctx) bctx.imageSmoothingQuality = "high";
    bctx.setTransform(scale, 0, 0, scale, 0, 0);
    const list = [];
    const cols = Math.ceil(currentMap.width / CHUNK_TILES);
    const rows = Math.ceil(currentMap.height / CHUNK_TILES);
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const chunk = getOrBakeChunk(cx, cy);
        if (!chunk) continue;
        bctx.drawImage(chunk.canvas, chunk.x, chunk.y, chunk.w, chunk.h);
        for (const tp of chunk.tallProps) list.push({ y: tp.y, kind: "prop", d: tp });
      }
    }
    for (const lm of currentMap.giantLandmarks || []) {
      if (lm.layer === "overlay") continue;
      const lh = (lm.tilesH || 4) * TS;
      const sortY = lm.sortY != null ? lm.sortY : (lm.solidRect ? (lm.solidRect.y1 + 1) * TS - 4 : lm.ty * TS + lh - 12);
      list.push({ y: sortY, kind: "lm", d: lm });
    }
    if (currentMap.remake && Array.isArray(currentMap.remake.objects)) {
      for (const o of currentMap.remake.objects) if (o.layer !== "ground") list.push({ y: o.y, kind: "obj", d: o });
    }
    list.sort((a, b) => a.y - b.y);
    for (const e of list) {
      if (e.kind === "obj") {
        drawRemakeObject(bctx, e.d);
      } else if (e.kind === "lm") {
        const lm = e.d;
        const img = assets.landmarks && assets.landmarks[lm.key];
        if (img) drawLandmarkImage(img, lm, lm.tx * TS, lm.ty * TS, (lm.tilesW || 8) * TS, (lm.tilesH || 8) * TS, bctx);
      } else {
        const tp = e.d;
        const dw = tp.gridAligned ? TS : 78;
        const dh = tp.gridAligned ? TS : 82;
        drawAtlasTile(bctx, tp.pid, tp.tx * TS + (TS - dw) * 0.5, (tp.ty + 1) * TS - dh, dw, dh);
      }
    }
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    if (target === minimapBaseCanvas) minimapPxPerTile = px;
    return true;
  }

  /** Visão geral do mapa inteiro (revisão de layout): devolve um canvas com N px por tile. */
  function renderMapOverview(pxPerTile = 16) {
    if (typeof document === "undefined" || !currentMap) return null;
    const c = document.createElement("canvas");
    return buildMinimapPicture(c, Math.max(2, Math.min(TS, pxPerTile))) ? c : null;
  }

  function buildMinimapBase() {
    if (!minimapCanvas || !currentMap) return;
    if (!minimapBaseCanvas) minimapBaseCanvas = document.createElement("canvas");
    fitMinimapCanvas();
    try {
      if (buildMinimapPicture()) return;
    } catch (err) {
      console.warn("[Minimapa] Falha na miniatura; usando cores.", err);
    }
    minimapPxPerTile = MINIMAP_TILE_PX;
    minimapBaseCanvas.width = currentMap.width * MINIMAP_TILE_PX;
    minimapBaseCanvas.height = currentMap.height * MINIMAP_TILE_PX;
    const bctx = minimapBaseCanvas.getContext("2d");
    bctx.imageSmoothingEnabled = false;

    const mmPal = (activeTheme && activeTheme.palette && activeTheme.palette.minimap) || {};
    bctx.fillStyle = (activeTheme && activeTheme.palette && activeTheme.palette.baseBg) || "#080d1d";
    bctx.fillRect(0, 0, minimapBaseCanvas.width, minimapBaseCanvas.height);

    const getCls = window.WorldMaps && window.WorldMaps.getTerrainClass;
    for (let y = 0; y < currentMap.height; y++) {
      for (let x = 0; x < currentMap.width; x++) {
        const g = currentMap.ground[y][x];
        const p = currentMap.props[y][x];
        const gd = currentMap.groundDecor ? currentMap.groundDecor[y][x] : -1;
        const cls = getCls ? getCls(g) : "other";
        let color = mmPal.ground || "#385a3a";

        if (gd === 314) color = mmPal.path || "#98A4B3"; // Ponte de gelo no minimapa
        else if (cls === "water") color = mmPal.water || mmPal.sea || "#1e5c9c";
        else if (cls === "snow") color = mmPal.ground || "#B8CCE0";
        else if (cls === "ice_smooth") color = mmPal.ice || "#6BA2CC";
        else if (cls === "ice_cracked") color = mmPal.iceCracked || "#4F89B8";
        else if (cls === "trail_snow" || cls === "trail_warm" || cls === "trail_dark" || cls === "trail_volcanic") color = mmPal.path || "#887c68";
        else if (cls === "marble") color = mmPal.marble || "#E8DFC5";
        else if (cls === "dark_stone") color = mmPal.cursed || mmPal.ground || "#3A3C42";
        else if (cls === "basalt") color = mmPal.ground || "#3D3230";
        else if (currentMap.terrain && currentMap.terrain[y] && window.WorldMaps && window.WorldMaps.TERRAIN_DEFS) {
          const tDef = window.WorldMaps.TERRAIN_DEFS[currentMap.terrain[y][x]];
          if (tDef && tDef.color) color = tDef.color;
        }

        if (p >= 0 && currentMap.collision[y][x] === 1) {
          color = (p === 300 || p === 329 || p === 349 || p === 9 || p === 147)
            ? (mmPal.tree || "#2d5548")
            : (mmPal.wall || "#4b5169");
        }
        bctx.fillStyle = color;
        bctx.fillRect(x * MINIMAP_TILE_PX, y * MINIMAP_TILE_PX, MINIMAP_TILE_PX, MINIMAP_TILE_PX);
      }
    }
  }

  /**
   * Nível que libera portais e mapas: o atual ou o recorde do Despertar
   * (Fase B: quem já despertou não fica preso no Santuário ao recomeçar).
   */
  function getAccessLevel() {
    const lv = Number((state && state.level) || 1);
    const AW = window.AwakeningSystem;
    return AW && typeof AW.getAccessLevel === "function" ? Math.max(lv, AW.getAccessLevel(state)) : lv;
  }

  function getRegionReqLevel(regionId) {
    const reg = (C.WORLD_REGIONS || []).find((r) => r.id === regionId);
    if (reg && typeof reg.reqLevel === "number") return reg.reqLevel;
    const m = window.WorldMaps && window.WorldMaps.getMap ? window.WorldMaps.getMap(regionId) : null;
    if (m && m.areaConfig && typeof m.areaConfig.recommendedLevel === "number") {
      return m.areaConfig.recommendedLevel;
    }
    return 1;
  }

  function loadRegion(regionId, spawnTileX, spawnTileY, opts = null) {
    if (rift && currentMap && currentMap.id !== regionId) rift.onRegionChange();
    const reqLv = getRegionReqLevel(regionId);
    const curLv = Number((state && state.level) || 1);
    if (!(opts && opts.forceBypass) && getAccessLevel() < reqLv) {
      const regDef = (C.WORLD_REGIONS || []).find((r) => r.id === regionId);
      const regName = (regDef && regDef.name) || regionId;
      spawnFloatingText(player.x, player.y - 54, `🔒 Requer Nível ${reqLv}!`, "#ff8a80", 1.12);
      if (window.GameLog) {
        window.GameLog(`🔒 ${regName} exige Nível ${reqLv} (seu nível atual é ${curLv}).`, "warn");
      }
      return false;
    }
    const previousRegionId = currentMap && currentMap.id;
    currentMap = window.WorldMaps.getMap(regionId);
    // Masmorra (r8): mesmo tilemap do mapa-anfitrião, ondas próprias e SEM portais
    if (opts && opts.dungeonSpawners) {
      currentMap = Object.assign({}, currentMap, { spawners: opts.dungeonSpawners, portals: [] });
    }
    if (previousRegionId && previousRegionId !== currentMap.id && !(reducedMotionMedia && reducedMotionMedia.matches)) regionFade = 0.35;
    clearMapChunks();
    ensureRemakeAtlases(currentMap);
    state.regionId = currentMap.id;
    moveTarget = null;
    botMoveTarget = null;
    combatChaseTarget = null;
    projectiles.length = 0;
    beamArcs.length = 0;
    portalCooldown = 2.0;
    portalTouchLock = null;
    groundDrops = [];

    if (typeof spawnTileX === "number" && typeof spawnTileY === "number") {
      player.x = spawnTileX * TS + 32;
      player.y = spawnTileY * TS + 32;
    } else if (opts && opts.preservePos) {
      if (typeof state.posX === "number" && typeof state.posY === "number") {
        player.x = state.posX;
        player.y = state.posY;
      }
    } else {
      const defSp = currentMap.defaultSpawn || currentMap.startTile || { x: 19, y: 20 };
      player.x = defSp.x * TS + 32;
      player.y = defSp.y * TS + 32;
    }
    ensureFreePosition();
    for (const p of currentMap.portals || []) {
      if (Math.hypot(p.x * TS + 32 - player.x, p.y * TS + 32 - player.y) <= 48) {
        portalTouchLock = p;
        break;
      }
    }
    if (window.GameLog) window.GameLog(`Entrou em ${currentMap.name}.`, "info");
    state.posX = Math.round(player.x);
    state.posY = Math.round(player.y);

    camera.x = player.x;
    camera.y = player.y;
    selectedMonsterId = null;

    if (window.BotHuntController) {
      window.BotHuntController.reset();
      if (window.BotHuntController.setManualTownHold) {
        window.BotHuntController.setManualTownHold(Boolean(opts && opts.manualTeleport && currentMap.id === "sanctuary_athena"));
      }
    }
    if (window.BotManager && window.BotManager.getConfig) {
      const bCfg = window.BotManager.getConfig();
      if (bCfg && bCfg.hunt) {
        bCfg.hunt.regionId = currentMap.id;
        bCfg.hunt.centerX = Math.floor(player.x / TS);
        bCfg.hunt.centerY = Math.floor(player.y / TS);
        bCfg.hunt.selectedMonsters = {};
        if (!(opts && opts.isBoot) && window.BotManager.saveConfig) window.BotManager.saveConfig();
      }
      if (opts && opts.manualTeleport && currentMap.id === "sanctuary_athena" && bCfg && bCfg.enabled && window.BotManager.notifyPlayerInput) {
        window.BotManager.notifyPlayerInput();
      }
    }
    if (window.NetworkSync && window.NetworkSync.saveLocal) {
      window.NetworkSync.saveLocal(state);
    }

    applyRegionTheme(currentMap.id);
    buildMinimapBase();
    if (typeof window.dispatchEvent === "function" && typeof window.CustomEvent === "function") {
      window.dispatchEvent(new window.CustomEvent("ss:region-changed", { detail: { mapId: currentMap.id } }));
    }

    // Instancia monstros agrupados por sub-zona (máx ~18 por zona, preservando todos os chefes/trainers)
    const cap = Math.min(88, Math.max(20, Number(zonesGlobalCfg.globalActiveMonsterCap || 88)));
    const rawSpawners = currentMap.spawners || [];
    const perZoneCounts = Object.create(null);
    const spawnersList = [];
    for (const sp of rawSpawners) {
      // Nos mapas de caça abertos, Bosses (isBoss) NÃO nascem sozinhos: apenas spawnam ao atingir 500 kills na hunt!
      if (sp.isBoss && !currentMap.isZodiacHouse) continue;
      if (sp.isBoss || sp.isMiniBoss || sp.isTrainer) {
        spawnersList.push(sp);
        continue;
      }
      // Spawn por pontos (data/spawns/<mapa>.json): sem o limite fixo de 18 por zona;
      // teto de segurança por mapa (defaults.mapMaxAlive, padrão 60).
      if (sp.fromSpawnFile) {
        const mapCap = Math.max(1, Number(sp.mapMaxAlive || 60));
        perZoneCounts.__spawnFile = (perZoneCounts.__spawnFile || 0);
        if (perZoneCounts.__spawnFile < mapCap) {
          perZoneCounts.__spawnFile += 1;
          spawnersList.push(sp);
        }
        continue;
      }
      const zid = sp.zoneId || "__default";
      const cur = perZoneCounts[zid] || 0;
      if (cur < 18 && spawnersList.length < cap) {
        perZoneCounts[zid] = cur + 1;
        spawnersList.push(sp);
      }
    }
    monsters = spawnersList.map(applySpawnerDurability).map((sp, idx) => ({
      id: `${currentMap.id}_m_${idx}`,
      templateId: sp.id || null,
      zoneId: sp.zoneId || null,
      zoneName: sp.zoneName || null,
      name: sp.name,
      level: sp.level,
      enemyRow: sp.enemyRow,
      sheetKey: sp.sheetKey || null,
      isBoss: Boolean(sp.isBoss),
      isMiniBoss: Boolean(sp.isMiniBoss),
      isTrainer: Boolean(sp.isTrainer),
      behavior: sp.isTrainer ? "trainer" : (sp.behavior || (sp.isBoss || sp.isMiniBoss ? "boss" : "patrol")),
      dropTableId: sp.dropTableId || (sp.isBoss ? "boss_map1" : "mob_map1"),
      regionTag: sp.regionTag || currentMap.id,
      homeX: sp.x * TS + 32,
      homeY: sp.y * TS + 32,
      x: sp.x * TS + 32,
      y: sp.y * TS + 32,
      radius: sp.isBoss ? 22 : (sp.isMiniBoss ? 20 : 18),
      hp: sp.hp,
      maxHp: sp.hp,
      atk: sp.atk,
      def: sp.def || 0,
      attackIntervalSec: sp.attackIntervalSec || null,
      gold: sp.gold,
      xpBase: sp.xpBase ?? sp.xp ?? 20,
      xp: sp.xpBase ?? sp.xp ?? 20,
      respawnSec: sp.respawn || 18,
      respawnMin: sp.respawnMin || zonesGlobalCfg.respawnSecMin || 15,
      respawnMax: sp.respawnMax || zonesGlobalCfg.respawnSecMax || 40,
      patrolRadiusTiles: sp.patrolRadiusTiles || 3.0,
      aggroRadiusTiles: sp.aggroRadiusTiles || 4.2,
      respawnMaxTimer: sp.respawn || 18,
      fromSpawnFile: Boolean(sp.fromSpawnFile),
      spawnPointId: sp.spawnPointId || null,
      clusterId: sp.clusterId || null,
      pointType: sp.pointType || null,
      isElite: Boolean(sp.isElite),
      respawnRange: sp.respawnRange || null,
      clusterStaggerSec: sp.clusterStaggerSec || 5,
      retrySec: sp.retrySec || 2,
      minPlayerDistTiles: sp.minPlayerDistTiles || 4,
      zoneMaxAlive: sp.zoneMaxAlive == null ? null : sp.zoneMaxAlive,
      spawnFade: 0,
      respawnTimer: 0,
      state: "patrol", // patrol | chase | attack | return | dead
      patrolTarget: null,
      patrolWait: 0.4 + Math.random() * 3.0,
      attackCooldown: 0,
      attackAnim: 0,
      hitFlash: 0,
      animTime: Math.random() * 4,
      facing: 0,
      moving: false,
      facingLeft: true
    }));

    maybeSpawnGrandMaster();
    if (uiSyncCb) uiSyncCb();
  }

  /**
   * Grande Mestre (boss final das 12 Casas): spawna nos Campos Elísios quando
   * as 12 Casas foram vencidas e ele ainda não foi derrotado nesta vida
   * (re-spawn até a 1ª vitória; depois o estado houses.grandMaster.defeated
   * impede novas aparições).
   */
  function maybeSpawnGrandMaster() {
    if (!currentMap || currentMap.id !== "elysium") return null;
    const HS = window.HousesSystem;
    if (!HS || typeof HS.canChallengeGrandMaster !== "function") return null;
    if (!HS.canChallengeGrandMaster(state)) return null;
    if (state.houses && state.houses.grandMaster && state.houses.grandMaster.defeated) return null;
    if (monsters.some((m) => m.isGrandMaster && m.state !== "dead")) return null;

    const pool = (currentMap.spawners || []).filter((s) => s.isBoss && !s.isTrainer);
    const template = pool.length
      ? pool.reduce((best, cur) => ((cur.level || 1) >= (best.level || 1) ? cur : best), pool[0])
      : { level: 600, hp: 90000, atk: 900, def: 80, x: 28, y: 20, enemyRow: 3 };

    let sx = template.x != null ? template.x * TS + 32 : player.x;
    let sy = template.y != null ? template.y * TS + 32 : player.y;
    for (let ring = 3; ring <= 10 && sx === player.x; ring++) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const cx = player.x + Math.cos(ang) * ring * TS;
        const cy = player.y + Math.sin(ang) * ring * TS;
        if (canOccupy(cx, cy, 26) && !isInSafeZone(cx, cy)) { sx = cx; sy = cy; break; }
      }
    }

    const gmObj = {
      id: `grand_master_${Date.now()}`,
      templateId: "grand_master",
      zoneName: "Salão do Mestre",
      name: "Grande Mestre",
      level: 600,
      enemyRow: template.enemyRow != null ? template.enemyRow : 3,
      sheetKey: template.sheetKey || null,
      isBoss: true,
      isGrandMaster: true,
      isMiniBoss: false,
      isTrainer: false,
      behavior: "boss",
      dropTableId: "boss_map7",
      regionTag: "elysium",
      homeX: sx,
      homeY: sy,
      x: sx,
      y: sy,
      radius: 26,
      hp: Math.round(Math.max(60000, Number(template.hp || 60000) * 2.4)),
      maxHp: Math.round(Math.max(60000, Number(template.hp || 60000) * 2.4)),
      atk: Math.round(Math.max(700, Number(template.atk || 700) * 1.2)),
      def: Math.round(Math.max(60, Number(template.def || 60) * 1.3)),
      attackIntervalSec: 1.6,
      gold: 90000,
      xpBase: 4800000,
      xp: 4800000,
      respawnSec: 600,
      respawnMin: 600,
      respawnMax: 900,
      patrolRadiusTiles: 4.0,
      aggroRadiusTiles: 8.0,
      respawnMaxTimer: 600,
      spawnFade: 1.2,
      respawnTimer: 0,
      state: "patrol",
      patrolTarget: null,
      patrolWait: 0.6,
      attackCooldown: 1.0,
      attackAnim: 0,
      hitFlash: 0,
      animTime: 0,
      facing: 0,
      moving: false,
      facingLeft: true
    };
    monsters.push(gmObj);
    emitParticles(sx, sy - 24, "#ffd54f", 34);
    spawnFxBurst(sx, sy - 16, 1, "fx", 104);
    spawnFloatingText(player.x, player.y - 78, "👑 O GRANDE MESTRE AGUARDA...", "#ffd54f", 1.25);
    if (window.GameLog) {
      window.GameLog("👑 O Grande Mestre surgiu nos Campos Elísios! Derrote-o para conquistar o bônus final das 12 Casas.", "warn");
    }
    if (window.BattleListUI) window.BattleListUI.renderList();
    return gmObj;
  }

  let fastForwardActive = false;
  let fastForwardClockMs = 0; // horário simulado durante o avanço rápido (registro de abates)
  let liveFarmTrack = { regionId: "", windowStartMs: 0, lastKillMs: 0, kills: 0 };

  function recordLiveKillTelemetry() {
    if (!state || !currentMap) return;
    const regId = currentMap.id || state.regionId || "";
    state.inPvpChannel = Boolean(window.WorldSync && window.WorldSync.isPvp && window.WorldSync.isPvp());
    if (fastForwardActive) return;
    const nowMs = Date.now();
    if (liveFarmTrack.regionId !== regId || (nowMs - liveFarmTrack.lastKillMs) > 18000) {
      liveFarmTrack = { regionId: regId, windowStartMs: nowMs, lastKillMs: nowMs, kills: 1 };
      return;
    }
    liveFarmTrack.kills += 1;
    liveFarmTrack.lastKillMs = nowMs;
    const spanSec = (nowMs - liveFarmTrack.windowStartMs) / 1000;
    if (liveFarmTrack.kills >= 5 && spanSec >= 4) {
      const measuredKps = Math.min(3.2, Math.max(0.15, (liveFarmTrack.kills - 1) / spanSec));
      const prevKps = (state.liveFarmMetrics && state.liveFarmMetrics.regionId === regId && Number(state.liveFarmMetrics.killsPerSec) > 0)
        ? Number(state.liveFarmMetrics.killsPerSec)
        : measuredKps;
      state.liveFarmMetrics = {
        regionId: regId,
        level: state.level,
        killsPerSec: Number((prevKps * 0.45 + measuredKps * 0.55).toFixed(4)),
        updatedAt: nowMs
      };
      if (spanSec > 45) {
        liveFarmTrack.windowStartMs = nowMs - 10000;
        liveFarmTrack.kills = Math.max(2, Math.round(state.liveFarmMetrics.killsPerSec * 10) + 1);
      }
    }
  }

  function emitParticles(x, y, color, count) {
    if (fastForwardActive) return;
    const cap = Math.ceil(count * (qualityMode === "eco" ? 0.3 : 0.55));
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < cap; i++) {
      const p = particlePool[i];
      if (!p.active) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 25 + Math.random() * 80;
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = Math.cos(ang) * spd;
        p.vy = Math.sin(ang) * spd;
        p.life = 0.35 + Math.random() * 0.3;
        p.maxLife = p.life;
        p.size = 1.5 + Math.random() * 2;
        p.color = color;
        spawned++;
      }
    }
  }

  function spawnFloatingText(x, y, text, color = "#ffffff", scale = 1) {
    if (fastForwardActive) return;
    for (let i = 0; i < MAX_TEXTS; i++) {
      const ft = floatingTexts[i];
      if (!ft.active) {
        ft.active = true;
        ft.x = x + (Math.random() - 0.5) * 18;
        ft.y = y;
        ft.vy = -34;
        ft.life = 0.85;
        ft.text = text;
        ft.color = color;
        ft.scale = scale;
        return;
      }
    }
  }

  // Brilho radial suave usado no lugar da folha genérica fx_sheet.png.
  const softGlowCache = {};
  function softGlowSprite(kind) {
    if (softGlowCache[kind] !== undefined) return softGlowCache[kind];
    if (typeof document === "undefined") return (softGlowCache[kind] = null);
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    const [core, mid] = kind === "gold" ? ["rgba(255,244,200,0.95)", "rgba(255,196,64,0.45)"] : ["rgba(220,246,255,0.9)", "rgba(90,190,255,0.4)"];
    grad.addColorStop(0, core);
    grad.addColorStop(0.35, mid);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return (softGlowCache[kind] = c);
  }

  function spawnFxBurst(x, y, row = 0, sheet = "fx", size = 80, opts = {}) {
    if (fastForwardActive) return;
    if (fxBursts.length > 24) fxBursts.shift();
    const sheetImg = (sheet && assets.fxSheets && assets.fxSheets[sheet]) || (sheet === "seiya" ? assets.seiyaFx : null);
    const maxFrames = opts.maxFrames || (sheetImg ? Math.max(1, Math.floor((sheetImg.width || 896) / 128)) : 4);
    fxBursts.push({
      x,
      y,
      row,
      sheet,
      size,
      frame: opts.startFrame || 0,
      maxFrames,
      frameDuration: opts.frameDuration || (sheetImg ? 0.075 : 0.06),
      timer: 0,
      vx: opts.vx || 0,
      vy: opts.vy || 0,
      angle: opts.angle || 0,
      followPlayer: Boolean(opts.followPlayer),
      offsetY: opts.offsetY != null ? opts.offsetY : -20,
      scaleStart: opts.scaleStart || 0.84,
      scaleEnd: opts.scaleEnd || 1.12,
      shockwaveColor: opts.shockwaveColor || null,
      shockwaveRadius: opts.shockwaveRadius || 0
    });
  }

  function updateQuestsOnKill(monster) {
    if (!monster || monster.isTrainer) return;
    let q = C.QUESTS.find((item) => item.id === state.quests.activeId);
    if (!q && C.QUESTS.length > 0) {
      q = C.QUESTS[0];
      state.quests.activeId = q.id;
      state.quests.progress = 0;
    }
    if (!q) return;
    const regId = (currentMap && currentMap.id) || monster.regionTag || state.regionId || "";
    let match = false;
    if (q.targetType === "kill") match = true;
    else if (q.targetType === "kill_forest" && (monster.regionTag === "forest" || regId === "death_forest")) match = true;
    else if (q.targetType === "kill_region" && regId === q.targetRegion) match = true;
    else if (q.targetType === "kill_zodiac" && (regId === "twelve_houses" || regId.startsWith("house_"))) match = true;
    else if (q.targetType === "boss" && (monster.isBoss || monster.isMiniBoss)) match = true;
    else if (q.targetType === "map500_boss" && monster.isMap500Boss) match = true;

    // Missão escalável (r8): o alvo congelado na ativação (save) vence o base
    const qTarget = (state.quests.scaledTarget && state.quests.activeId === q.id)
      ? Math.max(1, Number(state.quests.scaledTarget) || q.targetCount)
      : q.targetCount;
    if (match && state.quests.progress < qTarget) {
      state.quests.progress += 1;
      if (state.quests.progress >= qTarget) {
        spawnFloatingText(player.x, player.y - 68, "MISSÃO CONCLUÍDA!", "#ffd54f", 1.15);
      }
    }
  }

  /**
   * Bônus de instância: caçar nas instâncias PvP concede +100% de XP e
   * +100% de chance de drop (aplicado sobre a XP/drop base de cada monstro).
   */
  function getInstanceBonuses(monster = null) {
    const pvp = Boolean(window.WorldSync && window.WorldSync.isPvp && window.WorldSync.isPvp());
    const rx = rift && monster && monster.isRift ? rift.xpMult(monster) : 1;
    const rl = rift && monster && monster.isRift ? rift.lootMult(monster) : 1;
    return { pvp, xpMult: (pvp ? 2.0 : 1) * rx, dropMult: (pvp ? 2.0 : 1) * rl };
  }

  function maybeDropLoot(monster) {
    let anyCollected = false;
    const botOn = Boolean(window.BotManager && window.BotManager.getStatus && window.BotManager.getStatus().enabled);
    const botCfg = (window.BotManager && window.BotManager.getConfig) ? window.BotManager.getConfig() : null;
    const allowDrop = (dropObj) => {
      if (window.AutoLootUI && typeof window.AutoLootUI.shouldCollectDrop === "function") {
        if (!window.AutoLootUI.shouldCollectDrop(dropObj, state, botCfg)) return false;
      }
      if (botOn && botCfg && botCfg.loot && botCfg.loot.autoLoot && window.BotLootManager && window.BotLootManager.shouldPickDrop) {
        return window.BotLootManager.shouldPickDrop(dropObj, botCfg);
      }
      return true;
    };

    const instanceBonus = getInstanceBonuses(monster);
    const metaDropMult = 1 + (window.MetaBonus ? Number(window.MetaBonus.getBonus(state).dropPct || 0) : 0);
    const talDropMult = (window.TalentSystem && typeof window.TalentSystem.computeTalentBonuses === "function")
      ? 1 + Number((window.TalentSystem.computeTalentBonuses(state).dropPct) || 0)
      : 1;
    const dropOpts = (instanceBonus.dropMult > 1 || metaDropMult > 1 || talDropMult > 1)
      ? { chanceMult: Math.max(0.1, instanceBonus.dropMult * metaDropMult * talDropMult) }
      : null;

    if (window.ProgressionSystem) {
      const dropsCfg = window.ProgressionSystem.getConfig().dropsCfg;
      const rolled = window.ProgressionSystem.rollMonsterDrops(monster, dropsCfg, Math.random, C.SLOTS, C.RARITIES, dropOpts);
      for (const r of rolled) {
        if (r.kind === "consumable") {
          if (!allowDrop({ kind: "consumable", consumableId: r.itemId, name: r.name, rarity: r.rarity || "uncommon" })) continue;
          if (!state.consumables) state.consumables = {};
          const addQty = Math.max(1, Number(r.qty || 1));
          state.consumables[r.itemId] = (state.consumables[r.itemId] || 0) + addQty;
          spawnFloatingText(player.x, player.y - 52, `+${addQty} ${r.name}`, "#81c784", 0.90);
          if (window.GameLog) window.GameLog(`Mochila: +${addQty}x ${r.name}`, "loot");
          anyCollected = true;
        }
      }
    }

    if (window.FragmentSystem && currentMap) {
      const fragDrops = window.FragmentSystem.rollFragmentDrops(monster, currentMap.id, state, Math.random, null, dropOpts);
      for (const fd of fragDrops) {
        if (!fd.fromMap500Boss && !allowDrop({ kind: "fragment", fragmentId: fd.fragmentId, name: fd.name, rarity: "gold" })) continue;
        const addQty = Math.max(1, Number(fd.qty || 1));
        window.FragmentSystem.addFragments(state, fd.fragmentId, addQty);
        emitParticles(player.x, player.y - 16, "#ffd54f", 16);
        spawnFloatingText(player.x, player.y - 68, `★ +${addQty} ${fd.name}!`, "#ffd54f", 1.10);
        if (window.GameLog) window.GameLog(`Mochila: +${addQty}x ${fd.name}${fd.fromMap500Boss ? " (Chefe 500 Kills 100%)" : (fd.pityTriggered ? " (Pity)" : "")}`, "loot");
        if (window.NetworkSync && window.NetworkSync.validateFragmentDrop) {
          window.NetworkSync.validateFragmentDrop(fd.fragmentId, addQty, monster.templateId || monster.name, currentMap.id).catch(() => {});
        }
        anyCollected = true;
      }
    }

    if (window.CraftManager) {
      const dCfg = window.ProgressionSystem ? window.ProgressionSystem.getConfig().dropsCfg : null;
      const matDrops = window.CraftManager.rollCraftMaterialDrops(monster, dCfg, Math.random, dropOpts);
      for (const md of matDrops) {
        if (!allowDrop({ kind: "material", isCraftMaterial: true, materialId: md.materialId, name: md.name, rarity: md.rarity || "common" })) continue;
        const addQty = Math.max(1, Number(md.qty || 1));
        window.CraftManager.addMaterial(state, md.materialId, addQty);
        const rCol = md.rarity === "epic" ? "#ce93d8" : md.rarity === "rare" ? "#4fc3f7" : md.rarity === "uncommon" ? "#81c784" : "#e0f2f1";
        emitParticles(player.x, player.y - 14, rCol, 12);
        spawnFloatingText(player.x, player.y - 58, `⚒ +${addQty} ${md.name}`, rCol, 0.96);
        if (window.GameLog) window.GameLog(`Mochila: +${addQty}x ${md.name}`, "loot");
        anyCollected = true;
      }
    }
    if (anyCollected && uiSyncCb) uiSyncCb();
  }

  function metaGrantRareItem() {
    if (!window.CraftManager || !window.ProgressionSystem) return;
    try {
      const dropsCfg = window.ProgressionSystem.getConfig().dropsCfg;
      const fakeBoss = { isBoss: true, level: Math.max(1, state.level || 1) };
      const mats = window.CraftManager.rollCraftMaterialDrops
        ? window.CraftManager.rollCraftMaterialDrops(fakeBoss, dropsCfg, Math.random, null) : [];
      for (const md of mats || []) {
        const addQty = Math.max(1, Number(md.qty || 1));
        window.CraftManager.addMaterial(state, md.materialId, addQty);
        spawnFloatingText(player.x, player.y - 58, `⚒ +${addQty} ${md.name} (raro!)`, "#ce93d8", 1.0);
        if (window.GameLog) window.GameLog(`Mochila: +${addQty}x ${md.name} (material raro da semana)`, "loot");
      }
    } catch (_) {}
  }

  /** Helpers para os sistemas meta concederem recompensas durante kills. */
  function buildMetaKillHelpers() {
    return {
      rng: Math.random,
      grantGold: (n) => {
        state.gold += Math.max(0, Math.round(Number(n) || 0));
        spawnFloatingText(player.x, player.y - 72, `+${Math.round(Number(n))} Ouro`, "#f5c84c", 1.0);
      },
      grantShards: (n) => {
        state.shards += Math.max(0, Math.round(Number(n) || 0));
        spawnFloatingText(player.x, player.y - 86, `+${Math.round(Number(n))} Cristais`, "#72e6ff", 1.0);
      },
      grantMaterial: (id, qty) => {
        if (window.CraftManager) window.CraftManager.addMaterial(state, id, Math.max(1, Math.round(Number(qty) || 1)));
        else if (!state.materials) state.materials = { [id]: Math.max(1, Math.round(Number(qty) || 1)) };
        else state.materials[id] = (state.materials[id] || 0) + Math.max(1, Math.round(Number(qty) || 1));
        spawnFloatingText(player.x, player.y - 92, `+${Math.round(Number(qty) || 1)} Sangue de Cavaleiro`, "#ff8a80", 1.0);
      },
      grantRareItem: metaGrantRareItem,
      grantRandomShards: (qty) => {
        const cfg = window.MetaBonus.getConfig();
        const msg = window.ConstellationSystem
          ? window.ConstellationSystem.grantRandomShards(state, cfg ? cfg.constellations : null, qty) : null;
        if (msg) spawnFloatingText(player.x, player.y - 92, msg.slice(0, 44), "#ffd54f", 1.0);
        return msg;
      },
      grantConstellationShards: (constId, qty) => {
        const cfg = window.MetaBonus.getConfig();
        const msg = constId
          ? (window.ConstellationSystem ? window.ConstellationSystem.grantConstellationShards(state, constId, qty, cfg ? cfg.constellations : null) : null)
          : null;
        if (msg) spawnFloatingText(player.x, player.y - 92, msg.slice(0, 44), "#ffd54f", 1.0);
        return msg;
      }
    };
  }

  function ensureAutoSellRules() {
    if (!state.autoSellRules || typeof state.autoSellRules !== "object") state.autoSellRules = {};
    return state.autoSellRules;
  }

  function autoSellKey(kind, id) {
    return `${kind}:${id}`;
  }

  function getAutoSellRule(kind, id) {
    const rules = state.autoSellRules;
    return Boolean(rules && rules[autoSellKey(kind, id)]);
  }

  function setAutoSellRule(kind, id, on) {
    const rules = ensureAutoSellRules();
    const key = autoSellKey(kind, id);
    if (on) rules[key] = true;
    else delete rules[key];
    if (uiSyncCb) uiSyncCb();
    return getAutoSellRule(kind, id);
  }

  function getAutoSellRules() {
    return Object.assign({}, ensureAutoSellRules());
  }

  // Preço de venda de pilha (Mercado / auto-venda), com tier do material resolvido via CraftManager.
  function resolveStackPrice(kind, id, qty) {
    const PS = window.ProgressionSystem;
    let tierIndex = null;
    if (kind === "material" && window.CraftManager && typeof window.CraftManager.getMaterial === "function") {
      const mat = window.CraftManager.getMaterial(id);
      tierIndex = mat ? Number(mat.tierIndex) || 1 : 1;
    }
    if (PS && typeof PS.getStackSellPrice === "function") {
      return PS.getStackSellPrice(kind, id, qty, tierIndex);
    }
    return { unit: 8, qty: Math.max(1, qty | 0), total: 8 * Math.max(1, qty | 0) };
  }

  // Venda manual de pilha (Mercado). Ignora proteções de craft — é ação explícita do jogador,
  // mas mantém a trava de itens bloqueados no inventário de equipamentos.
  function sellStack(kind, id, qty) {
    if (!state) return { ok: false, error: "sem estado" };
    const kind2 = kind === "fragment" ? "fragments" : kind === "material" ? "materials" : "consumables";
    const store = state[kind2];
    if (!store || typeof store[id] !== "number" || store[id] <= 0) return { ok: false, error: "Sem esse item." };
    const have = Math.floor(store[id]);
    const n = Math.max(1, Math.min(have, Math.floor(Number(qty) || have)));
    const price = resolveStackPrice(kind, id, n);
    store[id] = have - n;
    if (store[id] <= 0) delete store[id];
    state.gold = Math.max(0, Number(state.gold) || 0) + price.total;
    spawnFloatingText(player.x, player.y - 56, `+${price.total} Ouro (venda)`, "#f5c84c", 1.0);
    if (window.GameLog) window.GameLog(`Mercado: vendeu ${n}x ${id} por ${price.total} ouro (${price.unit}/un).`, "loot");
    if (uiSyncCb) uiSyncCb();
    return { ok: true, sold: n, gold: price.total, unit: price.unit, remaining: store[id] || 0 };
  }

  function pickupDrop(dropId) {
    const idx = groundDrops.findIndex((d) => d.id === dropId);
    if (idx === -1) return null;
    const d = groundDrops[idx];

    if (d.kind === "material") {
      const addQty = Math.max(1, Number(d.qty || 1));
      // Auto-venda: regra por item definida no Mercado — converte o drop em ouro na coleta.
      if (getAutoSellRule("material", d.materialId)) {
        const price = resolveStackPrice("material", d.materialId, addQty);
        state.gold = Math.max(0, Number(state.gold) || 0) + price.total;
        groundDrops.splice(idx, 1);
        spawnFloatingText(player.x, player.y - 54, `+${price.total} Ouro (auto)`, "#ffd54f", 0.95);
        emitParticles(player.x, player.y - 16, "#ffd54f", 8);
        if (window.GameLog) window.GameLog(`Auto-venda: ${addQty}x ${d.name} → +${price.total} ouro.`, "loot");
        if (uiSyncCb) uiSyncCb();
        return d;
      }
      if (window.CraftManager) {
        window.CraftManager.addMaterial(state, d.materialId, addQty);
      } else {
        if (!state.materials) state.materials = {};
        state.materials[d.materialId] = (state.materials[d.materialId] || 0) + addQty;
      }
      groundDrops.splice(idx, 1);
      const rCol = d.rarity === "epic" ? "#ce93d8" : d.rarity === "rare" ? "#4fc3f7" : d.rarity === "uncommon" ? "#81c784" : "#e0f2f1";
      spawnFloatingText(player.x, player.y - 54, `+${addQty} ${d.name}`, rCol, 0.98);
      emitParticles(player.x, player.y - 16, rCol, 10);
      if (window.GameLog) window.GameLog(`Material de forja: ${addQty}x ${d.name}`, "loot");
      if (uiSyncCb) uiSyncCb();
      return d;
    }

    if (d.kind === "fragment") {
      const addQty = Math.max(1, Number(d.qty || 1));
      // Auto-venda de fragmentos: obs. pity só avança quando o fragmento é coletado de verdade.
      if (getAutoSellRule("fragment", d.fragmentId)) {
        const price = resolveStackPrice("fragment", d.fragmentId, addQty);
        state.gold = Math.max(0, Number(state.gold) || 0) + price.total;
        groundDrops.splice(idx, 1);
        spawnFloatingText(player.x, player.y - 56, `+${price.total} Ouro (auto)`, "#ffd54f", 0.95);
        emitParticles(player.x, player.y - 16, "#ffd54f", 8);
        if (window.GameLog) window.GameLog(`Auto-venda: ${addQty}x ${d.name} → +${price.total} ouro.`, "loot");
        if (uiSyncCb) uiSyncCb();
        return d;
      }
      if (window.FragmentSystem) {
        window.FragmentSystem.addFragments(state, d.fragmentId, addQty);
      } else {
        if (!state.fragments) state.fragments = {};
        state.fragments[d.fragmentId] = (state.fragments[d.fragmentId] || 0) + addQty;
      }
      groundDrops.splice(idx, 1);
      spawnFloatingText(player.x, player.y - 56, `+${addQty} ${d.name}`, "#ffd54f", 1.05);
      emitParticles(player.x, player.y - 16, "#ffd54f", 14);
      if (window.GameLog) window.GameLog(`Fragmento obtido: ${addQty}x ${d.name}${d.pityTriggered ? " (Pity)" : ""}`, "loot");
      if (window.NetworkSync && window.NetworkSync.validateFragmentDrop) {
        window.NetworkSync.validateFragmentDrop(d.fragmentId, addQty, d.sourceMonsterId, currentMap ? currentMap.id : state.regionId).catch(() => {});
      }
      if (uiSyncCb) uiSyncCb();
      return d;
    }

    if (d.kind === "consumable") {
      if (!state.consumables) state.consumables = {};
      const addQty = Math.max(1, Number(d.qty || 1));
      if (getAutoSellRule("consumable", d.consumableId)) {
        const price = resolveStackPrice("consumable", d.consumableId, addQty);
        state.gold = Math.max(0, Number(state.gold) || 0) + price.total;
        groundDrops.splice(idx, 1);
        spawnFloatingText(player.x, player.y - 52, `+${price.total} Ouro (auto)`, "#ffd54f", 0.95);
        emitParticles(player.x, player.y - 16, "#ffd54f", 8);
        if (window.GameLog) window.GameLog(`Auto-venda: ${addQty}x ${d.name} → +${price.total} ouro.`, "loot");
        if (uiSyncCb) uiSyncCb();
        return d;
      }
      state.consumables[d.consumableId] = (state.consumables[d.consumableId] || 0) + addQty;
      groundDrops.splice(idx, 1);
      spawnFloatingText(player.x, player.y - 52, `+${addQty} ${d.name}`, "#81c784", 0.92);
      if (window.GameLog) window.GameLog(`Coletou: ${addQty}x ${d.name}`, "loot");
      if (uiSyncCb) uiSyncCb();
      return d;
    }

    groundDrops.splice(idx, 1);
    return null;
  }

  function useConsumable(itemId) {
    if (!state || !state.consumables) return false;
    const qty = state.consumables[itemId] || 0;
    if (qty <= 0) return false;
    const def = (C.CONSUMABLES || []).find((c) => c.id === itemId);
    if (!def) return false;

    const potCd = Number(C.POTION_COOLDOWN_SEC || 5.0);
    if (def.type === "hp" && hpPotionCd > 0) {
      spawnFloatingText(player.x, player.y - 46, `⏳ Poção HP (${hpPotionCd.toFixed(1)}s)`, "#ffb74d", 0.85);
      return false;
    }
    if (def.type !== "hp" && cosmoPotionCd > 0) {
      spawnFloatingText(player.x, player.y - 46, `⏳ Elixir Cosmo (${cosmoPotionCd.toFixed(1)}s)`, "#80deea", 0.85);
      return false;
    }

    const stats = getComputedStats();
    if (def.type === "hp") {
      if (player.hp >= stats.maxHp) return false;
      const heal = Math.max(1, Math.round(Math.max(def.amount, Math.round(stats.maxHp * def.pct)) * (rift ? rift.healMult() : 1)));
      player.hp = Math.min(stats.maxHp, player.hp + heal);
      hpPotionCd = potCd;
      spawnFloatingText(player.x, player.y - 50, `+${heal} HP`, "#66bb6a", 1.0);
      emitParticles(player.x, player.y - 16, "#66bb6a", 10);
    } else {
      if (player.cosmo >= stats.maxCosmo) return false;
      const restore = Math.max(def.amount, Math.round(stats.maxCosmo * def.pct));
      player.cosmo = Math.min(stats.maxCosmo, player.cosmo + restore);
      cosmoPotionCd = potCd;
      spawnFloatingText(player.x, player.y - 50, `+${restore} Cosmo`, "#4fc3f7", 1.0);
      emitParticles(player.x, player.y - 16, "#4fc3f7", 10);
    }

    state.consumables[itemId] = qty - 1;
    if (uiSyncCb) uiSyncCb();
    return true;
  }

  function useBestPotion(type) {
    if (!state || !state.consumables) return false;
    const hpRatio = player.hp / Math.max(1, player.maxHp);
    const cosmoRatio = player.cosmo / Math.max(1, player.maxCosmo);
    const order = type === "hp"
      ? (hpRatio < 0.42 ? ["hp_pot_l", "hp_pot_m", "hp_pot_s"] : hpRatio < 0.72 ? ["hp_pot_m", "hp_pot_s", "hp_pot_l"] : ["hp_pot_s", "hp_pot_m", "hp_pot_l"])
      : (cosmoRatio < 0.35 ? ["cosmo_pot_l", "cosmo_pot_m", "cosmo_pot_s"] : ["cosmo_pot_m", "cosmo_pot_s", "cosmo_pot_l"]);
    for (const id of order) {
      if ((state.consumables[id] || 0) > 0) {
        return useConsumable(id);
      }
    }
    return false;
  }

  function equipItemById(itemId) {
    const idx = state.inventory.findIndex((it) => it.id === itemId);
    if (idx === -1) return false;
    const item = state.inventory[idx];
    const reqLv = Number(item.levelReq || 1);
    const curLv = Number(getComputedStats().level || state.level || 1);
    if (curLv < reqLv) {
      spawnFloatingText(player.x, player.y - 56, `Requer Nível ${reqLv}!`, "#ff8a80", 1.0);
      return false;
    }
    const prev = state.equipment[item.slot];
    state.equipment[item.slot] = item;
    state.inventory.splice(idx, 1);
    if (prev) state.inventory.push(prev);
    spawnFloatingText(player.x, player.y - 56, `Equipou: ${item.name}`, "#8be9ff", 0.95);
    if (uiSyncCb) uiSyncCb();
    return true;
  }

  function retreatToSanctuary() {
    loadRegion("sanctuary_athena", 19, 20, { manualTeleport: true });
    spawnFloatingText(player.x, player.y - 60, "Recuou para o Santuário!", "#ffd54f", 1.1);
  }

  function sellItemsByFilter(filterFn) {
    let soldCount = 0;
    let goldEarned = 0;
    state.inventory = state.inventory.filter((it) => {
      if (it && (it.locked || it.autoSellProtected)) return true;
      if (window.FragmentSystem && window.FragmentSystem.isProtectedFromAutoSell(it)) return true;
      if (window.CraftManager && window.CraftManager.isMaterialProtected(it, state)) return true;
      if (filterFn(it)) {
        if (window.ProgressionSystem) {
          goldEarned += window.ProgressionSystem.getItemSellPrice(it);
        } else {
          const rDef = C.RARITIES[it.rarity] || C.RARITIES.common;
          goldEarned += rDef.price || 25;
        }
        soldCount += 1;
        return false;
      }
      return true;
    });
    if (soldCount > 0) {
      state.gold += goldEarned;
      spawnFloatingText(player.x, player.y - 56, `+${goldEarned} Ouro (${soldCount} itens)`, "#f5c84c", 1.0);
      if (uiSyncCb) uiSyncCb();
    }
    return { soldCount, goldEarned };
  }

  function applyXpGain(rawXp) {
    const maxLv = window.ProgressionSystem ? window.ProgressionSystem.getMaxLevel() : 600;
    // Despertar (Fase B): abaixo do nível recorde o XP rende ×catchUpXpMult;
    // no recorde ou acima, 1/(1+0.15×N) com piso 0.5.
    const awXpFactor = (window.AwakeningSystem && typeof window.AwakeningSystem.getXpRateFactor === "function")
      ? window.AwakeningSystem.getXpRateFactor(state) : 1;
    const gain = Math.max(0, Math.round((rawXp || 0) * awXpFactor));
    if (gain <= 0) return;

    const indMode = window.CharacterManager && window.CharacterManager.getProgressionMode() === "independent";
    const charSlot = indMode ? window.CharacterManager.getCharacterState(state, state.saintId) : null;

    if (state.level >= maxLv) {
      state.xp = 0;
      state.xpToNext = 0;
      if (charSlot) { charSlot.level = state.level; charSlot.xp = 0; charSlot.xpToNext = 0; }
      return;
    }

    state.xp += gain;
    state.xpToNext = window.ProgressionSystem ? window.ProgressionSystem.getXpRequired(state.level) : state.xpToNext;

    while (state.level < maxLv && state.xp >= state.xpToNext && state.xpToNext > 0) {
      const prevLvForTal = state.level;
      state.xp -= state.xpToNext;
      state.level += 1;
      state.xpToNext = window.ProgressionSystem
        ? window.ProgressionSystem.getXpRequired(state.level)
        : Math.round(state.xpToNext * 1.28 + 30);

      if (charSlot) {
        charSlot.level = state.level;
        charSlot.xp = state.xp;
        charSlot.xpToNext = state.xpToNext;
      }

      const st = getComputedStats();
      player.maxHp = st.maxHp;
      player.hp = st.maxHp;
      player.cosmo = st.maxCosmo;
      spawnFxBurst(player.x, player.y - 16, 1);
      emitParticles(player.x, player.y - 16, "#f5c84c", 26);
      spawnFloatingText(player.x, player.y - 64, `NÍVEL ${state.level}!`, "#f5c84c", 1.25);
      if (window.GameLog) window.GameLog(`Subiu para o Nível ${state.level}!`, "loot");

      if (window.TalentSystem && typeof window.TalentSystem.computeEarnedPointsForLevel === "function") {
        const gainedPts = window.TalentSystem.computeEarnedPointsForLevel(state.level) - window.TalentSystem.computeEarnedPointsForLevel(prevLvForTal);
        if (gainedPts > 0) {
          spawnFloatingText(player.x, player.y - 90, `✦ +${gainedPts} PONTO DE TALENTO! [N]`, "#80e8ff", 1.18);
          if (window.GameLog) {
            window.GameLog(`✦ Marco Cósmico Nv.${state.level}! Você ganhou +${gainedPts} Ponto(s) de Talento (atalho [N]).`, "loot");
          }
          if (window.TalentUI && typeof window.TalentUI.refreshBadge === "function") {
            window.TalentUI.refreshBadge();
          }
        }
      }
    }

    if (state.level >= maxLv) {
      state.xp = 0;
      state.xpToNext = 0;
    }
    if (charSlot) {
      charSlot.level = state.level;
      charSlot.xp = state.xp;
      charSlot.xpToNext = state.xpToNext;
    }
  }

  /** Número de dano; com "multi_hit" o mesmo total aparece em vários golpes. */
  function showDamageNumbers(m, dmg, prefix, color, scale, effects) {
    const n = SE && effects ? SE.multiHitCount(effects) : 1;
    if (n <= 1 || dmg < n) {
      spawnFloatingText(m.x, m.y - 44, prefix + dmg, color, scale);
      return;
    }
    SE.splitDamage(dmg, n).forEach((part, i) => {
      spawnFloatingText(m.x + (i - (n - 1) / 2) * 12, m.y - 44 - i * 9, (i === 0 ? prefix : "") + part, color, scale * (i === n - 1 ? 1.06 : 0.9));
    });
  }

  function damageMonster(m, rawDmg, isSkill = false, color = "#fff", slowInfo = null, damageType = "physical", suppressGenericFx = false, extraOpts = null) {
    if (!m || m.state === "dead") return;
    if (!m.isTrainer) markCombat();
    const stats = getComputedStats();
    const saint = getSaintDef();
    const CM = window.CombatManager;
    const stance = CM ? CM.getStance() : null;

    if (CM && !m.isTrainer) {
      const hitRes = CM.computeHitAndDodge({
        attackerLv: state.level || 1,
        defenderLv: m.level || 1,
        hitBonus: stats.hitBonus || 0,
        dodgeBonus: 0,
        stance,
        isPlayerAttacking: true
      });
      if (!hitRes.hit) {
        if (m.state === "patrol") m.state = "chase";
        spawnFloatingText(m.x, m.y - 44, "ESQUIVOU!", "#b0bec5", 0.95);
        if (window.GameLog) window.GameLog(`${m.name} esquivou do seu ataque!`, "warn");
        return;
      }
    }

    const pfx = getProezaFx();
    const proezaPre = pfx ? pfx.preHit(m, { isSkill, skillId: extraOpts && extraOpts.skillId, kind: extraOpts && extraOpts.kind }) : { mult: 1, forceCrit: false, texts: [] };
    if (proezaPre && Array.isArray(proezaPre.texts)) for (const ptx of proezaPre.texts) spawnFloatingText(m.x, m.y - 58, ptx.msg, ptx.color, ptx.scale || 1.0);
    const wasSlowed = m.slowTimer > 0;
    const shatterBonus = (isSkill && wasSlowed && damageType === "ice")
      ? Math.max(extraOpts?.shatterBonus || 0, stats.shatterBonus || saint.passive?.shatterBonus || 0)
      : 0;
    const hitEffects = (SE && extraOpts && Array.isArray(extraOpts.effects) && extraOpts.effects.length) ? extraOpts.effects : null;
    // Finalizador: consome as marcas do alvo antes do golpe
    const markHit = hitEffects ? SE.preHit(m, hitEffects) : { mult: 1, consumed: 0 };
    if (markHit.consumed > 0) spawnFloatingText(m.x, m.y - 76, `FINALIZADOR x${markHit.consumed}!`, "#ff5252", 1.1);
    const relicHit = relicFx ? relicFx.preHit(m, isSkill) : null;
    if (relicHit && relicHit.text) spawnFloatingText(m.x, m.y - 90, relicHit.text, "#e1bee7", 1.05);
    const effectiveRawDmg = Math.round((shatterBonus > 0 ? rawDmg * (1 + shatterBonus) : rawDmg) * markHit.mult * (rift ? rift.playerDmgMult(m) : 1) * (relicHit ? relicHit.mult : 1) * (proezaPre && proezaPre.mult ? proezaPre.mult : 1));

    const critChance = Math.min(0.85, (stats.critChance || 0.14) + (relicFx ? relicFx.critBonus() : 0));
    const crit = (proezaPre && proezaPre.forceCrit) ? true : Math.random() < critChance;
    // Canal "crit" das Proezas: críticos reais alimentam o Fluxo Cósmico
    // (progresso de proeza + Cosmo por crítico). Bonecos de treino não contam.
    if (crit && !m.isTrainer) {
      if (pfx && pfx.onCrit) pfx.onCrit(player);
      awardProezaEvent("crit", m.level);
    }
    let dmg = 0;
    let outColor = color;
    let rollInfo = null;

    if (CM) {
      const resists = CM.getMonsterResistances(m, currentMap ? currentMap.id : state.regionId);
      rollInfo = CM.computeDamageRoll({
        attackerAtk: effectiveRawDmg,
        defenderDef: m.def || 0,
        skillMult: isSkill ? (stats.skillDmgMult || 1.0) : 1.0,
        damageType,
        monsterResists: resists,
        stance,
        isCrit: crit
      });
      dmg = rollInfo.damage;
      outColor = rollInfo.color || color;
    } else if (window.BalanceSystem) {
      rollInfo = window.BalanceSystem.computeDamage({
        attackerAtk: effectiveRawDmg,
        defenderDef: m.def || 0,
        skillMult: isSkill ? (stats.skillDmgMult || 1.0) : 1.0,
        isCrit: crit
      });
      dmg = rollInfo.damage;
    } else {
      dmg = window.ProgressionSystem
        ? window.ProgressionSystem.computeDamage({ attackerAtk: effectiveRawDmg, defenderDef: m.def || 0, skillMult: 1.0, isCrit: crit }).damage
        : Math.round(effectiveRawDmg * (crit ? 1.55 : 1.0));
    }

    if (combatDebug && window.GameLog) {
      const varTxt = rollInfo ? rollInfo.variance : "1.00";
      const defTxt = rollInfo ? rollInfo.defFactor : "-";
      const multTxt = rollInfo ? rollInfo.multsTotal : (crit ? "1.55" : "1.00");
      window.GameLog(`[DEBUG DMG] Você -> ${m.name} | base=${Math.round(effectiveRawDmg)} | var=${varTxt} | defMit=${defTxt} (DEF ${m.def || 0}) | mults=${multTxt} | final=${dmg}`, "info");
    }

    // Bônus temáticos de 5 peças de conjunto e passivas de classe
    if (crit) {
      player.cosmo = Math.min(player.maxCosmo, player.cosmo + 4 + (stats.critCosmoBonus || 0));
      if (pfx) pfx.onCrit(player);
      if (stats.critDmgBonus > 0) {
        dmg = Math.round(dmg * (1 + stats.critDmgBonus));
      }
    }
    if (isSkill && stats.aoeDmgPct > 0) {
      dmg = Math.round(dmg * (1 + stats.aoeDmgPct));
    }
    // Lâmina Espectral: o ataque básico bate 3 vezes (3 números na tela)
    const shownEffects = relicHit && relicHit.multiHit > 1 ? [{ type: "multi_hit", count: relicHit.multiHit }] : hitEffects;
    if (relicHit && relicHit.finalMult > 1) dmg = Math.round(dmg * relicHit.finalMult);

    if (m.isTrainer) {
      m.hp = Math.max(Math.round(m.maxHp * 0.12), m.hp - dmg);
      if (m.hp <= m.maxHp * 0.16) m.hp = m.maxHp;
      m.hitFlash = 0.18;
      m.lastTrainerHitAt = Date.now();
      m.state = "trainer";
      state.stats.totalDamage += dmg;
      const prefix = (shatterBonus > 0 ? "ESTILHAÇAR! " : "") + (crit ? "CRÍTICO " : "");
      if (hitEffects) SE.applyOnHit(m, hitEffects).forEach((t, i) => spawnFloatingText(m.x, m.y - 60 - i * 13, t.text, t.color, 0.88));
      showDamageNumbers(m, dmg, prefix, crit ? "#ffd54f" : (isSkill ? (outColor || "#72e6ff") : "#ffffff"), crit ? 1.18 : 0.96, shownEffects);
      emitParticles(m.x, m.y - 18, isSkill ? (outColor || "#72e6ff") : "#ffd54f", isSkill ? 14 : 7);
      if (isSkill && !suppressGenericFx) spawnFxBurst(m.x, m.y - 16, 0);
      return;
    }

    if (!m.isTrainer) {
      cosmicCombo = Math.min(30, cosmicCombo + 1);
      cosmicComboTimer = 4.0;
      if (cosmicCombo >= 5 && cosmicCombo % 5 === 0) {
        const surgeBonus = Math.max(1, Math.round(dmg * 0.16));
        dmg += surgeBonus;
        spawnFloatingText(m.x, m.y - 62, `COMBO CÓSMICO x${cosmicCombo}!`, "#80e8ff", 1.12);
        if (player.charBuffTimer <= 0 && player.charBuffCooldown <= 0) {
          triggerCharacterBuff();
        }
      }
    }

    // Essência: esquiva, pele de pedra/resiliência, couraça, égide (escudo), espinhos
    const essRt = essOf(m);
    let essIn = null;
    if (essRt) {
      essIn = ESS.modifyIncoming(essRt, dmg, { isSkill, isCrit: crit });
      dmg = essIn.damage;
      if (essIn.dodged || essIn.text === "INVULNERÁVEL") {
        if (m.state === "patrol") m.state = "chase";
        spawnFloatingText(m.x, m.y - 44, essIn.dodged ? "ESQUIVOU!" : "INVULNERÁVEL", essIn.dodged ? "#b0bec5" : "#ffe082", 0.95);
        return;
      }
      if (essIn.absorbed > 0) spawnFloatingText(m.x + 16, m.y - 58, `🛡 ${essIn.absorbed}`, "#90caf9", 0.82);
    }

    m.hp = Math.max(0, m.hp - dmg);
    const proezaPost = pfx ? pfx.registerHit(m, { isSkill, skillId: extraOpts && extraOpts.skillId, kind: extraOpts && extraOpts.kind, dmg }) : null;
    if (proezaPost && proezaPost.extraHitPct > 0 && m.hp > 0) {
      spawnFloatingText(m.x, m.y - 62, "🌠 CADEIA!", "#ffd54f", 1.0);
      damageMonster(m, Math.max(1, Math.round(rawDmg * proezaPost.extraHitPct)), isSkill, color, slowInfo, damageType, true, { kind: "extra" });
    }
    m.hitFlash = 0.14;
    if (essRt) {
      if (essIn && essIn.reflect > 0 && !rift) {
        const refl = Math.min(essIn.reflect, ESS.reflectCap(stats.maxHp || player.maxHp));
        if (player.hp - refl > 1) {
          player.hp -= refl;
          spawnFloatingText(player.x - 14, player.y - 40, `🌵 -${refl}`, "#ffab91", 0.82);
        }
      }
      const ah = ESS.afterHurt(essRt, m.hp);
      if (ah.healHp > 0) {
        m.hp = Math.min(m.maxHp, m.hp + ah.healHp);
        spawnFloatingText(m.x, m.y - 70, `+${ah.healHp}`, "#a5d6a7", 0.9);
      }
      if (ah.text) spawnFloatingText(m.x, m.y - 84, `${essRt.ess.icon} ${ah.text}`, "#ffcc80", 1.0);
      if (ah.rally) {
        const rallyPx = ((essRt.ess.mechanics.find((x) => x.type === "chamado") || {}).radiusTiles || 5) * TS;
        for (const o of monsters) {
          if (o === m || o.state !== "patrol" || o.isTrainer || o.isBoss) continue;
          if (Math.hypot(o.x - m.x, o.y - m.y) <= rallyPx) o.state = "chase";
        }
      }
    }
    if (stats.lifeStealPct > 0 && dmg > 0) {
      const leech = Math.max(1, Math.round(dmg * stats.lifeStealPct * (rift ? rift.healMult() : 1)));
      player.hp = Math.min(player.maxHp, player.hp + leech);
    }
    if (stats.frostSlowPct > 0) {
      m.slowFactor = Math.max(m.slowFactor || 0, Math.min(0.75, stats.frostSlowPct));
      m.slowTimer = Math.max(m.slowTimer || 0, 2.5);
      m.slowTint = "ice";
    }
    if (slowInfo && slowInfo.slowPct > 0 && slowInfo.slowDuration > 0) {
      m.slowFactor = Math.max(m.slowFactor || 0, Math.min(0.75, slowInfo.slowPct));
      m.slowTimer = Math.max(m.slowTimer || 0, slowInfo.slowDuration);
      m.slowTint = damageType === "ice" ? "ice" : "chain";
    }
    // Congelamento (bônus de Aquário/Atlas): chance de travar o alvo por um instante
    if ((stats.freezeChancePct || 0) > 0 && Math.random() < stats.freezeChancePct) {
      m.slowFactor = Math.max(m.slowFactor || 0, 0.78);
      m.slowTimer = Math.max(m.slowTimer || 0, 1.6);
      m.slowTint = "ice";
      spawnFloatingText(m.x, m.y - 58, "❄ CONGELADO!", "#81d4fa", 1.0);
    }
    if (m.state === "patrol") m.state = "chase";
    state.stats.totalDamage += dmg;

    const prefix = (shatterBonus > 0 ? "ESTILHAÇAR! " : "") + (crit ? "CRÍTICO " : "");
    if (hitEffects && m.hp > 0) SE.applyOnHit(m, hitEffects).forEach((t, i) => spawnFloatingText(m.x, m.y - 60 - i * 13, t.text, t.color, 0.88));
    if (relicFx && m.hp > 0) relicFx.postHit(m, isSkill, relicHit).forEach((t, i) => spawnFloatingText(m.x, m.y - 74 - i * 13, t.text, t.color, 0.88));
    showDamageNumbers(m, dmg, prefix, shatterBonus > 0 ? "#84ffff" : (crit ? "#ffd54f" : outColor), (crit || shatterBonus > 0) ? 1.18 : 0.96, shownEffects);
    emitParticles(m.x, m.y - 16, isSkill ? (outColor || "#52c4ff") : "#ffd54f", isSkill ? 16 : 7);
    if (isSkill && !suppressGenericFx) spawnFxBurst(m.x, m.y - 16, 0);
    if (!fastForwardActive && window.GameLog && (crit || isSkill)) {
      window.GameLog(`${prefix}Causou ${dmg} (${damageType}) em ${m.name}.`, "info");
    }

    if (m.hp <= 0) {
      if (pfx) pfx.onKill(m);
      m.state = "dead";
      if (m.fromSpawnFile && Array.isArray(m.respawnRange)) {
        scheduleSpawnFileRespawn(m);
      } else {
        const rMin = Math.max(15, Number(m.respawnMin || zonesGlobalCfg.respawnSecMin || 15));
        const rMax = Math.max(rMin, Number(m.respawnMax || zonesGlobalCfg.respawnSecMax || 40));
        const jitter = 0.88 + Math.random() * 0.24;
        const rolledResp = Math.max(rMin, Math.min(rMax, Math.round((m.respawnSec || rMin) * jitter)));
        m.respawnMaxTimer = rolledResp;
        m.respawnMax = rolledResp;
        m.respawnTimer = rolledResp;
      }
      m.slowTimer = 0;
      m.slowFactor = 0;
      if (SE) SE.clearMonster(m);
      if (essRt) {
        const burst = ESS.onDeath(essRt);
        if (burst && Math.hypot(player.x - m.x, player.y - m.y) <= burst.radiusTiles * TS) {
          const bd = Math.max(1, Math.round((stats.maxHp || player.maxHp) * burst.burstPctHp));
          if (player.hp - bd > 1) {
            player.hp -= bd;
            spawnFloatingText(player.x, player.y - 48, `💥 -${bd}`, "#ff7043", 1.0);
          }
          emitParticles(m.x, m.y - 16, "#ff7043", 22);
        }
      }
      m.essRt = undefined;
      if (selectedMonsterId === m.id) selectedMonsterId = null;

      const xpRes = window.ProgressionSystem
        ? window.ProgressionSystem.computeMonsterXpGain(state.level, m)
        : { xp: m.xp || 20, multiplier: 1.0 };
      const mapMaxLv = (currentMap && monsters.length)
        ? monsters.reduce((mx, x) => Math.max(mx, Number(x.level || 1)), 1)
        : 600;
      const inCurrentBand = state.level <= mapMaxLv + 2;
      const effMult = inCurrentBand ? Math.max(xpRes.multiplier, 0.75) : xpRes.multiplier;
      const baseXp = Math.max(1, Number((m && (m.xpBase ?? m.xp)) || 10));
      const adjustedXp = Math.max(1, Math.round(baseXp * effMult));
      const xpRateMult = Number((window.SSConfig && window.SSConfig.XP_RATE_MULT) || 1.0);
      const challengeBonus = m.isBoss ? 1.50 : (m.isMiniBoss ? 1.15 : 1.0);
      const instanceBonus = getInstanceBonuses(m);
      const metaXpMult = 1 + (window.MetaBonus ? Number(window.MetaBonus.getBonus(state).xpPct || 0) : 0);
      // Ritmo de Caça (r8): sequência de abates na janela acelera a XP — os
      // números vêm de SSConfig.KILL_STREAK, os mesmos que o servidor usa.
      const nowMs = Date.now();
      const streakWin = ((C.KILL_STREAK && C.KILL_STREAK.windowSec) || 8) * 1000;
      killStreakCount = (nowMs - killStreakLastAt <= streakWin) ? killStreakCount + 1 : 1;
      killStreakLastAt = nowMs;
      const streakMult = C.streakMultFor ? C.streakMultFor(killStreakCount) : 1;
      if (killStreakCount > 1 && killStreakCount % 5 === 0) {
        spawnFloatingText(player.x, player.y - 80, `🔥 Ritmo de Caça ×${streakMult.toFixed(2)}`, "#ffab40", 1.0);
      }
      const xpEarned = Math.max(1, Math.round(adjustedXp * xpRateMult * challengeBonus * instanceBonus.xpMult * metaXpMult * streakMult));

      state.gold += m.gold;
      state.stats.monstersDefeated += 1;
      // Masmorra (r8): abate entra no plano da run + HUD de objetivo
      if (m.isDungeonMob && dungeonRun && m.dungeonId === dungeonRun.dungeonId) {
        dungeonRun.remaining = Math.max(0, dungeonRun.remaining - 1);
        if (dungeonRun.remaining > 0 && dungeonRun.remaining % 5 === 0) {
          spawnFloatingText(player.x, player.y - 94, `⚔️ Restam ${dungeonRun.remaining}`, "#b39ddb", 0.95);
        }
        if (dungeonRun.remaining === 0) {
          spawnFloatingText(player.x, player.y - 94, "🏆 MASMORRA CONCLUÍDA!", "#ffd54f", 1.2);
          finishDungeon().catch(() => {});
        }
      }
      if (window.NetworkSync && window.NetworkSync.reportKill && currentMap && currentMap.id) {
        window.NetworkSync.reportKill({
          m: m.templateId || m.id,
          r: currentMap.id,
          t: fastForwardActive && fastForwardClockMs ? Math.round(fastForwardClockMs) : Date.now(),
          b500: Boolean(m.isMap500Boss),
          rf: m.isRift ? m.riftRunId : undefined,
          rk: m.isRift ? (m.riftClone ? "clone" : m.riftKind) : undefined,
          dg: (m.isDungeonMob && dungeonRun) ? dungeonRun.id : undefined
        });
      }
      recordLiveKillTelemetry();
      if (window.BotManager) {
        window.BotManager.onMonsterKilled(m);
        window.BotManager.onXpGained(xpEarned);
      }
      if (m.isBoss) {
        state.stats.bossesDefeated += 1;
        state.shards += 2;
        if (!state.bossClearedRegions || typeof state.bossClearedRegions !== "object") state.bossClearedRegions = {};
        if (currentMap && currentMap.id) state.bossClearedRegions[currentMap.id] = true;
      } else if (m.isMiniBoss) {
        state.stats.bossesDefeated += 1;
        state.shards += 1;
      } else if (Math.random() < 0.12) {
        state.shards += 1;
      }

      if (m.noRespawn) {
        const rmIdx = monsters.indexOf(m);
        if (rmIdx !== -1) monsters.splice(rmIdx, 1);
      }

      if (currentMap && currentMap.id && !m.isTrainer && !m.isMap500Boss && !m.isRift) {
        if (!state.mapKillCounts || typeof state.mapKillCounts !== "object") state.mapKillCounts = {};
        state.mapKillCounts[currentMap.id] = (Number(state.mapKillCounts[currentMap.id]) || 0) + 1;
        if (state.mapKillCounts[currentMap.id] >= 500 && !monsters.some((x) => x.isMap500Boss && x.state !== "dead")) {
          state.mapKillCounts[currentMap.id] -= 500;
          spawnMap500Boss();
        }
      }

      const modNote = effMult < 0.8 ? ` (${Math.round(effMult * 100)}%)` : (effMult > 1.05 ? ` (+${Math.round((effMult - 1) * 100)}%)` : "");
      const pvpNote = instanceBonus.pvp ? " ⚔️+100% PvP" : "";
      spawnFloatingText(m.x, m.y - 62, `+${m.gold} Ouro  +${xpEarned} XP${modNote}${pvpNote}`, instanceBonus.pvp ? "#ffd54f" : "#b9f6ca", 0.95);
      if (window.GameLog) window.GameLog(`Derrotou ${m.name} (Nv.${m.level}) (+${m.gold} Ouro, +${xpEarned} XP${modNote}${pvpNote})`, "kill");
      maybeDropLoot(m);
      updateQuestsOnKill(m);
      if (!m.isTrainer && getProezaFx()) getProezaFx().onKill(m);
      if (window.MetaBonus) {
        const metaMsgs = window.MetaBonus.onMonsterKilled(state, m, currentMap ? currentMap.id : state.regionId, buildMetaKillHelpers()) || [];
        for (const msg of metaMsgs) {
          spawnFloatingText(player.x, player.y - 84, msg.slice(0, 48), "#ffd54f", 1.06);
          if (window.GameLog) window.GameLog(msg, "loot");
        }
      }
      applyXpGain(xpEarned);
      if (m.isRift && rift) rift.onKill(m);
      if (relicFx) relicFx.onKill(m);
      if (uiSyncCb) uiSyncCb();
    }
  }

  function findBestTarget(maxRange = 280) {
    if (selectedMonsterId) {
      const m = monsters.find((x) => x.id === selectedMonsterId && x.state !== "dead");
      if (m) return m;
      selectedMonsterId = null;
    }
    const safe = isInSafeZone(player.x, player.y);
    let best = null;
    let bestDist = maxRange;
    for (const m of monsters) {
      if (m.state === "dead") continue;
      if (!safe && m.isTrainer) continue;
      const d = Math.hypot(m.x - player.x, m.y - player.y);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    if (best) selectedMonsterId = best.id;
    return best;
  }

  function faceTarget(tx, ty) {
    // Andando, o boneco olha para onde anda; o golpe sai na direção do alvo
    // mesmo assim (projéteis/feixes usam a posição do alvo).
    if (player.moving) return;
    const dx = tx - player.x;
    const dy = ty - player.y;
    if (Math.abs(dx) > Math.abs(dy)) player.facing = dx >= 0 ? 3 : 2;
    else player.facing = dy >= 0 ? 0 : 1;
  }

  function performBasicAttack(explicitTarget = null) {
    if (player.attackTimer > 0) return false;
    const pauseBasic = window.SkillSystem && window.SkillSystem.getConfig() && window.SkillSystem.getConfig().timing && window.SkillSystem.getConfig().timing.pauseBasicDuringHeavy;
    if (pauseBasic && isHeavyCastActive()) return false;
    const stats = getComputedStats();
    const peerTarget = (!explicitTarget && selectedPeerKey && window.WorldSync && window.WorldSync.isPvp && window.WorldSync.isPvp())
      ? peerPlayers.find((p) => p.key === selectedPeerKey && p.hp > 0)
      : null;
    if (peerTarget && !isInSafeZone(player.x, player.y) && !isInSafeZone(peerTarget.x, peerTarget.y)) {
      const distPeer = Math.hypot(peerTarget.x - player.x, peerTarget.y - player.y);
      if (distPeer <= 210) {
        const CM = window.CombatManager;
        player.attackTimer = getBasicAttackIntervalSec() + carryAttackOvershoot();
        if (CM) CM.resetAttackTimer(state.saintId, player.attackTimer);
        startAttackAnim(0.28, player.attackTimer);
        faceTarget(peerTarget.x, peerTarget.y);
        if (window.WorldSync.markPvpCombat) window.WorldSync.markPvpCombat(10000);
        if (window.NetworkSync && window.NetworkSync.attackPeer) {
          window.NetworkSync.attackPeer({ targetKey: peerTarget.key, damage: pvpOutgoingDamage(stats.atk, false), isSkill: false }).then((res) => {
            if (res && res.ok) {
              spawnFloatingText(peerTarget.x, peerTarget.y - 44, `-${res.damage}`, "#ff7043", 0.96);
              if (res.killed && window.GameLog) {
                window.GameLog(`⚔️ Você derrotou ${peerTarget.name} no PvP!`, "kill");
              }
            }
          }).catch(() => {});
        }
        return true;
      }
    }
    const target = explicitTarget || findBestTarget(195);
    const playerInSafe = isInSafeZone(player.x, player.y);
    if (target && !target.isTrainer && (playerInSafe || isInSafeZone(target.x, target.y))) {
      return false;
    }
    const CM = window.CombatManager;
    player.attackTimer = getBasicAttackIntervalSec() + carryAttackOvershoot();
    if (CM) CM.resetAttackTimer(state.saintId, player.attackTimer);
    startAttackAnim(0.28, player.attackTimer);

    if (target) {
      faceTarget(target.x, target.y);
      const dist = Math.hypot(target.x - player.x, target.y - player.y);
      // Golpe básico (grátis) escala com o nível: characters.json > skillTuning.basicAttackPower
      const basicPow = window.CharacterManager && window.CharacterManager.getBasicAttackPower
        ? window.CharacterManager.getBasicAttackPower(state.level)
        : 1;
      if (dist <= 95) {
        damageMonster(target, Math.round(stats.atk * basicPow), false, "#ffffff", null, "physical", false, { kind: "basic" });
        player.cosmo = Math.min(stats.maxCosmo, player.cosmo + 2 + Math.round(stats.maxCosmo * 0.012));
        if (!target.isTrainer) awardProezaEvent("hit", target.level);
        if (!fastForwardActive && window.NetworkSync && window.NetworkSync.reportCombatHit) {
          window.NetworkSync.reportCombatHit(state.saintId, CM ? CM.getStance().id : "balanced", stats.atk);
        }
        return true;
      } else if (dist <= 200) {
        // Dispara rajada curta de Cosmo ao alvo selecionado se estiver em alcance médio
        projectiles.push({
          x: player.x,
          y: player.y - 12,
          targetId: target.id,
          speed: 440,
          dmg: Math.round(stats.atk * 0.9 * basicPow),
          color: getSaintDef().color,
          isSkill: false,
          damageType: "cosmic",
          slowInfo: null
        });
        player.cosmo = Math.min(stats.maxCosmo, player.cosmo + 1 + Math.round(stats.maxCosmo * 0.008));
        if (!target.isTrainer) awardProezaEvent("hit", target.level);
        return true;
      }
    }

    // Golpe no ar na direção atual se não houver alvo
    const dirs = [[0, 1], [0, -1], [-1, 0], [1, 0]];
    const [fx, fy] = dirs[player.facing];
    emitParticles(player.x + fx * 34, player.y + fy * 34 - 12, getSaintDef().color, 6);
    return true;
  }

  function applySkillImpact(idx, skill, chainMult, skillMapScale) {
    const saint = getSaintDef();
    const stats = getComputedStats();
    const selTarget = monsters.find((m) => m.id === selectedMonsterId && m.state !== "dead") || null;
    const hasCharFx = Boolean(skill.fxSheet && assets.fxSheets && assets.fxSheets[skill.fxSheet] && typeof skill.fxRow === "number");
    const fxSheet = hasCharFx ? skill.fxSheet : "fx";
    const fxRow = hasCharFx ? skill.fxRow : 1;
    const effShape = (!skill.shape || skill.shape === "self") ? "circle" : skill.shape;
    const effMult = Math.max(0.70, Number(skill.mult || 0.85));
    const slowInfo = (skill.slowPct > 0 && skill.slowDuration > 0)
      ? { slowPct: skill.slowPct, slowDuration: skill.slowDuration }
      : null;
    const dType = skill.damageType || "cosmic";
    const fxCol = skill.fxColor || saint.color || "#52c4ff";
    const SkSys = window.SkillSystem;
    // Efeitos "ao acertar" da magia (atordoar, enfraquecer, marcas, finalizador, multi-golpe):
    // antes nunca chegavam ao alvo porque o impacto não repassava skill.effects.
    const hitFx = SE ? SE.list(skill).filter((e) => e.type === "stun" || e.type === "weaken" || e.type === "mark" || e.type === "consume_marks" || e.type === "multi_hit") : [];
    const hitEffects = hitFx.length ? hitFx : undefined;

const guidedTarget = selTarget || findBestTarget(Math.max(270, (skill.range || 240) + 68));
const fxMode = skill.fxMode || (effShape === "line" ? "beam" : "default");
const rotateProj = isDirectionalFx(fxSheet, fxRow, skill);
const isUltimate = fxMode === "ultimate" || skill.slot >= 5;

if (guidedTarget && (effShape === "single" || effShape === "circle" || effShape === "line")) {
  markCombat();
  faceTarget(guidedTarget.x, guidedTarget.y);
  spawnFloatingText(player.x, player.y - 52, skill.name.toUpperCase() + "!", fxCol, 1.05);
  const isLine = effShape === "line";
  const isAoe = effShape === "circle";
  const projDmg = Math.round(stats.atk * effMult * chainMult * skillMapScale);
  const aoeRad = isAoe ? Math.max(135, skill.radiusPx || 185) : (isLine ? Math.max(92, (skill.lineWidthPx || 72) * 1.45) : 0);

  if (rotateProj) {
    // Projétil horizontal direcional (ex: Meteoro, Cometa, Cólera, Pó de Diamante, Corrente, Esfera/Penas)
    const startX = player.x;
    const startY = player.y - 24;
    const aimY = guidedTarget.y - 24;
    projectiles.push({
      x: startX,
      y: startY,
      prevX: startX,
      prevY: startY,
      angle: Math.atan2(aimY - startY, guidedTarget.x - startX),
      rotateByAngle: true,
      animTime: 0,
      targetId: guidedTarget.id,
      homing: true,
      speed: isLine ? 820 : 740,
      dmg: projDmg,
      color: fxCol,
      isSkill: true,
      damageType: dType,
      slowInfo,
      aoeRadiusPx: aoeRad,
      shatterBonus: skill.shatterBonus || 0,
      effects: hitEffects,
      healOnHitPct: skill.healOnHitPct || 0,
      healPct: skill.healPct || 0,
      skillIdx: idx,
      fxMode,
      fxSheet: hasCharFx ? skill.fxSheet : "fx",
      fxRow: hasCharFx ? skill.fxRow : 0
    });
  } else {
    // Efeitos verticais / radiais / anéis / chuvas / prisões: conectam instantaneamente do Cavaleiro ao mob e explodem eretos!
    // A arte da magia já liga o golpe ao alvo; a linha reta com núcleo branco
    // só fica para magias sem folha própria (senão vira um risco por cima do combo).
    if (!hasCharFx) spawnBeamArc(player.x, player.y - 26, guidedTarget.x, guidedTarget.y - 24, fxCol, isUltimate ? 8 : 5, 0.24);
    const hitList = [];
    for (const m of monsters) {
      if (m.state === "dead") continue;
      if (m.id === guidedTarget.id || (aoeRad > 0 && Math.hypot(m.x - guidedTarget.x, m.y - guidedTarget.y) <= aoeRad)) {
        damageMonster(m, projDmg, true, fxCol, slowInfo, dType, hasCharFx, {
          shatterBonus: skill.shatterBonus || 0,
          skillId: skill.id,
          effects: hitEffects
        });
        hitList.push(m);
      }
    }
    if (hitList.length > 0 && skill.healOnHitPct > 0) {
      const healVal = Math.round(stats.maxHp * skill.healOnHitPct * Math.min(3, hitList.length));
      player.hp = Math.min(stats.maxHp, player.hp + healVal);
      spawnFloatingText(player.x, player.y - 62, `+${healVal} HP`, "#ff9ec8", 0.95);
    } else if (skill.healPct > 0) {
      const healVal = Math.round(stats.maxHp * skill.healPct);
      player.hp = Math.min(stats.maxHp, player.hp + healVal);
      spawnFloatingText(player.x, player.y - 62, `+${healVal} HP`, "#ff9ec8", 0.98);
    }
    if (hasCharFx) {
      const burstYOff = fxMode === "ring" ? -8 : (fxMode === "rain" ? -34 : -24);
      const burstSize = isUltimate ? 172 : (fxMode === "ring" ? 156 : (fxMode === "pillar" || fxMode === "prison" ? 142 : 134));
      const maxF = (assets.fxSheets[skill.fxSheet] && Math.floor((assets.fxSheets[skill.fxSheet].width || 896) / 128)) || 8;
      const fxTargets = hitList.length > 0 ? hitList.slice(0, 6) : [guidedTarget];
      for (let ti = 0; ti < fxTargets.length; ti++) {
        const tm = fxTargets[ti];
        const sz = ti === 0 ? burstSize : Math.round(burstSize * 0.86);
        spawnFxBurst(tm.x, tm.y + burstYOff, skill.fxRow, skill.fxSheet, sz, {
          startFrame: 0,
          maxFrames: maxF,
          angle: 0,
          frameDuration: isUltimate ? 0.068 : 0.056,
          scaleStart: fxMode === "ring" || fxMode === "vortex" ? 0.78 : 0.88,
          scaleEnd: isUltimate ? 1.24 : 1.12,
          shockwaveColor: ti === 0 ? fxCol : null,
          shockwaveRadius: ti === 0 ? (isUltimate ? 118 : (fxMode === "ring" ? 105 : 64)) : 0
        });
      }
      if (isUltimate) {
        triggerCameraShake(isUltimate ? 5.0 : 2.8, 0.20);
      }
      emitParticles(guidedTarget.x, guidedTarget.y - 20, fxCol, isUltimate ? 22 : 10);
    }
  }
  const baseSigDrain = (saint.passive && saint.passive.lifestealOnSig && idx === 0) ? saint.passive.lifestealOnSig : (saint.id === "andromeda" && idx === 0 ? 0.12 : 0);
  const drainPct = baseSigDrain + (idx === 0 ? Number(stats.lifestealOnSigBonus || 0) : 0);
  if (drainPct > 0) {
    player.hp = Math.min(stats.maxHp, player.hp + Math.round(stats.maxHp * drainPct));
  }
  return true;
}

// Fallback sem alvo próximo: Linha ou Círculo ao redor do jogador
const targets = SkSys
  ? SkSys.getTargetsInShape({
      shape: effShape,
      originX: player.x,
      originY: player.y,
      facing: player.facing,
      target: selTarget,
      monsters,
      rangePx: skill.range || 200,
      radiusPx: skill.radiusPx || skill.range || 195,
      lineWidthPx: skill.lineWidthPx || 58,
      map: currentMap,
      requireLoS: Boolean(skill.requireLoS),
      hasLoS: window.CombatManager ? window.CombatManager.hasLineOfSight : null
    })
  : monsters.filter((m) => m.state !== "dead" && Math.hypot(m.x - player.x, m.y - player.y) <= (skill.range || 190));

let hits = 0;
const perTargetFx = fxMode === "prison" || fxMode === "rain" || fxMode === "burst_targets";
const maxTargetFx = perTargetFx ? 6 : 3;
for (const m of targets) {
  damageMonster(m, Math.round(stats.atk * effMult * chainMult * skillMapScale), true, fxCol, slowInfo, dType, hasCharFx, {
    shatterBonus: skill.shatterBonus || 0,
    skillId: skill.id,
    effects: hitEffects
  });
  if (hasCharFx && hits < maxTargetFx) {
    const maxF = (assets.fxSheets[skill.fxSheet] && Math.floor((assets.fxSheets[skill.fxSheet].width || 896) / 128)) || 8;
    spawnFxBurst(m.x, m.y - (fxMode === "rain" ? 32 : 22), skill.fxRow, skill.fxSheet, perTargetFx ? 128 : 118, {
      startFrame: 0,
      maxFrames: maxF,
      angle: 0,
      frameDuration: 0.058,
      scaleStart: fxMode === "rain" ? 0.90 : 0.84,
      scaleEnd: 1.14,
      shockwaveColor: fxCol,
      shockwaveRadius: perTargetFx ? 52 : 46
    });
  }
  hits++;
}
if (hits > 0 && saint.passive && saint.passive.lifestealOnSig && idx === 0) {
  const sigPct = Number(saint.passive.lifestealOnSig || 0) + Number(stats.lifestealOnSigBonus || 0);
  player.hp = Math.min(stats.maxHp, player.hp + Math.round(stats.maxHp * sigPct));
}
if (hits > 0 && skill.healOnHitPct > 0) {
  const healCount = Math.min(3, hits);
  const healVal = Math.round(stats.maxHp * skill.healOnHitPct * healCount);
  player.hp = Math.min(stats.maxHp, player.hp + healVal);
  spawnFloatingText(player.x, player.y - 62, `+${healVal} HP`, "#ff9ec8", 0.95);
} else if (skill.type !== "buff" && skill.healPct > 0) {
  const healVal = Math.round(stats.maxHp * skill.healPct);
  player.hp = Math.min(stats.maxHp, player.hp + healVal);
  spawnFloatingText(player.x, player.y - 62, `+${healVal} HP`, "#ff9ec8", 0.98);
}
if (hasCharFx) {
  const dirs = [[0, 1], [0, -1], [-1, 0], [1, 0]];
  const [dxF, dyF] = dirs[player.facing] || [0, 1];
  let ang = Math.atan2(dyF, dxF);
  let vx = 0;
  let vy = 0;
  let fxPosX = player.x + (rotateProj ? dxF * 44 : dxF * 64);
  let fxPosY = player.y - 22 + (rotateProj ? dyF * 44 : dyF * 64);
  if (rotateProj) {
    if (selTarget) {
      ang = Math.atan2(selTarget.y - 22 - (player.y - 22), selTarget.x - player.x);
      fxPosX = player.x + Math.cos(ang) * 44;
      fxPosY = player.y - 22 + Math.sin(ang) * 44;
    }
    vx = Math.cos(ang) * 320;
    vy = Math.sin(ang) * 320;
  } else {
    ang = 0;
  }
  const fxSz = fxMode === "ultimate" ? 176 : (isUltimate ? 158 : (skill.slot >= 4 ? 144 : 132));
  const maxF = (assets.fxSheets[skill.fxSheet] && Math.floor((assets.fxSheets[skill.fxSheet].width || 896) / 128)) || 8;
  if (!perTargetFx || hits === 0) {
    spawnFxBurst(fxPosX, fxPosY, skill.fxRow, skill.fxSheet, fxSz, {
      vx,
      vy,
      startFrame: 0,
      maxFrames: maxF,
      angle: rotateProj ? ang : 0,
      frameDuration: isUltimate ? 0.068 : 0.056,
      scaleStart: fxMode === "vortex" || fxMode === "ring" ? 0.78 : 0.86,
      scaleEnd: isUltimate ? 1.24 : 1.14,
      shockwaveColor: fxCol,
      shockwaveRadius: isUltimate ? 124 : (fxMode === "ring" ? 110 : 72)
    });
  }
  if (isUltimate) {
    triggerCameraShake(fxMode === "ultimate" ? 5.2 : 3.0, 0.20);
  }
  if (fxMode === "ultimate") emitParticles(fxPosX, fxPosY, fxCol, 28);
} else {
  spawnFxBurst(player.x, player.y - 16, 0, "fx", 80);
}
emitParticles(player.x, player.y - 16, fxCol, 22);
if (hits === 0 && skill.type !== "buff") spawnFloatingText(player.x, player.y - 50, skill.name + "!", fxCol, 1.0);
  }


  function triggerSkill(idx) {
    const saint = getSaintDef();
    const stats = getComputedStats();
    const skills = getActiveSkills();
    const skill = skills[idx];
    if (!skill) return false;

    const SkSys = window.SkillSystem;
    const skState = SkSys ? SkSys.getSkillState(idx, skill, player.cosmo) : null;
    if (skState) {
      if (skState.locked) {
        spawnFloatingText(player.x, player.y - 46, `Requer ${skState.reason}`, "#ffa726", 0.92);
        return false;
      }
      if (skState.rem > 0) {
        if (skState.reason === "group_cooldown") {
          spawnFloatingText(player.x, player.y - 44, `Grupo em recarga (${skState.groupRem.toFixed(1)}s)`, "#ffb74d", 0.85);
        }
        return false;
      }
      if (skState.noCosmo) {
        spawnFloatingText(player.x, player.y - 46, "Sem Cosmo", "#ff8a80", 0.9);
        return false;
      }
    } else {
      if (!skill.unlocked) {
        spawnFloatingText(player.x, player.y - 46, `Desbloqueia no Nv. ${skill.unlockLevel}`, "#ffa726", 0.92);
        return false;
      }
      if (skillCooldowns[idx] > 0) return false;
      if (player.cosmo < Math.ceil(skill.cost * (rift ? rift.cosmoCostMult() : 1))) {
        spawnFloatingText(player.x, player.y - 46, "Cosmo insuficiente", "#ff8a80", 0.9);
        return false;
      }
    }

    const selTarget = monsters.find((m) => m.id === selectedMonsterId && m.state !== "dead") || null;

    if (skill.type !== "shield" && skill.type !== "buff" && skill.shape !== "self") {
      const playerInSafe = isInSafeZone(player.x, player.y);
      if (playerInSafe && !(selTarget && selTarget.isTrainer)) {
        const nearTrainerOnly = monsters.some((m) => m.isTrainer && Math.hypot(m.x - player.x, m.y - player.y) <= 175);
        if (!nearTrainerOnly) {
          spawnFloatingText(player.x, player.y - 46, "Zona Segura (PZ)", "#8be9ff", 0.9);
          return false;
        }
      }
      if (selTarget && !selTarget.isTrainer && isInSafeZone(selTarget.x, selTarget.y)) {
        spawnFloatingText(player.x, player.y - 46, "Alvo em Zona Segura!", "#8be9ff", 0.9);
        return false;
      }
    }

    if (skill.shape === "single") {
      const preTarget = selTarget || findBestTarget((skill.range || 240) + 32);
      if (preTarget && skill.requireLoS && window.CombatManager && !window.CombatManager.hasLineOfSight(currentMap, player.x, player.y, preTarget.x, preTarget.y, TS)) {
        spawnFloatingText(player.x, player.y - 46, "Sem linha de visão!", "#ffab91", 0.9);
        return false;
      }
    }

    const buffRun = getBuffRuntime();
    const timing = SkSys ? SkSys.getSkillTiming(idx, skill, buffRun) : { type: "special", cooldown: skill.cooldown, windup: 0.35, effectDur: 0.36, isHeavy: true };
    const isHeavy = Boolean(timing.isHeavy);

    // Bloquear novo heavy se outro heavy já está em preparação/impacto/recuperação
    if (isHeavy && isHeavyCastActive()) {
      spawnFloatingText(player.x, player.y - 44, "Aguardando efeito anterior", "#ffb74d", 0.8);
      return false;
    }

    // Custo de Cosmo preservado do original (com multiplicador do rift).
    // cosmoBeforeCast alimenta a Relíquia da Torre (Véu Lunar) mais abaixo.
    const cosmoBeforeCast = player.cosmo;
    player.cosmo -= Math.ceil(skill.cost * (rift ? rift.cosmoCostMult() : 1));
    if (SkSys) SkSys.markSkillCast(idx, skill, buffRun);
    skillCooldowns[idx] = timing.cooldown;
    // Pose de ataque: duração da preparação (heavy) ou curta (fast)
    startAttackAnim(isHeavy ? timing.windup : 0.35, isHeavy ? timing.windup : null);

    // Efeitos configuráveis da skill (skillEffects.js)
    const skEffects = SE ? SE.list(skill) : [];
    if (skEffects.length) {
      const castTexts = SE.applyOnCast(player, skEffects, stats);
      castTexts.forEach((t, i) => spawnFloatingText(player.x, player.y - 86 - i * 14, t.text, t.color, 0.92));
      const dashTo = selTarget || findBestTarget((skill.range || 240) + 32);
      const dv = dashTo && !isInSafeZone(dashTo.x, dashTo.y)
        ? SE.dashVector(player.x, player.y, dashTo.x, dashTo.y, skEffects)
        : null;
      if (dv) {
        // Avanço em passos curtos: respeita paredes e quinas como o andar normal.
        const steps = Math.max(1, Math.ceil(Math.hypot(dv.dx, dv.dy) / 10));
        const fromX = player.x;
        const fromY = player.y;
        for (let i = 0; i < steps; i++) movePlayerStep(dv.dx / steps, dv.dy / steps);
        emitParticles((fromX + player.x) / 2, (fromY + player.y) / 2 - 20, saint.color || "#ffffff", 10);
        moveTarget = null;
        state.posX = Math.round(player.x);
        state.posY = Math.round(player.y);
      }
    }

    // Relíquia da Torre (só PvE): Passo Sísmico avança; Véu Lunar devolve Cosmo
    const relicCast = relicFx ? relicFx.onSkillCast({ cosmoBefore: cosmoBeforeCast, maxCosmo: stats.maxCosmo || player.maxCosmo, peerTargeted: Boolean(selectedPeerKey) }) : null;
    if (relicCast && relicCast.dashPx > 0 && SE) {
      const rTo = selTarget || findBestTarget((skill.range || 240) + 32);
      const rdv = rTo && !isInSafeZone(rTo.x, rTo.y)
        ? SE.dashVector(player.x, player.y, rTo.x, rTo.y, [{ type: "dash", px: relicCast.dashPx }])
        : null;
      if (rdv) {
        const steps = Math.max(1, Math.ceil(Math.hypot(rdv.dx, rdv.dy) / 10));
        for (let i = 0; i < steps; i++) movePlayerStep(rdv.dx / steps, rdv.dy / steps);
        emitParticles(player.x, player.y - 20, "#ffab40", 12);
        moveTarget = null;
        state.posX = Math.round(player.x);
        state.posY = Math.round(player.y);
      }
    }

    // Sequência de Combo por Magias Subsequentes (encadeia todas as 12 magias em sequência!)
    if (skillComboTimer > 0 && skillComboLastSlot !== idx) {
      skillComboCount = Math.min(12, skillComboCount + 1);
    } else {
      skillComboCount = 1;
    }
    skillComboTimer = 4.5;
    skillComboLastSlot = idx;
    const chainMult = 1 + (skillComboCount - 1) * 0.04;
    const curRegId = currentMap ? currentMap.id : (state && state.regionId) || "sanctuary_athena";
    // Escala de dano por mapa (skills.json > mapScale; Combate v4 = 1,0)
    const skillMapScale = SkSys && typeof SkSys.getSkillMapScale === "function" ? SkSys.getSkillMapScale(curRegId) : 1;
    if (skillComboCount >= 2) {
      spawnFloatingText(player.x, player.y - 74, `COMBO x${skillComboCount} (+${Math.round((chainMult - 1) * 100)}%)`, "#ffd54f", 0.96);
    }
    if (skillComboCount >= 4 && player.charBuffTimer <= 0 && player.charBuffCooldown <= 0) {
      triggerCharacterBuff();
    }

    if (window.NetworkSync && window.NetworkSync.reportCombatSkill) {
      window.NetworkSync.reportCombatSkill(state.saintId, idx);
    }

    const hasCharFx = Boolean(skill.fxSheet && assets.fxSheets && assets.fxSheets[skill.fxSheet] && typeof skill.fxRow === "number");
    const fxSheet = hasCharFx ? skill.fxSheet : "fx";
    const fxRow = hasCharFx ? skill.fxRow : 1;

    // Nenhuma magia gera círculos/auras de buff extras no personagem; todas executam ataques diretos/AoE no alvo
    const effShape = (!skill.shape || skill.shape === "self") ? "circle" : skill.shape;
    const effMult = Math.max(0.70, Number(skill.mult || 0.85));

    const slowInfo = (skill.slowPct > 0 && skill.slowDuration > 0)
      ? { slowPct: skill.slowPct, slowDuration: skill.slowDuration }
      : null;
    const dType = skill.damageType || "cosmic";
    const fxCol = skill.fxColor || saint.color || "#52c4ff";
    if (window.WorldSync && window.WorldSync.isPvp && window.WorldSync.isPvp() && window.NetworkSync) {
      const peerTgt = selectedPeerKey ? peerPlayers.find((pp) => pp.key === selectedPeerKey && pp.hp > 0) : null;
      const aimX = peerTgt ? peerTgt.x : (selTarget ? selTarget.x : player.x);
      const aimY = peerTgt ? peerTgt.y : (selTarget ? selTarget.y : player.y);
      if (window.NetworkSync.castPeerFx) {
        window.NetworkSync.castPeerFx({
          fxSheet, fxRow, color: fxCol,
          x: Math.round(player.x), y: Math.round(player.y),
          tx: Math.round(aimX), ty: Math.round(aimY)
        }).catch(() => {});
      }
      if (peerTgt && !isInSafeZone(player.x, player.y) && !isInSafeZone(peerTgt.x, peerTgt.y)) {
        const dPeer = Math.hypot(peerTgt.x - player.x, peerTgt.y - player.y);
        if (dPeer <= (skill.range || 240) + 60) {
          if (window.WorldSync.markPvpCombat) window.WorldSync.markPvpCombat(10000);
          // Etapa 5: skill em área (círculo/linha) tem eficácia reduzida no PvP
          const skDmg = pvpOutgoingDamage(stats.atk * effMult * chainMult * skillMapScale, effShape !== "single");
          if (window.NetworkSync.attackPeer) {
            window.NetworkSync.attackPeer({
              targetKey: peerTgt.key, damage: skDmg, isSkill: true, skillName: skill.name
            }).then((res) => {
              if (res && res.ok) {
                spawnFloatingText(peerTgt.x, peerTgt.y - 48, `-${res.damage}`, fxCol, 1.05);
                if (res.killed && window.GameLog) {
                  window.GameLog(`⚔️ Você derrotou ${peerTgt.name} com ${skill.name}!`, "kill");
                }
              }
            }).catch(() => {});
          }
        }
      }
    }

    if (isHeavy) {
      skillCasts[idx] = { phase: "windup", timer: timing.windup, idx, skill, timing, chainMult, skillMapScale };
      recordSkillTimeline({ idx, phase: "windup-start", type: timing.type });
      return true;
    }
    applySkillImpact(idx, skill, chainMult, skillMapScale);
    recordSkillTimeline({ idx, phase: "trigger", type: timing.type });
    return true;
  }

  function readSignpost(sign) {
    if (!sign) return false;
    const sx = sign.x * TS + 32;
    const sy = sign.y * TS + 32;
    spawnFloatingText(sx, sy - 34, `🪧 ${sign.title}`, "#ffe082", 1.05);
    if (window.GameLog) window.GameLog(`🪧 [${sign.title}] ${sign.text}`, "info");
    return true;
  }

  function interactNearby() {
    if (rift && rift.tryInteract()) return true;
    if (nearbyNpc && npcInteractCb) {
      npcInteractCb(nearbyNpc);
      return true;
    }
    if (nearbySignpost) {
      return readSignpost(nearbySignpost);
    }
    if (nearbyPortal) {
      if (nearbyPortal.requiresBossDefeated) {
        const cleared = Boolean(state.bossClearedRegions && state.bossClearedRegions[currentMap.id])
          || monsters.some((m) => m.isBoss && m.state === "dead");
        if (!cleared) {
          portalCooldown = 1.5;
          portalTouchLock = nearbyPortal;
          spawnFloatingText(player.x, player.y - 54, "🔒 Derrote o Guardião da Casa primeiro!", "#ffab91", 1.1);
          if (window.GameLog) {
            window.GameLog(`🔒 O portal de saída de ${currentMap.name} só abre após derrotar o Cavaleiro Guardião!`, "warn");
          }
          return false;
        }
      }
      const portalReq = Math.max(Number(nearbyPortal.reqLevel || 1), getRegionReqLevel(nearbyPortal.targetRegion));
      if (getAccessLevel() < portalReq) {
        portalCooldown = 1.5;
        portalTouchLock = nearbyPortal;
        spawnFloatingText(player.x, player.y - 54, `🔒 Requer Nível ${portalReq}!`, "#ff8a80", 1.08);
        if (window.GameLog) {
          window.GameLog(`🔒 Portal bloqueado: ${nearbyPortal.label} exige Nível ${portalReq} (atual: ${state.level}).`, "warn");
        }
        return false;
      }
      const recLv = Number(nearbyPortal.recommendedLevel || 0);
      portalCooldown = 1.2;
      if (!loadRegion(nearbyPortal.targetRegion, nearbyPortal.targetX, nearbyPortal.targetY)) {
        return false;
      }
      // Impulso r8: XP/abates pendentes vão ao servidor JÁ na troca de mapa
      // (antes ficavam para o save periódico e o portal "engolia" o progresso).
      if (window.NetworkSync && window.NetworkSync.flushKills && window.NetworkSync.saveProgress) {
        Promise.resolve()
          .then(() => window.NetworkSync.flushKills())
          .then(() => window.NetworkSync.saveProgress(state, true))
          .catch(() => {});
      }
      if (recLv > state.level) {
        spawnFloatingText(player.x, player.y - 56, `⚠️ Recomendado Nv.${recLv}+`, "#ffb74d", 1.05);
        if (window.GameLog) {
          window.GameLog(`⚠️ Aviso: ${currentMap.name} é recomendada a partir do Nível ${recLv}. Avance com cautela!`, "warn");
        }
      } else {
        spawnFloatingText(player.x, player.y - 54, currentMap.name, "#ffd54f", 1.1);
      }
      return true;
    }
    return false;
  }

  function setEntityFacing(ent, dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) ent.facing = dx >= 0 ? 3 : 2;
    else ent.facing = dy >= 0 ? 0 : 1;
    ent.facingLeft = dx < 0;
  }

  function spawnMap500Boss() {
    if (!currentMap) return null;
    const pool = (currentMap.spawners || []).filter((s) => !s.isTrainer);
    if (pool.length === 0) return null;
    const bossPool = pool.filter((s) => s.isBoss);
    const pickPool = bossPool.length > 0 ? bossPool : pool;
    const template = pickPool.reduce((best, cur) => ((cur.level || 1) >= (best.level || 1) ? cur : best), pickPool[0]);

    // Escolhe posição caminhável fora da zona segura, próxima ao jogador (ou no spawn do template)
    let sx = template.x * TS + 32;
    let sy = template.y * TS + 32;
    for (let ring = 3; ring <= 8; ring++) {
      let found = false;
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const cx = player.x + Math.cos(ang) * ring * TS;
        const cy = player.y + Math.sin(ang) * ring * TS;
        if (canOccupy(cx, cy, 24) && !isInSafeZone(cx, cy)) {
          sx = cx;
          sy = cy;
          found = true;
          break;
        }
      }
      if (found) break;
    }

    const baseHp = Math.max(450, Number(template.hp || 300));
    const baseAtk = Math.max(18, Number(template.atk || 15));
    const baseDef = Math.max(4, Number(template.def || 4));
    const bossObj = {
      id: `${currentMap.id}_boss500_${Date.now()}`,
      templateId: template.id || "map_500_boss",
      zoneId: template.zoneId || null,
      zoneName: currentMap.name,
      name: `Guardião Supremo (${template.name})`,
      level: Math.max(1, Number(template.level || 1) + 2),
      enemyRow: template.enemyRow,
      sheetKey: template.sheetKey || null,
      isBoss: true,
      isMiniBoss: false,
      isMap500Boss: true,
      noRespawn: true,
      isTrainer: false,
      behavior: "boss",
      dropTableId: template.dropTableId || "boss_map1",
      regionTag: currentMap.id,
      homeX: sx,
      homeY: sy,
      x: sx,
      y: sy,
      radius: 24,
      hp: Math.round(baseHp * 2.15),
      maxHp: Math.round(baseHp * 2.15),
      atk: Math.round(baseAtk * 1.25),
      def: Math.round(baseDef * 1.25),
      attackIntervalSec: Math.max(1.3, Number(template.attackIntervalSec || 1.75) * 0.92),
      gold: Math.round(Number(template.gold || 60) * 3.5),
      xpBase: Math.round(Number(template.xpBase ?? template.xp ?? 40) * 3.0),
      xp: Math.round(Number(template.xpBase ?? template.xp ?? 40) * 3.0),
      respawnSec: 0,
      patrolRadiusTiles: 3.5,
      aggroRadiusTiles: 6.5,
      respawnMaxTimer: 0,
      spawnFade: 0.9,
      respawnTimer: 0,
      state: "patrol",
      patrolTarget: null,
      patrolWait: 0.4,
      attackCooldown: 0.8,
      attackAnim: 0,
      hitFlash: 0,
      animTime: 0,
      facing: 0,
      moving: false,
      facingLeft: true
    };
    monsters.push(bossObj);
    emitParticles(sx, sy - 20, "#ffd54f", 24);
    spawnFxBurst(sx, sy - 16, 1, "fx", 104);
    spawnFloatingText(player.x, player.y - 76, "⚡ CHEFE DE 500 ABATES APARECEU!", "#ffd54f", 1.22);
    if (window.GameLog) {
      window.GameLog(`👑 [500 Abates] ${bossObj.name} surgiu em ${currentMap.name}! Derrote-o para ganhar Fragmentos Estelares.`, "warn");
    }
    if (window.BattleListUI) window.BattleListUI.renderList();
    return bossObj;
  }

  /**
   * Timer de respawn dos mobs vindos de data/spawns/<mapa>.json:
   *  - comum: sorteado em respawnRange (padrão [15,22]; mapa → zona → ponto)
   *  - elite 90 s / mini-boss 300 s (vêm prontos em respawnRange)
   *  - cluster inteiro limpo: o 1º volta no timer comum e os demais +clusterStaggerSec (5 s) cada.
   */
  function scheduleSpawnFileRespawn(m) {
    const [lo, hi] = m.respawnRange;
    const rolled = lo + Math.random() * Math.max(0, hi - lo);
    m.respawnMaxTimer = rolled;
    m.respawnTimer = rolled;
    if (!m.clusterId) return;
    const cluster = monsters.filter((o) => o.fromSpawnFile && o.clusterId === m.clusterId && !o.isTrainer && !o.noRespawn);
    if (cluster.length < 2 || cluster.some((o) => o.state !== "dead")) return;
    // Cluster limpo: só os comuns entram no escalonamento (elite/mini-boss mantêm o próprio timer)
    const commons = cluster.filter((o) => !o.isElite && !o.isMiniBoss && !o.isBoss);
    if (commons.length < 2) return;
    commons.sort((a, b) => a.respawnTimer - b.respawnTimer);
    const first = commons[0].respawnTimer;
    const step = Math.max(0, Number(m.clusterStaggerSec || 5));
    commons.forEach((o, i) => {
      o.respawnTimer = first + step * i;
      o.respawnMaxTimer = Math.max(o.respawnMaxTimer || 0, o.respawnTimer);
    });
  }

  function findBestRespawnPos(m) {
    const candidates = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    let fallback = { x: m.homeX, y: m.homeY };
    let bestCandidate = null;
    let bestScore = -1e9;
    for (const [dx, dy] of candidates) {
      const cx = m.homeX + dx * TS;
      const cy = m.homeY + dy * TS;
      if (!canOccupy(cx, cy, m.radius) || isInSafeZone(cx, cy)) continue;
      const stacked = monsters.some((other) => other !== m && other.state !== "dead" && Math.hypot(other.x - cx, other.y - cy) < 34);
      const distP = Math.hypot(cx - player.x, cy - player.y);
      let score = (dx === 0 && dy === 0 ? 55 : 15) - (stacked ? 400 : 0) + (distP >= 84 ? 120 : distP - 84);
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = { x: cx, y: cy };
      }
      if (!stacked && distP >= 84 && dx === 0 && dy === 0) return { x: cx, y: cy };
    }
    return bestCandidate || fallback;
  }

  let trainerSparGlobalCd = 0;

  function updateMonsters(dt, playerStats) {
    const safe = isInSafeZone(player.x, player.y);
    const safePlayerDistPx = Math.min(3.5, Math.max(2.2, Number(zonesGlobalCfg.safePlayerRadiusTiles || 3.2))) * TS;
    const cullUpdatePx = Math.max(14, Number(zonesGlobalCfg.cullUpdateRadiusTiles || 24)) * TS;
    const baseMaxAttackers = Math.max(2, Math.min(3, Number(zonesGlobalCfg.maxSimultaneousAttackers || 3)));
    const maxAttackers = rift ? rift.maxAttackers(baseMaxAttackers) : baseMaxAttackers;
    if (trainerSparGlobalCd > 0) trainerSparGlobalCd = Math.max(0, trainerSparGlobalCd - dt);

    let regTotal = 0;
    let regAlive = 0;
    const aggroCandidates = [];
    for (const m of monsters) {
      if (m.isTrainer) continue;
      if (!m.isBoss && !m.isMiniBoss) {
        regTotal++;
        if (m.state !== "dead") regAlive++;
      }
      if (m.state !== "dead") {
        const d = Math.hypot(player.x - m.x, player.y - m.y);
        if (!safe && d <= 220 && (m.state === "chase" || m.state === "attack")) {
          aggroCandidates.push({ m, d, prio: (m.state === "attack" ? -40 : 0) + (m.isBoss || m.isMiniBoss ? -25 : 0) + d });
        }
      }
    }
    aggroCandidates.sort((a, b) => a.prio - b.prio);
    const allowedAttackerSet = new Set(aggroCandidates.slice(0, maxAttackers).map((c) => c.m.id));
    const lowPopBoost = regTotal > 0 && (regAlive / regTotal) < 0.45 ? 1.28 : 1.0;

    const nowMs = Date.now();
    for (const m of monsters) {
      if (m.state === "dead") {
        if (m.noRespawn) continue;
        const tickRate = (m.isBoss || m.isMiniBoss || m.fromSpawnFile) ? 1.0 : lowPopBoost;
        m.respawnTimer -= dt * tickRate;
        if (m.respawnTimer <= 0) {
          const pos = findBestRespawnPos(m);
          if (m.fromSpawnFile) {
            // Jogador a < minPlayerDistTiles (4) ou zona cheia: tenta de novo em retrySec (2 s), sem perder o timer
            const tooClose = Math.hypot(pos.x - player.x, pos.y - player.y) < (m.minPlayerDistTiles || 4) * TS;
            let zoneFull = false;
            if (m.zoneMaxAlive != null && m.zoneId) {
              const alive = monsters.reduce((n, o) => n + (o.zoneId === m.zoneId && o.state !== "dead" && !o.isTrainer ? 1 : 0), 0);
              zoneFull = alive >= m.zoneMaxAlive;
            }
            if (tooClose || zoneFull) {
              m.respawnTimer = m.retrySec || 2;
              continue;
            }
          } else if (Math.hypot(pos.x - player.x, pos.y - player.y) < safePlayerDistPx) {
            // Nunca respawna próximo demais do jogador (estilo Tibia)
            m.respawnTimer = 2.0;
            continue;
          }
          m.state = "patrol";
          m.x = pos.x;
          m.y = pos.y;
          m.hp = m.maxHp;
          m.essRt = undefined;
          m.facing = 0;
          m.moving = false;
          m.hitFlash = 0;
          m.attackAnim = 0;
          m.slowTimer = 0;
          m.slowFactor = 0;
          m.patrolTarget = null;
          m.patrolWait = 0.8 + Math.random() * 1.8;
          m.attackCooldown = 0.9;
          m.spawnFade = 0.65;
          if (rift) rift.onMonsterRespawn(m, monsters);
          if (Math.hypot(m.x - player.x, m.y - player.y) < cullUpdatePx) {
            spawnFxBurst(m.x, m.y - 16, 1, "fx", 82);
            emitParticles(m.x, m.y - 16, (m.isBoss || m.isMiniBoss) ? "#ffd54f" : "#72e6ff", m.isBoss ? 18 : 8);
          }
          if ((m.isBoss || m.isMiniBoss) && window.GameLog) {
            window.GameLog(`👑 ${m.name} (Nv.${m.level}) reapareceu na região!`, "warn");
          }
        }
        continue;
      }

      if (m.spawnFade > 0) m.spawnFade = Math.max(0, m.spawnFade - dt);
      if (m.attackCooldown > 0) m.attackCooldown -= dt;
      if (m.attackAnim > 0) m.attackAnim -= dt;
      if (m.hitFlash > 0) m.hitFlash -= dt;
      if (m.essRt) {
        const et = ESS.tick(m.essRt, dt, { inCombat: m.state === "chase" || m.state === "attack" });
        if (et.healHp > 0 && m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + et.healHp);
        if (et.text && Math.hypot(player.x - m.x, player.y - m.y) < 520) spawnFloatingText(m.x, m.y - 84, `${m.essRt.ess.icon} ${et.text}`, "#90caf9", 0.92);
      }
      if (m.slowTimer > 0) {
        m.slowTimer = Math.max(0, m.slowTimer - dt);
        if (m.slowTimer === 0) m.slowFactor = 0;
      }
      m.moving = false;
      // Atordoado: não anda nem ataca (o tempo de recarga do ataque segue correndo)
      if (SE && SE.tickMonster(m, dt)) continue;
      if (m.isRift && rift && rift.tickMonster(m, dt, Math.hypot(player.x - m.x, player.y - m.y))) continue;
      const slowMult = m.slowTimer > 0 ? Math.max(0.3, 1 - (m.slowFactor || 0)) : 1;

      const distPlayer = Math.hypot(player.x - m.x, player.y - m.y);
      // Culling de IA por distância para suportar 200+ monstros sem queda de FPS
      if (distPlayer > cullUpdatePx && m.state === "patrol" && !m.isMap500Boss) {
        continue;
      }

      const distHome = Math.hypot(m.x - m.homeX, m.y - m.homeY);
      const aggroRadiusPx = Math.max(2.5, Number(m.aggroRadiusTiles || (m.isBoss ? 5.5 : 4.4))) * TS;
      const patrolRadiusPx = Math.min(1.9, Math.max(1.2, Number(m.patrolRadiusTiles || 1.7))) * TS;
      const leashRadiusPx = m.isMap500Boss
        ? Math.max(aggroRadiusPx + 6.0 * TS, 920)
        : Math.max(aggroRadiusPx + 3.5 * TS, 420);

      if (m.state === "return") {
        if (distHome < 18) {
          m.state = "patrol";
          m.hp = m.maxHp;
          m.essRt = undefined;
        } else {
          const dx = m.homeX - m.x;
          const dy = m.homeY - m.y;
          const ang = Math.atan2(dy, dx);
          const spd = 135 * dt;
          setEntityFacing(m, dx, dy);
          m.moving = true;
          moveWithSlide(m, Math.cos(ang) * spd, Math.sin(ang) * spd, !m.isTrainer);
          m.animTime += dt * 7;
        }
        continue;
      }

      // Perde alvo se puxado muito longe ou se jogador entrou na Safe Zone
      if ((m.state === "chase" || m.state === "attack") && (distHome > leashRadiusPx || safe)) {
        m.state = "return";
        continue;
      }

      const canEngageMelee = allowedAttackerSet.has(m.id) || aggroCandidates.length < maxAttackers;

      if (!safe && distPlayer <= aggroRadiusPx) {
        if (distPlayer <= 66 && canEngageMelee) {
          m.state = "attack";
        } else {
          m.state = "chase";
        }
      } else if (m.state !== "patrol" && distPlayer > aggroRadiusPx + 1.8 * TS) {
        m.state = "return";
      }

      if (m.state === "patrol") {
        m.patrolWait -= dt;
        if (!m.patrolTarget && m.patrolWait <= 0) {
          const ang = Math.random() * Math.PI * 2;
          const r = 24 + Math.random() * Math.max(36, patrolRadiusPx - 24);
          m.patrolTarget = { x: m.homeX + Math.cos(ang) * r, y: m.homeY + Math.sin(ang) * r };
        }
        if (m.patrolTarget) {
          const dx = m.patrolTarget.x - m.x;
          const dy = m.patrolTarget.y - m.y;
          const d = Math.hypot(dx, dy);
          if (d < 10) {
            m.patrolTarget = null;
            m.patrolWait = 1.6 + Math.random() * 2.8;
          } else {
            const spd = 58 * dt;
            setEntityFacing(m, dx, dy);
            m.moving = true;
            moveWithSlide(m, (dx / d) * spd, (dy / d) * spd, !m.isTrainer);
            m.animTime += dt * 5;
          }
        }
      } else if (m.state === "chase") {
        // Excedentes acima do cap de 2-3 atacantes cercam em espera (~112px) sem empilhar ataques
        if (!canEngageMelee && distPlayer <= 116) {
          setEntityFacing(m, player.x - m.x, player.y - m.y);
          continue;
        }
        const dx = player.x - m.x;
        const dy = player.y - m.y;
        const ang = Math.atan2(dy, dx);
        const spd = (m.isBoss || m.isMiniBoss ? 136 : 118) * slowMult * (m.speedMult || 1) * dt;
        setEntityFacing(m, dx, dy);
        m.moving = true;
        moveWithSlide(m, Math.cos(ang) * spd, Math.sin(ang) * spd, !m.isTrainer);
        m.animTime += dt * 8 * slowMult;
      } else if (m.state === "attack") {
        setEntityFacing(m, player.x - m.x, player.y - m.y);
        if (m.attackCooldown <= 0) {
          const regionId = currentMap ? currentMap.id : state.regionId;
          const baseAtkInterval = window.BalanceSystem
            ? window.BalanceSystem.getMonsterAttackInterval(m, regionId)
            : (m.attackIntervalSec || (m.isBoss ? 1.9 : 2.2));
          const mEss = essOf(m);
          m.attackCooldown = (baseAtkInterval * (mEss ? ESS.attackIntervalMult(mEss) : 1)) / Math.max(0.5, slowMult);
          m.attackAnim = 0.32;
          markCombat();

          if (player.invulnTimer > 0) {
            if (combatDebug && window.GameLog) {
              window.GameLog(`[DEBUG DMG] ${m.name} -> Você BLOQUEADO (janela invulnerável ${player.invulnTimer.toFixed(2)}s)`, "info");
            }
            continue;
          }

          const CM = window.CombatManager;
          const stance = CM ? CM.getStance() : { defMult: 1.0, dodgeBonus: 0 };
          if (CM && (!rift || rift.dodgeAllowed(m))) {
            const evadeRes = CM.computeHitAndDodge({
              attackerLv: m.level || 1,
              defenderLv: state.level || 1,
              hitBonus: 0,
              dodgeBonus: playerStats.dodgeBonus || 0,
              stance,
              isPlayerAttacking: false
            });
            if (!evadeRes.hit || evadeRes.dodged) {
              spawnFloatingText(player.x, player.y - 46, "ESQUIVOU!", "#80deea", 1.0);
              if (!m.isTrainer) awardProezaEvent("dodge", m.level);
              if (!m.isTrainer && getProezaFx()) getProezaFx().onDodge(m);
              if (window.GameLog) window.GameLog(`Você esquivou do ataque de ${m.name}!`, "info");
              continue;
            }
          }

          const shieldMit = Math.min(
            0.82,
            (player.shieldTimer > 0 ? (player.shieldMitigation || 0.45) : 0) +
              (playerStats.blockMitigationBonus || 0) +
              (playerStats.dmgReductionPct || 0)
          );
          const effectiveDef = Math.round(playerStats.def * Number(stance.defMult || 1.0) * (rift ? rift.playerDefMult(m) : 1) * essDefMult());
          const heavy = (m.isBoss && Math.random() < 0.25) || (m.isMiniBoss && Math.random() < 0.16);
          // Essência: fúria, fervor, golpe pesado e golpe duplo (cada golpe segue com teto)
          const mEssRt = essOf(m);
          const essOut = mEssRt ? ESS.outgoing(mEssRt) : { mult: 1, hits: 1, text: null };
          const skillMult = (heavy ? (m.isBoss ? 1.45 : 1.25) : 1.0) * (SE ? SE.monsterDamageMult(m) : 1) * essOut.mult;

          let dmg = 1;
          let dmgInfo = null;
          if (window.BalanceSystem) {
            // Sem hit-kill: teto por golpe sempre ativo (balance.json > hitCap)
            const maxPct = window.BalanceSystem.getMonsterHitCapPct
              ? window.BalanceSystem.getMonsterHitCapPct(state.level, m.level, { isBoss: m.isBoss || m.isMiniBoss, regionId })
              : window.BalanceSystem.getMaxHitPctForContext(state.level, { isBoss: m.isBoss, regionId });
            dmgInfo = window.BalanceSystem.computeDamage({
              attackerAtk: m.atk,
              defenderDef: effectiveDef,
              skillMult,
              isCrit: false,
              mitigation: shieldMit,
              targetMaxHp: playerStats.maxHp,
              maxHitPctHp: maxPct
            });
            dmg = dmgInfo.damage;
            if (essOut.hits > 1) {
              // Golpe Duplo: segundo golpe separado, também com teto
              dmg += window.BalanceSystem.computeDamage({
                attackerAtk: m.atk,
                defenderDef: effectiveDef,
                skillMult,
                isCrit: false,
                mitigation: shieldMit,
                targetMaxHp: playerStats.maxHp,
                maxHitPctHp: maxPct
              }).damage;
            }
            const invCheck = window.BalanceSystem.isHeavyHitForInvuln(dmg / Math.max(1, essOut.hits), playerStats.maxHp);
            if (invCheck.trigger) {
              player.invulnTimer = Math.max(player.invulnTimer, invCheck.durationSec);
              if (player.invulnFx !== "flame" && player.invulnFx !== "lightning") player.invulnFx = "runes";
            }
          } else {
            dmg = window.ProgressionSystem
              ? window.ProgressionSystem.computeDamage({
                  attackerAtk: m.atk,
                  defenderDef: effectiveDef,
                  skillMult,
                  isCrit: false,
                  mitigation: shieldMit
                }).damage
              : Math.max(1, Math.round(m.atk * (100 / (100 + effectiveDef)) * skillMult * (1 - shieldMit)));
          }

          if (combatDebug && window.GameLog) {
            const vTxt = dmgInfo ? dmgInfo.variance : "1.00";
            const dTxt = dmgInfo ? dmgInfo.defFactor : (100 / (100 + effectiveDef)).toFixed(3);
            const mTxt = dmgInfo ? dmgInfo.multsTotal : skillMult.toFixed(2);
            const capTxt = dmgInfo && dmgInfo.capped ? ` | CAP=${dmgInfo.capValue}` : "";
            window.GameLog(`[DEBUG DMG] ${m.name} (Nv.${m.level}) -> Você | base=${m.atk} | var=${vTxt} | defMit=${dTxt} (DEF ${effectiveDef}) | mults=${mTxt}${capTxt} | final=${dmg}`, "warn");
          }

          const pzTakenMult = getProezaFx() ? getProezaFx().dmgTakenMult(player) : 1;
          dmg = Math.max(1, Math.round(dmg * pzTakenMult));
          player.hp -= dmg;
          player.hitFlash = 0.16;
          if (mEssRt) {
            if (essOut.text) spawnFloatingText(m.x, m.y - 84, `${mEssRt.ess.icon} ${essOut.text}`, "#ffab91", 0.95);
            const fx = ESS.onHitPlayer(mEssRt, dmg, { playerMaxCosmo: playerStats.maxCosmo || player.maxCosmo });
            if (fx.healMob > 0 && m.hp > 0) m.hp = Math.min(m.maxHp, m.hp + fx.healMob);
            if (fx.cosmoDrain > 0) {
              player.cosmo = Math.max(0, player.cosmo - fx.cosmoDrain);
              spawnFloatingText(player.x + 18, player.y - 56, `🌀 -${fx.cosmoDrain} Cosmo`, "#b39ddb", 0.82);
            }
            if (fx.defDebuff) {
              if (essPlayer.defStacks.length < fx.defDebuff.maxStacks) {
                essPlayer.defStacks.push({ pct: fx.defDebuff.pct, t: fx.defDebuff.durationSec });
                spawnFloatingText(player.x - 18, player.y - 56, `🛡️ -${Math.round(fx.defDebuff.pct * 100)}% DEF`, "#ffcc80", 0.82);
              } else {
                essPlayer.defStacks.forEach((d) => { d.t = fx.defDebuff.durationSec; });
              }
            }
            if (fx.dot) {
              essPlayer.dotLeft += fx.dot.total;
              essPlayer.dotRate = essPlayer.dotLeft / fx.dot.durationSec;
            }
          }
          if (relicFx) relicFx.onPlayerHurt(dmg, playerStats.maxHp);
          if (!m.isTrainer) awardProezaEvent("block", m.level);
          {
            const pRef = getProezaFx() ? getProezaFx().onHurt(dmg, player) : null;
            if (pRef && pRef.reflect > 0 && m.hp > 1) {
              m.hp = Math.max(1, m.hp - pRef.reflect);
              m.hitFlash = 0.14;
              spawnFloatingText(m.x, m.y - 50, `🛡 -${pRef.reflect}`, "#90caf9", 0.9);
            }
          }
          spawnFloatingText(player.x, player.y - 42, (heavy ? "GOLPE CÓSMICO -" : "-") + dmg, heavy ? "#ff9800" : "#ff6b6b", heavy ? 1.08 : 0.92);
          if (window.GameLog && (heavy || dmg > playerStats.maxHp * 0.08)) {
            window.GameLog(`${m.name} causou ${dmg} de dano em você.`, "warn");
          }

          if (player.hp <= 0 && resolvePlayerLethal(playerStats)) continue;
        }
      }
    }
  }

  /** Vida zerada: Renascer da Fênix, revive de Sagitário ou morte. true = sobreviveu. */
  function resolvePlayerLethal(playerStats) {
    const pzRevive = getProezaFx() ? getProezaFx().tryRevive(playerStats) : null;
    if (pzRevive) {
      player.hp = Math.max(1, Math.round(playerStats.maxHp * pzRevive.hpPct));
      player.cosmo = Math.max(player.cosmo, Math.round(playerStats.maxCosmo * pzRevive.hpPct * 0.5));
      player.invulnTimer = Math.max(player.invulnTimer, 1.6);
      player.invulnFx = "flame";
      emitParticles(player.x, player.y - 20, "#ff7043", 30);
      spawnFxBurst(player.x, player.y - 20, 0);
      spawnFloatingText(player.x, player.y - 68, "🔥 CHAMA IMORTAL!", "#ff9800", 1.25);
      if (window.GameLog) window.GameLog("A Chama Imortal te fez renascer no meio do combate!", "loot");
      if (uiSyncCb) uiSyncCb();
      return true;
    }
    if ((playerStats.phoenixRevivePct || 0) > 0 && !player.phoenixReviveUsed) {
      player.phoenixReviveUsed = true;
      player.hp = Math.max(1, Math.round(playerStats.maxHp * playerStats.phoenixRevivePct));
      player.cosmo = Math.max(player.cosmo, Math.round(playerStats.maxCosmo * playerStats.phoenixRevivePct));
      player.invulnTimer = Math.max(player.invulnTimer, 2.0);
      player.invulnFx = "flame"; // Renascer da Fênix
      emitParticles(player.x, player.y - 20, "#ff7043", 32);
      spawnFxBurst(player.x, player.y - 20, 0);
      spawnFloatingText(player.x, player.y - 68, "RENASCER DA FÊNIX!", "#ff9800", 1.25);
      if (window.GameLog) window.GameLog("Chama Imortal da Fênix ativada! Você renasceu das cinzas!", "loot");
      if (uiSyncCb) uiSyncCb();
      return true;
    }
    // Revive por combate (bônus da Casa de Sagitário)
    if (window.MetaBonus && window.MetaBonus.tryRevive(state)) {
      player.hp = Math.max(1, Math.round(playerStats.maxHp * 0.40));
      player.cosmo = Math.max(player.cosmo, Math.round(playerStats.maxCosmo * 0.4));
      player.invulnTimer = Math.max(player.invulnTimer, 1.8);
      player.invulnFx = "lightning"; // revive de Sagitário
      emitParticles(player.x, player.y - 20, "#ffd54f", 28);
      spawnFxBurst(player.x, player.y - 20, 0);
      spawnFloatingText(player.x, player.y - 68, "🏹 OITAVO SENTIDO: REVIVEU!", "#ffd54f", 1.25);
      if (window.GameLog) window.GameLog("A bênção de Sagitário reviveu você no meio do combate!", "loot");
      if (uiSyncCb) uiSyncCb();
      return true;
    }
    applyDeathPenalty(false);
    return false;
  }

  /**
   * Dano de mecânica telegrafada (Torre do Abismo): % da vida máxima, só
   * reduzido por escudo/redução de dano até maxMit. Respeita invulnerabilidade.
   */
  function hurtPlayerPct(pct, label, maxMit = 0.5) {
    const stats = getComputedStats();
    if (!(pct > 0) || player.hp <= 0) return 0;
    markCombat();
    if (player.invulnTimer > 0) {
      spawnFloatingText(player.x, player.y - 46, "BLOQUEADO!", "#80deea", 0.95);
      return 0;
    }
    const mit = Math.min(Math.max(0, Number(maxMit) || 0),
      (player.shieldTimer > 0 ? (player.shieldMitigation || 0.45) : 0) + (stats.blockMitigationBonus || 0) + (stats.dmgReductionPct || 0));
    const dmg = Math.max(1, Math.round(stats.maxHp * pct * (1 - mit)));
    player.hp -= dmg;
    player.hitFlash = 0.2;
    if (relicFx) relicFx.onPlayerHurt(dmg, stats.maxHp);
    triggerCameraShake(5, 0.25);
    spawnFloatingText(player.x, player.y - 48, `${label ? label + " " : ""}-${dmg}`, "#ff1744", 1.08);
    if (window.GameLog) window.GameLog(`${label || "Golpe"} causou ${dmg} de dano em você.`, "warn");
    if (player.hp <= 0) resolvePlayerLethal(stats);
    if (uiSyncCb) uiSyncCb();
    return dmg;
  }

  function applyDeathPenalty(isPvpDeath = false, killerName = "") {
    if (rift) rift.onPlayerDeath();
    clearEssPlayer();
    selectedMonsterId = null;
    selectedPeerKey = null;
    combatChaseTarget = null;
    player.charBuffTimer = 0;
    player.charBuffElapsed = 0;
    player.charBuffFadeTimer = 0;
    if (window.SkillSystem) window.SkillSystem.resetCooldowns();
    if (window.MetaBonus) {
      const armorMsgs = window.MetaBonus.onPlayerDeath(state, {}) || [];
      for (const msg of armorMsgs) {
        if (window.GameLog) window.GameLog(msg, "warn");
        spawnFloatingText(player.x, player.y - 76, msg.slice(0, 48), "#ff8a80", 1.0);
      }
      if (window.HousesSystem && window.HousesSystem.endCombat) window.HousesSystem.endCombat(state);
    }
    const pen = window.ProgressionSystem
      ? window.ProgressionSystem.computeDeathPenalty(state, undefined, { isPvpDeath })
      : { tierName: isPvpDeath ? "PvP" : "Fácil", isPvpDeath, levelLost: isPvpDeath && state.level > 1 ? 1 : 0, newLevel: isPvpDeath ? Math.max(1, state.level - 1) : state.level, skillLevelLost: isPvpDeath ? 1 : 0, skillBarLossPct: isPvpDeath ? 0 : 0.20, xpLost: 0, goldLost: 0, newXp: state.xp, newGold: state.gold, respawnRegion: "sanctuary_athena", respawnX: 19, respawnY: 20, disableBotOnDeath: true };

    state.level = pen.newLevel || state.level;
    state.xp = pen.newXp;
    state.gold = pen.newGold;

    let skillNote = "";

    if (pen.disableBotOnDeath && window.BotManager && typeof window.BotManager.onPlayerDeath === "function") {
      window.BotManager.onPlayerDeath(pen);
    } else if (pen.disableBotOnDeath && window.BotManager) {
      window.BotManager.setEnabled(false, `Morreu em combate (-${pen.xpLost} XP)`);
    }

    loadRegion(pen.respawnRegion, pen.respawnX, pen.respawnY);
    const postStats = getComputedStats();
    player.maxHp = postStats.maxHp;
    player.hp = postStats.maxHp;
    player.maxCosmo = postStats.maxCosmo;
    player.cosmo = postStats.maxCosmo;
    const lossText = isPvpDeath
      ? (pen.levelLost > 0 ? `-1 Nível${skillNote}` : `Derrotado no PvP${skillNote}`)
      : (pen.xpLost > 0 ? `-${pen.xpLost} XP${skillNote}` : "Sem perda");
    spawnFloatingText(player.x, player.y - 60, `Derrotado (${pen.tierName}: ${lossText})`, "#ff8a80", 1.15);
    if (window.GameLog) {
      const byWho = killerName ? ` por ${killerName}` : "";
      window.GameLog(`Você foi derrotado${byWho}! Penalidade (${pen.tierName}): ${lossText}.`, "kill");
    }
    if (uiSyncCb) uiSyncCb();
  }

  function update(dt) {
    if (!currentMap || !state) return;
    {
      const pfxTick = getProezaFx();
      if (pfxTick) { pfxTick.tick(dt); pfxTick.tickLowHp(player); }
    }
    debugElapsed += dt;
    if (peerPlayers.length) {
      const sNow = serverClock.now();
      const lerpT = Math.min(1, Math.max(0.05, dt * 9));
      for (const peer of peerPlayers) {
        const track = peerTracks.get(peer.key);
        if (SA && track && track.snaps.length) {
          SA.stepPeer(peer, track, sNow, dt);
        } else {
          peer.x += (peer.tx - peer.x) * lerpT;
          peer.y += (peer.ty - peer.y) * lerpT;
          if (peer.attackAnim > 0) peer.attackAnim = Math.max(0, peer.attackAnim - dt);
        }
      }
    }
    const stats = getComputedStats();
    player.maxHp = stats.maxHp;
    player.maxCosmo = stats.maxCosmo;
    player.hp = Math.min(player.hp, player.maxHp);

    // Regeneração suave na Safe Zone ou vinda dos conjuntos em combate/exploração (poções atuam como auxílio)
    const safe = isInSafeZone(player.x, player.y);
    const cosmoRegen = (stats.cosmoRegenPerSec || 3) * (safe ? 2.4 : 1.0) + (safe ? stats.maxCosmo * 0.045 : 0);
    player.cosmo = Math.min(player.maxCosmo, player.cosmo + dt * (cosmoRegen + (state.upgrades.cosmoLevel || 0) * 0.08));
    const regenRate = safe
      ? (stats.hpRegenPctSafe || 0.08)
      : (isInCombat() ? (stats.combatHpRegenPct || 0) : (stats.hpRegenPctWild || 0.0035));
    const flatHpRegen = (stats.hpRegenFlatPerSec || 0) * (safe ? 1.5 : 1.0);
    const hpGainPerSec = stats.maxHp * regenRate + flatHpRegen;
    if (hpGainPerSec > 0) {
      player.hp = Math.min(player.maxHp, player.hp + dt * hpGainPerSec);
    }
    if (player.phoenixReviveUsed && !isInCombat()) {
      player.phoenixReviveUsed = false;
    }

    if (hpPotionCd > 0) hpPotionCd = Math.max(0, hpPotionCd - dt);
    if (cosmoPotionCd > 0) cosmoPotionCd = Math.max(0, cosmoPotionCd - dt);
    if (player.attackTimer > 0) player.attackTimer -= dt;
    if (player.attackAnim > 0) player.attackAnim -= dt;
    if (player.hitFlash > 0) player.hitFlash -= dt;
    if (player.invulnTimer > 0) {
      player.invulnTimer = Math.max(0, player.invulnTimer - dt);
      if (player.invulnTimer === 0) player.invulnFx = null;
    }
    if (player.shieldTimer > 0) {
      player.shieldTimer -= dt;
      if (player.shieldTimer <= 0) { player.shieldMitigation = 0.45; player.shieldFx = null; }
    }
    if (SE) SE.tickPlayer(player, dt);
    if (ESS) tickEssPlayer(dt);
    if (relicFx) relicFx.tick(dt);
    if (player.seventhSenseTimer > 0) player.seventhSenseTimer -= dt;
    if (player.charBuffTimer > 0) {
      player.charBuffElapsed += dt;
      player.charBuffTimer = Math.max(0, player.charBuffTimer - dt);
      const activeAuraSpec = COSMO_AURA_SPECS[player.charBuffId || (state && state.saintId)];
      if (activeAuraSpec && !activeAuraSpec.noDetachedParticles && !buffAtlas()) {
        player.charBuffParticleAcc += dt;
        const bodyCx = Math.round(player.x);
        const bodyCy = Math.round(player.y - 37);
        if (player.charBuffParticleAcc >= 0.11) {
          player.charBuffParticleAcc = 0;
          const cols = activeAuraSpec.particleColors;
          const col = cols[Math.floor(Math.random() * cols.length)];
          const ang = Math.random() * Math.PI * 2;
          const r = 10 + Math.random() * 18;
          emitParticles(bodyCx + Math.cos(ang) * r, bodyCy + Math.sin(ang) * r * 0.65, col, 1);
        }
      }
      if (player.charBuffTimer === 0) {
        player.charBuffFadeTimer = 0.5;
        player.charBuffCooldown = 60.0; // Recarga de 60s a partir do fim do buff
        if (activeAuraSpec && !activeAuraSpec.noDetachedParticles && !buffAtlas()) {
          emitParticles(Math.round(player.x), Math.round(player.y - 37), activeAuraSpec.particleColors[0], 22);
        }
      }
    } else if (player.charBuffFadeTimer > 0) {
      player.charBuffElapsed += dt;
      player.charBuffFadeTimer = Math.max(0, player.charBuffFadeTimer - dt);
    } else if (player.charBuffCooldown > 0) {
      player.charBuffCooldown = Math.max(0, player.charBuffCooldown - dt);
    }
    if (cosmicComboTimer > 0) {
      cosmicComboTimer -= dt;
      if (cosmicComboTimer <= 0) cosmicCombo = 0;
    }
    if (skillComboTimer > 0) {
      skillComboTimer -= dt;
      if (skillComboTimer <= 0) { skillComboCount = 0; skillComboLastSlot = -1; }
    }
    if (portalCooldown > 0) portalCooldown -= dt;
    for (let i = 0; i < skillCooldowns.length; i++) {
      if (skillCooldowns[i] > 0) skillCooldowns[i] = Math.max(0, skillCooldowns[i] - dt);
    }
    updateSkillCasts(dt);
    if (window.SkillSystem) window.SkillSystem.tick(dt);

    // Vetor 8 direções (Teclado + Joystick Virtual Mobile)
    let ix = 0;
    let iy = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) iy -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) iy += 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) ix -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) ix += 1;

    if (joystick.active && (Math.abs(joystick.dx) > 0.08 || Math.abs(joystick.dy) > 0.08)) {
      ix = joystick.dx;
      iy = joystick.dy;
    }

    // Teclado ou Joystick cancelam clique-para-andar e pausam o Bot para controle manual
    if (Math.abs(ix) > 0.05 || Math.abs(iy) > 0.05) {
      moveTarget = null;
      botMoveTarget = null;
      combatChaseTarget = null;
      if (window.BotManager) window.BotManager.notifyPlayerInput();
    } else if (moveTarget) {
      const mdx = moveTarget.x - player.x;
      const mdy = moveTarget.y - player.y;
      const md = Math.hypot(mdx, mdy);
      if (md <= 8) {
        moveTarget = null;
      } else {
        ix = mdx / md;
        iy = mdy / md;
      }
    } else if (botMoveTarget) {
      const bdx = botMoveTarget.x - player.x;
      const bdy = botMoveTarget.y - player.y;
      const bd = Math.hypot(bdx, bdy);
      if (bd <= 8) {
        botMoveTarget = null;
      } else {
        ix = bdx / bd;
        iy = bdy / bd;
      }
    } else if (combatChaseTarget) {
      const cdx = combatChaseTarget.x - player.x;
      const cdy = combatChaseTarget.y - player.y;
      const cd = Math.hypot(cdx, cdy);
      if (cd <= 54) {
        combatChaseTarget = null;
      } else {
        ix = cdx / cd;
        iy = cdy / cd;
      }
    }

    const mag = Math.hypot(ix, iy);
    if (mag > 0.05) {
      const nx = ix / (mag > 1 ? mag : 1);
      const ny = iy / (mag > 1 ? mag : 1);
      // Corrida só segurando Shift. Antes "mag > 0.88" ligava a corrida sempre
      // (clique, Bot e teclado têm vetor 1) e o boneco andava 38% mais rápido o tempo todo.
      const sprint = keys.has("ShiftLeft") || keys.has("ShiftRight");
      player.sprinting = sprint;
      player.moving = true;
      const prevX = player.x;
      const prevY = player.y;
      const PS = window.ProgressionSystem;
      const movePx = (PS && PS.getMoveSpeedPx ? PS.getMoveSpeedPx(stats.speed) : Math.min(260, stats.speed)) * (sprint ? 1.2 : 1.0);
      const spd = movePx * dt;
      movePlayerStep(nx * spd, ny * spd);
      // Anti-encroachment deslizante: se o Bot travou em uma quina de 1 tile, desliza perpendicular ao centro do tile livre
      if (botMoveTarget && Math.hypot(player.x - prevX, player.y - prevY) < 0.25) {
        const curTileCx = Math.floor(player.x / TS) * TS + 32;
        const curTileCy = Math.floor(player.y / TS) * TS + 32;
        const nudgeX = Math.sign(curTileCx - player.x) * Math.min(Math.abs(curTileCx - player.x), spd);
        const nudgeY = Math.sign(curTileCy - player.y) * Math.min(Math.abs(curTileCy - player.y), spd);
        moveWithSlide(player, nudgeX || (-ny * spd * 0.7), nudgeY || (nx * spd * 0.7));
      }
      if (moveTarget && Math.hypot(player.x - prevX, player.y - prevY) < 0.2) {
        moveTarget = null; // Parou em obstáculo
      }
      if (combatChaseTarget && Math.hypot(player.x - prevX, player.y - prevY) < 0.2) {
        combatChaseTarget = null;
      }
      state.posX = Math.round(player.x);
      state.posY = Math.round(player.y);

      // Direção: segue a entrada, mas na diagonal contra a parede vale o eixo
      // em que o boneco de fato anda (sem "andar de costas" deslizando).
      const mvx = player.x - prevX;
      const mvy = player.y - prevY;
      let fx = nx;
      let fy = ny;
      if (Math.abs(nx) > 0.2 && Math.abs(ny) > 0.2) {
        if (Math.abs(mvx) < 0.01 && Math.abs(mvy) > 0.01) fx = 0;
        else if (Math.abs(mvy) < 0.01 && Math.abs(mvx) > 0.01) fy = 0;
      }
      if (SA && SA.facingFor) player.facing = SA.facingFor(fx, fy, player.facing);
      else if (Math.abs(fx) > Math.abs(fy)) player.facing = fx >= 0 ? 3 : 2;
      else player.facing = fy >= 0 ? 0 : 1;

      // Só anima passos quando o personagem realmente se desloca.
      const distanceMoved = Math.hypot(mvx, mvy);
      player.moving = distanceMoved > 0.01;
      if (player.moving) player.walkTime += distanceMoved / (SA && SA.stepLengthFor ? SA.stepLengthFor(movePx) : 22);
    } else {
      player.moving = false;
      player.sprinting = false;
    }

    // Coleta manual ao caminhar sobre o drop e expiração dos drops no chão
    for (let i = groundDrops.length - 1; i >= 0; i--) {
      const gd = groundDrops[i];
      gd.ttl -= dt;
      if (gd.ttl <= 0) {
        groundDrops.splice(i, 1);
        continue;
      }
      if (Math.hypot(gd.x - player.x, gd.y - player.y) <= 32) {
        pickupDrop(gd.id);
      }
    }

    // BotManager (roda no mesmo game loop com delta time; checagens internas em tick curto)
    if (window.BotManager) {
      window.BotManager.update(dt);
    }

    const botRunning = Boolean(window.BotManager && window.BotManager.getStatus().enabled && !window.BotManager.getStatus().pausedByPlayer);

    // Tick de Combate estilo Tibia (ataque automático no alvo, Chase/Stand, Auto-Target Next)
    if (window.CombatManager) {
      window.CombatManager.tick(dt, {
        state,
        player,
        monsters,
        map: currentMap,
        selectedMonsterId,
        selectMonster: (id) => { selectedMonsterId = id; },
        performAutoAttackOn: (m) => performBasicAttack(m),
        setChaseMoveTarget: (x, y) => { if (!moveTarget && !botMoveTarget) combatChaseTarget = { x, y }; },
        clearChaseMoveTarget: () => { combatChaseTarget = null; },
        isBotActive: botRunning,
        wasInCombatRecently: isInCombat()
      });
    }

    // Assistência Idle simples quando Bot completo está desligado
    if (state.autoAssist && !botRunning && player.attackTimer <= 0) {
      const target = findBestTarget(145);
      if (target && Math.hypot(target.x - player.x, target.y - player.y) <= 135) {
        performBasicAttack(target);
      }
    }

    // Auto-Combo (botão ⚡ / tecla X): rotação de magias + buff do Cavaleiro no alvo
    // ao alcance SEM mover o personagem — o jogador continua andando livremente.
    // Inativo enquanto o Bot completo está rodando (o próprio Bot já faz o combo).
    if (state.autoCombo && !botRunning) {
      tickAutoCombo(dt);
    }

    // Atualiza monstros e projéteis
    updateMonsters(dt, stats);
    if (rift) rift.update(dt);

    // Dano leve contínuo de props de perigo configuráveis (rosas venenosas, chamas espectrais, espinhos)
    if (currentMap && Array.isArray(currentMap.hazards) && currentMap.hazards.length > 0 && !isInSafeZone(player.x, player.y)) {
      hazardTickTimer += dt;
      if (hazardTickTimer >= 1.1) {
        hazardTickTimer = 0;
        const ptx = player.x / TS, pty = player.y / TS;
        for (const hz of currentMap.hazards) {
          const rad = Number(hz.radiusTiles || 0.85);
          if (Math.hypot(ptx - (hz.x + 0.5), pty - (hz.y + 0.5)) <= rad) {
            const pct = Number(hz.pctPerSec || 0.015);
            const hDmg = Math.max(1, Math.round(stats.maxHp * pct));
            if (player.hp > 1) {
              player.hp = Math.max(1, player.hp - hDmg);
              player.hitFlash = 0.10;
              spawnFloatingText(player.x, player.y - 46, `-${hDmg} (${hz.label || "Perigo"})`, hz.color || "#ff7096", 0.78);
              if (uiSyncCb) uiSyncCb();
            }
            break;
          }
        }
      }
    } else {
      hazardTickTimer = 0;
    }

    for (let i = projectiles.length - 1; i >= 0; i--) {
      const pr = projectiles[i];
      const target = monsters.find((m) => m.id === pr.targetId && m.state !== "dead");
      if (!target) {
        projectiles.splice(i, 1);
        continue;
      }
      const dx = target.x - pr.x;
      const dy = target.y - 16 - pr.y;
      const d = Math.hypot(dx, dy);
      if (d < 24) {
        const useProjFx = Boolean(pr.fxSheet && assets.fxSheets && assets.fxSheets[pr.fxSheet] && typeof pr.fxRow === "number");
        if (pr.aoeRadiusPx > 0) {
          let hitCount = 0;
          for (const m of monsters) {
            if (m.state === "dead") continue;
            if (m.id === target.id || Math.hypot(m.x - target.x, m.y - target.y) <= pr.aoeRadiusPx) {
              damageMonster(m, pr.dmg, pr.isSkill, pr.color, pr.slowInfo || null, pr.damageType || "cosmic", useProjFx, {
                shatterBonus: pr.shatterBonus || 0,
                skillId: pr.skillId || null,
                kind: pr.isSkill ? "skill" : "basic",
                effects: pr.effects
              });
              hitCount++;
            }
          }
          if (hitCount > 0 && pr.healOnHitPct > 0) {
            const pStats = getComputedStats();
            const hv = Math.round(pStats.maxHp * pr.healOnHitPct * Math.min(3, hitCount));
            player.hp = Math.min(pStats.maxHp, player.hp + hv);
            spawnFloatingText(player.x, player.y - 62, `+${hv} HP`, "#ff9ec8", 0.95);
          } else if (pr.healPct > 0) {
            const pStats = getComputedStats();
            const hv = Math.round(pStats.maxHp * pr.healPct);
            player.hp = Math.min(pStats.maxHp, player.hp + hv);
            spawnFloatingText(player.x, player.y - 62, `+${hv} HP`, "#ff9ec8", 0.98);
          }
        } else {
          damageMonster(target, pr.dmg, pr.isSkill, pr.color, pr.slowInfo || null, pr.damageType || "cosmic", useProjFx, {
            shatterBonus: pr.shatterBonus || 0,
            skillId: pr.skillId || null,
            kind: pr.isSkill ? "skill" : "basic",
            effects: pr.effects
          });
        }
        emitParticles(target.x, target.y - 16, pr.color, pr.aoeRadiusPx > 0 ? 12 : 7);
        if (useProjFx) {
          const sheetImg = assets.fxSheets[pr.fxSheet];
          const maxF = sheetImg ? Math.max(1, Math.floor((sheetImg.width || 896) / 128)) : 7;
          spawnFxBurst(target.x, target.y - 22, pr.fxRow, pr.fxSheet, pr.aoeRadiusPx > 0 ? 142 : 124, {
            startFrame: Math.max(0, maxF - 4),
            maxFrames: maxF,
            frameDuration: 0.058,
            angle: 0,
            scaleStart: 0.86,
            scaleEnd: pr.aoeRadiusPx > 0 ? 1.24 : 1.14,
            shockwaveColor: pr.color,
            shockwaveRadius: pr.aoeRadiusPx > 0 ? Math.min(120, pr.aoeRadiusPx * 0.52) : 54
          });
          triggerCameraShake(2.2, 0.10);
        }
        projectiles.splice(i, 1);
      } else {
        pr.prevX = pr.x;
        pr.prevY = pr.y;
        pr.angle = Math.atan2(dy, dx);
        pr.animTime = (pr.animTime || 0) + dt;
        pr.x += (dx / d) * pr.speed * dt;
        pr.y += (dy / d) * pr.speed * dt;
        if (Math.floor(pr.animTime * 45) !== Math.floor((pr.animTime - dt) * 45)) {
          emitParticles(pr.x, pr.y, pr.color, 1);
        }
      }
    }

    for (let i = beamArcs.length - 1; i >= 0; i--) {
      beamArcs[i].life -= dt;
      if (beamArcs[i].life <= 0) beamArcs.splice(i, 1);
    }

    // Verifica NPC e Portal próximo
    let foundNpc = null;
    for (const n of currentMap.npcs || []) {
      if (Math.hypot(n.x - player.x, n.y - player.y) <= 95) {
        foundNpc = n;
        break;
      }
    }
    nearbyNpc = foundNpc;

    if (portalTouchLock) {
      const lockDist = Math.hypot(portalTouchLock.x * TS + 32 - player.x, portalTouchLock.y * TS + 32 - player.y);
      if (lockDist > 48) portalTouchLock = null;
    }

    let foundPortal = null;
    for (const p of currentMap.portals || []) {
      const px = p.x * TS + 32;
      const py = p.y * TS + 32;
      const dist = Math.hypot(px - player.x, py - player.y);
      if (dist <= 56) {
        foundPortal = p;
        // Entrada automática ao pisar no portal apenas no modo manual (nunca durante caça do Bot)
        if (!botRunning && dist <= 28 && portalCooldown <= 0 && !portalTouchLock && player.moving) {
          interactNearby();
          return;
        }
        break;
      }
    }
    nearbyPortal = foundPortal;

    let foundSign = null;
    for (const s of currentMap.signposts || []) {
      const sx = s.x * TS + 32;
      const sy = s.y * TS + 32;
      if (Math.hypot(sx - player.x, sy - player.y) <= 95) {
        foundSign = s;
        break;
      }
    }
    nearbySignpost = foundSign;

    if (promptCb) {
      promptCb({
        npc: nearbyNpc,
        portal: nearbyPortal,
        signpost: nearbySignpost,
        riftPortal: rift ? rift.nearPortal() : null,
        inSafeZone: isInSafeZone(player.x, player.y)
      });
    }

    // Partículas, Textos, FX
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particlePool[i];
      if (p.active) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) p.active = false;
      }
    }
    for (let i = 0; i < MAX_TEXTS; i++) {
      const ft = floatingTexts[i];
      if (ft.active) {
        ft.y += ft.vy * dt;
        ft.life -= dt;
        if (ft.life <= 0) ft.active = false;
      }
    }
    for (let i = fxBursts.length - 1; i >= 0; i--) {
      const b = fxBursts[i];
      if (b.followPlayer) {
        b.x = player.x;
        b.y = player.y + (b.offsetY != null ? b.offsetY : -20);
      } else if (b.vx || b.vy) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      b.timer += dt;
      const step = b.frameDuration || 0.075;
      if (b.timer >= step) {
        b.timer -= step;
        b.frame += 1;
        if (b.frame >= (b.maxFrames || 7)) fxBursts.splice(i, 1);
      }
    }
    if (camera.shakeTimer > 0) {
      camera.shakeTimer = Math.max(0, camera.shakeTimer - dt);
      if (camera.shakeTimer === 0) camera.shakeAmp = 0;
    }

    regionFade = Math.max(0, regionFade - dt);

    // Câmera suave seguindo o personagem + limites do mapa
    const info = window.ResponsiveAdapter.getInfo();
    const halfViewW = ((canvas ? canvas.width / effectiveDpr : info.viewportWidth) * 0.5) / camera.zoom;
    const halfViewH = ((canvas ? canvas.height / effectiveDpr : info.viewportHeight) * 0.5) / camera.zoom;
    const mapPxW = currentMap.width * TS;
    const mapPxH = currentMap.height * TS;

    let targetCamX = player.x;
    let targetCamY = player.y;
    if (mapPxW > halfViewW * 2) {
      targetCamX = Math.max(halfViewW, Math.min(mapPxW - halfViewW, targetCamX));
    } else {
      targetCamX = mapPxW * 0.5;
    }
    if (mapPxH > halfViewH * 2) {
      targetCamY = Math.max(halfViewH, Math.min(mapPxH - halfViewH, targetCamY));
    } else {
      targetCamY = mapPxH * 0.5;
    }

    camera.x += (targetCamX - camera.x) * Math.min(1, dt * 8);
    camera.y += (targetCamY - camera.y) * Math.min(1, dt * 8);

    // Atmosfera & Placas de Gelo no Rio (pool pré-alocado)
    envTime += dt;
    const effTier = getActiveEffectsTier();
    if (effTier === "high") {
      const vwEnv = info.viewportWidth || 1280;
      const vhEnv = info.viewportHeight || 720;
      for (let i = 0; i < MAX_WEATHER; i++) {
        const p = weatherPool[i];
        if (!p.active) continue;
        p.x += (p.vx + Math.sin(envTime * 1.4 + p.phase) * 14) * dt;
        p.y += p.vy * dt;
        if (p.x < -16) p.x += vwEnv + 32;
        else if (p.x > vwEnv + 16) p.x -= vwEnv + 32;
        if (p.y < -16) p.y += vhEnv + 32;
        else if (p.y > vhEnv + 16) p.y -= vhEnv + 32;
      }
    }
    if (effTier !== "low" && currentMap) {
      const maxY = (currentMap.height - 3) * TS;
      for (let i = 0; i < MAX_FLOES; i++) {
        const fl = iceFloePool[i];
        if (!fl.active) continue;
        fl.y += fl.speed * dt;
        if (fl.y > maxY) fl.y = 4 * TS;
        const ty = fl.y / TS;
        const rx = 46.2 + Math.sin(ty * 0.14) * 1.45;
        fl.x = rx * TS + Math.sin(envTime * 0.9 + fl.phase) * 14;
      }
    }

    // FPS Monitor & Minimap cadence (time-based para não pesar em FPS ilimitado)
    minimapAccum += dt;
    fpsAccum += dt;
    fpsFrames += 1;
    if (fpsAccum >= 0.5) {
      fpsCounter = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
      if (!fpsBadgeEl && typeof document !== "undefined") fpsBadgeEl = document.getElementById("hud-fps-badge");
      if (fpsBadgeEl) fpsBadgeEl.textContent = fpsCounter + " FPS";
    }
  }

  function render() {
    if (!ctx || !canvas || !currentMap) return;
    const info = window.ResponsiveAdapter.getInfo();
    const vw = canvas.width / effectiveDpr;
    const vh = canvas.height / effectiveDpr;
    const effTier = getActiveEffectsTier();

    ctx.save();
    ctx.scale(effectiveDpr, effectiveDpr);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = (activeTheme && activeTheme.palette && activeTheme.palette.baseBg) || "#080b18";
    ctx.fillRect(0, 0, vw, vh);

    // A origem da câmera também precisa cair num pixel físico inteiro.
    ctx.translate(Math.floor(canvas.width * 0.5) / effectiveDpr, Math.floor(canvas.height * 0.5) / effectiveDpr);
    ctx.scale(camera.zoom, camera.zoom);
    const shakeX = camera.shakeTimer > 0 ? (Math.random() - 0.5) * 2 * camera.shakeAmp : 0;
    const shakeY = camera.shakeTimer > 0 ? (Math.random() - 0.5) * 2 * camera.shakeAmp : 0;
    // Snap inteiro quando câmera parada/lenta reduz subpixel seam bleeding
    const camSnapX = Math.round(camera.x + shakeX);
    const camSnapY = Math.round(camera.y + shakeY);
    // Posição do jogador arredondada RELATIVA à câmera: com a câmera seguindo
    // suave, arredondar os dois separados fazia o boneco tremer 1 px andando.
    const playerPx = camSnapX + Math.round(player.x - (camera.x + shakeX));
    const playerPy = camSnapY + Math.round(player.y - (camera.y + shakeY));
    ctx.translate(-camSnapX, -camSnapY);

    const halfW = (vw * 0.5) / camera.zoom;
    const halfH = (vh * 0.5) / camera.zoom;
    const viewLeft = camSnapX - halfW;
    const viewRight = camSnapX + halfW;
    const viewTop = camSnapY - halfH;
    const viewBottom = camSnapY + halfH;
    lastViewRect = { x: viewLeft, y: viewTop, w: viewRight - viewLeft, h: viewBottom - viewTop };

    const tallPropsToSort = [];
    const canopiesToDraw = [];
    const animatedWaterList = [];
    const pulseTilesToDraw = [];

    // 1. Tilemap 64x64 em Chunks pré-renderizados (512x512) — Camadas 1, 2 e 3
    if (assets.tiles || assets.biomeTiles || assets.terrainTiles) {
      const cx0 = Math.max(0, Math.floor(viewLeft / CHUNK_PX));
      const cx1 = Math.min(Math.ceil(currentMap.width / CHUNK_TILES) - 1, Math.floor(viewRight / CHUNK_PX));
      const cy0 = Math.max(0, Math.floor(viewTop / CHUNK_PX));
      const cy1 = Math.min(Math.ceil(currentMap.height / CHUNK_TILES) - 1, Math.floor(viewBottom / CHUNK_PX));
      // Telas muito grandes/zoom distante não devem descartar chunks ainda visíveis.
      mapChunkBudget = Math.max(MIN_MAP_CHUNK_BUDGET, (cx1 - cx0 + 1) * (cy1 - cy0 + 1) + 8);

      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const chunk = getOrBakeChunk(cx, cy);
          if (!chunk) continue;
          ctx.drawImage(chunk.canvas, chunk.x, chunk.y);
          const tpList = chunk.tallProps;
          for (let i = 0; i < tpList.length; i++) {
            const tp = tpList[i];
            const px = tp.tx * TS;
            const py = tp.ty * TS;
            if (px + TS >= viewLeft - 48 && px <= viewRight + 48 && py + TS >= viewTop - 48 && py <= viewBottom + 64) {
              tallPropsToSort.push(tp);
            }
          }
          const cList = chunk.canopies;
          for (let i = 0; i < cList.length; i++) {
            const cp = cList[i];
            const px = cp.tx * TS;
            const py = cp.ty * TS;
            if (px + TS >= viewLeft - 48 && px <= viewRight + 48 && py + TS >= viewTop - 48 && py <= viewBottom + 64) {
              canopiesToDraw.push(cp);
            }
          }
          if (effTier !== "low" && chunk.waterTiles && chunk.waterTiles.length > 0) {
            for (let i = 0; i < chunk.waterTiles.length; i++) {
              const wt = chunk.waterTiles[i];
              const wx = wt.tx * TS;
              const wy = wt.ty * TS;
              if (wx + TS >= viewLeft && wx <= viewRight && wy + TS >= viewTop && wy <= viewBottom) {
                animatedWaterList.push(wt);
              }
            }
          }
          if (effTier !== "low" && chunk.pulseTiles && chunk.pulseTiles.length > 0) {
            for (let i = 0; i < chunk.pulseTiles.length; i++) {
              const pt = chunk.pulseTiles[i];
              const wx = pt.tx * TS;
              const wy = pt.ty * TS;
              if (wx + TS >= viewLeft - 32 && wx <= viewRight + 32 && wy + TS >= viewTop - 32 && wy <= viewBottom + 32) {
                pulseTilesToDraw.push(pt);
              }
            }
          }
        }
      }
    }

    // 1b. Água animada leve (brilho ondulante sobre o chunk pré-renderizado) + placas de gelo + cachoeira
    if (effTier !== "low" && animatedWaterList.length > 0) {
      const waveShift = Math.sin(envTime * 2.4) * 5;
      ctx.fillStyle = "rgba(186, 236, 255, 0.20)";
      const maxWat = Math.min(animatedWaterList.length, 90);
      for (let i = 0; i < maxWat; i++) {
        const wt = animatedWaterList[i];
        const wx = wt.tx * TS;
        const wy = wt.ty * TS;
        const phase = ((wt.tx * 7 + wt.ty * 11) % 16);
        const sx = wx + 10 + ((phase + waveShift + 16) % 24);
        const sy = wy + 16 + ((wt.tx * 5 + wt.ty * 9) % 26);
        ctx.fillRect(Math.round(sx), Math.round(sy), 18, 2);
        ctx.fillRect(Math.round(wx + 28 - (phase % 12) - waveShift * 0.6), Math.round(wy + 42), 14, 2);
      }
      // Blocos de gelo à deriva em Asgard
      if (currentMap.id === "asgard") {
        for (let i = 0; i < MAX_FLOES; i++) {
          const fl = iceFloePool[i];
          if (!fl.active) continue;
          if (fl.x < viewLeft - 30 || fl.x > viewRight + 30 || fl.y < viewTop - 30 || fl.y > viewBottom + 30) continue;
          ctx.fillStyle = "rgba(218, 238, 252, 0.85)";
          ctx.fillRect(Math.round(fl.x - fl.w * 0.5), Math.round(fl.y - fl.h * 0.5), Math.round(fl.w), Math.round(fl.h));
          ctx.fillStyle = "rgba(130, 178, 214, 0.75)";
          ctx.fillRect(Math.round(fl.x - fl.w * 0.5), Math.round(fl.y + fl.h * 0.5 - 2), Math.round(fl.w), 2);
        }
        // Espuma da cachoeira no topo do rio (46, 2..3)
        const wfX = 46.5 * TS;
        const wfY = 3.1 * TS;
        if (wfX >= viewLeft - 80 && wfX <= viewRight + 80 && wfY >= viewTop - 80 && wfY <= viewBottom + 80) {
          const foamR = 16 + Math.sin(envTime * 5) * 4;
          ctx.fillStyle = "rgba(226, 244, 255, 0.38)";
          ctx.beginPath();
          ctx.ellipse(wfX, wfY, foamR * 1.5, foamR * 0.7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2. Marcador discreto de clique no chão (sem linhas de caminhada ou círculos de bot ao redor do personagem)
    if (moveTarget) {
      ctx.beginPath();
      ctx.arc(moveTarget.x, moveTarget.y, 8, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(82, 196, 255, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    function getInvokerLabel(gameState) {
      if (!gameState) return "";
      let account = "";
      try {
        const auth = window.NetworkSync && window.NetworkSync.getAuthState ? window.NetworkSync.getAuthState() : null;
        account = (auth && auth.username) || gameState.accountName || "";
      } catch (_) {
        account = gameState.accountName || "";
      }
      account = String(account || "").trim();
      if (!account) return "";
      // O nome do invocador (conta) aparece acima do nome do personagem, só o nome.
      return account;
    }

    /**
     * Estrelas do Cavaleiro acima da placa: estrelas do posto atual (1–7) na cor do
     * posto (Bronze → Prata → Ouro), com as que faltam apagadas.
     */
    function getStarPlate(totalStars) {
      const SS = window.StarSystem;
      const total = Math.max(1, Math.floor(Number(totalStars) || 1));
      if (SS && SS.getRankDisplay) {
        const d = SS.getRankDisplay(total);
        const per = SS.getStarsPerRank ? SS.getStarsPerRank() : 7;
        return { filled: d.tierStars, slots: per, color: (d.rank && d.rank.color) || "#ffd54f" };
      }
      const tier = ((total - 1) % 7) + 1;
      const colors = ["#cd8c52", "#c5dff8", "#ffd54f"];
      return { filled: tier, slots: 7, color: colors[Math.min(2, Math.floor((total - 1) / 7))] };
    }

    const starRowCache = new Map();
    function drawStarRow(totalStars, x, y) {
      const plate = getStarPlate(totalStars);
      const key = `${plate.filled}|${plate.slots}|${plate.color}`;
      let entry = starRowCache.get(key);
      if (!entry && typeof document !== "undefined") {
        const r = 5;
        const gap = 1.4;
        const step = r * 2 + gap;
        const w = Math.ceil(plate.slots * step + 6);
        const h = Math.ceil(r * 2 + 6);
        const lc = document.createElement("canvas");
        lc.width = w;
        lc.height = h;
        const lctx = lc.getContext("2d");
        for (let i = 0; i < plate.slots; i++) {
          const cx = 3 + r + i * step;
          const cy = h / 2;
          lctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const rad = k % 2 === 0 ? r : r * 0.45;
            const a = -Math.PI / 2 + (k * Math.PI) / 5;
            const px = cx + Math.cos(a) * rad;
            const py = cy + Math.sin(a) * rad;
            if (k === 0) lctx.moveTo(px, py); else lctx.lineTo(px, py);
          }
          lctx.closePath();
          lctx.lineWidth = 2;
          lctx.strokeStyle = "rgba(6, 10, 22, 0.92)";
          lctx.stroke();
          lctx.fillStyle = i < plate.filled ? plate.color : "rgba(120, 130, 150, 0.45)";
          lctx.fill();
        }
        entry = { canvas: lc, halfW: w / 2, halfH: h / 2 };
        starRowCache.set(key, entry);
      }
      if (entry) ctx.drawImage(entry.canvas, Math.round(x - entry.halfW), Math.round(y - entry.halfH));
    }

    /** Nome exibido = nome do Cavaleiro em uso (não editável). */
    function getActiveCharacterName(gameState) {
      const CMgr = window.CharacterManager;
      if (CMgr && CMgr.getCharacterDisplayName && gameState && CMgr.getCharacterDef && CMgr.getCharacterDef(gameState.saintId)) {
        return CMgr.getCharacterDisplayName(gameState.saintId);
      }
      return (gameState && gameState.playerName) || "Cavaleiro";
    }

    function drawWorldLabel(text, x, y, color, opts) {
      const weight = (opts && opts.weight) || 700;
      const size = Math.max(7, Math.round((opts && opts.fontSize) || 11));
      const font = `${weight} ${size}px system-ui`;
      if (typeof document === "undefined") {
        ctx.font = font;
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(6, 10, 22, 0.92)";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
        return;
      }
      const key = `${text}|${color}|${font}`;
      let entry = worldLabelCache.get(key);
      if (!entry) {
        ctx.font = font;
        const tw = Math.ceil(ctx.measureText(text).width) + 10;
        const th = Math.ceil(size * 1.65);
        const lc = document.createElement("canvas");
        lc.width = tw;
        lc.height = th;
        const lctx = lc.getContext("2d");
        lctx.font = font;
        lctx.textAlign = "center";
        lctx.textBaseline = "middle";
        lctx.lineWidth = 3;
        lctx.strokeStyle = "rgba(6, 10, 22, 0.92)";
        lctx.strokeText(text, tw * 0.5, th * 0.5);
        lctx.fillStyle = color;
        lctx.fillText(text, tw * 0.5, th * 0.5);
        entry = { canvas: lc, w: tw, h: th, halfW: tw * 0.5 };
        evictOldest(worldLabelCache, 320, 80);
        worldLabelCache.set(key, entry);
      }
      ctx.drawImage(entry.canvas, Math.round(x - entry.halfW), Math.round(y - Math.round(size * 1.1)));
    }

    // A aura e o sprite compartilham a mesma caixa arredondada, inclusive ao
    // andar; não há posição independente que possa ficar para trás.
    function spriteBodyAnchor(drawX, drawY, size) {
      return { x: drawX + size / 2, y: drawY + size / 2 };
    }

    function drawCosmoAuraPass(pass, charId, bodyCx, bodyCy, entDrawSize, elapsedSec, remainingSec, fadeSec) {
      const spec = COSMO_AURA_SPECS[charId];
      const rawSheet = spec && assets.auras ? assets.auras[spec.assetKey] : null;
      if (!spec || !rawSheet) return false;
      if (pass === "front" && spec.backOnly) return true;

      const baked = getPrebakedAura(charId, rawSheet, spec);
      const cellSrc = baked ? AURA_CELL : 256;
      const sheetBack = baked ? baked.backCanvas : rawSheet;
      const sheetFront = baked ? baked.frontCanvas : rawSheet;

      const cx = Math.round(bodyCx);
      const cy = Math.round(bodyCy);
      const safeElapsed = Math.max(0, Number(elapsedSec) || 0);
      const frameIdx = Math.floor(safeElapsed * (rawSheet.remakeAura ? 6 : 12)) % (rawSheet.remakeAura ? 4 : 16);
      const sx = (frameIdx % 4) * cellSrc;
      const sy = Math.floor(frameIdx / 4) * cellSrc;

      let scaleAnim = 1;
      let alpha = 1;
      if (fadeSec > 0) {
        const fadeT = Math.max(0, Math.min(1, fadeSec / 0.5));
        scaleAnim = 0.88 + 0.12 * fadeT;
        alpha = fadeT;
      } else if (safeElapsed < 0.3) {
        const inT = Math.max(0, Math.min(1, safeElapsed / 0.3));
        scaleAnim = Math.max(0.05, inT);
        alpha = Math.min(1, 0.35 + inT * 0.65);
      } else {
        const pulseAmp = ((spec.pulseMax || 1.02) - (spec.pulseMin || 0.98)) * 0.5;
        scaleAnim = 1 + pulseAmp * Math.sin(safeElapsed * 3.8);
      }

      if (remainingSec > 0 && remainingSec <= 5.0 && fadeSec <= 0) {
        alpha *= 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(safeElapsed * 4.5));
      }

      if (spec.steadySize) scaleAnim = 1;
      const drawSize = entDrawSize * (spec.sizeMult || 2.0) * scaleAnim;
      const scale = drawSize / cellSrc;
      const anchorX = (spec.ax / 256) * cellSrc;
      const anchorY = (spec.ay / 256) * cellSrc;
      const rotRad = spec.rotateSec > 0 ? ((safeElapsed / spec.rotateSec) * Math.PI * 2) : 0;

      const dx = Math.round(cx - anchorX * scale);
      const dy = Math.round(cy - anchorY * scale);
      const dw = Math.max(1, Math.round(cellSrc * scale));
      const dh = Math.max(1, Math.round(cellSrc * scale));

      if (pass === "back") {
        ctx.save();
        if (rotRad !== 0) {
          ctx.translate(cx, cy);
          ctx.rotate(rotRad);
          ctx.translate(-cx, -cy);
        }
        // Camada rica/saturada + toque aditivo leve para destacar em qualquer piso sem lavar cores
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = (spec.backAlpha ?? 0.92) * alpha;
        ctx.drawImage(sheetBack, sx, sy, cellSrc, cellSrc, dx, dy, dw, dh);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = (spec.additiveAlpha ?? 0.34) * alpha;
        ctx.drawImage(sheetBack, sx, sy, cellSrc, cellSrc, dx, dy, dw, dh);
        if (!spec.steadySize && safeElapsed < 0.3 && fadeSec <= 0) {
          const flashT = 1 - safeElapsed / 0.3;
          ctx.globalAlpha = flashT * 0.55;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.round(entDrawSize * (0.45 + (1 - flashT) * 0.55)), 0, Math.PI * 2);
          ctx.fillStyle = (spec.particleColors && spec.particleColors[1]) || "rgba(255, 190, 90, 0.85)";
          ctx.fill();
        }
        ctx.restore();
      } else {
        ctx.save();
        // Recorte sempre abaixo da cintura no espaço da tela: mantém anel na frente das botas sem apagar o rosto/tronco
        ctx.beginPath();
        ctx.rect(cx - dw, cy + 8, dw * 2, dh);
        ctx.clip();
        if (rotRad !== 0) {
          ctx.translate(cx, cy);
          ctx.rotate(rotRad);
          ctx.translate(-cx, -cy);
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.44 * alpha;
        ctx.drawImage(sheetFront, sx, sy, cellSrc, cellSrc, dx, dy, dw, dh);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.22 * alpha;
        ctx.drawImage(sheetFront, sx, sy, cellSrc, cellSrc, dx, dy, dw, dh);
        ctx.restore();

        if (auraDebugCrosshair) {
          const anchorDrawX = Math.round(dx + anchorX * scale);
          const anchorDrawY = Math.round(dy + anchorY * scale);
          ctx.save();
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = 1;
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ff2222";
          ctx.beginPath();
          ctx.moveTo(cx - 7, cy); ctx.lineTo(cx + 7, cy);
          ctx.moveTo(cx, cy - 7); ctx.lineTo(cx, cy + 7);
          ctx.stroke();
          ctx.strokeStyle = "#2299ff";
          ctx.beginPath();
          ctx.moveTo(anchorDrawX - 5, anchorDrawY); ctx.lineTo(anchorDrawX + 5, anchorDrawY);
          ctx.moveTo(anchorDrawX, anchorDrawY - 5); ctx.lineTo(anchorDrawX, anchorDrawY + 5);
          ctx.stroke();
          ctx.restore();
        }
      }
      return true;
    }

    // Aura do Despertar (Oitavo Sentido): sheet com 8 frames por nível,
    // duas linhas por nível (BACK/FRONT), brilho aditivo.
    const AWAKENING_AURA_CELL = 96;
    const AWAKENING_AURA_FRAMES = 8;
    function drawAwakeningAuraPass(pass, level, bodyCx, bodyCy, entDrawSize, elapsedSec) {
      // Efeito procedural em camadas (awakeningAuraFx.js); a folha antiga fica como fallback.
      if (window.AwakeningAuraFx && level >= 1) {
        return window.AwakeningAuraFx.draw(ctx, pass, level, bodyCx, bodyCy, entDrawSize, elapsedSec || 0, { quality: getActiveEffectsTier() });
      }
      const sheet = assets.auras && assets.auras.awakening;
      if (!sheet || !level || level < 1) return false;
      const lv = Math.min(5, level);
      const backRow = (lv - 1) * 2;
      const row = pass === "front" ? backRow + 1 : backRow;
      const frameIdx = Math.floor(Math.max(0, elapsedSec || 0) * 8) % AWAKENING_AURA_FRAMES;
      const sx = frameIdx * AWAKENING_AURA_CELL;
      const sy = row * AWAKENING_AURA_CELL;
      const drawSize = entDrawSize * (1.30 + lv * 0.10);
      const feetY = bodyCy + entDrawSize * 0.48;
      const dx = Math.round(bodyCx - drawSize / 2);
      const dy = Math.round(feetY - drawSize * 0.88);
      const pulse = 0.94 + 0.06 * Math.sin((elapsedSec || 0) * 3.4);
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = pass === "front" ? 0.46 : 0.72;
      ctx.drawImage(sheet, sx, sy, AWAKENING_AURA_CELL, AWAKENING_AURA_CELL, dx, dy, Math.round(drawSize * pulse), Math.round(drawSize * pulse));
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = pass === "front" ? 0.26 : 0.30;
      ctx.drawImage(sheet, sx, sy, AWAKENING_AURA_CELL, AWAKENING_AURA_CELL, dx, dy, Math.round(drawSize * pulse), Math.round(drawSize * pulse));
      ctx.restore();
      return true;
    }

    // Aura dourada do título "Cavaleiro de Ouro" (halo suave nos pés)
    function drawGoldKnightTitleAura(bodyCx, bodyCy, entDrawSize) {
      const HS = window.HousesSystem;
      if (!HS || !HS.hasTitle || !HS.hasTitle(state, "gold_knight")) return;
      const atlasT = buffAtlas();
      if (atlasT) {
        // halo dourado discreto (some quando o buff do cavaleiro está ativo)
        if (player.charBuffTimer > 0 || player.charBuffFadeTimer > 0) return;
        BAF.draw(ctx, atlasT, "back", "gold_halo", { cx: bodyCx, feetY: bodyCy + entDrawSize * 0.42, size: entDrawSize, t: envTime, alpha: 0.34, particles: false });
        return;
      }
      const gSpr = getGlowSprite("title_gold_knight", "rgba(245,200,76,0.55)");
      const feetY = bodyCy + entDrawSize * 0.46;
      const gSz = entDrawSize * 1.9;
      if (gSpr) {
        ctx.save();
        ctx.globalAlpha = 0.5 + 0.12 * Math.sin(Date.now() * 0.004);
        ctx.drawImage(gSpr, bodyCx - gSz * 0.5, feetY - gSz * 0.62, gSz, gSz * 0.62);
        ctx.restore();
      }
    }

    ctx.textAlign = "center";
    // Drops no chão
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.007);
    for (const d of groundDrops) {
      if (d.x < viewLeft - 40 || d.x > viewRight + 40 || d.y < viewTop - 40 || d.y > viewBottom + 40) continue;
      if (d.kind === "fragment") {
        const fragCols = { pegasus: 0, dragon: 1, cygnus: 2, andromeda: 3, phoenix: 4 };
        const fragColors = { pegasus: "rgba(82,196,255,0.45)", dragon: "rgba(77,232,159,0.45)", cygnus: "rgba(139,233,255,0.45)", andromeda: "rgba(255,128,181,0.45)", phoenix: "rgba(255,110,64,0.45)" };
        const fCol = fragCols[d.characterId] ?? 0;
        const fGlowCol = fragColors[d.characterId] || "rgba(255,213,79,0.45)";
        const bob = Math.sin(Date.now() * 0.005 + (d.x || 0)) * 2.5;
        const gSpr = getGlowSprite(`frag_${d.characterId || "def"}`, fGlowCol);
        if (gSpr) {
          const gSz = 42 + pulse * 8;
          ctx.drawImage(gSpr, d.x - gSz * 0.5, d.y + bob - gSz * 0.5, gSz, gSz);
        }
        if (assets.characterFragments) {
          ctx.drawImage(assets.characterFragments, fCol * 64, 0, 64, 64, d.x - 16, d.y - 16 + bob, 32, 32);
        } else {
          ctx.beginPath();
          ctx.arc(d.x, d.y, 12, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(22, 16, 48, 0.92)";
          ctx.fill();
          ctx.strokeStyle = "#ffd54f";
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.fillStyle = "#ffe57f";
          ctx.font = "900 13px system-ui";
          ctx.fillText("★", d.x, d.y + 4.5);
        }
        drawWorldLabel(`🧩 ${d.name} x${d.qty || 1}`, d.x, d.y - 20 + bob, "#ffe57f");
        continue;
      }
      if (d.kind === "material") {
        const mCol = d.rarity === "epic" ? "#ce93d8" : d.rarity === "rare" ? "#4fc3f7" : d.rarity === "uncommon" ? "#81c784" : "#b0bec5";
        ctx.beginPath();
        ctx.arc(d.x, d.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(12, 18, 40, 0.88)";
        ctx.fill();
        ctx.strokeStyle = mCol;
        ctx.lineWidth = 2;
        ctx.stroke();
        if (assets.craftMaterials) {
          ctx.drawImage(assets.craftMaterials, (d.sheetCol || 0) * 64, (d.sheetRow || 0) * 64, 64, 64, d.x - 11, d.y - 11, 22, 22);
        }
        drawWorldLabel(`${d.name}`, d.x, d.y - 15, mCol);
        continue;
      }
      const rColor = d.rarity === "gold" ? "#ffd54f" : d.rarity === "epic" ? "#ce93d8" : d.rarity === "rare" ? "#4fc3f7" : d.rarity === "uncommon" ? "#81c784" : "#cfd8dc";
      ctx.beginPath();
      ctx.arc(d.x, d.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(12, 18, 42, 0.85)";
      ctx.fill();
      ctx.strokeStyle = rColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (assets.items) {
        const col = (C.RARITIES[d.rarity] && C.RARITIES[d.rarity].iconCol) || 0;
        ctx.drawImage(assets.items, col * 64, d.kind === "consumable" ? 6 * 64 : 0, 64, 64, d.x - 10, d.y - 10, 20, 20);
      }
      drawWorldLabel(d.name, d.x, d.y - 14, rColor);
    }

    for (const p of currentMap.portals || []) {
      const px = p.x * TS + 32;
      const py = p.y * TS + 32;
      if (px < viewLeft - 80 || px > viewRight + 80 || py < viewTop - 80 || py > viewBottom + 80) continue;
      drawWorldLabel(p.label, px, py - 32, "#8be9ff");
    }
    for (const s of currentMap.signposts || []) {
      const sx = s.x * TS + 32;
      const sy = s.y * TS + 32;
      if (sx < viewLeft - 80 || sx > viewRight + 80 || sy < viewTop - 80 || sy > viewBottom + 80) continue;
      if (Math.hypot(sx - player.x, sy - player.y) <= 220) {
        drawWorldLabel(`🪧 ${s.title}`, sx, sy - 38, "#ffe082");
      }
    }

    // Torre do Abismo: arena, auras e áreas vermelhas/verdes ficam no chão
    if (rift) {
      riftLabelFn = drawWorldLabel;
      rift.drawGround(ctx);
    }

    // 3. Y-sorted Entidades visíveis (Props altos 2.5D, NPCs, Jogadores MMO, Monstros, Jogador)
    const drawList = [];

    for (const tp of tallPropsToSort) {
      drawList.push({ y: tp.y, kind: "prop", data: tp });
    }
    for (const lm of currentMap.giantLandmarks || []) {
      if (lm.layer === "overlay") continue;
      const lx = lm.tx * TS;
      const ly = lm.ty * TS;
      const lw = (lm.tilesW || 4) * TS;
      const lh = (lm.tilesH || 4) * TS;
      if (lx + lw < viewLeft - 96 || lx > viewRight + 96 || ly + lh < viewTop - 96 || ly > viewBottom + 96) continue;
      const sortY = lm.sortY != null
        ? lm.sortY
        : (lm.solidRect ? (lm.solidRect.y1 + 1) * TS - 4 : ly + lh - 12);
      drawList.push({ y: sortY, kind: "giant_landmark", data: lm });
    }
    if (currentMap.remake && Array.isArray(currentMap.remake.objects)) {
      for (const o of currentMap.remake.objects) {
        if (o.layer === "ground") continue;
        const b = o.bbox;
        if (b.x > viewRight + 32 || b.x + b.w < viewLeft - 32 || b.y > viewBottom + 32 || b.y + b.h < viewTop - 32) continue;
        drawList.push({ y: o.y, kind: "remake_obj", data: o });
      }
    }
    for (const n of currentMap.npcs || []) {
      if (n.x < viewLeft - 80 || n.x > viewRight + 80 || n.y < viewTop - 80 || n.y > viewBottom + 80) continue;
      drawList.push({ y: n.y, kind: "npc", data: n });
    }
    for (const peer of peerPlayers) {
      if (peer.regionId && peer.regionId !== currentMap.id) continue;
      if (peer.x < viewLeft - 80 || peer.x > viewRight + 80 || peer.y < viewTop - 80 || peer.y > viewBottom + 80) continue;
      drawList.push({ y: peer.y, kind: "peer", data: peer });
    }
    for (const m of monsters) {
      if (m.state === "dead") continue;
      if (m.x < viewLeft - 90 || m.x > viewRight + 90 || m.y < viewTop - 90 || m.y > viewBottom + 90) continue;
      drawList.push({ y: m.y, kind: "monster", data: m });
    }
    drawList.push({ y: player.y, kind: "player" });
    if (rift) rift.addDrawables(drawList);

    drawList.sort((a, b) => a.y - b.y);

    for (const entry of drawList) {
      if (entry.kind === "rift") {
        entry.draw(ctx);
        continue;
      }
      if (entry.kind === "remake_obj") {
        const o = entry.data;
        if (o.shadow) {
          ctx.beginPath();
          ctx.ellipse(o.x + 3, o.y - 3, Math.max(14, o.bbox.w * 0.36), Math.max(5, o.bbox.w * 0.11), 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(4, 4, 6, 0.26)";
          ctx.fill();
        }
        drawRemakeObject(ctx, o);
        continue;
      }
      if (entry.kind === "giant_landmark") {
        const lm = entry.data;
        const img = assets.landmarks && assets.landmarks[lm.key];
        const dx = lm.tx * TS;
        const dy = lm.ty * TS;
        const dw = (lm.tilesW || 8) * TS;
        const dh = (lm.tilesH || 8) * TS;
        if (img) {
          drawLandmarkImage(img, lm, dx, dy, dw, dh);
        }
        if (lm.label && Math.hypot((dx + dw * 0.5) - player.x, (dy + dh * 0.5) - player.y) <= Math.max(dw, dh) * 0.72) {
          drawWorldLabel(lm.label, dx + dw * 0.5, dy + 22, "#ffe082");
        }
      } else if (entry.kind === "prop") {
        const tp = entry.data;
        const dw = tp.gridAligned ? TS : 78;
        const dh = tp.gridAligned ? TS : 82;
        const dx = tp.tx * TS + (TS - dw) * 0.5;
        const dy = (tp.ty + 1) * TS - dh;
        if (!tp.gridAligned) {
          // Sombra elíptica suave dupla sob objetos isolados para ancoragem visual estilo Tibia
          ctx.beginPath();
          ctx.ellipse(tp.tx * TS + TS * 0.5 + 3, (tp.ty + 1) * TS - 5, 25, 9, 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(4, 4, 6, 0.24)";
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(tp.tx * TS + TS * 0.5, (tp.ty + 1) * TS - 6, 20, 7, 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(4, 4, 6, 0.36)";
          ctx.fill();
        }
        drawAtlasTile(ctx, tp.pid, dx, dy, dw, dh);
      } else if (entry.kind === "npc") {
        const n = entry.data;
        const customSheet = n.sheetKey && assets.npcSheets ? assets.npcSheets[n.sheetKey] : null;
        if (customSheet) {
          let npcRow = 0;
          let npcCol = 0;
          const dist = Math.hypot(player.x - n.x, player.y - n.y);
          if (dist <= 180) {
            const dx = player.x - n.x;
            const dy = player.y - n.y;
            npcRow = Math.abs(dx) > Math.abs(dy) ? (dx >= 0 ? 3 : 2) : (dy >= 0 ? 0 : 1);
            if (dist <= 95 && Math.floor(Date.now() / 650) % 2 === 1) npcCol = 1;
          }
          ctx.beginPath();
          ctx.ellipse(n.x, n.y + 4, 16, 7, 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(0,0,0,0.38)";
          ctx.fill();
          drawSpriteWithOutline(ctx, customSheet, npcCol * 96, npcRow * 96, 96, 96, n.x - 44, n.y - 81, 88, 88, `npc_${n.sheetKey}`);
          drawWorldLabel(n.name, n.x, n.y - 90, n.color);
        } else {
          ctx.beginPath();
          ctx.ellipse(n.x, n.y + 4, 16, 7, 0, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(0,0,0,0.38)";
          ctx.fill();
          if (assets.npcs) {
            const sx = (n.spriteIdx || 0) * 64;
            drawSpriteWithOutline(ctx, assets.npcs, sx, 0, 64, 64, n.x - 38, n.y - 72, 76, 76, "npcs");
          }
          drawWorldLabel(n.name, n.x, n.y - 81, n.color);
        }
      } else if (entry.kind === "peer") {
        const peer = entry.data;
        const sheet = assets.saints[peer.saintId] || assets.saints.pegasus;
        const peerCharId = peer.saintId || "pegasus";
        const peerDrawX = Math.round(peer.x - 44);
        const peerDrawY = Math.round(peer.y - 81);
        const peerBody = spriteBodyAnchor(peerDrawX, peerDrawY, 88);
        const peerBodyCx = peerBody.x;
        const peerBodyCy = peerBody.y;
        const atlasPeer = buffAtlas();
        const peerNewBuff = Boolean(peer.charBuffActive && atlasPeer && BAF.EFFECTS[peerCharId] != null);
        const peerAuraOn = !peerNewBuff && Boolean(peer.charBuffActive && COSMO_AURA_SPECS[peerCharId]);
        const peerBuffOpts = peerNewBuff
          ? Object.assign({ cx: peer.x, feetY: peer.y, size: 88, t: envTime }, BAF.envelope(envTime + 1, peer.charBuffRemaining || 30, 0))
          : null;
        if (selectedPeerKey === peer.key) {
          ctx.save();
          ctx.strokeStyle = "#ff3b3b";
          ctx.lineWidth = 3;
          ctx.strokeRect(peer.x - 40, peer.y - 84, 80, 88);
          ctx.restore();
        }
        ctx.beginPath();
        ctx.ellipse(peer.x, peer.y + 4, 16, 7, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.38)";
        ctx.fill();
        if (peerNewBuff) BAF.draw(ctx, atlasPeer, "back", peerCharId, peerBuffOpts);
        if (peerAuraOn) {
          drawCosmoAuraPass("back", peerCharId, peerBodyCx, peerBodyCy, 88, envTime, peer.charBuffRemaining || 30, 0);
        }
        if (sheet) {
          const pf = SA
            ? SA.frameFor(peer)
            : { col: peer.moving ? 1 + (Math.floor(envTime * 6) % 2) : 0, row: Math.max(0, Math.min(3, Math.floor(peer.dir || 0))), dx: 0, dy: 0 };
          drawSpriteWithOutline(ctx, sheet, pf.col * 96, pf.row * 96, 96, 96, peerDrawX + Math.round(pf.dx), peerDrawY + Math.round(pf.dy), 88, 88, `saint_${peerCharId}`);
        }
        if (peerNewBuff) BAF.draw(ctx, atlasPeer, "front", peerCharId, peerBuffOpts);
        if (peerAuraOn) {
          drawCosmoAuraPass("front", peerCharId, peerBodyCx, peerBodyCy, 88, envTime, peer.charBuffRemaining || 30, 0);
        }
        if (peer.hp > 0 && peer.maxHp > 0) {
          const pBw = 46;
          const pPct = Math.max(0, Math.min(1, peer.hp / peer.maxHp));
          ctx.fillStyle = "rgba(0,0,0,0.8)";
          ctx.fillRect(peer.x - pBw / 2, peer.y - 88, pBw, 4);
          ctx.fillStyle = "#64b5f6";
          ctx.fillRect(peer.x - pBw / 2 + 1, peer.y - 87, (pBw - 2) * pPct, 2);
        }
        drawStarRow(peer.stars || 1, peer.x, peer.y - (peer.account ? 125 : 110));
        if (peer.account) {
          drawWorldLabel(String(peer.account), peer.x, peer.y - 108, "#ffd54f", { fontSize: 9, weight: 800 });
        }
        drawWorldLabel(`${peer.name} Nv.${peer.level}`, peer.x, peer.y - 92, peer.channelType === "pvp" ? "#ff9a9a" : "#90caf9");
      } else if (entry.kind === "monster") {
        const m = entry.data;
        const isSelected = selectedMonsterId === m.id;
        const isAttacking = m.state === "attack" || m.state === "chase";
        // Mobile: reduz a poluição visual — placa (barra) e nome só em alvos relevantes;
        // no desktop mantém o comportamento original (sempre visível).
        const mobileHud = info.mode === "mobile";
        const plateOn = !mobileHud || isSelected || isAttacking || m.hitFlash > 0 || m.hp < m.maxHp || m.isBoss || m.isMiniBoss || m.isTrainer;
        const plateName = !mobileHud || isSelected || isAttacking || m.isBoss || m.isMiniBoss || m.isTrainer;
        const plateBw = mobileHud ? (m.isBoss ? 48 : 34) : (m.isBoss ? 70 : 52);
        ctx.beginPath();
        ctx.ellipse(m.x, m.y + 4, 16, 7, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.32)";
        ctx.fill();

        if (m.slowTimer > 0) {
          ctx.save();
          const pulse = 0.72 + Math.sin(Date.now() * 0.01) * 0.25;
          ctx.beginPath();
          ctx.ellipse(m.x, m.y + 4, 24, 10, 0, 0, Math.PI * 2);
          ctx.strokeStyle = m.slowTint === "chain" ? "#ff80b5" : "#80e8ff";
          ctx.globalAlpha = 0.85 * pulse;
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.restore();
        }

        drawMonsterEffectMarks(m);

        const boxSz = m.isBoss ? 104 : 86;
        if (isAttacking) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 171, 0, 0.78)";
          ctx.lineWidth = 2;
          ctx.strokeRect(m.x - boxSz * 0.5 - 3, m.y - boxSz - 3, boxSz + 6, boxSz + 10);
          ctx.restore();
        }
        if (isSelected) {
          ctx.save();
          ctx.strokeStyle = "#ff3b3b";
          ctx.lineWidth = 3;
          ctx.strokeRect(m.x - boxSz * 0.5, m.y - boxSz, boxSz, boxSz + 4);
          ctx.restore();
        }

        const spawnAlpha = m.spawnFade > 0 ? Math.max(0.25, 1 - m.spawnFade / 0.65) : 1;
        if (m.spawnFade > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(m.x, m.y + 4, 22, 9, 0, 0, Math.PI * 2);
          ctx.strokeStyle = m.isBoss ? "#ffd54f" : "#72e6ff";
          ctx.globalAlpha = m.spawnFade / 0.65;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }

        const mSheet = m.sheetKey && assets.monsterSheets ? assets.monsterSheets[m.sheetKey] : null;
        if (m.isTrainer) {
          const wobble = m.hitFlash > 0 ? Math.sin(Date.now() * 0.08) * 4 : 0;
          const isCosmoDummy = String(m.name || "").includes("Cósmico");
          ctx.save();
          ctx.translate(m.x + wobble, m.y);
          // Sombra no chão
          ctx.fillStyle = "rgba(0,0,0,0.42)";
          ctx.beginPath();
          ctx.ellipse(0, 6, 20, 7, 0, 0, Math.PI * 2);
          ctx.fill();
          // Poste de madeira/bronze
          ctx.fillStyle = "#5d4037";
          ctx.fillRect(-5, -24, 10, 28);
          ctx.fillStyle = "#8d6e63";
          ctx.fillRect(-3, -24, 3, 28);
          // Base dourada
          ctx.fillStyle = "#d4a024";
          ctx.fillRect(-12, 0, 24, 5);
          // Tronco / alvo acolchoado
          ctx.fillStyle = isCosmoDummy ? "#1e3a78" : "#c69c6d";
          ctx.strokeStyle = isCosmoDummy ? "#72e6ff" : "#5c3d22";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(-14, -46, 28, 28, 6);
          ctx.fill();
          ctx.stroke();
          // Braços horizontais de madeira
          ctx.fillStyle = "#795548";
          ctx.fillRect(-24, -40, 48, 6);
          // Alvo concêntrico no peito
          ctx.strokeStyle = isCosmoDummy ? "#72e6ff" : "#e53935";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, -32, 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#ffd54f";
          ctx.beginPath();
          ctx.arc(0, -32, 2.5, 0, Math.PI * 2);
          ctx.fill();
          // Cabeça do boneco
          ctx.fillStyle = isCosmoDummy ? "#284d9c" : "#d7b382";
          ctx.strokeStyle = isCosmoDummy ? "#72e6ff" : "#5c3d22";
          ctx.beginPath();
          ctx.arc(0, -56, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Faixa / elmo dourado
          ctx.fillStyle = "#ffd54f";
          ctx.fillRect(-10, -61, 20, 4);
          if (m.hitFlash > 0) {
            ctx.fillStyle = "rgba(255,255,255,0.35)";
            ctx.beginPath();
            ctx.arc(0, -38, 24, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();

          const bw = mobileHud ? 40 : 54;
          const pct = Math.max(0, m.hp / m.maxHp);
          ctx.fillStyle = "rgba(0,0,0,0.82)";
          ctx.fillRect(m.x - bw / 2, m.y - 76, bw, 5);
          ctx.fillStyle = isCosmoDummy ? "#4fc3f7" : "#43a047";
          ctx.fillRect(m.x - bw / 2 + 1, m.y - 75, (bw - 2) * pct, 3);
          if (plateName) drawWorldLabel(`🎯 ${m.name}`, m.x, m.y - 80, isCosmoDummy ? "#80e8ff" : "#a5f3b4");
        } else if (mSheet) {
          const col = m.attackAnim > 0 ? 3 : (m.moving ? 1 + (Math.floor(m.animTime) % 2) : 0);
          const sz = m.riftKind === "boss" ? 120 : (m.isBoss ? 108 : 88);
          drawSpriteWithOutline(
            ctx,
            mSheet,
            col * 96,
            (m.facing || 0) * 96,
            96,
            96,
            m.x - sz * 0.5,
            m.y - sz + 8,
            sz,
            sz,
            `mob_${m.sheetKey}`,
            (m.hitFlash > 0 ? 0.65 : 1) * spawnAlpha
          );

          if (plateOn) {
            const bw = plateBw;
            const pct = Math.max(0, m.hp / m.maxHp);
            ctx.fillStyle = "rgba(0,0,0,0.82)";
            ctx.fillRect(m.x - bw / 2, m.y - sz + 2, bw, 5);
            ctx.fillStyle = m.isBoss ? "#ff9800" : "#ef5350";
            ctx.fillRect(m.x - bw / 2 + 1, m.y - sz + 3, (bw - 2) * pct, 3);
            if (plateName) drawWorldLabel(`${m.name} (${m.level})`, m.x, m.y - sz - 2, m.isBoss ? "#ffd54f" : "#ffffff");
          }
        } else if (assets.enemies) {
          const frame = m.attackAnim > 0 ? 4 + (Math.floor(m.animTime) % 4) : (Math.floor(m.animTime) % 4);
          const sz = m.isBoss ? 106 : 86;
          ctx.save();
          ctx.translate(m.x, m.y - sz + 10);
          if (m.facingLeft) ctx.scale(-1, 1);
          drawSpriteWithOutline(
            ctx,
            assets.enemies,
            frame * 128,
            m.enemyRow * 128,
            128,
            128,
            -sz * 0.5,
            0,
            sz,
            sz,
            "enemies",
            (m.hitFlash > 0 ? 0.65 : 1) * spawnAlpha
          );
          ctx.restore();

          if (plateOn) {
            const bw = plateBw;
            const pct = Math.max(0, m.hp / m.maxHp);
            ctx.fillStyle = "rgba(0,0,0,0.8)";
            ctx.fillRect(m.x - bw / 2, m.y - sz - 2, bw, 5);
            ctx.fillStyle = m.isBoss ? "#ff9800" : "#ef5350";
            ctx.fillRect(m.x - bw / 2 + 1, m.y - sz - 1, (bw - 2) * pct, 3);
            if (plateName) drawWorldLabel(`${m.name} (${m.level})`, m.x, m.y - sz - 6, m.isBoss ? "#ffd54f" : "#ffffff");
          }
        }
      } else if (entry.kind === "player") {
        const saint = getSaintDef();
        const sheet = assets.saints[saint.id] || assets.saints.pegasus;

        // Única aura ao redor do personagem: Buff de Aura Cósmica (30s ativos / 60s de recarga)
        const hasSpritesheetAura = Boolean(COSMO_AURA_SPECS[saint.id] && assets.auras && assets.auras[COSMO_AURA_SPECS[saint.id].assetKey]);
        const spritesheetAuraVisible = hasSpritesheetAura && (player.charBuffTimer > 0 || player.charBuffFadeTimer > 0);

        ctx.beginPath();
        ctx.ellipse(playerPx, playerPy + 4, 16, 7, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.38)";
        ctx.fill();

        const playerDrawX = playerPx - 44;
        const playerDrawY = playerPy - 81;
        const playerBody = spriteBodyAnchor(playerDrawX, playerDrawY, 88);
        const playerBodyCx = playerBody.x;
        const playerBodyCy = playerBody.y;

        const atlasP = buffAtlas();
        const buffOnP = player.charBuffTimer > 0 || player.charBuffFadeTimer > 0;
        const buffFxId = player.charBuffId || saint.id;
        const newBuffP = Boolean(atlasP && buffOnP && BAF.EFFECTS[buffFxId] != null);
        const envP = newBuffP ? BAF.envelope(player.charBuffElapsed, player.charBuffTimer, player.charBuffFadeTimer) : null;
        const statusP = atlasP ? playerStatusFx() : null;
        const buffOptsP = newBuffP ? { cx: playerPx, feetY: playerPy, size: 88, t: player.charBuffElapsed, alpha: envP.alpha, scale: envP.scale } : null;
        if (newBuffP) BAF.draw(ctx, atlasP, "back", buffFxId, buffOptsP);
        else if (spritesheetAuraVisible) {
          drawCosmoAuraPass("back", saint.id, playerBodyCx, playerBodyCy, 88, player.charBuffElapsed, player.charBuffTimer, player.charBuffFadeTimer);
        }
        if (statusP) BAF.draw(ctx, atlasP, "back", statusP.id, { cx: playerPx, feetY: playerPy, size: 80, t: envTime, alpha: statusP.alpha * 0.9 });
        const awakenAuraLevel = (window.AwakeningSystem && typeof window.AwakeningSystem.getAuraLevel === "function")
          ? window.AwakeningSystem.getAuraLevel(state) : 0;
        if (awakenAuraLevel > 0) {
          drawAwakeningAuraPass("back", awakenAuraLevel, playerBodyCx, playerBodyCy, 88, envTime);
        }
        drawGoldKnightTitleAura(playerBodyCx, playerBodyCy, 88);

        if (sheet) {
          let col = 0;
          let fdx = 0;
          let fdy = 0;
          if (SA) {
            const fr = SA.frameFor(player);
            col = fr.col;
            fdx = Math.round(fr.dx);
            fdy = Math.round(fr.dy);
          } else if (player.attackAnim > 0) col = 3;
          else if (player.moving) col = 1 + (Math.floor(player.walkTime) % 2);
          drawSpriteWithOutline(
            ctx,
            sheet,
            col * 96,
            player.facing * 96,
            96,
            96,
            playerDrawX + fdx,
            playerDrawY + fdy,
            88,
            88,
            `saint_${saint.id}`,
            player.hitFlash > 0 ? 0.7 : 1
          );
        }

        if (newBuffP) BAF.draw(ctx, atlasP, "front", buffFxId, buffOptsP);
        else if (spritesheetAuraVisible) {
          drawCosmoAuraPass("front", saint.id, playerBodyCx, playerBodyCy, 88, player.charBuffElapsed, player.charBuffTimer, player.charBuffFadeTimer);
        }
        if (statusP) BAF.draw(ctx, atlasP, "front", statusP.id, { cx: playerPx, feetY: playerPy, size: 80, t: envTime, alpha: statusP.alpha * 0.9 });
        if (awakenAuraLevel > 0) {
          drawAwakeningAuraPass("front", awakenAuraLevel, playerBodyCx, playerBodyCy, 88, envTime);
        }
        if (!spritesheetAuraVisible && auraDebugCrosshair && hasSpritesheetAura) {
          ctx.save();
          ctx.strokeStyle = "#ff2222";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(playerBodyCx - 6, playerBodyCy); ctx.lineTo(playerBodyCx + 6, playerBodyCy);
          ctx.moveTo(playerBodyCx, playerBodyCy - 6); ctx.lineTo(playerBodyCx, playerBodyCy + 6);
          ctx.stroke();
          ctx.restore();
        }

        const accountLabel = getInvokerLabel(state);
        drawStarRow(state.stars || 1, playerPx, playerPy - (accountLabel ? 126 : 111));
        if (accountLabel) {
          drawWorldLabel(accountLabel, playerPx, playerPy - 109, "#ffd54f", { fontSize: 9, weight: 800 });
        }
        const activeName = getActiveCharacterName(state);
        if (state.playerName !== activeName && window.CharacterManager && window.CharacterManager.getCharacterDef && window.CharacterManager.getCharacterDef(state.saintId)) {
          state.playerName = activeName;
        }
        drawWorldLabel(`${activeName} [${state.level}]`, playerPx, playerPy - 92, "#b9f6ca");
        const bw = 48;
        ctx.fillStyle = "rgba(0,0,0,0.85)";
        ctx.fillRect(playerPx - bw / 2, playerPy - 89, bw, 4);
        ctx.fillStyle = "#66bb6a";
        ctx.fillRect(playerPx - bw / 2 + 1, playerPy - 88, (bw - 2) * (player.hp / Math.max(1, player.maxHp)), 2);
      }
    }

    if (rift) rift.drawOverlay(ctx);

    // 4. Feixes Cósmicos, Projéteis & Efeitos & Partículas & Textos (sem shadowBlur por frame para manter FPS estável)
    for (const arc of beamArcs) {
      const alpha = Math.max(0, Math.min(1, arc.life / Math.max(0.01, arc.maxLife)));
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = arc.color;
      ctx.globalAlpha = alpha * 0.65;
      ctx.lineWidth = (arc.width || 6) * 2.1;
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.globalAlpha = alpha * 0.92;
      ctx.lineWidth = Math.max(1.5, (arc.width || 6) * 0.55);
      ctx.beginPath();
      ctx.moveTo(arc.x1, arc.y1);
      ctx.lineTo(arc.x2, arc.y2);
      ctx.stroke();
      ctx.restore();
    }

    for (const pr of projectiles) {
      const hasFlightArt = Boolean(pr.isSkill && pr.fxSheet && assets.fxSheets && assets.fxSheets[pr.fxSheet] && typeof pr.fxRow === "number");
      if (pr.isSkill && pr.prevX !== undefined && !hasFlightArt) {
        ctx.save();
        ctx.strokeStyle = pr.color || "#52c4ff";
        ctx.globalAlpha = 0.52;
        ctx.lineWidth = pr.aoeRadiusPx > 0 ? 7 : 5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(pr.x - Math.cos(pr.angle || 0) * 26, pr.y - Math.sin(pr.angle || 0) * 26);
        ctx.lineTo(pr.x, pr.y);
        ctx.stroke();
        ctx.restore();
      }
      const projSheet = (pr.fxSheet && assets.fxSheets && assets.fxSheets[pr.fxSheet]) || null;
      if (pr.isSkill && projSheet && typeof pr.fxRow === "number") {
        // Cycle flight frames 1..4 smoothly without flashing impact explosion mid-air
        const pFrame = 1 + (Math.floor((pr.animTime || 0) * 18) % 4);
        const psz = pr.aoeRadiusPx > 0 ? 96 : 84;
        ctx.save();
        ctx.translate(pr.x, pr.y);
        if (pr.rotateByAngle !== false && pr.angle) ctx.rotate(pr.angle);
        ctx.drawImage(projSheet, pFrame * 128, pr.fxRow * 128, 128, 128, -psz * 0.5, -psz * 0.5, psz, psz);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.isSkill ? 11 : 6, 0, Math.PI * 2);
        ctx.fillStyle = pr.color;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
    }

    for (const b of fxBursts) {
      const sheetImg = (b.sheet && assets.fxSheets && assets.fxSheets[b.sheet]) || (b.sheet === "seiya" ? assets.seiyaFx : null);
      const maxF = Math.max(1, b.maxFrames || 7);
      const prog = Math.min(1, (b.frame + b.timer / Math.max(0.01, b.frameDuration || 0.075)) / maxF);
      const fadeAlpha = prog > 0.78 ? Math.max(0.15, (1 - prog) / 0.22) : 1.0;

      if (b.shockwaveColor && b.shockwaveRadius > 0) {
        ctx.save();
        ctx.beginPath();
        const rCur = Math.max(10, b.shockwaveRadius * (0.35 + prog * 0.85));
        ctx.ellipse(b.x, b.y + 18, rCur, rCur * 0.44, 0, 0, Math.PI * 2);
        ctx.strokeStyle = b.shockwaveColor;
        ctx.globalAlpha = Math.max(0, (1 - prog) * 0.72);
        ctx.lineWidth = Math.max(1.5, 4 * (1 - prog));
        ctx.stroke();
        ctx.restore();
      }

      if (sheetImg) {
        const curScale = (b.scaleStart || 0.84) + ((b.scaleEnd || 1.12) - (b.scaleStart || 0.84)) * prog;
        const sz = (b.size || 128) * curScale;
        ctx.save();
        ctx.translate(b.x, b.y);
        if (b.angle) ctx.rotate(b.angle);
        ctx.globalAlpha = fadeAlpha;
        ctx.drawImage(sheetImg, b.frame * 128, b.row * 128, 128, 128, -sz * 0.5, -sz * 0.5, sz, sz);
        ctx.restore();
      } else {
        // Antes: assets.fx (fx_sheet.png), cuja linha 1 é uma MIRA (círculo + cruz)
        // e a 0 uma bolha azul — apareciam como riscos/cruzes no personagem no
        // meio do combo. Agora: brilho suave, sem linhas.
        const glow = softGlowSprite(b.row === 1 ? "gold" : "cosmo");
        if (glow) {
          const sz = (b.size || 80) * (0.55 + 0.6 * prog);
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 0.55 * (1 - prog);
          ctx.drawImage(glow, Math.round(b.x - sz * 0.5), Math.round(b.y - sz * 0.5), Math.round(sz), Math.round(sz));
          ctx.restore();
        }
      }
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particlePool[i];
      if (!p.active) continue;
      if (p.x < viewLeft - 10 || p.x > viewRight + 10 || p.y < viewTop - 10 || p.y > viewBottom + 10) continue;
      const lifeK = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = lifeK * 0.85;
      ctx.fillStyle = p.color;
      const sz = Math.max(1, Math.round(p.size * (0.6 + 0.6 * lifeK)));
      ctx.fillRect(Math.round(p.x - sz * 0.5), Math.round(p.y - sz * 0.5), sz, sz);
    }
    ctx.globalAlpha = 1;

    for (let i = 0; i < MAX_TEXTS; i++) {
      const ft = floatingTexts[i];
      if (!ft.active) continue;
      ctx.globalAlpha = Math.min(1, ft.life * 1.5);
      ctx.fillStyle = ft.color;
      ctx.font = `800 ${Math.round(14 * ft.scale)}px system-ui`;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    // 7. Camada Overlay (Copas, telhados, topos de muros/colunas/penhascos e marcos gigantes superiores acima de entidades)
    if (canopiesToDraw.length > 0) {
      const pTileX = Math.floor(player.x / TS);
      const pTileY = Math.floor(player.y / TS);
      ctx.save();
      for (let i = 0; i < canopiesToDraw.length; i++) {
        const cp = canopiesToDraw[i];
        const dw = cp.gridAligned ? TS : 78;
        const dh = cp.gridAligned ? TS : 82;
        const dx = cp.tx * TS + (TS - dw) * 0.5;
        const dy = (cp.ty + 1) * TS - dh;
        const playerBehind = (Math.abs(pTileX - cp.tx) <= 0 && pTileY === cp.ty);
        ctx.globalAlpha = playerBehind ? 0.72 : 0.96;
        drawAtlasTile(ctx, cp.cid, dx, dy, dw, dh);
      }
      ctx.restore();
    }
    for (const lm of currentMap.giantLandmarks || []) {
      if (lm.layer !== "overlay") continue;
      const img = assets.landmarks && assets.landmarks[lm.key];
      const dx = lm.tx * TS;
      const dy = lm.ty * TS;
      const dw = (lm.tilesW || 8) * TS;
      const dh = (lm.tilesH || 8) * TS;
      if (dx + dw < viewLeft - 96 || dx > viewRight + 96 || dy + dh < viewTop - 96 || dy > viewBottom + 96) continue;
      if (img) {
        drawLandmarkImage(img, lm, dx, dy, dw, dh);
      }
      if (lm.label) {
        drawWorldLabel(lm.label, dx + dw * 0.5, dy + 26, "#ffe082");
      }
    }

    // 6b. Chamas dos braseiros do remake (brilho pulsante leve)
    if (effTier !== "low" && currentMap.remake && Array.isArray(currentMap.remake.fx)) {
      ctx.save();
      for (const f of currentMap.remake.fx) {
        if (f.x < viewLeft - 64 || f.x > viewRight + 64 || f.y < viewTop - 64 || f.y > viewBottom + 64) continue;
        const p = 0.5 + 0.5 * Math.sin(envTime * 7.1 + f.x * 0.013 + f.y * 0.021);
        const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, 30 + p * 8);
        g.addColorStop(0, hexToRgba(f.color || "#FFB347", 0.34 + p * 0.16));
        g.addColorStop(1, hexToRgba(f.color || "#FFB347", 0));
        ctx.fillStyle = g;
        ctx.fillRect(f.x - 40, f.y - 40, 80, 80);
      }
      ctx.restore();
    }
    if (mapDebugOverlay) drawMapDebugOverlay(viewLeft, viewTop, viewRight, viewBottom, drawWorldLabel);

    // 6a. Animações leves no mundo (lava, runas/portais, braseiros) + Luzes pontuais rápidas (sem blend mode caro)
    if (effTier !== "low" && pulseTilesToDraw.length > 0) {
      ctx.save();
      const maxPulse = Math.min(pulseTilesToDraw.length, 16);
      for (let i = 0; i < maxPulse; i++) {
        const pt = pulseTilesToDraw[i];
        const cx = pt.tx * TS + TS * 0.5;
        const cy = pt.ty * TS + TS * 0.5;
        const p = 0.5 + 0.5 * Math.sin(envTime * (pt.kind === "fire" ? 6.5 : 3.0) + pt.tx * 0.7 + pt.ty * 1.1);
        if (pt.kind === "lava") {
          ctx.fillStyle = `rgba(255, 118, 28, ${(0.07 + p * 0.09).toFixed(3)})`;
          ctx.fillRect(pt.tx * TS + 6, pt.ty * TS + 6, TS - 12, TS - 12);
        } else if (pt.kind === "rune") {
          const isPurple = pt.gid === 103 || pt.gid === 112 || pt.gid === 344;
          const rad = 24 + p * 6;
          const spr = getGlowSprite(
            isPurple ? "rune_purple" : "rune_cyan",
            isPurple ? "rgba(186, 108, 255, 0.24)" : "rgba(104, 214, 255, 0.24)"
          );
          if (spr) ctx.drawImage(spr, cx - rad, cy - rad, rad * 2, rad * 2);
        } else if (pt.kind === "fire") {
          const isPurple = pt.gid === 113;
          const rad = 20 + p * 5;
          const spr = getGlowSprite(
            isPurple ? "fire_purple" : "fire_warm",
            isPurple ? "rgba(200, 120, 255, 0.22)" : "rgba(255, 178, 72, 0.22)"
          );
          if (spr) ctx.drawImage(spr, cx - rad, cy - 10 - rad, rad * 2, rad * 2);
        }
      }
      ctx.restore();
    }

    if (effTier !== "low" && currentMap.lights && currentMap.lights.length > 0) {
      ctx.save();
      ctx.globalAlpha = 0.18;
      let drawnLights = 0;
      for (let i = 0; i < currentMap.lights.length && drawnLights < 14; i++) {
        const l = currentMap.lights[i];
        if (l.x < viewLeft - l.radius || l.x > viewRight + l.radius || l.y < viewTop - l.radius || l.y > viewBottom + l.radius) continue;
        const flick = 1 + Math.sin(envTime * 6.0 + l.x * 0.13 + l.y * 0.07) * (l.flicker || 0.08);
        const rad = Math.max(28, l.radius * flick);
        const spr = getGlowSprite(`light_${l.color}`, l.color, l.color);
        if (spr) ctx.drawImage(spr, l.x - rad, l.y - rad, rad * 2, rad * 2);
        drawnLights++;
      }
      ctx.restore();
    }

    ctx.restore();

    // 6b. Camada Atmosférica Otimizada em Espaço de Tela (1 único drawImage pré-composto + partículas leves)
    const atmo = activeTheme && activeTheme.atmosphere ? activeTheme.atmosphere : null;
    const pal = activeTheme && activeTheme.palette ? activeTheme.palette : null;

    if (effTier !== "low" && atmo) {
      ctx.save();
      ctx.scale(effectiveDpr, effectiveDpr);

      // Partículas climáticas pré-alocadas (retângulos simples p/ 60 FPS estáveis)
      if (effTier === "high") {
        ctx.fillStyle = atmo.particleColor || "#EBF4FC";
        const maxWeatherDraw = Math.min(MAX_WEATHER, 28);
        for (let i = 0; i < maxWeatherDraw; i++) {
          const p = weatherPool[i];
          if (!p.active) continue;
          const px = Math.round(p.x % Math.max(1, vw));
          const py = Math.round(p.y % Math.max(1, vh));
          ctx.globalAlpha = p.alpha;
          const sz = Math.max(2, Math.round(p.size));
          ctx.fillRect(px, py, p.kind === "petals" ? sz + 1 : sz, sz);
        }
        ctx.globalAlpha = 1;
      }

      if (postProcessing && qualityMode !== "medium") {
      const atmoKey = `${currentMap ? currentMap.id : ""}|${Math.round(vw)}x${Math.round(vh)}`;
      if (screenAtmoCache.key !== atmoKey && typeof document !== "undefined") {
        screenAtmoCache.key = atmoKey;
        screenAtmoCache.overlayCanvas = null;
        const oc = document.createElement("canvas");
        oc.width = Math.max(1, Math.round(vw));
        oc.height = Math.max(1, Math.round(vh));
        const octx = oc.getContext("2d");
        let hasOverlay = false;

        if (atmo.sunlight && atmo.sunlight.enabled) {
          const sunGrad = octx.createRadialGradient(vw * 0.08, vh * 0.06, 20, vw * 0.14, vh * 0.12, Math.max(vw, vh) * 0.72);
          sunGrad.addColorStop(0, atmo.sunlight.color || "rgba(255, 240, 185, 0.20)");
          sunGrad.addColorStop(0.45, atmo.sunlight.midColor || "rgba(255, 224, 150, 0.07)");
          sunGrad.addColorStop(1, "rgba(0,0,0,0)");
          octx.fillStyle = sunGrad;
          octx.fillRect(0, 0, oc.width, oc.height);
          hasOverlay = true;
        }
        if (pal && pal.ambientTint && pal.ambientAlpha > 0) {
          octx.globalAlpha = pal.ambientAlpha;
          octx.fillStyle = pal.ambientTint;
          octx.fillRect(0, 0, oc.width, oc.height);
          octx.globalAlpha = 1;
          hasOverlay = true;
        }
        if (pal && pal.vignetteAlpha > 0) {
          octx.globalAlpha = pal.vignetteAlpha;
          const vig = octx.createRadialGradient(vw * 0.5, vh * 0.5, Math.min(vw, vh) * 0.34, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.72);
          vig.addColorStop(0, "rgba(0,0,0,0)");
          vig.addColorStop(1, pal.vignetteColor || "#07101E");
          octx.fillStyle = vig;
          octx.fillRect(0, 0, oc.width, oc.height);
          octx.globalAlpha = 1;
          hasOverlay = true;
        }
        if (hasOverlay) screenAtmoCache.overlayCanvas = oc;
      }

      if (screenAtmoCache.overlayCanvas) {
        ctx.drawImage(screenAtmoCache.overlayCanvas, 0, 0, vw, vh);
      }
      }

      ctx.restore();
    }

    // Ciclo visual discreto apenas nas áreas abertas; não afeta regras ou relógios.
    const cycle = mapThemesConfig && mapThemesConfig.global && mapThemesConfig.global.dayNightCycle;
    const outdoors = currentMap && ["sanctuary_athena", "death_forest", "twelve_houses"].includes(currentMap.id);
    if (postProcessing && qualityMode !== "medium" && effTier !== "low" && cycle && cycle.enabled && outdoors) {
      const phase = (envTime % Math.max(30, cycle.cycleSeconds || 240)) / Math.max(30, cycle.cycleSeconds || 240);
      let color = null, strength = 0;
      if (phase >= 0.45 && phase < 0.65) {
        color = "#e56c44"; strength = Math.sin((phase - 0.45) / 0.20 * Math.PI) * 0.11;
      } else if (phase >= 0.65) {
        color = "#152c64"; strength = Math.sin((phase - 0.65) / 0.35 * Math.PI) * 0.20;
      }
      if (strength > 0) {
        ctx.save(); ctx.scale(effectiveDpr, effectiveDpr);
        ctx.globalAlpha = strength; ctx.fillStyle = color; ctx.fillRect(0, 0, vw, vh);
        ctx.restore();
      }
    }
    if (regionFade > 0) {
      ctx.save(); ctx.globalAlpha = Math.min(1, regionFade / 0.35);
      ctx.fillStyle = "#080b18"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
    }

    if (minimapAccum >= 0.25) {
      minimapAccum = 0;
      renderMinimap();
    }
  }

  function renderMinimap() {
    if (!minimapCanvas || !minimapCtx || !currentMap) return;
    fitMinimapCanvas();
    const mw = minimapCanvas.width;
    const mh = minimapCanvas.height;

    minimapCtx.clearRect(0, 0, mw, mh);
    minimapCtx.fillStyle = "rgba(8, 13, 29, 0.35)";
    minimapCtx.fillRect(0, 0, mw, mh);

    let srcX = 0;
    let srcY = 0;
    let srcW = currentMap.width * minimapPxPerTile;
    let srcH = currentMap.height * minimapPxPerTile;

    if (minimapZoomLocal) {
      // Radar local centrado no jogador (mostra terreno detalhado ~26x20 tiles igual ao mapa real)
      const viewTilesW = 28;
      const viewTilesH = Math.round(viewTilesW * (mh / mw));
      srcW = Math.min(currentMap.width, viewTilesW) * minimapPxPerTile;
      srcH = Math.min(currentMap.height, viewTilesH) * minimapPxPerTile;
      const pBaseX = (player.x / TS) * minimapPxPerTile;
      const pBaseY = (player.y / TS) * minimapPxPerTile;
      srcX = Math.max(0, Math.min(currentMap.width * minimapPxPerTile - srcW, pBaseX - srcW * 0.5));
      srcY = Math.max(0, Math.min(currentMap.height * minimapPxPerTile - srcH, pBaseY - srcH * 0.5));
    }

    if (minimapBaseCanvas) {
      minimapCtx.imageSmoothingEnabled = true;
      if ("imageSmoothingQuality" in minimapCtx) minimapCtx.imageSmoothingQuality = "high";
      minimapCtx.drawImage(minimapBaseCanvas, srcX, srcY, srcW, srcH, 0, 0, mw, mh);
    }
    // Escala dos marcadores (canvas em resolução nativa = devicePixelRatio)
    const k = Math.max(1, mw / (parseFloat(minimapCanvas.style.width) || mw));

    const toMiniX = (tileX) => (((tileX * minimapPxPerTile) - srcX) / srcW) * mw;
    const toMiniY = (tileY) => (((tileY * minimapPxPerTile) - srcY) / srcH) * mh;

    // Moldura da área visível na tela
    if (lastViewRect && !minimapZoomLocal) {
      const vx = toMiniX(lastViewRect.x / TS), vy = toMiniY(lastViewRect.y / TS);
      const vw2 = toMiniX((lastViewRect.x + lastViewRect.w) / TS) - vx;
      const vh2 = toMiniY((lastViewRect.y + lastViewRect.h) / TS) - vy;
      minimapCtx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      minimapCtx.lineWidth = k;
      minimapCtx.strokeRect(Math.round(vx) + 0.5 * k, Math.round(vy) + 0.5 * k, Math.round(vw2) - k, Math.round(vh2) - k);
    }

    // Portais (ciano)
    for (const p of currentMap.portals || []) {
      const mx = toMiniX(p.x + 0.5);
      const my = toMiniY(p.y + 0.5);
      if (mx < -4 || mx > mw + 4 || my < -4 || my > mh + 4) continue;
      minimapCtx.fillStyle = "#8be9ff";
      minimapCtx.fillRect(mx - 2.5 * k, my - 2.5 * k, 5 * k, 5 * k);
    }
    // NPCs (dourado)
    for (const n of currentMap.npcs || []) {
      const mx = toMiniX(n.x / TS);
      const my = toMiniY(n.y / TS);
      if (mx < -4 || mx > mw + 4 || my < -4 || my > mh + 4) continue;
      minimapCtx.fillStyle = "#ffd54f";
      minimapCtx.beginPath();
      minimapCtx.arc(mx, my, 2.5 * k, 0, Math.PI * 2);
      minimapCtx.fill();
    }
    // Torre do Abismo (losango vermelho pulsando)
    const riftMark = rift ? rift.minimapMarker() : null;
    if (riftMark) {
      const mx = toMiniX(riftMark.x);
      const my = toMiniY(riftMark.y);
      const s = (4 + Math.sin(Date.now() * 0.008) * 1.5) * k;
      minimapCtx.fillStyle = riftMark.color;
      minimapCtx.strokeStyle = "#fff";
      minimapCtx.lineWidth = k;
      minimapCtx.beginPath();
      minimapCtx.moveTo(mx, my - s); minimapCtx.lineTo(mx + s, my); minimapCtx.lineTo(mx, my + s); minimapCtx.lineTo(mx - s, my);
      minimapCtx.closePath();
      minimapCtx.fill();
      minimapCtx.stroke();
    }
    // Monstros vivos (vermelho)
    for (const m of monsters) {
      if (m.state === "dead") continue;
      const mx = toMiniX(m.x / TS);
      const my = toMiniY(m.y / TS);
      if (mx < -3 || mx > mw + 3 || my < -3 || my > mh + 3) continue;
      minimapCtx.fillStyle = m.isBoss ? "#ff9800" : "#ff5252";
      minimapCtx.fillRect(mx - 1.5 * k, my - 1.5 * k, 3 * k, 3 * k);
    }
    // Jogador (branco com contorno escuro)
    const pmx = toMiniX(player.x / TS);
    const pmy = toMiniY(player.y / TS);
    minimapCtx.fillStyle = "#081028";
    minimapCtx.beginPath();
    minimapCtx.arc(pmx, pmy, 4 * k, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.fillStyle = "#ffffff";
    minimapCtx.beginPath();
    minimapCtx.arc(pmx, pmy, 2.6 * k, 0, Math.PI * 2);
    minimapCtx.fill();

    // Rota resumida das Casas: 12 marcos em ordem, o atual em dourado.
    const houseRoute = ["twelve_houses", "house_taurus", "house_gemini", "house_cancer", "house_leo", "house_virgo", "house_libra", "house_scorpio", "house_sagittarius", "house_capricorn", "house_aquarius", "house_pisces"];
    const houseIndex = houseRoute.indexOf(currentMap.id);
    if (houseIndex >= 0) {
      minimapCtx.fillStyle = "rgba(8, 13, 29, 0.85)";
      minimapCtx.fillRect(0, mh - 11 * k, mw, 11 * k);
      for (let i = 0; i < houseRoute.length; i++) {
        const x = Math.round(6 * k + i * (mw - 12 * k) / 11);
        minimapCtx.fillStyle = i === houseIndex ? "#ffe082" : (i < houseIndex ? "#c99736" : "#657183");
        minimapCtx.fillRect(x - 2 * k, mh - 7 * k, 5 * k, 5 * k);
      }
    }
  }

  function handleCanvasTap(clientX, clientY) {
    if (canvas && canvas.focus) canvas.focus();
    const rect = canvas.getBoundingClientRect();
    const info = window.ResponsiveAdapter.getInfo();
    const worldX = (clientX - rect.left - Math.floor(canvas.width * 0.5) / effectiveDpr) / camera.zoom + Math.round(camera.x);
    const worldY = (clientY - rect.top - Math.floor(canvas.height * 0.5) / effectiveDpr) / camera.zoom + Math.round(camera.y);

    // 1. Verifica clique em monstro para selecionar alvo (clicar de novo remove o alvo)
    for (const m of monsters) {
      if (m.state === "dead") continue;
      if (Math.hypot(worldX - m.x, worldY - (m.y - 38)) <= 52) {
        selectedMonsterId = selectedMonsterId === m.id ? null : m.id;
        if (selectedMonsterId) selectedPeerKey = null;
        if (!selectedMonsterId) combatChaseTarget = null;
        moveTarget = null;
        if (window.BattleListUI) window.BattleListUI.renderList();
        return;
      }
    }
    // Em instâncias PvP, clicar no jogador também permite selecioná-lo.
    if (window.WorldSync && window.WorldSync.isPvp && window.WorldSync.isPvp()) {
      for (const peer of peerPlayers) {
        if (Math.hypot(worldX - peer.x, worldY - (peer.y - 38)) <= 52) {
          selectedPeerKey = selectedPeerKey === peer.key ? null : peer.key;
          if (selectedPeerKey) selectedMonsterId = null;
          moveTarget = null;
          if (window.BattleListUI) window.BattleListUI.renderList();
          return;
        }
      }
    }
    // Torre do Abismo: tocar no portal (perto = desafiar; longe = andar até ele)
    const riftPortal = rift ? rift.minimapMarker() : null;
    if (riftPortal && Math.hypot(worldX - riftPortal.x * TS, worldY - (riftPortal.y * TS - 60)) <= 60) {
      if (!rift.tryInteract()) moveTarget = { x: riftPortal.x * TS, y: riftPortal.y * TS + 40 };
      return;
    }
    // 2. Verifica clique em NPC, Baú de Quest ou Placa próxima
    for (const n of currentMap.npcs || []) {
      if (Math.hypot(worldX - n.x, worldY - (n.y - 24)) <= 44) {
        if (Math.hypot(n.x - player.x, n.y - player.y) <= 130) {
          if (npcInteractCb) npcInteractCb(n);
        } else {
          moveTarget = { x: n.x, y: n.y + 32 };
        }
        return;
      }
    }
    for (const s of currentMap.signposts || []) {
      const sx = s.x * TS + 32, sy = s.y * TS + 32;
      if (Math.hypot(worldX - sx, worldY - (sy - 18)) <= 40) {
        if (Math.hypot(sx - player.x, sy - player.y) <= 115) {
          readSignpost(s);
        } else {
          moveTarget = { x: sx, y: sy + 48 };
        }
        return;
      }
    }
    // 3. Clique/toque no chão move o Cavaleiro até o ponto (também suporta teclado WASD/Setas)
    botMoveTarget = null;
    moveTarget = { x: worldX, y: worldY };
    if (window.BotManager) window.BotManager.notifyPlayerInput();
  }

  function setupInputs() {
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      keys.add(e.code);
      if (e.code === getMapDebugKey() || e.key === getMapDebugKey()) {
        e.preventDefault();
        mapDebugOverlay = !mapDebugOverlay;
        if (window.GameLog) window.GameLog(`Modo debug de mapa ${mapDebugOverlay ? "LIGADO" : "desligado"} (${getMapDebugKey()}).`, "info");
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        e.preventDefault();
      }
      const skillHotkey = window.SkillKeybinds && !e.altKey && !e.ctrlKey && !e.metaKey
        ? window.SkillKeybinds.resolve(e)
        : -1;
      if (e.code === "Space") performBasicAttack();
      else if (e.altKey && ["1", "2", "3", "4", "5"].includes(e.key) && window.CharacterManager) {
        e.preventDefault();
        const chars = window.CharacterManager.getAllCharacters();
        const target = chars[Number(e.key) - 1];
        if (target) switchActiveCharacter(target.id);
      } else if (!e.altKey && !e.ctrlKey && e.key.toLowerCase() === "v" && window.CharacterManager) {
        const unlocked = window.CharacterManager.getAllCharacters().filter((c) => window.CharacterManager.getCharacterState(state, c.id).unlocked);
        if (unlocked.length > 1) {
          const curIdx = unlocked.findIndex((c) => c.id === state.saintId);
          const next = unlocked[(curIdx + 1) % unlocked.length];
          if (next) switchActiveCharacter(next.id);
        }
      }
      else if (skillHotkey >= 0) {
        e.preventDefault();
        triggerSkill(skillHotkey);
      } else if (!window.SkillKeybinds) {
        // Fallback quando o módulo de atalhos editáveis não está carregado.
        if (e.key === "1") triggerSkill(0);
        else if (e.key === "2") triggerSkill(1);
        else if (e.key === "3") triggerSkill(2);
        else if (e.key === "4") triggerSkill(3);
        else if (e.key === "5") triggerSkill(4);
        else if (e.key === "6") triggerSkill(5);
        else if (e.key === "7") triggerSkill(6);
        else if (e.key === "8") triggerSkill(7);
        else if (e.key === "9") triggerSkill(8);
        else if (e.key === "0") triggerSkill(9);
        else if (e.key === "-" || e.code === "Minus") triggerSkill(10);
        else if (e.key === "=" || e.code === "Equal") triggerSkill(11);
      }
      else if (e.key.toLowerCase() === "h") useBestPotion("hp");
      else if (e.key.toLowerCase() === "j") useBestPotion("cosmo");
      else if (e.key.toLowerCase() === "g") triggerCharacterBuff();
      else if (e.key.toLowerCase() === "f") interactNearby();
      else if (e.code === "F9") {
        e.preventDefault();
        toggleCombatDebug();
      }
      else if (e.code === "Tab") {
        const drawer = document.getElementById("floating-drawer");
        if (drawer && !drawer.classList.contains("hidden")) return;
        e.preventDefault();
        selectedMonsterId = null;
        findBestTarget(360);
      }
    });

    window.addEventListener("keyup", (e) => keys.delete(e.code));
    window.addEventListener("blur", () => keys.clear());

    canvas.addEventListener("pointerdown", (e) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 1) {
        handleCanvasTap(e.clientX, e.clientY);
      } else if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        activePinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (activePinchDist > 0) {
          const ratio = d / activePinchDist;
          if (ratio > 1.2 || ratio < 0.8) {
            stepPixelZoom(ratio > 1 ? 1 : -1);
            activePinchDist = d;
          }
        }
      }
    });

    const rel = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) activePinchDist = 0;
    };
    canvas.addEventListener("pointerup", rel);
    canvas.addEventListener("pointercancel", rel);

    // Zoom pela rodinha: acumula o delta (mouse ou trackpad, que manda dezenas de
    // eventos pequenos por gesto) e aplica no máximo 1 passo a cada ~90 ms.
    let wheelAcc = 0;
    let wheelLastStep = 0;
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : (e.deltaMode === 2 ? 100 : 1);
      wheelAcc += e.deltaY * unit;
      const now = performance.now();
      if (Math.abs(wheelAcc) < 60 || now - wheelLastStep < 90) return;
      const dir = wheelAcc > 0 ? -1 : 1;
      wheelAcc = 0;
      wheelLastStep = now;
      stepPixelZoom(dir);
    }, { passive: false });
  }

  function stepPixelZoom(direction) {
    const current = Math.round(camera.zoom * effectiveDpr);
    const next = Math.max(1, Math.min(8, current + direction));
    if (next === current && pixelScale === next) return; // já no limite: nada muda
    pixelScale = next;
    resizeCanvas();
  }

  /**
   * Ajusta o canvas ao viewport/zoom. Atribuir canvas.width/height APAGA o canvas
   * (preto, contexto sem alpha) — por isso: (1) só atribui quando o tamanho muda de
   * verdade e (2) redesenha na mesma hora, antes de o navegador pintar a tela.
   * Sem isso, cada passo da rodinha (ou Ctrl+rodinha / redimensionar) piscava preto.
   */
  function resizeCanvas() {
    if (!canvas) return;
    const info = window.ResponsiveAdapter.getInfo();
    const rawDpr = window.devicePixelRatio || 1;
    const size = window.PixelScale.layout(info.viewportWidth, info.viewportHeight, rawDpr, pixelScale);
    effectiveDpr = size.dpr;
    camera.zoom = size.zoom;
    const sizeChanged = canvas.width !== size.canvasWidth || canvas.height !== size.canvasHeight;
    if (sizeChanged) {
      canvas.width = size.canvasWidth;
      canvas.height = size.canvasHeight;
    }
    const css = (el, prop, val) => { if (el.style[prop] !== val) el.style[prop] = val; };
    css(canvas, "width", size.cssWidth + "px");
    css(canvas, "height", size.cssHeight + "px");
    css(canvas, "marginLeft", (Math.floor((Math.floor(info.viewportWidth * effectiveDpr) - size.canvasWidth) / 2) / effectiveDpr) + "px");
    css(canvas, "marginTop", (Math.floor((Math.floor(info.viewportHeight * effectiveDpr) - size.canvasHeight) / 2) / effectiveDpr) + "px");
    ctx.imageSmoothingEnabled = false;
    // Redesenha já (mesmo com tamanho igual o zoom pode ter mudado): o quadro novo
    // substitui o canvas apagado antes da próxima pintura do navegador.
    if (currentMap && state) {
      try { render(); } catch (err) { console.error("[resizeCanvas] render imediato falhou:", err); }
    }
  }

  function init(canvasEl, miniEl, initialState, loadedAssets, callbacks) {
    canvas = canvasEl;
    ctx = canvas.getContext("2d", { alpha: false });
    minimapCanvas = miniEl;
    minimapCtx = miniEl ? miniEl.getContext("2d") : null;
    state = initialState;

    assets.saints = loadedAssets.saints;
    assets.enemies = loadedAssets.enemies;
    assets.monsterSheets = loadedAssets.monsterSheets || {};
    assets.npcs = loadedAssets.npcs;
    assets.npcSheets = loadedAssets.npcSheets || {};
    assets.fx = loadedAssets.fx;
    assets.auras = loadedAssets.auras || {};
    assets.buffAuras = loadedAssets.buffAuras || null;
    assets.seiyaFx = loadedAssets.seiyaFx || null;
    assets.iconFxSheets = loadedAssets.iconFxSheets || {};
    assets.fxSheets = Object.assign(
      { seiya: loadedAssets.seiyaFx || null, dragon: loadedAssets.dragonFx || null },
      loadedAssets.fxSheets || {}
    );
    assets.items = loadedAssets.items;
    assets.armorSets = loadedAssets.armorSets || null;
    assets.craftMaterials = loadedAssets.craftMaterials || null;
    assets.characterFragments = loadedAssets.characterFragments || null;
    assets.tiles = loadedAssets.tiles;
    assets.biomeTiles = loadedAssets.biomeTiles || null;
    assets.terrainTiles = loadedAssets.terrainTiles || null;
    assets.propTiles = loadedAssets.propTiles || null;
    assets.landmarks = loadedAssets.landmarks || {};

    canvas.tabIndex = 0;
    canvas.style.outline = "none";

    uiSyncCb = callbacks.onSync;
    promptCb = callbacks.onPrompt;
    rift = window.RiftRuntime ? window.RiftRuntime.create({
      TS,
      getState: () => state,
      getPlayer: () => player,
      getMap: () => currentMap,
      getMonsters: () => monsters,
      canOccupy,
      isInSafeZone,
      spawnFloatingText,
      emitParticles,
      spawnFxBurst,
      triggerCameraShake,
      hurtPlayerPct,
      drawWorldLabel: (...a) => { if (riftLabelFn) riftLabelFn(...a); },
      uiSync: () => { if (uiSyncCb) uiSyncCb(); }
    }) : null;
    relicFx = window.RelicEffects ? window.RelicEffects.create({
      getState: () => state,
      getPlayer: () => player,
      getStats: () => getComputedStats(),
      spawnFloatingText,
      emitParticles,
      healMult: () => (rift ? rift.healMult() : 1)
    }) : null;
    npcInteractCb = callbacks.onNpcInteract;

    player.x = state.posX || 19 * TS + 32;
    player.y = state.posY || 20 * TS + 32;

    const st = getComputedStats();
    player.maxHp = st.maxHp;
    player.hp = st.maxHp;
    player.maxCosmo = st.maxCosmo;
    player.cosmo = st.maxCosmo;

    let startRegion = state.regionId || "sanctuary_athena";
    const startReq = getRegionReqLevel(startRegion);
    if (getAccessLevel() < startReq) {
      const unlocked = (C.WORLD_REGIONS || []).filter((r) => r.playable && getAccessLevel() >= (r.reqLevel || 1));
      const fallbackReg = unlocked.length > 0 ? unlocked[unlocked.length - 1].id : "sanctuary_athena";
      const fbMap = window.WorldMaps && window.WorldMaps.getMap ? window.WorldMaps.getMap(fallbackReg) : null;
      const fbSpawn = fbMap && fbMap.defaultSpawn ? fbMap.defaultSpawn : { x: 19, y: 20 };
      if (window.GameLog) {
        window.GameLog(`🔒 Região anterior exigia Nv.${startReq}. Reposicionado em ${fbMap ? fbMap.name : fallbackReg}.`, "warn");
      }
      loadRegion(fallbackReg, fbSpawn.x, fbSpawn.y, { forceBypass: true, isBoot: true });
    } else {
      loadRegion(startRegion, undefined, undefined, { preservePos: true, isBoot: true });
    }
    setupInputs();
    resizeCanvas();
    window.ResponsiveAdapter.onChange(resizeCanvas);
  }

  /* ---------------- Masmorras (r8) ---------------- */
  let dungeonRun = null; // { id, dungeonId, name, remaining, total }
  // Ritmo de Caça: sequência de abates (kill handler atualiza)
  let killStreakCount = 0;
  let killStreakLastAt = 0;

  /** Entra na masmorra: run no servidor → teleporta com as ondas do plano. */
  async function enterDungeon(dungeonId) {
    const NS = window.NetworkSync;
    const DS = window.DungeonSystem;
    if (!NS || !DS || typeof NS.dungeonStartRemote !== "function") {
      if (window.GameLog) window.GameLog("Masmorras indisponíveis (offline).", "warn");
      return { ok: false };
    }
    if (dungeonRun) {
      if (window.GameLog) window.GameLog("Você já está numa masmorra — conclua ou abandone.", "warn");
      return { ok: false };
    }
    const res = await NS.dungeonStartRemote(dungeonId);
    if (!res || !res.ok || !res.run) {
      const err = (res && res.error) || "falha ao iniciar";
      if (window.GameLog) window.GameLog(`Masmorra: ${err}`, "warn");
      spawnFloatingText(player.x, player.y - 60, `⚔️ ${err}`, "#ff8a80", 1.0);
      return { ok: false, error: err };
    }
    const run = res.run;
    const def = DS.get(run.dungeonId);
    const host = window.WorldMaps && window.WorldMaps.MAPS && window.WorldMaps.MAPS[run.region];
    const templates = (host && host.spawners) || [];
    const spawners = DS.expandSpawners(def, run.plan, templates);
    dungeonRun = { id: run.id, dungeonId: run.dungeonId, name: run.name, remaining: run.plan.total, total: run.plan.total };
    loadRegion(run.region,
      def && def.entrySpawn ? def.entrySpawn.x : undefined,
      def && def.entrySpawn ? def.entrySpawn.y : undefined,
      { forceBypass: true, dungeonSpawners: spawners });
    if (window.GameLog) window.GameLog(`⚔️ ${run.name}: elimine ${run.plan.total} inimigos!`, "info");
    spawnFloatingText(player.x, player.y - 70, `⚔️ ${run.name}`, "#ffd54f", 1.2);
    return { ok: true };
  }

  /** Conclui (ou abandona) a run no servidor e volta ao Santuário. */
  async function finishDungeon() {
    const run = dungeonRun;
    if (!run) return { ok: false };
    dungeonRun = null;
    const NS = window.NetworkSync;
    const res = NS && typeof NS.dungeonFinishRemote === "function"
      ? await NS.dungeonFinishRemote(run.id).catch(() => null)
      : null;
    if (res && res.ok && res.cleared && res.reward) {
      const r = res.reward;
      if (window.GameLog) window.GameLog(`🏆 ${run.name} concluída! Bônus creditado: ${r.xp} XP • ${r.gold} 💰`, "info");
    } else if (window.GameLog) {
      window.GameLog(`⚔️ ${run.name} abandonada.`, "warn");
    }
    loadRegion("sanctuary_athena", 19, 20, { manualTeleport: true, forceBypass: true });
    return { ok: true, res };
  }
  const getDungeonRun = () => dungeonRun;

  return {
    enterDungeon,
    finishDungeon,
    getDungeonRun,
    init,
    update,
    render,
    resizeCanvas,
    getMapKillProgress: () => {
      const id = currentMap ? currentMap.id : state?.regionId;
      const count = (state && state.mapKillCounts && id) ? (Number(state.mapKillCounts[id]) || 0) : 0;
      const bossAlive = monsters.some((x) => x.isMap500Boss && x.state !== "dead");
      return { regionId: id, count, goal: 500, bossAlive };
    },
    spawnMap500Boss,
    loadRegion,
    performBasicAttack,
    getBasicAttackIntervalSec,
    getAttackSpeedRuntimeMult: () => getBuffRuntime().atkSpeedMult,
    triggerSkill,
    interactNearby,
    useConsumable,
    useBestPotion,
    triggerCharacterBuff,
    getCharacterBuffStatus,
    equipItemById,
    retreatToSanctuary,
    pickupDrop,
    sellItemsByFilter,
    sellStack,
    setAutoSellRule,
    getAutoSellRule,
    getAutoSellRules,
    resolveStackPrice,
    selectMonster: (id) => {
      selectedMonsterId = id;
      if (id) selectedPeerKey = null;
      if (!id) combatChaseTarget = null;
      if (window.BattleListUI) window.BattleListUI.renderList();
    },
    cycleNextTarget: (maxRange = 460) => {
      selectedMonsterId = null;
      const found = findBestTarget(maxRange);
      if (window.BattleListUI) window.BattleListUI.renderList();
      return found;
    },
    walkOrInteractNpc: (npc) => {
      if (!npc) return;
      if (Math.hypot(npc.x - player.x, npc.y - player.y) <= 130) {
        if (npcInteractCb) npcInteractCb(npc);
      } else {
        moveTarget = { x: npc.x, y: npc.y + 32 };
      }
    },
    setBotMoveTarget: (x, y) => { if (!moveTarget) botMoveTarget = { x, y }; },
    clearBotMoveTarget: () => { botMoveTarget = null; },
    unstuckStep: () => {
      if (!currentMap) return false;
      const ptx = Math.floor(player.x / TS);
      const pty = Math.floor(player.y / TS);
      const dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];
      let bestTile = null;
      let bestScore = -1;
      for (const [dx, dy] of dirs) {
        const nx = ptx + dx;
        const ny = pty + dy;
        const px = nx * TS + 32;
        const py = ny * TS + 32;
        if (!canOccupy(px, py, player.radius)) continue;
        let openScore = 0;
        for (const [ox, oy] of dirs) {
          if (nx + ox >= 0 && ny + oy >= 0 && nx + ox < currentMap.width && ny + oy < currentMap.height && currentMap.collision[ny + oy][nx + ox] === 0) {
            openScore++;
          }
        }
        const jitter = Math.random() * 0.6;
        if (openScore + jitter > bestScore) {
          bestScore = openScore + jitter;
          bestTile = { px, py };
        }
      }
      if (bestTile) {
        player.x = bestTile.px;
        player.y = bestTile.py;
        botMoveTarget = null;
        return true;
      }
      ensureFreePosition();
      return true;
    },
    getGameState: () => state, // depuração / testes no navegador
    hasMonsterSheet: (key) => Boolean(assets && assets.monsterSheets && assets.monsterSheets[key]),
    getComboState: () => {
      const skills = getActiveSkills();
      const unlockedCount = skills.filter((s) => s && s.unlocked).length;
      const nextSlot = skills.length > 0 ? ((skillComboLastSlot + 1) % Math.max(1, unlockedCount)) : 0;
      return {
        count: skillComboCount,
        maxCount: 12,
        timer: skillComboTimer,
        maxTimer: 4.5,
        lastSlot: skillComboLastSlot,
        nextSlot,
        chainMult: 1 + Math.max(0, skillComboCount - 1) * 0.055,
        unlockedCount
      };
    },
    findBestTarget,
    selectPeer: (key) => {
      const peer = key && peerPlayers.find((p) => p.key === key);
      selectedPeerKey = peer && selectedPeerKey !== key ? key : null;
      if (selectedPeerKey) selectedMonsterId = null;
      if (window.BattleListUI) window.BattleListUI.renderList();
    },
    getSelectedPeerKey: () => selectedPeerKey,
    onPeerFxEvents: (events) => {
      if (!Array.isArray(events)) return;
      for (const ev of events) {
        if (!ev || !ev.id || seenPeerFxIds.has(ev.id)) continue;
        seenPeerFxIds.add(ev.id);
        if (seenPeerFxIds.size > 120) seenPeerFxIds.delete(seenPeerFxIds.values().next().value);
        const peerHasArt = Boolean(ev.fxSheet && assets.fxSheets && assets.fxSheets[ev.fxSheet]);
        if (!peerHasArt) spawnBeamArc(ev.x, ev.y - 24, ev.tx, ev.ty - 24, ev.color || "#52c4ff", 4, 0.22);
        if (assets.fxSheets && assets.fxSheets[ev.fxSheet || "fx"]) {
          spawnFxBurst(ev.tx, ev.ty - 22, ev.fxRow || 0, ev.fxSheet || "fx", 124, {
            startFrame: 0, maxFrames: 7, frameDuration: 0.06, shockwaveColor: ev.color || "#52c4ff", shockwaveRadius: 48
          });
        }
      }
    },
    onPeerIncomingHits: (hits) => {
      if (!Array.isArray(hits) || !state) return;
      for (const h of hits) {
        const dmg = Math.max(1, Math.round(Number(h.damage) || 1));
        player.hp = Math.max(0, player.hp - dmg);
        player.hitFlash = 0.18;
        if (window.WorldSync && window.WorldSync.markPvpCombat) window.WorldSync.markPvpCombat(10000);
        spawnFloatingText(player.x, player.y - 44, `⚔️ -${dmg}`, "#ff5252", 1.05);
        if (window.GameLog) window.GameLog(`⚔️ ${h.fromName || "Jogador"} causou ${dmg} de dano PvP em você!`, "warn");
        if (player.hp <= 0) {
          applyDeathPenalty(true, h.fromName || "Jogador");
          break;
        }
      }
      if (uiSyncCb) uiSyncCb();
    },
    getMonsters: () => monsters,
    getPeerPlayers: () => peerPlayers,
    observeServerTime: (t) => serverClock.observe(t),
    getGroundDrops: () => groundDrops,
    adjustZoom: (f) => { if (f !== 1) stepPixelZoom(f > 1 ? 1 : -1); },
    toggleMinimapZoom: () => { minimapZoomLocal = !minimapZoomLocal; },
    setJoystick: (active, dx, dy) => { joystick.active = active; joystick.dx = dx; joystick.dy = dy; },
    setPeerPlayers: (list) => {
      const now = Date.now();
      const incoming = Array.isArray(list) ? list : [];
      const seen = new Set();
      const next = [];
      // A lista de presença do servidor inclui o próprio jogador; sem este filtro
      // ele aparecia como um "clone" seguindo o personagem (WorldSync offline).
      const selfName = String((state && state.playerName) || "").trim().toLowerCase();
      const selfAccounts = new Set();
      try {
        const auth = window.NetworkSync && window.NetworkSync.getAuthState ? window.NetworkSync.getAuthState() : null;
        if (auth && auth.username) selfAccounts.add(String(auth.username).toLowerCase());
        const ws = window.WorldSync && window.WorldSync.getStatus ? window.WorldSync.getStatus() : null;
        if (ws && ws.account) selfAccounts.add(String(ws.account).toLowerCase());
      } catch (_) {}
      if (state && state.accountName) selfAccounts.add(String(state.accountName).toLowerCase());
      if (!selfAccounts.size) selfAccounts.add("convidado");
      for (const raw of incoming) {
        if (!raw) continue;
        const name = String(raw.name || "").trim();
        if (!name || name.includes("(Você)")) continue;
        const account = String(raw.account || "").trim();
        if (raw.isSelf || (selfName && name.toLowerCase() === selfName && selfAccounts.has(account.toLowerCase()))) continue;
        const key = String(raw.key || `${account}|${name}`).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const prev = peerPlayers.find((p) => p.key === key);
        const idx = next.length;
        const hasX = Number.isFinite(Number(raw.x));
        const hasY = Number.isFinite(Number(raw.y));
        const fallbackX = (16 + (idx * 3) % 9) * TS + 32;
        const fallbackY = (16 + (idx * 2) % 7) * TS + 32;
        const tx = hasX ? Number(raw.x) : (prev ? prev.tx : fallbackX);
        const ty = hasY ? Number(raw.y) : (prev ? prev.ty : fallbackY);

        // Trilha de interpolação: posição com o horário do servidor.
        let track = peerTracks.get(key);
        if (!track) {
          track = SA ? SA.createTrack(prev ? prev.x : tx, prev ? prev.y : ty) : null;
          if (track) peerTracks.set(key, track);
        }
        const stamp = Number(raw.updatedAt);
        if (SA && track && Number.isFinite(stamp) && stamp > 0) {
          SA.pushSnapshot(track, stamp, tx, ty, raw.moving, serverClock.now(), raw.dir);
        }
        // Golpe novo (contador mudou): toca uma vez, no mesmo atraso da posição.
        const atkSeq = Number(raw.atkSeq) || 0;
        let pendingAtk = prev ? prev.pendingAtk || null : null;
        if (prev && atkSeq !== (prev.atkSeq || 0)) {
          pendingAtk = {
            t: Number.isFinite(stamp) && stamp > 0 ? stamp : serverClock.now(),
            dur: Math.max(0.08, Math.min(0.6, (Number(raw.atkDur) || 280) / 1000)),
            dir: Number(raw.dir) || 0
          };
        }

        next.push({
          key,
          name,
          account,
          saintId: raw.saintId || "pegasus",
          level: Number(raw.level) || 1,
          stars: Number(raw.stars) || 1,
          regionId: raw.mapId || raw.regionId || "sanctuary_athena",
          channel: Number(raw.channel) || 0,
          channelType: raw.channelType || "pve",
          dir: Number(raw.dir) || 0,
          hp: Number(raw.hp) || 0,
          maxHp: Number(raw.maxHp) || 1,
          moving: Boolean(raw.moving),
          charBuffActive: Boolean(raw.charBuffActive),
          charBuffRemaining: Number(raw.charBuffRemaining || 30),
          // Posição real vinda do servidor + interpolação suave entre pacotes.
          x: prev ? prev.x : tx,
          y: prev ? prev.y : ty,
          tx,
          ty,
          facing: prev && prev.facing != null ? prev.facing : (Number(raw.dir) || 0),
          walkTime: prev ? prev.walkTime || 0 : 0,
          attackAnim: prev ? prev.attackAnim || 0 : 0,
          attackAnimDur: prev ? prev.attackAnimDur || 0.28 : 0.28,
          atkSeq,
          pendingAtk,
          updatedAt: now
        });
      }
      for (const k of Array.from(peerTracks.keys())) {
        if (!seen.has(k)) peerTracks.delete(k);
      }
      peerPlayers = next;
    },
    fastForward: (totalSeconds) => {
      if (!currentMap || !state) return null;
      const clampSec = Math.max(0, Math.min(1800, Number(totalSeconds || 0)));
      if (clampSec <= 0.05) return null;
      const step = 0.1;
      let rem = clampSec;
      let guard = 0;
      fastForwardActive = true;
      const ffStart = Date.now() - clampSec * 1000;
      try {
        while (rem > 0.001 && guard < 20000) {
          const dt = Math.min(step, rem);
          fastForwardClockMs = ffStart + (clampSec - rem + dt) * 1000;
          update(dt);
          rem -= dt;
          guard += 1;
        }
      } finally {
        fastForwardActive = false;
        fastForwardClockMs = 0;
      }
      state.posX = Math.round(player.x);
      state.posY = Math.round(player.y);
      return { elapsedSeconds: clampSec, steps: guard };
    },
    setAuraDebug: (flag) => { auraDebugCrosshair = Boolean(flag); },
    getAuraDebug: () => auraDebugCrosshair,
    setQualityMode: (m) => { qualityMode = m; },
    setPostProcessing: (enabled) => { postProcessing = Boolean(enabled); },
    setZonesConfig,
    getZonesConfig: () => zonesConfig,
    setMapThemes,
    setAmbientAudioEnabled,
    getComputedStats,
    getActiveSkills,
    getFxSheet: (name) => (assets.fxSheets && assets.fxSheets[name]) || null,
    getIconFxSheet: (name) => (assets.iconFxSheets && assets.iconFxSheets[name]) || null,
    getState: () => state,
    getInstanceBonuses,
    switchActiveCharacter,
    isInCombat,
    getLastCombatAt: () => lastCombatAt,
    spawnFloatingText,
    emitParticles,
    applyXpGain,
    getPlayerRuntime: () => player,
    getCurrentMap: () => currentMap,
    renderMapOverview,
    isPlayerInSafeZone: () => isInSafeZone(player.x, player.y),
    getSkillCooldowns: () => (window.SkillSystem ? window.SkillSystem.getCooldowns() : skillCooldowns),
    getSkillCasts: () => skillCasts.slice(),
    getSkillCastState: (idx) => (skillCasts[idx] ? { phase: skillCasts[idx].phase, timer: skillCasts[idx].timer, isHeavy: skillCasts[idx].isHeavy } : null),
    getSkillTimeline: () => skillTimeline.slice(),
    dumpSkillTimeline: () => {
      if (!skillTimeline.length) { if (window.GameLog) window.GameLog("[DEBUG TEMPO] Linha do tempo vazia (ative o Debug de Combate F9 primeiro)", "info"); return []; }
      const lines = skillTimeline.map((e) => `[${e.t.toFixed(2)}s] slot${e.idx} ${e.phase}${e.type ? " (" + e.type + ")" : ""}`);
      if (window.GameLog) window.GameLog("[DEBUG TEMPO] Linhas: " + lines.join(" | "), "info");
      return skillTimeline.slice();
    },
    isHeavyCastActive: () => isHeavyCastActive(),
    getPotionCooldowns: () => ({ hp: hpPotionCd, cosmo: cosmoPotionCd }),
    getRegionReqLevel,
    getAccessLevel,
    getRift: () => rift,
    getSelectedMonster: () => monsters.find((m) => m.id === selectedMonsterId && m.state !== "dead") || null,
    toggleCombatDebug,
    isCombatDebugEnabled: () => combatDebug,
    toggleGridDebug: () => {
      showGridDebug = !showGridDebug;
      clearMapChunks();
      return showGridDebug;
    },
    isGridDebugEnabled: () => showGridDebug,
    toggleMapDebug: (on) => { mapDebugOverlay = typeof on === "boolean" ? on : !mapDebugOverlay; return mapDebugOverlay; },
    isMapDebugEnabled: () => mapDebugOverlay,
    setMapDebugKey: (code) => { try { localStorage.setItem("ss_map_debug_key", String(code || "F9")); } catch (_) {} return getMapDebugKey(); },
    isNearNpc: (actionType) => {
      if (!currentMap || !currentMap.npcs) return false;
      return currentMap.npcs.some((n) => n.action === actionType && Math.hypot(n.x - player.x, n.y - player.y) <= 135);
    },
    onCraftCompleted: (craftedResult) => {
      const q = C.QUESTS.find((item) => item.id === state.quests.activeId);
      const craftTarget = q ? ((state.quests.scaledTarget && state.quests.activeId === q.id)
        ? Math.max(1, Number(state.quests.scaledTarget) || q.targetCount)
        : q.targetCount) : 0;
      if (q && q.targetType === "craft" && state.quests.progress < craftTarget) {
        state.quests.progress = Math.min(craftTarget, state.quests.progress + (craftedResult?.items?.length || 1));
        if (state.quests.progress >= craftTarget) {
          spawnFloatingText(player.x, player.y - 68, "MISSÃO CONCLUÍDA!", "#ffd54f", 1.15);
        }
      }
      emitParticles(player.x, player.y - 22, craftedResult?.hasHighlight ? "#ffd54f" : "#8be9ff", craftedResult?.hasHighlight ? 34 : 18);
      if (craftedResult?.hasHighlight) {
        spawnFxBurst(player.x, player.y - 20, 1);
      }
      const st = getComputedStats();
      player.maxHp = st.maxHp;
      player.maxCosmo = st.maxCosmo;
    }
  };
})();
