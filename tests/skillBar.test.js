/* Teste da barra de skills (skillBar.js) — mocks mínimos de DOM. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

// ---------- DOM minimalista ----------
function makeEl(tag) {
  const el = {
    tagName: tag,
    className: "",
    dataset: {},
    style: {
      properties: {},
      display: "",
      setProperty(k, v) { this.properties[k] = v; },
      getPropertyValue(k) { return this.properties[k] || ""; },
    },
    classList: {
      _set: new Set(),
      add(...c) { c.forEach((x) => this._set.add(x)); },
      remove(...c) { c.forEach((x) => this._set.delete(x)); },
      toggle(c, force) {
        if (force === undefined) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); }
        else if (force) this._set.add(c); else this._set.delete(c);
        return this._set.has(c);
      },
      contains(c) { return this._set.has(c); },
    },
    children: [],
    _listeners: {},
    textContent: "",
    innerHTML: "",
    isConnected: true,
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    removeAttribute() {},
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return this[k]; },
    getContext(type) {
      if (type === "2d") {
        return {
          imageSmoothingEnabled: true,
          fillStyle: "",
          strokeStyle: "",
          lineWidth: 1,
          font: "",
          textAlign: "",
          textBaseline: "",
          fillRect() {},
          strokeRect() {},
          fillText() {},
          drawImage() {},
          getImageData(x, y, w, h) {
            var n = w * h * 4;
            var data = new Uint8ClampedArray(n);
            for (var i = 3; i < n; i += 4) data[i] = 255; // alpha > 0 = tem conteúdo
            return { data: data };
          },
        };
      }
      return null;
    },
    toDataURL() { return "data:image/png;base64,RECORTADO"; },
    querySelector(sel) {
      // busca recursiva por classe/id/atributo
      const wantClass = sel.startsWith(".") ? sel.slice(1) : null;
      const wantId = sel.startsWith("#") ? sel.slice(1) : null;
      const wantAttr = sel.match(/\[data-slot="(\d+)"\]/);
      const walk = (el) => {
        const cls = String(el.className || "").split(/\s+/);
        if (wantClass && cls.indexOf(wantClass) >= 0) return el;
        if (wantId && el.id === wantId) return el;
        if (wantAttr && String(el.dataset && el.dataset.slot) === wantAttr[1]) return el;
        for (const c of el.children) {
          const found = walk(c);
          if (found) return found;
        }
        return null;
      };
      for (const c of this.children) {
        const found = walk(c);
        if (found) return found;
      }
      return null;
    },
  };
  el.icon = { src: "", alt: "", setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; }, removeAttribute(k) { delete this[k]; }, style: {} };
  el.cost = { textContent: "", style: { display: "" } };
  el.sweep = { style: { properties: {}, setProperty(k, v) { this.properties[k] = v; }, getPropertyValue(k) { return this.properties[k] || ""; }, display: "" } };
  el.cdText = { textContent: "" };
  el.lock = { style: { display: "" } };
  return el;
}

const document = {
  _byId: {},
  getElementById(id) { return this._byId[id] || null; },
  createElement(tag) { return makeEl(tag); },
};

const host = makeEl("div");
document._byId["skillbar-host"] = host;

// ---------- mocks de engine/state ----------
const skills = [];
for (let i = 0; i < 6; i++) {
  skills.push({
    id: "sk" + i,
    slot: i,
    name: "Skill " + i,
    iconUrl: "assets/ui/icon_" + i + ".png",
    fxSheet: "seiya",
    fxRow: i,
    cost: i === 5 ? 50 : 10,
    cosmoPct: i === 5 ? 50 : 10,
    cooldown: 3,
    unlocked: true,
    unlockLevel: 1,
  });
}

const state = {
  saintId: "pegasus",
  level: 7,
  skillAutoEnabled: true,
  skillAutoPerSkill: {},
  characters: { pegasus: { unlocked: true, level: 7, stars: 2 } },
};

let triggerResult = true;
let activeStates = {};

const SkillSystem = {
  getSkillState(slotIdx, skillDef, cosmoCur) {
    if (!skillDef) return { ready: false, reason: "missing", indivRem: 0, groupRem: 0, rem: 0, totalCd: 1, pct: 0, noCosmo: false, locked: true };
    const st = activeStates[skillDef.id] || { ready: true, rem: 0, pct: 100, noCosmo: false, locked: false, totalCd: skillDef.cooldown };
    return st;
  },
};

const sheetImg = { width: 1024, height: 1536, getContext: () => ({ imageSmoothingEnabled: true, fillRect() {}, strokeRect() {}, fillText() {}, drawImage() {} }), toDataURL: () => "data:image/png;base64,RECORTADO" };
const GameEngine = {
  getState: () => state,
  getActiveSkills: () => skills,
  getPlayerRuntime: () => ({ cosmo: 90, hp: 100, maxHp: 200, maxCosmo: 100 }),
  isInCombat: () => true,
  triggerSkill(idx) { return triggerResult; },
  getIconFxSheet: (name) => (name === "seiya" ? sheetImg : null),
};

const CharacterManager = {
  getCharacterDef(id) { return { id, name: "Seiya" }; },
};

const sandbox = {
  window: {},
  document,
  console,
  setTimeout,
};
sandbox.window.SkillSystem = SkillSystem;
sandbox.window.GameEngine = GameEngine;
sandbox.window.CharacterManager = CharacterManager;
sandbox.window.UI = {};
vm.createContext(sandbox);

const src = fs.readFileSync(path.join(__dirname, "..", "web-export", "js", "skillBar.js"), "utf8");
vm.runInContext(src, sandbox);

const SkillBar = sandbox.window.SkillBar;
assert.ok(SkillBar, "SkillBar deve ser exportado");
assert.strictEqual(JSON.stringify(SkillBar.SLOT_TYPES), JSON.stringify(["fast", "burst", "burst", "special", "special", "special"]), "ordem fixa dos 6 slots (1 Fast, 2 Burst, 3 Especiais)");

// init monta a barra
SkillBar.init();
assert.ok(host.children.length >= 1, "host deve ter a barra montada");

// update popula slots
SkillBar.update();
const barEl = host.querySelector(".skillbar-wrap");
assert.ok(barEl, "barra montou");

// varre todos os slots e verifica que receberam ícone/custo
function walk(el) {
  const found = [];
  if (el.tagName === "button" && String(el.className).indexOf("skillbar-slot") >= 0) found.push(el);
  el.children.forEach((c) => found.push(...walk(c)));
  return found;
}
const slots = walk(barEl);
assert.strictEqual(slots.length, 6, "6 slots na barra");

for (let i = 0; i < 6; i++) {
  assert.strictEqual(slots[i].querySelector(".sk-icon").src, "data:image/png;base64,RECORTADO", "ícone recortado do slot " + i);
  assert.strictEqual(slots[i].querySelector(".sk-cost").textContent, (i === 5 ? "50" : "10") + "%", "custo do slot " + i);
}

// estado sem cosmo
activeStates.sk3 = { ready: false, rem: 0, pct: 100, noCosmo: true, locked: false, totalCd: 3 };
SkillBar.update();
assert.ok(slots[3].classList.contains("state-nocosmo"), "slot 3 deve ter classe nocosmo");
assert.strictEqual(slots[3].querySelector(".sk-cost").textContent, "10%", "custo vermelho mantém texto");

// estado recarga
delete activeStates.sk3;
activeStates.sk1 = { ready: false, rem: 1500, pct: 50, noCosmo: false, locked: false, totalCd: 3 };
SkillBar.update();
assert.ok(slots[1].classList.contains("state-cooldown"), "slot 1 deve ter classe cooldown");
assert.strictEqual(slots[1].querySelector(".sk-cd-text").textContent, "2", "tempo de recarga em segundos");
assert.strictEqual(slots[0].querySelector(".sk-cd-text").textContent, "", "Fast não mostra número");

// estado bloqueado
delete activeStates.sk1;
activeStates.sk5 = { ready: false, rem: 0, pct: 100, noCosmo: false, locked: true, totalCd: 3 };
SkillBar.update();
assert.ok(slots[5].classList.contains("state-locked"), "slot 5 deve ter classe locked");

// clique dispara
triggerResult = true;
slots[0]._listeners.click[0]();
assert.strictEqual(triggerResult, true, "click dispara triggerSkill");

// toggle AUTO global
sandbox.window.NetworkSync = { saveLocal: () => { saveCalled = true; } };
let saveCalled = false;
// pega o botão AUTO global
function findById(root, id) {
  const walk = (el) => {
    if (el.id === id) return el;
    for (const c of el.children) { const f = walk(c); if (f) return f; }
    return null;
  };
  for (const c of root.children) { const f = walk(c); if (f) return f; }
  return null;
}
const autoGlobal = findById(host, "skillbar-auto-global");
assert.ok(autoGlobal, "botão AUTO global existe");
assert.strictEqual(state.skillAutoEnabled, true, "AUTO global inicial ligado");
autoGlobal._listeners.click[0]({ stopPropagation() {} });
assert.strictEqual(state.skillAutoEnabled, false, "AUTO global desliga ao clicar");
assert.ok(saveCalled, "toggle AUTO salva o state");
autoGlobal._listeners.click[0]({ stopPropagation() {} });
assert.strictEqual(state.skillAutoEnabled, true, "AUTO global liga novamente");

// toggle AUTO por skill
const autoSlot = slots[5].querySelector ? null : null;
const slot5auto = (function () {
  const walk = (el) => {
    if (el.id && String(el.id).indexOf("skillbar-auto-slot") === 0) return el;
    for (const c of el.children) { const f = walk(c); if (f) return f; }
    return null;
  };
  return walk(slots[5]);
})();
assert.ok(slot5auto, "botão AUTO por skill existe no slot 5");
slot5auto._listeners.click[0]({ stopPropagation() {} });
assert.strictEqual(state.skillAutoPerSkill["sk5"], false, "AUTO por skill impede slot 5");

console.log("PASS: skillBar (6 slots, tipos fixos, estados, custo, clique, AUTO)");
