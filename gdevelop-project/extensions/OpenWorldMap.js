/**
 * Extensão GDevelop 5 — OpenWorldMap.js
 * Sistema modular de mapas 64x64, colisões deslizantes, portais e câmera suave.
 */
gdjs.SaintSeiyaOpenWorld = {
  TILE_SIZE: 64,
  SOLID_TILES: new Set([4, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 28, 29, 30, 31]),

  followPlayerCamera(runtimeScene, playerObj, mapWidthPx, mapHeightPx, dt) {
    const layer = runtimeScene.getLayer("World");
    if (!layer || !playerObj) return;
    const halfW = layer.getCameraWidth() * 0.5;
    const halfH = layer.getCameraHeight() * 0.5;
    const tx = Math.max(halfW, Math.min(mapWidthPx - halfW, playerObj.getX()));
    const ty = Math.max(halfH, Math.min(mapHeightPx - halfH, playerObj.getY()));
    const cx = layer.getCameraX() + (tx - layer.getCameraX()) * Math.min(1, dt * 8);
    const cy = layer.getCameraY() + (ty - layer.getCameraY()) * Math.min(1, dt * 8);
    layer.setCameraX(cx);
    layer.setCameraY(cy);
  }
};
