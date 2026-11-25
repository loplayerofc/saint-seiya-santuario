#!/usr/bin/env python3
"""
Pipeline completo de pré-processamento das 16 sheets novas de mapas (Saint Seiya: Santuário).
Executa antes da montagem dos novos mapas compactos:
  1. Remoção de fundo embutido (xadrez claro, xadrez escuro, magenta, preto, vinheta cinza)
     + remoção de furos internos de xadrez + descontaminação de bordas (zero halos) + cura de linhas de grade.
  2. Detecção e recorte por bounding box do alpha, nomeação <mapa>_<categoria>_<numero>,
     cálculo de âncora no pé da peça e footprint de colisão para estruturas/objetos sólidos.
  3. Medição de resolução/granularidade e perspectiva por sheet, redução para escala-alvo do tile (64px)
     com Lanczos em alpha pré-multiplicado + padronização de paleta por bioma (ou Nearest Neighbor para pixel art nativa).
  4. Deduplicação intra-sheet e entre sheets (com registro completo das duplicatas removidas).
  5. Empacotamento em atlas PNG por mapa + manifesto JSON unificado + geração do ASSET_REPORT.md.
"""

from __future__ import annotations
import json
import math
import os
import shutil
from collections import defaultdict, deque
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT / "remake" / "fontes" / "mapas"
REF_OUT_DIR = ROOT / "remake" / "referencias"
CLEAN_SHEETS_DIR = ROOT / "remake" / "preprocessado" / "sheets_limpas"
PIECES_OUT_DIR = ROOT / "remake" / "preprocessado" / "pecas"
QA_OUT_DIR = ROOT / "remake" / "preprocessado" / "qa_sheets"
ATLAS_OUT_DIR = ROOT / "web-export" / "assets" / "remake" / "atlases"
MANIFEST_JSON_PATH = ROOT / "web-export" / "data" / "maps" / "preprocessed_atlas.json"
REPORT_MD_PATH = ROOT / "ASSET_REPORT.md"

TILE_SIZE = 64


# ============================================================================
# 1. UTILITÁRIOS DE IMAGEM, CURA DE GRADE E REMOÇÃO DE FUNDO SEM HALOS
# ============================================================================

def heal_grid_lines(rgba: np.ndarray, h_lines: List[int], v_lines: List[int], half_w: int = 2) -> np.ndarray:
    """Substitui linhas de grade internas (2-4px) interpolando pixels vizinhos limpos."""
    out = rgba.copy()
    h, w, _ = out.shape
    for y in h_lines:
        if y <= half_w + 1 or y >= h - half_w - 2:
            continue
        y_top = max(0, y - half_w - 1)
        y_bot = min(h - 1, y + half_w + 1)
        for yy in range(max(0, y - half_w), min(h, y + half_w + 1)):
            t = (yy - y_top) / max(1, (y_bot - y_top))
            out[yy] = np.round((1.0 - t) * out[y_top] + t * out[y_bot]).astype(np.uint8)
    for x in v_lines:
        if x <= half_w + 1 or x >= w - half_w - 2:
            continue
        x_left = max(0, x - half_w - 1)
        x_right = min(w - 1, x + half_w + 1)
        for xx in range(max(0, x - half_w), min(w, x + half_w + 1)):
            t = (xx - x_left) / max(1, (x_right - x_left))
            out[:, xx] = np.round((1.0 - t) * out[:, x_left] + t * out[:, x_right]).astype(np.uint8)
    return out


def decontaminate_edges(rgba: np.ndarray, bg_rgb: Tuple[float, float, float], passes: int = 2) -> np.ndarray:
    """
    Elimina halos claros/magenta/escuros na borda do recorte:
    - propaga a cor dos pixels internos opacos (alpha >= 235 e longe da borda) para a franja externa
      usando Transformada de Distância Euclidiana (EDT), e suaviza o alpha de pixels misturados com o fundo.
    """
    out = rgba.copy()
    alpha = out[:, :, 3].astype(np.float32)
    if (alpha > 10).sum() < 16:
        return out

    fg_solid = alpha >= 230
    eroded = ndimage.binary_erosion(fg_solid, iterations=passes)
    if eroded.sum() < 8:
        eroded = fg_solid
    if eroded.sum() == 0:
        return out

    # Índices do pixel interno confiável mais próximo para cada coordenada
    _, indices = ndimage.distance_transform_edt(~eroded, return_indices=True)
    nearest_rgb = out[:, :, :3][indices[0], indices[1]].astype(np.float32)
    cur_rgb = out[:, :, :3].astype(np.float32)
    bg = np.array(bg_rgb, dtype=np.float32).reshape((1, 1, 3))

    # Faixa de borda (1..2px adjacentes ao transparente)
    trans = alpha <= 8
    dilated_trans = ndimage.binary_dilation(trans, iterations=passes)
    edge_band = dilated_trans & (alpha > 0) & (~eroded)

    if edge_band.any():
        dist_to_bg = np.linalg.norm(cur_rgb - bg, axis=2)
        fg_dist_to_bg = np.maximum(18.0, np.linalg.norm(nearest_rgb - bg, axis=2))
        ratio = np.clip(dist_to_bg / fg_dist_to_bg, 0.0, 1.0)

        # Se o pixel da borda está muito mais próximo da cor do fundo do que o interior do objeto,
        # reduz seu alpha proporcionalmente e puxa o RGB para a cor limpa interna!
        new_alpha = alpha.copy()
        blend_mask = edge_band & (ratio < 0.82)
        new_alpha[blend_mask] = np.clip(alpha[blend_mask] * (ratio[blend_mask] ** 1.15), 0.0, 255.0)

        # Descontaminação de cor na borda
        w_inward = np.clip(1.0 - ratio, 0.35, 0.92)[:, :, None]
        replaced_rgb = np.clip(w_inward * nearest_rgb + (1.0 - w_inward) * cur_rgb, 0.0, 255.0)
        out_rgb = cur_rgb.copy()
        out_rgb[edge_band] = replaced_rgb[edge_band]

        # Zera poeira quase invisível
        new_alpha[new_alpha < 18] = 0
        out[:, :, :3] = np.round(out_rgb).astype(np.uint8)
        out[:, :, 3] = np.round(new_alpha).astype(np.uint8)

    # Preenche RGB apenas em um anel de 2px transparentes ao redor do objeto (evita sangramento no resize
    # e mantém o resto 100% (0,0,0,0) para compressão PNG 10x menor!)
    zero_mask = out[:, :, 3] == 0
    if zero_mask.any() and (~zero_mask).any():
        bleed_ring = zero_mask & ndimage.binary_dilation(~zero_mask, iterations=2)
        out[:, :, :3][zero_mask & (~bleed_ring)] = 0
        if bleed_ring.any():
            _, idx2 = ndimage.distance_transform_edt(zero_mask, return_indices=True)
            out[:, :, :3][bleed_ring] = out[:, :, :3][idx2[0][bleed_ring], idx2[1][bleed_ring]]

    return out


def is_checkerboard_component(rgb: np.ndarray, comp_mask: np.ndarray, light: bool = True) -> bool:
    """
    Detecta se uma ilha acromática fechada no interior da peça é xadrez de transparência falsa
    (ex.: vão de arco, grade de portão, vão embaixo de banco, bandeirinhas de Jamir, ponte suspensa)
    vs mármore branco / neve / nuvem.
    """
    area = int(comp_mask.sum())
    if area < 10:
        return False
    vals = rgb[comp_mask].astype(np.float32)
    r_m, g_m, b_m = vals[:, 0].mean(), vals[:, 1].mean(), vals[:, 2].mean()
    luma = vals.mean(axis=1)
    sat = vals.max(axis=1) - vals.min(axis=1)

    if light:
        # Protege neve azulada (b_m - r_m >= 5.5) e mármore/nuvem creme-rosada (r_m - b_m >= 5.5)
        if abs(r_m - b_m) >= 5.5 or sat.mean() > 9.5:
            return False
        if luma.mean() < 172:
            return False
        q15, q85 = np.percentile(luma, [15, 85])
        bimodal_gap = q85 - q15
        if bimodal_gap >= 10.0:
            return True
        if area <= 750 and sat.mean() < 4.5 and luma.mean() >= 190:
            return True
        return False
    else:
        # Xadrez escuro (Rozan: ~58 e ~96)
        if luma.mean() > 114 or luma.mean() < 38 or sat.mean() > 8.5:
            return False
        q15, q85 = np.percentile(luma, [15, 85])
        return (q85 - q15) >= 14.0 or (area <= 500 and sat.mean() < 5.0)


def remove_bg_light_checker(
    cell_rgba: np.ndarray,
    full_bleed: bool = False,
    unmix_translucent: str = "",
    extra_sky_cut: bool = False,
    interior_holes: bool = True,
) -> np.ndarray:
    """Remove fundo xadrez claro/branco/cinza + furos internos de xadrez + descontamina halos."""
    out = cell_rgba.copy()
    if full_bleed:
        out[:, :, 3] = 255
        return out

    rgb = out[:, :, :3].astype(np.int32)
    h, w, _ = rgb.shape
    hi = rgb.max(axis=2)
    lo = rgb.min(axis=2)
    sat = hi - lo

    if unmix_translucent == "ghost_blue":
        # Fantasmas translúcidos azuis (Hades linha 5) sobre xadrez claro: recupera alpha suave!
        b_Dom = np.clip(rgb[:, :, 2] - rgb[:, :, 0], 0, 255).astype(np.float32)
        dark_pull = np.clip(200.0 - rgb.mean(axis=2), 0.0, 200.0)
        strength = np.maximum(b_Dom * 3.6, sat.astype(np.float32) * 2.8 + dark_pull * 0.65)
        # Suprime xadrez neutro (sat <= 12 e claro)
        is_bg = (sat <= 13) & (lo >= 135)
        strength[is_bg] = 0.0
        alpha = np.clip((strength - 18.0) * 1.65, 0.0, 255.0)
        # Desmistura RGB puxando do branco/cinza (~228) para azul espectral limpo
        a_norm = np.maximum(alpha / 255.0, 0.12)[:, :, None]
        clean_rgb = np.clip((rgb.astype(np.float32) - (1.0 - a_norm) * 226.0) / a_norm, 0.0, 255.0)
        out[:, :, :3] = np.round(clean_rgb).astype(np.uint8)
        out[:, :, 3] = np.round(alpha).astype(np.uint8)
        return decontaminate_edges(out, (226.0, 226.0, 228.0), passes=1)

    if unmix_translucent == "celestial_gold":
        # Efeitos dourados/rosados translúcidos (Elísios linha 6: asas, halos, brilhos, penas)
        warm = np.maximum(rgb[:, :, 0] - rgb[:, :, 2], sat).astype(np.float32)
        bright_gold = ((rgb[:, :, 0] > 225) & (rgb[:, :, 1] > 195) & (sat > 16)).astype(np.float32) * 95.0
        strength = warm * 3.4 + bright_gold
        is_bg = (sat <= 12) & (hi < 252) & (lo >= 145)
        strength[is_bg] = 0.0
        alpha = np.clip((strength - 20.0) * 1.6, 0.0, 255.0)
        a_norm = np.maximum(alpha / 255.0, 0.15)[:, :, None]
        clean_rgb = np.clip((rgb.astype(np.float32) - (1.0 - a_norm) * 206.0) / a_norm, 0.0, 255.0)
        out[:, :, :3] = np.round(clean_rgb).astype(np.uint8)
        out[:, :, 3] = np.round(alpha).astype(np.uint8)
        return decontaminate_edges(out, (210.0, 210.0, 212.0), passes=1)

    # Candidatos acromáticos estritamente neutros de fundo (xadrez cinza/branco, protege mármore creme de Elísios!)
    rb_diff = np.abs(rgb[:, :, 0] - rgb[:, :, 2])
    candidate = (sat <= 15) & (rb_diff <= 13) & (lo >= 140)
    if extra_sky_cut:
        # Sagitário em templos_zodiaco tem pequenos triângulos de céu/montanha azul colados na borda externa
        sky = (rgb[:, :, 2] > rgb[:, :, 0] + 18) & (rgb[:, :, 2] > 118)
        candidate = candidate | sky

    # Flood-fill conectado às 4 bordas da célula
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, 1, h - 2, h - 1):
            if 0 <= y < h and candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, 1, w - 2, w - 1):
            if 0 <= x < w and candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))

    while q:
        y, x = q.popleft()
        for yy in (y - 1, y, y + 1):
            for xx in (x - 1, x, x + 1):
                if 0 <= yy < h and 0 <= xx < w and not visited[yy, xx] and candidate[yy, xx]:
                    visited[yy, xx] = True
                    q.append((yy, xx))

    # Detecta furos internos de xadrez (arcos, grades, bancos, pontes, ossos)
    if interior_holes:
        Strict_cand = (sat <= 13) & (rb_diff <= 12) & (lo >= 148) & (~visited)
        labeled, n_comp = ndimage.label(Strict_cand)
        if n_comp > 0:
            for cid in range(1, n_comp + 1):
                cmask = labeled == cid
                if is_checkerboard_component(rgb, cmask, light=True):
                    visited |= cmask

    # Remove poeira isolada de borda/xadrez (componentes desconectados minúsculos <= 18 px)
    fg_mask = ~visited
    fg_lbl, fg_n = ndimage.label(fg_mask)
    if fg_n > 1:
        sizes = ndimage.sum(fg_mask, fg_lbl, range(1, fg_n + 1))
        max_sz = max(sizes) if len(sizes) else 0
        for cid, sz in enumerate(sizes, start=1):
            if sz <= 18 and sz < max_sz * 0.05:
                visited |= (fg_lbl == cid)

    out[:, :, 3] = np.where(visited, 0, 255).astype(np.uint8)
    return decontaminate_edges(out, (224.0, 224.0, 226.0), passes=2)


