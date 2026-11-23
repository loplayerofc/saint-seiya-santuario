#!/usr/bin/env python3
"""
Gera os atlas 64x64 em estilo Tibia 2D Pixel Art:
- terrain_atlas_64.png (512x768): texturas contínuas com grão pixel-art nítido (1px), juntas de pedra/tufos de grama,
  25% dessaturadas e sem linhas de grade.
- props_atlas_64.png (512x704, 88 slots 300..387): props & estruturas 2.5D extraídos e refinados em pixel-art nítida
  (casas 2x2, poço, barracas, caixotes, placas, árvores com copa em overlay, arbustos, rochas, ruínas, cristais e tochas).
"""
import json
import math
import os
import random
from collections import deque
from PIL import Image, ImageDraw, ImageEnhance

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "web-export", "assets", "tiles")
os.makedirs(OUT_DIR, exist_ok=True)

BIOME_SRC = Image.open(os.path.join(OUT_DIR, "biome_tiles_64.png")).convert("RGBA")
WORLD_SRC = Image.open(os.path.join(OUT_DIR, "world_tiles_64.png")).convert("RGBA")


def add_pixel_outline(im, outline_col=(20, 16, 12, 235)):
    """Adiciona contorno pixel-art 1px estilo Tibia ao redor de sprites recortados."""
    out = im.copy().convert("RGBA")
    px = out.load()
    w, h = out.size
    to_draw = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] >= 120:
                continue
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3] >= 180:
                    to_draw.append((x, y))
                    break
    for x, y in to_draw:
        px[x, y] = outline_col
    return out


def get_tile(sheet, tid):
    x = (tid % 8) * 64
    y = (tid // 8) * 64
    return sheet.crop((x, y, x + 64, y + 64))


def clean_alpha_edge(im, bg_max_val=34, bg_bright_min=238, remove_white=False):
    """Remove fundo preto (ou branco) conectado às bordas de um tile 64x64 sem apagar detalhes internos."""
    out = im.copy().convert("RGBA")
    px = out.load()
    w, h = out.size
    visited = [[False] * w for _ in range(h)]
    q = deque()

    def is_bg(r, g, b, a):
        if a < 20:
            return True
        mx = max(r, g, b)
        mn = min(r, g, b)
        if mx <= bg_max_val and (mx - mn) <= 14:
            return True
        if remove_white and mn >= bg_bright_min and (mx - mn) <= 18:
            return True
        return False

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, a = px[x, y]
            if is_bg(r, g, b, a):
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x]:
                r, g, b, a = px[x, y]
                if is_bg(r, g, b, a):
                    visited[y][x] = True
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, a = px[nx, ny]
                if is_bg(r, g, b, a):
                    visited[ny][nx] = True
                    q.append((nx, ny))
    return out


def tone_tile(im, sat=1.18, bright=1.02, contrast=1.12, tint=None, tint_alpha=0.0):
    out = ImageEnhance.Color(im).enhance(sat)
    out = ImageEnhance.Contrast(out).enhance(contrast)
    out = ImageEnhance.Brightness(out).enhance(bright)
    if tint and tint_alpha > 0:
        overlay = Image.new("RGBA", out.size, (*tint, int(255 * tint_alpha)))
        a = out.split()[3]
        blended = Image.alpha_composite(out, overlay)
        blended.putalpha(a)
        return blended
    return out


def crisp_prop(im, sat=1.20, contrast=1.14, bright=1.02):
    """Realça saturação/contraste estilo Tibia clássico e aplica contorno pixelado 1px."""
    return add_pixel_outline(tone_tile(im, sat=sat, bright=bright, contrast=contrast))


def split_canopy(im, cut_y=38):
    base = im.copy()
    canopy = im.copy()
    d = ImageDraw.Draw(canopy)
    d.rectangle([0, cut_y, 63, 63], fill=(0, 0, 0, 0))
    return base, canopy


