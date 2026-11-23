import json
import os
import subprocess
import unicodedata
from PIL import Image, ImageDraw

OUT_DIR = "/home/user/web-export/assets/previews"
os.makedirs(OUT_DIR, exist_ok=True)

def ascii_safe(txt):
    return unicodedata.normalize("NFKD", txt).encode("ascii", "ignore").decode("ascii")

NODE_EXPORT = r"""
const fs = require("fs");
const WorldMaps = require("./web-export/js/maps.js");
const monsters = JSON.parse(fs.readFileSync("./web-export/data/monsters.json", "utf8"));
const balance = JSON.parse(fs.readFileSync("./web-export/data/balance.json", "utf8"));
const zones = JSON.parse(fs.readFileSync("./web-export/data/zones.json", "utf8"));
WorldMaps.hydrateSpawnersFromData(monsters, balance, zones);

const out = {};
for (const [id, m] of Object.entries(WorldMaps.MAPS)) {
  out[id] = {
    id: m.id,
    name: m.name,
    seed: m.seed,
    width: m.width,
    height: m.height,
    terrain: m.terrain,
    collision: m.collision,
    props: m.props,
    structures: m.structures,
    groundDecor: m.groundDecor,
    safeZones: m.safeZones || [],
    portals: m.portals || [],
    npcs: (m.npcs || []).map(n => ({ name: n.name, x: Math.floor(n.x / 64), y: Math.floor(n.y / 64) })),
    landmarks: m.landmarks || [],
    giantLandmarks: m.giantLandmarks || [],
    hazards: m.hazards || [],
    areaZones: m.areaZones || [],
    defaultSpawn: m.defaultSpawn,
    validation: m.validation,
    spawnersCount: (m.spawners || []).length
  };
}
fs.writeFileSync("/tmp/maps_preview_dump.json", JSON.stringify(out));
console.log("Exported", Object.keys(out).length, "maps");
"""

subprocess.run(["node", "-e", NODE_EXPORT], cwd="/home/user", check=True)
with open("/tmp/maps_preview_dump.json", "r", encoding="utf-8") as f:
    maps_data = json.load(f)

TERRAIN_COLORS = {
    "water": (30, 106, 178),
    "glacial_water": (34, 110, 178),
    "marble": (228, 218, 192),
    "dark_earth": (45, 88, 38),
    "basalt": (54, 45, 46),
    "snow": (212, 228, 244),
    "grass": (64, 142, 34),
    "ice_smooth": (112, 170, 224),
    "ice_cracked": (68, 134, 192),
    "crystal_ground": (60, 50, 88),
    "lava_stone": (72, 40, 32),
    "cobble": (74, 79, 98),
    "dirt": (128, 78, 36),
    "dark_dirt_road": (114, 66, 30),
    "stone_path": (190, 178, 154),
    "asgard_trail": (120, 132, 150),
    "cliff_top": (62, 67, 86),
    "greece_ochre": (200, 152, 90),
    "greece_dry_grass": (156, 146, 68),
    "jamiel_rock": (88, 102, 128),
    "magma_river": (244, 88, 24),
    "poseidon_marble": (50, 120, 176),
    "crimson_sand": (184, 66, 58),
}

SCALE = 6
HEADER_H = 38
LEGEND_H = 26

sheet_thumbs = []
report_rows = []

