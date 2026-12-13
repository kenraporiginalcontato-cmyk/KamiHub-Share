import { localPlushie, renderPlushie, validatePlushie } from './kami_plushie_forge.js?v=110';
import { worldCanvas } from './kami_world_assets.js?v=110';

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
    if (!session?.ended || !last?.ended || !session.id || last.id!==session.id || rewarded.has(session.id)) return;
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
function savePng(item,scale) {
  const a=node('a');
  a.href=plush(item.recipe,scale).toDataURL('image/png');
  a.download='KamiHub-'+item.recipe.tag+'-'+item.id.slice(0,6)+'-'+scale+'x.png';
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
  function show(next,...parts) {
    task?.abort(); task=null;
    mode=next;
    status.textContent='';
    root.replaceChildren(...parts,status);
    ctx.panel.scrollTop=0;
  }
  function list() {
    const s=collection.current();
    const head=node('div','ms-head');
    head.append(node('h3','','Estante de pelúcias'),button('new','+ Gerar pelúcia',()=>generate(),'ms-primary'));
    const grid=node('div','ms-grid');
    const parts=[head];
    for (const {name,item} of collection.inbox.values()) {
      const b=button('',name+' compartilhou “'+item.title+'”',()=>detail(item,{from:name}),'ms-inbox');
      b.prepend(plush(item.recipe));
      parts.push(b);
    }
    const pages=Math.max(1,Math.ceil(s.items.length/8));
    page=Math.min(page,pages-1);
    if (!s.items.length && !collection.inbox.size) {
      const intro=node('div','ms-empty');
      const rabbit=localPlushie('Coelhinho da Lua','Aventura',ctx.getTheme(),3);
      intro.append(plush(rabbit),node('h4','','Uma lembrança da sua sessão'),
        node('p','','Escolha um título para criar a primeira pelúcia. Marque até duas favoritas para acompanhar seu mascote.'));
      parts.push(intro);
    }
    for (const item of s.items.slice(page*8,page*8+8)) {
      const b=button('','',()=>detail(item),'ms-item');
      const slot=node('span','ms-slot');
      slot.append(worldCanvas({kind:'shelf',theme:item.recipe.theme}),plush(item.recipe));
      if (s.favorites.includes(item.id)) slot.append(node('span','ms-star','★'));
      b.append(slot,node('span','ms-name',item.title));
      b.title=item.title;
      grid.append(b);
    }
    if (grid.children.length) parts.push(grid);
    if (pages>1) {
      const pager=node('div','ms-actions');
      const prev=button('prev','Anterior',()=>{page--;list()});
      const next=button('next','Próxima',()=>{page++;list()});
      prev.disabled=!page; next.disabled=page===pages-1;
      pager.append(prev,node('span','',(page+1)+' / '+pages),next);
      parts.push(pager);
    }
    show('list',...parts);
  }
  function generate() {
    const s=ctx.session();
    const head=node('div','ms-head');
    head.append(button('back','‹ Estante',list),node('h3','','Pelúcia da sessão'));
    const form=node('form','ms-form');
    const title=input(initialTitle(s?.title||ctx.getTitle()),120,'Nome do filme, série, anime ou jogo');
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
    preview.append(plush(item.recipe));
    const card=node('div','ms-card');
    card.append(node('small','',item.genre+(from?' · De '+from:origin==='ai'?' · Kami AI':origin==='local'?' · Forja local':'')),
      node('h3','',item.title));
    const people=node('ul','ms-people');
    item.participants.forEach((name,i)=>people.append(node('li','',name+(item.ratings[i]===null?'':' ★ '+item.ratings[i]+'/10'))));
    card.append(people);
    if(item.quote) card.append(node('blockquote','','“'+item.quote+'”'));
    const actions=node('div','ms-actions');
    if (!saved) actions.append(button('save','Salvar na estante',()=>{
      if (!collection.save(item)) {
        status.textContent=collection.current().items.length>=ITEMS?'A estante está cheia. O PNG continua disponível.':'Não consegui salvar. Confira o espaço no dispositivo.';return;
      }
      page=0;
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
      actions.append(b);
    }
    if (origin) actions.append(button('vary','Outra versão',e=>make(item,body,session,e.currentTarget)));
    if (from) actions.append(button('decline','Dispensar',()=>{collection.dismiss(item.id);list();}));
    card.append(actions);
    const files=node('div','ms-actions');
    for(const n of [4,8]) files.append(button(n+'x','PNG '+n+'×',()=>savePng(item,n)));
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
    receive:collection.receive,
    sync(){},
    refresh(){},
    open(options={}){ if (options?.generate) generate(); else list(); },
    destroy(){disposed=true;task?.abort();collection.inbox.clear();root.remove();}
  };
}
