import { renderScene,themeOf,toCanvas } from './kami_ai_studio.js?v=192';
import { paintGrid } from './party-board.js?v=192';
import { worldCanvas } from './kami_world_assets.js?v=192';

const sets={
  castle:['neutro','sol','estrelas',['montanhas','castelo','floresta'],['nuvens']],
  mansion:['terror','lua_sangue','neblina',['mansao_assombrada','cemiterio','morcegos'],['nuvens']],
  city:['neutro','lua_crescente','chuva',['cidade','estrada'],['aurora']],
  snow:['natal','lua_cheia','neve',['montanhas_nevadas','floresta_pinheiros','cabana_luzes'],['aurora']],
  forest:['natal','lua','vaga_lumes',['montanhas','floresta','cabana'],['nuvens']],
  space:['neutro','planetas','estrelas',['espaco','nave'],['galaxia']],
  cinema:['neutro','nenhum','nenhum',['sala_cinema'],[]],
  dungeon:['terror','nenhum','nenhum',['masmorra'],[]],
};
function sheet(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  c.getContext('2d').imageSmoothingEnabled=false;
  return c;
}
export function partyScene(key,level=5,seed=7){
  const [theme,celestial,weather,silhouettes,skyFx]=sets[key]||sets.city;
  const raster=renderScene({celestial:{type:celestial,x:.69,y:.24},weather,silhouettes,skyFx,seed,intensity:.72},192,108,themeOf({theme}),((seed%17)-8)/9);
  const source=toCanvas(raster,1);
  const step=[16,10,6,3,1][level-1]||1;
  if(step===1)return source;
  const small=sheet(Math.ceil(192/step),Math.ceil(108/step));
  small.getContext('2d').drawImage(source,0,0,small.width,small.height);
  const c=sheet(192,108);c.getContext('2d').drawImage(small,0,0,192,108);
  return c;
}
function paragraph(g,text,x,y,width,rows=4){
  let s='';
  for(const char of text){
    if(g.measureText(s+char).width>width){
      if(--rows===0){g.fillText(s.slice(0,-1)+'…',x,y);return}
      const at=s.lastIndexOf(' '),split=at>6?at:s.length;
      g.fillText(s.slice(0,split),x,y);y+=32;s=s.slice(split).trimStart();
    }
    s+=char;
  }
  g.fillText(s,x,y);
}
export function artwork(kind,v,index=0){
  const entries=v.album||[];
  function drawing(grid){const c=sheet(32,32);paintGrid(c,grid);return c}
  if(kind==='sticker'){
    const c=sheet(512,512);
    c.getContext('2d').drawImage(drawing(entries[index]?.grid||v.grid),0,0,512,512);
    return c;
  }
  const poster=kind==='poster', c=sheet(960,poster?1200:174+Math.ceil(entries.length/2)*494);
  const g=c.getContext('2d');
  const ink='#1a1328',paper='#ffebc1',gold='#ffcf70';
  g.fillStyle=ink;g.fillRect(0,0,c.width,c.height);
  g.strokeStyle=gold;g.lineWidth=4;g.strokeRect(14,14,c.width-28,c.height-28);
  g.drawImage(worldCanvas({kind:'kami',expression:'celebrating'}),810,26,106,106);
  g.fillStyle=gold;g.font='bold 20px monospace';g.fillText('KAMIHUB   ✦   JOGOS DA KAMI',48,60);
  g.font='bold 38px monospace';g.fillStyle=paper;
  g.fillText(poster?'Crônicas da aventura':'Telefone Pixel',48,110);
  if(poster){
    g.drawImage(partyScene(v.scene||'castle',5,v.round*29),32,146,896,504);
    g.fillStyle=paper;g.fillRect(32,668,896,498);
    g.fillStyle=ink;g.font='bold 28px monospace';
    g.fillText((v.theme||'Jornada em grupo').slice(0,39),55,712);
    g.font='23px monospace';paragraph(g,v.comment||v.prompt,55,759,838,5);
    for(const [i,p] of v.players.entries()){
      g.fillStyle='#533343';
      g.fillText(p.name+'  ·  '+p.role+'  ·  '+p.hp+' HP',55,954+54*i,730);
    }
    g.drawImage(worldCanvas({kind:'d20',value:v.die||20}),795,988,108,108);
  }else for(const [i,entry] of entries.entries()){
    const x=36+454*(i%2),y=142+494*Math.floor(i/2);
    g.fillStyle=paper;g.fillRect(x,y,434,472);
    g.fillStyle=ink;g.font='bold 23px monospace';g.fillText((i+1)+' · '+entry.author,x+16,y+34,402);
    if(entry.grid){
      g.fillStyle='#211c36';g.fillRect(x+25,y+62,384,384);
      g.drawImage(drawing(entry.grid),x+25,y+62,384,384);
    }else{
      g.drawImage(worldCanvas({kind:'bubble'}),x+20,y+72,88,48);
      g.font='22px monospace';paragraph(g,entry.text,x+22,y+156,394,10);
    }
  }
  return c;
}
export function exportArt(kind,v,index,download){
  const c=artwork(kind,v,index);
  const name='KamiHub-'+({poster:'aventura',sticker:'figurinha',album:'tirinha'})[kind]+'.png';
  if(download)return download(c,name);
  c.toBlob(blob=>{
    if(!blob)return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=name;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  },'image/png');
}
