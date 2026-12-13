import { worldCanvas } from './kami_world_assets.js?v=100';
import { renderPlushie, validatePlushie } from './kami_plushie_forge.js?v=100';

const species = { bunny:'Coelhinho',penguin:'Pinguim',cat:'Gatinho',fox:'Raposinha',bat:'Morceguinho' };
const gear = { auto:'Automático',none:'Sem acessório',bow:'Laço',hat:'Gorro',crown:'Coroa',lantern:'Lanterna' };
const stages = ['Filhote','Companheiro','Guardião','Estrela da sala'];
const auto = ['none','bow','hat','crown'];
const actions = { pet:'happy',snack:'eating',toy:'happy' };
const counters = ['films','coopSeconds','fridays','games','plushies'];
const exact = (v,keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const has = (table,key) => typeof key === 'string' && Object.hasOwn(table,key);
const count = n => Number.isInteger(n) && n>=0 && n<=1e9;
const inc = (n,by=1) => Math.min(1e9,n+by);
const dateKey = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');

export function emptyPet() {
  return {species:'bunny',accessory:'auto',films:0,coopSeconds:0,fridays:0,games:0,plushies:0,seen:[],lastFriday:''};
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
  return p?.op==='look' && !!exact(p,['op','species','accessory','stage']) &&
    has(species,p.species) && has(gear,p.accessory) && p.accessory!=='auto' &&
    Number.isInteger(p.stage) && p.stage>=1 && p.stage<=4;
}

export function petLook(p,terror,items=[]) {
  const stage=petStage(p).level;
  const unlocked = auto.slice(0,stage).includes(p.accessory) ||
    (terror && p.accessory==='lantern') ||
    items.some(i=>!i.consumable && i.accessory===p.accessory);
  const accessory = unlocked ? p.accessory : terror ? 'lantern' : auto[stage-1];
  return {op:'look',species:p.species,accessory,stage};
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
function plushCanvas(recipe,title) {
  const out=document.createElement('canvas');
  const {w,h,data}=renderPlushie(recipe);
  out.width=w;out.height=h;
  out.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
  out.setAttribute('aria-label',title);
  out.title=title;
  return out;
}

export function mountPet(ctx) {
  const gate=petGate(ctx);
  const root=el(ctx.panel,'div','panel');
  const nook=el(ctx.corner,'div','room','','pet-room');
  const lobby=el(nook,'button','lobby','','pet-lobby');
  const roomPal=el(lobby,'canvas','sprite','','pet-room-pal');
  lobby.title='Fazer carinho no mascote da sala';
  lobby.setAttribute('aria-label',lobby.title);
  const roomFavorites=el(lobby,'span','favorites');
  const details=el(nook,'button','details');
  el(details,'small','','Mascote da sala');
  const roomName=el(details,'strong');
  details.title='Abrir o cantinho do mascote';
  const scene=el(root,'div','scene');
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
  const info=el(root,'div','info');
  const identity=el(info,'div','identity');
  const title=el(identity,'strong');
  const status=el(identity,'span');
  const form=el(info,'div','form');
  const speciesSelect=el(el(form,'label','','Companheiro'),'select','','','pet-species');
  const accessorySelect=el(el(form,'label','','Acessório'),'select','','','pet-accessory');
  const controls=el(info,'div','actions');
  const cuddle=el(controls,'button','','♥ Carinho','pet-cuddle');
  const snack=el(controls,'button','','Petisco','pet-snack');
  const toy=el(controls,'button','','Brincar','pet-toy');
  const loot=el(info,'div','loot');
  const progress=el(info,'div','progress');
  const milestones=el(progress,'div','milestones');
  const rail=el(progress,'div','rail');
  const caption=el(progress,'small');
  const shelf=el(info,'button','shelf');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const events=new AbortController(),signal=events.signal;
  const on=(target,type,fn)=>target.addEventListener(type,fn,{signal});
  const visible=new Set();
  let p=ctx.profile.get('pet'),theme,personal,remote;
  let timer=0,frame=0,lastPlay=-Infinity,play=null,until=0,destroyed=false;
  let lastSent='',lookTimer=0,lastPaint='',shelfId='',inventoryId='';
  const readItems=()=>ctx.petItems?.() || [];
  const terror=()=>ctx.getTheme()==='terror'||new Date().getDay()===5;
  const paused=()=>document.hidden || ctx.busy() || !!document.fullscreenElement;
  const still=()=>ctx.isEco() || motion.matches;
  const selected=()=>ctx.isHost() || !remote || remote.id!==ctx.getClient()?.roomOwnerPeerId ?
    personal : remote.look;

  function announceLook(target) {
    if (!ctx.isHost() || destroyed || !personal) return;
    const key=JSON.stringify(personal);
    if (target) ctx.send(personal,target);
    else if (lastSent!==key && ctx.send(personal)) lastSent=key;
  }
  function showFavorites() {
    const {items,favorites}=ctx.profile.get('shelf');
    const picks=favorites.slice(0,2).map(id=>items.find(i=>i.id===id)).filter(i=>i && validatePlushie(i.recipe));
    const next=JSON.stringify(picks.map(i=>[i.id,i.recipe]));
    if (shelfId!==next) {
      shelfId=next;
      for (const wrap of [sceneFavorites,roomFavorites]) {
        wrap.replaceChildren(...picks.map(i=>plushCanvas(i.recipe,i.title)));
      }
      shelf.textContent=picks.length ? 'Editar favoritos · '+picks.length+'/2' : 'Escolher até 2 pelúcias na estante';
    }
    advance('shelf',items.length);
  }
  function configure() {
    p=ctx.profile.get('pet');
    const items=readItems();
    const night=terror();
    theme=night?'terror':'natal';
    root.dataset.theme=nook.dataset.theme=theme;
    personal=petLook(p,night,items);
    const {level,milestones:score}=petStage(p);
    const acquired=Object.entries(gear).filter(([key])=>key==='auto'||auto.slice(0,level).includes(key)||
      (night && key==='lantern') || items.some(i=>!i.consumable && i.accessory===key));
    options(speciesSelect,Object.entries(species),p.species);
    options(accessorySelect,acquired,acquired.some(([k])=>k===p.accessory)?p.accessory:'auto');
    title.textContent=species[p.species];
    status.textContent=stages[level-1]+' · '+level+'/4';
    stars.textContent='★'.repeat(level);
    const metric=(n,unit)=>n+' '+unit+(n===1?'':'s');
    milestones.textContent=[metric(p.films,'filme'),
        Math.floor(p.coopSeconds/3600)+' h '+Math.floor(p.coopSeconds%3600/60)+' min de co-op',
        metric(p.games,'partida'),metric(p.fridays,'sexta'),metric(p.plushies,'pelúcia')].join(' · ');
    rail.replaceChildren();
    for(let i=0;i<7;i++) el(rail,'span').dataset.on=String(i<score);
    const remaining=[1,3,7][level-1]-score;
    caption.textContent=level===4?'Todos os estágios alcançados!':
      'Mais '+metric(remaining,'marco')+' para ganhar '+gear[auto[level]];
    const inventory=items.filter(i=>i.consumable);
    if (inventoryId!==JSON.stringify(inventory)) {
      inventoryId=JSON.stringify(inventory);
      loot.replaceChildren();
      for (const item of inventory.slice(0,24)) {
        const use=el(loot,'button','',item.label);
        use.onclick=()=>interact(item.action==='toy'?'toy':'snack',item.id);
      }
      loot.hidden=!inventory.length;
    }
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
    const key=[look.species,look.accessory,theme,action,step].join('/');
    if (canvas.dataset.last===key) return;
    canvas.dataset.last=key;
    canvas.dataset.action=action;
    canvas.dataset.species=look.species;
    worldCanvas({kind:'pet',theme,species:look.species,action,accessory:look.accessory,frame:step},1,canvas);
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
      paint(pal,personal,'sleeping',0);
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
    sparkle.hidden=!trail;
    const text=play ? play.name+({pet:' fez carinho ♥',snack:' deu um petisco',toy:' trouxe um brinquedo'})[play.action] :
      {scared:'Ouviu isso?',idle:'Um carinho?',sleeping:'Zzz…'}[ambient];
    if(speech.textContent!==text) speech.textContent=text;
    if (scene.dataset.play!==(play?.action || '')) {
      scene.dataset.play=nook.dataset.play=play?.action || '';
    }
    if (visible.has(scene) || !pal.dataset.last || play) paint(pal,personal,action,step);
    if (visible.has(nook) || !roomPal.dataset.last || play) paint(roomPal,look,action,step);
    if (!visible.size || (still() && !play)) {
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
  on(details,'click',()=>ctx.openTab('pet'));
  for(const button of [lobby,main,cuddle]) on(button,'click',()=>interact('pet'));
  on(snack,'click',()=>interact('snack'));
  on(toy,'click',()=>interact('toy'));
  on(shelf,'click',()=>ctx.openTab('shelf'));
  on(speciesSelect,'change',()=>set({...p,species:speciesSelect.value}));
  on(accessorySelect,'change',()=>set({...p,accessory:accessorySelect.value}));
  on(window,'kami-session-end',e=>advance('session',e.detail));
  on(window,'kami-game-end',e=>advance('game',e.detail));
  on(document,'visibilitychange',refresh);
  on(document,'fullscreenchange',refresh);
  on(motion,'change',refresh);
  const unsubscribe=ctx.profile.subscribe(section=>{
    if(section==='pet'||section==='gacha'||section==='wallet') configure();
    if(section==='shelf') showFavorites();
  });
  configure();
  showFavorites();

  return {
    refresh,
    open(){configure();},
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
      unsubscribe?.();
      root.remove();
      nook.remove();
    }
  };
}
