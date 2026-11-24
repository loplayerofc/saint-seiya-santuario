#!/usr/bin/env python3
"""Adapta imagens fornecidas para as grades existentes. Requer Pillow e numpy.
Uso: python3 scripts/build_remake_assets.py remake/fontes
Os arquivos originais do jogo nunca são alterados.
"""
import sys, glob
from pathlib import Path
from collections import deque
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'web-export/assets/remake'
OLD = ROOT / 'web-export/assets'
NEAREST = Image.Resampling.NEAREST

def source(prefix):
    matches = [p for p in SRC.rglob(prefix + '*') if p.suffix.lower() in ('.png', '.webp')]
    if len(matches) != 1: raise ValueError(f'Arquivo não encontrado ou ambíguo: {prefix}')
    return Image.open(matches[0]).convert('RGB')

def magenta(img):
    a = np.array(img.convert('RGB')); r,g,b = [a[:,:,i].astype(int) for i in range(3)]
    # Fundo rosa foi incorporado aos PNGs; conserva sombras escuras e detalhes coloridos.
    mask = (r > 185) & (b > 185) & (g < 75) & (np.abs(r-b) < 48)
    alpha = np.where(mask, 0, 255).astype('uint8')
    return Image.fromarray(np.dstack((a, alpha)), 'RGBA')

def glow(img):
    a = np.array(img.convert('RGB')).astype(np.float32)
    strength = a.max(axis=2)
    alpha = np.clip((strength-5)*1.35,0,255)
    # Reconstitui cor sobre fundo preto para evitar retângulos pretos no canvas.
    rgb = np.clip(a * (255 / np.maximum(alpha,1))[:,:,None], 0,255).astype('uint8')
    return Image.fromarray(np.dstack((rgb,alpha.astype('uint8'))), 'RGBA')

