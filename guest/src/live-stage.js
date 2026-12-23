import { liveCast, fourthWall } from './live-cast.js?v=194';
import { floorPlan, createRoom, advanceRoom, callPet, greet, pairInteract, pinActor, unpinActor, perspective, poseAt, speech } from './live-motion.js?v=194';
import { drawLook } from './wardrobe-art.js?v=194';
import { climateById } from './climates.js?v=194';

const pref='kamihub.live.enabled';
const pinPref='kamihub.live.pinned';
const REMOTE_ACTIONS=Object.freeze([
  Object.freeze({id:'carinho',label:'♥ Carinho',stageKind:'pet'}),
  Object.freeze({id:'toca_aqui',label:'✋ Toca Aqui',stageKind:'highfive'}),
  Object.freeze({id:'danca',label:'🎵 Dançar',stageKind:'dance'}),
  Object.freeze({id:'petisco',label:'🍜 Petisco',stageKind:'snack'}),
]);
const SOCIAL_TO_STAGE=Object.freeze({
  carinho:'pet',
  toca_aqui:'highfive',
  danca:'dance',
  petisco:'snack',
  bolinha:'highfive',
  cocegas:'dance',
  susto:'pet',
  presentinho:'dance',
});
function readSavedPins(){
  try{
    const raw=localStorage.getItem(pinPref);
    if(!raw)return {};
    const parsed=JSON.parse(raw);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return {};
    const clean={};
    for(const [k,v] of Object.entries(parsed)){
      if(typeof k==='string'&&k.length<=80&&v&&Number.isFinite(v.rx)&&Number.isFinite(v.ry)){
        clean[k]={rx:Math.max(0.04,Math.min(0.96,v.rx)),ry:Math.max(0.12,Math.min(0.98,v.ry))};
      }
    }
    return clean;
  }catch{return {};}
}
function writeSavedPins(map){
  try{localStorage.setItem(pinPref,JSON.stringify(map));}catch{}
}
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
  button.dataset.remote=actor.isRemote?'true':'false';
  if(actor.subject.species)button.dataset.pet='true';
  button.setAttribute('aria-label',actor.isRemote?'Brincar com o mascote de '+actor.ownerName:'Fazer carinho ou arrastar '+actor.name);
  const body=el('canvas','lr-player');
  const furniture=el('span','lr-seat');
  const food=el('span','lr-snack');
  const emote=el('span','lr-emote');
  const pin=el('span','lr-pin','📌');
  pin.hidden=true;
  for(const decor of [food,furniture,emote,pin])decor.setAttribute('aria-hidden','true');
  const dust=el('span','lr-dust');
  dust.setAttribute('aria-hidden','true');
  button.style.setProperty('--foot',actor.subject.species?'75%':actor.subject.recipe?'91.25%':'90%');
  const parts=[furniture,dust,body,food,emote,pin];
  if(actor.isRemote){
    const owner=el('span','lr-owner',actor.ownerName||actor.name);
    owner.setAttribute('aria-hidden','true');
    parts.push(owner);
  }
  button.append(...parts);
  return {actor,button,body,food,furniture,emote,pin};
}

