import { renderWorld } from './kami_world_assets.js?v=141';
import { PALETTE } from './party-board.js?v=141';
import { fold } from './party-rules.js?v=141';

const colors=PALETTE.map(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));
function nearest(r,g,b){
  let pick=0,distance=Infinity;
  colors.forEach(([rr,gg,bb],index)=>{
    const delta=(r-rr)**2+(g-gg)**2+(b-bb)**2;
    if(delta<distance){pick=index;distance=delta}
  });
  return pick.toString(16);
}
export function kamiPhrase(theme,randomIndex){
  const t=fold(theme);
  if(/terror|escuro|susto/.test(t))return 'Um morcego com medo do escuro';
  if(/natal|inverno|neve/.test(t))return 'Um pinguim de gorro no sol';
  return ['Um coelhinho coroado pela Lua','A pipoca que fugiu do cinema','Um gato disfarçado de raposa',
    'Uma estrela que dormiu no sofá','Um balde de pipoca com asas'][randomIndex(5)];
}

// Em uma dupla a Kami também desenha. A grade é enviada sem a frase que a originou.
export function kamiSketch(text){
  const t=fold(text);
  let n=0;
  for(const c of t)n=(n*31+c.codePointAt(0))>>>0;
  const species=/coelh|bunny|cenoura/.test(t)?'bunny':/morceg|vampir/.test(t)?'bat':/pingu|neve/.test(t)?'penguin':
    /gato|gatinh|felino/.test(t)?'cat':/raposa/.test(t)?'fox':['penguin','cat','bunny','fox','bat'][n%5];
  const accessory=/rei|rainha|coroa/.test(t)?'crown':/natal|frio/.test(t)?'hat':/terror|noite|susto/.test(t)?'lantern':
    ['bow','crown','hat','lantern','none'][n%5];
  const action=/sono|dormi/.test(t)?'sleeping':/fome|comer|comendo/.test(t)?'eating':/susto|medo/.test(t)?'scared':'happy';
  const recipe=/cinema|pipoca|filme/.test(t)?{kind:'popcorn'}:
    /carta|amor|correio/.test(t)?{kind:'envelope'}:
    /dado|rpg/.test(t)?{kind:'d20',value:1+n%20}:
    /gacha|maquina/.test(t)?{kind:'machine'}:{kind:'pet',species,action,accessory};
  const {data,w,h}=renderWorld({...recipe,theme:/terror|sangue|assombr/.test(t)?'terror':'natal',frame:n%4});
  const step=Math.max(w,h)/32;
  const cells=Array(1024).fill('.');
  for(let y=0;y<32;y++)for(let x=0;x<32;x++){
    const u=Math.floor((x-15.5)*step+w/2),v=Math.floor((y-15.5)*step+h/2);
    if(u<0||u>=w||v<0||v>=h)continue;
    const i=(v*w+u)*4;
    if(data[i+3])cells[y*32+x]=nearest(data[i],data[i+1],data[i+2]);
  }
  return cells.join('');
}
