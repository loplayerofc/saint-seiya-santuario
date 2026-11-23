#!/usr/bin/env python3
"""
Gera os Marcos Temáticos (4x4 a 6x5 tiles) em pixel-art nítido estilo Tibia / anime Toei 1986.
Desenhado em grid 2x nearest-neighbor com contorno limpo 1px e cel-shading em 3 tons.
"""
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "web-export", "assets", "landmarks")
os.makedirs(OUT_DIR, exist_ok=True)


def finish_pixel_art(im_small, out_w, out_h, outline_col=(26, 24, 44, 250)):
    """Adiciona contorno limpo 1px somente nas bordas externas e faz upscale nearest-neighbor 2x."""
    px = im_small.load()
    w, h = im_small.size
    to_outline = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] >= 120:
                continue
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < w and 0 <= ny < h and px[nx, ny][3] >= 200:
                    to_outline.append((x, y))
                    break
    for x, y in to_outline:
        px[x, y] = outline_col
    return im_small.resize((out_w, out_h), Image.Resampling.NEAREST)


def build_fire_clock():
    """Relógio de Fogo (256x256 = 4x4 tiles): base zodiacal de mármore + torre dórica + 12 chamas azuis."""
    w, h = 128, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Piso circular de mármore com sombra azul-violeta
    d.ellipse([10, 74, 118, 122], fill=(44, 42, 76, 145))
    d.ellipse([8, 68, 120, 118], fill=(238, 228, 202, 255))
    d.ellipse([14, 72, 114, 114], fill=(224, 214, 188, 255), outline=(176, 146, 68, 255), width=1)
    for k in range(12):
        ang = math.radians(k * 30 - 90)
        gx = 64 + int(round(math.cos(ang) * 44))
        gy = 93 + int(round(math.sin(ang) * 18))
        d.ellipse([gx - 3, gy - 2, gx + 3, gy + 2], fill=(246, 238, 214, 255), outline=(74, 156, 236, 255))
        d.point((gx, gy), fill=(72, 192, 255, 255))

    # Pedestal & Torre quadrangular grega estriada
    d.polygon([(40, 96), (88, 96), (82, 86), (46, 86)], fill=(214, 204, 180, 255))
    d.rectangle([48, 44, 80, 86], fill=(232, 222, 196, 255))
    d.rectangle([68, 44, 80, 86], fill=(182, 174, 168, 255))
    for fx in (52, 58, 64, 72):
        d.line([(fx, 48), (fx, 84)], fill=(154, 148, 148, 255), width=1)

    # Mostrador do Relógio de Fogo com 12 chamas azuis nítidas
    d.polygon([(38, 46), (64, 6), (90, 46)], fill=(226, 216, 190, 255))
    d.ellipse([39, 8, 89, 58], fill=(32, 38, 68, 255), outline=(238, 196, 76, 255), width=2)
    d.ellipse([45, 14, 83, 52], fill=(24, 28, 52, 255), outline=(168, 132, 44, 255), width=1)
    for k in range(12):
        ang = math.radians(k * 30 - 90)
        fx = 64 + int(round(math.cos(ang) * 20))
        fy = 33 + int(round(math.sin(ang) * 20))
        d.ellipse([fx - 2, fy - 3, fx + 2, fy + 2], fill=(64, 182, 255, 255))
        d.point((fx, fy - 1), fill=(220, 250, 255, 255))
    d.line([(64, 33), (64, 19)], fill=(255, 224, 98, 255), width=2)
    d.line([(64, 33), (74, 38)], fill=(255, 224, 98, 255), width=2)
    d.ellipse([62, 31, 66, 35], fill=(255, 244, 162, 255))
    return finish_pixel_art(im, 256, 256)


