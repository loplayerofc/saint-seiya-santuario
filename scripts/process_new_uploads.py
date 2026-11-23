#!/usr/bin/env python3
"""
Processa:
1. uploads/image-3.png -> Cavaleiro Negro (384x384, 4x4 de 96x96, fundo transparente)
2. uploads/image-4.png -> NPC Mu de Áries (384x384, 4x4 de 96x96, fundo transparente)
3. uploads/image-2.png -> Ícones e Retrato da Interface Pixel-Art Dourada
"""
import os
import shutil
from collections import deque
from PIL import Image

WEB_ASSETS = "/home/user/web-export/assets"
GD_ASSETS = "/home/user/gdevelop-project/assets"


def flood_remove_black(im, thresh=28):
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    visited = bytearray(w * h)
    q = deque()

    def is_bg(r, g, b, a):
        return a == 0 or (r <= thresh and g <= thresh and b <= thresh)

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, a = px[x, y]
            if is_bg(r, g, b, a):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, a = px[x, y]
            if is_bg(r, g, b, a):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx]:
                    r, g, b, a = px[nx, ny]
                    if is_bg(r, g, b, a):
                        visited[nidx] = 1
                        q.append((nx, ny))
    return im


def build_4x4_sheet(src_path, out_rel_path, target_cell=96):
    im = Image.open(src_path).convert("RGBA")
    w, h = im.size
    cw = w / 4.0
    ch = h / 4.0

    sheet = Image.new("RGBA", (target_cell * 4, target_cell * 4), (0, 0, 0, 0))
    for row in range(4):
        for col in range(4):
            x0 = int(round(col * cw))
            y0 = int(round(row * ch))
            x1 = int(round((col + 1) * cw))
            y1 = int(round((row + 1) * ch))
            cell = flood_remove_black(im.crop((x0, y0, x1, y1)), thresh=26)
            bbox = cell.getbbox()
            if not bbox:
                continue
            sprite = cell.crop(bbox)
            sw, sh = sprite.size
            max_dim = target_cell - 6
            scale = min(max_dim / float(sw), max_dim / float(sh))
            nw = max(1, int(round(sw * scale)))
            nh = max(1, int(round(sh * scale)))
            resized = sprite.resize((nw, nh), Image.Resampling.NEAREST)
            ox = col * target_cell + (target_cell - nw) // 2
            oy = row * target_cell + (target_cell - 3 - nh)
            sheet.paste(resized, (ox, oy), resized)

    for root in (WEB_ASSETS, GD_ASSETS):
        out_path = os.path.join(root, out_rel_path)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        sheet.save(out_path, "PNG", optimize=True)
    print("Saved 4x4:", out_rel_path, sheet.size)


def extract_ui_assets(src_path):
    im = Image.open(src_path).convert("RGBA")
    # 1. Retrato do Seiya (canto superior esquerdo com fundo escuro removido externamente)
    portrait = flood_remove_black(im.crop((18, 12, 165, 165)), thresh=22)
    portrait = portrait.resize((96, 96), Image.Resampling.LANCZOS)

    # 2. Ícones de Habilidades na barra inferior (interior limpo sem número/borda)
    skills_crops = [
        ("skill_0.png", (336, 916, 384, 964)),    # Meteoro azul
        ("skill_1.png", (539, 916, 587, 964)),    # Explosão espiral azul
        ("skill_2.png", (472, 916, 520, 964)),    # Escudo / Aura cósmica
        ("skill_3.png", (810, 916, 858, 964)),    # Sétimo sentido roxo
        ("skill_fire.png", (674, 916, 722, 964)), # Ave Fênix fogo
    ]

    # 3. Poções na barra inferior (frasco limpo sem borda)
    pot_hp = flood_remove_black(im.crop((1084, 917, 1126, 964)), thresh=22).resize((40, 40), Image.Resampling.LANCZOS)
    pot_cosmo = flood_remove_black(im.crop((1154, 917, 1196, 964)), thresh=22).resize((40, 40), Image.Resampling.LANCZOS)
    pot_extra = flood_remove_black(im.crop((1224, 917, 1266, 964)), thresh=22).resize((40, 40), Image.Resampling.LANCZOS)

    # 4. Ícones do topo (Troféu, Engrenagem, Carta, Ajuda/Bot, Energia)
    top_icons = [
        ("icon_gift.png", (527, 94, 597, 164)),
        ("icon_trophy.png", (612, 94, 682, 164)),
        ("icon_quests.png", (697, 94, 767, 164)),
        ("icon_chat.png", (782, 94, 852, 164)),
        ("icon_gear.png", (867, 94, 937, 164)),
        ("icon_help.png", (952, 94, 1022, 164)),
        ("icon_power.png", (1037, 94, 1107, 164)),
    ]

    for root in (WEB_ASSETS, GD_ASSETS):
        ui_dir = os.path.join(root, "ui")
        os.makedirs(ui_dir, exist_ok=True)
        portrait.save(os.path.join(ui_dir, "seiya_portrait.png"), "PNG", optimize=True)
        pot_hp.save(os.path.join(ui_dir, "pot_hp.png"), "PNG", optimize=True)
        pot_cosmo.save(os.path.join(ui_dir, "pot_cosmo.png"), "PNG", optimize=True)
        pot_extra.save(os.path.join(ui_dir, "pot_extra.png"), "PNG", optimize=True)
        for fname, box in skills_crops:
            im.crop(box).resize((48, 48), Image.Resampling.LANCZOS).save(os.path.join(ui_dir, fname), "PNG", optimize=True)
        for fname, box in top_icons:
            flood_remove_black(im.crop(box), thresh=18).resize((40, 40), Image.Resampling.LANCZOS).save(os.path.join(ui_dir, fname), "PNG", optimize=True)
    print("Saved UI icons in", os.path.join(WEB_ASSETS, "ui"))


if __name__ == "__main__":
    build_4x4_sheet("/home/user/uploads/image-3.png", "sprites/monsters/black_knight.png", 96)
    build_4x4_sheet("/home/user/uploads/image-4.png", "sprites/npcs/mu_aries.png", 96)
    extract_ui_assets("/home/user/uploads/image-2.png")
