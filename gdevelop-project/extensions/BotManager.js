/**
 * Extensão GDevelop 5 — BotManager (Open World MMORPG)
 * Espelha a arquitetura modular em web-export/js/bot/:
 * SkillRotation, HuntController (A* GridPathfinder), PotionManager e LootManager.
 */
gdjs.SanctuaryBotManager = class SanctuaryBotManager {
  constructor() {
    this.tickInterval = 0.15;
    this.tickAccum = 0;
  }
  update(dt, botManagerRef) {
    if (!botManagerRef) return;
    this.tickAccum += dt;
    if (this.tickAccum >= this.tickInterval) {
      this.tickAccum = 0;
      botManagerRef.update(this.tickInterval);
    }
  }
};