def build_athena_statue():
    """Estátua de Atena (256x320 = 4x5 tiles): traços esculpidos, Vitória alada Nike e escudo Aegis."""
    w, h = 128, 160
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Sombra no chão + pedestal de mármore em 2 degraus com relevo
    d.ellipse([22, 140, 106, 156], fill=(42, 42, 74, 130))
    d.rectangle([26, 136, 102, 150], fill=(222, 212, 188, 255))
    d.rectangle([34, 124, 94, 136], fill=(238, 228, 204, 255))
    d.rectangle([76, 124, 94, 150], fill=(176, 168, 180, 255))
    d.rectangle([38, 127, 90, 132], fill=(214, 184, 92, 255))

    # Manto grego esculpido + capa lateral
    d.polygon([(40, 124), (48, 56), (80, 56), (88, 124)], fill=(242, 236, 218, 255))
    d.polygon([(64, 56), (80, 56), (88, 124), (64, 124)], fill=(192, 194, 220, 255))
    for lx in (48, 55, 62, 70, 77):
        d.line([(lx, 62), (lx - 2, 122)], fill=(154, 158, 188, 255), width=1)
    # Cinto dourado e pregas
    d.rectangle([48, 72, 80, 76], fill=(238, 194, 68, 255))

    # Peitoral Aegis + ombreiras + rosto esculpido e cabelos
    d.polygon([(48, 54), (80, 54), (76, 72), (52, 72)], fill=(244, 204, 78, 255))
    d.polygon([(52, 56), (64, 68), (76, 56)], fill=(214, 166, 46, 255))
    d.polygon([(54, 38), (74, 38), (78, 55), (50, 55)], fill=(214, 206, 198, 255))  # cabelo esculpido em arco
    d.ellipse([56, 33, 72, 51], fill=(244, 236, 218, 255))     # rosto
    d.point((61, 41), fill=(116, 114, 136, 255))
    d.point((67, 41), fill=(116, 114, 136, 255))
    d.line([(62, 46), (66, 46)], fill=(142, 136, 154, 255))
    # Elmo coríntio de Atena com crista
    d.polygon([(53, 38), (58, 22), (70, 22), (75, 38)], fill=(244, 204, 78, 255))
    d.polygon([(62, 22), (64, 8), (66, 22)], fill=(255, 228, 108, 255))
    d.rectangle([55, 36, 73, 39], fill=(208, 158, 42, 255))

    # Braço direito + Báculo com Vitória Alada (Nike) com asas abertas
    d.line([(49, 59), (32, 48)], fill=(242, 234, 214, 255), width=5)
    d.line([(30, 18), (30, 122)], fill=(244, 202, 72, 255), width=2)
    d.polygon([(19, 16), (29, 12), (29, 20)], fill=(255, 228, 102, 255))  # asa esq
    d.polygon([(41, 16), (31, 12), (31, 20)], fill=(255, 228, 102, 255))  # asa dir
    d.rectangle([28, 8, 32, 20], fill=(255, 240, 148, 255))              # corpo Nike

    # Braço esquerdo + Escudo Aegis dourado
    d.ellipse([78, 60, 106, 94], fill=(242, 198, 68, 255))
    d.ellipse([83, 65, 101, 89], fill=(214, 166, 44, 255), outline=(255, 234, 134, 255))
    d.ellipse([89, 73, 95, 81], fill=(255, 242, 162, 255))
    return finish_pixel_art(im, 256, 320)


