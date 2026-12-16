import { liveCast, performanceAt, fourthWall, blocking } from './live-cast.js?v=131';
import { drawLook } from './wardrobe-art.js?v=131';
import { climateById } from './climates.js?v=131';

const pref='kamihub.live.enabled';
const el=(tag,cls,text)=>{
  const node=document.createElement(tag);
  if(tag==='button')node.type='button';
  node.className=cls;
  if(text)node.textContent=text;
  return node;
};
function asset(name) {
  const url=new URL('../assets/live-room/'+name+'.png',import.meta.url);
  if(url.pathname.startsWith('/web-guest/assets/')&&document.getElementById('stage-container'))
    url.pathname=url.pathname.replace('/web-guest/', '/guest/');
  return 'url("'+url.href+'")';
}
function set(node,key,val) {
  if(node.dataset[key]!==val)node.dataset[key]=val;
}
function player(actor) {
  const button=el('button','lr-actor');
  button.dataset.target=actor.target;
  button.setAttribute('aria-label','Fazer carinho em '+actor.name);
  const body=el('canvas','lr-player');
  const furniture=el('span','lr-seat');
  const food=el('span','lr-snack');
  const emote=el('span','lr-emote');
  for(const decor of [food,furniture,emote])decor.setAttribute('aria-hidden','true');
  button.append(furniture,body,food,emote);
  return {actor,button,body,food,furniture,emote};
}