def make_seamless_tile(base_pal, accent_pal, seed, mode="plain"):
    """
    Tile 64x64 pixel-art estilo Tibia 2D: grão 1x1 + dithering ordenado + micro-detalhes nítidos
    sem desfoque suave 3D e 100% contínuo nas bordas.
    """
    rng = random.Random(seed)
    im = Image.new("RGBA", (64, 64))
    px = im.load()

    grid = [[rng.random() for _ in range(32)] for _ in range(32)]

    def sample(x, y):
        gx = (x / 2.0) % 32
        gy = (y / 2.0) % 32
        x0 = int(gx) % 32
        y0 = int(gy) % 32
        x1 = (x0 + 1) % 32
        y1 = (y0 + 1) % 32
        fx = gx - int(gx)
        fy = gy - int(gy)
        v0 = grid[y0][x0] * (1 - fx) + grid[y0][x1] * fx
        v1 = grid[y1][x0] * (1 - fx) + grid[y1][x1] * fx
        return v0 * (1 - fy) + v1 * fy

    bayer2 = ((0, 2), (3, 1))
    for y in range(64):
        for x in range(64):
            n = sample(x, y)
            micro = ((x * 73856093 ^ y * 19349663 ^ seed * 83492791) & 255) / 255.0
            dither = (bayer2[y & 1][x & 1] - 1.5) * 0.045
            v = n * 0.72 + micro * 0.28 + dither
            if v < 0.24:
                col = base_pal[0]
            elif v < 0.58:
                col = base_pal[1]
            elif v < 0.84:
                col = base_pal[2]
            else:
                col = base_pal[3]
            px[x, y] = (*col, 255)

    ov = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(ov)

    if mode == "marble_vein":
        draw.line([(6, 16), (22, 22), (42, 24), (58, 34)], fill=(*accent_pal[1], 95), width=1)
        draw.line([(16, 48), (34, 42), (52, 46)], fill=(*accent_pal[0], 75), width=1)
        if seed % 2 == 0:
            draw.polygon([(32, 25), (39, 32), (32, 39), (25, 32)], outline=(*accent_pal[0], 130))
    elif mode == "marble_plain":
        # Lajotas rústicas de mármore com rejunte visível e textura mineral
        for row_y in range(0, 64, 32):
            draw.line([(0, row_y), (63, row_y)], fill=(*accent_pal[0], 115), width=1)
            draw.line([(0, row_y + 1), (63, row_y + 1)], fill=(*accent_pal[1], 75), width=1)
        for col_x in (0, 32):
            draw.line([(col_x, 0), (col_x, 63)], fill=(*accent_pal[0], 105), width=1)
        if seed % 2 == 0:
            draw.line([(10, 40), (28, 34), (48, 36)], fill=(*accent_pal[0], 95), width=1)
        for _ in range(8):
            mx, my = rng.randint(4, 59), rng.randint(4, 59)
            draw.point((mx, my), fill=(*accent_pal[0], 130))
    elif mode == "grass_blades":
        # Tufos rústicos densos de grama estilo Tibia 2D
        for _ in range(rng.randint(12, 18)):
            gx = rng.randint(3, 59)
            gy = rng.randint(5, 59)
            draw.point((gx, gy), fill=(*accent_pal[0], 245))
            draw.line([(gx - 1, gy - 1), (gx - 2, gy - 3)], fill=(*accent_pal[1], 235), width=1)
            draw.line([(gx + 1, gy - 1), (gx + 2, gy - 3)], fill=(*accent_pal[1], 225), width=1)
            draw.point((gx, gy - 2), fill=(*accent_pal[0], 235))
            draw.point((gx, gy + 1), fill=(*accent_pal[0], 190))
    elif mode == "grass_flower":
        for _ in range(8):
            gx = rng.randint(5, 57)
            gy = rng.randint(6, 58)
            draw.line([(gx, gy), (gx - 1, gy - 3)], fill=(*accent_pal[0], 235), width=1)
            draw.line([(gx + 2, gy), (gx + 3, gy - 2)], fill=(*accent_pal[0], 235), width=1)
            draw.point((gx + 1, gy - 4), fill=(*accent_pal[1], 255))
            draw.point((gx, gy - 3), fill=(*accent_pal[1], 255))
            draw.point((gx + 2, gy - 3), fill=(*accent_pal[1], 255))
    elif mode == "pebbles":
        for _ in range(rng.randint(10, 16)):
            rx = rng.randint(3, 57)
            ry = rng.randint(3, 57)
            draw.rectangle([rx, ry, rx + 2, ry + 1], fill=(*accent_pal[0], 225))
            draw.point((rx, ry), fill=(*accent_pal[1], 235))
            draw.point((rx + 2, ry + 1), fill=(*accent_pal[0], 240))
    elif mode == "cobble":
        # Pedras irregulares rústicas estilo Tibia com rejunte forte e luz superior-esquerda
        for row_y in range(8, 60, 16):
            off = 8 if (row_y // 16) % 2 else 0
            for col_x in range(8 + off, 56, 16):
                draw.rounded_rectangle([col_x - 6, row_y - 5, col_x + 6, row_y + 5], radius=2, fill=(*accent_pal[1], 145), outline=(*accent_pal[0], 220))
                draw.line([(col_x - 4, row_y - 4), (col_x + 4, row_y - 4)], fill=(*accent_pal[1], 215), width=1)
    elif mode == "snow_drift":
        for _ in range(4):
            sx = rng.randint(6, 46)
            sy = rng.randint(6, 50)
            draw.arc([sx, sy, sx + 16, sy + 8], 10, 170, fill=(*accent_pal[0], 195), width=1)
    elif mode == "cracks":
        cx, cy = rng.randint(12, 48), rng.randint(12, 48)
        for _ in range(4):
            nx = max(4, min(59, cx + rng.randint(-10, 10)))
            ny = max(4, min(59, cy + rng.randint(-10, 10)))
            draw.line([(cx, cy), (nx, ny)], fill=(*accent_pal[0], 195), width=1)
            cx, cy = nx, ny
    elif mode == "water":
        phase = (seed % 4) * 16
        for wy in range(6, 62, 14):
            wx = (wy * 3 + phase) % 46
            draw.line([(wx, wy), (wx + 10, wy)], fill=(*accent_pal[0], 215), width=1)
            draw.line([(wx + 3, wy - 2), (wx + 8, wy - 2)], fill=(*accent_pal[1], 195), width=1)
    elif mode == "ice_sheen":
        for _ in range(3):
            sx = rng.randint(8, 42)
            sy = rng.randint(10, 50)
            draw.line([(sx, sy), (sx + 10, sy - 4)], fill=(*accent_pal[1], 180), width=1)
    elif mode == "crystal_flecks":
        for _ in range(rng.randint(3, 5)):
            cx = rng.randint(10, 52)
            cy = rng.randint(10, 52)
            draw.polygon([(cx, cy - 3), (cx + 2, cy), (cx, cy + 2), (cx - 2, cy)], fill=(*accent_pal[0], 190))
    return Image.alpha_composite(im, ov)


def make_variant_from_base(base_im, variant_idx, seed, accent_colors, style="pebbles"):
    rng = random.Random(seed + variant_idx * 97)
    im = base_im.copy()
    if variant_idx == 0:
        return im
    if variant_idx == 1:
        return im.transpose(Image.FLIP_LEFT_RIGHT)
    if variant_idx == 2:
        return im.transpose(Image.FLIP_TOP_BOTTOM)
    ov = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(ov)
    if style == "cracks":
        x, y = rng.randint(14, 48), rng.randint(14, 48)
        for _ in range(3):
            nx = max(6, min(57, x + rng.randint(-12, 12)))
            ny = max(6, min(57, y + rng.randint(-12, 12)))
            draw.line([(x, y), (nx, ny)], fill=(*accent_colors[0], 190), width=1)
            x, y = nx, ny
    return Image.alpha_composite(im, ov)


# ==============================================================================
# 1. TERRAIN ATLAS (512x832)
# ==============================================================================
terrain_atlas = Image.new("RGBA", (512, 832), (0, 0, 0, 0))
terrain_meta = {"tileSize": 64, "cols": 8, "rows": 13, "terrains": {}}

MARBLE_PAL = [(214, 202, 174), (228, 218, 192), (238, 230, 206), (198, 186, 158)]
SANC_GRASS_PAL = [(50, 122, 28), (64, 142, 34), (80, 162, 42), (40, 104, 22)]
SANC_DIRT_PAL = [(112, 66, 30), (128, 78, 36), (146, 92, 44), (96, 56, 24)]
SANC_PATH_PAL = [(172, 160, 136), (190, 178, 154), (204, 194, 170), (154, 142, 118)]

DF_EARTH_PAL = [(38, 74, 32), (46, 88, 38), (56, 102, 46), (32, 62, 26)]
DF_ROAD_PAL = [(98, 56, 24), (114, 66, 30), (130, 78, 36), (82, 46, 18)]
DF_COBBLE_PAL = [(62, 66, 82), (74, 79, 98), (86, 92, 112), (50, 54, 68)]
DF_CRYSTAL_PAL = [(50, 42, 76), (62, 52, 92), (74, 62, 108), (42, 35, 64)]
CLIFF_TOP_PAL = [(52, 56, 72), (62, 67, 86), (74, 80, 102), (44, 48, 62)]

SNOW_PAL = [(198, 218, 238), (212, 228, 244), (224, 238, 250), (182, 204, 226)]
ICE_SMOOTH_PAL = [(96, 154, 204), (112, 170, 218), (128, 186, 232), (82, 138, 186)]
ASGARD_TRAIL_PAL = [(104, 116, 134), (120, 132, 150), (136, 148, 166), (88, 100, 118)]
WATER_GLACIAL_PAL = [(26, 92, 154), (34, 110, 178), (44, 126, 198), (20, 78, 134)]
SANC_WATER_PAL = [(22, 88, 154), (30, 106, 178), (40, 122, 198), (18, 74, 134)]
QI_BASALT_PAL = [(44, 36, 38), (56, 46, 48), (68, 56, 58), (36, 28, 30)]
QI_LAVA_PAL = [(56, 34, 28), (72, 40, 32), (90, 46, 34), (44, 26, 22)]

GREECE_OCHRE_PAL = [(194, 150, 92), (208, 166, 106), (218, 178, 120), (174, 132, 78)]
GREECE_DRY_GRASS_PAL = [(154, 144, 68), (168, 156, 78), (180, 168, 88), (134, 124, 56)]
JAMIEL_ROCK_PAL = [(82, 94, 118), (94, 108, 134), (108, 122, 150), (68, 78, 100)]
MAGMA_RIVER_PAL = [(238, 86, 24), (255, 132, 34), (255, 182, 54), (192, 52, 16)]
POSEIDON_MARBLE_PAL = [(44, 108, 158), (56, 126, 180), (70, 144, 200), (34, 88, 134)]

ice_base = tone_tile(get_tile(BIOME_SRC, 17), sat=1.10, bright=0.96, contrast=1.12, tint=(120, 178, 226), tint_alpha=0.14)

TERRAIN_GROUPS = [
    ("asgard_snow", [
        make_seamless_tile(SNOW_PAL, [(176, 196, 218), (226, 236, 246)], 100, "plain"),
        make_seamless_tile(SNOW_PAL, [(172, 192, 214), (226, 236, 246)], 101, "snow_drift"),
        make_seamless_tile(SNOW_PAL, [(178, 198, 220), (224, 234, 244)], 102, "plain"),
        make_seamless_tile(SNOW_PAL, [(154, 172, 192), (220, 232, 242)], 104, "pebbles"),
        make_seamless_tile(SNOW_PAL, [(170, 190, 212), (226, 236, 246)], 105, "snow_drift"),
        make_seamless_tile(SNOW_PAL, [(176, 196, 218), (226, 236, 246)], 106, "plain"),
    ]),
    ("asgard_ice_smooth", [
        make_seamless_tile(ICE_SMOOTH_PAL, [(172, 206, 230), (204, 226, 242)], 201, "ice_sheen"),
        make_seamless_tile(ICE_SMOOTH_PAL, [(164, 200, 226), (200, 222, 238)], 202, "ice_sheen"),
        make_seamless_tile(ICE_SMOOTH_PAL, [(154, 190, 218), (192, 218, 236)], 203, "snow_drift"),
        make_seamless_tile(ICE_SMOOTH_PAL, [(172, 206, 230), (204, 226, 242)], 204, "ice_sheen"),
    ]),
    ("asgard_ice_cracked", [
        ice_base,
        make_variant_from_base(ice_base, 1, 302, [(184, 216, 240), (112, 152, 186)], "cracks"),
        make_variant_from_base(ice_base, 2, 303, [(182, 214, 238), (108, 148, 182)], "cracks"),
        make_variant_from_base(ice_base, 3, 304, [(190, 220, 242), (118, 158, 190)], "cracks"),
    ]),
    ("asgard_trail", [
        make_seamless_tile(ASGARD_TRAIL_PAL, [(180, 194, 210), (88, 96, 108)], 401, "pebbles"),
        make_seamless_tile(ASGARD_TRAIL_PAL, [(184, 198, 214), (92, 100, 112)], 402, "snow_drift"),
        make_seamless_tile(ASGARD_TRAIL_PAL, [(176, 190, 206), (86, 94, 106)], 403, "pebbles"),
        make_seamless_tile(ASGARD_TRAIL_PAL, [(186, 200, 216), (94, 102, 114)], 404, "cracks"),
    ]),
    ("asgard_water", [
        make_seamless_tile(WATER_GLACIAL_PAL, [(134, 196, 234), (204, 236, 250)], 500, "water"),
        make_seamless_tile(WATER_GLACIAL_PAL, [(134, 196, 234), (204, 236, 250)], 501, "water"),
        make_seamless_tile(WATER_GLACIAL_PAL, [(134, 196, 234), (204, 236, 250)], 502, "water"),
        make_seamless_tile(WATER_GLACIAL_PAL, [(134, 196, 234), (204, 236, 250)], 503, "water"),
    ]),
    ("sanc_grass", [
        make_seamless_tile(SANC_GRASS_PAL, [(28, 74, 16), (108, 186, 54)], 601, "grass_blades"),
        make_seamless_tile(SANC_GRASS_PAL, [(28, 74, 16), (108, 186, 54)], 602, "grass_blades"),
        make_seamless_tile(SANC_GRASS_PAL, [(30, 78, 18), (112, 190, 58)], 603, "plain"),
        make_seamless_tile(SANC_GRASS_PAL, [(26, 70, 16), (104, 182, 50)], 604, "grass_blades"),
        make_seamless_tile(SANC_GRASS_PAL, [(28, 74, 16), (250, 224, 92)], 605, "grass_flower"),
        make_seamless_tile(SANC_GRASS_PAL, [(26, 68, 14), (100, 178, 48)], 606, "grass_blades"),
    ]),
    ("sanc_dirt", [
        make_seamless_tile(SANC_DIRT_PAL, [(68, 38, 16), (168, 112, 60)], 701, "pebbles"),
        make_seamless_tile(SANC_DIRT_PAL, [(68, 38, 16), (168, 112, 60)], 702, "pebbles"),
        make_seamless_tile(SANC_DIRT_PAL, [(66, 36, 14), (164, 108, 56)], 703, "plain"),
        make_seamless_tile(SANC_DIRT_PAL, [(70, 40, 18), (172, 116, 64)], 704, "pebbles"),
    ]),
    ("sanc_marble", [
        make_seamless_tile(MARBLE_PAL, [(154, 142, 114), (235, 194, 96)], 801, "marble_plain"),
        make_seamless_tile(MARBLE_PAL, [(235, 194, 96), (154, 142, 114)], 802, "marble_plain"),
        make_seamless_tile(MARBLE_PAL, [(235, 194, 96), (164, 152, 124)], 804, "marble_vein"),
        make_seamless_tile(MARBLE_PAL, [(154, 142, 114), (235, 194, 96)], 805, "marble_plain"),
        make_seamless_tile(MARBLE_PAL, [(235, 194, 96), (154, 142, 114)], 806, "marble_vein"),
    ]),
    ("sanc_stone_path", [
        make_seamless_tile(SANC_PATH_PAL, [(108, 98, 78), (222, 212, 190)], 851, "cobble"),
        make_seamless_tile(SANC_PATH_PAL, [(108, 98, 78), (218, 208, 186)], 852, "pebbles"),
        make_seamless_tile(SANC_PATH_PAL, [(104, 94, 74), (220, 210, 188)], 853, "cobble"),
        make_seamless_tile(SANC_PATH_PAL, [(112, 102, 82), (226, 216, 194)], 854, "cobble"),
    ]),
    ("df_dark_earth", [
        make_seamless_tile(DF_EARTH_PAL, [(20, 44, 16), (74, 126, 56)], 901, "grass_blades"),
        make_seamless_tile(DF_EARTH_PAL, [(20, 44, 16), (74, 126, 56)], 902, "pebbles"),
        make_seamless_tile(DF_EARTH_PAL, [(22, 48, 18), (70, 120, 52)], 903, "plain"),
        make_seamless_tile(DF_EARTH_PAL, [(18, 40, 14), (78, 130, 58)], 904, "grass_blades"),
    ]),
    ("df_dirt_road", [
        make_seamless_tile(DF_ROAD_PAL, [(58, 32, 12), (148, 96, 48)], 951, "pebbles"),
        make_seamless_tile(DF_ROAD_PAL, [(58, 32, 12), (148, 96, 48)], 952, "pebbles"),
        make_seamless_tile(DF_ROAD_PAL, [(56, 30, 10), (144, 92, 44)], 953, "plain"),
        make_seamless_tile(DF_ROAD_PAL, [(60, 34, 14), (152, 100, 52)], 954, "pebbles"),
    ]),
    ("sanc_water", [
        make_seamless_tile(SANC_WATER_PAL, [(118, 192, 242), (196, 232, 255)], 1101, "water"),
        make_seamless_tile(SANC_WATER_PAL, [(118, 192, 242), (196, 232, 255)], 1102, "water"),
        make_seamless_tile(SANC_WATER_PAL, [(118, 192, 242), (196, 232, 255)], 1103, "water"),
        make_seamless_tile(SANC_WATER_PAL, [(118, 192, 242), (196, 232, 255)], 1104, "water"),
    ]),
    ("df_cobble", [
        make_seamless_tile(DF_COBBLE_PAL, [(38, 42, 54), (78, 84, 102)], 1201, "cobble"),
        make_seamless_tile(DF_COBBLE_PAL, [(38, 42, 54), (78, 84, 102)], 1202, "cobble"),
        make_seamless_tile(DF_COBBLE_PAL, [(36, 40, 52), (76, 82, 100)], 1203, "pebbles"),
        make_seamless_tile(DF_COBBLE_PAL, [(40, 44, 56), (80, 86, 104)], 1204, "cracks"),
    ]),
    ("df_crystal_ground", [
        make_seamless_tile(DF_CRYSTAL_PAL, [(130, 82, 212), (82, 76, 110)], 1251, "crystal_flecks"),
        make_seamless_tile(DF_CRYSTAL_PAL, [(118, 72, 198), (78, 72, 106)], 1252, "pebbles"),
        make_seamless_tile(DF_CRYSTAL_PAL, [(136, 86, 218), (84, 78, 112)], 1253, "crystal_flecks"),
        make_seamless_tile(DF_CRYSTAL_PAL, [(118, 72, 198), (78, 72, 106)], 1254, "cracks"),
    ]),
    ("qi_basalt", [
        make_seamless_tile(QI_BASALT_PAL, [(28, 24, 26), (72, 64, 66)], 1301, "pebbles"),
        make_seamless_tile(QI_BASALT_PAL, [(28, 24, 26), (74, 66, 68)], 1302, "pebbles"),
        make_seamless_tile(QI_BASALT_PAL, [(30, 26, 28), (70, 62, 64)], 1303, "plain"),
        make_seamless_tile(QI_BASALT_PAL, [(28, 24, 26), (138, 66, 36)], 1304, "cracks"),
    ]),
    ("qi_lava_stone", [
        make_seamless_tile(QI_LAVA_PAL, [(168, 72, 32), (88, 52, 42)], 1351, "cracks"),
        make_seamless_tile(QI_LAVA_PAL, [(154, 64, 28), (82, 48, 38)], 1352, "pebbles"),
        make_seamless_tile(QI_LAVA_PAL, [(172, 76, 34), (92, 54, 44)], 1353, "cracks"),
        make_seamless_tile(QI_LAVA_PAL, [(148, 60, 26), (78, 46, 36)], 1354, "plain"),
    ]),
    ("cliff_top", [
        make_seamless_tile(CLIFF_TOP_PAL, [(30, 34, 44), (68, 74, 92)], 1401, "pebbles"),
        make_seamless_tile(CLIFF_TOP_PAL, [(30, 34, 44), (68, 74, 92)], 1402, "cracks"),
        make_seamless_tile(CLIFF_TOP_PAL, [(28, 32, 42), (66, 72, 90)], 1403, "pebbles"),
        make_seamless_tile(CLIFF_TOP_PAL, [(32, 36, 46), (70, 76, 94)], 1404, "cracks"),
    ]),
    ("greece_ochre", [
        make_seamless_tile(GREECE_OCHRE_PAL, [(138, 100, 56), (232, 198, 144)], 1501, "pebbles"),
        make_seamless_tile(GREECE_OCHRE_PAL, [(138, 100, 56), (232, 198, 144)], 1502, "plain"),
        make_seamless_tile(GREECE_OCHRE_PAL, [(142, 104, 58), (228, 192, 138)], 1503, "pebbles"),
        make_seamless_tile(GREECE_OCHRE_PAL, [(126, 90, 48), (218, 182, 128)], 1504, "cracks"),
    ]),
    ("greece_dry_grass", [
        make_seamless_tile(GREECE_DRY_GRASS_PAL, [(110, 102, 44), (202, 190, 108)], 1551, "grass_tufts"),
        make_seamless_tile(GREECE_DRY_GRASS_PAL, [(110, 102, 44), (202, 190, 108)], 1552, "plain"),
        make_seamless_tile(GREECE_DRY_GRASS_PAL, [(114, 106, 46), (206, 194, 112)], 1553, "grass_tufts"),
        make_seamless_tile(GREECE_DRY_GRASS_PAL, [(104, 96, 40), (196, 184, 102)], 1554, "pebbles"),
    ]),
    ("jamiel_rock", [
        make_seamless_tile(JAMIEL_ROCK_PAL, [(46, 54, 74), (132, 148, 178)], 1601, "pebbles"),
        make_seamless_tile(JAMIEL_ROCK_PAL, [(46, 54, 74), (132, 148, 178)], 1602, "cracks"),
        make_seamless_tile(JAMIEL_ROCK_PAL, [(44, 52, 72), (128, 144, 174)], 1603, "plain"),
        make_seamless_tile(JAMIEL_ROCK_PAL, [(50, 58, 78), (138, 154, 184)], 1604, "pebbles"),
    ]),
    ("magma_river", [
        make_seamless_tile(MAGMA_RIVER_PAL, [(142, 32, 12), (255, 224, 104)], 1651, "cracks"),
        make_seamless_tile(MAGMA_RIVER_PAL, [(142, 32, 12), (255, 224, 104)], 1652, "water"),
        make_seamless_tile(MAGMA_RIVER_PAL, [(142, 32, 12), (255, 224, 104)], 1653, "cracks"),
        make_seamless_tile(MAGMA_RIVER_PAL, [(142, 32, 12), (255, 224, 104)], 1654, "water"),
    ]),
    ("poseidon_marble", [
        make_seamless_tile(POSEIDON_MARBLE_PAL, [(24, 62, 98), (112, 186, 234)], 1701, "marble"),
        make_seamless_tile(POSEIDON_MARBLE_PAL, [(24, 62, 98), (112, 186, 234)], 1702, "marble"),
        make_seamless_tile(POSEIDON_MARBLE_PAL, [(24, 62, 98), (112, 186, 234)], 1703, "cracks"),
        make_seamless_tile(POSEIDON_MARBLE_PAL, [(24, 62, 98), (112, 186, 234)], 1704, "marble"),
    ]),
    ("crimson_sand", [
        make_seamless_tile([(174, 58, 52), (190, 70, 62), (206, 84, 72), (154, 48, 44)], [(124, 34, 32), (228, 126, 106)], 1751, "pebbles"),
        make_seamless_tile([(174, 58, 52), (190, 70, 62), (206, 84, 72), (154, 48, 44)], [(124, 34, 32), (228, 126, 106)], 1752, "plain"),
        make_seamless_tile([(174, 58, 52), (190, 70, 62), (206, 84, 72), (154, 48, 44)], [(124, 34, 32), (228, 126, 106)], 1753, "cracks"),
        make_seamless_tile([(174, 58, 52), (190, 70, 62), (206, 84, 72), (154, 48, 44)], [(124, 34, 32), (228, 126, 106)], 1754, "pebbles"),
    ]),
]

slot_idx = 0
for name, imgs in TERRAIN_GROUPS:
    indices = []
    for img in imgs:
        gx = (slot_idx % 8) * 64
        gy = (slot_idx // 8) * 64
        terrain_atlas.paste(img, (gx, gy))
        indices.append(slot_idx)
        slot_idx += 1
    terrain_meta["terrains"][name] = indices

terrain_atlas.save(os.path.join(OUT_DIR, "terrain_atlas_64.png"))
with open(os.path.join(OUT_DIR, "terrain_atlas_64.json"), "w", encoding="utf-8") as f:
    json.dump(terrain_meta, f, indent=2)


# ==============================================================================
# 2. PROPS & STRUCTURES ATLAS (512x704 = 88 slots 300..387) — TIBIA 2D PIXEL ART!
# ==============================================================================
def make_prop_canvas():
    return Image.new("RGBA", (64, 64), (0, 0, 0, 0))


def draw_fallen_log():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([8, 30, 54, 46], radius=4, fill=(92, 62, 40, 255), outline=(28, 18, 12, 255), width=2)
    for lx in range(12, 44, 6):
        d.line([(lx, 34), (lx + 4, 34)], fill=(122, 86, 56, 255), width=1)
        d.line([(lx + 2, 40), (lx + 6, 40)], fill=(64, 42, 26, 255), width=1)
    d.ellipse([46, 31, 55, 45], fill=(164, 128, 92, 255), outline=(28, 18, 12, 255), width=2)
    d.rounded_rectangle([14, 27, 42, 33], radius=3, fill=(214, 228, 242, 255), outline=(146, 174, 202, 255), width=1)
    return im


def draw_campfire():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    for ang in range(0, 360, 45):
        px = 32 + int(math.cos(math.radians(ang)) * 16)
        py = 44 + int(math.sin(math.radians(ang)) * 7)
        d.ellipse([px - 5, py - 4, px + 5, py + 4], fill=(108, 118, 134, 255), outline=(36, 42, 54, 255))
    d.line([(20, 46), (44, 38)], fill=(86, 54, 32, 255), width=4)
    d.line([(44, 46), (20, 38)], fill=(68, 42, 24, 255), width=4)
    d.polygon([(32, 12), (20, 36), (26, 44), (38, 44), (44, 36)], fill=(235, 92, 18, 255))
    d.polygon([(32, 18), (24, 36), (29, 42), (35, 42), (40, 36)], fill=(252, 174, 36, 255))
    d.polygon([(32, 25), (28, 37), (32, 41), (36, 37)], fill=(255, 240, 148, 255))
    return im


def draw_banner(color_main=(42, 108, 178), color_trim=(224, 190, 92)):
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([30, 8, 33, 58], fill=(96, 66, 42, 255), outline=(32, 20, 12, 255))
    d.rectangle([16, 11, 48, 14], fill=(196, 160, 74, 255), outline=(56, 40, 14, 255))
    d.polygon([(18, 15), (46, 15), (46, 42), (32, 50), (18, 42)], fill=(*color_main, 255), outline=(*color_trim, 255))
    d.line([(32, 20), (32, 40)], fill=(*color_trim, 255), width=2)
    d.line([(25, 25), (39, 34)], fill=(*color_trim, 255), width=2)
    d.line([(39, 25), (25, 34)], fill=(*color_trim, 255), width=2)
    return im


def draw_nordic_totem():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([24, 14, 40, 56], fill=(98, 72, 48, 255), outline=(32, 22, 14, 255), width=2)
    for y in range(20, 52, 8):
        d.line([(26, y), (38, y)], fill=(66, 46, 30, 255), width=1)
    d.polygon([(14, 22), (24, 26), (24, 34), (16, 30)], fill=(116, 86, 58, 255), outline=(32, 22, 14, 255))
    d.polygon([(50, 22), (40, 26), (40, 34), (48, 30)], fill=(116, 86, 58, 255), outline=(32, 22, 14, 255))
    d.rectangle([27, 22, 30, 25], fill=(114, 224, 255, 255))
    d.rectangle([34, 22, 37, 25], fill=(114, 224, 255, 255))
    d.rectangle([23, 11, 41, 16], fill=(214, 228, 242, 255), outline=(108, 126, 146, 255))
    return im


def draw_frozen_skeleton():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.ellipse([18, 26, 32, 40], fill=(208, 218, 226, 255), outline=(52, 64, 78, 255), width=2)
    d.rectangle([21, 32, 24, 35], fill=(32, 42, 54, 255))
    d.rectangle([26, 32, 29, 35], fill=(32, 42, 54, 255))
    d.line([(32, 38), (48, 44)], fill=(196, 208, 218, 255), width=3)
    d.rounded_rectangle([14, 41, 50, 48], radius=3, fill=(214, 228, 242, 215))
    return im


def draw_stalagmite():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.polygon([(32, 6), (18, 54), (46, 54)], fill=(122, 184, 224, 255), outline=(36, 76, 110, 255))
    d.polygon([(32, 6), (32, 54), (46, 54)], fill=(86, 146, 190, 255))
    d.polygon([(22, 20), (12, 54), (24, 54)], fill=(148, 206, 240, 255), outline=(36, 76, 110, 255))
    d.line([(30, 14), (26, 40)], fill=(224, 246, 255, 220), width=1)
    return im


def draw_snow_footprints():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    for (fx, fy) in [(22, 48), (34, 38), (24, 26), (36, 16)]:
        d.ellipse([fx, fy, fx + 5, fy + 8], fill=(154, 178, 204, 155))
    return im


def draw_ice_pebbles():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    for (px, py, r) in [(16, 22, 4), (42, 18, 3), (28, 44, 5), (48, 42, 3), (14, 48, 3)]:
        d.ellipse([px - r, py - r + 1, px + r, py + r - 1], fill=(116, 134, 152, 215), outline=(48, 60, 74, 225))
    return im


def draw_ice_bridge():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([0, 6, 63, 57], fill=(146, 188, 220, 255))
    d.rectangle([0, 12, 63, 51], fill=(176, 214, 240, 255))
    for x in range(0, 64, 16):
        d.line([(x, 12), (x, 51)], fill=(112, 156, 192, 255), width=2)
    d.rectangle([0, 6, 63, 12], fill=(212, 234, 248, 255), outline=(64, 102, 138, 255))
    d.rectangle([0, 51, 63, 57], fill=(212, 234, 248, 255), outline=(64, 102, 138, 255))
    return im


def draw_training_dummy():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([30, 18, 34, 57], fill=(112, 76, 42, 255), outline=(36, 24, 14, 255))
    d.rectangle([16, 26, 48, 31], fill=(122, 84, 48, 255), outline=(36, 24, 14, 255))
    d.ellipse([24, 10, 40, 24], fill=(212, 178, 124, 255), outline=(56, 38, 18, 255), width=2)
    d.rectangle([25, 24, 39, 42], fill=(196, 158, 102, 255), outline=(56, 38, 18, 255), width=2)
    d.line([(26, 32), (38, 32)], fill=(138, 102, 54, 255), width=2)
    return im


def extract_single_greek_column():
    # Usa a coluna jônica pixel-art de world_tiles_64.png (tile 13) aquecida em mármore alabastro + ouro
    col = clean_alpha_edge(get_tile(WORLD_SRC, 13))
    col = tone_tile(col, sat=0.55, bright=1.12, tint=(238, 224, 190), tint_alpha=0.22)
    return col


def draw_greek_column_cap():
    im = make_prop_canvas()
    col = extract_single_greek_column()
    # Pega apenas os 24px superiores (capitel e topo do fuste) para overlay
    top = col.crop((0, 0, 64, 26))
    im.paste(top, (0, 0), top)
    return im


def draw_broken_column():
    im = make_prop_canvas()
    col = extract_single_greek_column()
    bot = col.crop((0, 26, 64, 64))
    im.paste(bot, (0, 26), bot)
    d = ImageDraw.Draw(im)
    d.polygon([(20, 26), (29, 21), (36, 29), (44, 23), (44, 32), (20, 32)], fill=(216, 206, 184, 255), outline=(96, 86, 68, 255))
    return im


def draw_gold_brazier_single():
    # Usa o braseiro pixel-art de biome_tiles_64 (tile 61) com base dourada
    src = clean_alpha_edge(get_tile(BIOME_SRC, 61))
    return tone_tile(src, sat=1.05, bright=1.10, tint=(217, 170, 72), tint_alpha=0.22)


def draw_amphora_single():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.ellipse([21, 24, 43, 54], fill=(198, 146, 86, 255), outline=(64, 38, 18, 255), width=2)
    d.ellipse([25, 28, 33, 44], fill=(224, 178, 118, 255))
    d.rectangle([27, 14, 37, 26], fill=(214, 164, 102, 255), outline=(64, 38, 18, 255), width=2)
    d.arc([16, 18, 26, 34], 90, 270, fill=(217, 180, 90, 255), width=3)
    d.arc([38, 18, 48, 34], 270, 90, fill=(217, 180, 90, 255), width=3)
    d.line([(23, 36), (41, 36)], fill=(242, 210, 108, 255), width=2)
    return im


def draw_sanctuary_wall_mid():
    # Muralha de mármore esculpido pixel-art (biome_tiles_64 tile 37)
    im = get_tile(BIOME_SRC, 37).copy()
    return tone_tile(im, sat=0.90, bright=1.02)


def draw_sanctuary_wall_top():
    # Ameias pixel-art em mármore extraídas da parte sólida de WORLD_SRC tile 8 (y:16..34)
    src = clean_alpha_edge(get_tile(WORLD_SRC, 8), bg_max_val=16)
    src = tone_tile(src, sat=0.35, bright=1.24, tint=(235, 224, 198), tint_alpha=0.28)
    top = src.crop((0, 14, 64, 34))
    im = make_prop_canvas()
    im.paste(top, (0, 2), top)
    return im


def draw_mosaic_center():
    # Mosaico ornamental circular pixel-art de world_tiles_64 (63) com toque dourado
    src = clean_alpha_edge(get_tile(WORLD_SRC, 63))
    return tone_tile(src, sat=0.85, bright=1.08, tint=(217, 180, 90), tint_alpha=0.22)


def draw_mosaic_ring():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.ellipse([8, 8, 55, 55], outline=(217, 180, 90, 175), width=2)
    d.ellipse([20, 20, 43, 43], outline=(184, 174, 150, 155), width=1)
    return im


def draw_garden_flowers():
    # Tufo pixel-art de flores campestres com pétalas visíveis e folhas estilo Tibia
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    clusters = [
        (16, 24, (246, 214, 78)),
        (40, 18, (240, 120, 148)),
        (46, 42, (248, 228, 108)),
        (22, 46, (124, 202, 248)),
        (31, 33, (246, 164, 78)),
    ]
    for fx, fy, col in clusters:
        d.polygon([(fx - 5, fy + 5), (fx, fy + 1), (fx + 5, fy + 5)], fill=(48, 98, 36, 255))
        d.line([(fx - 3, fy + 4), (fx, fy + 1)], fill=(78, 138, 56, 255), width=2)
        d.line([(fx + 3, fy + 4), (fx, fy + 1)], fill=(78, 138, 56, 255), width=2)
        d.ellipse([fx - 3, fy - 3, fx + 3, fy + 3], fill=(*col, 255), outline=(44, 62, 32, 220))
        d.rectangle([fx - 1, fy - 1, fx + 1, fy + 1], fill=(255, 248, 210, 255))
    return im


def make_2x2_house_tiles(src_tile_id):
    """
    Constrói os 4 quadrantes 64x64 de uma casa 2x2 estilo Tibia a partir do sprite pixel-art de casa
    (world_tiles_64 tile 15 ou 56), preservando nitidez pixel-art e separando telhado em overlay!
    """
    base = clean_alpha_edge(get_tile(WORLD_SRC, src_tile_id))
    # Upscale 2x nearest para manter estética nítida Tibia 2D em bloco 2x2 (128x128)
    big = base.resize((128, 128), Image.Resampling.NEAREST)
    # Adiciona micro-linhas 1px de tijolo e telha para evitar blocos 2x2 muito grossos
    d = ImageDraw.Draw(big)
    for y in range(66, 124, 8):
        d.line([(10, y), (118, y)], fill=(38, 34, 42, 65), width=1)
    for y in range(18, 62, 7):
        d.line([(12, y), (116, y)], fill=(48, 24, 22, 60), width=1)

    roof_left = big.crop((0, 0, 64, 64))
    roof_right = big.crop((64, 0, 128, 64))
    wall_left = big.crop((0, 64, 64, 128))
    wall_right = big.crop((64, 64, 128, 128))
    return wall_left, wall_right, roof_left, roof_right


def draw_fence_v():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([27, 0, 35, 63], fill=(108, 74, 44, 255), outline=(36, 22, 12, 255), width=1)
    for py in (4, 26, 48):
        d.rectangle([24, py, 38, py + 11], fill=(134, 96, 56, 255), outline=(36, 22, 12, 255), width=2)
        d.line([(26, py + 2), (36, py + 2)], fill=(166, 124, 78, 255), width=1)
    return im


def draw_wooden_bridge():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([0, 8, 63, 55], fill=(96, 66, 38, 255))
    for x in range(0, 64, 8):
        d.rectangle([x, 12, x + 6, 51], fill=(134, 96, 58, 255), outline=(52, 34, 18, 255))
        d.line([(x + 1, 14), (x + 5, 14)], fill=(164, 122, 78, 255), width=1)
    d.rectangle([0, 6, 63, 12], fill=(82, 56, 32, 255), outline=(36, 22, 12, 255))
    d.rectangle([0, 51, 63, 57], fill=(82, 56, 32, 255), outline=(36, 22, 12, 255))
    return im


def draw_dark_totem():
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([24, 14, 40, 56], fill=(64, 60, 76, 255), outline=(22, 20, 30, 255), width=2)
    for y in range(20, 52, 8):
        d.line([(26, y), (38, y)], fill=(42, 38, 52, 255), width=1)
    d.rectangle([27, 22, 30, 25], fill=(175, 112, 255, 255))
    d.rectangle([34, 22, 37, 25], fill=(175, 112, 255, 255))
    d.line([(27, 34), (37, 34)], fill=(155, 77, 255, 220), width=2)
    return im


# Prepara sprites pixel-art limpos e intensos estilo Tibia de world_tiles_64 & biome_tiles_64
pine_raw = clean_alpha_edge(get_tile(WORLD_SRC, 40), bg_max_val=18)
pine_snow = crisp_prop(tone_tile(pine_raw, sat=0.95, bright=1.06, contrast=1.12, tint=(210, 232, 248), tint_alpha=0.20), sat=1.05)
pine_base, pine_top = split_canopy(pine_snow, 42)
olive_base, olive_top = split_canopy(crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 9)), sat=1.24, contrast=1.16), 40)
willow_base, willow_top = split_canopy(crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 43)), sat=1.24, contrast=1.16), 40)
well_base, well_top = split_canopy(crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 55)), sat=1.16, contrast=1.12), 26)
house_l, house_r, house_roof_l, house_roof_r = make_2x2_house_tiles(15)
house_l = tone_tile(house_l, sat=1.16, contrast=1.12)
house_r = tone_tile(house_r, sat=1.16, contrast=1.12)
house_roof_l = tone_tile(house_roof_l, sat=1.20, contrast=1.12)
house_roof_r = tone_tile(house_roof_r, sat=1.20, contrast=1.12)

