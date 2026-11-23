/**
 * js/ui-animations.js
 * Microinterações, partículas douradas de baixo custo, contadores animados,
 * alternância de tema (Ouro Branco/Dourado vs Azul Original) e intensidade de efeitos.
 *
 * Não altera nenhuma regra, lógica, evento ou ID funcional do jogo.
 */
window.UITheme = (function () {
  const THEME_KEY = "saint_seiya_ui_theme";
  const EFFECTS_KEY = "saint_seiya_ui_effects";
  const SFX_KEY = "saint_seiya_ui_sfx";

  const VALID_THEMES = ["gold", "blue"];
  const VALID_EFFECTS = ["high", "medium", "low"];

  let currentTheme = "gold";
  let currentEffects = "high";
  let uiSfxEnabled = false;
  let audioCtx = null;

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };

  function loadStorage(key, fallback) {
    try {
      const val = window.localStorage.getItem(key);
      return val || fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveStorage(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_) {
      /* ignore storage quota/private mode */
    }
  }

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function applyTheme(theme) {
    currentTheme = VALID_THEMES.includes(theme) ? theme : "gold";
    document.documentElement.dataset.theme = currentTheme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", currentTheme === "gold" ? "#FFFDF7" : "#0a0e22");
    }
    const sel = document.getElementById("setting-theme");
    if (sel && sel.value !== currentTheme) sel.value = currentTheme;
    saveStorage(THEME_KEY, currentTheme);
    syncParticlesState();
    updateTabIndicator();
  }

  function applyEffects(level) {
    currentEffects = VALID_EFFECTS.includes(level) ? level : "high";
    document.documentElement.dataset.effects = currentEffects;
    const sel = document.getElementById("setting-effects");
    if (sel && sel.value !== currentEffects) sel.value = currentEffects;
    saveStorage(EFFECTS_KEY, currentEffects);
    syncParticlesState();
  }

  function setUiSfx(enabled) {
    uiSfxEnabled = Boolean(enabled);
    const chk = document.getElementById("setting-ui-sfx");
    if (chk) chk.checked = uiSfxEnabled;
    saveStorage(SFX_KEY, uiSfxEnabled ? "on" : "off");
  }

  /* ---------- Hook opcional de som discreto (desativado por padrão) ---------- */
  function playUiSound(type) {
    if (!uiSfxEnabled || isReducedMotion()) return;
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      if (!audioCtx) audioCtx = new AudioCtor();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      let freqStart = 660;
      let freqEnd = 880;
      let dur = 0.065;
      if (type === "tab") {
        freqStart = 520;
        freqEnd = 740;
        dur = 0.06;
      } else if (type === "success") {
        freqStart = 587;
        freqEnd = 1046;
        dur = 0.12;
      } else if (type === "skill") {
        freqStart = 440;
        freqEnd = 880;
        dur = 0.08;
      }

      osc.type = "triangle";
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + dur);

      gain.gain.setValueAtTime(0.025, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch (_) {
      /* ignore audio restrictions */
    }
  }

  /* ---------- Pool fixo de partículas de poeira dourada (16 partículas) ---------- */
  const POOL_SIZE = 16;
  let particleCanvas = null;
  let particleCtx = null;
  let particleRaf = 0;
  let lastFrameTs = 0;
  const particles = [];

  function initParticlesPool() {
    particles.length = 0;
    for (let i = 0; i < POOL_SIZE; i += 1) {
      particles.push({
        x: Math.random(),
        y: Math.random(),
        vy: 0.015 + Math.random() * 0.028,
        vx: (Math.random() - 0.5) * 0.012,
        r: 1.2 + Math.random() * 2.1,
        alpha: 0.25 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        star: i % 4 === 0,
      });
    }
  }

  function ensureParticleCanvas() {
    const drawer = document.getElementById("floating-drawer");
    if (!drawer) return null;
    if (!particleCanvas || !drawer.contains(particleCanvas)) {
      particleCanvas = document.createElement("canvas");
      particleCanvas.className = "ouro-particles-canvas";
      particleCanvas.setAttribute("aria-hidden", "true");
      drawer.insertBefore(particleCanvas, drawer.firstChild);
      particleCtx = particleCanvas.getContext("2d");
      initParticlesPool();
    }
    return particleCanvas;
  }

  function resizeParticleCanvas() {
    const drawer = document.getElementById("floating-drawer");
    if (!drawer || !particleCanvas) return;
    const w = Math.max(1, drawer.clientWidth);
    const h = Math.max(1, drawer.clientHeight);
    if (particleCanvas.width !== w || particleCanvas.height !== h) {
      particleCanvas.width = w;
      particleCanvas.height = h;
    }
  }

  function shouldRunParticles() {
    const drawer = document.getElementById("floating-drawer");
    return Boolean(
      drawer &&
      !drawer.classList.contains("hidden") &&
      currentTheme === "gold" &&
      currentEffects === "high" &&
      !isReducedMotion() &&
      document.visibilityState === "visible"
    );
  }

  function stepParticles(ts) {
    if (!shouldRunParticles()) {
      particleRaf = 0;
      return;
    }
    if (!lastFrameTs) lastFrameTs = ts;
    const elapsedMs = ts - lastFrameTs;
    if (elapsedMs < 38) {
      particleRaf = window.requestAnimationFrame(stepParticles);
      return;
    }
    const dt = Math.min(0.05, elapsedMs / 1000);
    lastFrameTs = ts;

    resizeParticleCanvas();
    const ctx = particleCtx;
    const w = particleCanvas.width;
    const h = particleCanvas.height;

    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      p.y -= p.vy * dt;
      p.x += p.vx * dt + Math.sin(ts * 0.001 + p.phase) * 0.0002;
      if (p.y < -0.05) {
        p.y = 1.05;
        p.x = Math.random();
      }
      if (p.x < -0.05) p.x = 1.05;
      if (p.x > 1.05) p.x = -0.05;

      const px = p.x * w;
      const py = p.y * h;
      const pulse = 0.65 + 0.35 * Math.sin(ts * 0.0025 + p.phase);
      const alpha = p.alpha * pulse;

      ctx.fillStyle = `rgba(217, 166, 46, ${alpha.toFixed(3)})`;
      if (p.star) {
        ctx.beginPath();
        ctx.moveTo(px, py - p.r * 1.9);
        ctx.lineTo(px + p.r * 0.6, py - p.r * 0.6);
        ctx.lineTo(px + p.r * 1.9, py);
        ctx.lineTo(px + p.r * 0.6, py + p.r * 0.6);
        ctx.lineTo(px, py + p.r * 1.9);
        ctx.lineTo(px - p.r * 0.6, py + p.r * 0.6);
        ctx.lineTo(px - p.r * 1.9, py);
        ctx.lineTo(px - p.r * 0.6, py - p.r * 0.6);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    particleRaf = window.requestAnimationFrame(stepParticles);
  }

  function syncParticlesState() {
    ensureParticleCanvas();
    if (shouldRunParticles()) {
      if (!particleRaf) {
        lastFrameTs = 0;
        particleRaf = window.requestAnimationFrame(stepParticles);
      }
    } else if (particleRaf) {
      window.cancelAnimationFrame(particleRaf);
      particleRaf = 0;
      if (particleCtx && particleCanvas) {
        particleCtx.clearRect(0, 0, particleCanvas.width, particleCanvas.height);
      }
    }
  }

  /* ---------- Indicador deslizante na barra de abas ---------- */
  function updateTabIndicator() {
    const tabsWrap = document.querySelector("#floating-drawer .drawer-tabs");
    if (!tabsWrap) return;
    let ind = tabsWrap.querySelector(".ouro-tab-indicator");
    if (!ind) {
      ind = document.createElement("span");
      ind.className = "ouro-tab-indicator";
      ind.setAttribute("aria-hidden", "true");
      tabsWrap.appendChild(ind);
    }
    const activeTab = tabsWrap.querySelector(".tab-btn.active:not(.hidden)");
    if (!activeTab || currentTheme !== "gold") {
      ind.style.opacity = "0";
      return;
    }
    const x = activeTab.offsetLeft;
    const w = activeTab.offsetWidth;
    ind.style.opacity = w > 0 ? "1" : "0";
    ind.style.width = `${w}px`;
    ind.style.transform = `translate3d(${x}px, 0, 0)`;
  }

  /* ---------- Contadores numéricos suaves (recursos no cabeçalho do drawer) ---------- */
  function parseCompactNum(str) {
    const clean = String(str || "").trim();
    const m = /^(-?\d+(?:\.\d+)?)([KM]?)$/i.exec(clean);
    if (!m) return null;
    const n = parseFloat(m[1]);
    if (!Number.isFinite(n)) return null;
    const suf = m[2].toUpperCase();
    if (suf === "M") return n * 1e6;
    if (suf === "K") return n * 1e3;
    return n;
  }

  function formatLikeTarget(val, targetText) {
    if (/M$/i.test(targetText)) return (val / 1e6).toFixed(2) + "M";
    if (/K$/i.test(targetText)) return (val / 1e3).toFixed(1) + "K";
    return String(Math.round(val));
  }

  function setupAnimatedCounters() {
    const ids = ["drawer-res-gold", "drawer-res-shards"];
    ids.forEach((id) => {
      const node = document.getElementById(id);
      if (!node) return;
      let prevNum = parseCompactNum(node.textContent) ?? 0;
      let expectedTarget = node.textContent;
      let animRaf = 0;

      const obs = new MutationObserver(() => {
        const currentText = node.textContent;
        if (currentText === expectedTarget) return;

        const targetNum = parseCompactNum(currentText);
        if (targetNum === null || currentEffects === "low" || isReducedMotion() || currentTheme !== "gold") {
          prevNum = targetNum ?? prevNum;
          expectedTarget = currentText;
          return;
        }

        const startNum = prevNum;
        expectedTarget = currentText;
        if (Math.abs(targetNum - startNum) < 1) {
          prevNum = targetNum;
          return;
        }

        if (animRaf) window.cancelAnimationFrame(animRaf);
        const startTs = performance.now();
        const duration = 260;

        const tick = (now) => {
          const t = Math.min(1, (now - startTs) / duration);
          const eased = 1 - Math.pow(1 - t, 3);
          const cur = startNum + (targetNum - startNum) * eased;
          if (t < 1) {
            const formatted = formatLikeTarget(cur, currentText);
            expectedTarget = formatted;
            node.textContent = formatted;
            prevNum = cur;
            animRaf = window.requestAnimationFrame(tick);
          } else {
            expectedTarget = currentText;
            node.textContent = currentText;
            prevNum = targetNum;
            animRaf = 0;
          }
        };
        animRaf = window.requestAnimationFrame(tick);
      });

      obs.observe(node, { childList: true, characterData: true, subtree: true });
    });
  }

  /* ---------- Flash de uso de skill na barra inferior / mobile ---------- */
  function triggerSkillFlash(btn) {
    if (!btn || btn.classList.contains("locked") || btn.classList.contains("on-cooldown")) return;
    if (currentEffects === "low" || isReducedMotion()) return;
    btn.classList.remove("skill-cast-flash");
    void btn.offsetWidth;
    btn.classList.add("skill-cast-flash");
    window.setTimeout(() => btn.classList.remove("skill-cast-flash"), 400);
    playUiSound("skill");
  }

  function bindUiHooks() {
    // 1. Settings controls
    const themeSel = document.getElementById("setting-theme");
    if (themeSel) {
      themeSel.value = currentTheme;
      themeSel.addEventListener("change", () => applyTheme(themeSel.value));
    }
    const effectsSel = document.getElementById("setting-effects");
    if (effectsSel) {
      effectsSel.value = currentEffects;
      effectsSel.addEventListener("change", () => applyEffects(effectsSel.value));
    }
    const sfxChk = document.getElementById("setting-ui-sfx");
    if (sfxChk) {
      sfxChk.checked = uiSfxEnabled;
      sfxChk.addEventListener("change", () => setUiSfx(sfxChk.checked));
    }

    // 2. Observer para abertura/fechamento do drawer e troca de aba
    const drawer = document.getElementById("floating-drawer");
    if (drawer) {
      const drawerObs = new MutationObserver(() => {
        syncParticlesState();
        updateTabIndicator();
      });
      drawerObs.observe(drawer, { attributes: true, attributeFilter: ["class"] });

      const tabsWrap = drawer.querySelector(".drawer-tabs");
      if (tabsWrap) {
        const tabsObs = new MutationObserver(() => updateTabIndicator());
        tabsObs.observe(tabsWrap, { subtree: true, attributes: true, attributeFilter: ["class"] });
        tabsWrap.addEventListener("click", (e) => {
          if (e.target && e.target.closest(".tab-btn")) {
            playUiSound("tab");
            window.requestAnimationFrame(updateTabIndicator);
          }
        });
      }
    }

    // 3. Flash nas skills ao clicar ou apertar hotkey
    document.addEventListener("click", (e) => {
      const skillBtn = e.target && e.target.closest(".skill-slot-btn, .touch-skill-btn");
      if (skillBtn) triggerSkillFlash(skillBtn);
    }, true);

    const keyToSlot = {
      "1": 0, "2": 1, "3": 2, "4": 3, "5": 4, "6": 5,
      "7": 6, "8": 7, "9": 8, "0": 9, "-": 10, "=": 11,
    };
    document.addEventListener("keydown", (e) => {
      const tag = document.activeElement ? document.activeElement.tagName : "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const idx = keyToSlot[e.key];
      if (idx === undefined) return;
      const btn = document.querySelector(`.skill-slot-btn[data-skill-idx="${idx}"]`)
        || document.querySelector(`.touch-skill-btn[data-touch-skill="${idx}"]`);
      if (btn) triggerSkillFlash(btn);
    });

    document.addEventListener("visibilitychange", syncParticlesState);
    window.addEventListener("resize", () => {
      resizeParticleCanvas();
      updateTabIndicator();
    });
    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === "function") {
      reducedMotionQuery.addEventListener("change", syncParticlesState);
    }
  }

  function init() {
    const savedTheme = loadStorage(THEME_KEY, "gold");
    const savedEffects = loadStorage(EFFECTS_KEY, "high");
    const savedSfx = loadStorage(SFX_KEY, "off");

    uiSfxEnabled = savedSfx === "on";
    applyTheme(savedTheme);
    applyEffects(savedEffects);
    setUiSfx(uiSfxEnabled);
    ensureParticleCanvas();
    setupAnimatedCounters();
    bindUiHooks();
    syncParticlesState();
    updateTabIndicator();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  return {
    getTheme: () => currentTheme,
    setTheme: applyTheme,
    getEffects: () => currentEffects,
    setEffects: applyEffects,
    setUiSfx,
    playUiSound,
  };
})();
