/**
 * Extensão GDevelop 5 — NpcSystem.js
 * Interação por proximidade com NPCs (diálogos, missões, loja, ferreiro, teleporte).
 */
gdjs.SaintSeiyaNPC = {
  findNearbyNpc(playerObj, npcObjects, maxDist = 95) {
    for (const npc of npcObjects) {
      const d = Math.hypot(npc.getX() - playerObj.getX(), npc.getY() - playerObj.getY());
      if (d <= maxDist) return npc;
    }
    return null;
  }
};
