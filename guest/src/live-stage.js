import { liveCast, fourthWall } from './live-cast.js?v=143';
import { floorPlan, createRoom, advanceRoom, callPet, greet, perspective, poseAt, speech } from './live-motion.js?v=143';
import { drawLook } from './wardrobe-art.js?v=143';
import { climateById } from './climates.js?v=143';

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
  if(actor.subject.species)button.dataset.pet='true';
  button.setAttribute('aria-label','Fazer carinho em '+actor.name);
  const body=el('canvas','lr-player');
  const furniture=el('span','lr-seat');
  const food=el('span','lr-snack');
  const emote=el('span','lr-emote');
  for(const decor of [food,furniture,emote])decor.setAttribute('aria-hidden','true');
  const dust=el('span','lr-dust');
  dust.setAttribute('aria-hidden','true');
  button.style.setProperty('--foot',actor.subject.species?'75%':actor.subject.recipe?'91.25%':'90%');
  button.append(furniture,dust,body,food,emote);
  return {actor,button,body,food,furniture,emote};
}

// Um relógio por sala. O conteúdo do vídeo nunca é lido nem redesenhado.
export function mountLiveStage(ctx) {
  const {signal,profile,stage,modal}=ctx;
  const html=document.documentElement;
  const idle=document.getElementById(ctx.desktop?'stage-idle-card':'guest-waiting-overlay');
  const preview=document.getElementById('source-dialog');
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
  let crew=[],world,width=0,height=0,scene,elapsed=0,since=0,timer;
  let lastHover=-Infinity,request,lines,shopIndex=0,decoration,custom;
  let away=false;
  const currentScene=()=>climateById(html.dataset.diorama)||climateById(ctx.getTheme()==='terror'?'terror':'natal-classico');
  const idleHidden=()=>idle?.hidden||idle?.classList.contains('hidden');
  function blocked(){
    return away||!enabled.checked||!!preview?.open||document.hidden||!!document.fullscreenElement||
      html.dataset.weatherPaused==='true'||ctx.busy()||ctx.videoActive()||ctx.isEco()||
      idleHidden()||ctx.stageUnavailable?.();
  }
  function roster(){
    const cast=liveCast(profile,ctx.petItems());
    dirty=false;
    if(JSON.stringify(cast)===JSON.stringify(crew.map(c=>c.actor)))return;
    crew=cast.map(player);
    ensemble.replaceChildren(...crew.map(c=>c.button));
    resize=true;
    world=null;
  }
  function measure(){
    const bounds=stage.getBoundingClientRect();
    width=stage.clientWidth;
    height=stage.clientHeight;
    const panel=ctx.desktop?idle:idle?.firstElementChild;
    const free=!expanded&&panel?bounds.bottom-panel.getBoundingClientRect().bottom-6:height;
    const floor=floorPlan(width,height,crew.length,expanded,free);
    ensemble.hidden=!floor||(!expanded&&html.dataset.decoration==='clean');
    if(!ensemble.hidden&&(!world||JSON.stringify(world.floor)!==JSON.stringify(floor))){
      world=createRoom(floor,crew.length,scene.id);
      for(const c of crew)c.button.style.width=floor.size+'px';
    }
    resize=false;
  }
  function speak(note){
    if(!note||!expanded||ensemble.hidden){
      if(!bubble.hidden)bubble.hidden=true;
      return;
    }
    const {actor,x,text,kind}=note;
    const safeY=Math.round(world.floor.top-world.floor.size*1.08);
    const key=JSON.stringify([kind,actor.target,text,x,safeY,width,height]);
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

  function pose(c,a,t,speaking){
    const {actor,button,body,food,furniture,emote}=c;
    const {action,face}=a;
    const {size}=world.floor;
    const depth=perspective(world.floor,a.y);
    const step=Math.floor(t/145);
    const mood=action==='chat'&&scene.id==='terror'?'scared':
      ({nap:'sleeping',eat:'eating',play:'happy',pet:'happy',chat:'happy',hover:'happy'})[action]||'idle';
    const frame=Math.floor(t/420)%4;
    const mirrorTag=actor.subject.recipe&&face==='left';
    const paint=actor.subject.species?scene.id+'/'+mood+'/'+frame:mirrorTag?'reverse':'plush';
    if(c.paint!==paint){
      drawLook(body,{...actor.subject,theme:scene.id==='terror'?'terror':'natal',action:mood,frame},actor.look);
      if(mirrorTag){
        // A etiqueta da forja continua legível quando a pelúcia olha à esquerda.
        const ink=body.getContext('2d');
        ink.save();
        ink.translate(110,0);ink.scale(-1,1);
        ink.drawImage(body,48,64,14,5,48,64,14,5);
        ink.restore();
      }
      c.paint=paint;
    }
    set(button,'action',action);
    set(button,'face',face);
    set(button,'speaking',speaking?'yes':'no');
    if(action==='seat'||action==='nap'){
      const prop=action==='nap'||!a.chair?'pillow':'chair';
      if(c.prop!==prop){furniture.style.backgroundImage=asset(prop);c.prop=prop}
    }
    if(action==='eat'){
      if(food.dataset.food!==a.food){
        food.dataset.food=a.food;
        food.style.backgroundImage=asset(a.food==='ramen'?'snack-ramen':a.food);
      }
      set(button,'bite',String(step%5<2));
    }
    const symbol=mood==='scared'?'!':({nap:'Zzz',pet:'♥',hover:'♪',play:'✦'})[action]||'';
    if(emote.textContent!==symbol)emote.textContent=symbol;
    if(symbol)set(emote,'up',String(Math.floor(t/370)%2===0));

    const x=Math.round(a.x),y=Math.round(a.y);
    if(c.x!==x||c.y!==y||c.size!==size||c.depth!==depth){
      button.style.transform='translate('+Math.round(x-size/2)+'px,'+(y-size)+'px) scale('+depth.toFixed(3)+')';
      button.style.zIndex=String(y);
      c.x=x;c.y=y;c.size=size;c.depth=depth;
    }
    const pose=poseAt(a,world.time);
    const transform='translateY('+(-100*pose.lift).toFixed(2)+'%) rotate('+pose.tilt.toFixed(2)+'deg) scale('+
      (face==='left'?-pose.sx:pose.sx).toFixed(3)+','+pose.sy.toFixed(3)+')';
    if(c.transform!==transform){
      body.style.transform=transform;
      c.transform=transform;
    }
    const shadow=pose.shadow.toFixed(2);
    if(c.shadow!==shadow){button.style.setProperty('--shadow',shadow);c.shadow=shadow}
    set(button,'dust',String(pose.dust));
  }

  function caption(line){
    const c=crew[line.index],actor=c.actor;
    const user=ctx.getClient()?.displayName;
    const {kind,number}=line;
    let text=line.text;
    if(kind==='hover')text='Vi esse cursor passando de fininho!';
    if(kind==='pet')text=Object.keys(actor.look).length?fourthWall(actor,user,1,elapsed):'Mais um carinho e eu derreto!';
    if(kind==='fourth'){
      const extra=lines?.stage;
      text=extra?.length&&number%2?extra[Math.floor(number/2)%extra.length]:
        fourthWall(actor,user,extra?.length?Math.floor(number/2):number,elapsed);
    }
    return {actor,x:c.x,kind,text};
  }

  function tick(){
    clearTimeout(timer);timer=undefined;
    if(!playing)return;
    if(blocked()||modal.open){refresh();return}
    if(dirty)roster();
    if(resize)measure();
    if(ensemble.hidden||!world){speak(null);return}
    const at=performance.now(),dt=Math.min(150,at-since);
    since=at;
    elapsed+=dt;
    advanceRoom(world,dt);
    const line=expanded?speech(world):null;
    for(let i=0;i<crew.length;i++)pose(crew[i],world.actors[i],elapsed,line?.index===i);
    speak(line?caption(line):null);
    timer=setTimeout(tick,expanded?55:100);
  }
  function freeze(){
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
    world=null;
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
      scene=next;lines=null;world=null;
      resize=true;
      nameplate.textContent=custom?'Meu Clima':scene.title;
      room.dataset.scene=scene.id;
      room.style.setProperty('--lr-wall',asset(scene.id));
      room.style.setProperty('--lr-light',scene.accent);
    }
    if(stop){
      if(playing)freeze();
      if(ctx.videoActive()||idleHidden()||!enabled.checked||ctx.stageUnavailable?.())fold(false);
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
    if(modal.open||document.querySelector('dialog[open]')){freeze();return}
    if(!playing){since=performance.now();playing=true;resize=true}
    if(dirty||resize)tick();
  }
  function interact(index,kind){
    greet(world,index,kind);
    lastHover=elapsed;
    tick();
  }
  const on=(node,event,fn,capture=false)=>node.addEventListener(event,fn,{signal,capture});
  // A área transparente de outro botão pode cobrir o rosto de quem
  // passa atrás. Entre alvos vizinhos vence o centro mais próximo.
  function actorAt(x,y,reach){
    let index=-1;
    for(let i=0;i<crew.length;i++){
      const c=crew[i],size=c.size*c.depth;
      const distance=Math.hypot(c.x-x,c.y-size*.46-y)/size;
      if(distance<reach){index=i;reach=distance}
    }
    return index;
  }
  on(ensemble,'click',e=>{
    if(!playing||!world||ensemble.hidden)return;
    const rect=ensemble.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    const i=e.detail===0?crew.findIndex(c=>c.button.contains(e.target)):actorAt(x,y,.49);
    if(i>=0){interact(i,'pet');return}
    callPet(world,x,y);
  });
  on(stage,'pointermove',e=>{
    if(!playing||!world||ensemble.hidden||e.pointerType==='touch'||world.contact||elapsed-lastHover<4500)return;
    const rect=ensemble.getBoundingClientRect();
    const i=actorAt(e.clientX-rect.left,e.clientY-rect.top,.62);
    if(i>=0&&!world.actors[i].called)interact(i,'hover');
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
      const {requestStageLines,isLocalStageLines}=await import('./stage-assistant.js?v=143');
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
  const dialogChanged=e=>{if(e.target.tagName==='DIALOG')refresh()};
  on(document,'toggle',dialogChanged,true);
  on(document,'close',dialogChanged,true);
  on(document,'fullscreenchange',refresh);
  on(document,'visibilitychange',refresh);
  on(window,'pagehide',()=>{away=true;freeze()});
  on(window,'pageshow',()=>{away=false;refresh()});
  refresh();
  return {controls,refresh,rosterChanged(){dirty=true;refresh()},shopLine:()=>lines?.shop?.[shopIndex++%lines.shop.length],
    destroy(){
      disposed=true;request?.abort();freeze();unsub();observer.disconnect();resized.disconnect();
      stage.classList.remove('live-active','live-open');
      view.remove();room.remove();controls.remove();
    }};
}