def sheet_character(prefix, name):
    img = magenta(source(prefix)); w,h=img.size
    a=np.array(img)[:,:,3]; col=(a>0).sum(axis=0); spans=[]; st=None
    for x,v in enumerate(col):
        if v>12 and st is None: st=x
        if st is not None and (v<=12 or x==w-1):
            if x-st>6: spans.append((st,x))
            st=None
    if len(spans)!=4: raise ValueError(f'{name}: esperado 4 colunas, encontrado {spans}')
    boundaries=[0]+[(spans[i][1]+spans[i+1][0])//2 for i in range(3)]+[w]
    crops=[]
    for row in range(4):
        for col in range(4):
            cell=img.crop((boundaries[col],round(row*h/4),boundaries[col+1],round((row+1)*h/4)))
            box=cell.getchannel('A').getbbox()
            if not box: raise ValueError(f'{name}: quadro vazio {row},{col}')
            crops.append(cell.crop(box))
    # Tamanho uniforme do corpo; quadros de ataque maiores são reduzidos só se necessário.
    body_height=max(crops[r*4+c].height for r in range(4) for c in range(3))
    factor=78/body_height
    output=Image.new('RGBA',(384,384))
    for i,cell in enumerate(crops):
        scale=min(factor, 90/cell.width, 84/cell.height)
        tile=cell.resize((max(1,round(cell.width*scale)),max(1,round(cell.height*scale))),NEAREST)
        output.alpha_composite(tile,((i%4)*96+(96-tile.width)//2,(i//4)*96+90-tile.height))
    output.save(OUT/'personagens'/f'{name}.png',optimize=True)

characters={'pegasus':'1795480991405','dragon':'1795481680150','cygnus':'1795482397716','phoenix':'1795480598273','andromeda':'1795482492494'}
for name,prefix in characters.items(): sheet_character(prefix,name)

# Cada entrada seleciona (folha, linha) para o slot de skill existente;
# None mantém a linha antiga. Cada folha nova traz seis quadros por linha.
effects={
 'seiya':(['1795485174576','1795485232367','1795485295233','1795485525982'],[(0,1),(2,1),(2,2),(3,1),(1,2),(0,2),(1,1),(3,0),(1,0),(1,2),(1,0),(3,0)]),
 'dragon':(['1795485841671','1795486042924','1795486261534','1795486369637'],[(0,0),(0,1),(3,1),(1,2),(1,1),(0,2),(1,0),(2,0),(3,1),(1,2),(2,1),(2,2)]),
 'cygnus':(['1795486633873','1795486690406','1795486829681','1795486977257'],[(0,0),(1,1),(3,1),(2,1),(2,1),(2,0),(0,1),(2,2),(1,0),(2,2),(1,0),(2,2)]),
 'andromeda':(['1795487109348','1795487328542','1795487462895','1795487505658'],[(0,0),(3,1),(1,1),(1,2),(2,0),(2,1),(0,2),(2,2),(0,2),(1,0),(1,0),(2,1)]),
 'phoenix':(['1795484776681','1795484895311','1795484994624','1795485058384'],[(2,0),(2,1),(1,0),(1,2),(2,2),(0,2),(1,1),(3,0),(2,0),(2,2),(1,0),(2,0)])}
for name,(files,mapping) in effects.items():
    original=Image.open(OLD/'sprites'/f'{name}_fx_sheet.png').convert('RGBA')
    output=original.copy(); frames=output.width//128
    imgs=[glow(source(f)) for f in files]
    for row,sel in enumerate(mapping):
        if sel is None: continue
        idx,srow=sel; src=imgs[idx]; rows=2 if idx==3 else 3
        for col in range(frames):
            f=round(col*5/(frames-1)); x0=round(f*src.width/6); x1=round((f+1)*src.width/6)
            y0=round(srow*src.height/rows); y1=round((srow+1)*src.height/rows)
            tile=src.crop((x0,y0,x1,y1)).resize((128,128),NEAREST)
            output.paste(tile,(col*128,row*128))
    output.save(OUT/'habilidades'/f'{name}.png',optimize=True)

for name,prefix in {'pegasus':'1795485640654','dragon':'1795486444189','cygnus':'1795487039322','andromeda':'1795487558734','phoenix':'1795485112721'}.items():
    img=glow(source(prefix)); output=Image.new('RGBA',(1024,1024))
    # A primeira linha contém quatro poses; a segunda contém partículas, não
    # quadros adicionais da aura. Não sobrepor outro buff sobre a arte original.
    for col in range(4):
        tile=img.crop((round(col*img.width/4),0,round((col+1)*img.width/4),img.height//2)).resize((256,256),NEAREST)
        for row in range(4): output.paste(tile,(col*256,row*256))
    output.save(OUT/'auras'/f'{name}.png',optimize=True)

# Recortes de pisos inteiros; apenas índices semanticamente equivalentes são trocados.
terrain=Image.open(OLD/'tiles/terrain_atlas_64.png').convert('RGBA')
def ground(prefix,cols,rows,x,y,indices,margin=.15):
    im=source(prefix); cw=im.width/cols; ch=im.height/rows
    tile=im.crop((round((x+margin)*cw),round((y+margin)*ch),round((x+1-margin)*cw),round((y+1-margin)*ch))).resize((64,64),NEAREST).convert('RGBA')
    for idx in indices: terrain.paste(tile,((idx%8)*64,(idx//8)*64))
ground('1795489559863',8,6,0,0,[0,2,4],.25) # neve de Asgard
ground('1795489559863',8,6,1,0,[1,3,5],.25)
ground('1795488945242',8,10,0,8,range(32,37),.17) # mármore do Santuário
ground('1795478143437',8,8,0,0,range(49,53),.06) # água
ground('1795490511297',8,7,0,4,range(61,65),.30) # basalto
ground('1795490511297',8,7,0,0,range(85,89),.30) # magma
ground('1795478143437',8,8,0,2,range(89,93),.08) # piso submarino
# Pavimento gerado para o santuário: uma placa completa com juntas nos limites.
marble=Image.open(SRC/'gerados/marmore_santuario.png').convert('RGBA')
marble=marble.crop((0,0,209,209)).resize((64,64),NEAREST)
for idx in range(32,37): terrain.paste(marble,((idx%8)*64,(idx//8)*64))
terrain.save(OUT/'mapa/terreno.png',optimize=True)
# Grama do Santuário (tile 166); os restantes biomas preservam seus índices.
biome=Image.open(OLD/'tiles/biome_tiles_64.png').convert('RGBA')
grass=Image.open(SRC/'gerados/grama_santuario.png').convert('RGBA').resize((64,64),NEAREST)
biome.paste(grass,((66%8)*64,(66//8)*64))
biome.save(OUT/'mapa/biomas.png',optimize=True)

# Remoção da malha quadriculada embutida: só região cinza conectada às bordas.
def remove_checker(im):
    arr=np.array(im.convert('RGB')); h,w=arr.shape[:2]; rgb=arr.astype(int)
    hi=rgb.max(2); lo=rgb.min(2)
    candidate=(hi-lo<16)&(lo>125)
    visited=np.zeros((h,w),dtype=bool); q=deque()
    for x in range(w):
        for y in (0,h-1):
            if candidate[y,x] and not visited[y,x]: visited[y,x]=True; q.append((y,x))
    for y in range(h):
        for x in (0,w-1):
            if candidate[y,x] and not visited[y,x]: visited[y,x]=True; q.append((y,x))
    while q:
        y,x=q.popleft()
        for yy,xx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1),(y-1,x-1),(y-1,x+1),(y+1,x-1),(y+1,x+1)):
            if 0<=yy<h and 0<=xx<w and candidate[yy,xx] and not visited[yy,xx]: visited[yy,xx]=True; q.append((yy,xx))
    return Image.fromarray(np.dstack((arr,np.where(visited,0,255).astype('uint8'))),'RGBA')

props=Image.open(OLD/'tiles/props_atlas_64.png').convert('RGBA')
def prop(prefix, cols, rows, x,y,index):
    im=source(prefix); cw=im.width/cols; ch=im.height/rows
    cell=im.crop((round(x*cw)+3,round(y*ch)+3,round((x+1)*cw)-3,round((y+1)*ch)-3))
    tile=remove_checker(cell).resize((64,64),NEAREST)
    # Linhas de grade e fragmentos da célula anterior presentes na fonte.
    if index in (24,25): tile.paste((0,0,0,0),(0,2,64,3))
    if index == 27: tile.paste((0,0,0,0),(0,0,64,3))
    if index == 49: tile.paste((0,0,0,0),(0,0,64,11))
    props.paste(tile,((index%8)*64,(index//8)*64))
# Objetos independentes (sem alterar a malha, colisão ou estruturas compostas).
for spec in [
 ('1795489559863',8,6,0,1,6),('1795489559863',8,6,4,1,7),
 ('1795489498328',8,7,6,3,38),('1795489498328',8,7,7,2,39),('1795489498328',8,7,0,2,43),('1795489498328',8,7,5,2,41),
 ('1795490511297',8,7,0,3,49),('1795490511297',8,7,0,1,52),
 ('1795489733867',7,4,6,2,50),('1795489733867',7,4,4,1,128),
 ('1795489616177',8,7,0,1,24),('1795489616177',8,7,1,1,25),('1795489616177',8,7,7,2,27),
]: prop(*spec)
# Objetos com fundo magenta (o tom da folha mista é mais escuro que o dos personagens).
def prop_magenta(prefix,cols,rows,x,y,index):
    im=source(prefix); cw=im.width/cols; ch=im.height/rows
    cell=im.crop((round(x*cw)+3,round(y*ch)+3,round((x+1)*cw)-3,round((y+1)*ch)-3))
    arr=np.array(cell); rgb=arr.astype(int); r,g,b=rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
    mask=(r>90)&(g<90)&(r>g*1.5)&(b>g*1.3)&((r-b)>35)
    tile=Image.fromarray(np.dstack((arr,np.where(mask,0,255).astype('uint8'))),'RGBA').resize((64,64),NEAREST)
    props.paste(tile,((index%8)*64,(index//8)*64))
for spec in [
    ('1795479514405',8,5,1,1,4), ('1795479514405',8,5,2,1,46),
    ('1795479514405',8,5,6,1,76), ('1795479514405',8,5,2,0,101),
    ('1795479514405',8,5,0,4,77), ('1795479514405',8,5,1,4,50),
]: prop_magenta(*spec)
# Um fragmento da muralha de Hades tem o formato de parede inteira 64 x 64.
wall=source('1795489287497'); cw=wall.width/8; ch=wall.height/4
cell=wall.crop((round(2*cw)+4,round(ch)+4,round(3*cw)-4,round(2*ch)-4)).resize((64,64),NEAREST).convert('RGBA')
props.paste(cell,((45%8)*64,(45//8)*64))
# Bandeira independente da sala do Grande Mestre.
hall=source('1795489016152')
cell=remove_checker(hall.crop((4,4,177,235))).resize((64,64),NEAREST)
props.paste(cell,((31%8)*64,(31//8)*64))

# A vila tem alfa original. Retira o halo translúcido de fundo, preservando os objetos.
def village(x,y,index):
    paths=list(SRC.rglob('1795489333250*'))
    im=Image.open(paths[0]).convert('RGBA'); cw=im.width/8; ch=im.height/6
    cell=im.crop((round(x*cw)+3,round(y*ch)+3,round((x+1)*cw)-3,round((y+1)*ch)-3))
    a=np.array(cell); alpha=a[:,:,3].astype(int); a[:,:,3]=np.clip((alpha-96)*255/125,0,255).astype('uint8')
    tile=Image.fromarray(a,'RGBA').resize((64,64),NEAREST)
    props.paste(tile,((index%8)*64,(index//8)*64))
for x,y,index in [(0,1,68),(6,0,70),(1,2,71),(0,0,107)]: village(x,y,index)
# Peças independentes da arena e ruínas cósmicas.
for spec in [('1795489086859',8,4,5,0,118),('1795489173909',10,9,6,7,92)]: prop(*spec)
# Uma moita de bambu de Rozan; o quadriculado escuro é retirado apenas a partir das bordas.
im=source('1795489935382').crop((797,205,912,317))
arr=np.array(im); rgb=arr.astype(int); spread=rgb.max(2)-rgb.min(2); bright=rgb.max(2)
candidate=(spread<12)&(bright<80)
h,w=candidate.shape; seen=np.zeros((h,w),dtype=bool); queue=deque()
for x in range(w):
    for y in (0,h-1):
        if candidate[y,x]: seen[y,x]=True; queue.append((y,x))
for y in range(h):
    for x in (0,w-1):
        if candidate[y,x] and not seen[y,x]: seen[y,x]=True; queue.append((y,x))
while queue:
    y,x=queue.popleft()
    for yy,xx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1),(y-1,x-1),(y-1,x+1),(y+1,x-1),(y+1,x+1)):
        if 0<=yy<h and 0<=xx<w and candidate[yy,xx] and not seen[yy,xx]: seen[yy,xx]=True; queue.append((yy,xx))
tile=Image.fromarray(np.dstack((arr,np.where(seen,0,255).astype('uint8'))),'RGBA').resize((64,64),NEAREST)
props.paste(tile,((113%8)*64,(113//8)*64))

# As imagens geradas são objetos individuais; removemos inclusive o magenta
# mais escuro do sombreamento no fundo. Não altera IDs nem colisões.
def generated_cutout(name):
    arr=np.asarray(Image.open(SRC/'gerados'/name).convert('RGB'))
    rgb=arr.astype(int); r,g,b=rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
    bg=(r>55)&(b>55)&(g<85)&(r>g*1.5)&(b>g*1.5)
    return Image.fromarray(np.dstack((arr,np.where(bg,0,255).astype('uint8'))),'RGBA')

tree=generated_cutout('arvore_oliveira.png')
tree=tree.crop(tree.getchannel('A').getbbox()).resize((64,64),NEAREST)
canopy=tree.copy(); canopy.paste((0,0,0,0),(0,38,64,64))
for idx,tile in [(29,tree),(30,canopy)]: props.paste(tile,((idx%8)*64,(idx//8)*64))
market=generated_cutout('mercado_rodorio.png')
market=market.crop(market.getchannel('A').getbbox()).resize((256,256),NEAREST)
market.save(OUT/'mapa/mercado.png',optimize=True)

props.save(OUT/'mapa/objetos.png',optimize=True)
print('Assets do remake preparados em',OUT)

# O relógio tem uma folha de 12 estados. O mapa atual usa imagem estática: preserva
# o primeiro estado (12 chamas), sem alterar eventos ou temporizadores do jogo.
clock=source('1795489056807')
cell=remove_checker(clock.crop((3,3,round(clock.width/6)-3,clock.height//2-3)))
canvas=Image.new('RGBA',(256,256))
cell=cell.resize((128,256),NEAREST)
canvas.alpha_composite(cell,(64,0))
canvas.save(OUT/'mapa/relogio.png',optimize=True)

# Doze templos: duas versões por signo no original. Usa a primeira de cada par.
temples=source('1795488762266')
atlas=Image.new('RGBA',(384*4,256*3))
for i in range(12):
    x=(i%4)*2; y=i//4; cw=temples.width/8; ch=temples.height/3
    cell=temples.crop((round(x*cw)+3,round(y*ch)+3,round((x+1)*cw)-3,round((y+1)*ch)-3))
    cell=remove_checker(cell).resize((200,256),NEAREST)
    atlas.alpha_composite(cell,((i%4)*384+92,(i//4)*256))
atlas.save(OUT/'mapa/templos.png',optimize=True)
