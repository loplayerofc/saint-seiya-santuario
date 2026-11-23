#!/usr/bin/env python3
"""
Integra todos os novos assets enviados pelo usuário:
1. uploads/image-5.png -> sprites/npcs/kiki.png (384x384, 4x4 de 96x96)
2. uploads/image-10.png -> sprites/npcs/marin.png (384x384, 4x4 de 96x96)
3. uploads/image-6.png -> Ícones UI pixel-art dourados em assets/ui/
4. uploads/image-7.png, image-8.png, image-9.png -> Novo atlas world_tiles_64.png (512x512, 8x8 = 64 tiles de 64x64)
Espelha tudo em /home/user/web-export/assets e /home/user/gdevelop-project/assets.
"""
import os
from collections import deque
from PIL import Image
import numpy as np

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


def extract_ui_kit_icons(src_path):
    im = Image.open(src_path).convert("RGBA")

    # Caixas exatas detectadas na grade do image-6.png
    crops = {
        # Linha de ícones principais (y: 400..535)
        "icon_sword.png": (12, 398, 150, 535),
        "icon_shield.png": (172, 398, 298, 535),
        "icon_saint.png": (334, 398, 440, 535),
        "icon_armor.png": (476, 398, 630, 535),
        "icon_bag.png": (642, 398, 776, 535),
        "icon_quests.png": (800, 398, 930, 535),
        "icon_map.png": (948, 398, 1090, 535),
        "icon_gear.png": (1102, 398, 1242, 535),
        # Segunda linha de ícones (y: 544..676)
        "icon_chat.png": (22, 544, 134, 676),
        "icon_gold.png": (188, 544, 286, 676),
        "icon_cosmo_crystal.png": (332, 544, 444, 676),
        "pot_hp.png": (490, 544, 602, 676),
        "pot_cosmo.png": (652, 544, 758, 676),
        "pot_extra.png": (812, 544, 908, 676),
        "icon_target.png": (958, 544, 1084, 676),
        "icon_party.png": (1104, 544, 1238, 676),
        # Terceira linha: elementos e símbolos (y: 688..792)
        "icon_heart.png": (22, 688, 134, 792),
        "icon_bolt.png": (188, 688, 286, 792),
        "icon_star.png": (332, 688, 444, 792),
        "icon_plus.png": (490, 688, 602, 792),
        "icon_skull.png": (652, 688, 758, 792),
        "skill_fire.png": (812, 688, 908, 792),
        "icon_ice.png": (958, 688, 1084, 792),
        "icon_wind.png": (1104, 688, 1238, 792),
        # Quarta linha: botões de status/ação (y: 810..916)
        "icon_check.png": (420, 810, 518, 916),
        "icon_close.png": (532, 810, 632, 916),
        "icon_alert.png": (650, 810, 748, 916),
        "icon_help.png": (760, 810, 860, 916),
        "icon_info.png": (876, 810, 976, 916),
        "icon_hourglass.png": (998, 810, 1082, 916),
        "icon_door.png": (1114, 810, 1228, 916),
    }

    # Moldura dourada 9-slice / retrato miniatura do Seiya
    seiya_mini = flood_remove_black(im.crop((486, 1044, 594, 1148)), thresh=16).resize((96, 96), Image.Resampling.NEAREST)

    for root in (WEB_ASSETS, GD_ASSETS):
        ui_dir = os.path.join(root, "ui")
        os.makedirs(ui_dir, exist_ok=True)
        seiya_mini.save(os.path.join(ui_dir, "seiya_portrait_kit.png"), "PNG", optimize=True)
        for fname, box in crops.items():
            tile = flood_remove_black(im.crop(box), thresh=22)
            bbox = tile.getbbox()
            if bbox:
                tile = tile.crop(bbox)
            # Centraliza em 48x48 preservando aspecto
            tw, th = tile.size
            scale = min(44.0 / max(1, tw), 44.0 / max(1, th))
            nw = max(1, int(round(tw * scale)))
            nh = max(1, int(round(th * scale)))
            resized = tile.resize((nw, nh), Image.Resampling.LANCZOS)
            out = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
            out.paste(resized, ((48 - nw) // 2, (48 - nh) // 2), resized)
            out.save(os.path.join(ui_dir, fname), "PNG", optimize=True)
    print("Extracted", len(crops), "UI kit icons into assets/ui/")


def crop_grid_tile(im, col, row, pad=5, make_seamless=False):
    cw = im.width / 8.0
    ch = im.height / 8.0
    x0 = int(round(col * cw)) + pad
    y0 = int(round(row * ch)) + pad
    x1 = int(round((col + 1) * cw)) - pad
    y1 = int(round((row + 1) * ch)) - pad
    tile = im.crop((x0, y0, x1, y1)).convert("RGBA").resize((64, 64), Image.Resampling.LANCZOS)
    if make_seamless:
        # Suaviza bordas 4px contra o lado oposto para evitar qualquer emenda ao repetir no mapa
        arr = np.array(tile, dtype=np.float32)
        orig = arr.copy()
        w_blend = 5
        for k in range(w_blend):
            t = (w_blend - k) / float(w_blend * 2)
            arr[:, k] = orig[:, k] * (1 - t) + orig[:, -1 - k] * t
            arr[:, -1 - k] = orig[:, -1 - k] * (1 - t) + orig[:, k] * t
        orig2 = arr.copy()
        for k in range(w_blend):
            t = (w_blend - k) / float(w_blend * 2)
            arr[k, :] = orig2[k, :] * (1 - t) + orig2[-1 - k, :] * t
            arr[-1 - k, :] = orig2[-1 - k, :] * (1 - t) + orig2[k, :] * t
        tile = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    return tile


def crop_prop(im7, box, align="bottom"):
    cell = flood_remove_black(im7.crop(box), thresh=26)
    bbox = cell.getbbox()
    if not bbox:
        return Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    sprite = cell.crop(bbox)
    sw, sh = sprite.size
    scale = min(62.0 / max(1, sw), 62.0 / max(1, sh))
    nw = max(1, int(round(sw * scale)))
    nh = max(1, int(round(sh * scale)))
    resized = sprite.resize((nw, nh), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    ox = (64 - nw) // 2
    oy = (64 - nh) if align == "bottom" else (64 - nh) // 2
    out.paste(resized, (ox, oy), resized)
    return out


def make_water_tile(idx=0):
    # Água sagrada cintilante azul-esmeralda
    arr = np.zeros((64, 64, 4), dtype=np.uint8)
    for y in range(64):
        for x in range(64):
            wave = np.sin((x + y * 0.6) * 0.22 + idx) * 10 + np.cos((y - x * 0.3) * 0.31) * 7
            arr[y, x] = (
                int(np.clip(26 + wave * 0.6, 14, 70)),
                int(np.clip(96 + wave * 1.1, 65, 165)),
                int(np.clip(175 + wave * 1.2, 130, 235)),
                255,
            )
    return Image.fromarray(arr, "RGBA")


def make_bridge_tile():
    # Ponte de madeira sobre água
    im = make_water_tile(1)
    from PIL import ImageDraw
    d = ImageDraw.Draw(im)
    for py in range(4, 60, 8):
        d.rectangle([2, py, 61, py + 6], fill=(138, 92, 48, 255), outline=(74, 45, 20, 255))
        d.line([4, py + 2, 59, py + 2], fill=(168, 118, 66, 255), width=1)
    d.rectangle([0, 0, 63, 4], fill=(92, 58, 26, 255))
    d.rectangle([0, 59, 63, 63], fill=(92, 58, 26, 255))
    return im


def make_zodiac_clock_tile(im8):
    base = crop_grid_tile(im8, 7, 7, pad=5)
    from PIL import ImageDraw
    d = ImageDraw.Draw(base)
    d.ellipse([6, 6, 57, 57], fill=(22, 34, 76, 240), outline=(235, 190, 66, 255), width=3)
    d.ellipse([13, 13, 50, 50], outline=(110, 195, 255, 220), width=2)
    d.line([32, 32, 32, 16], fill=(255, 224, 115, 255), width=2)
    d.line([32, 32, 44, 38], fill=(255, 224, 115, 255), width=2)
    return base


def build_world_tiles_64():
    im7 = Image.open("/home/user/uploads/image-7.png").convert("RGBA")
    im8 = Image.open("/home/user/uploads/image-8.png").convert("RGBA")
    im9 = Image.open("/home/user/uploads/image-9.png").convert("RGBA")

    atlas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))

    def put(tid, tile_im):
        col = tid % 8
        row = tid // 8
        atlas.paste(tile_im, (col * 64, row * 64), tile_im)

    # --- LINHAS 0..3 (Tiles 0..31: compatíveis com mapas existentes, com arte nova!) ---
    put(0, crop_grid_tile(im9, 4, 0, pad=5, make_seamless=True))     # Grama Santuário limpa
    put(1, crop_grid_tile(im8, 4, 0, pad=5, make_seamless=True))     # Piso Mármore Praça
    put(2, crop_grid_tile(im9, 4, 4, pad=5, make_seamless=True))     # Estrada de Terra
    put(3, crop_grid_tile(im8, 1, 0, pad=5, make_seamless=True))     # Mármore Templo
    put(4, make_water_tile(0))                                       # Rio Sagrado
    put(5, make_bridge_tile())                                       # Ponte de Madeira
    put(6, crop_grid_tile(im8, 0, 1, pad=5, make_seamless=True))     # Piso Caverna/Ardósia
    put(7, crop_grid_tile(im8, 6, 0, pad=5, make_seamless=True))     # Piso Câmaras Zodiacais

    # Props 8..17
    put(8, crop_prop(im7, (2, 626, 150, 745)))                       # Muro de Pedra
    put(9, crop_prop(im7, (2, 0, 174, 182)))                         # Árvore Carvalho
    put(10, crop_prop(im7, (16, 192, 162, 323)))                     # Arbusto Verde
    put(11, crop_prop(im7, (300, 346, 422, 458)))                    # Rochas/Montanha
    put(12, crop_prop(im7, (446, 346, 566, 458)))                    # Rocha Pontiaguda Caverna
    put(13, crop_prop(im7, (32, 912, 130, 1068)))                    # Pilar Mármore
    put(14, crop_prop(im7, (4, 480, 150, 602)))                      # Floreira Branca
    put(15, crop_prop(im7, (342, 1070, 496, 1245)))                  # Casa Telhado Vermelho
    put(16, crop_prop(im7, (785, 912, 875, 1068)))                   # Obelisco/Monumento
    put(17, crop_prop(im7, (985, 758, 1122, 906)))                   # Fonte Central

    # Especiais 18..31
    put(18, make_zodiac_clock_tile(im8))                             # Relógio Zodiacal
    put(19, crop_prop(im7, (44, 758, 106, 906)))                     # Poste Luminoso
    put(20, crop_prop(im7, (674, 912, 760, 1068)))                   # Braseiro Flamejante
    put(21, crop_prop(im7, (962, 346, 1068, 458)))                   # Cristal Azul Brilhante
    put(22, crop_grid_tile(im8, 1, 7, pad=5))                        # Chão Mosaico Azul (portal)
    put(23, crop_prop(im7, (6, 1070, 166, 1245)))                    # Portal Dimensional Azul
    put(24, crop_grid_tile(im8, 6, 3, pad=5))                        # Degraus/Lajotas Douradas
    put(25, crop_prop(im7, (894, 912, 1008, 1068)))                  # Escadaria de Pedra
    put(26, crop_prop(im7, (414, 912, 568, 1068)))                   # Arco de Pedra Passável
    put(27, crop_grid_tile(im9, 0, 1, pad=5, make_seamless=True))    # Prado Florido
    put(28, crop_prop(im7, (326, 626, 456, 745)))                    # Cerca/Muro Baixo Praça
    put(29, crop_prop(im7, (152, 626, 322, 745)))                    # Parede Zodiacal
    put(30, crop_prop(im7, (170, 1070, 332, 1245)))                  # Templo de Atena
    put(31, crop_prop(im7, (668, 1070, 845, 1245)))                  # Portão Castelo Sombrio

    # --- LINHAS 4..7 (Novos Tiles 32..63 para enriquecer os mapas!) ---
    put(32, crop_grid_tile(im9, 4, 1, pad=5, make_seamless=True))    # Grama c/ Flores Amarelas/Brancas
    put(33, crop_grid_tile(im9, 0, 2, pad=5, make_seamless=True))    # Grama c/ Pedrinhas e Trevos
    put(34, crop_grid_tile(im9, 0, 3, pad=5, make_seamless=True))    # Grama Escura Floresta
    put(35, crop_grid_tile(im9, 1, 4, pad=5, make_seamless=True))    # Terra Batida Quente
    put(36, crop_grid_tile(im9, 6, 1, pad=5, make_seamless=True))    # Gramado Silvestre
    put(37, crop_grid_tile(im8, 0, 2, pad=5, make_seamless=True))    # Calçamento Paralelepípedo
    put(38, crop_grid_tile(im8, 7, 7, pad=5, make_seamless=True))    # Mosaico Azul-Branco
    put(39, crop_grid_tile(im8, 1, 3, pad=5, make_seamless=True))    # Tijolos Terracota

    put(40, crop_prop(im7, (478, 0, 618, 182)))                      # Pinheiro
    put(41, crop_prop(im7, (634, 0, 782, 182)))                      # Cerejeira Rosa
    put(42, crop_prop(im7, (794, 0, 934, 182)))                      # Árvore Dourada
    put(43, crop_prop(im7, (944, 0, 1096, 182)))                     # Salgueiro
    put(44, crop_prop(im7, (340, 192, 470, 323)))                    # Arbusto Flores Vermelhas
    put(45, crop_prop(im7, (176, 192, 316, 323)))                    # Arbusto Flores Rosas
    put(46, crop_prop(im7, (1178, 346, 1244, 458)))                  # Cristal Azul Pequeno
    put(47, crop_prop(im7, (1068, 346, 1164, 458)))                  # Cristal Roxo Brilhante

    put(48, crop_prop(im7, (316, 480, 456, 602)))                    # Floreira Vermelha
    put(49, crop_prop(im7, (766, 480, 906, 602)))                    # Floreira Lilás
    put(50, crop_prop(im7, (458, 626, 594, 745)))                    # Cerca de Madeira
    put(51, crop_prop(im7, (1090, 626, 1252, 745)))                  # Portão de Ferro
    put(52, crop_prop(im7, (398, 758, 504, 906)))                    # Banco de Praça
    put(53, crop_prop(im7, (508, 758, 598, 906)))                    # Placa Indicadora
    put(54, crop_prop(im7, (702, 758, 872, 906)))                    # Caixotes & Barris
    put(55, crop_prop(im7, (872, 758, 982, 906)))                    # Poço de Água

    put(56, crop_prop(im7, (500, 1070, 664, 1245)))                  # Casa Telhado Azul
    put(57, crop_prop(im7, (852, 1070, 958, 1245)))                  # Torre de Vigia
    put(58, crop_prop(im7, (966, 1070, 1104, 1245)))                 # Barraca de Mercado Listrada
    put(59, crop_prop(im7, (1110, 1070, 1246, 1245)))                # Tenda de Suprimentos
    put(60, crop_prop(im7, (570, 912, 678, 1068)))                   # Ruína com Hera
    put(61, crop_grid_tile(im8, 4, 7, pad=5, make_seamless=True))    # Pedra c/ Musgo
    put(62, crop_grid_tile(im8, 2, 1, pad=5, make_seamless=True))    # Pedra Escura Polida
    put(63, crop_grid_tile(im8, 0, 7, pad=5, make_seamless=True))    # Medalhão de Mármore

    for root in (WEB_ASSETS, GD_ASSETS):
        out_path = os.path.join(root, "tiles", "world_tiles_64.png")
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        atlas.save(out_path, "PNG", optimize=True)
    print("Built upgraded world_tiles_64.png (512x512, 64 tiles)")


if __name__ == "__main__":
    build_4x4_sheet("/home/user/uploads/image-5.png", "sprites/npcs/kiki.png", 96)
    build_4x4_sheet("/home/user/uploads/image-10.png", "sprites/npcs/marin.png", 96)
    build_4x4_sheet("/home/user/uploads/image-11.png", "sprites/npcs/athena.png", 96)
    build_4x4_sheet("/home/user/uploads/image-19.png", "sprites/npcs/shina.png", 96)
    extract_ui_kit_icons("/home/user/uploads/image-6.png")
    build_world_tiles_64()
