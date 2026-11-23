#!/usr/bin/env python3
"""Extrai e empacota armor_sets_sheet.png (7x5 @ 64x64) e craft_materials_sheet.png (6x5 @ 64x64)
a partir de uploads/image-45.png e uploads/image-46.png com flood-fill transparente limpo."""
import os
from collections import deque
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_ARMOR = os.path.join(ROOT, "web-export/assets/sprites/armor_sets_sheet.png")
OUT_MATS = os.path.join(ROOT, "web-export/assets/sprites/craft_materials_sheet.png")


def flood_remove_black_bg(cell_rgba, lum_thresh=24):
    arr = np.array(cell_rgba, dtype=np.uint8)
    h, w, _ = arr.shape
    lum = arr[:, :, :3].max(axis=2)
    visited = np.zeros((h, w), dtype=bool)
    q = deque()

    for x in range(w):
        if lum[0, x] <= lum_thresh:
            visited[0, x] = True
            q.append((0, x))
        if lum[h - 1, x] <= lum_thresh:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if lum[y, 0] <= lum_thresh and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if lum[y, w - 1] <= lum_thresh and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        y, x = q.popleft()
        arr[y, x, 3] = 0
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and lum[ny, nx] <= lum_thresh:
                visited[ny, nx] = True
                q.append((ny, nx))

    # Suaviza fringe de 1px adjacente ao transparente se for quase preto
    alpha = arr[:, :, 3]
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if alpha[y, x] > 0 and lum[y, x] <= 28:
                if (alpha[y - 1, x] == 0 or alpha[y + 1, x] == 0 or
                        alpha[y, x - 1] == 0 or alpha[y, x + 1] == 0):
                    arr[y, x, 3] = 90
    return Image.fromarray(arr, "RGBA")


def find_grid_slices(im, cols, rows):
    """Encontra os cortes por vale de luminosidade ao longo de X e Y perto das divisões esperadas."""
    arr = np.array(im.convert("RGB"))
    h, w, _ = arr.shape
    lum = arr.max(axis=2)
    col_energy = (lum > 22).sum(axis=0)
    row_energy = (lum > 22).sum(axis=1)

    xs = [0]
    for c in range(1, cols):
        approx = int(round(w * c / cols))
        lo = max(1, approx - 45)
        hi = min(w - 1, approx + 45)
        cut = lo + int(np.argmin(col_energy[lo:hi]))
        xs.append(cut)
    xs.append(w)

    ys = [0]
    for r in range(1, rows):
        approx = int(round(h * r / rows))
        lo = max(1, approx - 38)
        hi = min(h - 1, approx + 38)
        cut = lo + int(np.argmin(row_energy[lo:hi]))
        ys.append(cut)
    ys.append(h)

    return xs, ys


def find_row_x_cuts(lum_row_band, cols):
    w = lum_row_band.shape[1]
    col_energy = (lum_row_band > 22).sum(axis=0)
    xs = [0]
    for c in range(1, cols):
        approx = int(round(w * c / cols))
        lo = max(1, approx - 60)
        hi = min(w - 1, approx + 60)
        cut = lo + int(np.argmin(col_energy[lo:hi]))
        xs.append(cut)
    xs.append(w)
    return xs


def extract_sheet(src_path, out_path, cols, rows, cell_px=64, pad=3):
    src = Image.open(src_path).convert("RGBA")
    arr_rgb = np.array(src.convert("RGB"))
    lum = arr_rgb.max(axis=2)
    h, w = lum.shape
    row_energy = (lum > 22).sum(axis=1)
    ys = [0]
    for r in range(1, rows):
        approx = int(round(h * r / rows))
        lo = max(1, approx - 38)
        hi = min(h - 1, approx + 38)
        ys.append(lo + int(np.argmin(row_energy[lo:hi])))
    ys.append(h)

    out = Image.new("RGBA", (cols * cell_px, rows * cell_px), (0, 0, 0, 0))
    target = cell_px - pad * 2
    for r in range(rows):
        xs = find_row_x_cuts(lum[ys[r]:ys[r + 1], :], cols)
        for c in range(cols):
            cell = src.crop((xs[c], ys[r], xs[c + 1], ys[r + 1]))
            clean = flood_remove_black_bg(cell, lum_thresh=24)
            bbox = clean.getbbox()
            if not bbox:
                continue
            cropped = clean.crop(bbox)
            cw, ch = cropped.size
            scale = min(target / max(1, cw), target / max(1, ch))
            nw = max(1, int(round(cw * scale)))
            nh = max(1, int(round(ch * scale)))
            resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
            ox = c * cell_px + (cell_px - nw) // 2
            oy = r * cell_px + (cell_px - nh) // 2
            out.paste(resized, (ox, oy), resized)

    out.save(out_path, "PNG")
    print(f"Saved {out_path} ({out.size[0]}x{out.size[1]}), cols={cols}, rows={rows}")


if __name__ == "__main__":
    extract_sheet(os.path.join(ROOT, "uploads/image-45.png"), OUT_ARMOR, cols=7, rows=5, cell_px=64, pad=2)
    extract_sheet(os.path.join(ROOT, "uploads/image-46.png"), OUT_MATS, cols=6, rows=5, cell_px=64, pad=3)
