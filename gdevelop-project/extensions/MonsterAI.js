/**
 * Extensão GDevelop 5 — MonsterAI.js
 * IA de monstros diretamente no mapa: patrulha, perseguição, ataque, retorno e respawn.
 */
gdjs.SaintSeiyaMonsterAI = {
  updateMonster(monsterObj, playerObj, dt) {
    const vars = monsterObj.getVariables();
    const state = vars.get("AIState").getAsString() || "patrol";
    const homeX = vars.get("HomeX").getAsNumber();
    const homeY = vars.get("HomeY").getAsNumber();
    const distPlayer = Math.hypot(playerObj.getX() - monsterObj.getX(), playerObj.getY() - monsterObj.getY());
    const distHome = Math.hypot(monsterObj.getX() - homeX, monsterObj.getY() - homeY);

    if (state === "dead") return;
    if (distHome > 480) {
      vars.get("AIState").setString("return");
    } else if (distPlayer <= 66) {
      vars.get("AIState").setString("attack");
    } else if (distPlayer <= 230) {
      vars.get("AIState").setString("chase");
      const ang = Math.atan2(playerObj.getY() - monsterObj.getY(), playerObj.getX() - monsterObj.getX());
      monsterObj.setX(monsterObj.getX() + Math.cos(ang) * 102 * dt);
      monsterObj.setY(monsterObj.getY() + Math.sin(ang) * 102 * dt);
    } else if (state === "return" && distHome > 18) {
      const ang = Math.atan2(homeY - monsterObj.getY(), homeX - monsterObj.getX());
      monsterObj.setX(monsterObj.getX() + Math.cos(ang) * 135 * dt);
      monsterObj.setY(monsterObj.getY() + Math.sin(ang) * 135 * dt);
    }
  }
};
