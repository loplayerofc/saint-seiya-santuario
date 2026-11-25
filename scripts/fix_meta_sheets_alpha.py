#!/usr/bin/env python3
"""
Corrige as sheets meta do remake que foram geradas com fundo "xadrez de
transparência" QUEIMADO nos pixels (alpha 255) e/ou com dimensões erradas.

Para cada sheet:
  1. Fatia por célula usando a grade REAL do arquivo (w/cols × h/rows, float);
  2. Redimensiona cada célula para o tamanho de célula esperado pelo jogo;
  3. Remove o fundo por célula: BFS conectado às bordas da célula com
     tolerância às cores amostradas nos cantos (xadrez cinza, branco, preto,
     cinza-chumbo) → alpha 0; vizinhas dentro de tolerância maior → alpha 128
     (feather para glow);
  4. Cola em canvas do tamanho EXATO esperado pelo engine/UI.

Os 2 rituais e a nebulosa são regenerados de raws 4×3 / quadrado em
remake/preprocessado/regen/ e reempacotados nas dimensões finais.

Saída validada: tamanho exato + alpha 0 nos cantos das células (exceto
atlas_nebula, que é textura opaca por design).
"""
import os
from collections import deque, Counter
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "web-export", "assets", "remake")
REGEN = os.path.join(ROOT, "remake", "preprocessado", "regen")

# (rel_target, cols, rows, cell, origem)
SHEETS = [
    ("auras/awakening_auras.png", 8, 10, 96, "inplace"),
    ("ui/awakening_icons.png", 6, 2, 64, "inplace"),
    ("ui/constellation_shards.png", 12, 2, 64, "inplace"),
    ("ui/campaign_icons.png", 6, 3, 96, "inplace"),
    ("ui/houses_icons.png", 6, 2, 96, "inplace"),
    ("ui/materials_icons.png", 6, 2, 64, "inplace"),
    ("personagens/mu_meta.png", 4, 2, 96, "inplace"),
    ("fx/awakening_ritual_gold.png", 12, 1, 128, "regen4x3:ritual_gold_raw.png"),
    ("fx/awakening_ritual_rebirth.png", 12, 1, 128, "regen4x3:ritual_rebirth_raw.png"),
    ("mapa/atlas_nebula.png", 3, 1, 256, "regenstretch:atlas_nebula_raw.png"),
]

NEUTRAL_TOL = 30        # distância p/ fundo conectado às bordas
FEATHER_TOL = 62        # tolerância maior p/ feather (glow)


def dist2(c1, c2):
    return sum((a - b) ** 2 for a, b in zip(c1[:3], c2[:3]))


def bg_candidates(px, w, h):
    """Amostra cores de fundo nos cantos e meio-das-bordas da célula."""
    pts = [(1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2),
           (w // 2, 1), (w // 2, h - 2), (1, h // 2), (w - 2, h // 2)]
    cands = []
    for x, y in pts:
        cands.append(px[min(max(x, 0), w - 1), min(max(y, 0), h - 1)][:3])
    return cands


def kill_enclosed_checker_pools(im: Image.Image, min_pool: int = 36) -> Image.Image:
    """Mata pools ENCAPSULADOS de xadrez (dentro de medalhões/anéis) que o BFS
    das bordas não alcança: componentes 8-conexas de pixels neutros (r≈g≈b,
    v 0..140) onde os 2 tons dominantes cobrem >=75% do pool e o tamanho >= min_pool."""
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()

    def is_pool_pixel(c):
        r, g, b, a = c
        return a >= 250 and abs(r - g) <= 10 and abs(g - b) <= 10 and abs(r - b) <= 12 and max(r, g, b) <= 140

    seen = [[False] * w for _ in range(h)]
    kill = set()
    for y0 in range(h):
        for x0 in range(w):
            if seen[y0][x0] or not is_pool_pixel(px[x0, y0]):
                continue
            comp = []
            tones = Counter()
            stack = [(x0, y0)]
            seen[y0][x0] = True
            while stack:
                x, y = stack.pop()
                comp.append((x, y))
                tones[(px[x, y][0] // 24, px[x, y][1] // 24, px[x, y][2] // 24)] += 1
                for nx, ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1),(x+1,y+1),(x-1,y-1),(x+1,y-1),(x-1,y+1)):
                    if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx] and is_pool_pixel(px[nx, ny]):
                        seen[ny][nx] = True
                        stack.append((nx, ny))
            if len(comp) >= min_pool:
                top2 = sum(v for _, v in tones.most_common(2)) / len(comp)
                if top2 >= 0.75:
                    kill.update(comp)
    if not kill:
        return im
    out = Image.new("RGBA", (w, h))
    opx = out.load()
    for y in range(h):
        for x in range(w):
            if (x, y) in kill:
                r, g, b, _ = px[x, y]
                opx[x, y] = (r, g, b, 0)
                continue
            near = any((nx, ny) in kill for nx, ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1),(x+1,y+1),(x-1,y-1),(x+1,y-1),(x-1,y+1)))
            r, g, b, a = px[x, y]
            opx[x, y] = (r, g, b, 110) if near and a >= 250 else (r, g, b, a)
    return out


