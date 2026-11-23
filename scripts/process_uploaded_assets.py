#!/usr/bin/env python3
"""
Processa e compacta os spritesheets e tilemaps oficiais enviados pelo usuário
em /home/user/uploads/ para formatos otimizados (PNG quantizado + alinhamento
sem jitter) compatíveis com HTML5 Canvas e GDevelop 5.
"""
import os
import numpy as np
from PIL import Image, ImageDraw

UPLOADS = "/home/user/uploads"
OUT_WEB = "/home/user/web-export/assets"
OUT_GD = "/home/user/gdevelop-project/assets"


def save_optimized(img, rel_path, colors=256):
    q = img.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    for base in (OUT_WEB, OUT_GD):
        full = os.path.join(base, rel_path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        q.save(full, format="PNG", optimize=True)


def extract_and_fit(src_img, x0, y0, x1, y1, cell_w, cell_h, pad_bottom=4):
    crop = src_img.crop((x0, y0, x1, y1))
    arr = np.array(crop)
    alpha = arr[:, :, 3] > 20
    ys, xs = np.where(alpha)
    out = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    if len(ys) == 0:
        return out
    tight = crop.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    tw, th = tight.size
    max_w = cell_w - 6
    max_h = cell_h - pad_bottom - 4
    scale = min(max_w / tw, max_h / th)
    nw = max(1, int(round(tw * scale)))
    nh = max(1, int(round(th * scale)))
    resized = tight.resize((nw, nh), Image.Resampling.LANCZOS)
    px = (cell_w - nw) // 2
    py = cell_h - pad_bottom - nh
    out.paste(resized, (px, py), resized)
    return out


def recolor_saint(img, mode):
    arr = np.array(img.convert("RGBA")).astype(np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    mask = a > 20

    if mode == "andromeda":
        armor_mask = mask & (b > r + 12) & (b > 110)
        tunic_mask = mask & (r > b + 35) & (r > 120) & (g < 110)
        hair_mask = mask & (r > 55) & (r < 155) & (g < 95) & (b < 80) & (r > b + 12)

        nr, ng, nb = r.copy(), g.copy(), b.copy()
        nr[armor_mask] = np.clip(b[armor_mask] * 1.05, 0, 255)
        ng[armor_mask] = np.clip(g[armor_mask] * 0.62, 0, 255)
        nb[armor_mask] = np.clip(b[armor_mask] * 0.88, 0, 255)

        nr[tunic_mask] = np.clip(r[tunic_mask] * 0.95, 0, 255)
        ng[tunic_mask] = np.clip(g[tunic_mask] + 30, 0, 255)
        nb[tunic_mask] = np.clip(b[tunic_mask] + 85, 0, 255)

        nr[hair_mask] = np.clip(g[hair_mask] * 0.65, 0, 255)
        ng[hair_mask] = np.clip(r[hair_mask] * 1.25 + 25, 0, 255)
        nb[hair_mask] = np.clip(r[hair_mask] * 0.85, 0, 255)
        arr[:, :, 0], arr[:, :, 1], arr[:, :, 2] = nr, ng, nb

    elif mode == "phoenix":
        hair_mask = mask & (r > 150) & (g > 115) & (b < 110)
        armor_mask = mask & (b > r + 8) & (b > 105)

        nr, ng, nb = r.copy(), g.copy(), b.copy()
        nr[hair_mask] = np.clip(b[hair_mask] * 0.75 + 22, 0, 255)
        ng[hair_mask] = np.clip(b[hair_mask] * 0.95 + 32, 0, 255)
        nb[hair_mask] = np.clip(r[hair_mask] * 0.65 + 45, 0, 255)

        nr[armor_mask] = np.clip(b[armor_mask] * 1.08, 0, 255)
        ng[armor_mask] = np.clip(g[armor_mask] * 0.78, 0, 255)
        nb[armor_mask] = np.clip(r[armor_mask] * 0.42, 0, 255)
        arr[:, :, 0], arr[:, :, 1], arr[:, :, 2] = nr, ng, nb

    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def build_saints_sheet():
    pegasus = Image.open(os.path.join(UPLOADS, "Grade de sprites pixel art do Cavaleiro Pegasus.png")).convert("RGBA")
    dragon = Image.open(os.path.join(UPLOADS, "Sprite Sheet do Cavaleiro Dragão em Pixel Art.png")).convert("RGBA")
    cygnus = Image.open(os.path.join(UPLOADS, "Sprite Sheet de Guerreiro Celestial.png")).convert("RGBA")
    andromeda = recolor_saint(pegasus, "andromeda")
    phoenix = recolor_saint(cygnus, "phoenix")

    sheets = [pegasus, dragon, cygnus, andromeda, phoenix]
    cell = 96
    out = Image.new("RGBA", (cell * 8, cell * 5), (0, 0, 0, 0))

    for row_idx, src in enumerate(sheets):
        cw = src.width / 4.0
        ch = src.height / 4.0
        for c in range(4):
            frame = extract_and_fit(src, int(c * cw), int(3 * ch), int((c + 1) * cw), int(4 * ch), cell, cell)
            out.paste(frame, (c * cell, row_idx * cell), frame)
        for c in range(4):
            frame = extract_and_fit(src, int(c * cw), 0, int((c + 1) * cw), int(ch), cell, cell)
            out.paste(frame, ((4 + c) * cell, row_idx * cell), frame)

    save_optimized(out, "sprites/saints_sheet.png", colors=256)


def build_enemies_sheet():
    src = Image.open(os.path.join(UPLOADS, "mobs_spritesheet_alpha.png")).convert("RGBA")
    cell = 128
    out = Image.new("RGBA", (cell * 8, cell * 6), (0, 0, 0, 0))

    row_y = [(16, 178), (182, 336), (336, 483), (484, 650), (652, 815), (820, 965)]
    # Cortes exatos sem cortar nenhum frame
    row_cols = [
        # Row 0: Guerreiro Dourado/Bronze
        [(39, 135), (159, 248), (273, 365), (392, 479), (500, 595), (611, 717), (729, 822), (844, 931)],
        # Row 1: Cavaleiro Prata/Azul
        [(43, 130), (158, 246), (269, 364), (386, 468), (492, 594), (615, 718), (728, 818), (839, 924)],
        # Row 2: Espectro Encapuzado
        [(30, 138), (160, 256), (270, 364), (376, 470), (479, 572), (586, 686), (700, 802), (1040, 1135)],
        # Row 3: Sacerdotisa Sombria
        [(30, 130), (149, 249), (263, 357), (377, 482), (486, 594), (616, 728), (735, 845), (850, 954)],
        # Row 4: Chefe Dourado Pesado
        [(28, 130), (147, 246), (264, 363), (381, 477), (493, 592), (612, 720), (728, 830), (841, 953)],
        # Row 5: Cérbero do Submundo
        [(17, 136), (138, 256), (258, 376), (378, 495), (499, 610), (612, 724), (726, 835), (850, 968)],
    ]

    for r_idx, ((y0, y1), cols) in enumerate(zip(row_y, row_cols)):
        for c_idx, (x0, x1) in enumerate(cols):
            frame = extract_and_fit(src, x0, y0, x1, y1, cell, cell)
            out.paste(frame, (c_idx * cell, r_idx * cell), frame)

    save_optimized(out, "sprites/enemies_sheet.png", colors=256)


def build_items_sheet():
    items = Image.open(os.path.join(UPLOADS, "itens_spritesheet_64x64.png")).convert("RGBA")
    save_optimized(items, "sprites/items_sheet.png", colors=256)


def strip_flat_grey(tile_img):
    """Remove fundo cinza neutro sólido do tilemap diurno para mesclar com o céu."""
    arr = np.array(tile_img.convert("RGBA"))
    r, g, b = arr[:, :, 0].astype(int), arr[:, :, 1].astype(int), arr[:, :, 2].astype(int)
    grey_bg = (np.abs(r - g) < 8) & (np.abs(g - b) < 8) & (r > 165) & (r < 205)
    arr[grey_bg, 3] = 0
    return Image.fromarray(arr, "RGBA")


def build_sanctuary_backgrounds():
    t_day = Image.open(os.path.join(UPLOADS, "pixellab-Gere-tiles-map-de-cavaleiro-do-1795113645691.png")).convert("RGBA")
    t_night = Image.open(os.path.join(UPLOADS, "pixellab-Gere-tiles-para-mapa-de-cavale-1795111554321.png")).convert("RGBA")

    def tile(sheet, col, row):
        return sheet.crop((col * 64, row * 64, (col + 1) * 64, (row + 1) * 64))

    def make_bg(is_night):
        w, h = 1024, 512
        bg = Image.new("RGBA", (w, h), (10, 14, 34, 255))
        d = ImageDraw.Draw(bg)

        for y in range(320):
            t = y / 320.0
            if is_night:
                r, g, b = int(7 + 16 * t), int(9 + 14 * t), int(26 + 44 * t)
            else:
                r, g, b = int(18 + 38 * t), int(28 + 48 * t), int(64 + 78 * t)
            d.line([(0, y), (w, y)], fill=(r, g, b, 255))

        nebula = tile(t_night, 0, 3).resize((160, 160), Image.Resampling.NEAREST)
        bg.paste(nebula, (120, 35), nebula)
        bg.paste(nebula, (640, 22), nebula)

        stars = [
            (60, 40), (140, 82), (240, 38), (330, 92), (420, 48), (510, 105),
            (590, 36), (710, 84), (820, 42), (910, 95), (970, 52), (460, 150)
        ]
        for sx, sy in stars:
            d.ellipse([sx - 1, sy - 1, sx + 1, sy + 1], fill=(235, 242, 255, 220))

        m_col = (18, 22, 44, 255) if is_night else (28, 38, 72, 255)
        d.polygon([(0, 320), (180, 210), (390, 320)], fill=m_col)
        d.polygon([(300, 320), (540, 190), (780, 320)], fill=m_col)
        d.polygon([(660, 320), (860, 220), (1024, 320)], fill=m_col)

        # Torre do Relógio de Fogo das Doze Casas
        d.rectangle([762, 118, 834, 320], fill=(26, 28, 52, 255))
        d.polygon([(752, 118), (798, 66), (844, 118)], fill=(42, 46, 78, 255))
        clock_tile = tile(t_day, 0, 3).resize((58, 58), Image.Resampling.LANCZOS)
        bg.paste(clock_tile, (769, 134), clock_tile)

        if is_night:
            balustrade = tile(t_night, 3, 2)
            pillar = tile(t_night, 2, 0)
            brazier = tile(t_night, 3, 1)
            blue_flame = tile(t_night, 3, 3)
            gate = tile(t_night, 1, 3)
            floor_tile = tile(t_night, 0, 0)
            alt_floor = tile(t_night, 2, 3)
        else:
            # Remove 2px da borda externa do tilemap para evitar linhas de grade
            bal_raw = strip_flat_grey(tile(t_day, 3, 2)).crop((2, 2, 62, 62)).resize((64, 64), Image.Resampling.NEAREST)
            balustrade = bal_raw
            pillar = tile(t_night, 2, 0)
            brazier = tile(t_night, 3, 1)
            blue_flame = tile(t_night, 3, 3)
            gate = strip_flat_grey(tile(t_day, 1, 1)).crop((2, 2, 62, 62)).resize((64, 64), Image.Resampling.NEAREST)
            floor_tile = tile(t_day, 0, 0).crop((2, 2, 62, 62)).resize((64, 64), Image.Resampling.NEAREST)
            alt_floor = floor_tile

        for x in range(0, w, 64):
            bg.paste(balustrade, (x, 256), balustrade)

        gate_r = gate.resize((96, 96), Image.Resampling.NEAREST)
        bg.paste(gate_r, (464, 224), gate_r)

        circle = tile(t_night, 0, 2).resize((88, 88), Image.Resampling.NEAREST)
        bg.paste(circle, (86, 232), circle)

        for px in (250, 680, 910):
            p_img = pillar.resize((72, 92), Image.Resampling.NEAREST)
            bg.paste(p_img, (px, 228), p_img)

        bg.paste(brazier, (370, 256), brazier)
        bg.paste(blue_flame, (590, 256), blue_flame)

        for row_i, y in enumerate(range(320, 512, 64)):
            for col_i, x in enumerate(range(0, w, 64)):
                tf = alt_floor if (row_i == 1 and (col_i % 4 == 2)) else floor_tile
                bg.paste(tf, (x, y), tf)

        d.line([(0, 320), (w, 320)], fill=(235, 190, 75, 150), width=2)
        return bg

    day_bg = make_bg(False)
    night_bg = make_bg(True)
    save_optimized(day_bg, "backgrounds/sanctuary_day.png", colors=256)
    save_optimized(night_bg, "backgrounds/sanctuary_night.png", colors=256)
    save_optimized(day_bg, "backgrounds/sanctuary_parallax.png", colors=256)


if __name__ == "__main__":
    build_saints_sheet()
    build_enemies_sheet()
    build_items_sheet()
    build_sanctuary_backgrounds()
    print("Reprocessado com sucesso!")
