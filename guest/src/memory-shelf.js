import { localPlushie, renderPlushie, validatePlushie } from './kami_plushie_forge.js?v=160';
import { styleLocalPlushie } from './stage-assistant.js?v=160';
import { PLUSHIES, drawLook } from './wardrobe-art.js?v=160';
import { RARITIES } from './gacha-catalog.js?v=160';
import { wardrobe, toggleStage, stageRoster, setAutoInvite } from './wardrobe-store.js?v=160';

const BODIES = {auto:'Escolha da Kami',bunny:'Coelhinho',chibi:'Chibi',animal:'Bichinho',monster:'Monstrinho',robot:'Robô',ghost:'Fantasminha',object:'Objeto vivo'};
const GENRES = ['Filme','Série','Anime','Jogo','Terror','Aventura','Romance','Comédia','Fantasia','Ficção científica','Co-op'];
const ITEMS = 200;
const unsafe = /[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u;
const exact = (o,keys) => o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const text = (s,n) => typeof s==='string' && !!s.trim() && s.length<=n*2 && [...s].length<=n && !unsafe.test(s);
const short = (s,n) => [...String(s||'').trim()].slice(0,n).join('');
const id = () => [...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,'0')).join('');
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const fields = ['id','title','genre','date','participants','ratings','quote','recipe'];

export function validMemory(v) {
  return !!(exact(v,fields) && typeof v.id==='string' && /^[0-9a-f]{32}$/.test(v.id) &&
    text(v.title,120) && text(v.genre,48) && Number.isSafeInteger(v.date) && v.date>0 && v.date<=8640000000000000 &&
    Array.isArray(v.participants) && v.participants.length>=1 && v.participants.length<=4 &&
    v.participants.every(s=>text(s,24)) && Array.isArray(v.ratings) &&
    v.ratings.length===v.participants.length && v.ratings.every(n=>n===null || (Number.isInteger(n)&&n>=0&&n<=10)) &&
    (v.quote==='' || text(v.quote,140)) && validatePlushie(v.recipe));
}

export const emptyShelf = () => ({items:[],favorites:[]});
export function validShelf(v) {
  if (!exact(v,['items','favorites']) || !Array.isArray(v.items) || v.items.length>ITEMS ||
      !Array.isArray(v.favorites) || v.favorites.length>2 || !v.items.every(validMemory)) return false;
  const ids = new Set(v.items.map(m=>m.id));
  return ids.size===v.items.length && new Set(v.favorites).size===v.favorites.length &&
    v.favorites.every(key=>ids.has(key));
}

const boxGenres = {
  shirt:'KamiBox · Camiseta do Caos', vhs:'KamiBox · Capa de VHS',
  trophy:'KamiBox · Pelúcia da Noite', diploma:'KamiBox · Diploma da Kami',
};
const boxBadges = {
  shirt:'Camiseta KamiBox', vhs:'VHS KamiBox', diploma:'Diploma KamiBox', trophy:'Troféu KamiBox',
};
const boxKind = item => item?.recipe.tag==='KBX' &&
  Object.keys(boxGenres).find(key=>boxGenres[key]===item.genre);
const boxArtwork = kind => kind==='shirt' || kind==='vhs';
const boxCacheKey = 'kamihub.studio.v1.kamibox.art';