// Um relógio por sala. O conteúdo do vídeo nunca é lido nem redesenhado.
export function mountLiveStage(ctx) {
  const {signal,profile,stage,modal}=ctx;
  const html=document.documentElement;
  const idle=document.getElementById(ctx.desktop?'stage-idle-card':'guest-waiting-overlay');
  const preview=document.getElementById('source-dialog');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const room=el('div','live-room');
  room.id='live-room';
  const nameplate=el('div','lr-sign');
  const ensemble=el('div','lr-cast');
  const bubble=el('div','lr-speech');
  const speaker=el('span','lr-name'),words=el('span','lr-text');
  bubble.append(speaker,words);
  bubble.hidden=true;
  const view=el('button','lr-toggle','👀 Ver Palco Vivo');
  view.id='live-view';
  view.setAttribute('aria-expanded','false');
  view.setAttribute('aria-controls',room.id);
  room.append(nameplate,ensemble,bubble);
  room.hidden=view.hidden=true;
  stage.append(room,view);

  const controls=el('div','lr-controls');
  const label=el('label','lr-enable');
  const enabled=el('input','lr-input');
  enabled.type='checkbox';
  enabled.id='live-enabled';
  enabled.setAttribute('role','switch');
  enabled.checked=true;
  try{enabled.checked=localStorage.getItem(pref)!=='0'}catch{}
  label.append(enabled,'Palco Vivo');
  const visit=el('button','lr-visit','Ver palco');
  const ask=el('button','lr-ask','Criar falas com IA');
  ask.title='Pedir novas falas para o Palco e a Loja. Só o clima será enviado à Kami.';
  controls.append(label,visit);
  if(ctx.desktop)controls.append(ask);
  let expanded=false,playing=false,disposed=false,dirty=true,resize=true;
  let crew=[],layout=[],width=0,height=0,scene,elapsed=0,since=0,timer;
  let contact=null,lastHover=-Infinity,request,lines,shopIndex=0,decoration,custom;
  const now=()=>elapsed+(playing?performance.now()-since:0);
  const currentScene=()=>climateById(html.dataset.diorama)||climateById(ctx.getTheme()==='terror'?'terror':'natal-classico');
  function blocked(){
    return !enabled.checked||!!preview?.open||document.hidden||!!document.fullscreenElement||
      html.dataset.weatherPaused==='true'||ctx.busy()||ctx.videoActive()||ctx.isEco()||
      idle?.classList.contains('hidden')||ctx.stageUnavailable?.();
  }
  function roster(){
    const cast=liveCast(profile,ctx.petItems());
    dirty=false;
    if(JSON.stringify(cast)===JSON.stringify(crew.map(c=>c.actor)))return;
    crew=cast.map(player);
    ensemble.replaceChildren(...crew.map(c=>c.button));
    resize=true;
    contact=null;
  }
  function measure(){
    const bounds=stage.getBoundingClientRect();
    width=stage.clientWidth;
    height=stage.clientHeight;
    const panel=ctx.desktop?idle:idle?.firstElementChild;
    const free=!expanded&&panel?bounds.bottom-panel.getBoundingClientRect().bottom-6:height;
    layout=blocking(width,height,crew.length,expanded,Math.max(0,free));
    ensemble.hidden=!expanded&&(free<30||html.dataset.decoration==='clean');
    layout.forEach(({size,row},i)=>{
      const {button}=crew[i];
      button.style.width=size+'px';
      button.style.zIndex=String(row+1);
    });
    resize=false;
  }
  function speak(note){
    if(!note||!expanded||ensemble.hidden){
      if(!bubble.hidden)bubble.hidden=true;
      return;
    }
    const {actor,x,text,kind}=note;
    const safeY=Math.round(Math.min(...layout.map(p=>p.y-p.size*1.12)));
    const key=JSON.stringify([actor.target,text,x,safeY,width,height]);
    if(key===bubble.last&&!bubble.hidden)return;
    bubble.last=key;
    const w=Math.min(300,width-16);
    const left=Math.max(8,Math.min(x-w/2,width-w-8));
    speaker.textContent=actor.name;
    words.textContent=text;
    set(bubble,'kind',kind);
    bubble.style.width=w+'px';
    bubble.style.left=Math.round(left)+'px';
    bubble.style.setProperty('--at',Math.max(12,Math.min(w-22,x-left))+'px');
    bubble.style.bottom=Math.max(6,Math.min(height-115,height-safeY+10))+'px';
    bubble.hidden=false;
  }

  function pose(c,place,i,t,still){
    const {actor,button,body,food,furniture,emote}=c;
    const beat=performanceAt(t,i,crew.length,scene.id,still);
    const touched=contact?.index===i;
    const action=touched?contact.kind:beat.action;
    const seat=action==='seat'||action==='nap';
    const phase=beat.progress*2*Math.PI;
    const step=Math.floor(t/145);
    const jump=touched&&!still?Math.max(0,Math.sin((t-contact.at)*.012))*Math.max(0,1-(t-contact.at)/770):0;
    const stride=action==='walk'?Math.sin(phase)*(i%2?1:-1):0;
    const {size}=place;
    let x=place.x+stride*place.reach,y=place.y;
    if(action==='scared')x+=Math.sin(t/39)*size*.023;
    if(seat)y-=size*.16;
    if(action==='walk'||action==='talk'||action==='eat')y-=size*(step%2)*.023;
    y-=jump*size*.16;
    x=Math.round(x);y=Math.round(y);
    const partner=layout[i===beat.lead?beat.second:beat.lead];
    const facing=action==='walk'?Math.cos(phase)*(i%2?1:-1)<0:
      (action==='talk'||action==='listen')&&partner.x<place.x;
    const pet=!!actor.subject.species;
    const mood=({nap:'sleeping',eat:'eating',scared:'scared',pet:'happy',talk:'happy'})[action]||'idle';
    const frame=still?0:Math.floor(t/420)%4;
    const paint=pet?scene.id+'/'+mood+'/'+frame:'plush';
    if(c.paint!==paint){
      drawLook(body,{...actor.subject,theme:scene.id==='terror'?'terror':'natal',action:mood,frame},actor.look);
      c.paint=paint;
    }
    set(button,'action',action);
    set(button,'face',facing?'left':'right');
    if(seat){
      const prop=action==='nap'||!beat.chair?'pillow':'chair';
      if(c.prop!==prop){furniture.style.backgroundImage=asset(prop);c.prop=prop}
    }
    if(action==='eat'){
      if(food.dataset.food!==beat.food){
        food.dataset.food=beat.food;
        food.style.backgroundImage=asset(beat.food==='ramen'?'snack-ramen':beat.food);
      }
      set(button,'bite',String(step%5<2));
    }
    const symbol=({nap:'Zzz',scared:'!',pet:'♥',hover:'♪'})[action]||'';
    if(emote.textContent!==symbol)emote.textContent=symbol;
    if(symbol)set(emote,'up',String(!still&&Math.floor(t/370)%2===0));
    if(c.x!==x||c.y!==y||c.size!==size){
      button.style.transform='translate('+Math.round(x-size/2)+'px,'+(y-size)+'px)';
      c.x=x;c.y=y;c.size=size;
    }
    if(!touched&&(still||contact)){set(button,'speaking','no');return}
    const user=ctx.getClient()?.displayName;
    let text=beat.speech,kind='chat';
    if(touched){
      kind=action;
      text=action==='hover'?'Vi esse cursor passando de fininho!':
        Object.keys(actor.look).length?fourthWall(actor,user,1,t):'Mais um carinho e eu derreto!';
    }else if(action==='front'){
      kind='fourth';
      text=lines?.stage?.length&&beat.number%2 ? lines.stage[Math.floor(beat.number/2)%lines.stage.length]:
        fourthWall(actor,user,lines?.stage?.length?Math.floor(beat.number/2):beat.number,t);
    }
    set(button,'speaking',text&&expanded?'yes':'no');
    if(text)return {text,kind,x,actor};
  }

  function tick(){
    clearTimeout(timer);timer=undefined;
    if(!playing)return;
    if(blocked()||modal.open){refresh();return}
    if(dirty)roster();
    if(resize)measure();
    const t=now(),still=reduce.matches;
    if(contact&&t>=contact.until)contact=null;
    let note;
    if(!ensemble.hidden&&layout.length){
      for(let i=0;i<crew.length;i++)note=pose(crew[i],layout[i],i,t,still)||note;
    }
    speak(note);
    if(ensemble.hidden||!layout.length)return;
    if(still){if(contact)timer=setTimeout(tick,Math.ceil(contact.until-t));return}
    timer=setTimeout(tick,expanded&&html.dataset.decoration!=='subtle'?60:130);
  }
  function freeze(){
    if(playing)elapsed=now();
    playing=false;
    clearTimeout(timer);timer=undefined;
  }
  function fold(value){
    if(expanded===value)return;
    expanded=value;
    stage.classList.toggle('live-open',value);
    view.textContent=value?'‹ Voltar à sala':'👀 Ver Palco Vivo';
    view.setAttribute('aria-expanded',String(value));
    resize=true;
    contact=null;
  }
  function refresh(){
    if(disposed)return;
    const stop=blocked();
    if(visit.disabled!==!!stop)visit.disabled=!!stop;
    if(!request && ask.disabled!==!!stop)ask.disabled=!!stop;
    const next=currentScene();
    if(decoration!==html.dataset.decoration){
      decoration=html.dataset.decoration;resize=true;
    }
    const personal=html.dataset.clima==='custom';
    if(next!==scene||personal!==custom||stop)request?.abort();
    if(next!==scene||personal!==custom){
      custom=personal;
      scene=next;lines=null;
      resize=true;
      nameplate.textContent=custom?'Meu Clima':scene.title;
      room.dataset.scene=scene.id;
      room.style.setProperty('--lr-wall',asset(scene.id));
      room.style.setProperty('--lr-light',scene.accent);
    }
    if(stop){
      if(playing)freeze();
      if(ctx.videoActive()||idle?.classList.contains('hidden')||!enabled.checked||ctx.stageUnavailable?.())fold(false);
      if(!room.hidden){
        room.hidden=view.hidden=true;
        stage.classList.remove('live-active');
      }
      return;
    }
    if(room.hidden){
      room.hidden=view.hidden=false;
      stage.classList.add('live-active');
      resize=true;
    }
    if(modal.open){freeze();return}
    if(!playing){since=performance.now();playing=true;resize=true}
    if(dirty||resize)tick();
  }
  function interact(index,kind){
    const t=now();
    contact={index,kind,at:t,until:t+(kind==='pet'?2600:1550)};
    lastHover=t;
    tick();
  }
  const on=(node,event,fn,capture=false)=>node.addEventListener(event,fn,{signal,capture});
  on(ensemble,'click',e=>{
    const i=crew.findIndex(c=>c.button.contains(e.target));
    if(playing&&i>=0)interact(i,'pet');
  });
  on(stage,'pointermove',e=>{
    if(!playing||e.pointerType==='touch'||contact||now()-lastHover<4500||ensemble.hidden||reduce.matches)return;
    const rect=stage.getBoundingClientRect();
    const index=crew.findIndex(c=>Math.hypot(c.x+rect.left-e.clientX,c.y-c.size*.48+rect.top-e.clientY)<c.size*.6);
    if(index>=0)interact(index,'hover');
  });
  on(view,'click',()=>{fold(!expanded);refresh()});
  on(document,'keydown',e=>{
    if(e.key==='Escape'&&expanded&&playing&&!document.querySelector('dialog[open]')){
      fold(false);refresh();view.focus({preventScroll:true});
    }
  });
  on(visit,'click',()=>{
    if(blocked())return;
    modal.close();ctx.closeToolbar();ctx.closeDrawer?.();
    fold(true);refresh();view.focus({preventScroll:true});
  });
  on(enabled,'change',()=>{
    try{localStorage.setItem(pref,enabled.checked?'1':'0')}catch{}
    refresh();
  });
  on(ask,'click',async()=>{
    if(request||blocked())return;
    const controller=request=new AbortController();
    ask.disabled=true;ask.textContent='Kami está pensando…';
    try{
      const {requestStageLines,isLocalStageLines}=await import('./stage-assistant.js?v=131');
      if(controller.signal.aborted)return;
      const result=await requestStageLines({climate:scene.id,signal:controller.signal});
      if(controller.signal.aborted)return;
      if(!result?.stage?.length||!result?.shop?.length)throw Error();
      lines=result;shopIndex=0;
      ctx.notify(isLocalStageLines(result,scene.id)?'Sem resposta da IA. Usando as falas locais.':'Falas novas para o Palco e a Loja neste clima!');
    }catch{
      if(!controller.signal.aborted)ctx.notify('A Kami está offline. As falas locais continuam disponíveis.');
    }finally{
      request=null;
      if(!disposed){ask.disabled=!!blocked();ask.textContent='Criar falas com IA'}
    }
  });
  const unsub=profile.subscribe(section=>{
    if(['wardrobe','shelf','pet','gacha'].includes(section)){dirty=true;refresh()}
  });
  const observer=new MutationObserver(refresh);
  observer.observe(html,{attributes:true,attributeFilter:['data-diorama','data-tema','data-clima','data-decoration','data-weather-paused']});
  if(preview)observer.observe(preview,{attributes:true,attributeFilter:['open']});
  observer.observe(modal,{attributes:true,attributeFilter:['open']});
  if(idle)observer.observe(idle,{attributes:true,attributeFilter:['class','hidden','data-idle']});
  const resized=new ResizeObserver(()=>{resize=true;if(playing)refresh()});
  resized.observe(stage);
  if(idle)resized.observe(ctx.desktop?idle:idle.firstElementChild);
  on(reduce,'change',()=>{resize=true;refresh()});
  on(document,'fullscreenchange',refresh);
  on(document,'visibilitychange',refresh);
  on(window,'pagehide',freeze);
  on(window,'pageshow',refresh);
  refresh();
  return {controls,refresh,shopLine:()=>lines?.shop?.[shopIndex++%lines.shop.length],
    destroy(){
      disposed=true;request?.abort();freeze();unsub();observer.disconnect();resized.disconnect();
      stage.classList.remove('live-active','live-open');
      view.remove();room.remove();controls.remove();
    }};
}