def dechecker(im: Image.Image) -> Image.Image:
    """Remove fundo conectado às bordas (xadrez/flat), com feather no glow."""
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    cands = bg_candidates(px, w, h)
    t2 = NEUTRAL_TOL ** 2
    ft2 = FEATHER_TOL ** 2

    def is_bg(c, tol2):
        return any(dist2(c, b) <= tol2 for b in cands)

    # BFS a partir de TODAS as bordas
    remove = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_bg(px[x, y], t2):
                remove[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(px[x, y], t2) and not remove[y][x]:
                remove[y][x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not remove[ny][nx]:
                if is_bg(px[nx, ny], t2):
                    remove[ny][nx] = True
                    q.append((nx, ny))

    # Aplica remoção + feather nas vizinhas do removido
    out = Image.new("RGBA", (w, h))
    opx = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if remove[y][x]:
                opx[x, y] = (r, g, b, 0)
                continue
            near_removed = any(
                0 <= nx < w and 0 <= ny < h and remove[ny][nx]
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1),
                               (x + 1, y + 1), (x - 1, y - 1), (x + 1, y - 1), (x - 1, y + 1))
            )
            if near_removed and dist2((r, g, b), min(cands, key=lambda c: dist2((r, g, b), c))) <= ft2:
                opx[x, y] = (r, g, b, 110)  # feather ~43%
            else:
                opx[x, y] = (r, g, b, a)
    return out


def slice_grid(im: Image.Image, cols: int, rows: int):
    """Fatia usando a grade REAL do arquivo (float)."""
    w, h = im.size
    cw, ch = w / cols, h / rows
    cells = []
    for ry in range(rows):
        for rx in range(cols):
            x0, y0 = int(round(rx * cw)), int(round(ry * ch))
            x1, y1 = int(round((rx + 1) * cw)), int(round((ry + 1) * ch))
            cells.append(im.crop((x0, y0, x1, y1)))
    return cells


def process(rel, cols, rows, cell, source):
    dst = os.path.join(BASE, rel)
    if source == "inplace":
        src = Image.open(dst)
    elif source.startswith("regen4x3:"):
        # raw em grade 4×3 → 12 células → strip cols×1
        src = Image.open(os.path.join(REGEN, source.split(":", 1)[1])).convert("RGBA")
        cols = 12
        rows = 1
    elif source.startswith("regenstretch:"):
        raw = Image.open(os.path.join(REGEN, source.split(":", 1)[1])).convert("RGBA")
        return ("stretch", rel, raw, dst, cols, rows, cell)
    else:
        raise ValueError(source)

    cells = slice_grid(src, cols, rows)
    # Sheets de ícones UI têm xadrez ENCAPSULADO dentro de medalhões — mata pools.
    POOL_SHEETS = {
        "ui/awakening_icons.png", "ui/campaign_icons.png", "ui/houses_icons.png",
        "ui/materials_icons.png", "ui/constellation_shards.png"
    }
    target = Image.new("RGBA", (cols * cell, rows * cell), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        cx = (i % cols) * cell
        cy = (i // cols) * cell
        c2 = c.resize((cell, cell), Image.LANCZOS)
        if source != "keep-opaque":
            c2 = dechecker(c2)
            if rel in POOL_SHEETS:
                c2 = kill_enclosed_checker_pools(c2)
        target.paste(c2, (cx, cy))
    target.save(dst, optimize=True)
    return ("grid", rel, target, dst, cols, rows, cell)


def validate():
    print("\n=== VALIDAÇÃO ===")
    ok = True
    for rel, cols, rows, cell, source in SHEETS:
        im = Image.open(os.path.join(BASE, rel)).convert("RGBA")
        w, h = im.size
        px = im.load()
        exp = (cols * cell, rows * cell)
        size_ok = (w, h) == exp
        opaque_corners = 0
        total = 0
        for cy in range(rows):
            for cx in range(cols):
                x0, y0 = cx * cell, cy * cell
                for (ox, oy) in [(1, 1), (cell - 2, 1), (1, cell - 2), (cell - 2, cell - 2)]:
                    a = px[min(x0 + ox, w - 1), min(y0 + oy, h - 1)][3]
                    total += 1
                    if a >= 250:
                        opaque_corners += 1
        opaque_ok = (rel.endswith("atlas_nebula.png")) or opaque_corners == 0
        status = "✓" if (size_ok and opaque_ok) else "❌"
        if not (size_ok and opaque_ok):
            ok = False
        print(f"{status} {rel}: {w}x{h} (esperado {exp[0]}x{exp[1]}) | cantos opacos: {opaque_corners}/{total}")
    return ok


def main():
    for rel, cols, rows, cell, source in SHEETS:
        kind, rrel, obj, dst, c, r, cl = process(rel, cols, rows, cell, source)
        if kind == "stretch":
            # nebulosa: textura opaca → stretch direto para o tamanho final
            im = obj.resize((c * cl, r * cl), Image.LANCZOS).convert("RGBA")
            im.save(dst, optimize=True)
            print(f"✓ {rrel}: stretch {im.size}")
        else:
            print(f"✓ {rrel}: {c}×{r} células de {cl}px → {obj.size}")
    if not validate():
        raise SystemExit("VALIDAÇÃO FALHOU")


if __name__ == "__main__":
    main()