// O perfil e o protocolo continuam usando uma memória comum com receita vestível.
// Só a estampa já revelada no palco ganha uma cópia local. Sem IDs de jogadores.
function boxMemory(finish,scene,art) {
  if (!art || typeof finish?.id!=='string' || !/^[0-9a-f]{32}$/.test(finish.id) || !text(finish.title,80)) return;
  let kind=scene?.award??'trophy';
  if (typeof kind!=='string' || !Object.hasOwn(boxGenres,kind)) return;
  const work=boxArtwork(kind) ? scene?.works?.[0] : null;
  if (boxArtwork(kind)) {
    if (!art.validBoxGrid(work?.grid) || !boxArtwork(work.style) || !text(work.slogan,120)) return;
    kind=work.style;
  }
  const speaker=kind==='diploma' ? scene.title : '';
  if (kind==='diploma' && !text(speaker,24)) return;
  const quote=short(work?.slogan || scene?.text,140);
  const people=[work?.name, speaker, ...(scene?.podium||[]).slice(0,3).map(p=>p.name)];
  const participants=[...new Set(people.filter(name=>text(name,24)))];
  if (!participants.length) participants.push('Turma da KamiBox');
  const key=JSON.stringify(['kamibox-v1',finish.id,kind,speaker,work?.grid,work?.slogan]);
  const id=art.blake3Hex(key).slice(0,32);
  const genre=boxGenres[kind], theme=finish.mode==='hotel' || scene?.hotel ? 'terror' : 'natal';
  const recipe={...localPlushie(finish.title,genre,theme,parseInt(id.slice(0,8),16),64),
    body:'animal',palette:'honey',eyes:'button',hair:'none',hat:'crown',mask:'none',
    outfit:'scarf',prop:'star',back:'none',tag:'KBX'};
  const title=kind==='diploma' ? 'Diploma de '+speaker : finish.title;
  const item={id,title,genre,date:Date.now(),quote,recipe,participants,ratings:participants.map(()=>null)};
  if (validMemory(item)) return {item,grid:work?.grid};
}

// O storage é o mesmo do perfil ativo. Uma ficha recebida ainda não aceita não
// pode consultar o cache. Nem o backup do Estúdio nem o envio P2P levam a grade.
function boxGrids(ctx,collection) {
  const storage=()=>ctx.storage??globalThis.localStorage;
  const key=item=>ctx.boxArt.blake3Hex([item.id,item.date,item.genre].join('|')).slice(0,32);
  function read() {
    const raw=storage()?.getItem(boxCacheKey);
    if (!raw || raw.length>ITEMS*1100) return {};
    const parsed=JSON.parse(raw);
    return parsed && typeof parsed==='object' && !Array.isArray(parsed) ? parsed : {};
  }
  function retain(item,grid) {
    try {
      const saved=read();
      if (!item && !Object.keys(saved).length) return true;
      const next={};
      for (const entry of collection.current().items) {
        if (!boxArtwork(boxKind(entry))) continue;
        const k=key(entry), value=entry.id===item?.id ? grid : saved[k];
        if (ctx.boxArt.validBoxGrid(value)) next[k]=value;
      }
      if (item && !Object.hasOwn(next,key(item))) return false;
      if (Object.keys(next).length) storage().setItem(boxCacheKey,JSON.stringify(next));
      else storage().removeItem(boxCacheKey);
      return true;
    } catch { return false; }
  }
  return {
    retain,
    get(item) {
      try {
        const grid=read()[key(item)];
        if (ctx.boxArt.validBoxGrid(grid)) return grid;
      } catch { /* Ainda há o troféu e a frase no perfil. */ }
    },
  };
}

// A Kami recebe só a obra e o tipo. Participantes, frase e notas ficam aqui até o envio explícito.
export async function forgeMemory({title,genre,theme,body='auto',desktop=false,signal,variation=seed(),request=fetch}) {
  if (!text(title,120) || !text(genre,48) || !['natal','terror'].includes(theme) || !Object.hasOwn(BODIES,body))
    throw new TypeError('Revise o título e o tipo de obra.');
  const payload = {tool:'plushie',title,genre,theme,size:64,seed:variation};
  let recipe, origin='local';
  if (desktop && !signal?.aborted) {
    const timeout = new AbortController();
    const cancel = ()=>timeout.abort();
    const timer = setTimeout(cancel,13000);
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      const r = await request('/api/kami-ai/studio',{
        method:'POST',headers:{'Content-Type':'application/json','X-Kami-Local':'1'},
        signal:timeout.signal,body:JSON.stringify(payload)
      });
      if (r.ok) {
        const response = await r.json();
        const q = response?.result?.recipe;
        if (validatePlushie(q) && q.theme===theme && q.seed===variation && q.size===64) {
          recipe = q;
          if(response.source==='ai') origin='ai';
        }
      }
    } catch { /* Sem rede, usar a mesma forja do convidado. */ }
    finally { clearTimeout(timer); signal?.removeEventListener('abort',cancel); }
  }
  if (signal?.aborted) return null;
  recipe ??= localPlushie(title,genre,theme,variation,64);
  if (body!=='auto') recipe = {...recipe,body};
  if (origin==='local') recipe = styleLocalPlushie(recipe,title);
  return {recipe,origin};
}

