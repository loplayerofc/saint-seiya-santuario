/* =====================================================================
 * skillBar.js — Interface da barra de skills (6 slots por personagem)
 * Reutiliza o sistema de skills existente (characters.json / SkillSystem /
 * GameEngine.getActiveSkills). A barra exibe os slots 0..5 do JSON na
 * ordem fixa:
 *   [0]=Fast  [1]=Burst [2]=Burst  [3]=Especial  [4]=Especial  [5]=Ultimate
 * O tipo visual é derivado da posição fixa do slot (não do campo type).
 * Ícones: recorte 128x128 da folha de efeitos (coluna 3) — ETAPA 2.
 * ===================================================================== */
(function () {
  "use strict";

  // ---------- tipos visuais por posição fixa ----------
  // 1 Fast + 2 Burst + 3 Especiais (6 slots; slots 6-11 do JSON foram removidos)
  var SLOT_TYPES = ["fast", "burst", "burst", "special", "special", "special"];

  var TYPE_CLASS = {
    fast: "sk-type-fast",
    burst: "sk-type-burst",
    special: "sk-type-special",
    ultimate: "sk-type-ultimate"
  };

  // escapa HTML para o tooltip
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // cosmo necessário para o slot (em %), 0 = grátis
  function slotCost(sk) {
    return (sk && sk.cosmoPct != null) ? Number(sk.cosmoPct) : 0;
  }

  // ---------- ícones: recorte 128x128 da folha (ETAPA 2) ----------
  var CELL = 128;
  var ICON_COL = 3; // coluna preferida = impacto máximo (x=256)
  var iconCache = {}; // chave "saintId:slot" -> dataURL

  function getIconFallback(sk) {
    // fallback: ícone de reserva com a inicial da skill
    var canvas = document.createElement("canvas");
    canvas.width = CELL;
    canvas.height = CELL;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0a0d1c";
    ctx.fillRect(0, 0, CELL, CELL);
    ctx.strokeStyle = "#5a6a96";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, CELL - 4, CELL - 4);
    ctx.fillStyle = "#8fa8d8";
    ctx.font = "bold 56px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    var init = (sk && sk.name ? sk.name : "?").charAt(0).toUpperCase();
    ctx.fillText(init, CELL / 2, CELL / 2 + 4);
    try { return canvas.toDataURL(); } catch (e) { return ""; }
  }

  // recorta uma célula e detecta se tem conteúdo (pixels com alpha > 0)
  function cropCell(sheet, col, row) {
    var canvas = document.createElement("canvas");
    canvas.width = CELL;
    canvas.height = CELL;
    var ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, CELL, CELL);
    ctx.drawImage(sheet, col * CELL, row * CELL, CELL, CELL, 0, 0, CELL, CELL);
    var hasContent = false;
    try {
      var data = ctx.getImageData(0, 0, CELL, CELL).data;
      for (var p = 3; p < data.length; p += 4) {
        if (data[p] > 0) { hasContent = true; break; }
      }
    } catch (e) { hasContent = true; /* falha ao ler: assume conteúdo */ }
    return { canvas: canvas, hasContent: hasContent };
  }

  function getSkillIcon(sk, idx) {
    if (!sk) return "";
    var saintId = sk.fxSheet || "";
    var row = Number.isFinite(sk.fxRow) ? sk.fxRow : idx;
    var key = saintId + ":" + row;
    if (iconCache[key]) return iconCache[key];

    // tenta a folha de ícones (enviada); senão a folha de fx padrão
    var sheet = null;
    var engine = window.GameEngine;
    if (engine && engine.getIconFxSheet) sheet = engine.getIconFxSheet(saintId);
    if (!sheet && engine && engine.getFxSheet) sheet = engine.getFxSheet(saintId);
    if (!sheet || typeof sheet.width !== "number") {
      var fb = getIconFallback(sk);
      if (fb) iconCache[key] = fb;
      return fb;
    }

    var cols = Math.max(1, Math.floor(sheet.width / CELL));
    // preferência: coluna 3 (impacto máximo); senão a primeira coluna com conteúdo
    var order = [];
    if (ICON_COL < cols) order.push(ICON_COL);
    for (var c = 0; c < cols; c++) { if (c !== ICON_COL) order.push(c); }

    for (var i2 = 0; i2 < order.length; i2++) {
      try {
        var res = cropCell(sheet, order[i2], row);
        if (res.hasContent) {
          var url = res.canvas.toDataURL();
          iconCache[key] = url;
          return url;
        }
      } catch (e) { /* continua tentando */ }
    }

    var fb2 = getIconFallback(sk);
    if (fb2) iconCache[key] = fb2;
    return fb2;
  }

  // ---------- DOM ----------
  function mk(tag, cls, id) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (id) el.id = id;
    return el;
  }

  function mount(container) {
    var root = mk("div", "skillbar-wrap");
    var tooltipEl = mk("div", "skillbar-tooltip hidden");
    root.appendChild(tooltipEl);
    var frame = mk("div", "skillbar-frame");
    var charBox = mk("div", "skillbar-character");
    var nameEl = mk("span", "skillbar-char-name");
    var lvEl = mk("span", "skillbar-char-lv");
    charBox.appendChild(nameEl);
    charBox.appendChild(lvEl);
    var slotsEl = mk("div", "skillbar-slots", "skillbar-slots");
    var autoGlobalBtn = mk("button", "skillbar-auto-global", "skillbar-auto-global");
    autoGlobalBtn.type = "button";
    autoGlobalBtn.title = "Disparo automático (global)";
    autoGlobalBtn.textContent = "AUTO";
    var collapseBtn = mk("button", "skillbar-collapse", "skillbar-collapse");
    collapseBtn.type = "button";
    collapseBtn.title = "Recolher barra";
    collapseBtn.textContent = "–";
    frame.appendChild(charBox);
    frame.appendChild(autoGlobalBtn);
    frame.appendChild(slotsEl);
    frame.appendChild(collapseBtn);
    root.appendChild(frame);
    container.appendChild(root);

    var slotEls = [];

    for (var i = 0; i < SLOT_TYPES.length; i++) {
      var btn = mk("button", "skillbar-slot " + TYPE_CLASS[SLOT_TYPES[i]]);
      btn.type = "button";
      btn.dataset.slot = String(i);

      // toggle AUTO por skill (impede disparo automático deste slot)
      var autoPerSlot = mk("button", "skillbar-auto-slot", "skillbar-auto-slot-" + i);
      autoPerSlot.type = "button";
      autoPerSlot.title = "Impedir disparo automático (guardar)";
      autoPerSlot.textContent = "A";
      autoPerSlot.dataset.slot = String(i);

      var iconWrap = mk("span", "sk-icon-wrap");
      var icon = mk("img", "sk-icon");
      icon.alt = "";
      iconWrap.appendChild(icon);

      var cost = mk("span", "sk-cost");
      var sweep = mk("span", "sk-cd-sweep");
      var cdText = mk("span", "sk-cd-text");
      var lock = mk("span", "sk-state-lock");
      lock.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7h1zm2 0h4V5a2 2 0 0 0-4 0v2z" fill="currentColor"/></svg>';

      btn.appendChild(autoPerSlot);
      btn.appendChild(iconWrap);
      btn.appendChild(cost);
      btn.appendChild(sweep);
      btn.appendChild(cdText);
      btn.appendChild(lock);
      slotsEl.appendChild(btn);

      slotEls.push({
        el: btn,
        auto: autoPerSlot,
        icon: icon,
        cost: cost,
        sweep: sweep,
        cdText: cdText,
        lock: lock
      });
    }

    // recolher
    var collapsed = false;
    collapseBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      collapsed = !collapsed;
      root.classList.toggle("collapsed", collapsed);
      collapseBtn.textContent = collapsed ? "+" : "–";
    });

    // AUTO global: alterna disparo automático de todas as skills
    autoGlobalBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var engine = window.GameEngine;
      if (!engine || !engine.getState) return;
      var state = engine.getState();
      state.skillAutoEnabled = !state.skillAutoEnabled;
      saveState(state);
      autoGlobalBtn.classList.toggle("active", !!state.skillAutoEnabled);
      autoGlobalBtn.title = state.skillAutoEnabled ? "Disparo automático: ATIVADO" : "Disparo automático: DESATIVADO";
    });

    // AUTO por skill: impede disparo automático deste slot
    for (var ai = 0; ai < slotEls.length; ai++) {
      (function (idx, aBtn) {
        aBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          var engine = window.GameEngine;
          if (!engine || !engine.getState) return;
          var state = engine.getState();
          var skills = engine.getActiveSkills ? engine.getActiveSkills() : [];
          var sk = skills[idx];
          var key = String(sk && sk.id != null ? sk.id : idx);
          if (!state.skillAutoPerSkill) state.skillAutoPerSkill = {};
          // bloqueia quando o valor não é explicitamente true
          state.skillAutoPerSkill[key] = (state.skillAutoPerSkill[key] === false) ? true : false;
          saveState(state);
          aBtn.classList.toggle("blocked", !state.skillAutoPerSkill[key]);
          aBtn.title = state.skillAutoPerSkill[key] ? "Automático: permitido" : "Automático: impedido (guardar)";
        });
      })(ai, slotEls[ai].auto);
    }

    // clique/toque para disparar manualmente (se permitido)
    for (var j = 0; j < slotEls.length; j++) {
      (function (idx) {
        var btn = slotEls[idx].el;
        btn.addEventListener("click", function () {
          if (!window.GameEngine) return;
          if (!window.GameEngine.isInCombat()) return;
          // o motor decide se dispara ou não (sem cosmo / em recarga / bloqueado)
          var ok = window.GameEngine.triggerSkill(idx);
          // flash curto ao disparar
          if (ok !== false) {
            btn.classList.remove("flash");
            // força reflow para reiniciar a animação
            void btn.offsetWidth;
            btn.classList.add("flash");
            setTimeout(function () { btn.classList.remove("flash"); }, 240);
          }
        });
      })(j);

      // tooltip (mouse + toque): dados do sistema, nunca texto copiado
      (function (idx, slot) {
        var btn = slot.el;
        var shown = false;

        function buildHtml(sk) {
          if (!sk) return "";
          var typeLabel = { fast: "Fast", burst: "Burst", special: "Especial", ultimate: "Ultimate" }[SLOT_TYPES[idx]] || "Skill";
          var dmg = sk.mult != null ? Number(sk.mult).toFixed(2) + "x" : "-";
          var cost = slotCost(sk);
          var cd = sk.cooldown != null ? sk.cooldown + "s" : "-";
          var extra = [];
          if (sk.type === "shield" || sk.type === "buff" || sk.shape === "self") extra.push("Buff/Defesa");
          var desc = sk.desc || "";
          var autoBlocked = false;
          var engine = window.GameEngine;
          if (engine && engine.getState) {
            var st = engine.getState();
            var key = String(sk.id != null ? sk.id : idx);
            autoBlocked = !!(st.skillAutoPerSkill && st.skillAutoPerSkill[key] === false);
          }
          return '<div class="sk-tt-name">' + esc(sk.name || "Skill") +
            ' <span class="sk-tt-type">' + esc(typeLabel) + '</span></div>' +
            '<div class="sk-tt-stats">Cosmo ' + cost + '% • CD ' + esc(cd) + ' • Dano ' + esc(dmg) + '</div>' +
            (extra.length ? '<div class="sk-tt-extra">' + esc(extra.join(" • ")) + '</div>' : "") +
            '<div class="sk-tt-desc">' + esc(desc) + '</div>' +
            (autoBlocked ? '<div class="sk-tt-warn">Automático: impedido</div>' : '');
        }

        function show(e) {
          var engine = window.GameEngine;
          if (!engine) return;
          var skills = engine.getActiveSkills ? engine.getActiveSkills() : [];
          var sk = skills[idx];
          tooltipEl.innerHTML = buildHtml(sk);
          tooltipEl.classList.remove("hidden");
          shown = true;
          // posiciona acima do slot
          var r = btn.getBoundingClientRect();
          var hostRect = root.getBoundingClientRect();
          var left = r.left - hostRect.left + (r.width / 2) - (tooltipEl.offsetWidth || 130) / 2;
          left = Math.max(4, Math.min(left, (hostRect.width || 300) - (tooltipEl.offsetWidth || 130) - 4));
          tooltipEl.style.left = left + "px";
          tooltipEl.style.top = (r.top - hostRect.top - (tooltipEl.offsetHeight || 120) - 6) + "px";
        }

        function hide() {
          if (!shown) return;
          tooltipEl.classList.add("hidden");
          shown = false;
        }

        btn.addEventListener("mouseenter", show);
        btn.addEventListener("mouseleave", hide);
        btn.addEventListener("touchstart", function (e) {
          if (shown) { hide(); return; }
          show(e);
        }, { passive: true });
        slot.auto.addEventListener("mouseenter", show);
        slot.auto.addEventListener("mouseleave", hide);
      })(j, slotEls[j]);
    }

    var lastKey = "";
    var lastState = "";

    function update() {
      var engine = window.GameEngine;
      if (!engine) return;
      var state = engine.getState ? engine.getState() : null;
      if (!state) return;

      var activeId = state.saintId;
      if (!activeId) return;

      // nome do personagem: def do CharacterManager (single source of truth)
      var charDef = window.CharacterManager && window.CharacterManager.getCharacterDef
        ? window.CharacterManager.getCharacterDef(activeId) : null;
      var charName = (charDef && charDef.name) || activeId;
      var charState = (state.characters && state.characters[activeId]) || null;
      var lvText = "Lv." + ((charState && charState.level) || state.level || 1);

      var skills = engine.getActiveSkills ? engine.getActiveSkills() : [];
      if (!skills || skills.length < SLOT_TYPES.length) return;
      var key = activeId + ":" + charName + ":" + lvText;
      if (key !== lastKey) {
        lastKey = key;
        nameEl.textContent = charName;
        lvEl.textContent = lvText;
      }

      var st = "";
      for (var i = 0; i < SLOT_TYPES.length; i++) {
        var sk = skills[i];
        var slot = slotEls[i];
        if (!sk) continue;

        // estado do skill (pronto / recarga / sem cosmo / bloqueado)
        var cosmoCur = 0;
        var pRun = engine.getPlayerRuntime ? engine.getPlayerRuntime() : null;
        if (pRun) cosmoCur = pRun.cosmo || 0;
        var s = window.SkillSystem.getSkillState(i, sk, cosmoCur);
        var stateKey = sk.id + ":" + (s ? (s.ready ? "r" : (s.noCosmo ? "n" : (s.locked ? "l" : "c"))) + (s.rem || 0) : "?");
        st += stateKey + ";";

        // ícone: recorte da folha (ETAPA 2); fallback com inicial
        var iconUrl = getSkillIcon(sk, i);
        if (slot.icon.getAttribute("data-src") !== iconUrl) {
          slot.icon.setAttribute("data-src", iconUrl);
          if (iconUrl) {
            slot.icon.src = iconUrl;
          } else {
            slot.icon.removeAttribute("src");
            slot.icon.alt = sk.name || "Skill";
          }
        }

        // classe de estado
        slot.el.classList.toggle("state-ready", !s || s.ready);
        slot.el.classList.toggle("state-cooldown", !!(s && !s.ready && !s.noCosmo && !s.locked));
        slot.el.classList.toggle("state-nocosmo", !!(s && s.noCosmo));
        slot.el.classList.toggle("state-locked", !!(s && s.locked));
        slot.el.classList.toggle("state-active", !!(sk._active));

        // custo de cosmo no canto
        var cost = slotCost(sk);
        var costText = cost > 0 ? cost + "%" : "";
        if (slot.cost.textContent !== costText) {
          slot.cost.textContent = costText;
        }
        slot.cost.style.display = cost > 0 ? "" : "none";

        // recarga: varredura radial + tempo (exceto Fast: só barrinha fina)
        var isFast = SLOT_TYPES[i] === "fast";
        if (s && !s.ready && !s.noCosmo && !s.locked) {
          var pct = s.totalCd > 0 ? Math.max(0, Math.min(100, (s.pct || 0))) : 0;
          var pctStr = pct.toFixed(1) + "%";
          if (slot.sweep.style.getPropertyValue("--cd-pct") !== pctStr) {
            slot.sweep.style.setProperty("--cd-pct", pctStr);
          }
          if (isFast) {
            slot.cdText.textContent = "";
          } else {
            var txt = Math.ceil((s.rem || 0) / 1000);
            if (slot.cdText.textContent !== String(txt)) {
              slot.cdText.textContent = String(txt);
            }
          }
          slot.sweep.style.display = "";
        } else {
          if (slot.sweep.style.display !== "none") slot.sweep.style.display = "none";
          if (slot.cdText.textContent) slot.cdText.textContent = "";
        }

        // bloqueado: cadeado visível
        slot.lock.style.display = (s && s.locked) ? "" : "none";

        // estado do toggle AUTO por skill
        var skKey = String(sk && sk.id != null ? sk.id : i);
        var blocked = !!(state.skillAutoPerSkill && state.skillAutoPerSkill[skKey] === false);
        var wantBlocked = !state.skillAutoEnabled ? true : blocked;
        slot.auto.classList.toggle("blocked", wantBlocked);
      }

      // estado do AUTO global
      var autoOn = state.skillAutoEnabled !== false;
      autoGlobalBtn.classList.toggle("active", autoOn);
      autoGlobalBtn.title = autoOn ? "Disparo automático: ATIVADO" : "Disparo automático: DESATIVADO";

      if (st !== lastState) {
        lastState = st;
      }
    }

    return {
      update: update,
      element: root
    };
  }

  // ---------- singleton + integração ----------
  var bar = null;
  var targetEl = null;

  function saveState(state) {
    if (window.NetworkSync && typeof window.NetworkSync.saveLocal === "function") {
      try { window.NetworkSync.saveLocal(state); } catch (e) { /* noop */ }
    }
  }

  // flash curto no slot ao disparar (manual ou automático)
  function flashSlot(idx) {
    var b = ensureMounted();
    if (!b) return;
    var btn = b.element.querySelector('.skillbar-slot[data-slot="' + idx + '"]');
    if (!btn) return;
    btn.classList.remove("flash");
    void btn.offsetWidth;
    btn.classList.add("flash");
    setTimeout(function () { btn.classList.remove("flash"); }, 240);
  }

  function ensureMounted() {
    if (bar && bar.element && bar.element.isConnected) return bar;
    var host = document.getElementById("skillbar-host");
    if (!host) return null;
    if (!bar || !bar.element || !bar.element.isConnected) {
      bar = mount(host);
    }
    return bar;
  }

  function update() {
    var b = ensureMounted();
    if (b) b.update();
  }

  function init() {
    targetEl = document.getElementById("skillbar-host");
    update();
  }

  window.SkillBar = {
    init: init,
    update: update,
    onSkillCast: flashSlot,
    getSkillIcon: getSkillIcon,
    SLOT_TYPES: SLOT_TYPES
  };
})();
