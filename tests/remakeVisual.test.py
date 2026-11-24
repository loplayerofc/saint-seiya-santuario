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

# As auras geradas devem reproduzir somente os quatro quadros da primeira
# linha da fonte, sem sobrepor uma segunda imagem de buff no personagem.
aura_sources = {
    'pegasus': '1795485640654', 'dragon': '1795486444189',
    'cygnus': '1795487039322', 'andromeda': '1795487558734',
    'phoenix': '1795485112721',
}
for name, prefix in aura_sources.items():
    src = Image.open(next((ROOT / 'remake/fontes/auras_buffs').glob(prefix + '*'))).convert('RGB')
    a = np.asarray(src).astype(np.float32)
    alpha = np.clip((a.max(axis=2)-5)*1.35, 0, 255)
    rgb = np.clip(a * (255 / np.maximum(alpha, 1))[:,:,None], 0, 255).astype('uint8')
    rgba = Image.fromarray(np.dstack((rgb, alpha.astype('uint8'))), 'RGBA')
    out = pixels(R / 'auras' / f'{name}.png')
    for col in range(4):
        expected = rgba.crop((round(col*src.width/4), 0, round((col+1)*src.width/4), src.height//2)).resize((256,256), Image.Resampling.NEAREST)
        for row in range(4):
            assert np.array_equal(out[row*256:(row+1)*256,col*256:(col+1)*256], np.asarray(expected)), (name, row, col)

# Apenas a grama destinada ao Santuário muda no atlas de biomas.
biome = pixels(R / 'mapa/biomas.png')
old_biome = pixels(O / 'tiles/biome_tiles_64.png')
for i in range(80):
    y,x=divmod(i,8)
    equal=np.array_equal(biome[y*64:(y+1)*64,x*64:(x+1)*64], old_biome[y*64:(y+1)*64,x*64:(x+1)*64])
    assert equal == (i != 66), i
print('PASS: auras fiéis às quatro poses originais e biomas inalterados fora da grama do Santuário')

# Árvore e mercado novos não podem reintroduzir o fundo magenta.
for name, frame in [('oliveira', props[3*64:4*64, 5*64:7*64]), ('mercado', pixels(R / 'mapa/mercado.png'))]:
    r,g,b,a=[frame[:,:,i].astype(int) for i in range(4)]
    pink=(r>110)&(b>110)&(g<80)&(r>1.5*g)&(b>1.5*g)&(a>32)
    assert not np.any(pink), (name, 'halo magenta')
    assert (a == 0).sum() > 100 and (a > 128).sum() > 100, name
print('PASS: árvore e mercado sem fundo magenta')
