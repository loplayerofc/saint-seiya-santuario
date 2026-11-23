/**
 * Atalhos das habilidades — configuração central e editável.
 *
 * O mesmo módulo alimenta:
 *  - a numeração exibida na barra de habilidades (UI);
 *  - o leitor de teclado do motor (engine.js);
 *  - o editor de atalhos nas Configurações.
 *
 * Assim a numeração nunca mais fica "solta" da tecla real de disparo.
 */
window.SkillKeybinds = (function () {
  const STORAGE_KEY = "ss_skill_hotkeys_v1";
  const SLOT_COUNT = 12;
  const DEFAULT_CODES = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"];

  const LABEL_OVERRIDES = {
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backslash: "\\",
    Backquote: "`",
    Space: "Espaço",
    Tab: "Tab",
    Enter: "Enter",
    Escape: "Esc",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    ShiftLeft: "Shift",
    ShiftRight: "Shift",
    ControlLeft: "Ctrl",
    ControlRight: "Ctrl",
    AltLeft: "Alt",
    AltRight: "Alt",
    NumpadAdd: "Num+",
    NumpadSubtract: "Num-",
    NumpadMultiply: "Num*",
    NumpadDivide: "Num/",
    NumpadEnter: "NumEnter"
  };

  let codes = loadCodes();
  const listeners = [];

  function labelFromCode(code) {
    if (!code) return "";
    if (LABEL_OVERRIDES[code]) return LABEL_OVERRIDES[code];
    let m = /^Digit(\d)$/.exec(code);
    if (m) return m[1];
    m = /^Numpad(\d)$/.exec(code);
    if (m) return "Num" + m[1];
    m = /^Key([A-Z])$/.exec(code);
    if (m) return m[1];
    m = /^F(\d{1,2})$/.exec(code);
    if (m) return "F" + m[1];
    return String(code).replace(/^(Intl)?(Backslash|Quote|Comma|Period|Slash|Semicolon|Bracket)/, "$2");
  }

  function normalizeCodes(list) {
    const out = [];
    for (let i = 0; i < SLOT_COUNT; i++) {
      const fallback = DEFAULT_CODES[i] || DEFAULT_CODES[DEFAULT_CODES.length - 1];
      const code = list && typeof list[i] === "string" && list[i] ? list[i] : fallback;
      out.push(code);
    }
    return out;
  }

  function loadCodes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return normalizeCodes(DEFAULT_CODES);
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return normalizeCodes(parsed);
      if (parsed && Array.isArray(parsed.keys)) return normalizeCodes(parsed.keys);
    } catch (_) {}
    return normalizeCodes(DEFAULT_CODES);
  }

  function saveCodes() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
    } catch (_) {}
  }

  function notify(reason) {
    listeners.slice().forEach((cb) => {
      try {
        cb({ reason, keys: getSnapshot() });
      } catch (_) {}
    });
  }

  function getSnapshot() {
    return codes.map((code, i) => ({ slot: i, code, label: labelFromCode(code) }));
  }

  function getCode(slot) {
    return codes[slot] || "";
  }

  function getLabel(slot) {
    return labelFromCode(codes[slot]) || String(slot + 1);
  }

  function getSlotCount() {
    return SLOT_COUNT;
  }

  function indexOfCode(code) {
    if (!code) return -1;
    return codes.indexOf(code);
  }

  function setCode(slot, code, opts = {}) {
    if (slot < 0 || slot >= SLOT_COUNT || !code) return { ok: false, reason: "invalid" };
    const existing = codes.indexOf(code);
    if (existing !== -1 && existing !== slot) {
      if (opts.swap !== false) {
        // Troca as teclas entre os dois slots para nunca duplicar atalhos.
        const prev = codes[slot];
        codes[existing] = prev;
      } else {
        return { ok: false, reason: "duplicate", slot: existing };
      }
    }
    codes[slot] = code;
    saveCodes();
    notify("set");
    return { ok: true, slot, code, label: labelFromCode(code), swappedWith: existing };
  }

  function resetKeys() {
    codes = normalizeCodes(DEFAULT_CODES);
    saveCodes();
    notify("reset");
    return getSnapshot();
  }

  function resetSlot(slot) {
    if (slot < 0 || slot >= SLOT_COUNT) return false;
    codes[slot] = DEFAULT_CODES[slot] || DEFAULT_CODES[DEFAULT_CODES.length - 1];
    saveCodes();
    notify("reset-slot");
    return true;
  }

  /** Códigos plausíveis para um evento de teclado (layout-independente). */
  function eventCodeCandidates(e) {
    const list = [];
    if (e.code) list.push(e.code);
    const key = typeof e.key === "string" ? e.key : "";
    if (/^\d$/.test(key)) {
      list.push("Digit" + key);
      list.push("Numpad" + key);
    } else if (/^[a-zA-Z]$/.test(key)) {
      list.push("Key" + key.toUpperCase());
    } else {
      const map = {
        "-": "Minus",
        "=": "Equal",
        "+": "Equal",
        "[": "BracketLeft",
        "]": "BracketRight",
        ";": "Semicolon",
        "'": "Quote",
        ",": "Comma",
        ".": "Period",
        "/": "Slash",
        "\\": "Backslash",
        "`": "Backquote",
        " ": "Space"
      };
      if (map[key]) list.push(map[key]);
    }
    return list;
  }

  /** Índice do slot cuja tecla corresponde ao evento (-1 se nenhum). */
  function resolve(e) {
    if (!e || e.altKey || e.ctrlKey || e.metaKey) return -1;
    const candidates = eventCodeCandidates(e);
    for (const candidate of candidates) {
      const idx = codes.indexOf(candidate);
      if (idx !== -1) return idx;
    }
    return -1;
  }

  /** Código normalizado para gravar ao editar atalhos (ignora modificadores puros). */
  function codeFromEvent(e) {
    if (!e) return "";
    const candidates = eventCodeCandidates(e);
    const code = candidates[0] || "";
    if (!code) return "";
    if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(code)) return "";
    if (code === "Tab") return ""; // reservado para alternar alvos
    return code;
  }

  function keyLabelFromEvent(e) {
    const code = codeFromEvent(e);
    return code ? labelFromCode(code) : "";
  }

  function onChange(cb) {
    if (typeof cb !== "function") return () => {};
    listeners.push(cb);
    return () => {
      const idx = listeners.indexOf(cb);
      if (idx !== -1) listeners.splice(idx, 1);
    };
  }

  return {
    SLOT_COUNT,
    DEFAULT_CODES: DEFAULT_CODES.slice(),
    getSnapshot,
    getCode,
    getLabel,
    getSlotCount,
    setCode,
    resetKeys,
    resetSlot,
    resolve,
    codeFromEvent,
    keyLabelFromEvent,
    indexOfCode,
    labelFromCode,
    onChange
  };
})();
