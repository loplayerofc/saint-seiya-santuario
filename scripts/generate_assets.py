#!/usr/bin/env python3
"""
Gera spritesheets compactados (PNG otimizados) e cenários para
Saint Seiya Idle MMORPG 2D (compatível com GDevelop 5 e HTML5 Canvas).
"""
import math
import os
from PIL import Image, ImageDraw

OUT_WEB = "/home/user/web-export/assets"
OUT_GD = "/home/user/gdevelop-project/assets"


def draw_pixel_rect(draw, x, y, w, h, color, outline=None):
    draw.rectangle([x, y, x + w - 1, y + h - 1], fill=color, outline=outline)


def draw_saint_frame(img, col, row, frame_idx, palette):
    """Desenha um frame 64x64 de Cavaleiro em estilo 2D chibi/pixel-clean."""
    ox = col * 64
    oy = row * 64
    d = ImageDraw.Draw(img)

    is_attack = frame_idx >= 4
    step = frame_idx % 4
    bob = -2 if step in (1, 3) else 0
    lunge = 5 if (is_attack and step in (1, 2)) else (2 if is_attack else 0)
    aura_r = 22 + (step * 2) if is_attack else (16 if step % 2 == 0 else 18)

    cx = ox + 32 + lunge
    cy = oy + 36 + bob

    # Aura de Cosmo atrás do personagem
    aura_col = palette["aura"]
    for r in range(aura_r, 8, -4):
        alpha = int(35 + (aura_r - r) * 3) if is_attack else int(18 + (aura_r - r) * 2)
        d.ellipse(
            [cx - r, cy - r - 4, cx + r, cy + r - 2],
            fill=(aura_col[0], aura_col[1], aura_col[2], min(130, alpha)),
        )

    # Sombra no chão
    d.ellipse([ox + 18, oy + 53, ox + 46, oy + 60], fill=(0, 0, 0, 110))

    # Pernas / Grevas da Armadura
    leg_off = 3 if step == 1 else (-3 if step == 3 else 0)
    draw_pixel_rect(d, cx - 8 - leg_off // 2, cy + 8, 6, 12, palette["armor_dark"], (20, 20, 30, 255))
    draw_pixel_rect(d, cx + 2 + leg_off // 2, cy + 8, 6, 12, palette["armor"], (20, 20, 30, 255))

    # Túnica / Cinto
    draw_pixel_rect(d, cx - 9, cy - 3, 18, 12, palette["tunic"], (20, 20, 30, 255))
    draw_pixel_rect(d, cx - 9, cy + 5, 18, 3, palette["gold"], (20, 20, 30, 255))

    # Peitoral e Ombreiras da Armadura
    draw_pixel_rect(d, cx - 10, cy - 6, 20, 10, palette["armor"], (20, 20, 30, 255))
    draw_pixel_rect(d, cx - 6, cy - 4, 12, 5, palette["armor_hi"], None)
    # Ombreiras pontudas características
    d.polygon(
        [(cx - 15, cy - 5), (cx - 9, cy - 9), (cx - 7, cy - 2)],
        fill=palette["armor_hi"],
        outline=(20, 20, 30, 255),
    )
    d.polygon(
        [(cx + 15, cy - 5), (cx + 9, cy - 9), (cx + 7, cy - 2)],
        fill=palette["armor_hi"],
        outline=(20, 20, 30, 255),
    )

    # Braço / Punho (estendido no ataque!)
    if is_attack:
        # Braço traseiro
        draw_pixel_rect(d, cx - 13, cy - 3, 5, 8, palette["skin"], (20, 20, 30, 255))
        # Punho frontal com brilho de Cosmo
        draw_pixel_rect(d, cx + 8, cy - 4, 11, 5, palette["armor"], (20, 20, 30, 255))
        d.ellipse(
            [cx + 16, cy - 7, cx + 26, cy + 3],
            fill=(aura_col[0], aura_col[1], aura_col[2], 210),
        )
        d.ellipse([cx + 18, cy - 5, cx + 24, cy + 1], fill=(255, 255, 255, 240))
    else:
        draw_pixel_rect(d, cx - 13, cy - 3, 4, 9, palette["armor_dark"], (20, 20, 30, 255))
        draw_pixel_rect(d, cx + 9, cy - 3, 4, 9, palette["armor"], (20, 20, 30, 255))

    # Cabeça
    draw_pixel_rect(d, cx - 8, cy - 20, 16, 14, palette["skin"], (20, 20, 30, 255))
    # Olhos determinados
    d.rectangle([cx - 4, cy - 13, cx - 2, cy - 11], fill=(25, 25, 45, 255))
    d.rectangle([cx + 2, cy - 13, cx + 4, cy - 11], fill=(25, 25, 45, 255))
    d.point((cx - 3, cy - 13), fill=(255, 255, 255, 255))
    d.point((cx + 3, cy - 13), fill=(255, 255, 255, 255))

    # Cabelo + Diadema da Armadura
    d.polygon(
        [
            (cx - 10, cy - 17),
            (cx - 8, cy - 25),
            (cx - 2, cy - 23),
            (cx + 2, cy - 26),
            (cx + 8, cy - 24),
            (cx + 10, cy - 16),
            (cx + 6, cy - 19),
            (cx - 6, cy - 19),
        ],
        fill=palette["hair"],
        outline=(20, 20, 30, 255),
    )
    # Diadema / Elmo frontal
    draw_pixel_rect(d, cx - 8, cy - 19, 16, 4, palette["armor_hi"], (20, 20, 30, 255))
    draw_pixel_rect(d, cx - 2, cy - 22, 4, 5, palette["gem"], (20, 20, 30, 255))


def draw_enemy_frame(img, col, row, frame_idx, palette):
    """Desenha um frame 64x64 de inimigo (Soldado, Cavaleiro Negro, Espectro, Chefe Dourado)."""
    ox = col * 64
    oy = row * 64
    d = ImageDraw.Draw(img)

    is_attack = frame_idx >= 4
    step = frame_idx % 4
    bob = -2 if step in (1, 3) else 0
    lunge = -4 if (is_attack and step in (1, 2)) else 0

    cx = ox + 32 + lunge
    cy = oy + 36 + bob

    # Sombra
    d.ellipse([ox + 16, oy + 53, ox + 48, oy + 60], fill=(0, 0, 0, 120))

    # Aura maligna ou dourada para chefes
    if palette.get("aura"):
        ac = palette["aura"]
        r = 22 + step * 2 if is_attack else 17
        d.ellipse([cx - r, cy - r - 2, cx + r, cy + r], fill=(ac[0], ac[1], ac[2], 70))

    # Capa (se chefe/espectro)
    if palette.get("cape"):
        d.polygon(
            [(cx - 4, cy - 7), (cx + 16, cy - 4), (cx + 19, cy + 16), (cx + 2, cy + 14)],
            fill=palette["cape"],
            outline=(15, 10, 20, 255),
        )

    # Pernas
    draw_pixel_rect(d, cx - 8, cy + 8, 6, 12, palette["dark"], (15, 15, 25, 255))
    draw_pixel_rect(d, cx + 2, cy + 8, 6, 12, palette["main"], (15, 15, 25, 255))

    # Tronco
    draw_pixel_rect(d, cx - 10, cy - 6, 20, 15, palette["main"], (15, 15, 25, 255))
    draw_pixel_rect(d, cx - 6, cy - 4, 12, 6, palette["hi"], None)

    # Ombreiras
    d.polygon(
        [(cx - 15, cy - 6), (cx - 8, cy - 11), (cx - 6, cy - 2)],
        fill=palette["hi"],
        outline=(15, 15, 25, 255),
    )
    d.polygon(
        [(cx + 15, cy - 6), (cx + 8, cy - 11), (cx + 6, cy - 2)],
        fill=palette["hi"],
        outline=(15, 15, 25, 255),
    )

    # Arma / Ataque para a esquerda (enfrenta os Cavaleiros)
    if is_attack:
        draw_pixel_rect(d, cx - 22, cy - 3, 14, 4, palette["weapon"], (15, 15, 25, 255))
        d.ellipse([cx - 26, cy - 6, cx - 18, cy + 2], fill=(255, 90, 90, 200))
    else:
        draw_pixel_rect(d, cx - 14, cy - 3, 5, 10, palette["dark"], (15, 15, 25, 255))

    # Elmo / Cabeça (voltada para a esquerda)
    draw_pixel_rect(d, cx - 8, cy - 20, 16, 14, palette["helm"], (15, 15, 25, 255))
    # Visor escuro + olhos brilhantes
    draw_pixel_rect(d, cx - 7, cy - 14, 11, 5, (15, 15, 25, 255))
    d.rectangle([cx - 6, cy - 13, cx - 4, cy - 11], fill=palette["eyes"])
    d.rectangle([cx - 1, cy - 13, cx + 1, cy - 11], fill=palette["eyes"])
    # Crista do elmo
    d.polygon(
        [(cx - 4, cy - 20), (cx + 2, cy - 28), (cx + 7, cy - 20)],
        fill=palette["crest"],
        outline=(15, 15, 25, 255),
    )


def generate_saints_sheet():
    sheet = Image.new("RGBA", (512, 320), (0, 0, 0, 0))
    palettes = [
        # 0: Pégaso
        {
            "armor": (195, 220, 250, 255),
            "armor_hi": (235, 248, 255, 255),
            "armor_dark": (110, 145, 195, 255),
            "tunic": (205, 45, 55, 255),
            "hair": (92, 52, 32, 255),
            "skin": (245, 205, 175, 255),
            "gold": (245, 200, 65, 255),
            "gem": (85, 190, 255, 255),
            "aura": (110, 195, 255),
        },
        # 1: Dragão
        {
            "armor": (45, 175, 115, 255),
            "armor_hi": (115, 235, 165, 255),
            "armor_dark": (25, 105, 70, 255),
            "tunic": (35, 65, 55, 255),
            "hair": (25, 30, 45, 255),
            "skin": (242, 204, 174, 255),
            "gold": (235, 195, 70, 255),
            "gem": (255, 95, 95, 255),
            "aura": (75, 245, 160),
        },
        # 2: Cisne
        {
            "armor": (215, 240, 255, 255),
            "armor_hi": (250, 255, 255, 255),
            "armor_dark": (135, 185, 225, 255),
            "tunic": (45, 115, 195, 255),
            "hair": (245, 215, 95, 255),
            "skin": (250, 216, 190, 255),
            "gold": (150, 225, 255, 255),
            "gem": (70, 220, 255, 255),
            "aura": (155, 235, 255),
        },
        # 3: Andrômeda
        {
            "armor": (235, 105, 155, 255),
            "armor_hi": (255, 165, 200, 255),
            "armor_dark": (155, 50, 95, 255),
            "tunic": (175, 45, 90, 255),
            "hair": (45, 145, 95, 255),
            "skin": (248, 212, 188, 255),
            "gold": (245, 195, 90, 255),
            "gem": (255, 225, 120, 255),
            "aura": (255, 130, 190),
        },
        # 4: Fênix
        {
            "armor": (245, 125, 45, 255),
            "armor_hi": (255, 205, 85, 255),
            "armor_dark": (145, 45, 65, 255),
            "tunic": (70, 35, 95, 255),
            "hair": (45, 55, 125, 255),
            "skin": (238, 195, 165, 255),
            "gold": (255, 210, 60, 255),
            "gem": (255, 65, 45, 255),
            "aura": (255, 125, 45),
        },
    ]
    for row, pal in enumerate(palettes):
        for col in range(8):
            draw_saint_frame(sheet, col, row, col, pal)

    for base in (OUT_WEB, OUT_GD):
        sheet.save(os.path.join(base, "sprites", "saints_sheet.png"), optimize=True)


def generate_enemies_sheet():
    sheet = Image.new("RGBA", (512, 256), (0, 0, 0, 0))
    palettes = [
        # 0: Soldado do Santuário
        {
            "main": (140, 135, 130, 255),
            "hi": (185, 180, 170, 255),
            "dark": (85, 80, 78, 255),
            "helm": (155, 145, 135, 255),
            "crest": (195, 65, 65, 255),
            "eyes": (255, 200, 90, 255),
            "weapon": (185, 195, 210, 255),
        },
        # 1: Cavaleiro Negro
        {
            "main": (48, 45, 68, 255),
            "hi": (92, 82, 125, 255),
            "dark": (25, 22, 38, 255),
            "helm": (55, 50, 75, 255),
            "crest": (165, 35, 75, 255),
            "eyes": (255, 65, 85, 255),
            "weapon": (135, 55, 95, 255),
            "aura": (145, 45, 185),
        },
        # 2: Espectro / Guardião
        {
            "main": (78, 48, 118, 255),
            "hi": (138, 92, 195, 255),
            "dark": (42, 24, 68, 255),
            "helm": (92, 58, 138, 255),
            "crest": (215, 165, 55, 255),
            "eyes": (185, 95, 255, 255),
            "weapon": (175, 120, 255, 255),
            "cape": (55, 25, 85, 255),
            "aura": (155, 75, 255),
        },
        # 3: Cavaleiro de Ouro / Chefe
        {
            "main": (235, 185, 45, 255),
            "hi": (255, 232, 125, 255),
            "dark": (165, 115, 20, 255),
            "helm": (245, 198, 60, 255),
            "crest": (255, 245, 175, 255),
            "eyes": (255, 255, 255, 255),
            "weapon": (255, 240, 145, 255),
            "cape": (185, 35, 45, 255),
            "aura": (255, 215, 65),
        },
    ]
    for row, pal in enumerate(palettes):
        for col in range(8):
            draw_enemy_frame(sheet, col, row, col, pal)

    for base in (OUT_WEB, OUT_GD):
        sheet.save(os.path.join(base, "sprites", "enemies_sheet.png"), optimize=True)


def generate_fx_sheet():
    sheet = Image.new("RGBA", (512, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(sheet)
    # Row 0: Explosão de Cosmo / Meteoro (8 frames)
    for col in range(8):
        cx = col * 64 + 32
        cy = 32
        t = (col + 1) / 8.0
        r = int(8 + 22 * math.sin(t * math.pi))
        alpha = int(240 * (1.0 - t * 0.55))
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(95, 195, 255, alpha))
        r2 = max(3, int(r * 0.6))
        d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=(255, 255, 255, min(255, alpha + 30)))
        for k in range(6):
            ang = k * (math.pi / 3) + col * 0.4
            px = cx + int(math.cos(ang) * (r + 4))
            py = cy + int(math.sin(ang) * (r + 4))
            d.ellipse([px - 2, py - 2, px + 2, py + 2], fill=(175, 235, 255, alpha))

    # Row 1: Aura Dourada / Level Up / Cosmo Burst (8 frames)
    for col in range(8):
        cx = col * 64 + 32
        cy = 96
        t = (col + 1) / 8.0
        r = int(10 + 18 * t)
        alpha = int(230 * (1.0 - t * 0.7))
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 215, 75, alpha), width=3)
        d.line([cx - r - 4, cy, cx + r + 4, cy], fill=(255, 245, 180, alpha), width=2)
        d.line([cx, cy - r - 4, cx, cy + r + 4], fill=(255, 245, 180, alpha), width=2)

    for base in (OUT_WEB, OUT_GD):
        sheet.save(os.path.join(base, "sprites", "fx_sheet.png"), optimize=True)


