#!/usr/bin/env python3
"""
Gera character_fragments_sheet.png (320x64, 5 células de 64x64: pegasus, dragon, cygnus, andromeda, phoenix)
moldando o retrato de cada personagem no formato clássico de peça de quebra-cabeça (jigsaw).
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(ROOT, "web-export", "assets", "sprites", "character_fragments_sheet.png")

CHARACTERS = [
    ("pegasus",   os.path.join(ROOT, "web-export/assets/ui/seiya_portrait.png"),     (82, 196, 255)),
    ("dragon",    os.path.join(ROOT, "web-export/assets/ui/dragon_portrait.png"),    (77, 232, 159)),
    ("cygnus",    os.path.join(ROOT, "web-export/assets/ui/cygnus_portrait.png"),    (139, 233, 255)),
    ("andromeda", os.path.join(ROOT, "web-export/assets/ui/andromeda_portrait.png"), (255, 128, 181)),
    ("phoenix",   os.path.join(ROOT, "web-export/assets/ui/phoenix_portrait.png"),   (255, 110, 64)),
]


def build_puzzle_mask(size=64, variant=0):
    """
    Constrói uma máscara alfa 64x64 em formato autêntico de peça de quebra-cabeça
    com encaixes salientes (tabs) e reentrâncias (slots).
    """
    # Superamostragem 4x (256x256) para silhueta limpa e sem serrilhado estranho, depois LANCZOS -> threshold
    S = 256
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)

    # Corpo central da peça
    x0, y0, x1, y1 = 46, 46, 206, 206
    d.rounded_rectangle([x0, y0, x1, y1], radius=16, fill=255)

    mid = (x0 + x1) // 2  # 126

    # Variante alterna levemente onde ficam tabs/sockets entre personagens
    if variant % 2 == 0:
        # Tab superior (saliente)
        d.rectangle([mid - 16, y0 - 18, mid + 16, y0 + 8], fill=255)
        d.ellipse([mid - 26, y0 - 38, mid + 26, y0 + 12], fill=255)
        # Tab direito (saliente)
        d.rectangle([x1 - 8, mid - 16, x1 + 18, mid + 16], fill=255)
        d.ellipse([x1 - 12, mid - 26, x1 + 38, mid + 26], fill=255)
        # Socket inferior (reentrância)
        d.rectangle([mid - 14, y1 - 14, mid + 14, y1 + 4], fill=0)
        d.ellipse([mid - 24, y1 - 36, mid + 24, y1 + 10], fill=0)
        # Socket esquerdo (reentrância)
        d.rectangle([x0 - 4, mid - 14, x0 + 14, mid + 14], fill=0)
        d.ellipse([x0 - 10, mid - 24, x0 + 36, mid + 24], fill=0)
    else:
        # Tab superior (saliente)
        d.rectangle([mid - 16, y0 - 18, mid + 16, y0 + 8], fill=255)
        d.ellipse([mid - 26, y0 - 38, mid + 26, y0 + 12], fill=255)
        # Tab esquerdo (saliente)
        d.rectangle([x0 - 18, mid - 16, x0 + 8, mid + 16], fill=255)
        d.ellipse([x0 - 38, mid - 26, x0 + 12, mid + 26], fill=255)
        # Socket inferior (reentrância)
        d.rectangle([mid - 14, y1 - 14, mid + 14, y1 + 4], fill=0)
        d.ellipse([mid - 24, y1 - 36, mid + 24, y1 + 10], fill=0)
        # Socket direito (reentrância)
        d.rectangle([x1 - 14, mid - 14, x1 + 4, mid + 14], fill=0)
        d.ellipse([x1 - 36, mid - 24, x1 + 10, mid + 24], fill=0)

    small = mask.resize((size, size), Image.Resampling.LANCZOS)
    arr = np.array(small)
    # Limiar nítido para estilo RPG/pixel
    arr = np.where(arr >= 120, 255, 0).astype(np.uint8)
    return Image.fromarray(arr, "L")


def make_fragment_cell(portrait_path, accent_rgb, variant=0):
    cell = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    mask = build_puzzle_mask(64, variant=variant)
    m_arr = np.array(mask) > 0

    # Carrega o retrato do personagem e enquadra no rosto/busto
    src = Image.open(portrait_path).convert("RGBA")
    sw, sh = src.size
    side = min(sw, sh)
    cx = (sw - side) // 2
    cy = max(0, (sh - side) // 2)
    crop = src.crop((cx, cy, cx + side, cy + side)).resize((56, 56), Image.Resampling.LANCZOS)

    bg = Image.new("RGBA", (64, 64), (20, 26, 44, 255))
    bg.paste(crop, (4, 6), crop)

    # Aplica a máscara de quebra-cabeça
    arr = np.array(bg)
    arr[:, :, 3] = np.where(m_arr, 255, 0).astype(np.uint8)

    # Identifica bordas internas e externas para dar volume 3D sutil de peça + contorno 1px
    padded = np.pad(m_arr, 1, mode="constant", constant_values=False)
    n_up = padded[:-2, 1:-1]
    n_dn = padded[2:, 1:-1]
    n_lf = padded[1:-1, :-2]
    n_rt = padded[1:-1, 2:]

    inner_edge = m_arr & (~n_up | ~n_dn | ~n_lf | ~n_rt)
    outer_ring = (~m_arr) & (n_up | n_dn | n_lf | n_rt)
    top_left_bevel = m_arr & (~n_up | ~n_lf)
    bot_right_bevel = m_arr & (~n_dn | ~n_rt) & (~top_left_bevel)

    # Realce dourado/constelação nas bordas internas da peça
    ar, ag, ab = accent_rgb
    gold_hi = np.array([min(255, int(ar * 0.5 + 145)), min(255, int(ag * 0.5 + 135)), min(255, int(ab * 0.5 + 75))])
    dark_sh = np.array([max(10, int(ar * 0.28)), max(10, int(ag * 0.28)), max(14, int(ab * 0.28))])

    arr[top_left_bevel, :3] = (arr[top_left_bevel, :3].astype(np.float32) * 0.45 + gold_hi * 0.55).astype(np.uint8)
    arr[bot_right_bevel, :3] = (arr[bot_right_bevel, :3].astype(np.float32) * 0.50 + dark_sh * 0.50).astype(np.uint8)

    # Borda dourada fina de 1px na silhueta interna
    arr[inner_edge, 0] = min(255, int(ar * 0.45 + 150))
    arr[inner_edge, 1] = min(255, int(ag * 0.45 + 132))
    arr[inner_edge, 2] = min(255, int(ab * 0.45 + 48))

    # Contorno escuro nítido 1px ao redor da peça toda
    arr[outer_ring] = [10, 12, 20, 255]

    cell = Image.fromarray(arr, "RGBA")
    return cell


def main():
    sheet = Image.new("RGBA", (len(CHARACTERS) * 64, 64), (0, 0, 0, 0))
    for i, (cid, path, accent) in enumerate(CHARACTERS):
        if not os.path.exists(path):
            raise FileNotFoundError(f"Portrait missing: {path}")
        cell = make_fragment_cell(path, accent, variant=i)
        sheet.paste(cell, (i * 64, 0), cell)
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    sheet.save(OUT_PATH, "PNG")
    print(f"Saved {OUT_PATH} ({sheet.size[0]}x{sheet.size[1]})")


if __name__ == "__main__":
    main()
