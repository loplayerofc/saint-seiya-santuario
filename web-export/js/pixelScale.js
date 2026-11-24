(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PixelScale = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  // Escala inteira em pixels físicos. 1× é mantido como opção em telas
  // pequenas para não tornar o campo de visão inutilizável.
  function layout(width, height, dpr, requestedScale) {
    dpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    const physicalWidth = Math.max(1, Math.floor(width * dpr));
    const physicalHeight = Math.max(1, Math.floor(height * dpr));
    const fit = Math.floor(Math.min(physicalWidth / 640, physicalHeight / 360));
    const automatic = Math.max(1, Math.ceil(dpr), fit);
    const scale = Math.max(1, Math.min(8, Math.floor(requestedScale || automatic), physicalWidth, physicalHeight));
    const canvasWidth = Math.max(scale, Math.floor(physicalWidth / scale) * scale);
    const canvasHeight = Math.max(scale, Math.floor(physicalHeight / scale) * scale);
    return { dpr, scale, canvasWidth, canvasHeight, cssWidth: canvasWidth / dpr, cssHeight: canvasHeight / dpr, zoom: scale / dpr };
  }
  return { layout };
});
