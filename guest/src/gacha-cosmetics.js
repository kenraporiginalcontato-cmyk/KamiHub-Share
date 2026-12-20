import { MACHINES, findItem } from './gacha-catalog.js?v=145';

const visible=['hat','frame','laser','stamp','jingle'];
const machine=key=>typeof key==='string' && Object.hasOwn(MACHINES,key);
export function validWear(p){
  return !!p && Object.getPrototypeOf(p)===Object.prototype && p.op==='wear' &&
    Object.keys(p).length===6 && visible.every(k=>Object.hasOwn(p,k)&&(p[k]===''||machine(p[k])));
}
export function wearOf(profile){
  const item=type=>{
    const key=profile?.equipped?.[type], selected=findItem(key);
    return selected?.type===type && profile.counts[key]>0 ? selected.machine : '';
  };
  return {op:'wear',...Object.fromEntries(visible.map(k=>[k,item(k)])),pad:item('pad'),weather:item('weather')};
}

// Cada grade é desenhada uma única vez por tema e reaproveitada a cada gesto.
const tips={
  natal:[
    '....w....','..w.w.w..','...www...','w...w...w','.wwwwwww.','w...w...w','...www...','..w.w.w..','....w....',
  ],
  terror:[
    '...www...','..wwwww..','.wwwwwww.','.wwkwkww.','.wrwwwrw.','.wwwkwww.','.wwwwwww.','.ww.w.ww.','.w.....w.',
  ],
  arcade:[
    '......www','.....wvw.','....wvw..','...wvw...','.ywww....','..yy.....','.p..y....','y........',
  ],
  cinema:[
    '.........','.ppp.ppp.','ppwwppprr','pwpprrrrr','ppprrrrrr','.prrrrrr.','..prrrr..','...prr...','....p....',
  ],
  aurora:[
    '.....y...','....ywy..','..yywwwyy','...ywwwy.','...yy.yy.','..p..y...','.p..p....','p.pp.....','pp.......',
  ],
};
const caps={
  natal:['....rrrr....','...rprrrr...','..rprrrrrr..','.rrr.rrrrrr.','.rr..rrrrrrr','www..wwwwwww','.w..wwwwwwww'],
  terror:['......vv....','.....vv.....','....vvv.....','...vvvvv....','..pppyppp...','.vvvvyvvvv..','vvvvvvvvvvvv'],
  arcade:['..vvvvvvvv..','.vppppppppv.','vp........pv','v..........v','cc........cc','cvv......vvc','cvv......vvc','cc........cc'],
  cinema:['wwwww..wwwww','wrrrwwwwcccw','wrprw..wcwcw','wrrrw..wcccw','wwwww..wwwww'],
  aurora:['.....y......','....ywy.....','y....y....y.','yy..yyy..yy.','y.yyvwvyy.y.','.yyyvvvyyy..','..yyyyyyy...'],
};
const palette={w:'#fff9ea',k:'#110b22',v:'#7447d2',r:'#e03159',p:'#ff98b6',c:'#46e1ff',y:'#ffc846'};
const cache=new Map();
function sprite(kind,style){
  const key=kind+style;
  if(cache.has(key))return cache.get(key);
  const lines=(kind==='cap'?caps:tips)[style],canvas=document.createElement('canvas');
  canvas.width=lines[0].length+2;canvas.height=lines.length+2;
  const g=canvas.getContext('2d');
  for(const border of [true,false])lines.forEach((line,y)=>[...line].forEach((part,x)=>{
    if(part==='.')return;
    g.fillStyle=border?palette.k:palette[part];
    if(border)g.fillRect(x,y,3,3);
    else g.fillRect(x+1,y+1,1,1);
  }));
  const result=kind==='cap'?'url("'+canvas.toDataURL()+'")':canvas;
  cache.set(key,result);
  return result;
}
let current=null;
export function getStudioStamp(id){
  const key=current?.wear(id)?.stamp;
  return key ? findItem(key+'-stamp') : null;
}
export function drawTip(g,x,y,peerId){
  const laser=current?.wear(peerId)?.laser;
  if(!laser || !g?.drawImage)return false;
  const img=sprite('tip',laser);
  g.drawImage(img,x-img.width,y-img.height,img.width*2,img.height*2);
  return true;
}

const notes={
  natal:[76,79,83,88],terror:[64,67,61,58],arcade:[64,71,76,83],cinema:[60,65,69,72],aurora:[69,76,81,88],
};
function attr(el,key,value){
  if(value){if(el.getAttribute(key)!==value)el.setAttribute(key,value)}
  else el.removeAttribute(key);
}

