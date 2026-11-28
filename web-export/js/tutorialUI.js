window.TutorialUI = (function () {
  const STEPS = [
    {
      badge: "Etapa 1 de 7 • Fundamentos",
      title: "Controles, Combate & Poções",
      icon: "assets/ui/seiya_portrait.png",
      summary: "Domine a movimentação, golpes cósmicos e sobrevivência antes de entrar nas batalhas.",
      whatToDo: [
        "<b>Movimento:</b> Use <b>WASD / Setas</b> (ou o Joystick no mobile) para explorar o Santuário.",
        "<b>Ataque & Habilidades:</b> Aperte <b>Espaço</b> (ou toque em Atacar) e use as teclas <b>1 a 6</b> para disparar as 6 técnicas (1 rápida, 2 burst, 2 especiais e a suprema), como o Meteoro de Pégaso como o Meteoro de Pégaso.",
        "<b>Poções (HP e Cosmo):</b> Use as poções da barra inferior em emergências — elas recuperam <b>% da sua Vida e Cosmo</b>."
      ],
      importance: "Sem controlar suas poções e habilidades, monstros de nível mais alto podem derrubá-lo rapidamente. Fora de combate, sua regeneração percentual passiva recupera HP e Cosmo sozinha."
    },
    {
      badge: "Etapa 2 de 7 • Treinamento",
      title: "Trainers do Santuário & Skills",
      icon: "assets/ui/icon_sword.png",
      summary: "Sua força real não vem só do Level — vem do seu treino nos bonecos do Santuário.",
      whatToDo: [
        "Vá até a ala oeste do <b>Santuário de Atena</b> (ou clique em <b>🎯 Ir aos Trainers</b> na janela de Skills).",
        "Ataque os <b>Trainers</b> usando ataques básicos e habilidades para treinar <b>Combate</b>, <b>Vel. de Ataque</b>, <b>Magic Level</b>, <b>Defesa (Shield)</b> e <b>Esquiva</b>.",
        "Permaneça próximo ao Trainer para praticar defesa e esquiva no sparring automático sem risco de morrer."
      ],
      importance: "Treinar nos <b>Trainers é muito mais rápido</b> do que em monstros comuns e multiplica seu dano físico, velocidade dos golpes, dano mágico, bloqueio e chance de desvio."
    },
    {
      badge: "Etapa 3 de 7 • História & Missões",
      title: "NPCs do Santuário & Quests",
      icon: "assets/ui/icon_quests.png",
      summary: "Os aliados de Atena guiam sua jornada e financiam seus primeiros equipamentos.",
      whatToDo: [
        "Aproxime-se de <b>Atena, Marin, Shina, Kiki e Mu de Áries</b> e aperte <b>F</b> (ou toque no aviso de conversa).",
        "Abra o painel de <b>Quests (tecla Q)</b> para acompanhar suas missões principais, diárias e semanais."
      ],
      importance: "As Quests entregam <b>Ouro, XP bônus e recompensas garantidas</b> que aceleram sua subida pelos primeiros mapas sem travar."
    },
    {
      badge: "Etapa 4 de 7 • Equipamentos",
      title: "Ferraria de Mu de Áries & Armaduras",
      icon: "assets/ui/icon_craft.png",
      summary: "Monstros derrubam materiais de forja para construir Armaduras das Constelações.",
      whatToDo: [
        "Colete materiais caçando e depois fale com <b>Mu de Áries</b> (ou aperte <b>K</b> perto da Ferraria).",
        "Forje na ordem: <b>Dragão (Nv.100) → Cisne (Nv.200) → Andrômeda (Nv.300) → Unicórnio (Nv.400) → Leão Menor (Nv.500) → Fênix (Nv.550)</b>.",
        "Use a <b>Transmutação (3 → 1)</b> e melhore a raridade das peças para extrair ainda mais poder."
      ],
      importance: "Equipar <b>2, 3 e 5 peças</b> do mesmo conjunto ativa bônus poderosos de Ataque, Defesa, regeneração em % e efeitos temáticos indispensáveis nas Doze Casas, Asgard e Elísios."
    },
    {
      badge: "Etapa 5 de 7 • Evolução",
      title: "Cavaleiros, Fragmentos & Estrelas (★1–★7)",
      icon: "assets/ui/icon_saint.png",
      summary: "Além de Pégaso, outros Cavaleiros lendários podem ser despertados.",
      whatToDo: [
        "Derrote chefes, cumpra metas de <b>500 abates</b> e cace em zonas avançadas (<b>Mapa 500+</b>) para juntar <b>Fragmentos</b>.",
        "Abra o menu <b>Cavaleiro (C)</b> para desbloquear novos heróis e evoluir suas estrelas de <b>Bronze ★1 até Ouro ★7</b>."
      ],
      importance: "Cada novo Cavaleiro traz um kit único de habilidades e cada estrela multiplicada eleva drasticamente seu HP, Ataque e Defesa base."
    },
    {
      badge: "Etapa 6 de 7 • Mundo & Automação",
      title: "Portais, Regiões (Nv.1–600) & Auto-Bot",
      icon: "assets/ui/icon_map.png",
      summary: "Explore 7 regiões abertas e use o Bot Inteligente para farmar com segurança.",
      whatToDo: [
        "Use os <b>Portais</b> ou o <b>Mapa Mundial (M)</b> para viajar conforme seu nível cresce (Santuário, Doze Casas, Asgard, Poseidon, Elísios...).",
        "Ative o <b>Bot de Caça</b> e configure a % de uso de poções, rotação automática de skills e prioridade em Chefes."
      ],
      importance: "O Bot automatiza o farm contínuo enquanto você acompanha, mas <b>lembre-se</b>: configure as poções corretamente antes de entrar em mapas mais perigosos!"
    },
    {
      badge: "Etapa 7 de 7 • Comunidade & Glória",
      title: "Save na Nuvem, Chat & 6 Rankings Globais",
      icon: "assets/ui/icon_trophy.png",
      summary: "Sua jornada fica segura no servidor e registrada nos rankings oficiais.",
      whatToDo: [
        "Com sua conta logada, o jogo salva na nuvem automaticamente a cada <b>15 segundos</b> e calcula recompensas offline ao retornar.",
        "Participe do <b>Chat (Geral, Help e Trocas)</b> e acompanhe sua colocação nos <b>6 Rankings Globais</b> (no menu Quests/Ranking e no Portal).",
        "Dispute o topo em: <b>Level, Magic Level, Vel. de Ataque, Combate, Defesa (Shield) e Esquiva</b>!"
      ],
      importance: "Agora você conhece todos os sistemas do Santuário. Conclua este treinamento para liberar o jogo e iniciar sua lenda!"
    }
  ];

  let state = null;
  let active = false;
  let forced = false;
  let stepIdx = 0;

  function el(id) {
    return document.getElementById(id);
  }

  function isActive() {
    return active;
  }

  function render() {
    const step = STEPS[stepIdx] || STEPS[0];
    const badgeEl = el("tut-step-badge");
    const titleEl = el("tut-step-title");
    const iconEl = el("tut-step-icon");
    const summaryEl = el("tut-step-summary");
    const listEl = el("tut-step-list");
    const impEl = el("tut-step-importance");
    const fillEl = el("tut-progress-fill");
    const dotsEl = el("tut-step-dots");
    const prevBtn = el("tut-btn-prev");
    const nextBtn = el("tut-btn-next");
    const lockNote = el("tut-lock-note");

    if (badgeEl) badgeEl.textContent = step.badge;
    if (titleEl) titleEl.textContent = step.title;
    if (iconEl) iconEl.src = step.icon;
    if (summaryEl) summaryEl.textContent = step.summary;
    if (listEl) {
      listEl.innerHTML = step.whatToDo.map((item) => `<li>${item}</li>`).join("");
    }
    if (impEl) impEl.innerHTML = step.importance;

    const pct = ((stepIdx + 1) / STEPS.length) * 100;
    if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;

    if (dotsEl) {
      dotsEl.innerHTML = STEPS.map((_, i) =>
        `<span class="tut-dot ${i < stepIdx ? "done" : (i === stepIdx ? "active" : "")}"></span>`
      ).join("");
    }

    if (prevBtn) {
      prevBtn.disabled = stepIdx === 0;
      prevBtn.style.visibility = stepIdx === 0 ? "hidden" : "visible";
    }

    const isLast = stepIdx === STEPS.length - 1;
    if (nextBtn) {
      nextBtn.textContent = isLast
        ? "⚔️ Concluir Tutorial e Entrar no Santuário!"
        : "Próximo Passo →";
      nextBtn.classList.toggle("tut-finish-btn", isLast);
    }

    if (lockNote) {
      lockNote.textContent = forced
        ? "🔒 Treinamento inicial obrigatório: avance até a Etapa 7 para liberar sua conta no Santuário."
        : "📖 Modo revisão: leia os passos ou feche ao concluir.";
    }
  }

  function open(targetState, isForced = false) {
    state = targetState || state;
    forced = Boolean(isForced);
    active = true;
    stepIdx = 0;

    // Pausa o bot durante o tutorial para evitar morte antes do jogador ler
    if (state && window.BotManager && window.BotManager.stop) {
      try { window.BotManager.stop(); } catch (_) {}
    }

    const modal = el("modal-tutorial");
    const closeBtn = el("tut-btn-close-review");
    if (closeBtn) closeBtn.classList.toggle("hidden", forced);
    if (modal) {
      modal.classList.remove("hidden");
      render();
    }
  }

  function finish() {
    active = false;
    if (state) {
      state.tutorialCompleted = true;
      if (window.NetworkSync && window.NetworkSync.saveProgress) {
        window.NetworkSync.saveProgress(state, true);
      }
    }
    el("modal-tutorial")?.classList.add("hidden");
    if (window.GameLog) {
      window.GameLog("Tutorial concluído! Bem-vindo ao Santuário de Atena.", "info");
    }
  }

  function bindOnce() {
    const prevBtn = el("tut-btn-prev");
    const nextBtn = el("tut-btn-next");
    const closeBtn = el("tut-btn-close-review");
    if (prevBtn && !prevBtn.dataset.bound) {
      prevBtn.dataset.bound = "1";
      prevBtn.addEventListener("click", () => {
        if (stepIdx > 0) {
          stepIdx -= 1;
          render();
        }
      });
    }
    if (nextBtn && !nextBtn.dataset.bound) {
      nextBtn.dataset.bound = "1";
      nextBtn.addEventListener("click", () => {
        if (stepIdx < STEPS.length - 1) {
          stepIdx += 1;
          render();
        } else {
          finish();
        }
      });
    }
    if (closeBtn && !closeBtn.dataset.bound) {
      closeBtn.dataset.bound = "1";
      closeBtn.addEventListener("click", () => {
        if (!forced) {
          active = false;
          el("modal-tutorial")?.classList.add("hidden");
        }
      });
    }
  }

  function init(initialState) {
    state = initialState;
    bindOnce();
  }

  function maybeStart(initialState) {
    init(initialState);
    if (initialState && !initialState.tutorialCompleted) {
      open(initialState, true);
      return true;
    }
    return false;
  }

  return {
    init,
    maybeStart,
    open,
    isActive
  };
})();
