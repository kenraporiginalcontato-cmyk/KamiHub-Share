import { drawLook, PLUSHIES } from './wardrobe-art.js?v=191';
import { wardrobe, toggleStage } from './wardrobe-store.js?v=191';
import { species, validLook, chooseCompanion, climate, companions, mountRack } from './wardrobe-view.js?v=191';
import { validatePlushie } from './kami_plushie_forge.js?v=191';

const gear = { auto:'Automático',none:'Sem acessório',bow:'Laço',hat:'Gorro',crown:'Coroa',lantern:'Lanterna' };
const stages = ['Filhote','Companheiro','Guardião','Estrela da sala'];
const WIDGET_POS_KEY = 'kamihub.pet.widget.pos';

function readWidgetPos() {
  try {
    const raw = localStorage.getItem(WIDGET_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
    const corner = ['tl', 'tr', 'bl', 'br'].includes(parsed.corner) ? parsed.corner : 'br';
    return { corner, x: Math.round(parsed.x), y: Math.round(parsed.y) };
  } catch {
    return null;
  }
}

function writeWidgetPos(pos) {
  try {
    if (!pos) localStorage.removeItem(WIDGET_POS_KEY);
    else localStorage.setItem(WIDGET_POS_KEY, JSON.stringify(pos));
  } catch {}
}

const actions = { pet:'happy',snack:'eating',toy:'happy' };
const counters = ['films','coopSeconds','fridays','games','plushies'];
const exact = (v,keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const has = (table,key) => typeof key === 'string' && Object.hasOwn(table,key);
const count = n => Number.isInteger(n) && n>=0 && n<=1e9;
const inc = (n,by=1) => Math.min(1e9,n+by);
const dateKey = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');

export function emptyPet() {
  return {species:'bunny',accessory:'none',films:0,coopSeconds:0,fridays:0,games:0,plushies:0,seen:[],lastFriday:''};
}

export function validPet(p) {
  return Boolean(exact(p,Object.keys(emptyPet())) && has(species,p.species) && has(gear,p.accessory) &&
    counters.every(k=>count(p[k])) && Array.isArray(p.seen) && p.seen.length<=48 &&
    p.seen.every(id=>typeof id==='string' && /^[A-Za-z0-9_.:-]{1,136}$/.test(id)) &&
    new Set(p.seen).size===p.seen.length && typeof p.lastFriday==='string' &&
    (!p.lastFriday || /^\d{4}-\d{2}-\d{2}$/.test(p.lastFriday)));
}

// O estágio independe da espécie. Reorganizar a estante ou ficar ausente não retira conquistas.
export function petStage(p) {
  const milestones = p.films + Math.floor(p.coopSeconds/3600) + p.fridays + p.games + p.plushies;
  return {level:1+Number(milestones>=1)+Number(milestones>=3)+Number(milestones>=7),milestones};
}

export function petProgress(p,type,value,today=new Date()) {
  if (!validPet(p)) throw new TypeError('Perfil de mascote inválido');
  if (type==='shelf') return count(value) && value>p.plushies ? {...p,plushies:value} : p;
  if (!['session','game'].includes(type) || !value || typeof value.id!=='string' ||
      !/^[A-Za-z0-9_.:-]{1,128}$/.test(value.id)) return p;
  const key = type+':'+value.id;
  if (p.seen.includes(key)) return p;
  const next = {...p,seen:[...p.seen.slice(-47),key]};
  if (type==='game') return {...next,games:inc(p.games)};
  if (value.ended!==true || !['coop','cinema'].includes(value.kind) ||
      !Number.isFinite(value.durationSec) || value.durationSec<1) return p;
  if (value.kind==='coop') next.coopSeconds=inc(p.coopSeconds,Math.floor(value.durationSec));
  else next.films=inc(p.films);
  if (today.getDay()===5 && dateKey(today)!==p.lastFriday) {
    next.fridays=inc(p.fridays);
    next.lastFriday=dateKey(today);
  }
  return next;
}

export function validPetMessage(p) {
  if (p?.op==='play') return !!exact(p,['op','action']) && has(actions,p.action);
  return p?.op==='look' && !!exact(p,['op','species','accessory','stage',...(Object.hasOwn(p,'look')?['look']:[])]) &&
    (!Object.hasOwn(p,'look') || validLook(p.look)) &&
    has(species,p.species) && has(gear,p.accessory) && p.accessory!=='auto' &&
    Number.isInteger(p.stage) && p.stage>=1 && p.stage<=4;
}

// Sem brinde automático de evolução. Preserva apenas prêmios legados já adquiridos.
export function petLook(p,terror,items=[],look={}) {
  const stage=petStage(p).level;
  const accessory=items.some(i=>!i.consumable && i.accessory===p.accessory) ? p.accessory : 'none';
  const result={op:'look',species:p.species,accessory,stage};
  if(validLook(look) && Object.keys(look).length) result.look={...look};
  return result;
}

// Uma ação visual nunca altera o inventário remoto, nem conta para a evolução.
export function petGate(ctx,clock=()=>performance.now()) {
  const seen=new Map();
  return {
    allow(peer,p) {
      if (!peer || !validPetMessage(p)) return false;
      const client=ctx.getClient();
      if (!client || peer.closed || peer.interrupted || client.peers.get(peer.id)!==peer ||
          (p.op==='look' && (ctx.isHost() || client.roomOwnerPeerId!==peer.id))) return false;
      const now=clock(),last=seen.get(peer) || {};
      if (now-(last[p.op] ?? -Infinity)<(p.op==='look'?90:750)) return false;
      if (seen.size>=32) for (const old of seen.keys()) if (client.peers.get(old.id)!==old) seen.delete(old);
      if (seen.size>=32 && !seen.has(peer)) return false;
      last[p.op]=now;
      seen.set(peer,last);
      return true;
    }
  };
}

function el(parent,tag,cls='',text='',id='') {
  const e=document.createElement(tag);
  if (id) e.id=id;
  if (cls) e.className='pet-'+cls;
  if (text) e.textContent=text;
  if (tag==='button') e.type='button';
  parent.append(e);
  return e;
}
function options(select,entries,initial) {
  select.replaceChildren();
  for (const [value,label] of entries) el(select,'option','',label).value=value;
  select.value=initial;
}
function plushCanvas(recipe,title,look) {
  const out=document.createElement('canvas');
  drawLook(out,{recipe},look);
  out.setAttribute('aria-label',title);
  out.title=title;
  return out;
}

export function mountPet(ctx) {
  const gate=petGate(ctx);
  const root=el(ctx.panel,'div','panel');
  root.classList.add('wd-panel');
  const nook=el(ctx.corner,'div','room','','pet-room');
  const lobby=el(nook,'button','lobby','','pet-lobby');
  const roomPal=el(lobby,'canvas','sprite','','pet-room-pal');
  lobby.title='Fazer carinho no mascote da sala';
  lobby.setAttribute('aria-label',lobby.title);
  const roomFavorites=el(lobby,'span','favorites');
  const details=el(nook,'button','details');
  el(details,'small','','Mascote da sala');
  const roomName=el(details,'strong');
  details.title='Abrir o cantinho do mascote (segure e arraste para mover de canto)';
  let liveQuickBtn=null;
  if (typeof ctx.toggleLiveStage==='function') {
    liveQuickBtn=el(nook,'button','stage-btn','🐾 Palco','pet-live-quick');
    liveQuickBtn.title='Mostrar ou ocultar o Palco Vivo na sala com os mascotes dos amigos';
    liveQuickBtn.setAttribute('aria-label','Palco na Sala');
  }
  const resetDockBtn=el(nook,'button','undock','↩');
  resetDockBtn.title='Voltar mascote para a barra lateral';
  resetDockBtn.setAttribute('aria-label','Voltar mascote para a barra');
  resetDockBtn.hidden=true;
  const stage=el(root,'section','stage');
  const form=el(stage,'div','form');
  const speciesSelect=el(el(form,'label','','Vestir'),'select','','','pet-species');
  const scene=el(stage,'div','scene');
  const stars=el(scene,'div','stars');
  const sceneFavorites=el(scene,'div','favorites');
  const main=el(scene,'button','main');
  main.title='Fazer carinho';
  main.setAttribute('aria-label',main.title);
  const pal=el(main,'canvas','sprite','','pet-pal');
  const speech=el(scene,'div','speech');
  speech.setAttribute('role','status');
  const heart=el(main,'span','heart','♥');
  heart.setAttribute('aria-hidden','true');
  const sparkle=el(main,'span','sparkle','✦');
  sparkle.setAttribute('aria-hidden','true');
  const plush=el(scene,'canvas','guest','','wd-plush');
  const changing=el(scene,'span','trial','Prévia');
  const stageButton=el(stage,'button','select');
  const info=el(stage,'div','info');
  const identity=el(info,'div','identity');
  const title=el(identity,'strong');
  const status=el(identity,'span');
  const accessorySelect=el(el(info,'label','legacy','Edição antiga'),'select','','','pet-accessory');
  const controls=el(info,'div','actions');
  const cuddle=el(controls,'button','','♥ Carinho','pet-cuddle');
  const snack=el(controls,'button','','Petisco','pet-snack');
  const toy=el(controls,'button','','Brincar','pet-toy');
  const loot=el(info,'div','loot');
  const progress=el(info,'div','progress');
  const milestones=el(progress,'div','milestones');
  const rail=el(progress,'div','rail');
  rail.setAttribute('role','progressbar');
  rail.setAttribute('aria-label','Evolução do mascote');
  rail.setAttribute('aria-valuemax','7');
  const caption=el(progress,'small');
  const shelf=el(stage,'button','shelf');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const events=new AbortController(),signal=events.signal;
  const on=(target,type,fn)=>target.addEventListener(type,fn,{signal});
  const visible=new Set();
  let p=ctx.profile.get('pet'),theme,personal,remote;
  let timer=0,frame=0,lastPlay=-Infinity,play=null,until=0,destroyed=false;
  let lastSent='',lookTimer=0,lastPaint='',shelfId='',inventoryId='';
  let companion,previewLook={},requested='';
  const rack=mountRack(ctx,root,(look,trial)=>{
    previewLook=look;
    changing.hidden=!trial;
    if(companion.subject.species) refresh();
    else drawLook(plush,companion.subject,look);
  });
  const readItems=()=>ctx.petItems?.() || [];
  // O seletor já resolveu a agenda semanal ou o clima fixado pelo usuário.
  const terror=()=>ctx.getTheme()==='terror';
  const preview=document.getElementById('source-dialog');
  const paused=()=>document.hidden || ctx.busy() || !!document.fullscreenElement ||
    document.documentElement.dataset.weatherPaused==='true' || !!preview?.open;
  const pauseObserver=new MutationObserver(refresh);
  pauseObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-weather-paused']});
  if(preview)pauseObserver.observe(preview,{attributes:true,attributeFilter:['open']});
  const still=()=>ctx.isEco() || motion.matches;
  const selected=()=>ctx.isHost() || !remote || remote.id!==ctx.getClient()?.roomOwnerPeerId ?
    personal : remote.look;

  function announceLook(target) {
    if (!ctx.isHost() || destroyed || !personal) return;
    const key=JSON.stringify(personal);
    if (target) ctx.send(personal,target);
    else if (lastSent!==key && ctx.send(personal)) lastSent=key;
  }
  function showFavorites(inventory=wardrobe(ctx.profile)) {
    const {items,favorites}=ctx.profile.get('shelf');
    const picks=favorites.slice(0,2).map(id=>items.find(i=>i.id===id)).filter(i=>i && validatePlushie(i.recipe));
    const next=JSON.stringify(picks.map(i=>[i.id,i.recipe,inventory.looks['memory:'+i.id]]));
    if (shelfId!==next) {
      shelfId=next;
      for (const wrap of [sceneFavorites,roomFavorites]) {
        wrap.replaceChildren(...picks.map(i=>plushCanvas(i.recipe,i.title,inventory.looks['memory:'+i.id])));
      }
      shelf.textContent=picks.length ? 'Editar favoritos · '+picks.length+'/2' : 'Favoritar até 2 memórias na estante';
    }
    const plushCount=PLUSHIES.filter(p=>inventory.owned.includes(p.id)).length;
    advance('shelf',items.length+plushCount+ctx.profile.get('gacha').myths.length);
  }
  function configure(opts) {
    p=ctx.profile.get('pet');
    const items=readItems();
    const night=terror();
    theme=night?'terror':'natal';
    root.dataset.theme=nook.dataset.theme=theme;
    climate(root,theme);
    const inventory=wardrobe(ctx.profile);
    const choices=companions(ctx.profile,inventory);
    companion=chooseCompanion(speciesSelect,choices,requested || choices.active,true);
    const pet=!!companion.subject.species;
    if(pet)requested='';
    personal=petLook(p,night,items,inventory.looks[choices.active]);
    const {level,milestones:score}=petStage(p);
    const acquired=Object.entries(gear).filter(([key])=>key==='none' ||
      items.some(i=>!i.consumable && i.accessory===key));
    options(accessorySelect,acquired,personal.accessory);
    accessorySelect.parentElement.hidden=acquired.length<=1;
    plush.hidden=pet;
    if(!pet)plush.setAttribute('aria-label',companion.name);
    stageButton.hidden=pet;
    for(const elem of [main,stars,speech,sceneFavorites,info])elem.hidden=!pet;
    stageButton.textContent=inventory.stage.includes(companion.target)?'Tirar do Palco':'Colocar no Palco';
    title.textContent=species[p.species];
    status.textContent=stages[level-1]+' · '+level+'/4';
    stars.textContent='★'.repeat(level);
    const metric=(n,unit)=>n+' '+unit+(n===1?'':'s');
    milestones.textContent=[metric(p.films,'filme'),
        Math.floor(p.coopSeconds/3600)+' h '+Math.floor(p.coopSeconds%3600/60)+' min de co-op',
        metric(p.games,'partida'),metric(p.fridays,'sexta'),metric(p.plushies,'pelúcia')].join(' · ');
    rail.setAttribute('aria-valuenow',String(Math.min(score,7)));
    rail.setAttribute('aria-valuetext',status.textContent+' · '+milestones.textContent);
    rail.replaceChildren();
    for(let i=0;i<7;i++) el(rail,'span').dataset.on=String(i<score);
    const remaining=[1,3,7][level-1]-score;
    caption.textContent=level===4?'Todos os estágios alcançados!':
      'Mais '+metric(remaining,'marco')+' para '+stages[level];
    const supplies=items.filter(i=>i.consumable);
    if (inventoryId!==JSON.stringify(supplies)) {
      inventoryId=JSON.stringify(supplies);
      loot.replaceChildren();
      for (const item of supplies.slice(0,24)) {
        const use=el(loot,'button','',item.label);
        use.onclick=()=>interact(item.action==='toy'?'toy':'snack',item.id);
      }
      loot.hidden=!supplies.length;
    }
    rack.update(companion.target,inventory,opts);
    if (ctx.isHost()) {
      clearTimeout(lookTimer);
      lookTimer=setTimeout(()=>announceLook(),175);
    }
    refresh();
  }
  function set(next) {
    if (validPet(next) && ctx.profile.set('pet',next)) return;
    ctx.notify('Não foi possível salvar o mascote. Confira o espaço disponível.');
    configure();
  }
  function advance(type,value) {
    const current=ctx.profile.get('pet');
    const next=petProgress(current,type,value);
    if (next!==current) set(next);
  }
  function paint(canvas,look,action,step) {
    const key=[look.species,look.accessory,JSON.stringify(look.look),theme,action,step].join('/');
    if (canvas.dataset.last===key) return;
    canvas.dataset.last=key;
    if (canvas.dataset.action!==action) canvas.dataset.action=action;
    if (canvas.dataset.species!==look.species) canvas.dataset.species=look.species;
    drawLook(canvas,{theme,species:look.species,action,gear:look.accessory,frame:step},look.look);
  }
  function refresh() {
    if (destroyed || !personal) return;
    if ((theme==='terror')!==terror()) return configure();
    const look=selected();
    const key=[look.species,look.stage,theme].join(':');
    if (lastPaint!==key) {
      lastPaint=key;
      nook.dataset.species=look.species;
      roomName.textContent=species[look.species]+' ›';
      details.title=stages[look.stage-1]+' · Abrir cantinho';
    }
    const busy=paused();
    if (nook.hidden!==busy) nook.hidden=busy;
    if (busy) {
      clearTimeout(timer);timer=0;
      play=null;until=0;
      if (scene.dataset.play!=='') scene.dataset.play=nook.dataset.play='';
      if (speech.textContent!=='Em pausa durante a sessão') speech.textContent='Em pausa durante a sessão';
      if (!main.hidden) paint(pal,{...personal,look:previewLook},'sleeping',0);
      return;
    }
    const now=performance.now();
    if (play && now>=until) play=null;
    const ambient=theme==='terror' ? 'scared' : new Date().getHours()<6 ? 'sleeping' : 'idle';
    const action=play?actions[play.action]:ambient;
    const step=still()?0:frame%4;
    // A cada estágio aparece mais uma estrela no salto. Reutiliza os quatro
    // quadros do carinho, sem outro relógio ou animação em segundo plano.
    const trail=play && personal.stage>1 ? '✦'.repeat(personal.stage-1) : '';
    if (sparkle.textContent!==trail) sparkle.textContent=trail;
    if (trail) sparkle.style.translate='0 '+(-step*3)+'px';
    if (sparkle.hidden!==!trail) sparkle.hidden=!trail;
    const text=play ? play.name+({pet:' fez carinho ♥',snack:' deu um petisco',toy:' trouxe um brinquedo'})[play.action] :
      {scared:'Ouviu isso?',idle:'Um carinho?',sleeping:'Zzz…'}[ambient];
    if(speech.textContent!==text) speech.textContent=text;
    if (scene.dataset.play!==(play?.action || '')) {
      scene.dataset.play=nook.dataset.play=play?.action || '';
    }
    if (!main.hidden && (visible.has(scene) || !pal.dataset.last || play || still())) paint(pal,{...personal,look:previewLook},action,step);
    if (visible.has(nook) || !roomPal.dataset.last || play) paint(roomPal,look,action,step);
    if ((!visible.has(nook) && (!visible.has(scene) || main.hidden)) || (still() && !play)) {
      clearTimeout(timer);timer=0;
    } else if (!timer) {
      timer=setTimeout(()=>{
        timer=0;
        frame++;
        refresh();
      },still()?Math.max(1,until-now):play?185:520);
    }
  }
  function perform(action,name) {
    if (paused()) return false;
    play={action,name};
    until=performance.now()+2100;
    frame=0;
    clearTimeout(timer);timer=0;
    refresh();
    return true;
  }
  function interact(action,item) {
    if (paused()) return ctx.notify('O mascote descansa durante o vídeo ou jogo.');
    if (performance.now()-lastPlay<750) return;
    if (item && !ctx.usePetItem?.(item)) return ctx.notify('Este item já foi usado.');
    lastPlay=performance.now();
    perform(action,'Você');
    ctx.send({op:'play',action});
  }
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries) {
      if(e.isIntersecting) visible.add(e.target);
      else visible.delete(e.target);
    }
    refresh();
  });
  observer.observe(nook);observer.observe(scene);
  let widgetDrag=null,suppressNookClickUntil=0;
  function applyFloatingPos(x,y) {
    const w=Math.max(196,Math.min(264,nook.getBoundingClientRect().width||224));
    const h=Math.max(58,nook.getBoundingClientRect().height||76);
    const maxX=Math.max(8,window.innerWidth-w-8);
    const maxY=Math.max(8,window.innerHeight-h-8);
    const cx=Math.max(8,Math.min(maxX,Math.round(x)));
    const cy=Math.max(8,Math.min(maxY,Math.round(y)));
    nook.classList.add('is-floating');
    nook.style.position='fixed';
    nook.style.width=w+'px';
    nook.style.left=cx+'px';
    nook.style.top=cy+'px';
    nook.style.right='auto';
    nook.style.bottom='auto';
    nook.style.zIndex='24';
    resetDockBtn.hidden=false;
    const corner=(cy<window.innerHeight/2?'t':'b')+(cx<window.innerWidth/2?'l':'r');
    nook.dataset.corner=corner;
    return {corner,x:cx,y:cy};
  }
  function clearFloatingPos() {
    nook.classList.remove('is-floating','is-dragging');
    nook.style.position='';
    nook.style.width='';
    nook.style.left='';
    nook.style.top='';
    nook.style.right='';
    nook.style.bottom='';
    nook.style.zIndex='';
    delete nook.dataset.corner;
    resetDockBtn.hidden=true;
    writeWidgetPos(null);
  }
  const initialPos=readWidgetPos();
  if (initialPos) applyFloatingPos(initialPos.x,initialPos.y);
  on(nook,'pointerdown',e=>{
    if (e.button>0||e.target===resetDockBtn) return;
    const rect=nook.getBoundingClientRect();
    widgetDrag={
      pointerId:e.pointerId,
      startX:e.clientX,
      startY:e.clientY,
      offsetX:e.clientX-rect.left,
      offsetY:e.clientY-rect.top,
      moved:false,
    };
  });
  on(window,'pointermove',e=>{
    if (!widgetDrag||e.pointerId!==widgetDrag.pointerId) return;
    const dist=Math.hypot(e.clientX-widgetDrag.startX,e.clientY-widgetDrag.startY);
    if (!widgetDrag.moved&&dist>=7) {
      widgetDrag.moved=true;
      nook.classList.add('is-dragging');
    }
    if (widgetDrag.moved) {
      applyFloatingPos(e.clientX-widgetDrag.offsetX,e.clientY-widgetDrag.offsetY);
    }
  });
  const endWidgetDrag=e=>{
    if (!widgetDrag||e.pointerId!==widgetDrag.pointerId) return;
    const wasMoved=widgetDrag.moved;
    widgetDrag=null;
    nook.classList.remove('is-dragging');
    if (wasMoved) {
      suppressNookClickUntil=performance.now()+280;
      const rect=nook.getBoundingClientRect();
      writeWidgetPos(applyFloatingPos(rect.left,rect.top));
    }
  };
  on(window,'pointerup',endWidgetDrag);
  on(window,'pointercancel',endWidgetDrag);
  on(window,'resize',()=>{
    if (!nook.classList.contains('is-floating')) return;
    const rect=nook.getBoundingClientRect();
    applyFloatingPos(rect.left,rect.top);
  });
  nook.addEventListener('click',e=>{
    if (performance.now()<suppressNookClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  },{signal,capture:true});
  on(resetDockBtn,'click',e=>{
    e.stopPropagation();
    clearFloatingPos();
  });
  if (liveQuickBtn) {
    on(liveQuickBtn,'click',e=>{
      e.stopPropagation();
      ctx.toggleLiveStage?.();
    });
  }
  on(details,'click',()=>ctx.openTab('pet'));
  for(const button of [lobby,main,cuddle]) on(button,'click',()=>interact('pet'));
  on(snack,'click',()=>interact('snack'));
  on(toy,'click',()=>interact('toy'));
  on(shelf,'click',()=>ctx.openTab('shelf'));
  function selectTarget(opts={}) {
    requested=opts.target || '';
    const id=typeof requested==='string' && requested.startsWith('pet:')?requested.slice(4):'';
    if(has(species,id) && p.species!==id)set({...p,species:id});
    configure(opts);
  }
  on(speciesSelect,'change',()=>selectTarget({target:has(species,speciesSelect.value)?'pet:'+speciesSelect.value:speciesSelect.value}));
  on(stageButton,'click',()=>{
    if(!toggleStage(ctx.profile,companion.target))ctx.notify('O Palco comporta até 6 pelúcias. Confira a seleção.');
  });
  on(accessorySelect,'change',()=>set({...p,accessory:accessorySelect.value}));
  on(window,'kami-session-end',e=>advance('session',e.detail));
  on(window,'kami-game-end',e=>advance('game',e.detail));
  on(document,'visibilitychange',refresh);
  on(document,'fullscreenchange',refresh);
  on(motion,'change',refresh);
  const unsubscribe=ctx.profile.subscribe(section=>{
    if(section==='shelf'||section==='wardrobe'||section==='gacha')showFavorites();
    if(['pet','gacha','shelf','wardrobe'].includes(section))configure();
  });
  configure();
  showFavorites();

  return {
    refresh,
    open:selectTarget,
    sync(id){announceLook(id);},
    receive(peer,payload) {
      if (destroyed || !gate.allow(peer,payload)) return false;
      if (payload.op==='look') {
        remote={id:peer.id,look:{...payload}};
        refresh();
        return true;
      }
      const name=ctx.getParticipants().find(p=>p.id===peer.id)?.name;
      return !!name && perform(payload.action,name);
    },
    destroy() {
      destroyed=true;
      clearTimeout(timer);
      clearTimeout(lookTimer);
      events.abort();
      observer.disconnect();
      pauseObserver.disconnect();
      unsubscribe?.();
      root.remove();
      nook.remove();
    }
  };
}