# Penhasco sólido pixel-art extraído de biome_tiles_64 tile 55
cliff_base_im = tone_tile(get_tile(BIOME_SRC, 55), sat=0.90, bright=1.14, contrast=1.14, tint=(54, 58, 78), tint_alpha=0.22)
cliff_top_im = make_prop_canvas()
cd = ImageDraw.Draw(cliff_top_im)
cd.polygon([(0, 4), (63, 4), (63, 18), (44, 13), (22, 18), (0, 12)], fill=(76, 84, 108, 255), outline=(26, 30, 42, 255))
cd.line([(0, 4), (63, 4)], fill=(118, 128, 158, 255), width=2)

snow_cart_clean = crisp_prop(clean_alpha_edge(get_tile(BIOME_SRC, 29), bg_bright_min=228, remove_white=True), sat=1.10)
warm_cart = crisp_prop(tone_tile(clean_alpha_edge(get_tile(BIOME_SRC, 29), bg_bright_min=228, remove_white=True), sat=1.25, bright=0.95, contrast=1.14, tint=(154, 96, 44), tint_alpha=0.38), sat=1.15)

dark_boulder_im = crisp_prop(tone_tile(clean_alpha_edge(get_tile(WORLD_SRC, 11)), sat=0.95, bright=0.90, contrast=1.15, tint=(46, 52, 68), tint_alpha=0.18), sat=1.0)