def generate_background():
    w, h = 1024, 512
    bg = Image.new("RGBA", (w, h), (10, 14, 34, 255))
    d = ImageDraw.Draw(bg)

    # Gradiente do céu estrelado do Santuário
    for y in range(340):
        t = y / 340.0
        r = int(10 + 26 * t)
        g = int(12 + 24 * t)
        b = int(34 + 52 * t)
        d.line([(0, y), (w, y)], fill=(r, g, b, 255))

    # Estrelas e constelações
    stars = [
        (70, 45), (125, 82), (160, 40), (240, 95), (310, 50),
        (375, 110), (455, 38), (520, 88), (610, 62), (690, 45),
        (745, 112), (830, 55), (910, 84), (965, 38), (190, 145),
        (420, 140), (650, 150), (880, 138), (545, 165), (285, 175),
    ]
    for i, (sx, sy) in enumerate(stars):
        sz = 2 if i % 3 == 0 else 1
        d.ellipse([sx - sz, sy - sz, sx + sz, sy + sz], fill=(225, 235, 255, 220))
    # Linhas suaves de constelação (Pégaso / Zodíaco)
    for a, b in [(0, 1), (1, 2), (2, 3), (6, 7), (7, 8), (11, 12), (12, 13)]:
        d.line([stars[a], stars[b]], fill=(120, 165, 255, 55), width=1)

    # Torre do Relógio de Fogo das Doze Casas ao fundo
    d.rectangle([760, 120, 825, 340], fill=(28, 30, 56, 255))
    d.polygon([(752, 120), (792, 72), (833, 120)], fill=(40, 42, 74, 255))
    # Mostrador dourado do Relógio Zodiacal
    d.ellipse([768, 136, 817, 185], fill=(18, 22, 42, 255), outline=(235, 185, 65, 255), width=3)
    for k in range(12):
        ang = k * (math.pi / 6)
        fx = 792 + int(math.cos(ang) * 19)
        fy = 160 + int(math.sin(ang) * 19)
        col = (255, 145, 55, 255) if k < 8 else (95, 165, 255, 220)
        d.ellipse([fx - 2, fy - 2, fx + 2, fy + 2], fill=col)

    # Montanhas e Templos distantes
    d.polygon([(0, 340), (140, 240), (310, 340)], fill=(22, 26, 48, 255))
    d.polygon([(220, 340), (430, 215), (650, 340)], fill=(26, 30, 54, 255))
    d.polygon([(560, 340), (720, 250), (1024, 340)], fill=(20, 24, 46, 255))

    # Colunas Dóricas de Mármore em plano médio
    for px in (95, 265, 520, 685, 920):
        d.rectangle([px - 14, 205, px + 14, 352], fill=(58, 64, 92, 255))
        d.rectangle([px - 18, 198, px + 18, 208], fill=(78, 86, 118, 255))
        d.rectangle([px - 18, 344, px + 18, 354], fill=(78, 86, 118, 255))
        # Frisos verticais
        for vx in (-8, 0, 8):
            d.line([(px + vx, 210), (px + vx, 342)], fill=(44, 50, 74, 255), width=1)

    # Piso de pedra da Arena do Coliseu / Santuário
    for y in range(340, h):
        t = (y - 340) / float(h - 340)
        r = int(42 + 18 * (1 - t))
        g = int(44 + 18 * (1 - t))
        b = int(66 + 22 * (1 - t))
        d.line([(0, y), (w, y)], fill=(r, g, b, 255))
    # Lajotas de perspectiva
    for gx in range(0, w + 128, 96):
        d.line([(gx, 340), (gx - 90, h)], fill=(30, 32, 50, 140), width=2)
    for gy in (368, 405, 452):
        d.line([(0, gy), (w, gy)], fill=(30, 32, 50, 140), width=2)
    # Brilho dourado da borda da arena
    d.line([(0, 340), (w, 340)], fill=(215, 175, 75, 140), width=2)

    for base in (OUT_WEB, OUT_GD):
        bg.save(os.path.join(base, "backgrounds", "sanctuary_parallax.png"), optimize=True)


if __name__ == "__main__":
    generate_saints_sheet()
    generate_enemies_sheet()
    generate_fx_sheet()
    generate_background()
    print("Assets gerados com sucesso.")