export function shelfCollection(ctx, onArrival, now=Date.now) {
  const inbox = new Map(), arrivals = new Map(), rewarded = new Set();
  const current = () => ctx.profile.get('shelf');
  const has = key => current().items.some(item=>item.id===key);
  function receive(peer,p) {
    if (!peer?.id || peer.closed || ctx.signal.aborted || !exact(p,['op','item']) || p.op!=='share' ||
        !validMemory(p.item) || !ctx.getParticipants().some(m=>m.id===peer.id) ||
        inbox.size>=8 || inbox.has(p.item.id) || has(p.item.id)) return false;
    const timestamp = now();
    if (timestamp - (arrivals.get(peer.id) ?? -Infinity) < 2500) return false;
    arrivals.set(peer.id,timestamp);
    if (arrivals.size>32) arrivals.delete(arrivals.keys().next().value);
    const name = ctx.getParticipants().find(m=>m.id===peer.id).name;
    inbox.set(p.item.id,{name,item:structuredClone(p.item)});
    ctx.badge('shelf',String(inbox.size));
    onArrival?.();
    return true;
  }
  function dismiss(key) {
    inbox.delete(key);
    ctx.badge('shelf',inbox.size ? String(inbox.size) : '');
  }
  function save(item) {
    const shelf = current();
    if (!validMemory(item) || shelf.items.length>=ITEMS || has(item.id)) return false;
    shelf.items.unshift(item);
    if (!ctx.profile.set('shelf',shelf)) return false;
    dismiss(item.id);
    return true;
  }
  function favorite(key) {
    const shelf = current();
    if (!has(key)) return false;
    const was = shelf.favorites.includes(key);
    if (!was && shelf.favorites.length>=2) return false;
    shelf.favorites = was ? shelf.favorites.filter(k=>k!==key) : [...shelf.favorites,key];
    return ctx.profile.set('shelf',shelf);
  }
  function reward(session) {
    const last = ctx.session();
    if (!session?.ended || !last?.ended || !(last.durationSec>=60) || !session.id || last.id!==session.id || rewarded.has(session.id)) return;
    rewarded.add(session.id);
    ctx.award('session:'+session.id);
  }
  return {current,has,inbox,receive,save,dismiss,favorite,reward};
}

