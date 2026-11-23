window.ResponsiveAdapter = (function () {
  const listeners = [];
  let layoutOverride = "auto"; // "auto" | "desktop" | "mobile"
  let lastPointerType = window.matchMedia("(pointer: coarse)").matches ? "touch" : "mouse";

  const info = {
    width: window.innerWidth,
    height: window.innerHeight,
    orientation: "landscape",
    inputType: lastPointerType,
    mode: "desktop",
    dpr: 1,
    viewportWidth: 800,
    viewportHeight: 500
  };

  function detect() {
    const vv = window.visualViewport;
    const w = Math.round(vv ? vv.width : window.innerWidth);
    const h = Math.round(vv ? vv.height : window.innerHeight);

    // Atualiza altura dinâmica real para Safari iOS / Chrome Android
    document.documentElement.style.setProperty("--app-height", h + "px");

    const orientation = h > w ? "portrait" : "landscape";
    const isCoarse = window.matchMedia("(pointer: coarse)").matches;
    const hasTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    const inputType = lastPointerType || (isCoarse ? "touch" : "mouse");

    let mode = "desktop";
    if (layoutOverride === "desktop") {
      mode = "desktop";
    } else if (layoutOverride === "mobile") {
      mode = "mobile";
    } else {
      // Só ativa layout mobile automaticamente em dispositivos de toque/tela de celular
      const isVerySmallPhone = w < 540;
      const touchHandheld = (isCoarse || inputType === "touch") && (w < 1180 || h < 680);
      mode = isVerySmallPhone || touchHandheld ? "mobile" : "desktop";
    }

    info.width = w;
    info.height = h;
    info.orientation = orientation;
    info.inputType = inputType;
    info.mode = mode;

    const body = document.body;
    body.classList.toggle("layout-desktop", mode === "desktop");
    body.classList.toggle("layout-mobile", mode === "mobile");
    body.classList.toggle("orientation-portrait", orientation === "portrait");
    body.classList.toggle("orientation-landscape", orientation === "landscape");
    body.classList.toggle("input-touch", inputType === "touch");
    body.classList.toggle("input-mouse", inputType === "mouse");

    // Mede a área útil exata do canvas após reflow
    const vp = document.getElementById("canvas-viewport");
    if (vp) {
      const rect = vp.getBoundingClientRect();
      info.viewportWidth = Math.max(240, Math.floor(rect.width));
      info.viewportHeight = Math.max(180, Math.floor(rect.height));
    }

    const modeBadge = document.getElementById("hud-mode-badge");
    if (modeBadge) {
      modeBadge.textContent = mode === "mobile" ? "Mobile" : "PC";
    }

    const diag = document.getElementById("device-diagnostics");
    if (diag) {
      diag.textContent = `${w}×${h}px | ${orientation} | ${inputType} | DPR ${window.devicePixelRatio.toFixed(1)}`;
    }

    for (const cb of listeners) cb(info);
  }

  function init() {
    window.addEventListener("resize", detect, { passive: true });
    window.addEventListener("orientationchange", () => setTimeout(detect, 120), { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", detect, { passive: true });
    }

    // Detecta alternância dinâmica entre mouse e toque (tablets, notebooks 2-em-1)
    window.addEventListener("pointerdown", (e) => {
      const next = e.pointerType === "touch" ? "touch" : "mouse";
      if (next !== lastPointerType) {
        lastPointerType = next;
        detect();
      }
    }, { passive: true });

    detect();
  }

  function setOverride(val) {
    layoutOverride = val;
    detect();
  }

  function onChange(cb) {
    listeners.push(cb);
  }

  function getInfo() {
    return info;
  }

  return { init, detect, setOverride, onChange, getInfo };
})();