def remove_bg_dark_checker(cell_rgba: np.ndarray) -> np.ndarray:
    """Remove o xadrez cinza-escuro de Rozan (~58 e ~96 + transições 36..112) sem apagar contornos nem folhagens."""
    out = cell_rgba.copy()
    rgb = out[:, :, :3].astype(np.int32)
    h, w, _ = rgb.shape
    hi = rgb.max(axis=2)
    lo = rgb.min(axis=2)
    sat = hi - lo
    candidate = (sat <= 13) & (hi >= 36) & (hi <= 112)

    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, 1, 2, h - 3, h - 2, h - 1):
            if 0 <= y < h and candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, 1, 2, w - 3, w - 2, w - 1):
            if 0 <= x < w and candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy in (y - 1, y, y + 1):
            for xx in (x - 1, x, x + 1):
                if 0 <= yy < h and 0 <= xx < w and not visited[yy, xx] and candidate[yy, xx]:
                    visited[yy, xx] = True
                    q.append((yy, xx))

    # Furos internos de xadrez escuro + limpeza de fiapos cinza-escuros residuais da malha de xadrez
    rem = (sat <= 14) & (hi >= 34) & (hi <= 114) & (~visited)
    labeled, n_comp = ndimage.label(rem)
    for cid in range(1, n_comp + 1):
        cmask = labeled == cid
        if is_checkerboard_component(rgb, cmask, light=False):
            visited |= cmask

    # Remove fiapos finos acromáticos residuais da transição entre casas do xadrez escuro
    fg_mask = ~visited
    gray_fringe = fg_mask & (sat <= 16) & (hi >= 32) & (hi <= 116) & ndimage.binary_dilation(visited, iterations=2)
    visited |= gray_fringe
    fg_mask = ~visited
    fg_lbl, fg_n = ndimage.label(fg_mask)
    if fg_n > 1:
        sizes = ndimage.sum(fg_mask, fg_lbl, range(1, fg_n + 1))
        max_sz = max(sizes) if len(sizes) else 0
        for cid, sz in enumerate(sizes, start=1):
            if sz <= 28 and sz < max_sz * 0.06:
                visited |= (fg_lbl == cid)

    out[:, :, 3] = np.where(visited, 0, 255).astype(np.uint8)
    return decontaminate_edges(out, (76.0, 76.0, 78.0), passes=2)