def draw_sanctuary_clock():
    """Relógio de Fogo do Santuário de Atena com 12 chamas zodiacais."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    # Base octogonal de mármore & ouro
    d.rectangle([16, 46, 48, 58], fill=(214, 202, 174, 255), outline=(44, 38, 28, 255), width=2)
    d.rectangle([20, 42, 44, 48], fill=(217, 178, 72, 255), outline=(72, 50, 14, 255), width=1)
    # Corpo da torre
    d.rectangle([22, 24, 42, 43], fill=(228, 218, 192, 255), outline=(52, 44, 32, 255), width=2)
    d.line([(26, 26), (26, 41)], fill=(184, 172, 146, 255), width=1)
    d.line([(38, 26), (38, 41)], fill=(184, 172, 146, 255), width=1)
    # Mostrador dourado circular com 12 chamas
    d.ellipse([14, 4, 50, 40], fill=(42, 46, 68, 255), outline=(235, 192, 74, 255), width=3)
    d.ellipse([19, 9, 45, 35], fill=(26, 30, 48, 255), outline=(176, 134, 44, 255), width=1)
    for k in range(12):
        ang = math.radians(k * 30 - 90)
        fx = 32 + int(round(math.cos(ang) * 14))
        fy = 22 + int(round(math.sin(ang) * 14))
        col = (108, 212, 255, 255) if k < 9 else (255, 196, 72, 255)
        d.rectangle([fx - 1, fy - 2, fx + 1, fy + 1], fill=col)
    # Ponteiro dourado
    d.line([(32, 22), (32, 13)], fill=(255, 224, 108, 255), width=2)
    d.line([(32, 22), (39, 25)], fill=(255, 224, 108, 255), width=2)
    return im


def draw_pandora_box():
    """Caixa de Pandora (Urna de Armadura de Bronze/Ouro)."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([16, 18, 48, 54], fill=(168, 134, 68, 255), outline=(36, 24, 10, 255), width=2)
    d.rectangle([19, 21, 45, 51], fill=(196, 158, 84, 255), outline=(92, 66, 24, 255), width=1)
    # Alças laterais e relevo zodiacal
    d.rectangle([13, 28, 16, 42], fill=(217, 180, 90, 255), outline=(36, 24, 10, 255))
    d.rectangle([48, 28, 51, 42], fill=(217, 180, 90, 255), outline=(36, 24, 10, 255))
    d.polygon([(32, 26), (40, 36), (32, 46), (24, 36)], fill=(242, 210, 112, 255), outline=(96, 68, 18, 255))
    d.rectangle([30, 34, 34, 38], fill=(82, 196, 255, 255))
    return im


