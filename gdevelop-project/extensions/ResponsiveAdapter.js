/**
 * Extensão GDevelop 5 — ResponsiveAdapter.js
 * Detecta dimensões, orientação, tipo de entrada (toque/mouse) e ajusta
 * câmera e camadas HUD_Desktop / HUD_Mobile sem duplicar cenas ou alterar dados.
 */
gdjs.SaintSeiyaResponsive = {
  updateLayout(runtimeScene) {
    const renderer = runtimeScene.getGame().getRenderer();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isPortrait = h > w;
    const isTouch = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
    const isMobile = w < 960 || (isTouch && (w < 1200 || h < 680));

    const gameVars = runtimeScene.getGame().getVariables();
    gameVars.get("LayoutMode").setString(isMobile ? "mobile" : "desktop");
    gameVars.get("Orientation").setString(isPortrait ? "portrait" : "landscape");
    gameVars.get("InputType").setString(isTouch ? "touch" : "mouse");

    // Ajusta resolução do canvas e câmera principal sem reiniciar progresso
    runtimeScene.getGame().setGameResolutionSize(w, h);
    const camZoom = isMobile && isPortrait ? 0.85 : (isMobile ? 1.0 : 1.15);
    runtimeScene.getLayer("Arena").setCameraZoom(camZoom);

    // Alterna visibilidade das camadas de interface única
    const desktopLayer = runtimeScene.getLayer("HUD_Desktop");
    const mobileLayer = runtimeScene.getLayer("HUD_Mobile");
    if (desktopLayer) desktopLayer.show(!isMobile);
    if (mobileLayer) mobileLayer.show(isMobile);

    return { w, h, isMobile, isPortrait, isTouch, renderer };
  }
};
