import { ITEMS, MACHINES, TYPES, RARITIES, duplicates, collectionSize, equip, fridayBonus,
  spin, trade, validMyth, findItem } from './gacha-catalog.js?v=100';
import { renderWorld, worldCanvas } from './kami_world_assets.js?v=100';
import { localPlushie, renderPlushie } from './kami_plushie_forge.js?v=100';

const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const code=m=>m.id.slice(0,6).toUpperCase();
function original(title,genre,theme) {
  const seed=crypto.getRandomValues(new Uint32Array(1))[0];
  const recipe=localPlushie(title,genre,theme,seed,64);
  const id=crypto.randomUUID().replaceAll('-','');
  return {id,name:'Guardião '+recipe.tag+' · '+code({id}),date:Date.now(),recipe};
}
// A versão local já está guardada. Nunca regrave quantidades antigas após o retorno da IA.
export async function refineMyth(profile,extra,title,genre,signal,request=fetch){
  const {theme,seed}=extra.recipe;
  try{
    const r=await request('/api/kami-ai/studio',{method:'POST',headers:{'X-Kami-Local':'1','Content-Type':'application/json'},
      signal, body:JSON.stringify({tool:'mythic',title,genre,theme,seed,size:64})});
    if(!r.ok)return false;
    const {result,source}=await r.json();
    const updated={...extra,recipe:result?.recipe,name:result?.name};
    if(signal.aborted || source!=='ai' || !validMyth(updated) || updated.recipe.theme!==theme ||
       updated.recipe.seed!==seed || updated.recipe.size!==64)return false;
    updated.name=[...updated.name].slice(0,27).join('')+' · '+code(extra);
    const g=profile.get('gacha'), index=g.myths.findIndex(x=>x.id===extra.id);
    if(index<0)return false;
    g.myths[index]=updated;
    return profile.set('gacha',g);
  }catch{return false}
}