def remove_bg_magenta(cell_rgba: np.ndarray) -> np.ndarray:
    """Remove fundo magenta sólido (#e52b90) preservando cristais roxos de ametista e corais rosados."""
    out = cell_rgba.copy()
    rgb = out[:, :, :3].astype(np.float32)
    # Cor exata do fundo de objetos_mistos.webp: RGB(229, 42, 144)
    dist = np.sqrt((rgb[:, :, 0] - 229.0) ** 2 + (rgb[:, :, 1] - 42.0) ** 2 + (rgb[:, :, 2] - 144.0) ** 2)
    mask = dist < 46.0
    out[:, :, 3] = np.where(mask, 0, 255).astype(np.uint8)
    out = decontaminate_edges(out, (229.0, 42.0, 144.0), passes=2)

    # Supressão suave de spill magenta apenas no anel externo de 1px
    fg = out[:, :, 3] > 0
    edge = fg & ndimage.binary_dilation(out[:, :, 3] == 0, iterations=1)
    if edge.any():
        dist_edge = dist < 78.0
        pink_fringe = edge & dist_edge
        if pink_fringe.any():
            out[:, :, 3][pink_fringe] = (out[:, :, 3][pink_fringe].astype(np.int32) // 2).astype(np.uint8)
    return out


def remove_bg_santuario_rgba(cell_rgba: np.ndarray, full_bleed: bool = False) -> np.ndarray:
    """Limpa células de santuario_arquitetura (RGBA com fundo preto em algumas células como Atena)."""
    out = cell_rgba.copy()
    if full_bleed:
        out[:, :, 3] = 255
        return out
    rgb = out[:, :, :3].astype(np.int32)
    a = out[:, :, 3].astype(np.int32)
    hi = rgb.max(axis=2)
    h, w = hi.shape

    # Flood-fill de fundo preto puro ou transparente a partir das bordas
    bg_cand = (a < 32) | (hi < 18)
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy in (y - 1, y, y + 1):
            for xx in (x - 1, x, x + 1):
                if 0 <= yy < h and 0 <= xx < w and not visited[yy, xx] and bg_cand[yy, xx]:
                    visited[yy, xx] = True
                    q.append((yy, xx))

    new_a = np.where(visited, 0, a)
    # Suaviza halo escuro de brilho dourado sobre preto (ex.: estátua de Atena)
    dark_halo = (~visited) & (new_a > 0) & (hi < 42) & ndimage.binary_dilation(visited, iterations=3)
    new_a[dark_halo] = (hi[dark_halo] * 5).clip(0, 220)
    new_a[new_a < 20] = 0
    out[:, :, 3] = new_a.astype(np.uint8)
    return decontaminate_edges(out, (0.0, 0.0, 0.0), passes=2)


def remove_bg_vila_vignette(cell_rgba: np.ndarray, is_vignette_scene: bool = False) -> np.ndarray:
    """Remove a vinheta cinza-carvão semitransparente de vila_grega.webp sem comer paredes brancas ou sombras."""
    out = cell_rgba.copy()
    if is_vignette_scene:
        out[:, :, 3] = 255
        return out
    rgb = out[:, :, :3].astype(np.int32)
    a = out[:, :, 3].astype(np.int32)
    hi = rgb.max(axis=2)
    lo = rgb.min(axis=2)
    sat = hi - lo
    h, w = hi.shape

    # Fundo cinza neutro escuro da vinheta (conectado às bordas ou em vãos internos de varais/placas)
    bg_cand = ((a < 238) & (sat <= 13) & (hi <= 145)) | (a < 155)
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, 1, h - 2, h - 1):
            if 0 <= y < h and bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, 1, w - 2, w - 1):
            if 0 <= x < w and bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy in (y - 1, y, y + 1):
            for xx in (x - 1, x, x + 1):
                if 0 <= yy < h and 0 <= xx < w and not visited[yy, xx] and bg_cand[yy, xx]:
                    visited[yy, xx] = True
                    q.append((yy, xx))

    rem = (a < 215) & (sat <= 10) & (hi <= 132) & (~visited)
    labeled, n_comp = ndimage.label(rem)
    for cid in range(1, n_comp + 1):
        cmask = labeled == cid
        if cmask.sum() >= 14:
            visited |= cmask

    new_a = np.where(visited, 0, np.clip((a - 110) * 255 // 115, 0, 255))
    new_a[new_a < 32] = 0
    out[:, :, 3] = new_a.astype(np.uint8)
    return decontaminate_edges(out, (72.0, 72.0, 74.0), passes=2)


# ============================================================================
# 2. MEDIÇÃO DE PIXEL ART REAL, REDIMENSIONAMENTO E PADRONIZAÇÃO DE PALETA
# ============================================================================

def measure_sheet_pixel_art_score(rgba: np.ndarray) -> Dict[str, float]:
    """
    Mede se a imagem é pixel art nativa (blocos inteiros N×N com degraus secos)
    ou arte de alta resolução com anti-aliasing/gradientes suaves.
    """
    rgb = rgba[:, :, :3].astype(np.int32)
    # Fração de pares horizontais/verticais idênticos (exatos) vs diferenças pequenas suaves (1..12)
    dh = np.abs(rgb[:, 1:, :] - rgb[:, :-1, :]).max(axis=2)
    dv = np.abs(rgb[1:, :, :] - rgb[:-1, :, :]).max(axis=2)
    exact_zero = float(((dh == 0).mean() + (dv == 0).mean()) * 0.5)
    soft_grad = float((((dh >= 1) & (dh <= 12)).mean() + ((dv >= 1) & (dv <= 12)).mean()) * 0.5)
    sharp_edge = float(((dh > 24).mean() + (dv > 24).mean()) * 0.5)
    # Pixel art nativa em escala 2x/3x tem exact_zero alto (>0.35) e soft_grad muito baixo (<0.18)
    is_native_pixel = (exact_zero >= 0.34 and soft_grad <= 0.20)
    return {
        "exactPairRatio": round(exact_zero, 4),
        "softGradientRatio": round(soft_grad, 4),
        "sharpEdgeRatio": round(sharp_edge, 4),
        "isNativePixelArt": bool(is_native_pixel),
    }


def resize_and_standardize_palette(
    piece_rgba: np.ndarray,
    target_w: int,
    target_h: int,
    use_nearest: bool = False,
    palette_colors: int = 256,
    preserve_soft_alpha: bool = False,
) -> Image.Image:
    """
    Redimensiona para a escala-alvo do tile (64px):
    - Se pixel art nativa: Nearest Neighbor puro.
    - Se maior que o tile (alta resolução): Lanczos em espaço RGBA pré-multiplicado
      (zero escurecimento ou halo na borda!) seguido de quantização de paleta limpa sem dither.
    """
    src_h, src_w, _ = piece_rgba.shape
    if src_w == target_w and src_h == target_h:
        return Image.fromarray(piece_rgba, "RGBA")

    if use_nearest:
        return Image.fromarray(piece_rgba, "RGBA").resize((target_w, target_h), Image.Resampling.NEAREST)

    # Espaço RGBA pré-multiplicado evita contaminação de RGB transparente no filtro Lanczos!
    arr = piece_rgba.astype(np.float32)
    a = arr[:, :, 3:4] / 255.0
    premult = np.concatenate([arr[:, :, :3] * a, arr[:, :, 3:4]], axis=2)
    pre_im = Image.fromarray(np.clip(np.round(premult), 0, 255).astype(np.uint8), "RGBA")
    scaled_pre = np.array(pre_im.resize((target_w, target_h), Image.Resampling.LANCZOS), dtype=np.float32)

    sa = scaled_pre[:, :, 3:4] / 255.0
    safe_a = np.maximum(sa, 1e-3)
    unpre_rgb = np.clip(scaled_pre[:, :, :3] / safe_a, 0.0, 255.0)
    out_a = scaled_pre[:, :, 3].copy()

    if not preserve_soft_alpha:
        # Nitidez de contorno estilo sprite 2D (sem serrilhado feio nem névoa borrada)
        out_a = np.where(out_a < 38, 0.0, np.where(out_a > 215, 255.0, out_a))
    else:
        out_a = np.where(out_a < 12, 0.0, out_a)

    res_rgba = np.dstack([np.round(unpre_rgb).astype(np.uint8), np.round(out_a).astype(np.uint8)])

    # Padronização de paleta (Median Cut sem dithering para dar acabamento coeso de pixel/sprite art)
    vis_mask = res_rgba[:, :, 3] > 0
    if vis_mask.sum() >= 32 and palette_colors > 0:
        rgb_pil = Image.fromarray(res_rgba[:, :, :3], "RGB")
        quant_rgb = rgb_pil.quantize(colors=palette_colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
        res_rgba[:, :, :3] = np.array(quant_rgb)
        # Limpa RGB transparente com pixel visível mais próximo
        zero = res_rgba[:, :, 3] == 0
        if zero.any() and (~zero).any():
            _, idx = ndimage.distance_transform_edt(zero, return_indices=True)
            res_rgba[:, :, :3][zero] = res_rgba[:, :, :3][idx[0][zero], idx[1][zero]]

    return Image.fromarray(res_rgba, "RGBA")


# ============================================================================
# 3. CÁLCULO DE ESCALA-ALVO (TILE 64px), ÂNCORA NO PÉ E COLISÃO
# ============================================================================

def compute_target_dimensions(
    src_w: int,
    src_h: int,
    category: str,
    tile_span_hint: Optional[Tuple[float, float]] = None,
    full_tile: bool = False,
) -> Tuple[int, int]:
    """Calcula dimensões finais em pixels alinhadas à escala do tile de 64×64 px do jogo."""
    if full_tile and tile_span_hint is None:
        return (TILE_SIZE, TILE_SIZE)

    if tile_span_hint is not None:
        max_w = max(16, round(tile_span_hint[0] * TILE_SIZE))
        max_h = max(16, round(tile_span_hint[1] * TILE_SIZE))
        if full_tile:
            return (max_w, max_h)
        scale = min(max_w / max(1, src_w), max_h / max(1, src_h))
        return (max(12, round(src_w * scale)), max(12, round(src_h * scale)))

    aspect = src_w / max(1, src_h)
    if category in ("piso", "fundo"):
        return (TILE_SIZE, TILE_SIZE)
    if category == "borda":
        if aspect > 1.35:
            w = TILE_SIZE
            return (w, max(24, round(w / aspect)))
        return (TILE_SIZE, TILE_SIZE)
    if category == "efeito":
        box = 80
        sc = min(box / max(1, src_w), box / max(1, src_h))
        return (max(16, round(src_w * sc)), max(16, round(src_h * sc)))
    if category == "objeto":
        box_w, box_h = (84, 84) if max(src_w, src_h) > 130 else (64, 64)
        sc = min(box_w / max(1, src_w), box_h / max(1, src_h))
        return (max(16, round(src_w * sc)), max(16, round(src_h * sc)))
    if category in ("coluna", "estatua"):
        max_w, max_h = (96, 160) if src_h > src_w * 1.35 else (112, 128)
        sc = min(max_w / max(1, src_w), max_h / max(1, src_h))
        return (max(20, round(src_w * sc)), max(24, round(src_h * sc)))
    if category == "vegetacao":
        max_w, max_h = (128, 144) if max(src_w, src_h) > 125 else (72, 88)
        sc = min(max_w / max(1, src_w), max_h / max(1, src_h))
        return (max(20, round(src_w * sc)), max(20, round(src_h * sc)))
    # estrutura
    if src_w >= 320 or src_h >= 300:
        max_w, max_h = (256, 256)
    else:
        max_w, max_h = (160, 160)
    sc = min(max_w / max(1, src_w), max_h / max(1, src_h))
    return (max(32, round(src_w * sc)), max(32, round(src_h * sc)))


def compute_anchor_and_collision(rgba: np.ndarray, category: str, passable_arch: bool = False) -> Tuple[Dict, Dict]:
    """
    Calcula:
    - anchor: âncora no pé da peça (centro horizontal da base visível, y no pé real)
    - collision: footprint retangular na base da estrutura/objeto (permitindo Y-sort atrás do topo!)
    """
    h, w, _ = rgba.shape
    alpha = rgba[:, :, 3]
    ys, xs = np.where(alpha >= 32)
    if len(ys) == 0:
        return (
            {"x": w // 2, "y": h, "normX": 0.5, "normY": 1.0, "type": "foot_center"},
            {"solid": False, "footprintPx": None, "footprintTiles": {"cols": 0, "rows": 0}},
        )

    # Analisa a faixa inferior (últimos 20% da altura) para achar o centro real do pé da peça
    y_max = int(ys.max())
    foot_band_top = max(0, y_max - max(4, round(h * 0.18)))
    foot_xs = xs[ys >= foot_band_top]
    if len(foot_xs) >= 4:
        foot_x0, foot_x1 = int(np.percentile(foot_xs, 5)), int(np.percentile(foot_xs, 95))
        anchor_x = int(round((foot_x0 + foot_x1) * 0.5))
    else:
        foot_x0, foot_x1 = int(xs.min()), int(xs.max())
        anchor_x = w // 2
    anchor_y = min(h, y_max + 1)

    anchor = {
        "x": anchor_x,
        "y": anchor_y,
        "normX": round(anchor_x / max(1, w), 4),
        "normY": round(anchor_y / max(1, h), 4),
        "type": "tile_center_bottom" if category in ("piso", "fundo") else "foot_center",
    }

    if category in ("piso", "efeito", "fundo"):
        return anchor, {
            "solid": False,
            "passableArch": False,
            "footprintPx": None,
            "footprintTiles": {"cols": 0, "rows": 0},
        }

    if category == "borda":
        # Escadas são caminháveis; paredões/bordas de abismo são sólidos
        return anchor, {
            "solid": True,
            "walkableIfStairs": True,
            "footprintPx": {"x": 0, "y": max(0, h - min(h, TILE_SIZE)), "w": w, "h": min(h, TILE_SIZE)},
            "footprintTiles": {"cols": max(1, round(w / TILE_SIZE)), "rows": 1},
        }

    # Estruturas, colunas, estátuas, vegetação e objetos sólidos:
    # A colisão fica concentrada na base (pé) para permitir profundidade 2.5D (andar por trás do topo).
    height_frac = {
        "estrutura": 0.42,
        "coluna": 0.28,
        "estatua": 0.32,
        "vegetacao": 0.26,
        "objeto": 0.48,
    }.get(category, 0.38)

    width_pad = 0.08 if category == "estrutura" else (0.18 if category == "vegetacao" else 0.10)
    vis_w = max(8, foot_x1 - foot_x0 + 1)
    fp_w = max(14, round(vis_w * (1.0 - width_pad)))
    fp_h = max(14, min(h, round(h * height_frac)))
    fp_x = max(0, min(w - fp_w, anchor_x - fp_w // 2))
    fp_y = max(0, anchor_y - fp_h)

    cols = max(1, round(fp_w / TILE_SIZE))
    rows = max(1, round(fp_h / TILE_SIZE))

    collision = {
        "solid": True,
        "passableArch": bool(passable_arch),
        "footprintPx": {"x": int(fp_x), "y": int(fp_y), "w": int(fp_w), "h": int(fp_h)},
        "footprintTiles": {"cols": int(cols), "rows": int(rows)},
    }
    return anchor, collision


# ============================================================================
# 4. DEFINIÇÃO EXATA DAS 16 SHEETS E RECORTE INTELIGENTE DE CADA UMA
# ============================================================================

# ---------------------------------------------------------------------------
# Peças descartadas por decisão do usuário (ver remake/ARTE_MAPAS_TODO.md):
# - Rodório (vila_grega): as 6 vinhetas ilustrativas com céu (categoria "fundo")
#   → opção A: só as peças recortadas entram no mapa.
# - Poseidon (objetos_mistos): os 7 mini-dioramas da linha 4 (escala ~1:15,
#   incompatível com personagem) identificados pelos bboxes das células.
EXCLUDED_VILA_CATEGORIES = {"fundo"}
EXCLUDED_MISTOS_BBOXES = {
    (454, 535, 125, 159), (597, 555, 131, 138),
    (1043, 536, 126, 157), (452, 725, 119, 142), (602, 726, 126, 138),
    (745, 723, 126, 144), (1045, 763, 130, 105),
    # duplicata visual de um dos dioramas (mesma linha 4); antes era removida
    # como duplicata do canônico agora excluído antes da dedup
    (897, 724, 124, 143),
}


def filter_excluded_pieces(source_file: str, pieces: List[Dict]) -> List[Dict]:
    """Remove do pipeline as peças descartadas por decisão do usuário."""
    if source_file.endswith("vila_grega.webp"):
        return [p for p in pieces if p["category"] not in EXCLUDED_VILA_CATEGORIES]
    if source_file.endswith("objetos_mistos.webp"):
        return [p for p in pieces if tuple(p["sourceCellBox"]) not in EXCLUDED_MISTOS_BBOXES]
    return pieces


SHEET_SPECS = [
    {
        "file": "1795488762266-templos_zodiaco.webp",
        "sheetKey": "templos_zodiaco",
        "mapSlug": "dozecasas",
        "mapId": "twelve_houses",
        "mapTitle": "As 12 Casas do Zodíaco",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 frontal (ortogonal)",
        "styleStatus": "ok_padrao",
        "styleNotes": "24 fachadas (par apagada + acesa com cosmo para Áries..Peixes). Sagitário tinha pequenos triângulos de céu azul entre colunas externas, removidos automaticamente.",
    },
    {
        "file": "1795488945242-santuario_arquitetura.webp",
        "sheetKey": "santuario_arquitetura",
        "mapSlug": "santuario",
        "mapId": "sanctuary_athena",
        "mapTitle": "Santuário de Atena",
        "bgType": "santuario_rgba",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 frontal (ortogonal)",
        "styleStatus": "ok_padrao",
        "styleNotes": "Sheet de referência arquitetônica principal (estátua gigante de Atena, escadarias, colunas, arcos, estandartes, braseiros, altares e pisos de mármore). Linhas de grade internas curadas nas peças multi-célula.",
    },
    {
        "file": "1795489056807-relogio_fogo.webp",
        "sheetKey": "relogio_fogo",
        "mapSlug": "santuario",
        "mapId": "sanctuary_athena",
        "mapTitle": "Santuário de Atena (Relógio de Fogo)",
        "bgType": "light_checker",
        "perspective": "isometric_3_4_tower",
        "perspectiveLabel": "3/4 com base em ângulo isométrico (~30°)",
        "styleStatus": "atencao_perspectiva",
        "styleNotes": "Confirmado pelos relevos zodiacais e 12 piras azuis: é a Torre do Relógio de Fogo do Santuário em 12 estados horários (12 chamas acesas até 1 chama), NÃO colunas de Poseidon. A base da torre está rotacionada em ~30° isométrico enquanto os templos são frontais.",
    },
    {
        "file": "1795489016152-sala_grande_mestre.webp",
        "sheetKey": "sala_grande_mestre",
        "mapSlug": "grandemestre",
        "mapId": "pope_hall",
        "mapTitle": "Salão do Grande Mestre",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 frontal (ortogonal)",
        "styleStatus": "ok_com_composicao",
        "styleNotes": "Contém peças individuais no topo/base e uma composição contínua central (parede com 2 portas douradas + piso com grande roda solar do zodíaco), extraída tanto inteira quanto em módulos, com deduplicação dos pares simétricos idênticos.",
    },
    {
        "file": "1795489086859-arena.webp",
        "sheetKey": "arena",
        "mapSlug": "coliseu",
        "mapId": "coliseum",
        "mapTitle": "Coliseu / Arena Galáctica",
        "bgType": "light_checker",
        "perspective": "isometric_curved",
        "perspectiveLabel": "3/4 curvo isométrico (apenas arcos superiores NO/NE)",
        "styleStatus": "alerta_incompleto_duplicado",
        "styleNotes": "As linhas 3-4 repetem quase identicamente as linhas 1-2 (11 duplicatas diretas removidas), e os arcos curvos cobrem apenas a metade superior (NO/NE) da arena — faltam arcos curvos inferiores (SO/SE) caso queira fechar um anel 360°.",
    },
    {
        "file": "1795489173909-ruinas_cosmicas.webp",
        "sheetKey": "ruinas_cosmicas",
        "mapSlug": "colinaestrelas",
        "mapId": "star_hill",
        "mapTitle": "Colina das Estrelas (Star Hill)",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_mixed_iso",
        "perspectiveLabel": "Misto: pisos ortogonais + ruínas circulares/ilhas em 3/4 isométrico",
        "styleStatus": "atencao_perspectiva",
        "styleNotes": "90 células muito ricas (ilhas rochosas escuras, pisos astrais, altares circulares, observatórios, cristais e céu estrelado), porém os santuários circulares têm leve projeção oblíqua comparada ao Santuário.",
    },
    {
        "file": "1795489333250-vila_grega.webp",
        "sheetKey": "vila_grega",
        "mapSlug": "rodorio",
        "mapId": "rodorio",
        "mapTitle": "Vila de Rodório",
        "bgType": "vila_vignette",
        "perspective": "isometric_45",
        "perspectiveLabel": "Isométrica 45° (losango) + 6 vinhetas ilustrativas",
        "styleStatus": "divergencia_forte",
        "styleNotes": "Três divergências importantes: (1) todas as casas/tendas estão em isometria 45° (quinas voltadas para baixo) enquanto o Santuário é ortogonal frontal; (2) 6 células [(4,1),(5,1),(2,3),(5,3),(0,5),(7,5)] são quadros fechados com céu/mar pintados; (3) a célula (3,3) tem 4 barraquinhas em escala ~0.4x das demais.",
    },
    {
        "file": "1795489498328-hades.webp",
        "sheetKey": "hades",
        "mapSlug": "hades",
        "mapId": "underworld_hades",
        "mapTitle": "Mundo dos Mortos (Hades)",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 com falésias chanfradas",
        "styleStatus": "ok_padrao",
        "styleNotes": "Excelente coesão visual (como na prévia de referência): pisos de obsidiana rachada roxa, bordas de abismo, portões de ferro (furos de xadrez entre as grades limpos!), pilares acorrentados, Ceifador, ossadas, árvores mortas e espíritos azuis com alpha translúcido real.",
    },
    {
        "file": "1795489287497-muralha_hades.webp",
        "sheetKey": "muralha_hades",
        "mapSlug": "hades",
        "mapId": "underworld_hades",
        "mapTitle": "Mundo dos Mortos (Muralha das Lamentações)",
        "bgType": "light_checker",
        "perspective": "frontal_elevation",
        "perspectiveLabel": "Elevação frontal única (mural 8×4 fatiado)",
        "styleStatus": "atencao_landmark_unico",
        "styleNotes": "Não é um tileset modular repetível: as 32 células formam uma única ilustração gigante da Muralha das Lamentações. Foi reconstruída sem as linhas pretas da grade como landmark único de topo de mapa + pilares modulares.",
    },
    {
        "file": "1795489559863-asgard.webp",
        "sheetKey": "asgard",
        "mapSlug": "asgard",
        "mapId": "asgard",
        "mapTitle": "Asgard",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 frontal (pilares rúnicos levemente isométricos)",
        "styleStatus": "ok_padrao",
        "styleNotes": "Grade de largura variável respeitada com precisão (Salão Nórdico 2 col, Palácio de Valhalla 3 col, 12 props na linha 5 e 8 faixas de aurora boreal). Vão do arco de pedra limpo sem xadrez residual.",
    },
    {
        "file": "1795489616177-elisios.webp",
        "sheetKey": "elisios",
        "mapSlug": "elisio",
        "mapId": "elysium",
        "mapTitle": "Campos Elísios",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 frontal",
        "styleStatus": "ok_padrao",
        "styleNotes": "Altíssima consistência (mármore branco e ouro, arcos, portal, estátuas de Atena/Anjo/Leão/Pégaso, árvores floridas, ilhas flutuantes ao fundo e efeitos celestiais com alpha translúcido; vão embaixo do banco limpo sem xadrez).",
    },
    {
        "file": "1795489733867-jamiel.webp",
        "sheetKey": "jamiel",
        "mapSlug": "jamir",
        "mapId": "jamir",
        "mapTitle": "Jamir (Torre e Forja de Mu)",
        "bgType": "light_checker",
        "perspective": "isometric_45",
        "perspectiveLabel": "Isométrica 45° (bases em losango)",
        "styleStatus": "divergencia_perspectiva",
        "styleNotes": "Peças lindíssimas e muito limpas (fornalha, bigorna, estandes de armadura de ouro, torre de Mu, pontes pênseis e picos), mas 100% desenhadas em projeção isométrica 45° (funciona ótimo se o mapa de Jamir usar platô escalonado como na sua prévia, mas diverge de pisos ortogonais quadrados).",
    },
    {
        "file": "1795489935382-rozan.webp",
        "sheetKey": "rozan",
        "mapSlug": "rozan",
        "mapId": "rozan",
        "mapTitle": "Cinco Picos Antigos de Rozan",
        "bgType": "dark_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 pixel art (montanhas de fundo em vista lateral)",
        "styleStatus": "atencao_grade_sobreposta",
        "styleNotes": "Única sheet com xadrez escuro e grade preta desenhada POR CIMA de estruturas grandes (Rocha do Dragão, Cachoeira de Rozan, Templos Chineses, Torii, Cerejeira, Lago de Lótus). A grade interna foi curada antes do recorte para preservar cada estrutura inteira.",
    },
    {
        "file": "1795490511297-ilha_rainha.webp",
        "sheetKey": "ilha_rainha",
        "mapSlug": "ilharainha",
        "mapId": "queen_island",
        "mapTitle": "Ilha da Rainha da Morte",
        "bgType": "light_checker",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 orgânico",
        "styleStatus": "ok_padrao",
        "styleNotes": "56 peças vulcânicas consistentes (poças de magma, platôs de basalto, arcos vulcânicos, árvores carbonizadas, crânio chifrudo + costelas, mini-vulcões fumegantes e cascata de lava), agora sem halos brancos nem pontos de xadrez internos.",
    },
    {
        "file": "1795478143437-poseidon_terreno.webp",
        "sheetKey": "poseidon_terreno",
        "mapSlug": "poseidon",
        "mapId": "poseidon",
        "mapTitle": "Santuário Submarino de Poseidon (Terreno)",
        "bgType": "full_bleed_tiles",
        "perspective": "topdown_3_4_frontal",
        "perspectiveLabel": "Top-down 3/4 ortogonal (tileset puro)",
        "styleStatus": "ok_padrao",
        "styleNotes": "64 tiles 100% encaixáveis de água oceânica cáustica, piso submarino musgoso com corais, autotiles de espuma, muralhas azuis/douradas e passarela real branca/dourada.",
    },
    {
        "file": "1795479514405-objetos_mistos.webp",
        "sheetKey": "objetos_mistos",
        "mapSlug": "poseidon",
        "mapId": "poseidon",
        "mapTitle": "Poseidon & Props Mistos Multi-Bioma",
        "bgType": "magenta",
        "perspective": "isometric_mixed_scale",
        "perspectiveLabel": "Bases isométricas + linha 4 em escala de mini-ícone de mapa-múndi",
        "styleStatus": "divergencia_escala_bioma",
        "styleNotes": "Linhas 1-3 e 5 trazem ótimos props submarinos de Poseidon (colunas com coral, tridentes, cristais, caranguejos, búzio, âncora, ânfora, estátua, braseiros e pavilhão vermelho/dourado duplicado). Já a Linha 4 [(1,3)..(7,3)] contém mini-dioramas de mapa-múndi (montanha inteira, floresta inteira, vulcão) em escala ~1:15 incompatível com bonecos no mapa.",
    },
]


def extract_pieces_for_sheet(spec: Dict, raw_im: Image.Image) -> Tuple[Image.Image, List[Dict]]:
    """
    Limpa a sheet inteira (para salvar em sheets_limpas/<key>.png) e extrai todas as peças
    com categoria, sugestão de escala em tiles e flags de anomalia.
    """
    key = spec["sheetKey"]
    rgba = np.array(raw_im.convert("RGBA"))
    h, w, _ = rgba.shape
    clean_sheet = np.zeros_like(rgba)
    extracted = []

    def add_cell_piece(
        x0: int, y0: int, x1: int, y1: int,
        cat: str,
        margin: int = 3,
        full_bleed: bool = False,
        span_hint: Optional[Tuple[float, float]] = None,
        unmix: str = "",
        extra_sky: bool = False,
        passable_arch: bool = False,
        flags: Optional[List[str]] = None,
        sub_Clean_fn=None,
        heal_internal: Optional[Tuple[List[int], List[int]]] = None,
    ):
        cx0 = max(0, x0 + margin)
        cy0 = max(0, y0 + margin)
        cx1 = min(w, x1 - margin)
        cy1 = min(h, y1 - margin)
        if cx1 - cx0 < 8 or cy1 - cy0 < 8:
            return
        sub = rgba[cy0:cy1, cx0:cx1].copy()
        if heal_internal is not None:
            rel_h = [yy - cy0 for yy in heal_internal[0] if cy0 < yy < cy1]
            rel_v = [xx - cx0 for xx in heal_internal[1] if cx0 < xx < cx1]
            sub = heal_grid_lines(sub, rel_h, rel_v, half_w=2)

        if sub_Clean_fn is not None:
            cleaned = sub_Clean_fn(sub)
        elif spec["bgType"] == "light_checker":
            cleaned = remove_bg_light_checker(sub, full_bleed=full_bleed, unmix_translucent=unmix, extra_sky_cut=extra_sky)
        elif spec["bgType"] == "santuario_rgba":
            cleaned = remove_bg_santuario_rgba(sub, full_bleed=full_bleed)
        elif spec["bgType"] == "vila_vignette":
            cleaned = remove_bg_vila_vignette(sub, is_vignette_scene=full_bleed)
        elif spec["bgType"] == "magenta":
            cleaned = remove_bg_magenta(sub)
        elif spec["bgType"] == "dark_checker":
            cleaned = remove_bg_dark_checker(sub)
        else:
            cleaned = sub.copy()
            cleaned[:, :, 3] = 255

        clean_sheet[cy0:cy1, cx0:cx1] = cleaned

        alpha = cleaned[:, :, 3]
        ys, xs = np.where(alpha >= 16)
        if len(ys) < 20:
            return
        bx0, bx1 = int(xs.min()), int(xs.max()) + 1
        by0, by1 = int(ys.min()), int(ys.max()) + 1
        cropped = cleaned[by0:by1, bx0:bx1].copy()

        extracted.append({
            "category": cat,
            "rgba": cropped,
            "sourceCellBox": [int(cx0 + bx0), int(cy0 + by0), int(bx1 - bx0), int(by1 - by0)],
            "fullTile": bool(full_bleed),
            "spanHint": span_hint,
            "passableArch": bool(passable_arch),
            "preserveSoftAlpha": bool(unmix != ""),
            "flags": list(flags or []),
        })

    # --- 1. TEMPLOS DO ZODÍACO (8x3) ---
    if key == "templos_zodiaco":
        V = [0, 171, 343, 515, 687, 858, 1030, 1202, 1374]
        H = [0, 381, 763, 1145]
        for r in range(3):
            for c in range(8):
                is_sag = (r == 2 and c in (0, 1))
                fl = ["sagitario_ceu_lateral_removido"] if is_sag else []
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], "estrutura", margin=3, span_hint=(3.0, 4.0), extra_sky=is_sag, flags=fl)

    # --- 2. SANTUÁRIO ARQUITETURA (1817x2272, multi-células + 8x10) ---
    elif key == "santuario_arquitetura":
        V = [0, 227, 454, 681, 908, 1135, 1362, 1589, 1817]
        H = [0, 227, 454, 681, 908, 1136, 1363, 1590, 1817, 2045, 2272]
        occupied = set()

        def mark_span(c0, r0, c1, r1, cat, span_hint, full_bleed=False, passable_arch=False):
            for rr in range(r0, r1):
                for cc in range(c0, c1):
                    occupied.add((cc, rr))
            add_cell_piece(
                V[c0], H[r0], V[c1], H[r1], cat, margin=3,
                full_bleed=full_bleed, span_hint=span_hint, passable_arch=passable_arch,
                heal_internal=(H[r0 + 1:r1], V[c0 + 1:c1]),
            )

        # Estruturas compostas multi-célula (coordenadas exatas da folha 8x10!)
        mark_span(0, 0, 2, 4, "estatua", (2.8, 5.0))                 # Estátua gigante de Atena + pedestal completo (2x4)
        mark_span(2, 0, 4, 2, "estrutura", (3.0, 3.0))               # Grande escadaria branca inteira (2x2)
        mark_span(4, 0, 5, 2, "coluna", (1.2, 3.2))                  # Coluna coríntia alta inteira 1 (1x2)
        mark_span(5, 0, 6, 2, "coluna", (1.2, 3.2))                  # Coluna coríntia alta inteira 2 (1x2)
        mark_span(6, 0, 8, 2, "estrutura", (3.2, 3.2), passable_arch=True)  # Pórtico/arco clássico + coluna (2x2)
        mark_span(2, 3, 4, 4, "estrutura", (3.0, 1.5))               # Escadaria larga com tapete vermelho (2x1)
        mark_span(4, 4, 6, 5, "estrutura", (2.5, 1.5))               # Muralha larga de mármore (2x1)
        mark_span(5, 9, 7, 10, "piso", (2.0, 1.0), full_bleed=False) # Piso duplo com grega dourada

        for r in range(10):
            for c in range(8):
                if (c, r) in occupied:
                    continue
                if r == 4 and c in (0, 1):
                    cat, span, fb = "estatua", (1.3, 1.8), False     # Mini Atena e Busto dourado
                elif r == 2 and c >= 4:
                    cat, span, fb = "coluna", (1.2, 1.6), False      # Colunas quebradas
                elif r in (2, 3, 4):
                    cat, span, fb = "estrutura", (1.5, 1.5), False
                elif r == 5:
                    cat, span, fb = "objeto", (1.0, 1.4), False      # Estandartes e bandeiras
                elif r in (6, 7):
                    cat, span, fb = ("estatua" if (r == 7 and c >= 6) else "objeto"), (1.1, 1.4), False
                else:
                    # Linhas 8 e 9: pisos (cols 0..3 são full-bleed) e degraus/tapetes (cols 4..7 têm margem)
                    is_full_floor = (r in (8, 9) and c <= 3)
                    cat, span, fb = ("piso" if c <= 4 else "borda"), (1.0, 1.0), is_full_floor
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, full_bleed=fb, span_hint=span)

    # --- 3. RELÓGIO DE FOGO DO SANTUÁRIO (6x2: 12 estados horários de 12 até 1 chama) ---
    elif key == "relogio_fogo":
        V = [0, 178, 347, 512, 678, 846, 1024]
        H = [0, 769, 1536]
        for r in range(2):
            for c in range(6):
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], "estrutura", margin=3, span_hint=(2.0, 4.5), flags=["base_isometrica_30deg", f"estado_relogio_{12 - (r * 6 + c)}h"])

    # --- 4. SALÃO DO GRANDE MESTRE (8x6 com roda zodiacal central 2x2 e portas) ---
    elif key == "sala_grande_mestre":
        V = [0, 181, 362, 543, 724, 905, 1086, 1267, 1448]
        H = [0, 241, 452, 633, 814, 964, 1086]
        # Linha 0: estandartes, cortinas, braseiro azul, estátuas douradas, trono do Mestre
        for c in range(8):
            cat = "estatua" if c in (3, 5) else ("estrutura" if c == 4 else "objeto")
            span = (1.8, 2.2) if c in (3, 4, 5) else (1.2, 1.8)
            add_cell_piece(V[c], H[0], V[c + 1], H[1], cat, margin=3, span_hint=span)
        # Linha 1: portas duplas douradas (c1..3 e c5..7), nicho central (c3..5), colunas com cortina (c0, c7)
        add_cell_piece(V[0], H[1], V[1], H[2], "coluna", margin=2, span_hint=(1.2, 2.0))
        add_cell_piece(V[1], H[1], V[3], H[2], "estrutura", margin=2, span_hint=(2.5, 2.0), heal_internal=([], [V[2]]))
        add_cell_piece(V[3], H[1], V[5], H[2], "estatua", margin=2, span_hint=(2.5, 2.0), heal_internal=([], [V[4]]))
        add_cell_piece(V[5], H[1], V[7], H[2], "estrutura", margin=2, span_hint=(2.5, 2.0), heal_internal=([], [V[6]]))
        add_cell_piece(V[7], H[1], V[8], H[2], "coluna", margin=2, span_hint=(1.2, 2.0))
        # Centro das linhas 2..3: Roda Solar do Zodíaco 2x2 inteira sem linhas de grade!
        add_cell_piece(V[3], H[2], V[5], H[4], "piso", margin=2, full_bleed=True, span_hint=(3.0, 3.0), heal_internal=([H[3]], [V[4]]))
        # Demais pisos/escadas das linhas 2..3
        for r in (2, 3):
            for c in (0, 1, 2, 5, 6, 7):
                is_fb = (c in (1, 2, 5, 6))
                cat = "borda" if (r == 2 and c in (0, 1, 6, 7)) else "piso"
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=2, full_bleed=is_fb, span_hint=(1.0, 1.0))
        # Linha 4: pedestais e balaustradas
        for c in range(8):
            add_cell_piece(V[c], H[4], V[c + 1], H[5], "objeto" if c not in (3, 4) else "estrutura", margin=3, span_hint=(1.2, 1.2))
        # Linha 5: escadas com tapete e passarela central
        for c in (0, 1, 2, 5, 6, 7):
            add_cell_piece(V[c], H[5], V[c + 1], H[6], "borda", margin=2, full_bleed=(c in (2, 5)), span_hint=(1.2, 1.0))
        add_cell_piece(V[3], H[5], V[5], H[6], "piso", margin=2, full_bleed=False, span_hint=(2.0, 1.0), heal_internal=([], [V[4]]))

    # --- 5. COLISEU / ARENA (8x4) ---
    elif key == "arena":
        V = [0, 127, 256, 383, 512, 640, 768, 897, 1024]
        H = [0, 265, 513, 752, 1024]
        for r in range(4):
            for c in range(8):
                is_floor = (c == 5 and r in (2, 3))
                cat = "piso" if is_floor else "estrutura"
                span = (1.0, 1.0) if is_floor else (2.0, 2.5)
                fl = ["arco_curvo_apenas_superior"] if c in (0, 1, 2, 3, 7) else []
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, full_bleed=False, span_hint=span, passable_arch=(c == 4), flags=fl)

    # --- 6. COLINA DAS ESTRELAS / RUÍNAS CÓSMICAS (10x9) ---
    elif key == "ruinas_cosmicas":
        V = [14, 127, 240, 352, 464, 576, 688, 800, 912, 1025, 1137]
        H = [5, 108, 204, 297, 390, 480, 572, 664, 756, 858]
        for r in range(9):
            for c in range(10):
                if r == 2:
                    cat, fb, span = "piso", True, (1.0, 1.0)
                elif r == 8:
                    cat, fb, span = "fundo", True, (1.0, 1.0)
                elif r in (0, 1):
                    fb = (r == 0 and c >= 6)
                    cat, span = "borda", (1.5, 1.5)
                elif r == 7:
                    cat, fb, span = ("piso" if c in (2, 5, 9) else "objeto"), (c == 9), (1.2, 1.3)
                else:
                    cat, fb, span = "estrutura", False, (2.0, 2.0)
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=2, full_bleed=fb, span_hint=span, passable_arch=(r == 5 and c == 8))

    # --- 7. VILA DE RODÓRIO (8x6) ---
    elif key == "vila_grega":
        V = [0, 180, 360, 539, 719, 899, 1078, 1258, 1437]
        H = [0, 207, 388, 568, 749, 919, 1095]
        vignette_cells = {(4, 1), (5, 1), (2, 3), (5, 3), (0, 5), (7, 5)}
        for r in range(6):
            for c in range(8):
                is_vig = (c, r) in vignette_cells
                fl = ["perspectiva_isometrica_45"]
                if is_vig:
                    fl.append("vinheta_cenario_fechado_com_ceu")
                if (c, r) == (3, 3):
                    fl.append("escala_miniatura_4_tendas")
                if is_vig:
                    cat, span = "fundo", (2.0, 2.0)
                elif (r == 1 and c in (2, 3)) or (r == 4 and c == 1) or (r == 5 and c == 6):
                    cat, span = "vegetacao", (1.8, 1.8)
                elif (r == 0 and c <= 5) or (r == 3 and c in (0, 1, 6, 7)) or (r == 4 and c in (0, 5, 7)) or (r == 5 and c in (2, 3, 5)):
                    cat, span = "estrutura", (2.5, 2.5)
                else:
                    cat, span = "objeto", (1.5, 1.5)
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, full_bleed=is_vig, span_hint=span, flags=fl)

    # --- 8. MUNDO DOS MORTOS / HADES (8x7) ---
    elif key == "hades":
        V = [0, 175, 350, 525, 701, 876, 1051, 1226, 1402]
        H = [0, 158, 316, 475, 635, 805, 946, 1122]
        for r in range(7):
            for c in range(8):
                unmix = "ghost_blue" if r == 5 else ""
                if r == 0:
                    cat, span = ("piso" if c <= 3 else "objeto"), ((1.0, 1.0) if c <= 3 else (1.2, 1.2))
                elif r == 1:
                    cat, span = "borda", (1.5, 1.5)
                elif r == 2:
                    if c == 7:
                        cat, span = "estatua", (1.5, 2.0)
                    elif c in (5, 6):
                        cat, span = "coluna", (1.0, 1.8)
                    else:
                        cat, span = "estrutura", (2.0, 2.0)
                elif r == 3:
                    cat, span = "objeto", (1.3, 1.3)
                elif r == 4:
                    cat, span = ("vegetacao" if c <= 5 else "estrutura"), (2.0, 2.2)
                elif r == 5:
                    cat, span = "efeito", (1.2, 1.5)
                else:
                    cat = "piso" if c in (0, 1, 2, 3, 7) else ("efeito" if c == 4 else "objeto")
                    span = (1.0, 1.0) if c in (0, 1, 2, 3) else ((2.0, 2.0) if c == 7 else (1.5, 1.5))
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, full_bleed=False, span_hint=span, unmix=unmix, passable_arch=(r == 2 and c in (0, 1)))

    # --- 9. MURALHA DAS LAMENTAÇÕES (landmark inteiro curado + 4 módulos) ---
    elif key == "muralha_hades":
        V = [0, 222, 443, 665, 887, 1109, 1330, 1552, 1774]
        H = [0, 226, 448, 670, 887]
        # 1) Muralha inteira sem as linhas pretas da grade!
        add_cell_piece(
            0, 0, w, h, "estrutura", margin=2, span_hint=(8.0, 4.0),
            heal_internal=(H[1:-1], V[1:-1]),
            flags=["landmark_unico_muralha_lamentacoes"],
        )
        # 2) Pilares laterais com emblema e centro solar como módulos opcionais
        add_cell_piece(V[0], H[0], V[2], H[4], "estrutura", margin=3, span_hint=(2.0, 4.0), heal_internal=(H[1:-1], [V[1]]), flags=["modulo_muralha"])
        add_cell_piece(V[2], H[0], V[6], H[4], "estrutura", margin=3, span_hint=(4.0, 4.0), heal_internal=(H[1:-1], V[3:6]), flags=["modulo_muralha"])

    # --- 10. ASGARD (grade variável por linha) ---
    elif key == "asgard":
        V8 = [0, 175, 350, 525, 701, 876, 1051, 1226, 1402]
        H = [0, 174, 393, 615, 788, 954, 1122]
        # Linha 0: neve, pedras, calçamento, escada, falésias de gelo
        for c in range(8):
            fb = c in (2, 3, 4, 5)
            cat = "piso" if c <= 4 else "borda"
            add_cell_piece(V8[c], H[0], V8[c + 1], H[1], cat, margin=2, full_bleed=fb, span_hint=(1.0, 1.0) if c <= 5 else (1.5, 1.5))
        # Linha 1: 4 totens rúnicos, estandarte, braseiro azul, estátuas Valquíria e Fenrir
        for c in range(8):
            cat = "coluna" if c <= 3 else ("objeto" if c in (4, 5) else "estatua")
            span = (1.2, 2.0) if c <= 5 else (1.8, 2.2)
            add_cell_piece(V8[c], H[1], V8[c + 1], H[2], cat, margin=3, span_hint=span)
        # Linha 2: Salão Nórdico (0..350), Cabana 1 (350..525), Cabana 2 (525..701), Valhalla (701..1226), Arco (1226..1402)
        r2_spans = [
            (0, 350, "estrutura", (3.5, 2.5), False),
            (350, 525, "estrutura", (2.2, 2.2), False),
            (525, 701, "estrutura", (2.2, 2.2), False),
            (701, 1226, "estrutura", (5.0, 3.0), False),
            (1226, 1402, "estrutura", (2.0, 2.2), True),
        ]
        for x0, x1, cat, span, pa in r2_spans:
            add_cell_piece(x0, H[2], x1, H[3], cat, margin=3, span_hint=span, passable_arch=pa)
        # Linha 3: rochas nevadas, cachoeiras congeladas, lagos de gelo, paredão de gelo
        for c in range(8):
            cat = "objeto" if c in (0, 1) else ("borda" if c in (2, 3, 7) else "piso")
            span = (1.5, 1.5) if c not in (4, 5, 6) else (1.5, 1.5)
            add_cell_piece(V8[c], H[3], V8[c + 1], H[4], cat, margin=3, span_hint=span)
        # Linha 4: 12 colunas exatas medidas!
        V12 = [0, 131, 263, 394, 525, 613, 701, 788, 876, 1007, 1138, 1226, 1402]
        for c in range(12):
            cat = "vegetacao" if c <= 5 else "objeto"
            span = (1.5, 2.0) if c <= 3 else (1.2, 1.2)
            add_cell_piece(V12[c], H[4], V12[c + 1], H[5], cat, margin=2, span_hint=span)
        # Linha 5: 8 tiles de céu com aurora boreal
        for c in range(8):
            add_cell_piece(V8[c], H[5], V8[c + 1], H[6], "fundo", margin=2, full_bleed=True, span_hint=(1.0, 1.0))

    # --- 11. ELÍSIOS (8x7) ---
    elif key == "elisios":
        V = [0, 172, 343, 515, 687, 858, 1030, 1202, 1374]
        H = [0, 172, 344, 522, 695, 859, 1007, 1145]
        for r in range(7):
            for c in range(8):
                unmix = "celestial_gold" if r == 6 else ""
                if r == 0:
                    cat = "fundo" if c == 0 else ("piso" if c in (1, 2) else "borda")
                    span = (1.0, 1.0) if c <= 2 else (1.5, 1.5)
                elif r == 1:
                    cat = "coluna" if c in (0, 1) else ("estrutura" if c in (2, 3, 4, 5) else "estatua")
                    span = (1.2, 2.0) if c in (0, 1) else ((2.0, 2.2) if c in (2, 3) else (1.5, 2.0))
                elif r == 2:
                    cat = "estatua" if c in (0, 1, 2) else "objeto"
                    span = (1.5, 2.0) if c in (0, 1, 2) else (1.3, 1.6)
                elif r == 3:
                    cat = "vegetacao" if c in (0, 1, 2, 3, 7) else ("coluna" if c == 6 else "objeto")
                    span = (1.8, 2.0) if c <= 2 else (1.3, 1.5)
                elif r == 4:
                    cat = "fundo" if c <= 5 else "efeito"
                    span = (2.0, 2.0) if c in (3, 4, 5) else (1.5, 1.5)
                elif r == 5:
                    cat = "borda" if c == 6 else "piso"
                    span = (1.0, 1.0)
                else:
                    cat, span = "efeito", (1.2, 1.2)
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=4, span_hint=span, unmix=unmix, passable_arch=(r == 1 and c in (2, 3)))

    # --- 12. JAMIR (7x4) ---
    elif key == "jamiel":
        V = [0, 228, 445, 659, 875, 1092, 1308, 1536]
        H = [0, 255, 498, 720, 1024]
        for r in range(4):
            for c in range(7):
                fl = ["perspectiva_isometrica_45"]
                if r in (0, 1) and c == 1:
                    cat, span = "piso", (1.5, 1.2)
                elif r == 3 and c in (4, 5):
                    cat, span = "fundo", (2.5, 2.0)
                elif (r == 0 and c in (0, 2, 3)) or (r == 1 and c in (0, 2, 3)) or (r == 2 and c in (0, 1)) or (r == 3 and c in (0, 1, 2, 3, 6)):
                    cat, span = "estrutura", ((2.5, 3.2) if r == 3 else (2.2, 2.2))
                else:
                    cat, span = "objeto", (1.6, 1.6)
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, span_hint=span, flags=fl)

    # --- 13. ROZAN (cura a grade preta sobreposta e extrai as peças semânticas inteiras!) ---
    elif key == "rozan":
        H_lines = [99, 202, 306, 383, 477, 578, 668]
        V_lines = [102, 227, 343, 459, 584, 687, 791, 916, 1031, 1147, 1272]
        # Regiões semânticas inteiras em coordenadas exatas da folha 1376x768
        rozan_regions = [
            (0, 0, 458, 201, "fundo", (4.0, 2.0), False, ["vista_horizonte_montanhas"]),
            (461, 0, 583, 201, "objeto", (1.8, 1.8), False, []),
            (586, 0, 790, 201, "piso", (2.0, 2.0), False, []),
            (793, 0, 1145, 201, "piso", (3.5, 2.0), False, []),
            (1149, 0, 1376, 475, "estrutura", (2.5, 4.5), False, []),       # Grande Cachoeira de Rozan!
            (0, 204, 101, 305, "estrutura", (1.4, 1.4), False, []),         # Pequeno santuário
            (104, 204, 226, 305, "estrutura", (1.8, 1.6), False, []),       # Pavilhão chinês médio
            (229, 185, 342, 305, "estrutura", (2.0, 1.8), False, []),       # Pavilhão chinês principal
            (345, 204, 458, 305, "estrutura", (1.5, 1.5), False, []),       # Muro com telhado
            (461, 204, 686, 305, "coluna", (2.0, 1.5), False, []),          # Colunas vermelhas + lanternas
            (689, 204, 790, 305, "borda", (1.4, 1.2), False, []),           # Escadaria de pedra com lanternas
            (793, 204, 914, 305, "vegetacao", (1.3, 1.5), False, []),       # Bambuzal denso
            (918, 204, 1030, 305, "vegetacao", (1.2, 1.5), False, []),      # Bambus esparsos 1
            (1033, 204, 1145, 305, "vegetacao", (1.2, 1.5), False, []),     # Bambus esparsos 2
            (104, 308, 458, 576, "estrutura", (3.5, 3.0), False, []),       # Rocha Sagrada do Dragão!
            (461, 308, 1271, 576, "estrutura", (6.0, 2.8), False, []),      # Terraço rochoso com escadas e bambu
            (0, 580, 101, 666, "efeito", (1.1, 1.1), False, []),            # Brilho cósmico azul 1
            (104, 580, 226, 666, "efeito", (1.1, 1.1), False, []),          # Brilho cósmico dourado 1
            (0, 670, 101, 768, "efeito", (1.1, 1.1), False, []),            # Brilho cósmico azul 2
            (104, 670, 226, 768, "efeito", (1.1, 1.1), False, []),          # Anel cósmico dourado
            (229, 580, 405, 768, "estrutura", (2.0, 2.2), True, []),        # Portão Torii vermelho
            (415, 615, 545, 768, "estrutura", (1.6, 1.6), False, []),       # Ponte de madeira
            (586, 580, 790, 666, "estrutura", (2.0, 1.0), False, []),       # Guarda-corpo de pedra 1
            (586, 670, 790, 768, "estrutura", (2.0, 1.0), False, []),       # Guarda-corpo de pedra 2
            (780, 580, 925, 768, "vegetacao", (2.0, 2.2), False, []),       # Cerejeira florida (Sakura)!
            (926, 580, 1030, 768, "vegetacao", (1.3, 2.0), False, []),      # Bambuzal alto
            (1033, 580, 1376, 768, "piso", (3.0, 2.0), False, []),          # Lago de vitórias-régias + arbustos
        ]
        for x0, y0, x1, y1, cat, span, pa, fl in rozan_regions:
            add_cell_piece(
                x0, y0, x1, y1, cat, margin=1, span_hint=span, passable_arch=pa,
                heal_internal=(H_lines, V_lines), flags=fl,
            )

    # --- 14. ILHA DA RAINHA DA MORTE (8x7) ---
    elif key == "ilha_rainha":
        V = [0, 175, 350, 525, 701, 875, 1051, 1226, 1402]
        H = [0, 172, 341, 510, 680, 818, 975, 1122]
        for r in range(7):
            for c in range(8):
                if r == 0:
                    cat, span = ("piso" if c <= 6 else "borda"), (1.5, 1.5)
                elif r in (1, 2):
                    cat, span = "estrutura", (2.0, 2.0)
                elif r == 3:
                    cat, span = ("vegetacao" if c <= 3 else "objeto"), (1.6, 1.6)
                elif r == 4:
                    cat, span = "piso", ((1.0, 1.0) if c <= 5 else (1.4, 1.4))
                elif r == 5:
                    cat, span = "estrutura", (1.8, 1.8)
                else:
                    cat = "piso" if c in (4, 6) else ("estrutura" if c == 7 else "objeto")
                    span = (1.5, 1.5)
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, full_bleed=False, span_hint=span, passable_arch=((r == 1 and c in (2, 6)) or (r == 5 and c == 7)))

    # --- 15. POSEIDON TERRENO (8x8 full-bleed tiles) ---
    elif key == "poseidon_terreno":
        cw = w / 8.0
        ch = h / 8.0
        for r in range(8):
            for c in range(8):
                x0, y0 = round(c * cw), round(r * ch)
                x1, y1 = round((c + 1) * cw), round((r + 1) * ch)
                cat = "estrutura" if (r == 6 and c >= 4) else ("borda" if r in (4, 5, 6) else "piso")
                add_cell_piece(x0, y0, x1, y1, cat, margin=3, full_bleed=True, span_hint=(1.0, 1.0))

    # --- 16. OBJETOS MISTOS (8x5 fundo magenta) ---
    elif key == "objetos_mistos":
        V = [0, 148, 297, 445, 590, 736, 886, 1035, 1184]
        H = [0, 175, 347, 524, 706, 880]
        for r in range(5):
            for c in range(8):
                fl = ["base_isometrica"]
                if r == 0:
                    cat = "objeto" if c in (3, 7) else "coluna"
                    span = (1.2, 2.0)
                elif r == 1:
                    cat, span = "objeto", (1.2, 1.4)
                elif r == 2:
                    cat = "estatua" if c == 6 else ("estrutura" if c == 7 else "objeto")
                    span = (1.3, 1.6)
                elif r == 3:
                    cat = "vegetacao" if c in (3, 4) else "estrutura"
                    span = (1.5, 1.6)
                    if c >= 1:
                        fl.append("miniatura_mapa_mundi_escala_incompativel")
                else:
                    cat = "objeto" if c <= 2 else "estrutura"
                    span = (1.2, 1.6) if c <= 2 else (2.0, 2.0)
                add_cell_piece(V[c], H[r], V[c + 1], H[r + 1], cat, margin=3, span_hint=span, flags=fl)

    return Image.fromarray(clean_sheet, "RGBA"), extracted