for mid, m in maps_data.items():
    w, h = m["width"], m["height"]
    img_w = w * SCALE
    img_h = h * SCALE + HEADER_H + LEGEND_H
    im = Image.new("RGBA", (img_w, img_h), (16, 20, 34, 255))
    d = ImageDraw.Draw(im)

    # Desenha terreno + colisões + props + hazards
    for y in range(h):
        for x in range(w):
            t = m["terrain"][y][x]
            col = TERRAIN_COLORS.get(t, (100, 100, 100))
            px, py = x * SCALE, HEADER_H + y * SCALE
            if m["collision"][y][x] == 1 and t not in ("water", "glacial_water", "magma_river"):
                col = (max(0, col[0] - 42), max(0, col[1] - 42), max(0, col[2] - 32))
            d.rectangle([px, py, px + SCALE - 1, py + SCALE - 1], fill=col)
            if m["groundDecor"][y][x] == 372 or m["groundDecor"][y][x] == 314:
                d.rectangle([px, py, px + SCALE - 1, py + SCALE - 1], fill=(212, 184, 132))
            if m["structures"][y][x] >= 0:
                d.rectangle([px + 1, py + 1, px + SCALE - 2, py + SCALE - 2], fill=(38, 40, 58))

    # Zonas de caça (círculos laranja-dourado translúcidos)
    ov = Image.new("RGBA", (img_w, img_h), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for z in m["areaZones"]:
        cx = z["center"]["x"] * SCALE + SCALE // 2
        cy = HEADER_H + z["center"]["y"] * SCALE + SCALE // 2
        r = z["radius"] * SCALE
        od.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 196, 64, 34), outline=(255, 212, 84, 190), width=2)

    # Zona Segura (verde)
    for sz in m["safeZones"]:
        x0 = sz["x0"] * SCALE
        y0 = HEADER_H + sz["y0"] * SCALE
        x1 = (sz["x1"] + 1) * SCALE
        y1 = HEADER_H + (sz["y1"] + 1) * SCALE
        od.rectangle([x0, y0, x1, y1], fill=(80, 230, 120, 42), outline=(80, 255, 140, 230), width=2)

    # Marcos gigantes (dourado)
    for gl in m["giantLandmarks"]:
        gx0 = gl["tx"] * SCALE
        gy0 = HEADER_H + gl["ty"] * SCALE
        gx1 = (gl["tx"] + gl["tilesW"]) * SCALE
        gy1 = HEADER_H + (gl["ty"] + gl["tilesH"]) * SCALE
        od.rectangle([gx0, gy0, gx1, gy1], fill=(255, 136, 48, 56), outline=(255, 184, 72, 235), width=2)

    im = Image.alpha_composite(im, ov)
    d = ImageDraw.Draw(im)

    # Hazards (rosa/vermelho)
    for hz in m["hazards"]:
        hx = hz["x"] * SCALE + SCALE // 2
        hy = HEADER_H + hz["y"] * SCALE + SCALE // 2
        d.ellipse([hx - 3, hy - 3, hx + 3, hy + 3], fill=(255, 72, 132))

    # Portais (ciano)
    for p in m["portals"]:
        px = p["x"] * SCALE + SCALE // 2
        py = HEADER_H + p["y"] * SCALE + SCALE // 2
        d.rectangle([px - 4, py - 4, px + 4, py + 4], fill=(80, 235, 255), outline=(12, 24, 48))

    # NPCs (amarelo) & Spawn inicial (branco)
    for n in m["npcs"]:
        nx = n["x"] * SCALE + SCALE // 2
        ny = HEADER_H + n["y"] * SCALE + SCALE // 2
        d.ellipse([nx - 3, ny - 3, nx + 3, ny + 3], fill=(255, 224, 72), outline=(24, 20, 12))
    sp = m["defaultSpawn"]
    sx = sp["x"] * SCALE + SCALE // 2
    sy = HEADER_H + sp["y"] * SCALE + SCALE // 2
    d.ellipse([sx - 4, sy - 4, sx + 4, sy + 4], fill=(255, 255, 255), outline=(16, 20, 44))

    # Cabeçalho e Legenda
    v = m["validation"]
    d.rectangle([0, 0, img_w, HEADER_H - 1], fill=(20, 26, 46))
    d.text((8, 6), ascii_safe(f"{m['name']} ({mid}) | {w}x{h} | Seed {m.get('seed', '-')}"), fill=(255, 224, 130))
    d.text((8, 20), f"Andavel: {v.get('walkableTiles', 0)}/{v.get('totalTiles', w*h)} | Zonas: {len(m['areaZones'])} | Mobs: {m['spawnersCount']} | FloodFill: {'OK' if v['ok'] else 'ERRO'}", fill=(186, 222, 255))
    ly = img_h - LEGEND_H
    d.rectangle([0, ly, img_w, img_h], fill=(16, 20, 36))
    d.text((8, ly + 6), "Legenda: [Verde]=Zona Segura  [Ciano]=Portal  [Laranja]=Marco  [Amarelo]=Zonas  [Branco]=Spawn", fill=(210, 220, 236))

    out_path = os.path.join(OUT_DIR, f"{mid}.png")
    im.save(out_path)
    sheet_thumbs.append((mid, im))
    report_rows.append((mid, w, h, v))

print(f"Generated {len(sheet_thumbs)} map preview PNGs in {OUT_DIR}")
