/**
 * Extensão GDevelop 5 — BackendSyncClient.js
 * Auto-save em nuvem + cache local + cálculo offline no servidor.
 */
gdjs.SaintSeiyaSync = {
  async save(runtimeScene) {
    const vars = runtimeScene.getGame().getVariables();
    const payload = {
      saintId: vars.get("SaintId").getAsString(),
      level: vars.get("Level").getAsNumber(),
      xp: vars.get("XP").getAsNumber(),
      gold: vars.get("Gold").getAsNumber(),
      shards: vars.get("Shards").getAsNumber(),
      zoneId: vars.get("ZoneId").getAsNumber(),
      lastSavedAt: Date.now()
    };
    try {
      localStorage.setItem("ss_idle_mmorpg_save_v1", JSON.stringify(payload));
      const token = vars.get("AuthToken").getAsString();
      const url = vars.get("BackendUrl").getAsString() || "/api";
      if (token) {
        await fetch(url + "/save", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ saveData: payload })
        });
      }
    } catch (_) {}
  }
};
