#!/usr/bin/env node
/**
 * Gera as barras de skills de 6 espaços (assets/ui/skill_bar6_<tema>.png) a partir das
 * artes originais de 12 espaços: mantém as janelas 1-2, 6-7 (ornamento central) e 11-12.
 * Pégaso: renumera os números gravados na arte para 1..6. Andrômeda: recoloca o ornamento
 * central inteiro (as asas passam da largura de 2 janelas).
 * Uso: npm i --no-save pngjs && node scripts/build_skill_bar6.js
 * Imprime as margens (%) das janelas para css/desktop.css.
 */
"use strict";
const { PNG } = require("pngjs");
const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "..", "web-export", "assets", "ui") + path.sep;
const out={};
for(const n of ['pegasus','dragon','cygnus','andromeda','phoenix']){
  const p=PNG.sync.read(fs.readFileSync(DIR+`skill_bar_${n}.png`));
  const W=p.width,H=p.height,y=Math.floor(H*0.55);
  const runs=[];let s=-1;
  for(let x=0;x<W;x++){const a=p.data[(y*W+x)*4+3];if(a<20){if(s<0)s=x;}else if(s>=0){runs.push([s,x-1]);s=-1;}}
  if(s>=0)runs.push([s,W-1]);
  const win=runs.filter(r=>r[1]-r[0]>25 && r[0]>0 && r[1]<W-1);
  if(win.length!==12) throw new Error(n+' windows '+win.length);
  const div=(i)=>Math.round((win[i-1][1]+win[i][0])/2); // divisor entre W_i e W_{i+1} (1-based)
  const segs=[[0,div(2)],[div(5),div(7)],[div(10),W]];
  const NW=segs.reduce((a,[x0,x1])=>a+x1-x0,0);
  const o=new PNG({width:NW,height:H});
  let ox=0;const map=[];
  for(const [x0,x1] of segs){PNG.bitblt(p,o,x0,0,x1-x0,H,ox,0);map.push([x0,ox]);ox+=x1-x0;}
  const tx=(x)=>{for(let i=segs.length-1;i>=0;i--){if(x>=segs[i][0])return x-segs[i][0]+map[i][1];}};
  const kept=[1,2,6,7,11,12];
  // Ornamento central de baixo: cola a faixa original inteira (abaixo das janelas) centrada,
  // para não cortar as asas/gemas que passam da largura de 2 janelas.
  const cx=Math.floor((win[0][0]+win[0][1])/2);
  let wb=y; while(wb<H-1 && p.data[((wb+1)*W+cx)*4+3]<20) wb++;
  const c=div(6), oc=tx(c);
  const half=Math.min(c-win[0][0], oc-tx(win[0][0]), 95);
  if (n === "andromeda") PNG.bitblt(p,o,c-half,wb+1,half*2,H-wb-1,oc-half,wb+1);
  if(n==='pegasus'){
    // Números gravados na arte (topo esquerdo de cada janela): renumera 1..6
    kept.forEach((k,i)=>{ if(k===i+1) return;
      const src=win[i][0]-8, dst=tx(win[k-1][0])-8;
      PNG.bitblt(p,o,src,0,28,13,dst,0);
    });
  }
  fs.writeFileSync(DIR+`skill_bar6_${n}.png`,PNG.sync.write(o));
  const nw=kept.map(k=>[tx(win[k-1][0]),tx(win[k-1][1])]);
  out[n]={w:NW,h:H,left:(nw[0][0]/NW*100).toFixed(2),right:((NW-1-nw[5][1])/NW*100).toFixed(2),wins:nw};
}
console.log(JSON.stringify(out,null,0));