def draw_quest_chest(opened=False):
    """Baú de Quest estilo Tibia OT (fechado ou aberto)."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    if not opened:
        d.rounded_rectangle([14, 26, 50, 52], radius=3, fill=(138, 82, 34, 255), outline=(28, 16, 8, 255), width=2)
        d.rectangle([14, 24, 50, 36], fill=(168, 104, 44, 255), outline=(28, 16, 8, 255), width=2)
        # Faixas e fecho dourado
        d.rectangle([18, 24, 22, 52], fill=(235, 192, 74, 255), outline=(64, 42, 10, 255))
        d.rectangle([42, 24, 46, 52], fill=(235, 192, 74, 255), outline=(64, 42, 10, 255))
        d.rectangle([29, 32, 35, 40], fill=(255, 224, 108, 255), outline=(64, 42, 10, 255))
    else:
        d.rectangle([14, 18, 50, 30], fill=(112, 64, 24, 255), outline=(28, 16, 8, 255), width=2)
        d.rectangle([14, 32, 50, 52], fill=(138, 82, 34, 255), outline=(28, 16, 8, 255), width=2)
        d.rectangle([18, 30, 46, 38], fill=(32, 22, 14, 255))
        d.rectangle([18, 32, 22, 52], fill=(208, 166, 62, 255), outline=(64, 42, 10, 255))
        d.rectangle([42, 32, 46, 52], fill=(208, 166, 62, 255), outline=(64, 42, 10, 255))
    return im


def draw_gold_carpet(vertical=True):
    """Tapete real carmesim com borda dourada para Templos das Doze Casas."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    if vertical:
        d.rectangle([10, 0, 53, 63], fill=(142, 28, 38, 235))
        d.rectangle([10, 0, 14, 63], fill=(224, 184, 72, 245))
        d.rectangle([49, 0, 53, 63], fill=(224, 184, 72, 245))
        d.line([(16, 0), (16, 63)], fill=(96, 16, 24, 230), width=1)
        d.line([(47, 0), (47, 63)], fill=(96, 16, 24, 230), width=1)
        for y in (12, 32, 52):
            d.polygon([(32, y - 5), (38, y), (32, y + 5), (26, y)], outline=(238, 198, 88, 210))
    else:
        d.rectangle([0, 10, 63, 53], fill=(142, 28, 38, 235))
        d.rectangle([0, 10, 63, 14], fill=(224, 184, 72, 245))
        d.rectangle([0, 49, 63, 53], fill=(224, 184, 72, 245))
        d.line([(0, 16), (63, 16)], fill=(96, 16, 24, 230), width=1)
        d.line([(0, 47), (63, 47)], fill=(96, 16, 24, 230), width=1)
        for x in (12, 32, 52):
            d.polygon([(x, 26), (x + 5, 32), (x, 38), (x - 5, 32)], outline=(238, 198, 88, 210))
    return im