def build_zodiac_temple_facade():
    """Frontão Dórico Aberto (384x256 = 6x4 tiles): arco central TRANSPARENTE para não esconder portais nem jogadores!"""
    w, h = 192, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Degraus laterais apenas (centro aberto para passagem!)
    d.rectangle([10, 108, 68, 122], fill=(212, 202, 178, 255))
    d.rectangle([124, 108, 182, 122], fill=(212, 202, 178, 255))
    d.rectangle([16, 98, 68, 110], fill=(228, 218, 192, 255))
    d.rectangle([124, 98, 176, 110], fill=(228, 218, 192, 255))

    # 6 Colunas Dóricas estriadas com sombra azulada (centro aberto entre x=68..124)
    for cx in (24, 44, 62, 130, 148, 168):
        d.rectangle([cx - 5, 44, cx + 5, 98], fill=(238, 228, 204, 255))
        d.rectangle([cx + 1, 44, cx + 5, 98], fill=(184, 180, 200, 255))
        d.line([(cx - 2, 46), (cx - 2, 96)], fill=(166, 160, 152, 255))
        d.rectangle([cx - 6, 41, cx + 6, 45], fill=(236, 196, 82, 255))

    # Arquitrave + Frontão Triangular Dórico
    d.rectangle([14, 31, 178, 41], fill=(228, 218, 192, 255))
    d.rectangle([14, 38, 178, 41], fill=(182, 174, 168, 255))
    d.polygon([(8, 32), (96, 6), (184, 32)], fill=(240, 230, 204, 255))
    d.polygon([(28, 28), (96, 11), (164, 28)], fill=(204, 194, 170, 255))
    d.ellipse([89, 14, 103, 28], fill=(244, 204, 78, 255), outline=(146, 106, 28, 255))
    return finish_pixel_art(im, 384, 256)


