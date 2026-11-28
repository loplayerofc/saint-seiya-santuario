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
  var SLOT_TYPES = ["fast", "burst", "burst", "special", "special", "ultimate"];

  var TYPE_CLASS = {
    fast: "sk-type-fast",
    burst: "sk-type-burst",
    special: "sk-type-special",
    ultimate: "sk-type-ultimate"
  };

  // cosmo necessário para o slot (em %), 0 = grátis
  function slotCost(sk) {
    return (sk && sk.cosmoPct != null) ? Number(sk.cosmoPct) : 0;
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
    var frame = mk("div", "skillbar-frame");
    var charBox = mk("div", "skillbar-character");
    var nameEl = mk("span", "skillbar-char-name");
    var lvEl = mk("span", "skillbar-char-lv");
    charBox.appendChild(nameEl);
    charBox.appendChild(lvEl);
    var slotsEl = mk("div", "skillbar-slots", "skillbar-slots");
    var collapseBtn = mk("button", "skillbar-collapse", "skillbar-collapse");
    collapseBtn.type = "button";
    collapseBtn.title = "Recolher barra";
    collapseBtn.textContent = "–";
    frame.appendChild(charBox);
    frame.appendChild(slotsEl);
    frame.appendChild(collapseBtn);
    root.appendChild(frame);
    container.appendChild(root);

    var slotEls = [];

    for (var i = 0; i < SLOT_TYPES.length; i++) {
      var btn = mk("button", "skillbar-slot " + TYPE_CLASS[SLOT_TYPES[i]]);
      btn.type = "button";
      btn.dataset.slot = String(i);

      var iconWrap = mk("span", "sk-icon-wrap");
      var icon = mk("img", "sk-icon");
      icon.alt = "";
      iconWrap.appendChild(icon);

      var cost = mk("span", "sk-cost");
      var sweep = mk("span", "sk-cd-sweep");
      var cdText = mk("span", "sk-cd-text");
      var lock = mk("span", "sk-state-lock");
      lock.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7h1zm2 0h4V5a2 2 0 0 0-4 0v2z" fill="currentColor"/></svg>';

      btn.appendChild(iconWrap);
      btn.appendChild(cost);
      btn.appendChild(sweep);
      btn.appendChild(cdText);
      btn.appendChild(lock);
      slotsEl.appendChild(btn);

      slotEls.push({
        el: btn,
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

    // clique/toque para disparar manualmente (se permitido)
    for (var j = 0; j < slotEls.length; j++) {
      (function (idx) {
        var btn = slotEls[idx].el;
        btn.addEventListener("click", function () {
          if (!window.GameEngine) return;
          if (!window.GameEngine.isInCombat()) return;
          // o motor decide se dispara ou não (sem cosmo / em recarga / bloqueado)
          var ok = window.GameEngine.triggerSkill(idx);
          if (ok === false && window.UI && window.UI.flashSkillBar) {
            window.UI.flashSkillBar(idx);
          }
        });
      })(j);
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

        // ícone (ETAPA 2: recorte da folha; aqui só garante o src)
        var iconUrl = sk.iconUrl || "";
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
      }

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
    SLOT_TYPES: SLOT_TYPES
  };
})();