def draw_demon_roses():
    """Rosas Diabólicas Reais da Casa de Peixes."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.ellipse([10, 20, 54, 56], fill=(26, 68, 22, 255), outline=(14, 34, 12, 255), width=2)
    d.ellipse([14, 16, 50, 48], fill=(38, 92, 30, 255))
    for rx, ry, col in [(22, 28, (214, 34, 62)), (38, 24, (176, 18, 44)), (30, 38, (236, 54, 82)), (42, 40, (98, 18, 34)), (18, 40, (204, 32, 58))]:
        d.ellipse([rx - 5, ry - 5, rx + 5, ry + 5], fill=(*col, 255), outline=(42, 8, 16, 255))
        d.rectangle([rx - 1, ry - 1, rx + 1, ry + 1], fill=(255, 168, 184, 255))
    return im


def draw_waterfall_tile():
    """Cachoeira de Rozan pixel-art."""
    im = Image.new("RGBA", (64, 64), (30, 108, 182, 255))
    d = ImageDraw.Draw(im)
    rng = random.Random(777)
    for x in range(0, 64, 4):
        col = (44, 134, 212) if (x // 4) % 2 == 0 else (28, 96, 168)
        d.rectangle([x, 0, x + 3, 63], fill=(*col, 255))
    for _ in range(28):
        wx = rng.randint(2, 58)
        wy = rng.randint(2, 56)
        d.line([(wx, wy), (wx, min(63, wy + rng.randint(4, 12)))], fill=(196, 238, 255, 220), width=2)
    d.rectangle([0, 54, 63, 63], fill=(214, 244, 255, 200))
    return im


def draw_level_door():
    """Portão Selado / Level Door estilo OT Server."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([10, 6, 54, 60], fill=(208, 192, 158, 255), outline=(42, 34, 24, 255), width=2)
    d.rectangle([18, 14, 46, 58], fill=(124, 32, 38, 255), outline=(228, 186, 72, 255), width=2)
    d.ellipse([26, 26, 38, 38], fill=(255, 92, 92, 255), outline=(255, 220, 120, 255), width=2)
    return im


def draw_pz_rune_tile():
    """Runa sutil dourada demarcando Protection Zone (Safe Zone)."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.ellipse([10, 10, 53, 53], outline=(232, 192, 82, 90), width=1)
    d.polygon([(32, 14), (48, 32), (32, 50), (16, 32)], outline=(232, 192, 82, 75))
    return im


def draw_poseidon_pillar():
    """Pilar dos 7 Mares (Templo Submarino de Poseidon)."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([16, 8, 48, 58], fill=(38, 92, 142, 255), outline=(14, 34, 58, 255), width=2)
    d.rectangle([13, 6, 51, 14], fill=(218, 184, 78, 255), outline=(58, 42, 12, 255), width=2)
    d.rectangle([13, 52, 51, 60], fill=(218, 184, 78, 255), outline=(58, 42, 12, 255), width=2)
    d.line([(24, 16), (24, 50)], fill=(78, 152, 212, 255), width=2)
    d.line([(40, 16), (40, 50)], fill=(78, 152, 212, 255), width=2)
    # Tridente central
    d.line([(32, 20), (32, 44)], fill=(242, 210, 102, 255), width=2)
    d.line([(27, 25), (37, 25)], fill=(242, 210, 102, 255), width=2)
    d.line([(27, 19), (27, 25)], fill=(242, 210, 102, 255), width=2)
    d.line([(37, 19), (37, 25)], fill=(242, 210, 102, 255), width=2)
    return im


sal_raw = tone_tile(clean_alpha_edge(get_tile(WORLD_SRC, 9)), sat=1.35, bright=1.10, contrast=1.16, tint=(242, 206, 84), tint_alpha=0.22)
sal_base, sal_top = split_canopy(add_pixel_outline(sal_raw), 40)
gold_statue_im = add_pixel_outline(tone_tile(clean_alpha_edge(get_tile(BIOME_SRC, 42)), sat=1.40, bright=1.12, contrast=1.14, tint=(244, 198, 72), tint_alpha=0.32))
blue_brazier_im = add_pixel_outline(tone_tile(clean_alpha_edge(get_tile(BIOME_SRC, 13)), sat=1.35, bright=1.12, contrast=1.14, tint=(72, 188, 255), tint_alpha=0.28))

def draw_greek_cypress():
    """Cipreste mediterrâneo alto para o Santuário na Grécia (base + copa)."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    # Tronco e sombra azul-arroxeada na base
    d.ellipse([20, 52, 44, 60], fill=(38, 36, 56, 175))
    d.rectangle([28, 44, 36, 56], fill=(104, 66, 36, 255), outline=(28, 22, 34, 255))
    # Corpo cônico verde-escuro 3 tons
    d.polygon([(32, 4), (44, 38), (42, 48), (22, 48), (20, 38)], fill=(38, 86, 42, 255), outline=(22, 24, 38, 255))
    d.polygon([(32, 7), (24, 38), (32, 46)], fill=(62, 118, 56, 255))
    d.polygon([(32, 7), (41, 38), (33, 46)], fill=(26, 62, 34, 255))
    base, top = split_canopy(im, 28)
    return base, top


def draw_greek_pediment_ruin():
    """Frontão triangular dórico partido caído no chão."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.polygon([(8, 44), (30, 20), (46, 36), (56, 48), (12, 52)], fill=(228, 218, 194, 255), outline=(44, 42, 66, 255), width=2)
    d.polygon([(14, 42), (30, 26), (42, 38)], fill=(198, 188, 170, 255))
    d.line([(36, 28), (44, 48)], fill=(78, 76, 102, 255), width=2)
    return im


def draw_white_house_greek():
    """Casa caiada branca grega de Rodório com telhado de telha laranja."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    # Parede caiada branca com sombra azul-violeta
    d.rectangle([8, 24, 56, 58], fill=(238, 240, 246, 255), outline=(42, 44, 68, 255), width=2)
    d.rectangle([42, 26, 54, 56], fill=(198, 204, 224, 255))
    # Telhado terracota laranja vivo
    d.polygon([(4, 26), (32, 8), (60, 26)], fill=(218, 92, 42, 255), outline=(48, 28, 24, 255), width=2)
    for tx in range(12, 54, 8):
        d.line([(tx, 24), (32, 11)], fill=(176, 64, 26, 255), width=1)
    # Porta azul mediterrânea e janelinha
    d.rectangle([26, 38, 38, 58], fill=(56, 116, 184, 255), outline=(36, 42, 68, 255), width=1)
    d.rectangle([13, 34, 21, 42], fill=(64, 134, 204, 255), outline=(36, 42, 68, 255), width=1)
    return im


def draw_armor_grave():
    """Cemitério de Armaduras: esqueleto, armadura quebrada e espada cravada."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    # Pedra/chão e armadura quebrada
    d.ellipse([14, 40, 48, 56], fill=(82, 88, 108, 255), outline=(32, 34, 48, 255), width=1)
    d.polygon([(16, 44), (28, 36), (36, 44), (24, 52)], fill=(172, 138, 86, 255), outline=(36, 30, 28, 255), width=1)
    d.ellipse([36, 38, 46, 48], fill=(224, 222, 214, 255), outline=(42, 40, 56, 255), width=1) # crânio
    d.rectangle([38, 42, 40, 44], fill=(32, 32, 48, 255))
    d.rectangle([42, 42, 44, 44], fill=(32, 32, 48, 255))
    # Espada cravada diagonal
    d.line([(26, 46), (48, 14)], fill=(198, 214, 232, 255), width=3)
    d.line([(42, 16), (52, 22)], fill=(218, 180, 74, 255), width=3)
    return im


def draw_burnt_shack():
    """Casebre queimado do Mestre Guilty com máscara demoníaca vermelha."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([8, 24, 56, 58], fill=(74, 56, 54, 255), outline=(28, 18, 20, 255), width=2)
    d.polygon([(6, 26), (32, 10), (58, 26)], fill=(54, 34, 32, 255), outline=(28, 18, 20, 255), width=2)
    d.rectangle([26, 38, 38, 58], fill=(26, 16, 18, 255))
    # Máscara demoníaca vermelha pendurada na frente
    d.ellipse([40, 32, 50, 44], fill=(196, 42, 46, 255), outline=(28, 14, 18, 255), width=1)
    d.rectangle([42, 36, 44, 38], fill=(255, 224, 120, 255))
    d.rectangle([46, 36, 48, 38], fill=(255, 224, 120, 255))
    return im


def draw_bamboo_clump():
    """Bambuzal chinês para Rozan."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    for bx, bh in [(18, 10), (28, 6), (38, 12), (46, 18)]:
        d.line([(bx, 56), (bx + 2, bh)], fill=(78, 152, 62, 255), width=4)
        for ky in range(bh + 6, 54, 10):
            d.line([(bx - 1, ky), (bx + 4, ky)], fill=(42, 88, 36, 255), width=1)
        d.ellipse([bx - 8, bh - 2, bx + 10, bh + 12], fill=(96, 174, 72, 225), outline=(28, 62, 24, 255))
    return im


def draw_hades_gravestone():
    """Lápide sombria de Giudecca / Elísios."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([18, 16, 46, 54], radius=10, fill=(134, 128, 154, 255), outline=(36, 32, 52, 255), width=2)
    d.line([(32, 24), (32, 42)], fill=(72, 66, 92, 255), width=2)
    d.line([(24, 30), (40, 30)], fill=(72, 66, 92, 255), width=2)
    d.rectangle([14, 50, 50, 58], fill=(98, 92, 118, 255), outline=(36, 32, 52, 255))
    return im


def draw_zodiac_floor_ring():
    """Círculo de mármore branco-creme com símbolos zodiacais gravados."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.ellipse([6, 6, 58, 58], fill=(234, 226, 204, 255), outline=(176, 148, 72, 255), width=2)
    d.ellipse([14, 14, 50, 50], outline=(112, 120, 158, 220), width=2)
    for k in range(12):
        ang = math.radians(k * 30)
        sx = 32 + int(round(math.cos(ang) * 21))
        sy = 32 + int(round(math.sin(ang) * 21))
        d.rectangle([sx - 2, sy - 2, sx + 2, sy + 2], fill=(72, 156, 232, 255))
    return im


