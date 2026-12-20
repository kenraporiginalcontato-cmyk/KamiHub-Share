import { ITEMS, MACHINES, TYPES, RARITIES, duplicates, collectionSize, equip, fridayBonus,
  trade, validMyth, findItem } from './gacha-catalog.js?v=148';
import { PAYOUTS, REFUNDS, rarityOdds, spin, spinPrice, wardrobe, shopItem, toggleStage, wear } from './wardrobe-store.js?v=148';
import { WEARABLES, PLUSHIES, drawItem } from './wardrobe-art.js?v=148';
import { renderWorld, worldCanvas } from './kami_world_assets.js?v=148';
import { localPlushie, renderPlushie } from './kami_plushie_forge.js?v=148';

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
  const ranks=Object.keys(RARITIES);
  const priceLabel=price=>[
    price?.tickets?price.tickets+(price.tickets===1?' vale':' vales'):'',
    price?.cost?price.cost+' Kami Coins':''
  ].filter(Boolean).join(' + ');
  function updateBalance(){
    const w=wardrobe(profile);
    for(const [id,count] of [['spin',1],['spin-five',5]]){
      const b=root.querySelector('#gg-'+id);
      if(!b)continue;
      const cost=spinPrice(w,count);
      b.disabled=drawing||tokens()<cost.cost;
      b.querySelector('small').textContent=priceLabel(cost);
      b.title=tokens()<cost.cost?'Faltam '+(cost.cost-tokens())+' Kami Coins':'';
    }
    const vouchers=root.querySelector('#gg-tickets');
    if(vouchers)vouchers.textContent=w.tickets?w.tickets+(w.tickets===1?' vale de giro':' vales de giro'):'';
  }
  function show(next,...contents){
    clearTimeout(timer); drawing=false;
    mode=next;
    root.dataset.machine=machine;
    if(mode!=='home'){
      const head=node('div','head');
      head.append(btn('back','‹ Voltar',mode==='trade'?()=>detail(selected):home),node('strong','',MACHINES[machine]));
      contents.unshift(head);
    }
    root.replaceChildren(...contents);
    ctx.panel.scrollTop=0;
    updateBalance();
  }
  function miniature(id){
    if(!id){
      const img=node('img','coin');
      img.src=new URL('../assets/wardrobe/coin.png',import.meta.url);
      img.alt='';
      return img;
    }
    const c=node('canvas','mini');
    drawItem(c,id);
    return c;
  }
  function machines(render){
    const grid=node('div','machines'),g=state();
    const labels={natal:'Natal',terror:'Terror',arcade:'Fliperama',cinema:'Cinema',aurora:'Aurora'};
    for(const [key,label] of Object.entries(labels)){
      const m=btn('machine-'+key,'',()=>{machine=key;render()});
      m.title=MACHINES[key];
      m.append(miniature(PLUSHIES.find(item=>item.machine===key).id),node('span','',label));
      if(render===vitrine){
        const total=collectionSize(g,key);
        m.append(node('small','',total===10?'★ Troféu':total+' / 10'));
      }
      m.setAttribute('aria-pressed',String(machine===key));
      grid.append(m);
    }
    return grid;
  }
  function history(){
    const records=wardrobe(profile).history;
    if(!records.length)return;
    const line=node('div','log');
    for(const p of records){
      const item=shopItem(p.id);
      const row=node('div','entry');
      row.dataset.rarity=ranks[p.rarity-1];
      const desc=node('span');
      desc.append(node('strong','',item?.label||'Pacote de moedas'),
        node('small','',MACHINES[p.machine]+' · '+new Date(p.date).toLocaleDateString('pt-BR')));
      row.append(miniature(p.id),desc,node('span','',p.coins?'+'+p.coins+' Kami Coins':RARITIES[row.dataset.rarity]));
      line.append(row);
    }
    show('history',node('h4','','Últimos prêmios'),line);
  }
  function reveal(results){
    const grid=node('div','prizes');
    grid.classList.toggle('gg-batch',results.length>1);
    for(const [i,p] of results.entries()){
      const item=shopItem(p.id),rank=ranks[p.rarity-1];
      const card=node('div','prize');
      card.dataset.rarity=rank;
      const mat=node('div','showcase');
      if(!reduced())mat.classList.add('gg-opened');
      mat.append(miniature(p.id));
      const title=node('h4','',item?.label||(p.rarity===5?'Jackpot!':'Pacote de moedas'));
      if(i===0)title.id='gg-prize';
      title.dataset.id=p.id||'coin-'+p.rarity;
      card.append(mat,node('small','',RARITIES[rank]),title);
      if(p.coins)card.append(node('strong','balance',(item?'Repetido · ':'')+'+'+p.coins+' Kami Coins'));
      if(p.extra)card.append(btn('','+ Pelúcia mítica',myths));
      if(item?.slot==='plush'){
        const target='plush:'+item.id;
        const action=btn('','Colocar no Palco!',()=>{
          if(wardrobe(profile).stage.includes(target))return;
          if(!toggleStage(profile,target))return ctx.notify('Já tem seis pelúcias no Palco? Abra a estante para trocar uma.');
          check();
        },'primary');
        function check(){
          const on=wardrobe(profile).stage.includes(target);
          action.textContent=on?'✓ No Palco':'Colocar no Palco!';
          action.disabled=on;
        }
        check();
        card.append(action);
      }else if(item){
        const action=btn(i===0?'wear':'','Vestir agora!',()=>{
          const target='pet:'+profile.get('pet').species;
          if(!wear(profile,target,item.slot,item.id))return ctx.notify('Não foi possível salvar o look. Tente de novo.');
          ctx.openTab('pet',{target,item:item.id});
        },'primary');
        card.append(action);
      }
      grid.append(card);
    }
    const buttons=node('div','actions');
    buttons.append(btn('again','Voltar à máquina',home,'primary'),btn('history','Últimos prêmios',history),btn('vitrine','Coleção clássica',vitrine));
    show('prizes',grid,buttons);
  }
  function home(){
    const g=state(),next=g.spins+1,w=wardrobe(profile);
    const split=node('div','arcade'),mat=node('div','cabinet'),card=node('div','console');
    const device=machineSprite(machine);
    device.className='gg-device';
    const shelf=node('div','shelf');
    const stock=[...PLUSHIES,...WEARABLES].filter(i=>i.machine===machine);
    const collected=stock.filter(i=>w.owned.includes(i.id)).length;
    const preview=node('div','samples');
    const today=new Date(),special=fridayBonus(machine,today);
    const odds=rarityOdds(machine,today,g.spins);
    for(const [i,rank] of ranks.entries()){
      const sample=node('div','sample');
      sample.dataset.rarity=rank;
      sample.title=RARITIES[rank]+' · chance no próximo giro de '+odds[i]+'%';
      sample.append(worldCanvas({kind:'capsule',theme:theme(),rarity:rank,frame:0}),node('span','',odds[i]+'%'));
      preview.append(sample);
    }
    const prizes=node('details','catalog');
    prizes.open=ctx.panel.clientWidth>=720;
    const lines=node('div','sheet');
    for(const item of stock){
      const unlocked=w.owned.includes(item.id);
      const link=btn('','',()=>ctx.openTab('shop',{item:item.id}));
      link.title=item.label+' · '+RARITIES[ranks[item.rarity-1]]+(unlocked?' · Já é seu':' · Ver na loja');
      link.setAttribute('aria-label',link.title);
      link.dataset.rarity=ranks[item.rarity-1];
      link.append(miniature(item.id));
      if(unlocked)link.append(node('span','','✓'));
      lines.append(link);
    }
    const summary=node('summary','','Prêmios da máquina');
    summary.append(node('small','','Toque para ver na loja'));
    prizes.append(summary,lines);
    const jackpot=node('span','jackpot','Jackpot  +'+PAYOUTS.at(-1));
    jackpot.prepend(miniature(null));
    const display=node('div','display');
    display.append(device,jackpot,worldCanvas({kind:'capsule',theme:theme(),rarity:'epic',frame:0}),
      worldCanvas({kind:'capsule',theme:theme(),rarity:'legendary',frame:0}));
    shelf.append(display);
    mat.append(shelf);
    const banner=node('div','banner');
    banner.append(node('h4','',MACHINES[machine]),node('small','',collected+' / '+stock.length));
    const floor=next%10===0?'Próximo giro · Lendário ou melhor':next%5===0?'Próximo giro · Épico ou melhor':
      'Épico ou melhor em '+(5-g.spins%5)+' giros';
    const meter=node('div','meter');
    meter.setAttribute('aria-label',g.spins%10+' de dez giros');
    for(let i=1;i<=10;i++)meter.append(node('span',i<=g.spins%10?'filled':'empty',i%5===0?'★':''));
    const badge=node('small','vouchers');badge.id='gg-tickets';
    const reward=node('div','reward');
    reward.append(node('strong','',floor),badge);
    card.append(banner,preview,reward,meter);
    if(special)card.append(node('strong','balance','Sexta! Chance mítica de 5%'));
    const label=node('label','check'),check=node('input');
    check.type='checkbox';check.id='gg-live';check.checked=live;
    check.onchange=()=>{live=check.checked};
    label.append(check,document.createTextNode('Girar ao vivo na sala'));
    const online=node('input');
    online.type='checkbox';online.id='gg-myth-ai';
    const controls=node('div','turns');
    for(const count of [1,5]){
      const turn=btn(count===1?'spin':'spin-five','',()=>start(count),count===1?'primary':'bundle');
      turn.append(node('strong','',count===1?'1 giro':'5 giros'),node('small'));
      controls.append(turn);
    }
    card.append(controls,label);
    if(ctx.desktop&&profile.get('shelf')?.items?.length){
      const consent=node('label','check');
      consent.append(online,document.createTextNode('Mítico com IA · enviar título e tipo da última pelúcia'));
      card.append(consent);
    }
    function start(count){
      if(drawing||destroyed)return;
      const date=new Date();
      if(fridayBonus(machine,date)!==special||state().spins!==g.spins){
        home();
        ctx.notify('As chances de giro mudaram. Confira antes de girar.');
        return;
      }
      const s=ctx.session();
      // Somente nomes de memórias salvas localmente. Nunca encaminhar um título de janela capturada.
      const memory=profile.get('shelf')?.items?.[0];
      const title=memory?.title||MACHINES[machine],genre=memory?.genre||(s?.kind==='coop'?'Jogo':'Cinema');
      const results=spin(profile,machine,random,date,()=>original(title,genre,theme()),count);
      if(!results){ctx.notify('Não foi possível girar. Confira seu saldo e o espaço disponível.');return}
      drawing=true;
      updateBalance();
      // Uma só celebração para o melhor resultado de cada lote.
      const best=results.reduce((a,b)=>a.rarity>=b.rarity?a:b);
      if(live){
        try{ctx.liveSpin(best.id||'coin-'+best.rarity)}
        catch{ctx.notify('Prêmio salvo. Não foi possível mostrar o giro à sala.')}
      }
      const extra=best.extra;
      if(extra&&online.checked&&ctx.desktop&&memory){
        const controller=new AbortController();
        const abort=()=>controller.abort();
        ctx.signal.addEventListener('abort',abort,{once:true});
        const end=setTimeout(abort,13000);
        refineMyth(profile,extra,title,genre,controller.signal).then(changed=>{
          if(changed&&!destroyed&&mode==='myths')myths();
        }).finally(()=>{clearTimeout(end);ctx.signal.removeEventListener('abort',abort)});
      }
      if(reduced())return reveal(results);
      for(const b of root.querySelectorAll('button'))b.disabled=true;
      let frame=0;
      function animate(){
        if(destroyed)return;
        if(ctx.panel.hidden){drawing=false;return}
        if(reduced()||++frame>8){reveal(results);return}
        if(frame<=4)machineSprite(machine,frame%4,device);
        else{
          const capsule=worldCanvas({kind:'capsule',theme:theme(),rarity:ranks[best.rarity-1],frame:frame-5});
          capsule.className='gg-capsule';
          (frame===5?device:display.querySelector('.gg-capsule')).replaceWith(capsule);
        }
        timer=setTimeout(animate,95);
      }
      animate();
    }
    const actions=node('div','actions');
    const legacy=duplicates(g);
    actions.append(btn('vitrine','Coleção clássica'+(legacy?' · '+legacy+' extras':''),vitrine));
    if(g.myths.length)actions.append(btn('myths','Míticos · '+g.myths.length,myths));
    const recent=btn('history','Últimos prêmios',history);
    recent.disabled=!w.history.length;
    actions.append(recent);
    const rules=node('details','rules');
    rules.append(node('summary','','Chances e garantias'),
      node('p','','Chances básicas · '+rarityOdds(machine,today).map((n,i)=>RARITIES[ranks[i]]+' '+n+'%').join(' · ')),
      node('p','','As cápsulas indicam as chances do próximo giro. A cada 5 giros, pelo menos um Épico. No décimo, Lendário ou melhor. O contador vale para todas as máquinas. Sexta de Terror tem chances maiores às sextas.'),
      node('p','','Em cada raridade, 85% de chance de pelúcia ou acessório e 15% de pacote de moedas. Quem já completou aquela raridade ganha reembolso por repetido.'),
      node('p','','Do Comum ao Mítico, os pacotes valem '+PAYOUTS.join(' / ')+' Kami Coins e os repetidos devolvem '+REFUNDS.join(' / ')+'. Vales de giro são usados primeiro.'),
      node('p','','Míticos também rendem uma miniatura única até o limite de 200. Nos 5 giros, só a melhor cápsula aparece ao vivo.'),
      node('p','','Com amigos na sala, ganhe 1 Kami Coin por minuto ativo, até 180 por dia. Partidas, sessões e bingo valem 10. Destaques ganham mais 5.'));
    const footer=node('div','footer');
    footer.append(rules,actions);
    split.append(mat,card);
    show('home',machines(home),split,prizes,footer);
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
    if(section==='wallet'||section==='wardrobe') updateBalance();
    if(section==='gacha'&&!drawing)queueMicrotask(()=>{
      if(destroyed||ctx.panel.hidden||drawing)return;
      if(mode==='vitrine')vitrine();
      else if(mode==='detail'&&!root.querySelector('.gg-opened'))detail(selected,{extra:state().myths.find(m=>m.id===currentMyth)});
    });
  });
  return {
    open:home,
    refresh(){
      if(ctx.panel.hidden&&drawing){clearTimeout(timer);drawing=false}
      if(!ctx.panel.hidden&&reduced())root.querySelectorAll('.gg-opened').forEach(el=>el.classList.remove('gg-opened'));
    },
    destroy(){destroyed=true;unsubscribe();clearTimeout(timer);root.remove()},
  };
}