// Um relógio por sala. O conteúdo do vídeo nunca é lido nem redesenhado.
export function mountLiveStage(ctx) {
  const {signal,profile,stage,modal}=ctx;
  stage.querySelector('#live-room')?.remove();
  stage.querySelector('#live-view')?.remove();
  stage.classList.remove('live-active','live-open');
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
  const popover=el('div','lr-pet-popover');
  popover.setAttribute('role','dialog');
  popover.setAttribute('aria-label','Interagir com mascote');
  popover.hidden=true;
  const view=el('button','lr-toggle','👀 Ver Palco Vivo');
  view.id='live-view';
  view.setAttribute('aria-expanded','false');
  view.setAttribute('aria-controls',room.id);
  room.append(nameplate,ensemble,bubble,popover);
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
  const savedPins=readSavedPins();
  const sessionPins=new Map(Object.entries(savedPins));
  let dragState=null,suppressClickUntil=0,popoverTarget='';
  function closePopover(){
    popoverTarget='';
    popover.hidden=true;
    popover.replaceChildren();
  }
  function pinBounds(){
    const size=world?.floor?.size||72;
    return {
      left:Math.max(20,size*.45),
      right:Math.max(24,width-size*.45),
      top:Math.max(size*.92,expanded?size:world.floor.top),
      bottom:Math.max(size,height-6),
    };
  }
  function persistPin(actor,x,y){
    const rx=Math.max(0.04,Math.min(0.96,x/Math.max(1,width)));
    const ry=Math.max(0.12,Math.min(0.98,y/Math.max(1,height)));
    sessionPins.set(actor.target,{rx,ry});
    if(!actor.isRemote){
      savedPins[actor.target]={rx,ry};
      writeSavedPins(savedPins);
    }
  }
  function clearPin(actor){
    sessionPins.delete(actor.target);
    if(!actor.isRemote&&Object.hasOwn(savedPins,actor.target)){
      delete savedPins[actor.target];
      writeSavedPins(savedPins);
    }
  }
  function releaseActor(index){
    if(!world||!crew[index])return;
    unpinActor(world,index);
    clearPin(crew[index].actor);
    closePopover();
    tick();
  }
  function openActorPopover(index){
    const c=crew[index],a=world?.actors?.[index];
    if(!c||!a)return;
    const {actor}=c;
    popoverTarget=actor.target;
    popover.replaceChildren();
    const head=el('div','lr-pop-head');
    head.append(el('strong','lr-pop-title',actor.isRemote?'Mascote de '+actor.ownerName:actor.name));
    const xBtn=el('button','lr-pop-close','×');
    xBtn.setAttribute('aria-label','Fechar menu');
    xBtn.onclick=closePopover;
    head.append(xBtn);
    const grid=el('div','lr-pop-grid');
    if(actor.isRemote){
      for(const act of REMOTE_ACTIONS){
        const b=el('button','lr-pop-btn',act.label);
        b.onclick=()=>{
          closePopover();
          ctx.onRoomPetInteract?.(actor.peerId,act.id);
          if(world){
            pairInteract(world,0,index,act.stageKind);
            tick();
          }
        };
        grid.append(b);
      }
    }else{
      const petBtn=el('button','lr-pop-btn','♥ Carinho');
      petBtn.onclick=()=>{closePopover();interact(index,'pet');};
      grid.append(petBtn);
    }
    if(a.pinned){
      const freeBtn=el('button','lr-pop-btn is-unpin','📌 Soltar');
      freeBtn.onclick=()=>releaseActor(index);
      grid.append(freeBtn);
    }
    popover.append(head,grid);
    const popW=Math.min(248,Math.max(180,width-16));
    const left=Math.max(8,Math.min(c.x-popW/2,width-popW-8));
    const top=Math.max(8,Math.min(c.y-(c.size||80)-92,height-138));
    popover.style.width=popW+'px';
    popover.style.left=Math.round(left)+'px';
    popover.style.top=Math.round(top)+'px';
    popover.hidden=false;
  }
  const currentScene=()=>climateById(html.dataset.diorama)||climateById(ctx.getTheme()==='terror'?'terror':'natal-classico');
  const idleHidden=()=>idle?.hidden||idle?.classList.contains('hidden');
  function blocked(){
    return away||!enabled.checked||!!preview?.open||document.hidden||!!document.fullscreenElement||
      html.dataset.weatherPaused==='true'||ctx.busy()||ctx.videoActive()||ctx.isEco()||
      idleHidden()||ctx.stageUnavailable?.();
  }
  function roster(){
    let remotePets=[];
    try{remotePets=ctx.getRoomPets?.()||[];}catch{remotePets=[];}
    const cast=liveCast(profile,ctx.petItems(),remotePets);
    dirty=false;
    if(JSON.stringify(cast)===JSON.stringify(crew.map(c=>c.actor)))return;
    closePopover();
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
    const pRect=!expanded&&panel&&!idleHidden()?panel.getBoundingClientRect():null;
    const free=!expanded
      ?(pRect&&pRect.height>10?Math.max(0,bounds.bottom-pRect.bottom-6):Math.round(height*.28))
      :height;
    const floor=floorPlan(width,height,crew.length,expanded,free);
    ensemble.hidden=!floor||(!expanded&&html.dataset.decoration==='clean');
    if(!ensemble.hidden&&(!world||JSON.stringify(world.floor)!==JSON.stringify(floor))){
      world=createRoom(floor,crew.length,scene.id);
      for(let i=0;i<crew.length;i++){
        crew[i].button.style.width=floor.size+'px';
        const saved=sessionPins.get(crew[i].actor.target);
        if(saved){
          pinActor(world,i,saved.rx*width,saved.ry*height,pinBounds());
        }
      }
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
    const {actor,button,body,food,furniture,emote,pin}=c;
    const {action,face}=a;
    const {size}=world.floor;
    const depth=perspective(world.floor,a.y);
    const step=Math.floor(t/145);
    const mood=action==='chat'&&scene.id==='terror'?'scared':
      ({nap:'sleeping',eat:'eating',play:'happy',pet:'happy',chat:'happy',hover:'happy',highfive:'happy',dance:'happy'})[action]||'idle';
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
    set(button,'pinned',a.pinned?'true':'false');
    if(pin&&pin.hidden!==!a.pinned)pin.hidden=!a.pinned;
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
    const symbol=mood==='scared'?'!':({nap:'Zzz',pet:'♥',hover:'♪',play:'✦',highfive:'✋',dance:'♪'})[action]||'';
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
    if(kind==='social'){
      text=line.social==='highfive'?'Toca aqui! Mandamos bem demais!'
        :line.social==='dance'?'Bora na dancinha sincronizada! ♪'
          :line.social==='snack'?'Nada melhor que dividir um lanche na sala!'
            :'Que carinho bom! ♥';
    }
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
  on(ensemble,'pointerdown',e=>{
    if(!playing||!world||ensemble.hidden||e.button>0)return;
    const rect=ensemble.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    const btnIdx=crew.findIndex(c=>c.button.contains(e.target));
    const idx=btnIdx>=0?btnIdx:actorAt(x,y,.54);
    if(idx<0)return;
    dragState={index:idx,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,moved:false};
  });
  on(ensemble,'pointermove',e=>{
    if(!dragState||e.pointerId!==dragState.pointerId||!world)return;
    const dist=Math.hypot(e.clientX-dragState.startX,e.clientY-dragState.startY);
    if(!dragState.moved&&dist>=7){
      dragState.moved=true;
      closePopover();
      const c=crew[dragState.index];
      if(c)set(c.button,'dragging','true');
      try{ensemble.setPointerCapture(e.pointerId);}catch{}
    }
    if(dragState.moved){
      const rect=ensemble.getBoundingClientRect();
      const px=e.clientX-rect.left;
      const py=e.clientY-rect.top+(world.floor.size*.35);
      pinActor(world,dragState.index,px,py,pinBounds());
      const c=crew[dragState.index],a=world.actors[dragState.index];
      if(c&&a)pose(c,a,elapsed,false);
    }
  });
  const finishDrag=e=>{
    if(!dragState||e.pointerId!==dragState.pointerId)return;
    const st=dragState;
    dragState=null;
    const c=crew[st.index],a=world?.actors?.[st.index];
    if(c)set(c.button,'dragging','false');
    if(st.moved&&c&&a){
      suppressClickUntil=performance.now()+280;
      persistPin(c.actor,a.x,a.y);
      tick();
    }
  };
  on(ensemble,'pointerup',finishDrag);
  on(ensemble,'pointercancel',finishDrag);
  on(ensemble,'dblclick',e=>{
    if(!playing||!world||ensemble.hidden)return;
    const rect=ensemble.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    const idx=actorAt(x,y,.54);
    if(idx>=0&&world.actors[idx]?.pinned){
      e.preventDefault();
      releaseActor(idx);
    }
  });
  on(ensemble,'click',e=>{
    if(!playing||!world||ensemble.hidden)return;
    if(performance.now()<suppressClickUntil)return;
    const rect=ensemble.getBoundingClientRect();
    const x=e.clientX-rect.left,y=e.clientY-rect.top;
    const i=e.detail===0?crew.findIndex(c=>c.button.contains(e.target)):actorAt(x,y,.49);
    if(i>=0){
      const c=crew[i],a=world.actors[i];
      if(c.actor.isRemote||a?.pinned){
        openActorPopover(i);
        return;
      }
      closePopover();
      interact(i,'pet');
      return;
    }
    closePopover();
    callPet(world,x,y);
  });
  on(document,'pointerdown',e=>{
    if(!popover.hidden&&!popover.contains(e.target)&&!ensemble.contains(e.target))closePopover();
  },true);
  on(stage,'pointermove',e=>{
    if(!playing||!world||ensemble.hidden||dragState?.moved||e.pointerType==='touch'||world.contact||elapsed-lastHover<4500)return;
    const rect=ensemble.getBoundingClientRect();
    const i=actorAt(e.clientX-rect.left,e.clientY-rect.top,.62);
    if(i>=0&&!world.actors[i].called&&!world.actors[i].pinned)interact(i,'hover');
  });
  on(view,'click',()=>{closePopover();fold(!expanded);refresh()});
  on(document,'keydown',e=>{
    if(e.key==='Escape'&&!popover.hidden){closePopover();return;}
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
      const {requestStageLines,isLocalStageLines}=await import('./stage-assistant.js?v=194');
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
  function reactRemote(fromPeerId,targetPeerId,actionId){
    if(!world||ensemble.hidden||!playing)return;
    const kind=SOCIAL_TO_STAGE[actionId]||'pet';
    const fromIdx=crew.findIndex(c=>c.actor.peerId===fromPeerId);
    const targetIdx=targetPeerId==='all'?0:crew.findIndex(c=>c.actor.peerId===targetPeerId);
    const idxA=fromIdx>=0?fromIdx:0;
    const idxB=targetIdx>=0?targetIdx:0;
    pairInteract(world,idxA,idxB,kind);
    tick();
  }
  function toggleExpanded(){
    if(ctx.videoActive()||ctx.busy()||ctx.stageUnavailable?.()){
      ctx.notify?.('O Palco Vivo descansa durante o vídeo ou gameplay para manter 0 atraso.');
      return false;
    }
    if(!enabled.checked){
      enabled.checked=true;
      try{localStorage.setItem(pref,'1');}catch{}
    }
    closePopover();
    fold(!expanded);
    refresh();
    return expanded;
  }
  refresh();
  return {controls,refresh,rosterChanged(){dirty=true;refresh()},reactRemote,toggleExpanded,isExpanded:()=>expanded,
    shopLine:()=>lines?.shop?.[shopIndex++%lines.shop.length],
    destroy(){
      disposed=true;request?.abort();freeze();closePopover();unsub();observer.disconnect();resized.disconnect();
      stage.classList.remove('live-active','live-open');
      view.remove();room.remove();controls.remove();
    }};
}
