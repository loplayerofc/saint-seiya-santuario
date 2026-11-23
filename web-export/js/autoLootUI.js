window.AutoLootUI = (function () {
  const STORAGE_KEY = "ss_autoloot_prefs_v1";
  let state = null;
  let rootEl = null;
  let isOpen = false;
  let dragState = null;
  let searchText = "";
  let filterCategory = "all";
  let filterRegion = "all";
  let catalogCache = null;

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  }

  function ensurePrefs(gameState) {
    const target = gameState || state;
    if (!target) return { enabled: true, mode: "filter", selectedItems: {}, collectedCount: 0, filteredCount: 0 };
    if (!target.autoLootPrefs) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) target.autoLootPrefs = JSON.parse(raw);
      } catch (_) {}
    }
    if (!target.autoLootPrefs || typeof target.autoLootPrefs !== "object") {
      target.autoLootPrefs = {
        enabled: true,
        mode: "filter", // "filter" (coleta tudo exceto desmarcados) | "whitelist" (só itens marcados)
        selectedItems: {},
        disabledItems: {},
        collectedCount: 0,
        filteredCount: 0
      };
    }
    if (!target.autoLootPrefs.selectedItems) target.autoLootPrefs.selectedItems = {};
    if (!target.autoLootPrefs.disabledItems) target.autoLootPrefs.disabledItems = {};
    return target.autoLootPrefs;
  }

  function savePrefs() {
    const prefs = ensurePrefs();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch (_) {}
    if (state && window.NetworkSync && window.NetworkSync.saveLocal) {
      window.NetworkSync.saveLocal(state);
    }
  }

  function getItemKey(dropObj) {
    if (!dropObj) return "";
    if (dropObj.materialId) return `mat:${dropObj.materialId}`;
    if (dropObj.fragmentId) return `frag:${dropObj.fragmentId}`;
    if (dropObj.consumableId || dropObj.itemId) return `cons:${dropObj.consumableId || dropObj.itemId}`;
    if (dropObj.name) return `name:${String(dropObj.name).toLowerCase()}`;
    return "";
  }

  function shouldCollectDrop(dropObj, gameState = null, botCfg = null) {
    const st = gameState || state;
    const prefs = ensurePrefs(st);
    const key = getItemKey(dropObj);

    if (prefs.enabled) {
      if (prefs.mode === "whitelist") {
        if (!key || !prefs.selectedItems[key]) {
          prefs.filteredCount = (prefs.filteredCount || 0) + 1;
          return false;
        }
      } else {
        if (key && prefs.disabledItems[key]) {
          prefs.filteredCount = (prefs.filteredCount || 0) + 1;
          return false;
        }
      }
    }

    if (botCfg && botCfg.loot && botCfg.loot.autoLoot && window.BotLootManager && window.BotLootManager.shouldPickDrop) {
      if (!window.BotLootManager.shouldPickDrop(dropObj, botCfg)) {
        prefs.filteredCount = (prefs.filteredCount || 0) + 1;
        return false;
      }
    }

    prefs.collectedCount = (prefs.collectedCount || 0) + 1;
    return true;
  }

  function mapBandToRegionIds(bandKey) {
    const m = String(bandKey || "");
    if (m.includes("map1")) return ["sanctuary_athena"];
    if (m.includes("map2")) return ["death_forest"];
    if (m.includes("map3")) return ["asgard"];
    if (m.includes("map4")) return ["queen_island"];
    if (m.includes("map5")) return ["secret_cavern"];
    if (m.includes("map6")) return ["twelve_houses"];
    if (m.includes("map7")) return ["elysium"];
    return [];
  }

  function regionLabel(rid) {
    const C = window.SSConfig || {};
    const reg = (C.WORLD_REGIONS || []).find((r) => r.id === rid);
    return reg ? reg.name : rid;
  }

  function buildCatalog() {
    if (catalogCache) return catalogCache;
    const byKey = new Map();
    const PS = window.ProgressionSystem;
    const CM = window.CraftManager;
    const FS = window.FragmentSystem;
    const progCfg = PS && PS.getConfig ? PS.getConfig() : {};
    const dropsCfg = progCfg.dropsCfg || {};
    const mobCfg = progCfg.monstersCfg || {};
    const allMobs = Array.isArray(mobCfg.monsters) ? mobCfg.monsters : [];

    // 1. Consumíveis e tabelas de drops do servidor
    const tables = dropsCfg.tables || {};
    for (const [tableKey, rows] of Object.entries(tables)) {
      if (!Array.isArray(rows)) continue;
      const regs = mapBandToRegionIds(tableKey);
      const isBossTbl = tableKey.startsWith("boss_");
      const isMiniTbl = tableKey.startsWith("miniboss_");
      const mobNames = allMobs
        .filter((m) => regs.includes(m.regionId) && ((isBossTbl && m.isBoss) || (isMiniTbl && m.isMiniBoss) || (!isBossTbl && !isMiniTbl && !m.isBoss && !m.isMiniBoss)))
        .slice(0, 4)
        .map((m) => m.name);

      for (const r of rows) {
        const key = getItemKey({ kind: r.kind, itemId: r.itemId, name: r.name });
        if (!key) continue;
        let entry = byKey.get(key);
        if (!entry) {
          entry = {
            key,
            id: r.itemId,
            name: r.name,
            kind: r.kind || "consumable",
            rarity: r.rarity || "uncommon",
            maxChance: 0,
            regions: new Set(),
            mobs: new Set(),
            bandLabel: "Consumível"
          };
          byKey.set(key, entry);
        }
        entry.maxChance = Math.max(entry.maxChance, Number(r.chance || 0));
        regs.forEach((rg) => entry.regions.add(rg));
        mobNames.forEach((mn) => entry.mobs.add(mn));
      }
    }

    // 2. Materiais de Forja (CraftManager)
    const craftCfg = CM && CM.getConfig ? CM.getConfig() : {};
    const matCfg = craftCfg.materialsCfg || {};
    const mats = Array.isArray(matCfg.materials) ? matCfg.materials : [];
    const tierChances = (dropsCfg.craftMaterialDrops && dropsCfg.craftMaterialDrops.tierChances) || { 1: 0.08, 2: 0.055, 3: 0.038, 4: 0.022, 5: 0.008 };
    const setBands = (dropsCfg.craftMaterialDrops && dropsCfg.craftMaterialDrops.setDropBands) || {};
    const setRegions = {
      dragon: ["sanctuary_athena", "death_forest"],
      cygnus: ["death_forest", "asgard", "queen_island"],
      andromeda: ["asgard", "queen_island", "secret_cavern"],
      unicorn: ["queen_island", "secret_cavern"],
      lion_minor: ["secret_cavern", "twelve_houses"],
      phoenix: ["twelve_houses", "elysium"]
    };
    for (const mat of mats) {
      const key = `mat:${mat.id}`;
      const band = setBands[mat.setId];
      const lvRange = band ? `Nv.${band.minLevel}–${band.maxLevel}` : "Mobs & Bosses";
      const regs = setRegions[mat.setId] || [];
      const matchingMobs = allMobs
        .filter((m) => !band || (m.level >= band.minLevel && m.level <= band.maxLevel))
        .slice(0, 5)
        .map((m) => m.name);
      byKey.set(key, {
        key,
        id: mat.id,
        name: mat.name,
        kind: "material",
        rarity: mat.rarity || "common",
        maxChance: Number(tierChances[String(mat.tierIndex)] || 0.03),
        regions: new Set(regs),
        mobs: new Set(matchingMobs),
        bandLabel: `Material (${lvRange})`
      });
    }

    // 3. Fragmentos Estelares (FragmentSystem)
    const fragCfg = FS && FS.getConfig ? FS.getConfig() : {};
    const sources = Array.isArray(fragCfg.sources) ? fragCfg.sources : [];
    for (const src of sources) {
      const key = `frag:${src.fragmentId}`;
      const regs = new Set();
      const mobs = new Set();
      let maxC = 0;
      for (const rule of src.rules || []) {
        maxC = Math.max(maxC, Number(rule.chance || 0));
        if (Array.isArray(rule.regions)) rule.regions.forEach((rg) => regs.add(rg));
        if (Array.isArray(rule.bossNames)) rule.bossNames.forEach((bn) => mobs.add(bn));
      }
      if (mobs.size === 0) mobs.add("Mobs & Bosses das Regiões");
      byKey.set(key, {
        key,
        id: src.fragmentId,
        name: src.fragmentName,
        kind: "fragment",
        rarity: "gold",
        maxChance: maxC,
        regions: regs,
        mobs: mobs,
        bandLabel: "Fragmento de Cavaleiro"
      });
    }

    catalogCache = Array.from(byKey.values()).map((it) => ({
      ...it,
      regionsArr: Array.from(it.regions),
      mobsArr: Array.from(it.mobs)
    }));
    return catalogCache;
  }

  function isItemChecked(itemKey, prefs) {
    if (prefs.mode === "whitelist") {
      return Boolean(prefs.selectedItems[itemKey]);
    }
    return !prefs.disabledItems[itemKey];
  }

  function setItemChecked(itemKey, checked, prefs) {
    if (prefs.mode === "whitelist") {
      if (checked) prefs.selectedItems[itemKey] = true;
      else delete prefs.selectedItems[itemKey];
    } else {
      if (checked) delete prefs.disabledItems[itemKey];
      else prefs.disabledItems[itemKey] = true;
    }
  }

  function render() {
    if (!rootEl || !isOpen) return;
    const prefs = ensurePrefs();
    const catalog = buildCatalog();

    const enChk = el("al-master-enabled");
    if (enChk) enChk.checked = Boolean(prefs.enabled);

    const modeSel = el("al-mode-select");
    if (modeSel) modeSel.value = prefs.mode || "filter";

    const regSel = el("al-filter-region");
    if (regSel && regSel.options.length <= 1) {
      const C = window.SSConfig || {};
      for (const r of (C.WORLD_REGIONS || []).filter((x) => x.playable)) {
        const opt = document.createElement("option");
        opt.value = r.id;
        opt.textContent = `${r.name} (Nv.${r.reqLevel})`;
        regSel.appendChild(opt);
      }
    }
    if (regSel) regSel.value = filterRegion;

    const statsEl = el("al-stats-bar");
    if (statsEl) {
      const curMap = window.GameEngine && window.GameEngine.getCurrentMap ? window.GameEngine.getCurrentMap() : null;
      statsEl.innerHTML = `
        <span>Coletados: <b style="color:#81c784;">${prefs.collectedCount || 0}</b></span>
        <span>Ignorados: <b style="color:#ffb74d;">${prefs.filteredCount || 0}</b></span>
        <span>Mapa atual: <b>${escapeHtml(curMap ? curMap.name : "-")}</b></span>
      `;
    }

    const q = searchText.trim().toLowerCase();
    const filtered = catalog.filter((it) => {
      if (filterCategory !== "all" && it.kind !== filterCategory) return false;
      if (filterRegion !== "all" && it.regionsArr.length > 0 && !it.regionsArr.includes(filterRegion)) return false;
      if (q) {
        const hay = `${it.name} ${it.bandLabel} ${it.mobsArr.join(" ")} ${it.regionsArr.map(regionLabel).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const listEl = el("al-server-drops-list");
    if (!listEl) return;

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="muted-note" style="padding:14px;text-align:center;">Nenhum drop encontrado para os filtros selecionados.</div>`;
      return;
    }

    const rColors = {
      common: "#cfd8dc",
      uncommon: "#81c784",
      rare: "#4fc3f7",
      epic: "#ce93d8",
      gold: "#ffd54f"
    };
    const kindIcons = {
      consumable: "🧪",
      material: "⚒",
      fragment: "★"
    };

    listEl.innerHTML = filtered.map((it) => {
      const checked = isItemChecked(it.key, prefs);
      const rCol = rColors[it.rarity] || "#cfd8dc";
      const pctTxt = it.maxChance > 0 ? `${(it.maxChance * 100).toFixed(it.maxChance < 0.02 ? 2 : 1)}%` : "Drop";
      const regsTxt = it.regionsArr.length > 0 ? it.regionsArr.slice(0, 3).map(regionLabel).join(", ") : "Todas as Regiões";
      const mobsTxt = it.mobsArr.length > 0 ? it.mobsArr.slice(0, 3).join(", ") : "Mobs do servidor";
      return `
        <div class="al-drop-row ${checked ? "checked" : "ignored"}">
          <label class="al-drop-check">
            <input type="checkbox" data-al-key="${escapeHtml(it.key)}" ${checked ? "checked" : ""} />
            <span class="al-drop-icon">${kindIcons[it.kind] || "📦"}</span>
            <div class="al-drop-info">
              <div class="al-drop-title" style="color:${rCol};">${escapeHtml(it.name)} <small class="al-drop-rate">${pctTxt}</small></div>
              <div class="al-drop-meta">${escapeHtml(it.bandLabel)} • 🗺️ ${escapeHtml(regsTxt)}</div>
              <div class="al-drop-mobs">👾 ${escapeHtml(mobsTxt)}</div>
            </div>
          </label>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("input[data-al-key]").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const key = e.target.dataset.alKey;
        setItemChecked(key, e.target.checked, prefs);
        savePrefs();
        const row = e.target.closest(".al-drop-row");
        if (row) {
          row.classList.toggle("checked", e.target.checked);
          row.classList.toggle("ignored", !e.target.checked);
        }
      });
    });
  }

  function makeDraggable(winEl, handleEl) {
    if (!winEl || !handleEl) return;
    handleEl.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, select")) return;
      const rect = winEl.getBoundingClientRect();
      winEl.style.transform = "none";
      winEl.style.left = rect.left + "px";
      winEl.style.top = rect.top + "px";
      dragState = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top };
      handleEl.setPointerCapture(e.pointerId);
    });
    handleEl.addEventListener("pointermove", (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      const nx = Math.max(6, Math.min(window.innerWidth - winEl.offsetWidth - 6, e.clientX - dragState.ox));
      const ny = Math.max(48, Math.min(window.innerHeight - winEl.offsetHeight - 6, e.clientY - dragState.oy));
      winEl.style.left = nx + "px";
      winEl.style.top = ny + "px";
    });
    const stop = (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      dragState = null;
    };
    handleEl.addEventListener("pointerup", stop);
    handleEl.addEventListener("pointercancel", stop);
  }

  function toggleWindow(force = null) {
    if (!rootEl) return;
    isOpen = force === null ? !isOpen : Boolean(force);
    rootEl.classList.toggle("hidden", !isOpen);
    el("btn-top-autoloot")?.classList.toggle("active", isOpen);
    if (isOpen) render();
  }

  function init(gameState) {
    state = gameState;
    ensurePrefs(state);
    rootEl = el("autoloot-server-window");
    if (!rootEl) return;
    makeDraggable(rootEl, el("autoloot-window-header"));

    el("btn-autoloot-close")?.addEventListener("click", () => toggleWindow(false));
    el("btn-top-autoloot")?.addEventListener("click", () => toggleWindow());

    el("al-master-enabled")?.addEventListener("change", (e) => {
      const prefs = ensurePrefs();
      prefs.enabled = e.target.checked;
      savePrefs();
      render();
    });
    el("al-mode-select")?.addEventListener("change", (e) => {
      const prefs = ensurePrefs();
      prefs.mode = e.target.value === "whitelist" ? "whitelist" : "filter";
      savePrefs();
      render();
    });
    el("al-search-input")?.addEventListener("input", (e) => {
      searchText = e.target.value || "";
      render();
    });
    el("al-filter-cat")?.addEventListener("change", (e) => {
      filterCategory = e.target.value || "all";
      render();
    });
    el("al-filter-region")?.addEventListener("change", (e) => {
      filterRegion = e.target.value || "all";
      render();
    });
    el("al-btn-cur-region")?.addEventListener("click", () => {
      const m = window.GameEngine && window.GameEngine.getCurrentMap ? window.GameEngine.getCurrentMap() : null;
      if (m) {
        filterRegion = m.id;
        render();
      }
    });
    el("al-btn-check-all")?.addEventListener("click", () => {
      const prefs = ensurePrefs();
      const catalog = buildCatalog();
      const q = searchText.trim().toLowerCase();
      for (const it of catalog) {
        if (filterCategory !== "all" && it.kind !== filterCategory) continue;
        if (filterRegion !== "all" && it.regionsArr.length > 0 && !it.regionsArr.includes(filterRegion)) continue;
        if (q && !`${it.name} ${it.bandLabel}`.toLowerCase().includes(q)) continue;
        setItemChecked(it.key, true, prefs);
      }
      savePrefs();
      render();
    });
    el("al-btn-uncheck-all")?.addEventListener("click", () => {
      const prefs = ensurePrefs();
      const catalog = buildCatalog();
      const q = searchText.trim().toLowerCase();
      for (const it of catalog) {
        if (filterCategory !== "all" && it.kind !== filterCategory) continue;
        if (filterRegion !== "all" && it.regionsArr.length > 0 && !it.regionsArr.includes(filterRegion)) continue;
        if (q && !`${it.name} ${it.bandLabel}`.toLowerCase().includes(q)) continue;
        setItemChecked(it.key, false, prefs);
      }
      savePrefs();
      render();
    });
  }

  return {
    init,
    render,
    toggleWindow,
    shouldCollectDrop,
    buildCatalog,
    isOpen: () => isOpen
  };
})();
