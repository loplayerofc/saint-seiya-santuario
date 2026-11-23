/**
 * Extensão GDevelop 5 — PlayerMovement.js
 * Movimentação fluida em 8 direções (WASD, Setas, Shift Corrida, Joystick Virtual).
 */
gdjs.SaintSeiyaMovement = {
  step(runtimeScene, playerObj, joyX, joyY, dt) {
    const input = runtimeScene.getGame().getInputManager();
    let dx = joyX || 0;
    let dy = joyY || 0;

    if (input.isKeyPressed("KeyW") || input.isKeyPressed("ArrowUp")) dy -= 1;
    if (input.isKeyPressed("KeyS") || input.isKeyPressed("ArrowDown")) dy += 1;
    if (input.isKeyPressed("KeyA") || input.isKeyPressed("ArrowLeft")) dx -= 1;
    if (input.isKeyPressed("KeyD") || input.isKeyPressed("ArrowRight")) dx += 1;

    const mag = Math.hypot(dx, dy);
    if (mag > 0.05) {
      const nx = dx / (mag > 1 ? mag : 1);
      const ny = dy / (mag > 1 ? mag : 1);
      const sprint = input.isKeyPressed("LShift") || input.isKeyPressed("RShift") || mag > 0.88;
      const spd = 215 * (sprint ? 1.38 : 1.0) * dt;
      playerObj.setX(playerObj.getX() + nx * spd);
      playerObj.setY(playerObj.getY() + ny * spd);
    }
  }
};
