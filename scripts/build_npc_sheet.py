#!/usr/bin/env python3
"""
Gera spritesheet dedicada para os 4 NPCs do Santuário (64x64 cada, 256x64 total):
0: Saori (Atena) - Vestido branco, cabelo lilás, báculo dourado de Nike
1: Mu de Áries - Manto claro/dourado, cabelo lilás longo, pontos na testa
2: Marin de Águia - Armadura prata leve, máscara, cabelo ruivo
3: Kiki - Aprendiz de Jamiel, túnica verde/azul, tamanho compacto
"""
import os
from PIL import Image, ImageDraw

OUT_WEB = "/home/user/web-export/assets/sprites/npcs_sheet.png"
OUT_GD = "/home/user/gdevelop-project/assets/sprites/npcs_sheet.png"


def draw_npc(img, idx):
    ox = idx * 64
    d = ImageDraw.Draw(img)
    cx, cy = ox + 32, 38

    # Sombra no chão
    d.ellipse([ox + 18, 52, ox + 46, 59], fill=(0, 0, 0, 110))

    if idx == 0:  # Saori / Atena
        # Vestido branco com faixa dourada
        d.polygon([(cx - 10, cy - 2), (cx + 10, cy - 2), (cx + 13, cy + 16), (cx - 13, cy + 16)],
                  fill=(242, 245, 255, 255), outline=(35, 35, 55, 255))
        d.rectangle([cx - 8, cy + 3, cx + 8, cy + 6], fill=(240, 195, 65, 255))
        # Báculo de Atena (Nike dourada)
        d.line([(cx + 13, cy - 18), (cx + 13, cy + 16)], fill=(235, 190, 60, 255), width=2)
        d.ellipse([cx + 10, cy - 22, cx + 16, cy - 15], fill=(255, 225, 100, 255))
        # Cabeça + cabelo lilás longo
        d.rectangle([cx - 7, cy - 16, cx + 7, cy - 3], fill=(250, 215, 190, 255), outline=(35, 35, 55, 255))
        d.polygon([(cx - 9, cy - 15), (cx, cy - 22), (cx + 9, cy - 15), (cx + 10, cy + 4), (cx + 7, cy + 4),
                   (cx + 6, cy - 11), (cx - 6, cy - 11), (cx - 7, cy + 4), (cx - 10, cy + 4)],
                  fill=(182, 132, 225, 255), outline=(35, 35, 55, 255))
        d.rectangle([cx - 6, cy - 18, cx + 6, cy - 15], fill=(245, 200, 70, 255))
        d.point((cx - 3, cy - 9), fill=(40, 60, 120, 255))
        d.point((cx + 3, cy - 9), fill=(40, 60, 120, 255))

    elif idx == 1:  # Mu de Áries
        # Armadura/manto dourado de Áries
        d.rectangle([cx - 9, cy - 2, cx + 9, cy + 15], fill=(235, 188, 62, 255), outline=(35, 30, 20, 255))
        d.polygon([(cx - 14, cy - 2), (cx - 8, cy - 7), (cx - 6, cy + 2)], fill=(255, 225, 110, 255), outline=(35, 30, 20, 255))
        d.polygon([(cx + 14, cy - 2), (cx + 8, cy - 7), (cx + 6, cy + 2)], fill=(255, 225, 110, 255), outline=(35, 30, 20, 255))
        d.rectangle([cx - 7, cy - 16, cx + 7, cy - 3], fill=(248, 212, 185, 255), outline=(35, 30, 20, 255))
        # Cabelo lilás + pontos na testa
        d.polygon([(cx - 9, cy - 14), (cx, cy - 22), (cx + 9, cy - 14), (cx + 9, cy + 2), (cx - 9, cy + 2)],
                  fill=(170, 145, 220, 255), outline=(35, 30, 20, 255))
        d.rectangle([cx - 6, cy - 13, cx + 6, cy - 3], fill=(248, 212, 185, 255))
        d.point((cx - 2, cy - 13), fill=(150, 90, 210, 255))
        d.point((cx + 2, cy - 13), fill=(150, 90, 210, 255))
        d.point((cx - 3, cy - 8), fill=(40, 45, 70, 255))
        d.point((cx + 3, cy - 8), fill=(40, 45, 70, 255))

    elif idx == 2:  # Marin de Águia
        d.rectangle([cx - 8, cy + 5, cx + 8, cy + 16], fill=(175, 45, 65, 255), outline=(25, 25, 40, 255))
        d.rectangle([cx - 9, cy - 3, cx + 9, cy + 6], fill=(195, 215, 240, 255), outline=(25, 25, 40, 255))
        # Cabeça + máscara + cabelo ruivo
        d.rectangle([cx - 7, cy - 16, cx + 7, cy - 3], fill=(235, 240, 250, 255), outline=(25, 25, 40, 255))
        d.polygon([(cx - 9, cy - 15), (cx, cy - 22), (cx + 9, cy - 15), (cx + 8, cy - 10), (cx - 8, cy - 10)],
                  fill=(190, 75, 55, 255), outline=(25, 25, 40, 255))
        d.line([(cx - 4, cy - 8), (cx - 1, cy - 8)], fill=(55, 75, 115, 255), width=1)
        d.line([(cx + 1, cy - 8), (cx + 4, cy - 8)], fill=(55, 75, 115, 255), width=1)

    elif idx == 3:  # Kiki (aprendiz compacto)
        d.rectangle([cx - 7, cy + 2, cx + 7, cy + 16], fill=(55, 145, 105, 255), outline=(25, 30, 35, 255))
        d.rectangle([cx - 6, cy - 11, cx + 6, cy + 1], fill=(246, 208, 178, 255), outline=(25, 30, 35, 255))
        d.polygon([(cx - 8, cy - 10), (cx, cy - 17), (cx + 8, cy - 10), (cx + 6, cy - 7), (cx - 6, cy - 7)],
                  fill=(175, 85, 55, 255), outline=(25, 30, 35, 255))
        d.point((cx - 2, cy - 5), fill=(35, 35, 50, 255))
        d.point((cx + 2, cy - 5), fill=(35, 35, 50, 255))


if __name__ == "__main__":
    sheet = Image.new("RGBA", (256, 64), (0, 0, 0, 0))
    for i in range(4):
        draw_npc(sheet, i)
    for out_path in (OUT_WEB, OUT_GD):
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        sheet.save(out_path, optimize=True)
    print("NPC sheet gerado!")
