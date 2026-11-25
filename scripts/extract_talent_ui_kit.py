#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Extrai e limpa com transparência alpha real todos os elementos do novo Kit Visual
da Árvore de Talentos (image-13.png / remake/referencias/ref_13_talent_ui_kit.png):
- cosmic_icons.png (grade 5x3 de 128x128 = 640x384 px, sem fundo azul-marinho)
- emblemas de cabeçalho de caminho (path_emblem_0..2.png)
- molduras circulares de nós com centro vazado e brilho preservado:
    node_locked.png, node_available.png, node_unlocked.png, node_glow.png, node_capstone.png
- conectores retos e ramificados (bloqueado em ferro / desbloqueado em luz dourada):
    conn_locked.png, conn_unlocked.png, conn_glow.png,
    conn_branch_locked.png, conn_branch_glow.png
- brasões de nível/rank (1★ a 5★):
    crest_tier_1.png .. crest_tier_5.png (e atualização de badge_rank_1, badge_rank_2, badge_capstone)
- textura escura rachada do Santuário + cantoneiras e frisos em meandro grego dourado:
    sanctuary_stone_bg.png, greek_corner.png, greek_border_h.png
"""

import os
import shutil
from collections import deque
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
UPLOAD_SRC = "/tmp/arena-coding-uploads/image-13.png"
REF_COPY = os.path.join(ROOT, "remake", "referencias", "ref_13_talent_ui_kit.png")
OUT_DIR = os.path.join(ROOT, "web-export", "assets", "ui", "talents")


def unmix_dark_navy_bg(rgb_arr: np.ndarray, bg_rgb=None, low_cut=14.0, full_cut=62.0) -> np.ndarray:
    """
    Remove o fundo azul-marinho escuro (#040c1b) preservando brilhos dourados,
    azuis e cósmicos sem halo escuro nem branco (color unmixing).
    """
    h, w = rgb_arr.shape[:2]
    rgb = rgb_arr[:, :, :3].astype(np.float32)
    if bg_rgb is None:
        corners = np.vstack([
            rgb[:5, :5].reshape(-1, 3),
            rgb[:5, -5:].reshape(-1, 3),
            rgb[-5:, :5].reshape(-1, 3),
            rgb[-5:, -5:].reshape(-1, 3),
        ])
        bg = np.median(corners, axis=0)
    else:
        bg = np.array(bg_rgb, dtype=np.float32)

    diff = rgb - bg[None, None, :]
    dist = np.sqrt((diff ** 2).sum(axis=2))
    max_ch = rgb.max(axis=2)

    # Alpha proporcional à distância cromática e luminância acima do fundo
    alpha = np.clip((dist - low_cut) / max(1.0, (full_cut - low_cut)), 0.0, 1.0)
    # Pixels claramente sólidos (ouro, prata, azul intenso, pedras iluminadas)
    solid = (max_ch > 72) | (dist > full_cut)
    alpha[solid] = 1.0

    # Remove ruído isolado < 8px
    fg_mask = alpha > 0.08
    lbl, n = ndimage.label(fg_mask)
    if n > 0:
        sizes = ndimage.sum(fg_mask, lbl, range(1, n + 1))
        tiny = np.zeros(n + 1, dtype=bool)
        for idx, sz in enumerate(sizes, start=1):
            if sz < 8:
                tiny[idx] = True
        alpha[tiny[lbl]] = 0.0

    # Descontaminação suave nas semitransparências (recupera cor pura do brilho)
    out_rgb = rgb.copy()
    semi = (alpha > 0.02) & (alpha < 0.99)
    a_safe = np.maximum(alpha[semi], 0.18)[:, None]
    unmixed = (rgb[semi] - (1.0 - a_safe) * bg[None, :]) / a_safe
    out_rgb[semi] = np.clip(unmixed, 0, 255)

    # Anel de sangria de 1px nos pixels alpha==0 vizinhos para interpolação limpa
    zero = alpha <= 0.01
    alpha[zero] = 0.0
    ring = ndimage.binary_dilation(~zero, iterations=2) & zero
    if ring.any() and (~zero).any():
        _, inds = ndimage.distance_transform_edt(zero, return_indices=True)
        out_rgb[ring] = out_rgb[inds[0][ring], inds[1][ring]]

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, :3] = np.clip(np.round(out_rgb), 0, 255).astype(np.uint8)
    rgba[:, :, 3] = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    return rgba


def hollow_medallion_center(rgba: np.ndarray, tol: float = 28.0) -> np.ndarray:
    """
    Vaza o disco escuro interno das molduras circulares para que o ícone do talento
    fique encaixado dentro do aro metálico/alado com acabamento perfeito.
    """
    out = rgba.copy()
    h, w = out.shape[:2]
    cy, cx = h // 2, w // 2
    center_patch = out[cy - 6:cy + 7, cx - 6:cx + 7, :3].astype(np.float32)
    c_med = np.median(center_patch.reshape(-1, 3), axis=0)

    rgb = out[:, :, :3].astype(np.float32)
    dist = np.sqrt(((rgb - c_med[None, None, :]) ** 2).sum(axis=2))
    max_r = min(h, w) * 0.34

    yy, xx = np.mgrid[0:h, 0:w]
    rad = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)

    can_walk = (dist <= tol) & (rad <= max_r)
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for sy in range(cy - 3, cy + 4):
        for sx in range(cx - 3, cx + 4):
            if 0 <= sy < h and 0 <= sx < w and not visited[sy, sx]:
                visited[sy, sx] = True
                q.append((sy, sx))

    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and can_walk[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    # Suaviza 1.5px na borda interna do aro
    hole_float = visited.astype(np.float32)
    rim = ndimage.binary_dilation(visited, iterations=1) & (~visited)
    out[:, :, 3] = np.where(visited, 0, out[:, :, 3])
    out[:, :, 3] = np.where(rim, (out[:, :, 3].astype(np.float32) * 0.55).astype(np.uint8), out[:, :, 3])
    return out


def crop_alpha_centered_square(rgba: np.ndarray, target_size: int = 128, pad_ratio: float = 0.04) -> Image.Image:
    ys, xs = np.where(rgba[:, :, 3] > 14)
    if len(xs) == 0:
        return Image.fromarray(np.zeros((target_size, target_size, 4), dtype=np.uint8))
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    cropped = rgba[y0:y1, x0:x1]
    ch, cw = cropped.shape[:2]
    side = int(np.ceil(max(ch, cw) * (1.0 + pad_ratio * 2)))
    canvas = np.zeros((side, side, 4), dtype=np.uint8)
    oy = (side - ch) // 2
    ox = (side - cw) // 2
    canvas[oy:oy + ch, ox:ox + cw] = cropped
    return Image.fromarray(canvas).resize((target_size, target_size), Image.Resampling.LANCZOS)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(REF_COPY), exist_ok=True)
    src_path = UPLOAD_SRC if os.path.exists(UPLOAD_SRC) else REF_COPY
    if os.path.exists(UPLOAD_SRC):
        shutil.copy2(UPLOAD_SRC, REF_COPY)

    src = np.array(Image.open(src_path).convert("RGBA"))

    # 1. Painel Superior: 5x3 Ícones Cósmicos Universais -> cosmic_icons.png (640x384, células 128x128)
    top_xs = [(75, 395), (403, 720), (727, 1065), (1072, 1420), (1428, 1791)]
    top_ys = [(26, 238), (246, 473), (481, 684)]
    sheet_canvas = Image.new("RGBA", (5 * 128, 3 * 128), (0, 0, 0, 0))

    for r, (y0, y1) in enumerate(top_ys):
        for c, (x0, x1) in enumerate(top_xs):
            cell_rgba = unmix_dark_navy_bg(src[y0:y1, x0:x1], low_cut=15.0, full_cut=58.0)
            tile = crop_alpha_centered_square(cell_rgba, target_size=128, pad_ratio=0.05)
            sheet_canvas.paste(tile, (c * 128, r * 128))
            # Exporta emblemas temáticos para os 3 caminhos e HUD
            if (c, r) == (0, 0):
                tile.resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(OUT_DIR, "emblem_star.png"), optimize=True)
            elif (c, r) == (2, 0):
                tile.resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(OUT_DIR, "emblem_wings.png"), optimize=True)
            elif (c, r) == (4, 0):
                tile.resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(OUT_DIR, "emblem_sun.png"), optimize=True)
            elif (c, r) == (1, 0):
                tile.resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(OUT_DIR, "emblem_constellation.png"), optimize=True)

    sheet_canvas.save(os.path.join(OUT_DIR, "cosmic_icons.png"), optimize=True)

    # 2. Painel Inferior (8x2): Molduras, Conectores, Brasões, Ardósia e Meandro Grego
    bot_xs = [(38, 254), (266, 487), (499, 713), (724, 947), (959, 1182), (1193, 1405), (1417, 1627), (1639, 1849)]
    bot_ys = [(735, 964), (977, 1194)]

    # 2a. 4 Molduras circulares (Row 0, Cols 0..3)
    frame_specs = [
        (0, "node_locked.png", 128, 26.0),
        (1, "node_available.png", 128, 34.0),
        (2, "node_unlocked.png", 128, 26.0),
        (3, "node_capstone.png", 144, 26.0),
    ]
    for col_idx, fname, sz, htol in frame_specs:
        x0, x1 = bot_xs[col_idx]
        y0, y1 = bot_ys[0]
        rgba = unmix_dark_navy_bg(src[y0:y1, x0:x1], low_cut=14.0, full_cut=54.0)
        rgba = hollow_medallion_center(rgba, tol=htol)
        im_out = crop_alpha_centered_square(rgba, target_size=sz, pad_ratio=0.02)
        im_out.save(os.path.join(OUT_DIR, fname), optimize=True)
        if fname == "node_available.png":
            # node_glow: aro dourado + aura cósmica intensa para nós prontos para alocar/com pontos
            im_out.save(os.path.join(OUT_DIR, "node_glow.png"), optimize=True)

    # 2b. Conectores verticais e ramificados (Row 0, Cols 4..7)
    # Col 4 = cruz de ferro bloqueada | Col 5 = cruz dourada brilhante
    for col_idx, v_name, cross_name in [
        (4, "conn_locked.png", "conn_cross_locked.png"),
        (5, "conn_unlocked.png", "conn_cross_glow.png"),
    ]:
        x0, x1 = bot_xs[col_idx]
        y0, y1 = bot_ys[0]
        rgba = unmix_dark_navy_bg(src[y0:y1, x0:x1], low_cut=14.0, full_cut=52.0)
        crop_alpha_centered_square(rgba, target_size=128, pad_ratio=0.02).save(
            os.path.join(OUT_DIR, cross_name), optimize=True
        )
        # Extrai a haste vertical limpa da metade superior da cruz (sem os braços horizontais)
        ch, cw = rgba.shape[:2]
        cx = cw // 2
        v_strip = rgba[10:ch // 2 - 14, cx - 22:cx + 22]
        # Espelha verticalmente para formar um conector simétrico ponta-a-ponta de 44x96
        v_sym = np.vstack([v_strip, v_strip[::-1]])
        v_im = Image.fromarray(v_sym).resize((36, 96), Image.Resampling.LANCZOS)
        v_im.save(os.path.join(OUT_DIR, v_name), optimize=True)
        if v_name == "conn_unlocked.png":
            v_im.save(os.path.join(OUT_DIR, "conn_glow.png"), optimize=True)

    # Col 6 & 7 = conectores em degrau/ramificação
    for col_idx, b_name in [(6, "conn_branch_locked.png"), (7, "conn_branch_glow.png")]:
        x0, x1 = bot_xs[col_idx]
        y0, y1 = bot_ys[0]
        rgba = unmix_dark_navy_bg(src[y0:y1, x0:x1], low_cut=14.0, full_cut=52.0)
        crop_alpha_centered_square(rgba, target_size=112, pad_ratio=0.03).save(
            os.path.join(OUT_DIR, b_name), optimize=True
        )

    # 2c. 5 Brasões de Tier/Rank (Row 1, Cols 0, 1, 2, 3 e 6)
    crest_specs = [
        (0, "crest_tier_1.png", "badge_rank_1.png"),
        (1, "crest_tier_2.png", "badge_rank_2.png"),
        (2, "crest_tier_3.png", None),
        (3, "crest_tier_4.png", None),
        (6, "crest_tier_5.png", "badge_capstone.png"),
    ]
    for col_idx, cname, compat_name in crest_specs:
        x0, x1 = bot_xs[col_idx]
        y0, y1 = bot_ys[1]
        rgba = unmix_dark_navy_bg(src[y0:y1, x0:x1], low_cut=15.0, full_cut=55.0)
        im_out = crop_alpha_centered_square(rgba, target_size=96, pad_ratio=0.03)
        im_out.save(os.path.join(OUT_DIR, cname), optimize=True)
        if compat_name:
            im_out.save(os.path.join(OUT_DIR, compat_name), optimize=True)

    # 2d. Ardósia rachada escura do Santuário + Meandro Grego (Row 1, Cols 4, 5, 7)
    # Col 4: textura de pedra escura com frisos sutis -> sanctuary_stone_bg.png
    sx0, sx1 = bot_xs[4]
    sy0, sy1 = bot_ys[1]
    slate_crop = src[sy0 + 4:sy1 - 4, sx0 + 4:sx1 - 4, :3]
    Image.fromarray(slate_crop).resize((224, 224), Image.Resampling.LANCZOS).save(
        os.path.join(OUT_DIR, "sanctuary_stone_bg.png"), optimize=True
    )

    # Col 5: cantoneira grega dourada -> greek_corner.png
    cx0, cx1 = bot_xs[5]
    cy0, cy1 = bot_ys[1]
    corner_rgba = unmix_dark_navy_bg(src[cy0 + 6:cy1 - 6, cx0 + 18:cx1 - 4], low_cut=14.0, full_cut=48.0)
    ys, xs = np.where(corner_rgba[:, :, 3] > 20)
    corner_tight = corner_rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    Image.fromarray(corner_tight).resize((96, 96), Image.Resampling.LANCZOS).save(
        os.path.join(OUT_DIR, "greek_corner.png"), optimize=True
    )

    # Col 7: barra superior de meandro grego dourado -> greek_border_h.png
    bx0, bx1 = bot_xs[7]
    by0, by1 = bot_ys[1]
    edge_cell = src[by0 + 6:by0 + 96, bx0 + 4:bx1 - 4]
    edge_rgba = unmix_dark_navy_bg(edge_cell, low_cut=14.0, full_cut=48.0)
    ys, xs = np.where(edge_rgba[:, :, 3] > 25)
    edge_tight = edge_rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    Image.fromarray(edge_tight).resize((192, 40), Image.Resampling.LANCZOS).save(
        os.path.join(OUT_DIR, "greek_border_h.png"), optimize=True
    )

    # Gera prancha visual de QA em /tmp/qa_talent_ui.png para inspeção
    qa = Image.new("RGBA", (920, 420), (11, 21, 52, 255))
    preview_items = [
        ("node_locked.png", 20, 20),
        ("node_available.png", 165, 20),
        ("node_unlocked.png", 310, 20),
        ("node_capstone.png", 455, 12),
        ("conn_locked.png", 625, 35),
        ("conn_unlocked.png", 685, 35),
        ("greek_corner.png", 760, 30),
        ("crest_tier_1.png", 20, 185),
        ("crest_tier_2.png", 130, 185),
        ("crest_tier_3.png", 240, 185),
        ("crest_tier_4.png", 350, 185),
        ("crest_tier_5.png", 460, 185),
        ("emblem_star.png", 590, 200),
        ("emblem_wings.png", 670, 200),
        ("emblem_sun.png", 750, 200),
        ("greek_border_h.png", 590, 290),
    ]
    for fn, px, py in preview_items:
        im = Image.open(os.path.join(OUT_DIR, fn)).convert("RGBA")
        qa.alpha_composite(im, (px, py))
    # Teste de ícone encaixado DENTRO da moldura!
    peg_icons = Image.open(os.path.join(OUT_DIR, "pegasus_icons.png")).convert("RGBA")
    ic0 = peg_icons.crop((0, 0, 128, 128)).resize((82, 82), Image.Resampling.LANCZOS)
    ic4 = peg_icons.crop((4 * 128, 0, 5 * 128, 128)).resize((84, 84), Image.Resampling.LANCZOS)
    fr_av = Image.open(os.path.join(OUT_DIR, "node_available.png")).convert("RGBA")
    fr_cap = Image.open(os.path.join(OUT_DIR, "node_capstone.png")).convert("RGBA")
    qa.alpha_composite(ic0, (43, 303))
    qa.alpha_composite(fr_av, (20, 280))
    qa.alpha_composite(ic4, (200, 300))
    qa.alpha_composite(fr_cap, (170, 270))
    qa.save("/tmp/qa_talent_ui.png")
    print("Kit Visual da Árvore de Talentos extraído com sucesso!")


if __name__ == "__main__":
    main()
