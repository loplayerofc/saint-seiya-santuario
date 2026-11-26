/**
 * RelicUI — slot "Talismã do Abismo" (Mochila) e janela das Relíquias da Torre.
 * Equipar é local (o servidor só aceita uma Relíquia que você possui);
 * subir de nível passa pelo servidor (/api/rift/relic/upgrade).
 */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }
  const AR = () => root.AbyssRelics;

  function relicState(state) {
    const R = AR();
    return R ? R.normalizeState(state && state.abyssRelics) : { owned: {}, essence: 0, equipped: null };
  }

  function bossName(id) {
    const RS = root.RiftSystem;
    const b = RS && RS.getConfig ? (RS.getConfig().bosses || []).find((x) => x.id === id) : null;
    return b ? b.name : id;
  }

  /** Botão do slot (mesmo visual dos slots da armadura). */
  function makeSlotEl(state, onChange) {
    const R = AR();
    const st = relicState(state);
    const def = st.equipped && R ? R.get(st.equipped) : null;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gear-slot-box abyss-slot" + (def ? " equipped" : "");
    btn.dataset.gearSlot = "abyss";
    if (def) btn.style.setProperty("--relic-color", def.color || "#ffd54f");
    btn.innerHTML = `
      <span class="abyss-slot-ico">${def ? esc(def.icon || "✦") : "🗼"}</span>
      ${def ? `<span class="abyss-slot-lv">${st.owned[def.id]}</span>` : ""}
      <span class="gear-slot-lbl">Talismã</span>`;
    btn.title = def ? `${def.name} (nível ${st.owned[def.id]}): ${R.describe(def.id, st.owned[def.id])}` : "Talismã do Abismo: equipe uma Relíquia ganha na Torre do Abismo.";
    btn.addEventListener("click", () => open(state, onChange));
    return btn;
  }

  let wrap = null;
  function close() { if (wrap) { wrap.remove(); wrap = null; } }

  function open(state, onChange) {
    close();
    const R = AR();
    if (!R) return;
    wrap = document.createElement("div");
    wrap.className = "rift-modal-backdrop";
    wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } });
    document.body.appendChild(wrap);
    render(state, onChange);
  }

  function render(state, onChange, msg) {
    if (!wrap) return;
    const R = AR();
    const st = relicState(state);
    const cfg = R.getConfig();
    const cards = R.list().map((d) => {
      const lv = st.owned[d.id] || 0;
      const eq = st.equipped === d.id;
      if (!lv) {
        return `<div class="relic-card locked">
          <span class="relic-ico">?</span>
          <div class="relic-body"><b>${esc(d.name)}</b><small>Cai do chefe <b>${esc(bossName(d.boss))}</b> na Torre do Abismo.</small>
          <small class="relic-desc">${esc(R.describe(d.id, 1))}</small></div></div>`;
      }
      const cost = R.upgradeCost(lv);
      return `<div class="relic-card${eq ? " eq" : ""}" style="--relic-color:${esc(d.color || "#ffd54f")}">
        <span class="relic-ico">${esc(d.icon || "✦")}</span>
        <div class="relic-body">
          <b>${esc(d.name)} <span class="relic-lv">Nv. ${lv}/${cfg.maxLevel}</span></b>
          <small class="relic-desc">${esc(R.describe(d.id, lv))}</small>
          ${cost !== null ? `<small class="relic-next">Próximo nível: ${esc(R.describe(d.id, lv + 1))}</small>` : `<small class="relic-next">Nível máximo.</small>`}
          <div class="relic-btns">
            <button type="button" class="rift-btn ${eq ? "" : "go"}" data-eq="${esc(d.id)}">${eq ? "Remover" : "Equipar"}</button>
            ${cost !== null ? `<button type="button" class="rift-btn" data-up="${esc(d.id)}" ${st.essence >= cost ? "" : "disabled"}>Melhorar (${cost} Essência)</button>` : ""}
          </div>
        </div></div>`;
    }).join("");
    wrap.innerHTML = `
      <div class="rift-modal relic-modal" role="dialog" aria-modal="true" tabindex="-1">
        <h2>🗼 Talismã do Abismo</h2>
        <p class="rift-sub">Relíquias únicas da Torre do Abismo. Só uma fica equipada e os efeitos valem <b>só no PvE</b>.
          O chefe derruba com ${Math.round(cfg.dropBase * 100)}% de chance + ${Math.round(cfg.dropPerPoint * 100)}% por ponto de modificador. Repetidas viram Essência.</p>
        <div class="relic-ess">🔮 Essência do Abismo: <b>${st.essence}</b></div>
        ${msg ? `<div class="relic-msg">${esc(msg)}</div>` : ""}
        <div class="relic-grid">${cards}</div>
        <div class="rift-actions"><button type="button" class="rift-btn" data-a="close">Fechar</button></div>
      </div>`;
    wrap.querySelector("[data-a=close]").addEventListener("click", close);
    wrap.querySelectorAll("[data-eq]").forEach((b) => b.addEventListener("click", () => {
      const id = b.getAttribute("data-eq");
      const cur = relicState(state);
      cur.equipped = cur.equipped === id ? null : id;
      state.abyssRelics = cur;
      if (root.NetworkSync && root.NetworkSync.saveLocal) root.NetworkSync.saveLocal(state);
      if (typeof onChange === "function") onChange();
      render(state, onChange, cur.equipped ? `${R.get(id).name} equipada.` : "Talismã vazio.");
    }));
    wrap.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", async () => {
      const id = b.getAttribute("data-up");
      const NS = root.NetworkSync;
      if (!NS || !NS.riftRelicUpgradeRemote) return;
      b.disabled = true;
      let res = null;
      try { res = await NS.riftRelicUpgradeRemote(id); } catch (e) { res = { error: e && e.message }; }
      if (res && res.relics) {
        const keep = relicState(state).equipped;
        state.abyssRelics = R.publicState(res.relics, keep);
        if (NS.saveLocal) NS.saveLocal(state);
        if (typeof onChange === "function") onChange();
        render(state, onChange, `${R.get(id).name} subiu para o nível ${res.level}!`);
      } else {
        render(state, onChange, (res && res.error) || "Precisa estar online para melhorar Relíquias.");
      }
    }));
    setTimeout(() => { const m = wrap && wrap.querySelector(".relic-modal"); if (m) m.focus(); }, 20);
  }

  root.RelicUI = { makeSlotEl, open, close };
}(typeof window !== "undefined" ? window : globalThis));
