/**
 * RiftUI — interface da Torre do Abismo.
 *  - Painel de waves (Wave X / 10, em campo, na fila, próxima wave, trilha
 *    1..10 + Chefe; vira barra de vida no chefe). Minimizável.
 *  - Janela de modificadores (debuff vermelho, recompensa verde, totais).
 *  - Resultado (vitória/derrota).
 * Só exibe dados; regras em js/riftRuntime.js e js/riftSystem.js.
 */
(function (root) {
  "use strict";
  if (typeof document === "undefined") return;

  let panel = null;
  let minimized = false;
  let modal = null;
  let lastWaveDots = "";

  const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;
  const mmss = (s) => {
    const t = Math.max(0, Math.ceil(Number(s) || 0));
    return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }

  // ---------------- painel de waves ----------------
  function ensurePanel() {
    if (panel) return panel;
    panel = document.createElement("div");
    panel.id = "rift-panel";
    panel.className = "rift-panel hidden";
    panel.setAttribute("role", "status");
    panel.innerHTML = `
      <div class="rift-head">
        <div class="rift-head-main">
          <div class="rift-title" data-r="title">WAVE 1 / 10</div>
          <div class="rift-counts" data-r="counts"></div>
        </div>
        <div class="rift-timer" data-r="timerbox">
          <div class="rift-timer-label" data-r="timerlabel">PRÓXIMA WAVE EM</div>
          <div class="rift-timer-val" data-r="timer">00:40</div>
          <div class="rift-timer-bar"><i data-r="timerbar"></i></div>
        </div>
        <button type="button" class="rift-min" data-r="min" title="Minimizar / expandir" aria-label="Minimizar painel da Torre">−</button>
      </div>
      <div class="rift-hint" data-r="hint"></div>
      <div class="rift-boss hidden" data-r="boss">
        <div class="rift-boss-name" data-r="bossname"></div>
        <div class="rift-boss-bar"><i data-r="bossbar"></i><span data-r="bosshp"></span></div>
      </div>
      <div class="rift-dots" data-r="dots"></div>
      <div class="rift-mods" data-r="mods"></div>`;
    document.body.appendChild(panel);
    panel.querySelector("[data-r=min]").addEventListener("click", () => {
      minimized = !minimized;
      panel.classList.toggle("is-min", minimized);
      panel.querySelector("[data-r=min]").textContent = minimized ? "+" : "−";
    });
    return panel;
  }
  const $ = (k) => panel && panel.querySelector(`[data-r=${k}]`);

  function showPanel() {
    ensurePanel().classList.remove("hidden");
    lastWaveDots = "";
  }
  function hidePanel() {
    if (panel) panel.classList.add("hidden");
  }

  function renderDots(s) {
    const key = `${s.wave}|${s.waves}|${s.phase}`;
    if (key === lastWaveDots) return;
    lastWaveDots = key;
    let html = "";
    for (let i = 1; i <= s.waves; i++) {
      const done = i < s.wave || s.phase === "boss";
      const cur = i === s.wave && s.phase === "waves";
      const skull = i % 2 === 0 || i === s.waves;
      html += `<span class="rift-dot${done ? " done" : ""}${cur ? " cur" : ""}${skull ? " skull" : ""}" title="Wave ${i}">${skull ? "☠" : ""}<b>${i}</b></span>`;
    }
    html += `<span class="rift-dot boss${s.phase === "boss" ? " cur" : ""}" title="${esc(s.bossName)}">👑<b>Chefe</b></span>`;
    $("dots").innerHTML = html;
  }

  function updatePanel(s) {
    if (!s) return;
    ensurePanel();
    if (panel.classList.contains("hidden")) showPanel();
    renderDots(s);
    const timerBox = $("timerbox");
    if (s.phase === "countdown") {
      $("title").textContent = "TORRE DO ABISMO";
      $("counts").innerHTML = `<b>${s.waves}</b> waves + <b>chefe</b>`;
      $("timerlabel").textContent = "COMEÇA EM";
      $("timer").textContent = mmss(s.timer);
      $("timerbar").style.width = `${Math.max(0, Math.min(100, (s.timer / Math.max(1, s.interval)) * 100))}%`;
      $("hint").textContent = "Fique dentro do círculo vermelho. Fuja das áreas VERMELHAS, procure as VERDES.";
      timerBox.classList.remove("hidden");
    } else if (s.phase === "waves") {
      $("title").textContent = `WAVE ${s.wave} / ${s.waves}`;
      const nextTxt = s.nextWaveSize ? ` <i>|</i> <b>${s.nextWaveSize}</b> chegam na wave ${s.nextWaveIndex}` : "";
      $("counts").innerHTML = `<b>${s.field}</b> em campo <i>|</i> <b>${s.queue}</b> na fila${nextTxt}`;
      const last = s.wave >= s.waves;
      $("timerlabel").textContent = last ? (s.bossWait > 0 && s.toClear === 0 ? "CHEFE DESPERTA EM" : "ÚLTIMA WAVE") : "PRÓXIMA WAVE EM";
      $("timer").textContent = last ? (s.bossWait > 0 && s.toClear === 0 ? mmss(s.bossWait) : "--:--") : mmss(s.timer);
      $("timerbar").style.width = last ? "0%" : `${Math.max(0, Math.min(100, (s.timer / Math.max(1, s.interval)) * 100))}%`;
      const danger = s.field + s.queue >= s.overflow * 0.75;
      $("hint").innerHTML = danger
        ? `<span class="rift-warn">⚠ Campo quase transbordando (${s.field + s.queue}/${s.overflow})!</span>`
        : (last ? `Derrote <b>${s.toClear}</b> inimigos para despertar o chefe.` : `Derrote <b>${s.toClear}</b> inimigos para antecipar a wave.`);
      timerBox.classList.remove("hidden");
    } else if (s.phase === "boss") {
      $("title").textContent = "CHEFE";
      $("counts").innerHTML = `<b>${s.field}</b> em campo`;
      if (s.boss) {
        $("timerlabel").textContent = s.boss.enraged ? "EM FÚRIA" : "FÚRIA EM";
        $("timer").textContent = s.boss.enraged ? "!!" : mmss(s.boss.enrageIn);
        $("timerbar").style.width = "0%";
      }
      $("hint").textContent = "Áreas VERMELHAS: saia! Áreas VERDES: lugar seguro. Siga a seta verde.";
    }
    if (s.outside > 0) $("hint").innerHTML = `<span class="rift-warn">⚠ VOLTE PARA A ARENA! ${Math.ceil(s.outside)}s</span>`;
    const bossEl = $("boss");
    if (s.boss) {
      bossEl.classList.remove("hidden");
      $("bossname").textContent = `👑 ${s.boss.name}${s.boss.enraged ? " — FÚRIA" : ""}`;
      $("bossbar").style.width = `${Math.max(0, Math.min(100, (s.boss.hp / Math.max(1, s.boss.maxHp)) * 100))}%`;
      $("bosshp").textContent = `${Math.max(0, Math.round(s.boss.hp)).toLocaleString("pt-BR")} / ${Math.round(s.boss.maxHp).toLocaleString("pt-BR")}`;
    } else {
      bossEl.classList.add("hidden");
    }
    $("mods").innerHTML = `<span class="rift-chip good">+${pct(s.rewards.xpPct)} XP</span><span class="rift-chip good">+${pct(s.rewards.lootPct)} loot</span>${s.rewards.dmgPct > 0 ? `<span class="rift-chip good">+${pct(s.rewards.dmgPct)} dano</span>` : ""}${s.mods.map((m) => `<span class="rift-chip bad">${esc(m)}</span>`).join("")}`;
  }

  // ---------------- janela de modificadores ----------------
  function closeModifiers() {
    if (modal) {
      modal.remove();
      modal = null;
    }
  }

  function openModifiers(opts) {
    closeModifiers();
    const cfg = opts.config;
    const chosen = new Set();
    modal = document.createElement("div");
    modal.className = "rift-modal-backdrop";
    modal.innerHTML = `
      <div class="rift-modal" role="dialog" aria-modal="true" aria-labelledby="rift-modal-title">
        <h2 id="rift-modal-title">🗼 Torre do Abismo</h2>
        <p class="rift-sub">${cfg.waves.count} waves difíceis + um chefe com mecânicas próprias. Escolha até <b>${cfg.maxModifiers}</b> modificadores: cada debuff aceito aumenta as recompensas.</p>
        <div class="rift-mod-list"></div>
        <div class="rift-totals"></div>
        <div class="rift-rules">⚠ Falha ao morrer, sair da arena, trocar de mapa ou deixar mais de ${cfg.waves.overflowFail} inimigos acumularem.</div>
        <div class="rift-actions">
          <button type="button" class="rift-btn ghost" data-a="cancel">Agora não <small>(Esc)</small></button>
          <button type="button" class="rift-btn go" data-a="go">Entrar na Torre <small>(Enter)</small></button>
        </div>
        <div class="rift-expire"></div>
      </div>`;
    document.body.appendChild(modal);
    const list = modal.querySelector(".rift-mod-list");
    list.innerHTML = cfg.modifiers.map((m) => {
      const r = m.rewards || {};
      const goods = [];
      if (r.xpPct) goods.push(`+${pct(r.xpPct)} XP`);
      if (r.lootPct) goods.push(`+${pct(r.lootPct)} loot`);
      if (r.dmgPct) goods.push(`+${pct(r.dmgPct)} dano`);
      if (r.relicPts) goods.push(`+${r.relicPts} Relíquia`);
      return `<button type="button" class="rift-mod" data-id="${esc(m.id)}" aria-pressed="false">
        <span class="rift-mod-name">${esc(m.name)}</span>
        <span class="rift-mod-bad">▼ ${esc(m.debuff)}</span>
        <span class="rift-mod-good">▲ ${esc(goods.join(" · "))}</span>
      </button>`;
    }).join("");
    const totalsEl = modal.querySelector(".rift-totals");
    function refresh() {
      const t = opts.totalsFor(Array.from(chosen));
      totalsEl.innerHTML = `<b>Recompensas:</b> <span class="good">+${pct(t.rewards.xpPct)} XP</span> · <span class="good">+${pct(t.rewards.lootPct)} loot</span> · <span class="good">+${pct(t.rewards.dmgPct)} dano</span> · <span class="good">${t.rewards.relicPts} pts de Relíquia${root.AbyssRelics ? ` (${Math.round(root.AbyssRelics.dropChance(t.rewards.relicPts) * 100)}% de chance)` : ""}</span> <small>(${chosen.size}/${cfg.maxModifiers})</small>`;
      list.querySelectorAll(".rift-mod").forEach((b) => {
        const on = chosen.has(b.dataset.id);
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.disabled = !on && chosen.size >= cfg.maxModifiers;
      });
    }
    list.addEventListener("click", (e) => {
      const b = e.target.closest(".rift-mod");
      if (!b) return;
      const id = b.dataset.id;
      if (chosen.has(id)) chosen.delete(id);
      else if (chosen.size < cfg.maxModifiers) chosen.add(id);
      refresh();
    });
    const go = () => { const ids = Array.from(chosen); closeModifiers(); opts.onConfirm(ids); };
    const cancel = () => { closeModifiers(); opts.onCancel(); };
    modal.querySelector("[data-a=go]").addEventListener("click", go);
    modal.querySelector("[data-a=cancel]").addEventListener("click", cancel);
    modal.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
      else if (e.key === "Enter" && !(e.target && e.target.classList && e.target.classList.contains("rift-mod"))) { e.preventDefault(); e.stopPropagation(); go(); }
    });
    const exp = modal.querySelector(".rift-expire");
    const tick = () => {
      if (!modal) return;
      const left = Math.max(0, Math.ceil((opts.expiresAt - Date.now()) / 1000));
      exp.textContent = `A Torre some em ${mmss(left)}`;
      if (left <= 0) { cancel(); return; }
      setTimeout(tick, 500);
    };
    tick();
    refresh();
    setTimeout(() => { const f = modal && modal.querySelector("[data-a=go]"); if (f) f.focus(); }, 30);
  }

  // ---------------- resultado ----------------
  function showResult(r) {
    closeModifiers();
    const el = document.createElement("div");
    el.className = "rift-modal-backdrop";
    const min = Math.floor((r.sec || 0) / 60);
    const sec = (r.sec || 0) % 60;
    el.innerHTML = `
      <div class="rift-modal rift-result ${r.won ? "won" : "lost"}" role="dialog" aria-modal="true">
        <h2>${r.won ? "🏆 Torre Conquistada!" : "💀 A Torre venceu"}</h2>
        <p class="rift-sub">${r.won ? `${esc(r.boss)} foi derrotado.` : esc(r.reason || "")}</p>
        <ul class="rift-res-list">
          <li><span>Wave alcançada</span><b>${r.won ? "Chefe" : r.wave}</b></li>
          <li><span>Inimigos derrotados</span><b>${r.kills}</b></li>
          <li><span>Tempo</span><b>${min}min ${sec}s</b></li>
        </ul>
        ${r.won ? `<div class="rift-relic-drop pending" data-r="relic">🔮 Consultando o servidor sobre a Relíquia…</div>` : ""}
        <div class="rift-actions"><button type="button" class="rift-btn go" data-a="ok">Fechar</button></div>
      </div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelector("[data-a=ok]").addEventListener("click", close);
    el.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); close(); } });
    setTimeout(() => { const b = el.querySelector("[data-a=ok]"); if (b) b.focus(); }, 30);
    return {
      /** Resposta de /api/rift/finish: { relic:{id,duplicate,level}, relics } | { offline:true } | null */
      setRelic(res) {
        const box = el.querySelector("[data-r=relic]");
        if (!box) return;
        box.classList.remove("pending");
        const AR = root.AbyssRelics;
        const rel = res && res.relic;
        const def = rel && AR ? AR.get(rel.id) : null;
        if (res && res.offline) {
          box.innerHTML = "Relíquias só caem com o servidor online.";
        } else if (!res) {
          box.innerHTML = "Não foi possível falar com o servidor agora. Se a Relíquia caiu, ela aparece no Talismã do Abismo quando a conexão voltar.";
        } else if (def) {
          box.classList.add("got");
          box.style.setProperty("--relic-color", def.color || "#ffd54f");
          box.innerHTML = rel.duplicate
            ? `<span class="relic-ico">${esc(def.icon || "✦")}</span><div><b>${esc(def.name)}</b> (repetida)<br/><small>Virou <b>+${rel.essence || 1} Essência do Abismo</b>. Use no Talismã para subir o nível.</small></div>`
            : `<span class="relic-ico">${esc(def.icon || "✦")}</span><div><b>NOVA RELÍQUIA: ${esc(def.name)}</b><br/><small>${esc(AR.describe(def.id, 1))}</small><br/><small>Equipe na Mochila → Talismã do Abismo.</small></div>`;
        } else {
          const pct = AR && res.chance ? ` (${Math.round(res.chance * 100)}%)` : "";
          box.innerHTML = `Nenhuma Relíquia desta vez${pct}. Modificadores aumentam a chance.`;
        }
      }
    };
  }

  function isModalOpen() {
    return Boolean(modal) || Boolean(document.querySelector(".rift-modal-backdrop"));
  }

  root.RiftUI = { showPanel, hidePanel, updatePanel, openModifiers, closeModifiers, showResult, isModalOpen };
}(typeof window !== "undefined" ? window : globalThis));