function node(tag,cls='',text=''){
  const n=document.createElement(tag);
  if(cls)n.className='gg-'+cls;
  if(text)n.textContent=text;
  return n;
}
function btn(id,text,click,cls=''){
  const b=node('button',cls,text);
  b.type='button';
  if(id)b.id='gg-'+id;
  b.addEventListener('click',click);
  return b;
}
function icon(recipe){
  const {w,h,data}=renderPlushie(recipe);
  const c=node('canvas','myth');
  c.width=w;c.height=h;
  c.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
  return c;
}
const symbols={hat:'♛',frame:'▣',laser:'✦',pad:'✜',stamp:'★',jingle:'♫',weather:'☁',pet:'♥',snack:'●',toy:'◆'};
const lacquer={
  arcade:[0x1d2a41,0x14385d,0x195675,0x16988f,0x40e4b1],
  cinema:[0x411c37,0x6f2b28,0x9c4816,0xe89d2f,0xffe785],
  aurora:[0x252054,0x41237c,0x543796,0x7360ee,0xaf9bff],
};
// Repintar só o gabinete e a tampa, preservando o vidro e as cápsulas.
function machineSprite(machine,frame=0,c=document.createElement('canvas')){
  if (!lacquer[machine]) return worldCanvas({kind:'machine',theme:machine,frame},1,c);
  const {w,h,data}=renderWorld({kind:'machine',frame});
  const red=[0x481336,0x622446,0x8a1020,0xc8253c,0xf34b47];
  for(let i=0;i<data.length;i+=4){
    const y=Math.floor(i/(w*4));
    if (y>13&&y<46)continue;
    const ix=red.indexOf((data[i]<<16)|(data[i+1]<<8)|data[i+2]);
    if (ix<0)continue;
    const tint=lacquer[machine][ix];
    data[i]=tint>>16;data[i+1]=(tint>>8)&255;data[i+2]=tint&255;
  }
  c.width=w;c.height=h;
  c.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
  return c;
}
const usage={
  hat:'No avatar do seu perfil.',frame:'No perfil e nas mensagens do chat.',laser:'Na ponta do apontador.',
  pad:'No controle touch e na exibição de comandos.',stamp:'Nos balões e nos ingressos da sessão.',
  jingle:'Toca ao entrar na sala. Você pode desligar aqui.',weather:'Anima o clima da sala.',
  pet:'Na aba Mascote.',snack:'Ofereça na aba Mascote.',toy:'Brinque na aba Mascote.',
};
export function mountGacha(ctx) {
  const root=node('div','root');
  ctx.panel.append(root);
  let machine=ctx.getTheme()==='terror'?'terror':'natal', live=false, timer=0, drawing=false, mode='home', selected='', currentMyth='', destroyed=false;
  const {profile}=ctx;
  const state=()=>profile.get('gacha');
  const tokens=()=>profile.get('wallet').balance;
  const theme=()=>machine==='terror'?'terror':'natal';
  const reduced=()=>document.hidden||ctx.busy()||ctx.isEco()||matchMedia('(prefers-reduced-motion: reduce)').matches;
  function updateBalance(){
    const balance=root.querySelector('#gg-balance');
    if(balance)balance.textContent='● '+tokens()+(tokens()===1?' ficha':' fichas');
    const b=root.querySelector('#gg-spin');
    if(b)b.disabled=drawing||tokens()<1;
  }
  function show(next,...contents){
    clearTimeout(timer); drawing=false;
    mode=next;
    root.dataset.machine=machine;
    const head=node('div','head');
    if(mode!=='home')head.append(btn('back','‹ Voltar',mode==='trade'?()=>detail(selected):home));
    else head.append(node('h3','','Gachapon'));
    const value=node('strong','balance');value.id='gg-balance';
    head.append(value);
    root.replaceChildren(head,...contents);
    ctx.panel.scrollTop=0;
    updateBalance();
  }
  function machines(render){
    const grid=node('div','machines');
    const g=state();
    for(const [key,label] of Object.entries(MACHINES)){
      const total=collectionSize(g,key);
      const m=btn('machine-'+key,label,()=>{machine=key;render()});
      m.append(node('small','',total===10?'★ Troféu':total+' / 10'));
      m.setAttribute('aria-pressed',String(machine===key));
      grid.append(m);
    }
    return grid;
  }
  function home(){
    const g=state(), next=g.spins+1;
    const split=node('div','split'), mat=node('div','showcase'), card=node('div','content');
    const device=machineSprite(machine);
    mat.append(device);
    const special=fridayBonus(machine,new Date());
    const floor=next%10===0?'Lendário garantido ou superior':next%5===0?'Épico garantido ou superior':
      'Épico ou melhor em '+(5-g.spins%5)+' giros';
    card.append(node('h4','',MACHINES[machine]),node('span','',floor));
    if(special)card.append(node('strong','balance','Sexta! Chance mítica de 5%'));
    const label=node('label','check'), check=node('input');
    check.type='checkbox';check.id='gg-live';check.checked=live;
    check.onchange=()=>{live=check.checked};
    label.append(check,document.createTextNode('Girar ao vivo na sala'));
    const online=node('input');
    online.type='checkbox';online.id='gg-myth-ai';
    card.append(label);
    if(ctx.desktop&&profile.get('shelf')?.items?.length){
      const consent=node('label','check');
      consent.append(online,document.createTextNode('Se sair Mítico, enviar título e tipo da última pelúcia ao provedor de IA'));
      card.append(consent);
    }
    const roll=btn('spin','Girar · 1 ficha',()=>{
      if(drawing||destroyed)return;
      const s=ctx.session();
      // Somente nomes de memórias salvas localmente. Nunca encaminhar um título de janela capturada.
      const memory=profile.get('shelf')?.items?.[0];
      const title=memory?.title||MACHINES[machine], genre=memory?.genre||(s?.kind==='coop'?'Jogo':'Cinema');
      const result=spin(profile,machine,random,new Date(),()=>original(title,genre,theme()));
      if(!result){ctx.notify('Não foi possível girar. Confira seu saldo e espaço disponível.');return}
      drawing=true;updateBalance();
      const {item,extra,trophy,duplicate}=result;
      if(live)ctx.liveSpin(item.id);
      if(extra&&online.checked&&ctx.desktop&&memory){
        const controller=new AbortController();
        const abort=()=>controller.abort();
        ctx.signal.addEventListener('abort',abort,{once:true});
        const end=setTimeout(abort,13000);
        refineMyth(profile,extra,title,genre,controller.signal).then(changed=>{
          if(changed&&!destroyed&&mode==='myths')myths();
        }).finally(()=>{clearTimeout(end);ctx.signal.removeEventListener('abort',abort)});
      }
      const reveal=()=>detail(item.id,{trophy,duplicate,extra,won:true});
      if(reduced())return reveal();
      let frame=0;
      function animate(){
        if(destroyed)return;
        if(ctx.panel.hidden||reduced()||++frame>4){reveal();return}
        machineSprite(machine,frame%4,device);
        timer=setTimeout(animate,125);
      }
      animate();
    },'primary');
    card.append(roll);
    const actions=node('div','actions');
    actions.append(btn('vitrine','Vitrine · '+duplicates(g)+' repetidos',vitrine));
    if(g.myths.length)actions.append(btn('myths','Míticos · '+g.myths.length,myths));
    card.append(actions);
    const rules=node('details','rules');
    rules.append(node('summary','','Chances e recompensas'),
      node('p','',special?'Comum 35% · Raro 30% · Épico 20% · Lendário 10% · Mítico 5%':
        'Comum 45% · Raro 30% · Épico 15% · Lendário 8% · Mítico 2%'),
      node('p','','Cada 5º giro garante Épico ou melhor. A cada 10 giros, no mínimo Lendário. O contador vale em todas as máquinas. Dentro da raridade sorteada, primeiro vêm os itens que faltam.'),
      node('p','','Aos 10 itens, você recebe um troféu. Troque três repetidos por um item que falta ou envie uma cópia de presente.'),
      node('p','','Ganhe fichas com amigos, bingo, jogos e lembranças. Na cápsula mítica a Kami usa título e tipo da última pelúcia salva para criar uma miniatura única. O álbum comporta até 200 miniaturas.'));
    card.append(rules);
    split.append(mat,card);
    show('home',machines(home),split);
  }
  function myths(){
    const grid=node('div','album');
    for(const m of state().myths){
      const box=node('div','keepsake');
      box.append(icon(m.recipe),node('strong','',m.name),node('small','',new Date(m.date).toLocaleDateString('pt-BR')));
      grid.append(box);
    }
    show('myths',node('h4','','Míticos da Kami · 1 de 1'),grid);
  }
  function vitrine(){
    const g=state(), grid=node('div','grid');
    for(const item of ITEMS.filter(i=>i.machine===machine)){
      const count=g.counts[item.id]||0;
      const b=btn('', '', ()=>detail(item.id),'item');
      b.dataset.id=item.id;
      b.dataset.rarity=item.rarity;
      b.classList.toggle('gg-locked',!count);
      b.append(node('small','',symbols[item.type]+' '+TYPES[item.type]),node('strong','',item.label),
        node('small','',count?(g.equipped[item.type]===item.id?'Equipado':'Obtido')+(count>1?' ×'+count:''):RARITIES[item.rarity]));
      grid.append(b);
    }
    const trophy=collectionSize(g,machine)===10;
    const line=node('p',trophy?'trophy':'info',trophy?'★ Troféu de coleção · '+MACHINES[machine]:'Vale-Estrela · '+duplicates(g)+' repetidos disponíveis. Escolha um item para trocar ou presentear.');
    const content=[machines(vitrine),line,grid];
    if(g.myths.length)content.push(btn('myths','Míticos da Kami',myths));
    show('vitrine',...content);
  }
  function detail(key,result={}){
    const {trophy,duplicate,extra,won}=result;
    selected=key;currentMyth=extra?.id||'';
    const item=findItem(key), g=state(), count=g.counts[key]||0;
    const box=node('div','split');
    const mat=node('div','showcase');
    mat.dataset.rarity=item.rarity;
    mat.append(worldCanvas({kind:'capsule',theme:theme(),rarity:item.rarity,frame:3}));
    if(won&&!reduced())mat.classList.add('gg-opened');
    const card=node('div','content');
    card.append(node('span','',RARITIES[item.rarity]+' · '+TYPES[item.type]));
    const title=node('h4','',item.label);
    title.id='gg-prize';title.dataset.id=key;
    card.append(title,node('p','',usage[item.type]));
    if(trophy)card.append(node('strong','trophy','★ Troféu de coleção · '+MACHINES[machine]));
    if(duplicate&&count>1)card.append(node('span','',count===2?'1 cópia extra':(count-1)+' cópias extras'));
    if(extra)card.append(btn('myths','✦ Ver miniatura mítica',myths));
    if(count){
      const active=g.equipped[item.type]===key;
      const b=btn('equip',active?'Desequipar':'Equipar agora',()=>{
        if(!equip(profile,key))return ctx.notify('Não foi possível trocar o item.');
        if(!active)ctx.equip?.(key);
        detail(key,{extra,trophy});
      },'primary');
      b.setAttribute('aria-pressed',String(active));
      card.append(b);
      if(count>1)card.append(btn('gift','Embrulhar para presente',()=>ctx.gift(key)));
    }else{
      const b=btn('trade','Trocar 3 repetidos',()=>exchange(key),'primary');
      b.disabled=duplicates(g)<3;
      card.append(b,node('small','',duplicates(g)+' repetidos disponíveis'));
    }
    card.append(btn('vitrine','Ver vitrine',vitrine));
    box.append(mat,card);
    show('detail',box);
  }
  function exchange(key){
    const g=state();
    const form=node('div','content'), slots=[];
    const eligible=ITEMS.filter(i=>g.counts[i.id]>1);
    form.append(node('h4','','★ Vale-Estrela · '+findItem(key).label),node('p','','Escolha três cópias extras. Você mantém uma de cada item.'));
    const initial=eligible.flatMap(i=>Array(Math.min(3,g.counts[i.id]-1)).fill(i.id)).slice(0,3);
    for(let i=0;i<3;i++){
      const slot=node('select');
      slot.setAttribute('aria-label','Repetido '+(i+1));
      for(const item of eligible){
        const choice=node('option','',item.label+' · '+(g.counts[item.id]-1)+' extra');
        choice.value=item.id;slot.append(choice);
      }
      slot.value=initial[i];slots.push(slot);form.append(slot);
    }
    form.append(btn('confirm','Confirmar troca',()=>{
      if(!trade(profile,slots.map(s=>s.value),key))return ctx.notify('Confira as cópias disponíveis e escolha três repetidos.');
      detail(key,{trophy:collectionSize(state(),machine)===10,won:true});
    },'primary'));
    show('trade',form);
  }
  const unsubscribe=profile.subscribe(section=>{
    if(destroyed||ctx.panel.hidden)return;
    if(section==='wallet') updateBalance();
    if(section==='gacha'&&!drawing)queueMicrotask(()=>{
      if(destroyed||ctx.panel.hidden||drawing)return;
      if(mode==='vitrine')vitrine();
      else if(mode==='detail'&&!root.querySelector('.gg-opened'))detail(selected,{extra:state().myths.find(m=>m.id===currentMyth)});
    });
  });
  return {
    open:home,
    refresh(){if(ctx.panel.hidden&&drawing){clearTimeout(timer);drawing=false}},
    destroy(){destroyed=true;unsubscribe();clearTimeout(timer);root.remove()},
  };
}