def draw_bandit_tent():
    """Tenda rasgada dos Bandidos de Rodório."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.polygon([(8, 52), (32, 16), (56, 52)], fill=(142, 92, 56, 255), outline=(36, 24, 18, 255), width=2)
    d.polygon([(24, 52), (32, 28), (40, 52)], fill=(42, 30, 26, 255))
    return im


def draw_sunken_arena_wall():
    """Arquibancada de pedra grega para a arena de treino."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.rectangle([2, 16, 62, 58], fill=(194, 182, 156, 255), outline=(44, 42, 64, 255), width=2)
    for sy in (26, 38, 50):
        d.line([(4, sy), (60, sy)], fill=(138, 128, 108, 255), width=2)
    return im


def draw_clothesline():
    """Varal de roupas mediterrâneo da vila de Rodório."""
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    d.line([(10, 18), (10, 56)], fill=(104, 68, 36, 255), width=3)
    d.line([(54, 18), (54, 56)], fill=(104, 68, 36, 255), width=3)
    d.line([(10, 22), (54, 22)], fill=(214, 206, 188, 255), width=1)
    d.rectangle([16, 22, 26, 36], fill=(232, 236, 244, 255), outline=(56, 60, 84, 255))
    d.rectangle([30, 22, 42, 34], fill=(74, 138, 204, 255), outline=(42, 52, 84, 255))
    d.rectangle([44, 22, 51, 35], fill=(218, 98, 54, 255), outline=(52, 32, 28, 255))
    return im


def draw_zodiac_placeholder(bg_col, fg_col, shape="pillar"):
    im = make_prop_canvas()
    d = ImageDraw.Draw(im)
    outline = (28, 28, 48, 255)
    if shape == "crystal_wall":
        d.polygon([(8, 56), (14, 14), (26, 6), (38, 12), (50, 6), (56, 56)], fill=(*bg_col, 235), outline=outline, width=2)
        d.line([(24, 12), (24, 52)], fill=(*fg_col, 255), width=2)
        d.line([(42, 16), (42, 52)], fill=(*fg_col, 255), width=2)
    elif shape == "bull_horns":
        d.rectangle([20, 36, 44, 58], fill=(*bg_col, 255), outline=outline, width=2)
        d.polygon([(12, 10), (22, 36), (28, 36), (18, 18)], fill=(*fg_col, 255), outline=outline, width=2)
        d.polygon([(52, 10), (42, 36), (36, 36), (46, 18)], fill=(*fg_col, 255), outline=outline, width=2)
    elif shape == "illusion_mirror":
        d.rounded_rectangle([14, 6, 50, 56], radius=12, fill=(*bg_col, 255), outline=(*fg_col, 255), width=3)
        d.line([(32, 10), (32, 52)], fill=(255, 255, 255, 220), width=2)
    elif shape == "soul_wall":
        d.rectangle([6, 8, 58, 58], fill=(*bg_col, 255), outline=outline, width=2)
        for sx, sy in [(20, 24), (42, 24), (31, 42)]:
            d.ellipse([sx - 6, sy - 7, sx + 6, sy + 7], fill=(*fg_col, 220), outline=outline)
            d.point((sx - 2, sy - 2), fill=(255, 255, 255, 255))
            d.point((sx + 2, sy - 2), fill=(255, 255, 255, 255))
    elif shape == "spectral_flame":
        d.ellipse([18, 44, 46, 56], fill=(42, 36, 66, 200))
        d.polygon([(32, 8), (48, 36), (38, 52), (26, 52), (16, 36)], fill=(*bg_col, 235), outline=outline, width=2)
        d.polygon([(32, 18), (40, 38), (32, 48), (24, 38)], fill=(*fg_col, 255))
    elif shape == "lion_statue":
        d.rectangle([16, 44, 48, 58], fill=(198, 178, 138, 255), outline=outline, width=2)
        d.ellipse([16, 12, 48, 44], fill=(*bg_col, 255), outline=outline, width=2)
        d.ellipse([22, 18, 42, 38], fill=(*fg_col, 255), outline=outline)
    elif shape == "lotus_pond":
        d.ellipse([6, 14, 58, 56], fill=(44, 128, 184, 255), outline=(218, 206, 176, 255), width=3)
        d.ellipse([16, 26, 34, 42], fill=(56, 152, 74, 255))
        d.polygon([(36, 38), (42, 22), (48, 38), (54, 28), (44, 44), (32, 28)], fill=(*fg_col, 255), outline=outline)
    elif shape == "incense_burner":
        d.rectangle([24, 44, 40, 56], fill=(*bg_col, 255), outline=outline, width=2)
        d.ellipse([18, 28, 46, 46], fill=(*fg_col, 255), outline=outline, width=2)
        d.arc([24, 6, 40, 28], start=180, end=360, fill=(224, 238, 255, 200), width=2)
    elif shape == "weapon_rack":
        d.rectangle([10, 14, 54, 56], fill=(118, 76, 38, 255), outline=outline, width=2)
        for wx in (18, 28, 38, 46):
            d.line([(wx, 18), (wx, 52)], fill=(*fg_col, 255), width=3)
    elif shape == "libra_scales":
        d.rectangle([28, 14, 36, 56], fill=(*bg_col, 255), outline=outline, width=2)
        d.line([(10, 18), (54, 18)], fill=(*fg_col, 255), width=3)
        d.polygon([(8, 38), (22, 38), (15, 20)], fill=(*fg_col, 230), outline=outline)
        d.polygon([(42, 38), (56, 38), (49, 20)], fill=(*fg_col, 230), outline=outline)
    elif shape == "crimson_spike":
        d.polygon([(12, 54), (22, 16), (30, 54)], fill=(*bg_col, 255), outline=outline, width=2)
        d.polygon([(26, 56), (36, 10), (46, 56)], fill=(*fg_col, 255), outline=outline, width=2)
        d.polygon([(40, 54), (48, 24), (56, 54)], fill=(*bg_col, 255), outline=outline, width=2)
    elif shape == "scorpion_statue":
        d.rectangle([16, 44, 48, 58], fill=(120, 48, 52, 255), outline=outline, width=2)
        d.ellipse([20, 26, 44, 46], fill=(*bg_col, 255), outline=outline, width=2)
        d.arc([24, 8, 50, 32], start=270, end=120, fill=(*fg_col, 255), width=4)
    elif shape == "centaur_statue":
        d.rectangle([14, 46, 50, 58], fill=(214, 198, 162, 255), outline=outline, width=2)
        d.polygon([(20, 46), (26, 22), (38, 16), (48, 28), (42, 46)], fill=(*bg_col, 255), outline=outline, width=2)
        d.line([(36, 18), (54, 10)], fill=(*fg_col, 255), width=3)
    elif shape == "excalibur_sword":
        d.polygon([(12, 56), (22, 38), (42, 38), (52, 56)], fill=(96, 102, 124, 255), outline=outline, width=2)
        d.line([(32, 8), (32, 44)], fill=(232, 244, 255, 255), width=4)
        d.line([(20, 18), (44, 18)], fill=(*fg_col, 255), width=4)
    elif shape == "poison_rose":
        for rx, ry in [(20, 24), (42, 26), (30, 42)]:
            d.line([(rx, ry + 6), (rx, ry + 14)], fill=(48, 118, 46, 255), width=2)
            d.ellipse([rx - 8, ry - 8, rx + 8, ry + 8], fill=(*bg_col, 255), outline=outline, width=1)
            d.ellipse([rx - 4, ry - 4, rx + 4, ry + 4], fill=(*fg_col, 255))
    else:
        d.ellipse([10, 24, 54, 52], fill=(*bg_col, 255), outline=outline, width=2)
        d.ellipse([18, 28, 46, 44], fill=(*fg_col, 200))
    return im


cypress_base, cypress_top = draw_greek_cypress()

props_atlas = Image.new("RGBA", (512, 1088), (0, 0, 0, 0))
props_meta = {"tileSize": 64, "cols": 8, "rows": 17, "props": {}}

