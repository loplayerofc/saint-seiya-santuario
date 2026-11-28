"use strict";
/**
 * Mobile — acesso aos sistemas meta (especialmente o botão DESPERTAR).
 * No layout mobile a barra de ícones superior é ocultada (desktop-only), então
 * os sistemas meta (Despertar, Atlas, Campanha, Armadura) precisam de botões
 * no menu "☰ Mais" e serem wired ao MetaUI. Também garante o selo de Marcas e
 * os estilos mobile das janelas/confirmações.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "web-export");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const uiSrc = fs.readFileSync(path.join(ROOT, "js", "ui.js"), "utf8");
const metaSrc = fs.readFileSync(path.join(ROOT, "js", "metaUI.js"), "utf8");
const mobileCss = fs.readFileSync(path.join(ROOT, "css", "mobile.css"), "utf8");

let passed = 0;
function test(name, fn) {
  fn();
  console.log("PASS:", name);
  passed += 1;
}

test("1. Menu mobile 'Mais' tem botão do Despertar (+ Atlas, Campanha, Armadura)", () => {
  assert.ok(/id="m-btn-awakening"[^>]*title="Despertar do Oitavo Sentido \[P\]"/.test(html),
    "botão mobile do Despertar ausente");
  assert.ok(/id="m-btn-atlas"/.test(html), "botão mobile do Atlas ausente");
  assert.ok(/id="m-btn-campaign"/.test(html), "botão mobile da Campanha ausente");
  assert.ok(/id="m-btn-armor"/.test(html), "botão mobile da Armadura ausente");
  assert.ok(/id="m-awakening-badge"/.test(html), "selo de Marcas do Despertar ausente");
});

test("2. Botões mobile são wired ao MetaUI.toggleWindow", () => {
  assert.ok(/el\("m-btn-awakening"\)\?\.addEventListener\("click", \(\) => openMeta\("awakening"\)\)/.test(uiSrc),
    "botão awakening não aberto via MetaUI");
  assert.ok(/el\("m-btn-atlas"\)\?\.addEventListener\("click", \(\) => openMeta\("atlas"\)\)/.test(uiSrc));
  assert.ok(/el\("m-btn-campaign"\)\?\.addEventListener\("click", \(\) => openMeta\("campaign"\)\)/.test(uiSrc));
  assert.ok(/el\("m-btn-armor"\)\?\.addEventListener\("click", \(\) => openMeta\("armor"\)\)/.test(uiSrc));
  assert.ok(/const openMeta = \(key\) => \{[\s\S]*?window\.MetaUI\.toggleWindow\(key\)/.test(uiSrc),
    "openMeta deve chamar MetaUI.toggleWindow");
});

test("3. Desktop mantém o botão do Despertar na barra de ícones", () => {
  assert.ok(/mk\("btn-top-awakening", "✦", "Despertar do Oitavo Sentido \[P\]", \(\) => toggleWindow\("awakening"\)\)/.test(metaSrc),
    "botão desktop do Despertar ausente");
});

test("4. MetaUI atualiza o selo de Marcas no mobile (badge)", () => {
  assert.ok(/function updateMobileBadges\(\)/.test(metaSrc), "updateMobileBadges ausente");
  assert.ok(/document\.getElementById\("m-awakening-badge"\)/.test(metaSrc), "badge não atualizado");
  // Chamado ao renderizar o Despertar e no refresh periódico
  assert.ok((metaSrc.match(/updateMobileBadges\(\);/g) || []).length >= 2,
    "updateMobileBadges deve ser chamado no render e no refresh");
});

test("5. Estilos mobile das janelas meta e do modal de confirmação", () => {
  assert.ok(/body\.layout-mobile \.meta-window/.test(mobileCss), "estilo mobile do meta-window ausente");
  assert.ok(/body\.layout-mobile \.meta-tree-grid/.test(mobileCss), "árvore do Despertar sem estilo mobile");
  assert.ok(/body\.layout-mobile \.meta-btn\.awaken-big/.test(mobileCss), "botão DESPERTAR sem estilo mobile");
  assert.ok(/body\.layout-mobile \.meta-confirm-panel/.test(mobileCss), "confirm do ritual sem estilo mobile");
  assert.ok(/body\.layout-mobile \.meta-preview-cols/.test(mobileCss), "preview do ritual sem coluna única mobile");
  assert.ok(/body\.layout-mobile \.mobile-more-menu/.test(mobileCss), "menu 'Mais' sem estilo mobile");
});

test("6. Taxa base de XP melhorada (XP_RATE_MULT > 1)", () => {
  const cfgSrc = fs.readFileSync(path.join(ROOT, "js", "config.js"), "utf8");
  const m = cfgSrc.match(/XP_RATE_MULT:\s*([\d.]+)/);
  assert.ok(m, "XP_RATE_MULT ausente");
  assert.ok(Number(m[1]) > 1, `XP_RATE_MULT deve ser > 1 (got ${m[1]})`);
});

test("7. Barra de navegação entre abas existe e sincroniza a aba ativa", () => {
  // A barra é criada na janela meta com botões de cada sistema
  assert.ok(/data-meta-nav="\$\{key\}"/.test(metaSrc), "barra de navegação ausente");
  assert.ok(/data-meta-tab="\$\{k\}"/.test(metaSrc), "botões de aba na navegação ausentes");
  assert.ok(/function syncMetaNav/.test(metaSrc), "syncMetaNav ausente");
  // Troca de aba fecha as demais e abre a clicada
  assert.ok(/function switchMetaTab/.test(metaSrc), "switchMetaTab ausente");
  assert.ok(/btn\.dataset\.metaTab === activeKey/.test(metaSrc), "sincronização da aba ativa ausente");
  assert.ok(/root\.querySelectorAll\("\[data-meta-tab\]"\)/.test(metaSrc), "atalhos da nav não vinculados");
});

test("8. Barra de ações fixa (foot) com o botão do Despertar", () => {
  assert.ok(/data-meta-foot="\$\{key\}"/.test(metaSrc), "barra de ações fixa ausente");
  assert.ok(/function renderActionFoot/.test(metaSrc), "renderActionFoot ausente");
  // O botão de Despertar foi movido para a barra fixa
  assert.ok(/renderActionFoot\("awakening"/.test(metaSrc), "barra de ação do Despertar ausente");
  assert.ok(/id="btn-awaken-now"/.test(metaSrc), "botão de Despertar na barra ausente");
  // Renderiza ações nas outras abas (Campanha/Atlas/Armadura)
  assert.ok(/renderActionFoot\("campaign"/.test(metaSrc), "barra de ação da Campanha ausente");
  assert.ok(/renderActionFoot\("atlas"/.test(metaSrc), "barra de ação do Atlas ausente");
  assert.ok(/renderActionFoot\("armor"/.test(metaSrc), "barra de ação da Armadura ausente");
});

test("9. Estilos mobile/desktop da barra de navegação e da barra de ações", () => {
  const metaCss = fs.readFileSync(path.join(ROOT, "css", "meta.css"), "utf8");
  assert.ok(/\.meta-win-nav/.test(metaCss), "estilo da barra de navegação ausente");
  assert.ok(/\.meta-nav-tab\.active/.test(metaCss), "estilo da aba ativa ausente");
  assert.ok(/\.meta-win-foot/.test(metaCss), "estilo da barra de ações ausente");
  assert.ok(/\.meta-foot-btn/.test(metaCss), "estilo dos botões da barra de ações ausente");
  // Mobile: nav e foot adaptam para uma coluna/toque grande
  assert.ok(/body\.layout-mobile \.meta-win-nav/.test(mobileCss), "estilo mobile da nav ausente");
  assert.ok(/body\.layout-mobile \.meta-win-foot/.test(mobileCss), "estilo mobile do foot ausente");
  assert.ok(/body\.layout-mobile \.meta-foot-btn\.meta-foot-awaken/.test(mobileCss), "botão Despertar na barra sem estilo mobile");
});

test("10. RENDER DISPACH (causa do Despertar travado): renderWindow existe e despacha para cada aba", () => {
  // O toggleWindow chama renderWindow(key); sem essa função definida a janela
  // do Despertar (e as demais) nunca renderiza o corpo e o botão fica travado.
  assert.ok(/function renderWindow/.test(metaSrc), "renderWindow não definido — Despertar ficará travado");
  assert.ok(/renderWindow\(key\)/.test(metaSrc), "toggleWindow não chama renderWindow");
  assert.ok(/if \(key === "awakening"\) renderAwakening\(\)/.test(metaSrc), "renderWindow não despacha para Despertar");
  assert.ok(/if \(key === "atlas"\) renderAtlas\(\)/.test(metaSrc), "renderWindow não despacha para Atlas");
  assert.ok(/if \(key === "campaign"\) renderCampaign\(\)/.test(metaSrc), "renderWindow não despacha para Campanha");
  assert.ok(/if \(key === "armor"\) renderArmor\(\)/.test(metaSrc), "renderWindow não despacha para Armadura");
});

test("11. Cluster de combate mobile tem os 6 slots (sem esconder especial 2 e suprema atrás de paginação)", () => {
  const cluster = html.slice(html.indexOf('id="mobile-combat-cluster"'), html.indexOf("</div>", html.indexOf('id="mobile-combat-cluster"')));
  for (let i = 0; i < 6; i++) {
    assert.ok(new RegExp(`class="touch-skill-btn[^"]*" data-skill="${i}"`).test(cluster), `botão mobile do slot ${i} ausente`);
    assert.ok(cluster.includes(`id="m-cd-${i}"`), `rótulo de recarga m-cd-${i} ausente`);
  }
  assert.ok(/function mobileSkillsPerPage\(\)/.test(uiSrc), "paginação deve usar a quantidade real de botões");
  assert.ok(!/baseIdx = mobileSkillPage \* 4/.test(uiSrc), "paginação fixa de 4 ainda presente");
  assert.ok(/grid-template-columns: repeat\(3, 50px\) 62px/.test(mobileCss), "grade 3 + ataque");
  assert.ok(/\.touch-atk-btn \{\s*grid-column: 4;/.test(mobileCss), "ataque na 4ª coluna");
});

console.log(`\n${passed} testes de mobile/meta aprovados.`);
