#!/usr/bin/env python3
"""
Prancha de QA — Paleta 64 cores (antes) vs 256 cores (depois).

Reprocessa as peças de 2 sheets representativas pelo MESMO caminho do pipeline
(preprocess_map_sheets.extract_pieces_for_sheet + resize_and_standardize_palette),
uma vez com palette_colors=64 (estado antigo) e outra com 256 (decisão atual),
e compõe uma prancha comparativa lado a lado.

Saída: remake/preprocessado/qa_paleta/qa_paleta_antes_depois.png
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import preprocess_map_sheets as P

ROOT = P.ROOT
OUT_DIR = ROOT / "remake" / "preprocessado" / "qa_paleta"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_PATH = OUT_DIR / "qa_paleta_antes_depois.png"

SHEET_KEYS = ["santuario_arquitetura", "vila_grega"]
# categorias descartadas por decisão (vinhetas do Rodório não entram na prancha)
EXCLUDE_CATEGORIES = {"fundo"}
MAX_ROWS_PER_SHEET = 9

BOX = 128          # caixa de exibição por painel
GAP = 10
ID_W = 210         # coluna de texto à esquerda

BG = (18, 16, 24, 255)
PANEL_BG = (30, 28, 40, 255)
TXT = (232, 226, 210, 255)
TXT_DIM = (150, 146, 160, 255)
GOLD = (222, 186, 110, 255)


def font(size):
    try:
        return ImageFont.load_default(size=size)
    except Exception:
        return ImageFont.load_default()


def fit_piece(im: Image.Image) -> Image.Image:
    """Encaixa na caixa: amplia pequenas com NEAREST (pixels nítidos), reduz grandes com LANCZOS."""
    w, h = im.size
    s = min(BOX / w, BOX / h)
    if s >= 1.0:
        s = min(2.0, s)
        return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.NEAREST)
    return im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)


def rebuild(p, stats, palette_colors):
    src_h, src_w, _ = p["rgba"].shape
    tw, th = P.compute_target_dimensions(src_w, src_h, p["category"], p["spanHint"], p["fullTile"])
    use_nearest = bool(stats["isNativePixelArt"] or min(tw / max(1, src_w), th / max(1, src_h)) >= 0.82)
    return P.resize_and_standardize_palette(
        p["rgba"], tw, th,
        use_nearest=use_nearest,
        palette_colors=palette_colors,
        preserve_soft_alpha=p["preserveSoftAlpha"],
    )


def pick_rows(pieces):
    """9 peças por sheet: 1ª de cada categoria + completa com as maiores (variety)."""
    seen = set()
    chosen = []  # índices
    for i, p in enumerate(pieces):
        if p["category"] in EXCLUDE_CATEGORIES or p["category"] in seen:
            continue
        seen.add(p["category"])
        chosen.append(i)
    rest = [i for i, p in enumerate(pieces) if i not in chosen and p["category"] not in EXCLUDE_CATEGORIES]
    rest.sort(key=lambda i: pieces[i]["rgba"].shape[0] * pieces[i]["rgba"].shape[1], reverse=True)
    for i in rest:
        if len(chosen) >= MAX_ROWS_PER_SHEET:
            break
        chosen.append(i)
    return [pieces[i] for i in chosen[:MAX_ROWS_PER_SHEET]]


def main():
    f_h1 = font(22)
    f_h2 = font(15)
    f_id = font(13)
    f_small = font(12)

    sections = []
    for key in SHEET_KEYS:
        spec = next(s for s in P.SHEET_SPECS if s["sheetKey"] == key)
        src = P.SRC_DIR / spec["file"]
        t0 = time.time()
        raw = Image.open(src)
        stats = P.measure_sheet_pixel_art_score(np.array(raw.convert("RGBA")))
        _, pieces = P.extract_pieces_for_sheet(spec, raw)
        t_extract = time.time() - t0
        rows = pick_rows(pieces)
        t0 = time.time()
        pairs = []
        for p in rows:
            im64 = rebuild(p, stats, 64)
            im256 = rebuild(p, stats, 256)
            pairs.append((p, fit_piece(im64), fit_piece(im256)))
        t_resize = time.time() - t0
        sections.append({
            "title": f"{spec['file']}  →  {spec['mapSlug']} ({spec['mapTitle']})",
            "rows": pairs,
            "t_extract": t_extract,
            "t_resize": t_resize,
            "n_pieces": len(pieces),
        })
        print(f"[{key}] peças: {len(pieces)} | extract {t_extract:.1f}s | resize 2x {t_resize:.1f}s")

    # ---- composição ----
    sec_h = 46 + MAX_ROWS_PER_SHEET * (BOX + GAP + 18) + 14
    W = 24 + ID_W + BOX * 2 + GAP * 3 + 24
    H = 56 + len(sections) * sec_h + 40
    board = Image.new("RGBA", (W, H), BG)
    d = ImageDraw.Draw(board)

    d.text((24, 18), "QA de Paleta — ANTES (64 cores)  ×  DEPOIS (256 cores)", font=f_h1, fill=GOLD)
    d.text((24, 44), "Mesmo pipeline (Lanczos premult + quantize MEDIANCUT, sem dither). Peças exibidas em NEAREST até 2×.", font=f_small, fill=TXT_DIM)

    y = 56
    for sec in sections:
        d.text((24, y + 8), sec["title"], font=f_h2, fill=TXT)
        d.text((24, y + 28), f"peças extraídas: {sec['n_pieces']} · extract {sec['t_extract']:.1f}s", font=f_small, fill=TXT_DIM)
        y += 46
        # cabeçalhos de coluna
        col_x = 24 + ID_W
        d.text((col_x + BOX // 2 - 52, y), "ANTES · 64 cores", font=f_id, fill=(214, 150, 140, 255))
        d.text((col_x + BOX + GAP + BOX // 2 - 56, y), "DEPOIS · 256 cores", font=f_id, fill=(140, 200, 150, 255))
        y += 20
        for p, im64, im256 in sec["rows"]:
            d.text((24, y + BOX // 2 - 14), f"{p['id'] if 'id' in p else p.get('pieceId','(peça)')}", font=f_id, fill=TXT)
            d.text((24, y + BOX // 2 + 4), f"cat: {p['category']} · {p['rgba'].shape[1]}×{p['rgba'].shape[0]}px", font=f_small, fill=TXT_DIM)
            for i, im in enumerate((im64, im256)):
                px = 24 + ID_W + i * (BOX + GAP)
                d.rectangle([px - 2, y - 2, px + BOX + 2, y + BOX + 2], fill=PANEL_BG)
                board.alpha_composite(im, (px + (BOX - im.width) // 2, y + (BOX - im.height) // 2))
            y += BOX + GAP + 18
        y += 14

    d.text((24, H - 26), "Decisão aplicada: pipeline padrão agora quantiza em 256 cores (scripts/preprocess_map_sheets.py). Rodar o preprocess completo para regenerar atlas/manifest.", font=f_small, fill=TXT_DIM)
    board.save(OUT_PATH, optimize=True)
    print("prancha salva:", OUT_PATH.relative_to(ROOT), f"({board.width}×{board.height})")


if __name__ == "__main__":
    main()
