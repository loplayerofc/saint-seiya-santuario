"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p));
function pngSize(p) {
  const b = read(p);
  assert.strictEqual(b.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", p);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

(async () => {
  const spritePipeline = fs.readFileSync(path.join(root, "scripts/build_openworld_assets.py"), "utf8");
  assert.match(spritePipeline, /tight\.resize\(\(nw, nh\), Image\.Resampling\.NEAREST\)/,
    "o pipeline de sprites deve usar nearest-neighbor para não borrar pixels");
  assert.doesNotMatch(spritePipeline, /tight\.resize\(\(nw, nh\), Image\.Resampling\.LANCZOS\)/,
    "o pipeline de sprites não pode suavizar as bordas da pixel art");
  for (const n of ["pegasus", "dragon", "cygnus", "andromeda", "phoenix"]) {
    assert.deepStrictEqual(pngSize(`web-export/assets/remake/personagens/${n}.png`), [384, 384]);
    assert.deepStrictEqual(pngSize(`web-export/assets/remake/auras/${n}.png`), [1024, 1024]);
  }
  for (const n of ["seiya", "dragon", "cygnus", "andromeda", "phoenix"]) {
    assert.deepStrictEqual(pngSize(`web-export/assets/remake/habilidades/${n}.png`), pngSize(`web-export/assets/sprites/${n}_fx_sheet.png`));
  }
  for (const [name, old] of [["biomas", "biome_tiles_64"], ["terreno", "terrain_atlas_64"], ["objetos", "props_atlas_64"]]) {
    assert.deepStrictEqual(pngSize(`web-export/assets/remake/mapa/${name}.png`), pngSize(`web-export/assets/tiles/${old}.png`));
  }
  assert.deepStrictEqual(pngSize("web-export/assets/remake/mapa/mercado.png"), [256, 256]);
  assert.deepStrictEqual(pngSize("web-export/assets/remake/mapa/relogio.png"), [256, 256]);
  assert.deepStrictEqual(pngSize("web-export/assets/remake/mapa/templos.png"), [1536, 768]);
  for (const n of ["pegasus", "dragon", "cygnus", "phoenix"]) {
    assert.deepStrictEqual(read(`remake/sprites-personagens/${n}.png`), read(`web-export/assets/sprites/saints/${n}.png`));
  }
  const originalFiles = ["mapas", "personagens", "habilidades", "auras_buffs"].reduce((n, dir) => n + fs.readdirSync(path.join(root, "remake/fontes", dir)).filter((f) => f.endsWith(".webp")).length, 0);
  assert.strictEqual(originalFiles, 47);
  console.log("PASS: grades, cópias originais e 47 folhas preservadas");

  const code = read("web-export/js/main.js").toString().replace(
    '  window.addEventListener("DOMContentLoaded", bootstrap);',
    '  window.__testLoadAssets = loadAllAssetsProgressively;'
  );
  async function run(failRemake) {
    const urls = [];
    const window = { SSConfig: {} };
    const context = vm.createContext({
      window,
      document: { getElementById: () => null },
      console: { warn() {}, error() {}, log() {} },
      fetch: async (url) => {
        urls.push(url);
        if (failRemake && url.includes("assets/remake/")) return { ok: false };
        return { ok: true, headers: { get: () => null }, blob: async () => ({}) };
      },
      Image: class { async decode() {} },
      URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} }
    });
    vm.runInContext(code, context);
    const loaded = await window.__testLoadAssets();
    return { loaded, urls };
  }
  const modern = await run(false);
  assert.ok(modern.loaded.saints.pegasus);
  assert.ok(modern.loaded.fxSheets.dragon);
  assert.ok(modern.urls.includes("assets/remake/personagens/pegasus.png?v=20261126-sprites3"));
  assert.ok(!modern.urls.includes("assets/sprites/saints/pegasus.png"));
  const fallback = await run(true);
  assert.ok(fallback.loaded.saints.pegasus);
  assert.ok(fallback.loaded.fxSheets.dragon);
  assert.ok(fallback.loaded.landmarks.zodiac_temple_facade);
  assert.ok(fallback.urls.some((u) => u.startsWith("assets/landmarks/zodiac_temple_facade.png")));
  assert.ok(fallback.urls.includes("assets/sprites/saints/pegasus.png"));
  assert.ok(fallback.urls.some((u) => u.startsWith("assets/tiles/terrain_atlas_64.png")));
  console.log("PASS: carregamento dos novos assets e fallback para os originais");
})().catch((err) => { console.error(err); process.exitCode = 1; });