def build_rodorio_market():
    """Praça de Rodório (256x256 = 4x4 tiles): calçamento circular, capela grega branca e poço central."""
    w, h = 128, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([8, 44, 120, 120], fill=(188, 176, 150, 255))
    d.ellipse([18, 52, 110, 112], fill=(204, 192, 166, 255), outline=(136, 124, 104, 255))
    # Capela caiada branca com telhado terracota
    d.rectangle([42, 14, 86, 52], fill=(242, 244, 248, 255))
    d.rectangle([72, 14, 86, 52], fill=(198, 204, 224, 255))
    d.polygon([(38, 16), (64, 4), (90, 16)], fill=(218, 92, 42, 255))
    d.rectangle([59, 32, 69, 52], fill=(56, 116, 184, 255))
    # Duas barracas laterais
    for bx, c1, c2 in [(12, (218, 72, 48), (244, 238, 218)), (90, (54, 128, 198), (244, 238, 218))]:
        d.rectangle([bx, 60, bx + 26, 84], fill=(154, 102, 54, 255))
        for sx in range(0, 26, 5):
            d.rectangle([bx + sx, 60, bx + sx + 4, 68], fill=c1 if (sx // 5) % 2 == 0 else c2)
    # Poço central
    d.ellipse([52, 74, 76, 94], fill=(156, 148, 138, 255))
    d.ellipse([56, 78, 72, 89], fill=(38, 98, 164, 255))
    d.line([(54, 78), (54, 64)], fill=(122, 76, 38, 255), width=2)
    d.line([(74, 78), (74, 64)], fill=(122, 76, 38, 255), width=2)
    d.polygon([(50, 65), (64, 56), (78, 65)], fill=(214, 92, 42, 255))
    return finish_pixel_art(im, 256, 256)


def build_mu_tower():
    """Torre de Mu em Jamiel (256x384 = 4x6 tiles): alvenaria detalhada sem porta sobre penhasco nevado."""
    w, h = 128, 192
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Penhasco tibetano com textura de rocha e neve
    d.polygon([(12, 182), (24, 130), (104, 130), (116, 182)], fill=(78, 88, 114, 255))
    d.polygon([(72, 130), (104, 130), (116, 182), (76, 182)], fill=(54, 62, 86, 255))
    d.polygon([(24, 130), (56, 130), (48, 138), (20, 138)], fill=(218, 232, 248, 255))
    # Torre de pedra com tijolos/alvenaria e SEM porta
    d.polygon([(44, 134), (48, 30), (80, 30), (84, 134)], fill=(118, 130, 156, 255))
    d.polygon([(68, 30), (80, 30), (84, 134), (68, 134)], fill=(80, 90, 118, 255))
    for by in range(40, 130, 10):
        d.line([(47, by), (81, by)], fill=(66, 74, 98, 255))
        ox = 0 if (by // 10) % 2 == 0 else 6
        for bx in range(52 + ox, 78, 12):
            d.line([(bx, by), (bx, by + 10)], fill=(66, 74, 98, 255))
    # Telhado cônico azulado
    d.polygon([(38, 32), (64, 6), (90, 32)], fill=(64, 88, 138, 255))
    # Janelas altas iluminadas
    for wy in (44, 68):
        d.rounded_rectangle([59, wy, 69, wy + 12], radius=3, fill=(38, 42, 72, 255), outline=(216, 224, 238, 255))
        d.ellipse([62, wy + 3, 66, wy + 8], fill=(168, 128, 255, 255))
    # Cristais psíquicos na base
    for cx, cy, cw, ch in [(34, 140, 6, 15), (41, 144, 5, 12), (86, 140, 6, 15), (93, 144, 5, 11)]:
        d.polygon([(cx, cy), (cx + cw // 2, cy - ch), (cx + cw, cy)], fill=(158, 86, 244, 255))
    return finish_pixel_art(im, 256, 384)


def build_queen_volcano():
    """Vulcão da Ilha da Rainha da Morte (384x320 = 6x5 tiles)."""
    w, h = 192, 160
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(12, 150), (64, 30), (128, 30), (180, 150)], fill=(50, 38, 42, 255))
    d.polygon([(108, 30), (128, 30), (180, 150), (120, 150)], fill=(34, 24, 30, 255))
    d.ellipse([62, 22, 130, 42], fill=(255, 114, 28, 255))
    d.ellipse([72, 26, 120, 38], fill=(255, 214, 78, 255))
    d.polygon([(80, 38), (92, 38), (84, 96), (66, 150), (50, 150), (72, 92)], fill=(255, 96, 24, 255))
    d.polygon([(102, 38), (112, 38), (134, 102), (146, 150), (132, 150), (114, 100)], fill=(255, 128, 32, 255))
    d.line([(78, 92), (60, 148)], fill=(255, 218, 86, 255), width=2)
    d.line([(108, 52), (138, 148)], fill=(255, 218, 86, 255), width=2)
    return finish_pixel_art(im, 384, 320)


def build_ikki_rock():
    """Rochedo de Treino de Ikki (256x256 = 4x4 tiles)."""
    w, h = 128, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([6, 24, 122, 116], fill=(255, 92, 24, 255))
    d.ellipse([14, 32, 114, 108], fill=(255, 164, 48, 220))
    d.rectangle([54, 90, 74, 122], fill=(56, 46, 50, 255))
    d.polygon([(28, 90), (42, 24), (72, 14), (96, 34), (100, 90)], fill=(68, 56, 60, 255))
    d.polygon([(72, 14), (96, 34), (100, 90), (68, 90)], fill=(44, 34, 40, 255))
    d.polygon([(56, 22), (64, 6), (72, 22), (64, 18)], fill=(255, 142, 36, 255))
    return finish_pixel_art(im, 256, 256)


def build_odin_statue():
    """Estátua de Odin com Balmung (256x320 = 4x5 tiles)."""
    w, h = 128, 160
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([22, 134, 106, 152], fill=(122, 136, 158, 255))
    d.rectangle([32, 118, 96, 134], fill=(142, 158, 182, 255))
    for rx in (40, 56, 72, 88):
        d.line([(rx, 122), (rx, 130)], fill=(96, 214, 255, 255))
    d.polygon([(40, 118), (48, 50), (80, 50), (88, 118)], fill=(154, 174, 202, 255))
    d.polygon([(64, 50), (80, 50), (88, 118), (64, 118)], fill=(104, 124, 156, 255))
    d.ellipse([54, 28, 74, 48], fill=(168, 188, 214, 255))
    d.polygon([(54, 35), (40, 22), (54, 30)], fill=(214, 228, 246, 255))
    d.polygon([(74, 35), (88, 22), (74, 30)], fill=(214, 228, 246, 255))
    d.line([(32, 58), (52, 58)], fill=(168, 188, 214, 255), width=5)
    d.polygon([(28, 52), (32, 8), (36, 52)], fill=(142, 226, 255, 255))
    d.rectangle([22, 51, 42, 55], fill=(232, 194, 78, 255))
    return finish_pixel_art(im, 256, 320)


def build_valhalla_palace():
    """Fachada do Palácio Valhalla (384x256 = 6x4 tiles)."""
    w, h = 192, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([24, 54, 168, 118], fill=(134, 146, 166, 255))
    d.rectangle([126, 54, 168, 118], fill=(96, 108, 132, 255))
    d.rounded_rectangle([80, 76, 112, 118], radius=10, fill=(38, 46, 72, 255), outline=(214, 226, 242, 255))
    for tx, tw, top in [(34, 24, 14), (96, 32, 6), (158, 24, 14)]:
        d.rectangle([tx - tw // 2, 42, tx + tw // 2, 118], fill=(146, 158, 178, 255))
        d.polygon([(tx - tw // 2 - 4, 42), (tx, top), (tx + tw // 2 + 4, 42)], fill=(44, 98, 168, 255))
    return finish_pixel_art(im, 384, 256)


def build_poseidon_main_pillar():
    """Grande Suporte Principal de Poseidon (256x320 = 4x5 tiles)."""
    w, h = 128, 160
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([24, 134, 104, 152], fill=(42, 102, 154, 255))
    d.rectangle([36, 24, 92, 134], fill=(56, 128, 184, 255))
    d.rectangle([72, 24, 92, 134], fill=(34, 86, 134, 255))
    d.rectangle([28, 14, 100, 26], fill=(238, 198, 76, 255))
    d.line([(64, 40), (64, 112)], fill=(248, 214, 92, 255), width=3)
    d.line([(48, 58), (80, 58)], fill=(248, 214, 92, 255), width=3)
    d.line([(48, 40), (48, 58)], fill=(248, 214, 92, 255), width=3)
    d.line([(80, 40), (80, 58)], fill=(248, 214, 92, 255), width=3)
    return finish_pixel_art(im, 256, 320)


def build_hades_castle():
    """Castelo de Hades / Giudecca (384x320 = 6x5 tiles)."""
    w, h = 192, 160
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([22, 68, 170, 148], fill=(64, 54, 86, 255))
    d.rectangle([126, 68, 170, 148], fill=(42, 34, 62, 255))
    for tx, top in [(34, 24), (96, 8), (158, 24)]:
        d.rectangle([tx - 14, top + 24, tx + 14, 148], fill=(74, 62, 98, 255))
        d.polygon([(tx - 18, top + 26), (tx, top), (tx + 18, top + 26)], fill=(48, 36, 72, 255))
    d.rounded_rectangle([80, 104, 112, 148], radius=10, fill=(24, 16, 36, 255), outline=(176, 46, 62, 255), width=2)
    return finish_pixel_art(im, 384, 320)


BUILDERS = {
    "fire_clock_giant.png": build_fire_clock,
    "athena_statue_giant.png": build_athena_statue,
    "zodiac_temple_facade.png": build_zodiac_temple_facade,
    "rodorio_market_giant.png": build_rodorio_market,
    "mu_tower_giant.png": build_mu_tower,
    "queen_volcano_giant.png": build_queen_volcano,
    "ikki_rock_giant.png": build_ikki_rock,
    "odin_statue_giant.png": build_odin_statue,
    "valhalla_palace_giant.png": build_valhalla_palace,
    "poseidon_main_pillar.png": build_poseidon_main_pillar,
    "hades_castle_giant.png": build_hades_castle,
}

for fname, fn in BUILDERS.items():
    out_path = os.path.join(OUT_DIR, fname)
    fn().save(out_path)
    print("Generated landmark:", fname)
