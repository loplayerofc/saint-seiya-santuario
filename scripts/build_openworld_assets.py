#!/usr/bin/env python3
"""
Constrói os assets modulares 64x64 e spritesheets 4-direções individuais
para Saint Seiya Open World MMORPG 2D (estilo OT Tibia).
"""
import os
import numpy as np
from PIL import Image, ImageDraw

UPLOADS = "/home/user/uploads"
OUT_WEB = "/home/user/web-export/assets"
OUT_GD = "/home/user/gdevelop-project/assets"


def save_png(img, rel_path, colors=256):
    q = img.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    for base in (OUT_WEB, OUT_GD):
        full = os.path.join(base, rel_path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        q.save(full, format="PNG", optimize=True)


def extract_and_fit(src_img, x0, y0, x1, y1, cell=96, pad_bottom=4):
    crop = src_img.crop((x0, y0, x1, y1))
    arr = np.array(crop)
    alpha = arr[:, :, 3] > 20
    ys, xs = np.where(alpha)
    out = Image.new("RGBA", (cell, cell), (0, 0, 0, 0))
    if len(ys) == 0:
        return out
    tight = crop.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    tw, th = tight.size
    scale = min((cell - 6) / tw, (cell - pad_bottom - 4) / th)
    nw = max(1, int(round(tw * scale)))
    nh = max(1, int(round(th * scale)))
    resized = tight.resize((nw, nh), Image.Resampling.NEAREST)
    out.paste(resized, ((cell - nw) // 2, cell - pad_bottom - nh), resized)
    return out


def recolor_saint(img, mode):
    arr = np.array(img.convert("RGBA")).astype(np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    mask = a > 20
    if mode == "andromeda":
        armor = mask & (b > r + 12) & (b > 110)
        tunic = mask & (r > b + 35) & (r > 120) & (g < 110)
        hair = mask & (r > 55) & (r < 155) & (g < 95) & (b < 80) & (r > b + 12)
        nr, ng, nb = r.copy(), g.copy(), b.copy()
        nr[armor] = np.clip(b[armor] * 1.05, 0, 255)
        ng[armor] = np.clip(g[armor] * 0.62, 0, 255)
        nb[armor] = np.clip(b[armor] * 0.88, 0, 255)
        nr[tunic] = np.clip(r[tunic] * 0.95, 0, 255)
        ng[tunic] = np.clip(g[tunic] + 30, 0, 255)
        nb[tunic] = np.clip(b[tunic] + 85, 0, 255)
        nr[hair] = np.clip(g[hair] * 0.65, 0, 255)
        ng[hair] = np.clip(r[hair] * 1.25 + 25, 0, 255)
        nb[hair] = np.clip(r[hair] * 0.85, 0, 255)
        arr[:, :, 0], arr[:, :, 1], arr[:, :, 2] = nr, ng, nb
    elif mode == "phoenix":
        hair = mask & (r > 150) & (g > 115) & (b < 110)
        armor = mask & (b > r + 8) & (b > 105)
        nr, ng, nb = r.copy(), g.copy(), b.copy()
        nr[hair] = np.clip(b[hair] * 0.75 + 22, 0, 255)
        ng[hair] = np.clip(b[hair] * 0.95 + 32, 0, 255)
        nb[hair] = np.clip(r[hair] * 0.65 + 45, 0, 255)
        nr[armor] = np.clip(b[armor] * 1.08, 0, 255)
        ng[armor] = np.clip(g[armor] * 0.78, 0, 255)
        nb[armor] = np.clip(r[armor] * 0.42, 0, 255)
        arr[:, :, 0], arr[:, :, 1], arr[:, :, 2] = nr, ng, nb
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def build_individual_saint_sheets():
    """Gera spritesheets individuais 4x4 (384x384, 96x96/frame): Down, Up, Left, Right."""
    pegasus = Image.open(os.path.join(UPLOADS, "Grade de sprites pixel art do Cavaleiro Pegasus.png")).convert("RGBA")
    dragon = Image.open(os.path.join(UPLOADS, "Sprite Sheet do Cavaleiro Dragão em Pixel Art.png")).convert("RGBA")
    cygnus = Image.open(os.path.join(UPLOADS, "Sprite Sheet de Guerreiro Celestial.png")).convert("RGBA")
    andromeda = recolor_saint(pegasus, "andromeda")
    phoenix = recolor_saint(cygnus, "phoenix")

    mapping = {
        "pegasus": pegasus,
        "dragon": dragon,
        "cygnus": cygnus,
        "andromeda": andromeda,
        "phoenix": phoenix,
    }
    cell = 96
    for name, src in mapping.items():
        out = Image.new("RGBA", (cell * 4, cell * 4), (0, 0, 0, 0))
        cw = src.width / 4.0
        ch = src.height / 4.0
        for r in range(4):
            for c in range(4):
                frame = extract_and_fit(
                    src, int(c * cw), int(r * ch), int((c + 1) * cw), int((r + 1) * ch), cell=cell
                )
                out.paste(frame, (c * cell, r * cell), frame)
        save_png(out, f"sprites/saints/{name}.png", colors=256)
        print(f"Gerado sprites/saints/{name}.png")


def strip_flat_grey(tile_img):
    arr = np.array(tile_img.convert("RGBA"))
    r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
    grey_bg = (np.abs(r - g) < 8) & (np.abs(g - b) < 8) & (r > 160) & (r < 210)
    arr[grey_bg, 3] = 0
    return Image.fromarray(arr, "RGBA")


def clean_tile(tile_img, strip_grey=False):
    # Remove 2px de borda externa para eliminar linhas de grade do tilemap fonte
    t = tile_img.crop((2, 2, 62, 62)).resize((64, 64), Image.Resampling.NEAREST)
    return strip_flat_grey(t) if strip_grey else t


def make_procedural_tile(kind):
    im = Image.new("RGBA", (64, 64), (0, 0, 0, 255))
    d = ImageDraw.Draw(im)
    if kind == "grass":
        im = Image.new("RGBA", (64, 64), (58, 122, 54, 255))
        d = ImageDraw.Draw(im)
        for y in range(0, 64, 2):
            for x in range(0, 64, 2):
                h = (x * 37 + y * 91 + (x ^ y) * 13) % 100
                if h < 18:
                    d.rectangle([x, y, x + 1, y + 1], fill=(46, 102, 44, 255))
                elif h < 34:
                    d.rectangle([x, y, x + 1, y + 1], fill=(74, 144, 64, 255))
                elif h == 57:
                    d.rectangle([x, y, x + 1, y + 3], fill=(88, 162, 74, 255))
        # Pequenos tufos orgânicos de grama (sem pedras ou resquícios de estruturas)
        for bx, by in ((10, 12), (38, 22), (20, 44), (50, 48)):
            d.line([(bx, by + 4), (bx - 2, by)], fill=(86, 158, 72, 255), width=1)
            d.line([(bx + 2, by + 4), (bx + 2, by - 1)], fill=(96, 170, 80, 255), width=1)
            d.line([(bx + 4, by + 4), (bx + 6, by + 1)], fill=(44, 96, 42, 255), width=1)
        # Raras florzinhas sutis
        d.rectangle([28, 16, 29, 17], fill=(235, 215, 110, 255))
        d.rectangle([14, 52, 15, 53], fill=(130, 195, 245, 255))
    elif kind == "dirt_path":
        im = Image.new("RGBA", (64, 64), (138, 114, 82, 255))
        d = ImageDraw.Draw(im)
        for y in range(0, 64, 4):
            for x in range(0, 64, 4):
                if ((x * 7 + y * 13) % 19) == 0:
                    d.rectangle([x, y, x + 3, y + 3], fill=(118, 94, 66, 255))
                elif ((x * 11 + y * 5) % 23) == 0:
                    d.rectangle([x, y, x + 2, y + 2], fill=(162, 138, 102, 255))
    elif kind == "water":
        im = Image.new("RGBA", (64, 64), (24, 88, 168, 255))
        d = ImageDraw.Draw(im)
        for y in (10, 26, 42, 56):
            ox = (y % 16)
            d.line([(4 + ox, y), (22 + ox, y)], fill=(86, 168, 238, 255), width=2)
            d.line([(36, y + 4 if y < 56 else 6), (54, y + 4 if y < 56 else 6)], fill=(54, 132, 214, 255), width=2)
    elif kind == "bridge":
        im = Image.new("RGBA", (64, 64), (24, 88, 168, 255))
        d = ImageDraw.Draw(im)
        d.rectangle([0, 6, 63, 57], fill=(154, 112, 72, 255))
        for x in range(0, 64, 8):
            d.line([(x, 8), (x, 55)], fill=(104, 70, 42, 255), width=1)
        d.rectangle([0, 4, 63, 9], fill=(208, 178, 108, 255), outline=(72, 52, 32, 255))
        d.rectangle([0, 54, 63, 59], fill=(208, 178, 108, 255), outline=(72, 52, 32, 255))
    elif kind == "mountain":
        im = Image.new("RGBA", (64, 64), (56, 60, 74, 255))
        d = ImageDraw.Draw(im)
        d.polygon([(4, 60), (24, 10), (46, 26), (60, 60)], fill=(84, 88, 108, 255), outline=(34, 36, 48, 255))
        d.polygon([(24, 10), (36, 28), (18, 36)], fill=(122, 128, 152, 255))
    elif kind == "cave_floor":
        im = Image.new("RGBA", (64, 64), (32, 28, 44, 255))
        d = ImageDraw.Draw(im)
        for y in range(0, 64, 8):
            for x in range(0, 64, 8):
                if ((x * 3 + y * 5) % 17) == 0:
                    d.rectangle([x, y, x + 5, y + 4], fill=(46, 40, 62, 255))
    elif kind == "cave_wall":
        im = Image.new("RGBA", (64, 64), (18, 15, 28, 255))
        d = ImageDraw.Draw(im)
        d.rectangle([2, 2, 61, 61], fill=(44, 36, 64, 255), outline=(14, 10, 22, 255))
        d.rectangle([6, 6, 57, 26], fill=(64, 52, 88, 255))
    elif kind == "sanctuary_wall":
        im = Image.new("RGBA", (64, 64), (185, 182, 172, 255))
        d = ImageDraw.Draw(im)
        for y in (0, 21, 42):
            d.rectangle([0, y, 63, y + 20], fill=(198, 194, 182, 255), outline=(128, 122, 110, 255))
        d.rectangle([0, 0, 63, 6], fill=(228, 192, 88, 255))
    elif kind == "portal":
        im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.ellipse([6, 6, 57, 57], fill=(40, 120, 255, 160), outline=(150, 225, 255, 255), width=3)
        d.ellipse([16, 16, 47, 47], fill=(130, 215, 255, 210))
        d.ellipse([24, 24, 39, 39], fill=(255, 255, 255, 245))
    return im


def build_world_tiles_64():
    """
    Gera atlas 512x512 (8x8 = 64 tiles de 64x64) combinando os tilemaps PixelLab
    enviados pelo usuário + tiles de terreno contínuo para mundo aberto OT Tibia.
    """
    t_day = Image.open(os.path.join(UPLOADS, "pixellab-Gere-tiles-map-de-cavaleiro-do-1795113645691.png")).convert("RGBA")
    t_night = Image.open(os.path.join(UPLOADS, "pixellab-Gere-tiles-para-mapa-de-cavale-1795111554321.png")).convert("RGBA")

    def t(sheet, c, r):
        return sheet.crop((c * 64, r * 64, (c + 1) * 64, (r + 1) * 64))

    atlas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))

    # Mapeamento (col, row) no atlas 8x8 -> índice = row * 8 + col
    tiles = {
        # Terrenos base (Row 0)
        (0, 0): make_procedural_tile("grass"),                   # 0: Grama Santuário limpa e contínua
        (1, 0): clean_tile(t(t_day, 0, 0)),                      # 1: Piso Mármore Dourado
        (2, 0): make_procedural_tile("dirt_path"),               # 2: Caminho de Terra/Pedra
        (3, 0): clean_tile(t(t_night, 0, 0)),                    # 3: Piso Templo Estrelado
        (4, 0): make_procedural_tile("water"),                   # 4: Rio / Lago (Colisão)
        (5, 0): make_procedural_tile("bridge"),                  # 5: Ponte (Passável)
        (6, 0): make_procedural_tile("cave_floor"),              # 6: Piso Caverna/Masmorra
        (7, 0): clean_tile(t(t_night, 2, 3)),                    # 7: Mosaico Constelação

        # Estruturas & Obstáculos (Row 1)
        (0, 1): make_procedural_tile("sanctuary_wall"),          # 8: Parede do Santuário
        (1, 1): clean_tile(t(t_day, 2, 2)),                      # 9: Árvore (Colisão)
        (2, 1): clean_tile(t(t_day, 2, 3)),                      # 10: Arbusto / Jardim
        (3, 1): make_procedural_tile("mountain"),                # 11: Montanha / Rocha
        (4, 1): make_procedural_tile("cave_wall"),               # 12: Parede Caverna
        (5, 1): clean_tile(t(t_night, 2, 0)),                    # 13: Coluna de Mármore
        (6, 1): clean_tile(t(t_day, 0, 1)),                      # 14: Pilar com Flores Azuis
        (7, 1): clean_tile(t(t_night, 1, 1)),                    # 15: Muro com Hera

        # Decorações & Interativos (Row 2)
        (0, 2): clean_tile(t(t_day, 3, 0)),                      # 16: Estátua de Pégaso
        (1, 2): clean_tile(t(t_day, 2, 1)),                      # 17: Fonte da Praça
        (2, 2): clean_tile(t(t_day, 0, 3)),                      # 18: Relógio Zodiacal
        (3, 2): clean_tile(t(t_day, 3, 1)),                      # 19: Tocha Fogo Azul
        (4, 2): clean_tile(t(t_night, 3, 1)),                    # 20: Braseiro Fogo Dourado
        (5, 2): clean_tile(t(t_night, 3, 3)),                    # 21: Braseiro Cosmo Azul
        (6, 2): clean_tile(t(t_night, 0, 2)),                    # 22: Círculo Mágico / Portal Runas
        (7, 2): make_procedural_tile("portal"),                  # 23: Portal Dimensional

        # Portais, Escadas & Templos (Row 3)
        (0, 3): clean_tile(t(t_day, 1, 0)),                      # 24: Escadaria Dourada
        (1, 3): clean_tile(t(t_night, 1, 0)),                    # 25: Escadaria Templo
        (2, 3): clean_tile(t(t_day, 1, 1), strip_grey=True),     # 26: Arco Estelar
        (3, 3): clean_tile(t(t_night, 1, 3)),                    # 27: Portão Dourado
        (4, 3): clean_tile(t(t_day, 3, 2), strip_grey=True),     # 28: Balaustrada
        (5, 3): clean_tile(t(t_night, 3, 2)),                    # 29: Balaustrada Dourada
        (6, 3): clean_tile(t(t_day, 2, 0)),                      # 30: Altar de Atena
        (7, 3): clean_tile(t(t_night, 2, 1)),                    # 31: Pedestal Dourado
    }

    for (c, r), im in tiles.items():
        atlas.paste(im, (c * 64, r * 64), im)

    save_png(atlas, "tiles/world_tiles_64.png", colors=256)
    print("Gerado tiles/world_tiles_64.png")


if __name__ == "__main__":
    build_individual_saint_sheets()
    build_world_tiles_64()
    print("Assets Open World prontos!")