PROPS_LIST = [
    # 300..323: Asgard
    ("snow_pine", pine_base),
    ("snow_pine_canopy", pine_top),
    ("fallen_log", draw_fallen_log()),
    ("ice_boulder", tone_tile(clean_alpha_edge(get_tile(WORLD_SRC, 11)), sat=0.70, bright=1.15, tint=(180, 214, 240), tint_alpha=0.25)),
    ("ice_crystal", clean_alpha_edge(get_tile(BIOME_SRC, 18), bg_bright_min=228, remove_white=True)),
    ("stalagmite", draw_stalagmite()),
    ("nordic_rune", clean_alpha_edge(get_tile(BIOME_SRC, 23), bg_bright_min=228, remove_white=True)),
    ("nordic_banner", draw_banner((42, 108, 178), (224, 190, 92))),
    ("valhalla_ruin", clean_alpha_edge(get_tile(BIOME_SRC, 20), bg_bright_min=228, remove_white=True)),
    ("asgard_statue", clean_alpha_edge(get_tile(BIOME_SRC, 26), bg_bright_min=228, remove_white=True)),
    ("nordic_totem", draw_nordic_totem()),
    ("frozen_skeleton", draw_frozen_skeleton()),
    ("campfire", draw_campfire()),
    ("camp_tent", clean_alpha_edge(get_tile(WORLD_SRC, 59))),
    ("ice_bridge", draw_ice_bridge()),
    ("snow_bush", clean_alpha_edge(get_tile(BIOME_SRC, 25), bg_bright_min=228, remove_white=True)),
    ("ice_pillar", clean_alpha_edge(get_tile(BIOME_SRC, 21), bg_bright_min=228, remove_white=True)),
    ("ice_arch", clean_alpha_edge(get_tile(BIOME_SRC, 22), bg_bright_min=228, remove_white=True)),
    ("ice_chest", clean_alpha_edge(get_tile(BIOME_SRC, 30), bg_bright_min=228, remove_white=True)),
    ("wooden_spikes", clean_alpha_edge(get_tile(BIOME_SRC, 28), bg_bright_min=228, remove_white=True)),
    ("snow_cart", snow_cart_clean),
    ("snow_footprints", draw_snow_footprints()),
    ("ice_pebbles", draw_ice_pebbles()),
    ("ice_portal", clean_alpha_edge(get_tile(BIOME_SRC, 27), bg_bright_min=228, remove_white=True)),

    # 324..337: Santuário de Atena (Tibia 2D pixel art!)
    ("greek_column", extract_single_greek_column()),
    ("greek_column_broken", draw_broken_column()),
    ("athena_statue", clean_alpha_edge(get_tile(BIOME_SRC, 42))),
    ("gold_brazier", draw_gold_brazier_single()),
    ("marble_fountain", clean_alpha_edge(get_tile(BIOME_SRC, 40))),
    ("olive_tree", olive_base),
    ("olive_tree_canopy", olive_top),
    ("sanctuary_banner", draw_banner((168, 44, 52), (242, 201, 76))),
    ("training_dummy", draw_training_dummy()),
    ("amphora_gold", draw_amphora_single()),
    ("vine_ruins", clean_alpha_edge(get_tile(BIOME_SRC, 44))),
    ("zodiac_gate", clean_alpha_edge(get_tile(BIOME_SRC, 43))),
    ("sanctuary_portal", clean_alpha_edge(get_tile(BIOME_SRC, 46))),
    ("garden_flowers", draw_garden_flowers()),

    # 338..345: Rodório / Jamiel legados limpos
    ("dark_pillar", clean_alpha_edge(get_tile(BIOME_SRC, 8))),
    ("dark_statue", clean_alpha_edge(get_tile(BIOME_SRC, 9))),
    ("dark_altar", clean_alpha_edge(get_tile(BIOME_SRC, 10))),
    ("dark_brazier", clean_alpha_edge(get_tile(BIOME_SRC, 13))),
    ("dark_armor_pile", clean_alpha_edge(get_tile(BIOME_SRC, 14))),
    ("dark_gate", clean_alpha_edge(get_tile(BIOME_SRC, 15))),
    ("dark_portal", clean_alpha_edge(get_tile(BIOME_SRC, 12))),
    ("dark_ruin_wall", clean_alpha_edge(get_tile(BIOME_SRC, 5))),

    # 346..353: Vulcânico / Ilha da Rainha da Morte
    ("obsidian_crystals", clean_alpha_edge(get_tile(BIOME_SRC, 53))),
    ("red_crystals", clean_alpha_edge(get_tile(BIOME_SRC, 62))),
    ("volcano_vent", clean_alpha_edge(get_tile(BIOME_SRC, 59))),
    ("burnt_tree", clean_alpha_edge(get_tile(BIOME_SRC, 60))),
    ("fire_brazier", clean_alpha_edge(get_tile(BIOME_SRC, 61))),
    ("petrified_statue", clean_alpha_edge(get_tile(BIOME_SRC, 58))),
    ("ember_rocks", clean_alpha_edge(get_tile(BIOME_SRC, 54))),
    ("obsidian_arch", clean_alpha_edge(get_tile(BIOME_SRC, 57))),

    # 354..379: Estruturas & Decorações Tibia 2D para Santuário e Rodório / Jamiel
    ("sanctuary_wall_mid", draw_sanctuary_wall_mid()),
    ("sanctuary_wall_top", draw_sanctuary_wall_top()),
    ("sanctuary_stair", get_tile(BIOME_SRC, 34).copy()),
    ("planter_curb", clean_alpha_edge(get_tile(WORLD_SRC, 14))),
    ("mosaic_center", draw_mosaic_center()),
    ("marble_bench", tone_tile(clean_alpha_edge(get_tile(WORLD_SRC, 52)), sat=0.45, bright=1.18, tint=(230, 222, 200), tint_alpha=0.22)),
    ("sanctuary_altar", clean_alpha_edge(get_tile(BIOME_SRC, 41))),
    ("greek_column_cap", draw_greek_column_cap()),
    ("house_stone_front", house_l),
    ("house_stone_side", house_r),
    ("house_roof_left", house_roof_l),
    ("house_roof_right", house_roof_r),
    ("wooden_fence_h", clean_alpha_edge(get_tile(WORLD_SRC, 50))),
    ("wooden_fence_v", draw_fence_v()),
    ("village_well", well_base),
    ("village_well_roof", well_top),
    ("market_stall", clean_alpha_edge(get_tile(WORLD_SRC, 58))),
    ("wooden_cart", warm_cart),
    ("wooden_bridge", draw_wooden_bridge()),
    ("cliff_wall", cliff_base_im),
    ("cliff_top_edge", cliff_top_im),
    ("dark_boulder", dark_boulder_im),
    ("purple_crystal_cluster", clean_alpha_edge(get_tile(WORLD_SRC, 47))),
    ("warm_torch", clean_alpha_edge(get_tile(BIOME_SRC, 61))),
    ("dark_totem", draw_dark_totem()),
    ("mosaic_ring", draw_mosaic_ring()),

    # 380..387: Props adicionais estilo Tibia (caixotes, placas, arbustos, salgueiro, ruínas com musgo, rochas)
    ("crates_stack", crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 54)), sat=1.22, contrast=1.15)),
    ("wooden_signpost", crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 53)), sat=1.22, contrast=1.15)),
    ("bush_green", crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 10)), sat=1.26, contrast=1.16)),
    ("bush_flowers", crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 45)), sat=1.26, contrast=1.16)),
    ("willow_tree", willow_base),
    ("willow_tree_canopy", willow_top),
    ("ruin_moss", crisp_prop(clean_alpha_edge(get_tile(WORLD_SRC, 60)), sat=1.18, contrast=1.14)),
    ("rock_cluster_b", crisp_prop(tone_tile(clean_alpha_edge(get_tile(WORLD_SRC, 12)), sat=1.05, bright=0.96, contrast=1.15, tint=(54, 58, 76), tint_alpha=0.14), sat=1.0)),

    # 388..403: Marcos Icônicos CDZ & Mecânicas OT Server
    ("sanctuary_clock", draw_sanctuary_clock()),
    ("pandora_box", draw_pandora_box()),
    ("quest_chest", draw_quest_chest(False)),
    ("quest_chest_open", draw_quest_chest(True)),
    ("blue_flame_brazier", blue_brazier_im),
    ("demon_roses", draw_demon_roses()),
    ("gold_carpet_v", draw_gold_carpet(True)),
    ("gold_carpet_h", draw_gold_carpet(False)),
    ("golden_zodiac_statue", gold_statue_im),
    ("waterfall_tile", draw_waterfall_tile()),
    ("level_door", draw_level_door()),
    ("sal_tree", sal_base),
    ("sal_tree_canopy", sal_top),
    ("poseidon_pillar", draw_poseidon_pillar()),
    ("pz_rune_tile", draw_pz_rune_tile()),
    ("zodiac_torch", draw_gold_brazier_single()),

    # 404..419: Fidelidade Anime 1986 (Grécia, Rodório, Jamiel, Rainha da Morte, Rozan, Hades)
    ("greek_cypress", cypress_base),
    ("greek_cypress_canopy", cypress_top),
    ("greek_pediment_ruin", draw_greek_pediment_ruin()),
    ("white_house_greek", draw_white_house_greek()),
    ("anime_brazier", draw_gold_brazier_single()),
    ("athena_banner", draw_banner((188, 36, 46), (248, 212, 82))),
    ("armor_grave", draw_armor_grave()),
    ("burnt_shack", draw_burnt_shack()),
    ("black_phoenix_banner", draw_banner((34, 30, 42), (186, 56, 42))),
    ("bamboo_clump", draw_bamboo_clump()),
    ("hades_gravestone", draw_hades_gravestone()),
    ("zodiac_floor_ring", draw_zodiac_floor_ring()),
    ("bandit_tent", draw_bandit_tent()),
    ("greek_stair_stone", get_tile(BIOME_SRC, 34).copy()),
    ("sunken_arena_wall", draw_sunken_arena_wall()),
    ("clothesline_laundry", draw_clothesline()),

    # 420..435: Assinaturas das 12 Casas & Hazards configuráveis
    ("crystal_wall", draw_zodiac_placeholder((130, 212, 255), (232, 250, 255), "crystal_wall")),
    ("bull_horns_pillar", draw_zodiac_placeholder((196, 156, 72), (255, 224, 118), "bull_horns")),
    ("illusion_mirror", draw_zodiac_placeholder((128, 92, 204), (220, 200, 255), "illusion_mirror")),
    ("soul_wall", draw_zodiac_placeholder((64, 58, 92), (168, 224, 248), "soul_wall")),
    ("spectral_flame", draw_zodiac_placeholder((102, 58, 198), (118, 232, 255), "spectral_flame")),
    ("lion_statue", draw_zodiac_placeholder((224, 178, 64), (255, 228, 128), "lion_statue")),
    ("lotus_pond", draw_zodiac_placeholder((44, 128, 184), (255, 168, 206), "lotus_pond")),
    ("incense_burner", draw_zodiac_placeholder((168, 124, 54), (242, 206, 98), "incense_burner")),
    ("weapon_rack", draw_zodiac_placeholder((118, 76, 38), (246, 210, 88), "weapon_rack")),
    ("libra_scales", draw_zodiac_placeholder((202, 162, 62), (255, 228, 118), "libra_scales")),
    ("crimson_spike", draw_zodiac_placeholder((158, 34, 48), (232, 74, 86), "crimson_spike")),
    ("scorpion_statue", draw_zodiac_placeholder((186, 44, 54), (248, 108, 96), "scorpion_statue")),
    ("centaur_statue", draw_zodiac_placeholder((228, 188, 74), (255, 236, 146), "centaur_statue")),
    ("excalibur_sword", draw_zodiac_placeholder((96, 102, 124), (244, 212, 92), "excalibur_sword")),
    ("poison_rose", draw_zodiac_placeholder((198, 36, 86), (255, 118, 158), "poison_rose")),
    ("crimson_sand_dunes", draw_zodiac_placeholder((188, 64, 56), (228, 112, 96), "dunes")),
]

for idx, (pkey, pimg) in enumerate(PROPS_LIST):
    gx = (idx % 8) * 64
    gy = (idx // 8) * 64
    props_atlas.paste(pimg, (gx, gy))
    props_meta["props"][pkey] = idx

props_atlas.save(os.path.join(OUT_DIR, "props_atlas_64.png"))
with open(os.path.join(OUT_DIR, "props_atlas_64.json"), "w", encoding="utf-8") as f:
    json.dump(props_meta, f, indent=2)

print("Generated terrain_atlas_64.png & props_atlas_64.png:", len(terrain_meta["terrains"]), "terrains,", len(props_meta["props"]), "props")
