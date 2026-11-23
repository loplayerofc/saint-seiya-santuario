/**
 * Extensão GDevelop 5 — IdleEngine.js
 * Controla combate automático Idle, culling fora da câmera e pool de partículas.
 */
gdjs.SaintSeiyaIdle = {
  stepCombat(runtimeScene, dt) {
    const vars = runtimeScene.getGame().getVariables();
    const auto = vars.get("AutoBattle").getAsBoolean();
    const heroObjs = runtimeScene.getObjects("HeroSaint");
    const enemyObjs = runtimeScene.getObjects("EnemyUnit");
    if (!heroObjs.length || !enemyObjs.length) return;

    const hero = heroObjs[0];
    const enemy = enemyObjs[0];

    // Culling de objetos fora da câmera
    const layer = runtimeScene.getLayer("Arena");
    const camX = layer.getCameraX();
    const halfW = layer.getCameraWidth() * 0.6;
    for (const fx of runtimeScene.getObjects("CosmoFx")) {
      const visible = Math.abs(fx.getX() - camX) <= halfW;
      fx.hide(!visible);
    }

    if (!auto) return;
    const timer = (hero.getVariables().get("AttackTimer").getAsNumber() || 0) + dt;
    if (timer >= 0.95) {
      hero.getVariables().get("AttackTimer").setNumber(0);
      const atk = 18 + vars.get("Level").getAsNumber() * 4;
      const hp = Math.max(0, enemy.getVariables().get("HP").getAsNumber() - atk);
      enemy.getVariables().get("HP").setNumber(hp);
      if (hp <= 0) {
        const gold = vars.get("Gold").getAsNumber() + 14;
        const xp = vars.get("XP").getAsNumber() + 18;
        vars.get("Gold").setNumber(gold);
        vars.get("XP").setNumber(xp);
        enemy.getVariables().get("HP").setNumber(65 + vars.get("ZoneId").getAsNumber() * 90);
      }
    } else {
      hero.getVariables().get("AttackTimer").setNumber(timer);
    }
  }
};