export function mountCosmetics(ctx){
  const root=document.documentElement, client=ctx.getClient();
  const remote=new Map(), visited=new Set();
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const state=()=>wearOf(ctx.profile.get('gacha'));
  let own=state(),audio,last=-Infinity,stopped=false;
  const owner={wear:id=>!id||id==='local'||id==='self'||id===client.localPeerId?own:remote.get(id)};
  current=owner;
  const weather=document.createElement('div');
  weather.id='gg-weather';
  weather.hidden=true;
  weather.setAttribute('aria-hidden','true');
  for(let i=0;i<14;i++){
    const pixel=document.createElement('i');
    pixel.style.left=((i*43+7)%100)+'%';
    pixel.style.animationDelay=(-i*1.07)+'s';
    pixel.style.animationDuration=(7+i%5)+'s';
    weather.append(pixel);
  }
  document.body.append(weather);
  const quiet=()=>ctx.isEco()||ctx.busy()||document.hidden;
  function silence(){
    const a=audio;audio=null;
    if(a && a.state!=='closed')a.close().catch(()=>{});
  }
  function jingle(key){
    // Sem contexto compartilhado com o microfone, mixer, stream ou TTS.
    if(!machine(key)||quiet()||ctx.isQuiet()||!window.AudioContext||performance.now()-last<1200)return;
    if(navigator.userActivation && !navigator.userActivation.hasBeenActive)return;
    last=performance.now();
    silence();
    try{
      const a=audio=new AudioContext();
      if(a.state!=='running'){silence();return}
      const t=a.currentTime;
      notes[key].forEach((n,i)=>{
        const note=a.createOscillator(),volume=a.createGain(),start=t+.079*i;
        note.type='square';
        note.frequency.value=440*2**((n-69)/12);
        volume.gain.setValueAtTime(0,start);
        volume.gain.linearRampToValueAtTime(.018,start+.005);
        volume.gain.linearRampToValueAtTime(0,start+.095);
        note.connect(volume).connect(a.destination);
        if(i===3)note.onended=()=>{if(audio===a)silence()};
        note.start(start);note.stop(start+.097);
      });
    }catch{silence()}
  }
  const selector='#user-avatar-btn,[data-gg-peer]';
  function decorate(el,clear=false){
    const id=el.dataset.ggPeer;
    const wear=clear||(id===''&&el.id!=='user-avatar-btn')?null:owner.wear(id);
    attr(el,'data-gg-frame',wear?.frame);
    attr(el,'data-gg-hat',wear?.hat);
    if(wear?.hat)el.style.setProperty('--gg-cap',sprite('cap',wear.hat));
    else el.style.removeProperty('--gg-cap');
  }
  function update(){document.querySelectorAll(selector).forEach(el=>decorate(el))}
  const observer=new MutationObserver(changes=>{
    for(const c of changes)for(const el of c.addedNodes){
      if(el.nodeType!==1)continue;
      if(el.matches(selector))decorate(el);
      el.querySelectorAll(selector).forEach(v=>decorate(v));
    }
  });
  for(const id of ['acl-list','chat-messages','guest-chat-log','guest-peers-list']){
    const target=document.getElementById(id);
    if(target)observer.observe(target,{childList:true});
  }
  const send=id=>{
    const {weather,pad,...publicItems}=own;
    return ctx.send(publicItems,id);
  };
  function refresh(){
    if(stopped)return;
    const idle=quiet();
    const pause=idle||motion.matches;
    if((idle||ctx.isQuiet())&&audio)silence();
    attr(root,'data-gg-still',pause?'1':'');
    attr(weather,'data-sky',own.weather);
    const hidden=!own.weather||idle;
    if(weather.hidden!==hidden)weather.hidden=hidden;
    let dirty=false;
    for(const id of remote.keys())if(!client.peers.has(id)){
      remote.delete(id);dirty=true;
    }
    if(dirty)update();
  }
  function apply(){
    attr(root,'data-gg-pad',own.pad);
    update();refresh();
  }
  function receive(peer,p){
    if(stopped||!validWear(p)||!peer?.id||client.peers.get(peer.id)!==peer||peer.closed)return false;
    remote.set(peer.id,{...p});
    update();
    if(!visited.has(peer.id)){
      if(visited.size<128)visited.add(peer.id);
      // Os dois lados habilitam som ao equipar um jingle.
      if(own.jingle&&p.jingle&&visited.size<128)jingle(p.jingle);
    }
    return true;
  }
  const unsubscribe=ctx.profile.subscribe(section=>{
    if(section!=='gacha'||stopped)return;
    const next=state();
    if(JSON.stringify(own)===JSON.stringify(next))return;
    own=next;
    apply();
    send();
  });
  const options={signal:ctx.signal};
  document.addEventListener('visibilitychange',refresh,options);
  motion.addEventListener('change',refresh,options);
  apply();
  if(own.jingle)jingle(own.jingle);
  return {
    refresh,sync:send,receive,
    equip(id){
      const item=findItem(id);
      if(item?.type==='jingle'&&item.machine===own.jingle)jingle(own.jingle);
    },
    destroy(){
      stopped=true;
      silence();unsubscribe();observer.disconnect();weather.remove();
      if(current===owner){
        current=null;
        root.removeAttribute('data-gg-pad');
        root.removeAttribute('data-gg-still');
        document.querySelectorAll(selector).forEach(el=>decorate(el,true));
      }
      remote.clear();visited.clear();
    },
  };
}