# ============================================================================
# 5. DEDUPLICAÇÃO PERCEPTUAL + EMPACOTAMENTO DE ATLAS (SHELF PACKER COM PADDING)
# ============================================================================

def compute_piece_signature(im: Image.Image) -> Tuple[np.ndarray, float]:
    """Assinatura normalizada 24×24 em RGBA pré-multiplicado + razão de aspecto para detectar duplicatas."""
    w, h = im.size
    aspect = w / max(1.0, float(h))
    thumb = np.array(im.resize((24, 24), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
    pre = np.concatenate([thumb[:, :, :3] * thumb[:, :, 3:4], thumb[:, :, 3:4]], axis=2)
    return pre, aspect


def pack_atlas(pieces: List[Dict], pad: int = 2) -> Tuple[Image.Image, List[Tuple[int, int, int, int]]]:
    """Empacota recortes de um mapa em um atlas PNG compacto com borda extrudada de 1px + 2px de respiro."""
    if not pieces:
        return Image.new("RGBA", (64, 64), (0, 0, 0, 0)), []

    total_area = sum((p["scaledIm"].width + pad * 2) * (p["scaledIm"].height + pad * 2) for p in pieces)
    max_pw = max(p["scaledIm"].width + pad * 2 for p in pieces)
    target_w = max(max_pw, 256)
    while target_w < 2048 and (target_w * target_w) < total_area * 1.25:
        target_w *= 2

    # Ordena por altura decrescente mantendo mapeamento de índice original
    order = sorted(range(len(pieces)), key=lambda i: (-pieces[i]["scaledIm"].height, -pieces[i]["scaledIm"].width))
    placements = [None] * len(pieces)
    cur_x = pad
    cur_y = pad
    shelf_h = 0

    for idx in order:
        im = pieces[idx]["scaledIm"]
        pw, ph = im.width, im.height
        if cur_x + pw + pad > target_w:
            cur_y += shelf_h + pad * 2
            cur_x = pad
            shelf_h = 0
        placements[idx] = (cur_x, cur_y, pw, ph)
        cur_x += pw + pad * 2
        shelf_h = max(shelf_h, ph)

    atlas_h = max(64, cur_y + shelf_h + pad)
    atlas = Image.new("RGBA", (target_w, atlas_h), (0, 0, 0, 0))

    for idx, (x, y, pw, ph) in enumerate(placements):
        im = pieces[idx]["scaledIm"]
        atlas.paste(im, (x, y))
        # Extrusão de 1px nas 4 bordas para tiles full-bleed (evita costura em zoom/subpixel)
        if pieces[idx].get("fullTile"):
            atlas.paste(im.crop((0, 0, pw, 1)), (x, y - 1))
            atlas.paste(im.crop((0, ph - 1, pw, ph)), (x, y + ph))
            atlas.paste(im.crop((0, 0, 1, ph)), (x - 1, y))
            atlas.paste(im.crop((pw - 1, 0, pw, ph)), (x + pw, y))

    return atlas, placements


def render_qa_contact_sheet(map_slug: str, pieces: List[Dict], out_path: Path) -> None:
    """Gera prancha visual sob fundo escuro contrastante mostrando recorte sem halo, pé (ciano) e colisão (vermelho)."""
    if not pieces:
        return
    cols = min(8, max(4, math.ceil(math.sqrt(len(pieces)))))
    rows = math.ceil(len(pieces) / cols)
    cell_w, cell_h = 148, 164
    canvas = Image.new("RGBA", (cols * cell_w, rows * cell_h), (28, 31, 38, 255))
    arr_c = np.array(canvas)

    # Leve malha escura para provar transparência real sem halos claros
    for yy in range(0, arr_c.shape[0], 8):
        for xx in range(0, arr_c.shape[1], 8):
            if ((yy // 8) + (xx // 8)) % 2 == 0:
                arr_c[yy:yy + 8, xx:xx + 8, :3] = (34, 38, 47)
    canvas = Image.fromarray(arr_c, "RGBA")

    from PIL import ImageDraw
    draw = ImageDraw.Draw(canvas)

    for idx, p in enumerate(pieces):
        c = idx % cols
        r = idx // cols
        ox, oy = c * cell_w, r * cell_h
        draw.rectangle([ox + 1, oy + 1, ox + cell_w - 2, oy + cell_h - 2], outline=(58, 64, 78, 255))

        im = p["scaledIm"]
        avail_w, avail_h = cell_w - 16, cell_h - 30
        sc = min(1.0, avail_w / max(1, im.width), avail_h / max(1, im.height))
        disp = im if sc >= 1.0 else im.resize((max(1, round(im.width * sc)), max(1, round(im.height * sc))), Image.Resampling.NEAREST)
        dx = ox + (cell_w - disp.width) // 2
        dy = oy + 8 + (avail_h - disp.height) // 2
        canvas.alpha_composite(disp, (dx, dy))

        # Desenha caixa de colisão (laranja) e âncora do pé (ciano)
        col = p["collision"]
        if col["solid"] and col["footprintPx"]:
            fp = col["footprintPx"]
            rx0 = dx + round(fp["x"] * sc)
            ry0 = dy + round(fp["y"] * sc)
            rx1 = dx + round((fp["x"] + fp["w"]) * sc)
            ry1 = dy + round((fp["y"] + fp["h"]) * sc)
            draw.rectangle([rx0, ry0, rx1, ry1], outline=(255, 138, 61, 210))

        anc = p["anchor"]
        ax = dx + round(anc["x"] * sc)
        ay = dy + round(anc["y"] * sc)
        draw.ellipse([ax - 2, ay - 2, ax + 2, ay + 2], fill=(64, 235, 255, 255))

        short_lbl = p["id"].replace(f"{map_slug}_", "")
        draw.text((ox + 5, oy + cell_h - 18), short_lbl[:20], fill=(210, 218, 232, 255))

    canvas.save(out_path, optimize=True)


# ============================================================================
# 6. PIPELINE PRINCIPAL + GERAÇÃO DO ASSET_REPORT.md
# ============================================================================

def save_reference_uploads() -> List[str]:
    """Copia as 6 imagens-base enviadas pelo usuário para remake/referencias/ em WebP leve."""
    mapping = {
        "image-7.png": "ref_hades_mundo_dos_mortos.webp",
        "image-8.png": "ref_ilha_rainha_da_morte.webp",
        "image-9.png": "ref_jamir_forja.webp",
        "image-10.png": "ref_poseidon_submarino.webp",
        "image-11.png": "ref_asgard_valhalla.webp",
        "image-12.png": "ref_elisio_ruinas.webp",
    }
    saved = []
    REF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    up_dir = Path("/tmp/arena-coding-uploads")
    for src_name, dst_name in mapping.items():
        sp = up_dir / src_name
        if sp.exists():
            im = Image.open(sp).convert("RGB")
            dst = REF_OUT_DIR / dst_name
            im.save(dst, "WEBP", quality=88, method=6)
            saved.append(str(dst.relative_to(ROOT)))
    return saved


def main() -> None:
    for d in (CLEAN_SHEETS_DIR, PIECES_OUT_DIR, QA_OUT_DIR, ATLAS_OUT_DIR):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True, exist_ok=True)
    MANIFEST_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)

    saved_refs = save_reference_uploads()

    sheet_metrics = []
    raw_candidates = []

    for spec in SHEET_SPECS:
        src_path = SRC_DIR / spec["file"]
        if not src_path.exists():
            raise FileNotFoundError(f"Sheet não encontrada: {src_path}")

        raw_im = Image.open(src_path)
        raw_rgba = np.array(raw_im.convert("RGBA"))
        px_stats = measure_sheet_pixel_art_score(raw_rgba)

        clean_sheet_im, pieces = extract_pieces_for_sheet(spec, raw_im)
        pieces = filter_excluded_pieces(spec["file"], pieces)
        clean_sheet_path = CLEAN_SHEETS_DIR / f"{spec['sheetKey']}.png"
        clean_sheet_im.save(clean_sheet_path, optimize=True)

        avg_src_w = round(float(np.mean([p["rgba"].shape[1] for p in pieces])), 1) if pieces else 0.0
        avg_src_h = round(float(np.mean([p["rgba"].shape[0] for p in pieces])), 1) if pieces else 0.0

        sheet_metrics.append({
            **spec,
            "sourceSize": {"w": raw_im.width, "h": raw_im.height},
            "cleanSheetPng": str(clean_sheet_path.relative_to(ROOT)),
            "rawPieceCount": len(pieces),
            "avgPieceSrcSize": {"w": avg_src_w, "h": avg_src_h},
            "pixelArtStats": px_stats,
        })

        for idx, p in enumerate(pieces):
            src_h, src_w, _ = p["rgba"].shape
            tw, th = compute_target_dimensions(src_w, src_h, p["category"], p["spanHint"], p["fullTile"])
            scale_factor = round(min(tw / max(1, src_w), th / max(1, src_h)), 4)
            use_nearest = bool(px_stats["isNativePixelArt"] or scale_factor >= 0.82)
            scaled_im = resize_and_standardize_palette(
                p["rgba"],
                tw,
                th,
                use_nearest=use_nearest,
                palette_colors=256,
                preserve_soft_alpha=p["preserveSoftAlpha"],
            )
            raw_candidates.append({
                "mapSlug": spec["mapSlug"],
                "mapId": spec["mapId"],
                "mapTitle": spec["mapTitle"],
                "sheetKey": spec["sheetKey"],
                "sourceSheet": spec["file"],
                "rawIndexInSheet": idx,
                "category": p["category"],
                "sourceSize": {"w": int(src_w), "h": int(src_h)},
                "sourceBBox": p["sourceCellBox"],
                "size": {"w": int(scaled_im.width), "h": int(scaled_im.height)},
                "scaleFactor": scale_factor,
                "resampleFilter": "nearest" if use_nearest else "lanczos_premult_palette256",
                "isNativePixelArt": bool(px_stats["isNativePixelArt"]),
                "fullTile": p["fullTile"],
                "passableArch": p["passableArch"],
                "flags": p["flags"],
                "scaledIm": scaled_im,
            })

    # --- Etapa 5: Deduplicação perceptual dentro e entre sheets ---
    canonical_list: List[Dict] = []
    canonical_sigs: List[Tuple[np.ndarray, float]] = []
    duplicates_removed: List[Dict] = []
    mirrored_pairs: List[Tuple[str, str]] = []

    cat_counters: Dict[Tuple[str, str], int] = defaultdict(int)

    for cand in raw_candidates:
        sig, aspect = compute_piece_signature(cand["scaledIm"])
        dup_of = None
        is_clock_state = any(f.startswith("estado_relogio_") for f in cand["flags"])
        if not is_clock_state:
            for c_idx, (c_sig, c_aspect) in enumerate(canonical_sigs):
                if abs(aspect - c_aspect) > 0.08:
                    continue
                # Diferença média por canal em espaço RGBA [0..1]
                diff = float(np.abs(sig - c_sig).mean())
                # Pisos de água/neve/mármore têm variações sutis intencionais -> limiar mais estrito (0.016);
                # Estruturas e objetos repetidos com leve jitter de IA têm diff ~0.025..0.042
                thresh = 0.016 if cand["category"] in ("piso", "fundo") else 0.043
                if diff <= thresh:
                    dup_of = canonical_list[c_idx]
                    duplicates_removed.append({
                        "droppedSheet": cand["sourceSheet"],
                        "droppedBBox": cand["sourceBBox"],
                        "droppedCategory": cand["category"],
                        "canonicalId": dup_of["id"],
                        "canonicalSheet": dup_of["sourceSheet"],
                        "meanRgbaDiff": round(diff, 5),
                    })
                    break

        if dup_of is not None:
            continue

        key_counter = (cand["mapSlug"], cand["category"])
        cat_counters[key_counter] += 1
        num = cat_counters[key_counter]
        piece_id = f"{cand['mapSlug']}_{cand['category']}_{num:03d}"

        scaled_arr = np.array(cand["scaledIm"])
        anchor, collision = compute_anchor_and_collision(scaled_arr, cand["category"], cand["passableArch"])

        # Verifica se é espelhamento horizontal de alguma peça já aceita (mantém, mas anota!)
        flip_sig, _ = compute_piece_signature(cand["scaledIm"].transpose(Image.Transpose.FLIP_LEFT_RIGHT))
        for c_idx, (c_sig, c_aspect) in enumerate(canonical_sigs):
            if abs(aspect - c_aspect) <= 0.08 and float(np.abs(flip_sig - c_sig).mean()) <= 0.024:
                mirrored_pairs.append((piece_id, canonical_list[c_idx]["id"]))
                break

        cand["id"] = piece_id
        cand["anchor"] = anchor
        cand["collision"] = collision
        canonical_list.append(cand)
        canonical_sigs.append((sig, aspect))

    # --- Salva cada peça individual (<mapa>_<categoria>_<numero>.png) + empacota Atlas por Mapa ---
    by_map: Dict[str, List[Dict]] = defaultdict(list)
    for p in canonical_list:
        by_map[p["mapSlug"]].append(p)
        map_piece_dir = PIECES_OUT_DIR / p["mapSlug"]
        map_piece_dir.mkdir(parents=True, exist_ok=True)
        p["piecePng"] = f"remake/preprocessado/pecas/{p['mapSlug']}/{p['id']}.png"
        p["scaledIm"].save(ROOT / p["piecePng"], optimize=True)

    atlases_meta = {}
    all_serialized_pieces = []

    for map_slug, plist in sorted(by_map.items()):
        atlas_im, placements = pack_atlas(plist, pad=2)
        atlas_rel = f"assets/remake/atlases/{map_slug}_atlas.png"
        atlas_disk = ATLAS_OUT_DIR / f"{map_slug}_atlas.png"
        atlas_im.save(atlas_disk, optimize=True)

        qa_path = QA_OUT_DIR / f"qa_{map_slug}.png"
        render_qa_contact_sheet(map_slug, plist, qa_path)

        map_entries = []
        for p, (ax, ay, aw, ah) in zip(plist, placements):
            entry = {
                "id": p["id"],
                "mapSlug": p["mapSlug"],
                "mapId": p["mapId"],
                "category": p["category"],
                "atlas": atlas_rel,
                "atlasRect": {"x": int(ax), "y": int(ay), "w": int(aw), "h": int(ah)},
                "piecePng": p["piecePng"],
                "size": p["size"],
                "tileSpan": {
                    "cols": round(p["size"]["w"] / TILE_SIZE, 2),
                    "rows": round(p["size"]["h"] / TILE_SIZE, 2),
                },
                "anchor": p["anchor"],
                "collision": p["collision"],
                "sourceSheet": p["sourceSheet"],
                "sourceBBox": p["sourceBBox"],
                "sourceSize": p["sourceSize"],
                "scaleFactor": p["scaleFactor"],
                "resampleFilter": p["resampleFilter"],
                "flags": p["flags"],
            }
            map_entries.append(entry)
            all_serialized_pieces.append(entry)

        per_map_json = ATLAS_OUT_DIR / f"{map_slug}_atlas.json"
        per_map_json.write_text(json.dumps({
            "mapSlug": map_slug,
            "tileSizePx": TILE_SIZE,
            "atlasImage": atlas_rel,
            "atlasSize": {"w": atlas_im.width, "h": atlas_im.height},
            "pieceCount": len(map_entries),
            "pieces": map_entries,
        }, ensure_ascii=False, indent=2), encoding="utf-8")

        atlases_meta[map_slug] = {
            "atlasImage": f"web-export/{atlas_rel}",
            "atlasJson": str(per_map_json.relative_to(ROOT)),
            "qaSheet": str(qa_path.relative_to(ROOT)),
            "atlasSize": {"w": atlas_im.width, "h": atlas_im.height},
            "pieceCount": len(map_entries),
        }

    master_manifest = {
        "version": "2.0.0-preprocessed",
        "tileSizePx": TILE_SIZE,
        "totalRawPieces": len(raw_candidates),
        "totalUniquePieces": len(all_serialized_pieces),
        "totalDuplicatesRemoved": len(duplicates_removed),
        "referenceMockups": saved_refs,
        "atlases": atlases_meta,
        "sheets": [
            {
                "file": sm["file"],
                "sheetKey": sm["sheetKey"],
                "mapSlug": sm["mapSlug"],
                "mapId": sm["mapId"],
                "sourceSize": sm["sourceSize"],
                "cleanSheetPng": sm["cleanSheetPng"],
                "rawPieceCount": sm["rawPieceCount"],
                "avgPieceSrcSize": sm["avgPieceSrcSize"],
                "perspective": sm["perspective"],
                "styleStatus": sm["styleStatus"],
                "pixelArtStats": sm["pixelArtStats"],
            }
            for sm in sheet_metrics
        ],
        "duplicatesRemoved": duplicates_removed,
        "mirroredPairsKept": [{"pieceA": a, "pieceB": b} for a, b in mirrored_pairs],
        "pieces": all_serialized_pieces,
    }
    MANIFEST_JSON_PATH.write_text(json.dumps(master_manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    # --- Gera ASSET_REPORT.md completo ---
    write_asset_report(sheet_metrics, atlases_meta, all_serialized_pieces, duplicates_removed, mirrored_pairs, saved_refs)

    print(f"Concluído! Brutas={len(raw_candidates)} | Únicas={len(all_serialized_pieces)} | Duplicatas removidas={len(duplicates_removed)} | Atlas={len(atlases_meta)}")


def write_asset_report(
    sheet_metrics: List[Dict],
    atlases_meta: Dict[str, Dict],
    pieces: List[Dict],
    duplicates_removed: List[Dict],
    mirrored_pairs: List[Tuple[str, str]],
    saved_refs: List[str],
) -> None:
    flagged_pieces = [p for p in pieces if p["flags"]]
    by_flag = defaultdict(list)
    for p in flagged_pieces:
        for fl in p["flags"]:
            by_flag[fl].append(p["id"])

    lines = [
        "# ASSET_REPORT — Pré-Processamento e Auditoria das 16 Sheets de Mapas",
        "",
        "Este relatório documenta o pré-processamento completo executado **antes da montagem dos novos mapas compactos**, cobrindo remoção de fundo sem halos, recorte por bounding box do alpha, padronização para o tile de **64×64 px**, definição de âncoras no pé e footprints de colisão, deduplicação entre sheets e **sinalização de divergências de perspectiva, escala e estilo**.",
        "",
        "---",
        "",
        "## 1. Resumo Executivo e Arquivos Gerados",
        "",
        f"- **Sheets analisadas e limpas:** `16` folhas originais em `remake/fontes/mapas/*.webp` → salvas em PNG com alpha real em `remake/preprocessado/sheets_limpas/*.png`.",
        f"- **Peças brutas detectadas:** `{len(pieces) + len(duplicates_removed)}` → **Peças únicas após deduplicação:** **`{len(pieces)}`** (`{len(duplicates_removed)}` duplicatas exatas/quase-idênticas removidas; `{len(mirrored_pairs)}` pares simétricos espelhados mantidos e catalogados).",
        "- **Recortes individuais (`<mapa>_<categoria>_<numero>.png`):** `remake/preprocessado/pecas/<mapa>/`.",
        "- **Atlas empacotados por bioma (PNG + JSON):** `web-export/assets/remake/atlases/<mapa>_atlas.png` + `<mapa>_atlas.json` (com padding de 2 px e extrusão de borda nos pisos).",
        "- **Manifesto mestre unificado (tamanhos, âncora no pé e colisão):** `web-export/data/maps/preprocessed_atlas.json`.",
        "- **Pranchas visuais de QA (fundo escuro + pé ciano + caixa de colisão laranja):** `remake/preprocessado/qa_sheets/qa_<mapa>.png`.",
        f"- **Imagens-base de referência dos mapas compactos salvas em:** `remake/referencias/` (`{len(saved_refs)}` referências).",
        "",
        "---",
        "",
        "## 2. Confirmação do Mapeamento de Sheets para Mapas",
        "",
        "| Arquivo Fonte (`.webp`) | Res. Nativa | Fundo Removido | Mapa Confirmado (`<mapa>`) | Peças Brutas | Perspectiva Medida | Filtro / Escala (`64px`) | Status |",
        "| :--- | :---: | :--- | :--- | :---: | :--- | :--- | :---: |",
    ]

    bg_labels = {
        "light_checker": "Xadrez claro + grade",
        "dark_checker": "Xadrez escuro + grade sobreposta",
        "magenta": "Magenta sólido (`#e52b90`)",
        "santuario_rgba": "RGBA + preto (`Atena`)",
        "vila_vignette": "Vinheta cinza-carvão RGBA",
        "full_bleed_tiles": "Tiles cheios + grade azul",
    }
    status_badges = {
        "ok_padrao": "✅ Padrão (Pronta)",
        "ok_com_composicao": "✅ Pronta (Composição + Módulos)",
        "atencao_perspectiva": "⚠️ Atenção: Leve ângulo oblíquo",
        "atencao_landmark_unico": "⚠️ Landmark único (não modular)",
        "atencao_grade_sobreposta": "⚠️ Grade sobreposta curada",
        "alerta_incompleto_duplicado": "🔶 Arcos parciais + duplicatas",
        "divergencia_perspectiva": "🔶 Isométrica 45°",
        "divergencia_escala_bioma": "🔴 Escala mista / miniaturas",
        "divergencia_forte": "🔴 Isométrica 45° + vinhetas com céu",
    }

    for sm in sheet_metrics:
        px_st = sm["pixelArtStats"]
        filt = "Nearest Neighbor" if px_st["isNativePixelArt"] else "Lanczos Premult + Paleta 256c"
        lines.append(
            f"| `{sm['file']}` | `{sm['sourceSize']['w']}×{sm['sourceSize']['h']}` | {bg_labels.get(sm['bgType'], sm['bgType'])} | **`{sm['mapSlug']}`** ({sm['mapTitle']}) | {sm['rawPieceCount']} | {sm['perspectiveLabel']} | {filt} | {status_badges.get(sm['styleStatus'], sm['styleStatus'])} |"
        )

    lines += [
        "",
        "> **Nota sobre `1795489056807-relogio_fogo.webp` (\"Colunas altas azuis e douradas\"):** Confirmado visualmente pelos brasões zodiacais na base e pelas **12 piras azuis que vão se apagando de 12 até 1** — trata-se da **Torre do Relógio de Fogo do Santuário / 12 Casas**, não de colunas submarinas de Poseidon. Para **Poseidon**, as colunas, tridentes, corais e pisos vêm de `1795478143437-poseidon_terreno.webp` + `1795479514405-objetos_mistos.webp` (exatamente como na sua prévia `ref_poseidon_submarino.webp`).",
        "",
        "---",
        "",
        "## 3. Sheets e Peças Sinalizadas para Sua Decisão (Ajustar, Regerar ou Descartar)",
        "",
        "O padrão dominante do projeto (usado em **Santuário de Atena**, **12 Casas**, **Salão do Grande Mestre**, **Hades**, **Asgard**, **Elísio**, **Ilha da Rainha da Morte** e **Poseidon Terreno**) é **Top-Down 3/4 Frontal Ortogonal** sobre grid de **64×64 px**. As sheets abaixo apresentam diferenças importantes:",
        "",
        "### 🔴 3.1. `1795489333250-vila_grega.webp` → **Rodório (`rodorio`)**",
        "1. **Perspectiva Isométrica 45° (Losango):** Todas as casas brancas, igreja, barracas de feira, carroças e fontes estão rotacionadas a 45° (quinas apontando para baixo), divergindo das estruturas frontais do Santuário.",
        "2. **6 Células são Cenários Pintados Inteiros (com céu azul e mar embutidos), não sprites isolados:**",
        "   - `rodorio_fundo_001` e `rodorio_fundo_002` (vielas em perspectiva com céu ao fundo — células `(4,1)` e `(5,1)`)",
        "   - `rodorio_fundo_003` e `rodorio_fundo_004` (terraços com mar/céu ao fundo — células `(2,3)` e `(5,3)`)",
        "   - `rodorio_fundo_005` e `rodorio_fundo_006` (encostas costeiras completas — células `(0,5)` e `(7,5)`)",
        "3. **Salto de Escala Interno:** A peça `rodorio_objeto_009` (célula `(3,3)`) agrupa 4 tendas em miniatura (~40% do tamanho das tendas individuais).",
        "- **Opções para você decidir:** *(A)* Usar apenas as 41 peças recortadas num mapa compacto estilo vila isométrica e descartar as 6 vinhetas com céu; ou *(B)* Regerar Rodório em vista Top-Down 3/4 frontal.",
        "",
        "### 🔴 3.2. `1795479514405-objetos_mistos.webp` → **Poseidon & Props Mistos (`poseidon`)**",
        "1. **Linha 4 inteira em escala de Miniatura de Mapa-Múndi (~1:15):** As células `(1,3)` a `(7,3)` (`poseidon_estrutura_010`..`014` e `poseidon_vegetacao_001`..`002`) representam uma montanha nevada inteira com templo, um bosque inteiro de pinheiros e um vulcão em miniatura sobre losangos — **escala incompatível** com um personagem andando ao lado.",
        "2. **Bases Isométricas 45°:** Os pedestais de colunas, tridentes e ruínas das linhas 1, 3 e 5 têm base em losango (na sua prévia de Poseidon eles funcionam bem sobre o piso quadriculado, exceto os mini-dioramas da linha 4).",
        "- **Recomendação:** Manter as 31 peças de Poseidon (colunas, tridentes, cristais, corais, concha, âncora, estátua, braseiros e altar vermelho/dourado) e **descartar os 7 mini-dioramas da linha 4**.",
        "",
        "### 🔶 3.3. `1795489733867-jamiel.webp` → **Jamir (`jamir`)**",
        "- **Perspectiva 100% Isométrica 45°:** Todos os blocos de rocha avermelhada, fornalha, bigorna, mesas de reparo de armadura, torre de Mu e pontes pênseis estão em projeção isométrica 45°.",
        "- **Observação importante:** Como mostrado na sua imagem-base de **Jamir**, quando o mapa inteiro de Jamir é montado com o próprio chão escalonado dessa sheet (`jamir_piso_001`/`002`), o resultado fica **visualmente coeso e lindo**! Só precisaria regerar caso você exija que Jamir tenha paredes ortogonais retas a 90°.",
        "",
        "### 🔶 3.4. `1795489086859-arena.webp` → **Coliseu (`coliseu`)**",
        "- **Faltam arcos inferiores + alta repetição:** Todos os segmentos curvos da arquibancada curvam apenas para o topo (`NO` e `NE`), sem peças curvas de fechamento sul (`SO`/`SE`), e 11 das 32 células eram cópias quase idênticas das linhas de cima (já deduplicadas).",
        "- **Opções:** Montar o Coliseu como arena em ferradura aberta ao sul (com arquibancada curva ao norte e portões laterais/norte), ou gerar 2 arcos curvos inferiores.",
        "",
        "### ⚠️ 3.5. Observações Pontuais Já Tratadas no Pré-Processamento",
        "- **`1795489287497-muralha_hades.webp`:** É uma ilustração única (`1774×887`) fatiada em 8×4, não tiles repetíveis. Já curamos as linhas pretas internas e geramos `hades_estrutura_008` como **landmark único da Muralha das Lamentações** para o topo do mapa.",
        "- **`1795489935382-rozan.webp`:** Tinha uma grade preta desenhada por cima da Rocha do Dragão, Cachoeira, Templos, Torii e Cerejeira. As linhas de grade foram curadas por interpolação antes do recorte, preservando todas as estruturas inteiras.",
        "- **`1795489056807-relogio_fogo.webp` e `1795489173909-ruinas_cosmicas.webp`:** Leve rotação oblíqua (~30°) nas bases/ruínas circulares, porém encaixam bem como marcos sobre praças abertas.",
        "",
        "---",
        "",
        "## 4. Atlas Gerados, Escalas, Âncoras e Colisões",
        "",
        "- **Escala-alvo do jogo:** `1 tile = 64×64 px`.",
        "  - Pisos, água, lava, tapetes e céus: **`64×64 px`** (`1×1` tile).",
        "  - Objetos pequenos/médios (braseiros, bigornas, cristais, ossadas, vasos, estandartes): **`64–96 px`** (`1×1` a `1.5×1.5` tiles).",
        "  - Colunas, totens rúnicos, árvores e estátuas: **`64–128 × 96–160 px`**.",
        "  - Estruturas médias e fachadas principais (casas, fornalhas, templos zodiacais, Valhalla, Cachoeira de Rozan, Rocha do Dragão): **`128–320 px`** (`2×2` a `5×4` tiles).",
        "- **Âncora (`anchor`):** Calculada automaticamente no **centro do pé real da peça** (`foot_center`), pronta para ordenação de profundidade (*Y-sorting* quando o Cavaleiro passa na frente ou atrás de estruturas).",
        "- **Footprint de Colisão (`collision`):** Concentrado nos `26%–48%` inferiores das estruturas/colunas/árvores/estátuas (com `passableArch: true` nos portões e arcos abertos) e `solid: false` em pisos, efeitos e fundos.",
        "",
        "| Atlas (`<mapa>`) | Arquivo PNG | Dimensões do Atlas | Peças Únicas | Prancha de QA Visual |",
        "| :--- | :--- | :---: | :---: | :--- |",
    ]

    for mslug, ameta in sorted(atlases_meta.items()):
        lines.append(
            f"| **`{mslug}`** | `{ameta['atlasImage']}` | `{ameta['atlasSize']['w']}×{ameta['atlasSize']['h']}` | **{ameta['pieceCount']}** | `{ameta['qaSheet']}` |"
        )

    lines += [
        "",
        "---",
        "",
        f"## 5. Relatório de Deduplicação ({len(duplicates_removed)} Duplicatas Removidas)",
        "",
    ]

    if duplicates_removed:
        lines += [
            "| Sheet da Duplicata Descartada | Categoria | BBox Origem `[x,y,w,h]` | Mantida Como (ID Canônico) | Diferença Média RGBA |",
            "| :--- | :---: | :---: | :--- | :---: |",
        ]
        for d in duplicates_removed:
            lines.append(
                f"| `{d['droppedSheet']}` | `{d['droppedCategory']}` | `{d['droppedBBox']}` | **`{d['canonicalId']}`** (`{d['canonicalSheet']}`) | `{d['meanRgbaDiff']}` |"
            )
    else:
        lines.append("- Nenhuma duplicata estática encontrada.")

    if mirrored_pairs:
        lines += [
            "",
            f"### Pares Simétricos Espelhados (Mantidos pois esquerda ≠ direita na montagem, total: {len(mirrored_pairs)})",
            "",
        ]
        for a, b in mirrored_pairs[:25]:
            lines.append(f"- `{a}` ↔ espelho horizontal de `{b}`")

    lines += [
        "",
        "---",
        "",
        "## 6. Próximo Passo (Aguardando Sua Confirmação)",
        "",
        "Assim que você me confirmar o que prefere fazer com as sheets/peças sinalizadas na **Seção 3** (especialmente **Rodório**, os **7 mini-dioramas de Objetos Mistos**, **Jamir isométrico** e os **arcos do Coliseu**), já partimos imediatamente para a **reconstrução dos mapas compactos, estruturados e visualmente densos** exatamente no estilo das 6 prévias que você enviou!",
        "",
    ]

    REPORT_MD_PATH.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