function node(tag,cls='',value='') {
  const el=document.createElement(tag);
  if (cls) el.className=cls;
  if (value) el.textContent=value;
  return el;
}
function button(name,label,click,cls='') {
  const b=node('button',cls,label);
  b.type='button';
  if (name) b.id='ms-'+name;
  b.addEventListener('click',click);
  return b;
}
function plush(recipe,scale=1) {
  const {w,h,data}=renderPlushie(recipe);
  const art=node('canvas','ms-art');
  art.width=w; art.height=h;
  art.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
  if (scale===1) return art;
  const out=node('canvas');
  out.width=w*scale; out.height=h*scale;
  const paint=out.getContext('2d');
  paint.imageSmoothingEnabled=false;
  paint.drawImage(art,0,0,out.width,out.height);
  return out;
}
function savePng(item,scale,icon,download,work=false) {
  const a=node('a');
  let output;
  if (icon) {
    output=node('canvas');
    const factor=work?scale/4:scale;
    output.width=icon.width*factor;output.height=icon.height*factor;
    const ctx=output.getContext('2d');
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(icon,0,0,output.width,output.height);
  } else output=plush(item.recipe,scale);
  a.download='KamiHub-'+item.recipe.tag+'-'+item.id.slice(0,6)+'-'+scale+'x.png';
  if (download) return download(output,a.download);
  a.href=output.toDataURL('image/png');
  a.click();
}
function fillSelect(entries,value) {
  const el=node('select');
  for (const [key,label] of entries) {
    const option=node('option','',label);
    option.value=key;
    el.append(option);
  }
  el.value=value;
  return el;
}
function field(name,label,input) {
  const wrapper=node('label','ms-field');
  input.id='ms-'+name;
  wrapper.append(node('span','',label),input);
  return wrapper;
}
function input(value,max,placeholder) {
  const el=node('input');
  el.type='text'; el.value=value; el.maxLength=max; el.placeholder=placeholder;
  return el;
}
function candidates(ctx,session) {
  const names=session?.participants?.length ? session.participants : ctx.getParticipants().map(p=>p.name);
  const result=names.map(s=>short(s,24)).filter(s=>text(s,24)).slice(0,4);
  return result.length ? result : ['Eu'];
}
function initialTitle(title) {
  const t=short(title,120);
  if (!text(t,120) || /[\\/]|^(monitor|tela\b|screen\b|janela\b|display\b)/i.test(t)) return '';
  return t;
}
export function mountShelf(ctx) {
  const root=node('div','ms-root');
  ctx.panel.append(root);
  let page=0, mode, task, roomShare=-Infinity, disposed=false;
  const status=node('p','ms-note');
  status.setAttribute('role','status');
  const collection=shelfCollection(ctx,()=>{
    // O indicador já foi atualizado. Só desenhe as prateleiras quando estiverem visíveis.
    if (!ctx.panel.hidden && mode==='list') list();
    else if (!ctx.busy?.()) ctx.notify('Chegou uma pelúcia na Estante!');
  });
  const grids=boxGrids(ctx,collection);
  const unsubscribe=ctx.boxArt && ctx.profile.subscribe?.(section=>{
    if (section==='shelf') grids.retain();
  });
  function trophy(item) {
    if (!ctx.boxArt || !boxKind(item)) return;
    const icon=ctx.boxArt.paintProp(node('canvas','ms-art ms-kamibox'),'trofeu');
    icon.setAttribute('role','img');
    icon.setAttribute('aria-label','Troféu KamiBox');
    return icon;
  }
  function saveBoxTrophy(finish,scene) {
    if (disposed || ctx.signal.aborted) return false;
    const prize=boxMemory(finish,scene,ctx.boxArt);
    if (!prize) return false;
    const {item,grid}=prize;
    const existing=collection.current().items.find(entry=>entry.id===item.id);
    if (existing && boxKind(existing)!==boxKind(item)) return false;
    if (!existing && !collection.save(item)) return false;
    if (grid && !grids.retain(existing??item,grid)) {
      ctx.notify('Troféu guardado. Não coube a estampa neste aparelho. Baixe o PNG no palco.');
    }
    if (!existing && !ctx.panel.hidden && mode==='list') {page=0;filter='all';list();}
    return true;
  }
  function show(next,...parts) {
    task?.abort(); task=null;
    mode=next;
    status.textContent='';
    root.replaceChildren(...parts,status);
    ctx.panel.scrollTop=0;
  }
  let filter='all';
  function list() {
    const s=collection.current(), w=wardrobe(ctx.profile);
    const gacha=ctx.profile.get('gacha');
    const {automatic,targets}=stageRoster(ctx.profile,w,s,gacha);
    const memories=s.items.map(item=>({target:'memory:'+item.id,item,name:item.title,subject:{recipe:item.recipe}}));
    const myths=gacha.myths.map(m=>({target:'myth:'+m.id,name:m.name,rarity:5,subject:{recipe:m.recipe}}));
    const bought=PLUSHIES.filter(p=>w.owned.includes(p.id)).map(p=>({
      target:'plush:'+p.id,name:p.label,rarity:p.rarity,subject:{plush:p.id}
    }));
    const all=[...memories,...myths,...bought];
    const head=node('div','ms-head');
    head.append(node('h3','','Estante de pelúcias'),button('new','+ Gerar pelúcia',generate,'ms-primary'));
    const parts=[head];
    if(ctx.living?.controls)parts.push(ctx.living.controls);
    for (const {name,item} of collection.inbox.values()) {
      const b=button('',name+' compartilhou “'+item.title+'”',()=>detail(item,{from:name}),'ms-inbox');
      b.prepend(trophy(item)??plush(item.recipe));
      parts.push(b);
    }
    const groups={all:['Todas',all],memory:['Memórias',memories],catalog:['Coleção',[...myths,...bought]],
      stage:['Palco',targets.map(t=>all.find(x=>x.target===t)).filter(Boolean)]};
    if(all.length){
      const modes=node('div','ms-actions');
      modes.setAttribute('role','group');
      modes.setAttribute('aria-label','Elenco do Palco Vivo');
      for(const [key,label,auto] of [['auto-invite','Auto-convidar pelúcias',true],['solo','Só o mascote',false]]){
        const selected=auto?automatic:!automatic&&!w.stage.length;
        const choice=button(key,label,()=>{
          if(selected)return;
          if(!setAutoInvite(ctx.profile,auto))return ctx.notify('Não consegui salvar o elenco.');
          ctx.living?.rosterChanged?.();
          if(filter==='stage')filter='all';
          list();
          root.querySelector('#ms-'+key).focus({preventScroll:true});
        });
        choice.setAttribute('aria-pressed',String(selected));
        choice.setAttribute('aria-describedby','ms-stage-hint');
        modes.append(choice);
      }
      const hint=node('small','',automatic?'Até cinco pelúcias entram por vez. Use Fixar para começar uma lista manual.':
        w.stage.length?'Elenco manual. Trocar de modo limpa a seleção.':'Use + Palco para convidar até seis pelúcias.');
      hint.id='ms-stage-hint';
      parts.push(modes,hint);
      const bar=node('div','ms-groups');
      for(const [id,[name,entries]] of Object.entries(groups)){
        const tab=button('filter-'+id,name+' '+entries.length+(id==='stage'&&!automatic?'/6':''),()=>{
          filter=id;page=0;list();
          root.querySelector('#ms-filter-'+id).focus({preventScroll:true});
        });
        tab.setAttribute('aria-pressed',String(filter===id));
        bar.append(tab);
      }
      parts.push(bar);
    }
    const entries=groups[filter][1];
    const grid=node('div','ms-cabinet');
    const pages=Math.max(1,Math.ceil(entries.length/8));
    page=Math.min(page,pages-1);
    if(!entries.length) {
      const intro=node('section','ms-empty');
      const examples=node('div','ms-examples');
      for(const id of ['urso-polar','coelho','dragao'])examples.append(drawLook(node('canvas'),{plush:id}));
      const copy={
        all:['Sua coleção começa aqui','Gere uma lembrança com a Kami ou escolha uma pelúcia na loja.'],
        stage:['Escolha a turma do Palco','Volte em Todas e marque até seis pelúcias com o botão + Palco.'],
        memory:['Guarde uma lembrança','Use Gerar pelúcia e conte à Kami o que vocês jogaram ou assistiram.'],
        catalog:['Adote uma pelúcia','Encontre as 30 pelúcias da coleção na loja e na Gachapon.']
      }[filter];
      const actions=node('div','ms-actions');
      actions.append(button('visit','Ver pelúcias',()=>ctx.openTab('shop',{filter:'plush'})),button('machine','Gachapon',()=>ctx.openTab('gacha')));
      intro.append(examples,node('h4','',copy[0]),node('p','',copy[1]),actions);
      parts.push(intro);
    }
    for(const {name,item,subject,target,rarity} of entries.slice(page*8,page*8+8)){
      const active=w.stage.includes(target);
      const card=node('article','ms-tile');
      card.dataset.target=target;
      card.dataset.rarity=String(rarity||0);
      const dress=()=>ctx.openTab('pet',{target});
      const b=button('','',item?()=>detail(item):dress,'ms-item');
      const icon=trophy(item);
      const badge=node('span','ms-rarity',icon?boxBadges[boxKind(item)]:rarity?Object.values(RARITIES)[rarity-1]:'Memória');
      if (item && s.favorites.includes(item.id)) b.append(node('span','ms-star','★'));
      b.append(badge,icon??drawLook(node('canvas'),subject,w.looks[target]),node('span','ms-label',name));
      b.title=name;
      const actions=node('div','ms-tools');
      const stage=button('',active?'✓ Palco':automatic?'Fixar':'+ Palco',()=>{
        if(!toggleStage(ctx.profile,target))return ctx.notify(!active && w.stage.length>=6?'O Palco tem seis lugares. Retire uma pelúcia antes de incluir outra.':'Não foi possível salvar a seleção.');
        const y=ctx.panel.scrollTop;
        list();ctx.panel.scrollTop=y;
        const next=root.querySelector('[data-target="'+target+'"] .ms-stage')??root.querySelector('#ms-filter-stage');
        next?.focus({preventScroll:true});
      },'ms-stage');
      stage.setAttribute('aria-pressed',String(active));
      stage.setAttribute('aria-label',active?'Tirar '+name+' do Palco':automatic?'Fixar só '+name+' no Palco':'Colocar '+name+' no Palco');
      const wear=button('','Vestir',dress,'ms-dress');
      wear.setAttribute('aria-label','Vestir '+name);
      actions.append(wear,stage);
      card.append(b,actions);
      grid.append(card);
    }
    if(grid.children.length)parts.push(grid);
    if(pages>1){
      const pager=node('div','ms-actions');
      const prev=button('prev','Anterior',()=>{page--;list()});
      const next=button('next','Próxima',()=>{page++;list()});
      prev.disabled=!page;next.disabled=page===pages-1;
      pager.append(prev,node('span','',(page+1)+' / '+pages),next);
      parts.push(pager);
    }
    show('list',...parts);
  }
  function generate(suggestedTitle) {
    const s=ctx.session();
    const head=node('div','ms-head');
    head.append(button('back','‹ Estante',list),node('h3','','Pelúcia da sessão'));
    const form=node('form','ms-form');
    const title=input(initialTitle(typeof suggestedTitle === 'string' ? suggestedTitle : s?.title||ctx.getTitle()),120,'Nome do filme, série, anime ou jogo');
    title.required=true;
    const genre=fillSelect(GENRES.map(g=>[g,g]),s?.kind==='coop'?'Jogo':'Filme');
    const body=fillSelect(Object.entries(BODIES),'auto');
    const quote=input('',140,'O que vocês disseram nessa noite?');
    const names=candidates(ctx,s);
    const ratings=names.map(()=>fillSelect([['','Sem nota'],...Array.from({length:11},(_,n)=>[String(n),n+' / 10'])],''));
    const scores=node('div','ms-scores');
    names.forEach((name,i)=>scores.append(field('rating-'+i,name,ratings[i])));
    const submit=node('button','ms-primary','Gerar pelúcia');
    submit.type='submit'; submit.id='ms-generate';
    form.append(field('title','Título da obra',title),field('genre','Tipo',genre),field('body','Modelo',body),
      field('quote','Frase marcante · opcional',quote),scores,submit);
    if (ctx.desktop) form.append(node('small','','O provedor de IA habilitado recebe título e tipo da obra. Suas notas e a frase ficam no aparelho até você compartilhar.'));
    form.addEventListener('submit',e=>{
      e.preventDefault();
      if (task) return;
      const info={title:title.value.trim(),genre:genre.value,quote:quote.value.trim(),participants:names,
        ratings:ratings.map(r=>r.value===''?null:Number(r.value)),date:Date.now()};
      if (!text(info.title,120) || (info.quote && !text(info.quote,140))) {
        status.textContent='Revise o título e a frase. Evite os símbolos de marcação.';return;
      }
      make(info,body.value,s,submit);
    });
    show('form',head,form);
  }
  async function make(info,body,session,b) {
    if (task || disposed) return;
    const pending=task=new AbortController();
    const room=ctx.getClient()?.roomCode;
    b.disabled=true;
    status.textContent='A Kami está costurando…';
    const result=await forgeMemory({...info,theme:ctx.getTheme(),body,desktop:ctx.desktop,signal:pending.signal});
    if (disposed || ctx.signal.aborted || task!==pending || room!==ctx.getClient()?.roomCode) return;
    task=null; b.disabled=false;
    if (!result) return;
    const item={...info,id:id(),recipe:result.recipe};
    if (!validMemory(item)) {status.textContent='Não foi possível criar esta pelúcia.';return;}
    collection.reward(session);
    detail(item,{origin:result.origin,body,session});
  }
  function detail(item,options={}) {
    const {from,origin,body,session}=options;
    const saved=collection.has(item.id);
    const head=node('div','ms-head');
    head.append(button('back','‹ Estante',list),node('span','ms-date',new Date(item.date).toLocaleDateString('pt-BR')));
    const preview=node('div','ms-preview');
    const target='memory:'+item.id;
    const icon=trophy(item), kind=boxKind(item);
    const grid=icon && saved && boxArtwork(kind) && grids.get(item);
    preview.append(icon??(saved ? drawLook(node('canvas'),{recipe:item.recipe},wardrobe(ctx.profile).looks[target]) : plush(item.recipe)));
    if (grid) {
      icon.style.width='64px';
      const art=ctx.boxArt.boxWorkCanvas({style:kind,grid});
      art.className='ms-kamibox-work';
      art.setAttribute('role','img');
      art.setAttribute('aria-label',item.genre);
      preview.append(art);
    }
    const card=node('div','ms-card');
    card.append(node('small','',item.genre+(from?' · De '+from:origin==='ai'?' · Kami AI':origin==='local'?' · Forja local':'')),
      node('h3','',item.title));
    const people=node('ul','ms-people');
    item.participants.forEach((name,i)=>people.append(node('li','',name+(item.ratings[i]===null?'':' ★ '+item.ratings[i]+'/10'))));
    card.append(people);
    if(item.quote) card.append(node('blockquote','','“'+item.quote+'”'));
    if (icon && boxArtwork(kind)) card.append(node('small','',grid
      ? (ctx.desktop ? 'A estampa fica só neste aparelho. O compartilhamento e o backup levam o troféu e a frase.'
        : 'O backup do perfil guarda a estampa. Na sala, você compartilha só o troféu e a frase.')
      : 'A estampa ficou no aparelho de origem. O troféu e a frase estão aqui.'));
    const actions=node('div','ms-actions');
    if (!saved) actions.append(button('save','Salvar na estante',()=>{
      if (!collection.save(item)) {
        status.textContent=collection.current().items.length>=ITEMS?'A estante está cheia. O PNG continua disponível.':'Não consegui salvar. Confira o espaço no dispositivo.';return;
      }
      page=0; filter='all';
      detail(item);
      status.textContent='Pelúcia guardada!';
    },'ms-primary'));
    if (saved) {
      const fav=collection.current().favorites.includes(item.id);
      const b=button('favorite',fav?'★ Favorita':'☆ Favoritar',()=>{
        if (!collection.favorite(item.id)) {status.textContent='Escolha até duas favoritas. Tire uma estrela para trocar.';return;}
        detail(item);
      });
      b.setAttribute('aria-pressed',String(fav));
      actions.append(b,button('dress','Vestir',()=>ctx.openTab('pet',{target})));
    }
    if (origin) actions.append(button('vary','Outra versão',e=>make(item,body,session,e.currentTarget)));
    if (from) actions.append(button('decline','Dispensar',()=>{collection.dismiss(item.id);list();}));
    card.append(actions);
    const files=node('div','ms-actions');
    for(const n of [4,8]) files.append(button(n+'x','PNG '+n+'×',()=>{
      const work = grid && ctx.boxArt.boxWorkCanvas({style:kind,grid});
      savePng(item,n,work||icon,ctx.downloadPng,Boolean(work));
    }));
    files.append(button('share','Compartilhar na sala',()=>{
      if (performance.now()-roomShare<2500) {status.textContent='Aguarde alguns segundos para compartilhar de novo.';return;}
      if (!ctx.send({op:'share',item})) {status.textContent='Convide alguém para a sala antes de compartilhar.';return;}
      roomShare=performance.now();
      status.textContent='Pelúcia enviada para a sala.';
    }));
    card.append(files,node('small','','Ao compartilhar, a sala recebe a pelúcia, a data, os nomes, as notas e a frase.'));
    const split=node('div','ms-split');
    split.append(preview,card);
    show('detail',head,split);
  }
  return {
    receive:collection.receive, saveBoxTrophy,
    sync(){},
    refresh(){},
    open(options={}){ if (options?.generate) generate(options.title); else {filter='all';page=0;list()} },
    destroy(){disposed=true;unsubscribe?.();task?.abort();collection.inbox.clear();root.remove();}
  };
}
