#!/usr/bin/env python3
"""Verificações de recorte e transparência (Pillow + NumPy)."""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
R = ROOT / 'web-export/assets/remake'
O = ROOT / 'web-export/assets'

def pixels(p):
    return np.asarray(Image.open(p).convert('RGBA'))

for name in ('pegasus', 'dragon', 'cygnus', 'andromeda', 'phoenix'):
    sheet = pixels(R / 'personagens' / f'{name}.png')
    for y in range(4):
        for x in range(4):
            frame = sheet[y*96:(y+1)*96, x*96:(x+1)*96]
            assert (frame[:,:,3] > 100).sum() > 100, (name, x, y, 'quadro vazio')
            assert (frame[:,:,3] == 0).sum() > 1000, (name, x, y, 'fundo não transparente')
    r,g,b,a = [sheet[:,:,i].astype(int) for i in range(4)]
    assert not np.any((r>210)&(b>210)&(g<60)&(np.abs(r-b)<35)&(a>100)), (name, 'fundo magenta')

for name in ('seiya', 'dragon', 'cygnus', 'andromeda', 'phoenix'):
    new = pixels(R / 'habilidades' / f'{name}.png')
    old = pixels(O / 'sprites' / f'{name}_fx_sheet.png')
    assert new.shape == old.shape
    for row in range(12):
        assert np.any(new[row*128:(row+1)*128] != old[row*128:(row+1)*128]), (name, row, 'efeito antigo')
        for col in range(new.shape[1]//128):
            frame = new[row*128:(row+1)*128, col*128:(col+1)*128]
            assert np.count_nonzero(frame[:,:,3]) > 5, (name, row, col, 'efeito vazio')

props = pixels(R / 'mapa/objetos.png')
for index in (4, 46, 76, 101, 77, 50):
    y,x=divmod(index,8); cell=props[y*64:(y+1)*64,x*64:(x+1)*64]
    r,g,b,a=[cell[:,:,i].astype(int) for i in range(4)]
    assert np.count_nonzero((r>160)&(g<80)&(b>100)&((r-b)>40)&(a>32)) == 0, (index,'fundo magenta visível')
    assert (a == 0).sum() > 200 and (a > 128).sum() > 50, (index, 'sem transparência ou objeto vazio')

# Células não mapeadas devem continuar com o conteúdo original.
original = pixels(O / 'tiles/props_atlas_64.png')
for index in (2, 13, 18, 89, 90, 116, 133):
    y,x=divmod(index,8)
    assert np.array_equal(props[y*64:(y+1)*64,x*64:(x+1)*64], original[y*64:(y+1)*64,x*64:(x+1)*64]), index
print('PASS: 80 quadros de personagens, 60 linhas de skills, transparência e fallback dos objetos')
