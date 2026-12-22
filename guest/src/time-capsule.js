import { worldCanvas } from './kami_world_assets.js?v=191';
import { renderPlushie, validatePlushie } from './kami_plushie_forge.js?v=191';
import { keysForRoom, negotiate, randomId, seal, unseal, validPacket, hexSize, ciphertext, exact } from './room-identity.js?v=191';

const RULES = {
  next:'Próxima vez juntos na sala',
  friday:'Próxima Sexta de Terror',
  date:'A partir de uma data',
  backlog:'Ao concluir o próximo item da lista',
};
const STAMPS = {heart:'Coração',popcorn:'Pipoca',laugh:'Risada',scare:'Susto'};
const MAX_DATE = 4102444800000;
const MAX_LIST = 24;
const time = x=>Number.isSafeInteger(x) && x>=0 && x<=MAX_DATE;
const plain = (s,n)=>typeof s==='string' && !!s.trim() && s.trim()===s && [...s].length<=n &&
  !/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(s);
const labels = (s,n)=>[...String(s||'').replace(/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu,' ').trim()].slice(0,n).join('').trim();
const rule = r=>typeof r==='string' && Object.hasOwn(RULES,r);
const roomName = r=>typeof r==='string' && /^[A-Z0-9]{6}$/.test(r);
function validAttachment(a) {
  return a===null ||
    (a?.kind==='stamp' && exact(a,['kind','stamp']) && typeof a.stamp==='string' && Object.hasOwn(STAMPS,a.stamp)) ||
    (a?.kind==='plushie' && exact(a,['kind','recipe']) && validatePlushie(a.recipe)) ||
    (a?.kind==='card' && exact(a,['kind','title','theme']) && plain(a.title,100) && ['natal','terror'].includes(a.theme));
}
export function validLetter(v){
  return exact(v,['text','attachment']) && plain(v.text,400) && validAttachment(v.attachment);
}
async function checkLetter(ctx,letter){
  if(!validLetter(letter))return false;
  if(!ctx.desktop)return true;
  // Somente o daemon da própria origem pode validar o conteúdo de um bilhete.
  try{
    const answer=await fetch('/api/kami-ai/social/validate',{
      method:'POST',mode:'same-origin',redirect:'error',
      headers:{'X-Kami-Local':'1','Content-Type':'application/json'},
      body:JSON.stringify({topic:'letter',payload:letter}),signal:AbortSignal.timeout(2500),
    });
    return answer.status===204;
  }catch{return false;}
}
const validMeta = v=>hexSize(v.id,32)&&time(v.created)&&v.created>0&&rule(v.rule)&&time(v.at)&&
  (v.rule==='next'? v.at===0 : v.rule==='backlog'||v.at>0);
function validRecord(v){
  return exact(v,['id','room','who','name','created','rule','at','visit','read','iv','data']) &&
    validMeta(v)&&roomName(v.room)&&hexSize(v.who,64)&&plain(v.name,24)&&hexSize(v.visit,64)&&
    typeof v.read==='boolean'&&hexSize(v.iv,24)&&ciphertext(v.data);
}
export const emptyCapsule=()=>({pending:[],inbox:[]});
export function validCapsule(v){
  return exact(v,['pending','inbox']) && [v.pending,v.inbox].every(list=>
    Array.isArray(list)&&list.length<=MAX_LIST&&list.every(validRecord)&&
    new Set(list.map(row=>row.who+row.id)).size===list.length)&&v.pending.every(row=>!row.read);
}
export function when(rule,day,now=Date.now()){
  if(rule==='next'||rule==='backlog') return 0;
  if(rule==='friday'){
    const d=new Date(now);
    d.setHours(0,0,0,0);
    d.setDate(d.getDate()+((5-d.getDay()+7)%7||7));
    return d.getTime();
  }
  if(rule!=='date'||typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [y,m,d]=day.split('-').map(Number), date=new Date(y,m-1,d);
  const today=new Date(now); today.setHours(0,0,0,0);
  if(date.getFullYear()!==y||date.getMonth()+1!==m||date.getDate()!==d||date<today||!time(+date)) return null;
  return date.getTime();
}
export function readyLetter(row,visit,now=Date.now()){
  return row.rule==='next' ? row.visit!==visit : row.at>0 && row.at<=now;
}
// Somente o marco da lista muda de zero para uma data após lacrar.
const aad=(row,box)=>['kami-v1',box,row.room,row.id,row.who,row.name,row.created,row.rule,row.rule==='backlog'?0:row.at,row.visit];
const metadata=({id,rule,created,at})=>({id,rule,created,at});
const validIncoming=p=>p?.op==='letter'&&exact(p,['op','id','rule','created','at','letter'])&&validMeta(p)&&validLetter(p.letter);
const retryMs = [1400,4500,15000,60000,180000];

export function createMailbox(ctx,{keys=keysForRoom,now=Date.now}={}){
  const client=ctx.getClient(), room=client.roomCode, me=client.localPeerId;
  const live=()=>!closed && !ctx.signal?.aborted && client===ctx.getClient() && room===client.roomCode && client.localPeerId===me;
  const read=()=>ctx.profile.get('capsule');
  const write=value=>live()&&validCapsule(value)&&ctx.profile.set('capsule',value);
  const participant=id=>ctx.getParticipants().find(p=>p.id===id);
  const peerName=id=>labels(participant(id)?.name,24)||'Convidado';
  const links=new Map(), progress=new Set(), retries=new Map();
  let closed=false, timer=0, flushing=false, more=false, keyError=false, ready=null;
  function keyring(){
    if(!ready) ready=Promise.resolve().then(()=>keys(room)).catch(()=>{
      keyError=true;
      ctx.changed?.();
      return null;
    });
    return ready;
  }
  const usable=link=>link && live() && links.get(link.id)===link && link.peer===client.peers.get(link.id) &&
    !link.peer.closed && !link.peer.interrupted && link.peer.controlDc===link.dc && link.dc?.readyState==='open';
  const identity=id=>{
    const link=links.get(id);
    return usable(link) && link.verified ? link.crypto.identity : null;
  };
  function drop(link){
    clearTimeout(link.timeout);
    links.delete(link.id);
  }
  function introduce(link,repeat=false){
    if(!usable(link)||link.verified)return;
    if(!link.intro||repeat){
      ctx.send({op:'hello',key:link.own.key,nonce:link.own.nonce},link.id);
      link.intro=true;
    }
    clearTimeout(link.timeout);
    if(link.attempt<4)link.timeout=setTimeout(()=>introduce(link,true),retryMs[link.attempt++]);
  }
  async function ensure(id){
    if(!id||id===me||!live()||!roomName(room))return null;
    const material=await keyring();
    const peer=client.peers.get(id);
    if(!material||!live()||!peer||peer.closed||peer.interrupted||peer.controlDc?.readyState!=='open')return null;
    let link=links.get(id);
    if(!usable(link)){
      if(link)drop(link);
      link={id,peer,dc:peer.controlDc,attempt:0,own:{id:me,key:material.key,nonce:randomId()},
        crypto:null,verified:false,seen:new Set(),times:[]};
      links.set(id,link);
    }
    return link;
  }
  async function sync(id){
    const link=await ensure(id);
    if(!link)return;
    if(link.verified)return flush();
    introduce(link,true);
  }
  async function send(link,payload){
    if(!usable(link)||!link.crypto||(!link.verified&&payload.op!=='proof'))return false;
    const box=await link.crypto.encode(payload);
    return usable(link)&&ctx.send(box,link.id);
  }
  async function acceptHello(link,p){
    if(link.remote){
      if(link.remote.key!==p.key||link.remote.nonce!==p.nonce)return false;
      if(!link.crypto)return false;
    }else{
      const remote={id:link.id,key:p.key,nonce:p.nonce};
      const crypto=await negotiate(await keyring(),room,link.own,remote);
      if(!usable(link))return false;
      link.remote=remote;
      link.crypto=crypto;
      introduce(link,true);
    }
    return send(link,{op:'proof'});
  }
  async function receive(peer,p){
    if(!live()||!validPacket(p)||client.peers.get(peer?.id)!==peer||peer.closed||peer.interrupted||peer.controlDc?.readyState!=='open')return false;
    try{
      if(p.op==='done'){
        if(ctx.isHost()||peer.id!==client.roomOwnerPeerId||progress.has(p.id))return false;
        progress.add(p.id);
        if(progress.size>64) progress.delete(progress.values().next().value);
        return complete();
      }
      const link=await ensure(peer.id);
      if(!link||!usable(link))return false;
      if(p.op==='hello')return await acceptHello(link,p);
      if(!link.crypto||link.seen.has(p.iv))return false;
      const body=await link.crypto.decode(p);
      if(!usable(link))return false;
      link.seen.add(p.iv);
      if(link.seen.size>64)link.seen.delete(link.seen.values().next().value);
      if(body?.op==='proof'&&exact(body,['op'])){
        if(!link.verified){
          link.verified=true;clearTimeout(link.timeout);
          ctx.verified?.(link.id,identity(link.id));
          ctx.changed?.();
          // O outro lado pode ter entrado após o envio da primeira prova.
          await send(link,{op:'proof'});
          flush();
        }
        return true;
      }
      if(!link.verified)return false;
      const who=identity(link.id);
      if(body?.op==='ack'&&exact(body,['op','id'])&&hexSize(body.id,32)){
        const state=read(), n=state.pending.length;
        state.pending=state.pending.filter(v=>v.id!==body.id||v.room!==room||v.who!==who);
        if(state.pending.length===n||!write(state))return false;
        retries.delete(body.id);
        flush();
        return true;
      }
      if(!validIncoming(body))return false;
      const exists=v=>v.room===room&&v.id===body.id&&v.who===who;
      if(!read().inbox.some(exists)){
        link.times=link.times.filter(t=>now()-t<10000);
        if(link.times.length>=5)return false;
        link.times.push(now());
        if(!await checkLetter(ctx,body.letter)||!usable(link))return false;
        const row={...metadata(body),who,room,name:peerName(link.id),read:false,visit:link.crypto.visit};
        Object.assign(row,await seal((await keyring()).local,aad(row,'inbox'),body.letter));
        if(!usable(link))return false;
        const state=read();
        if(!state.inbox.some(exists)){
          if(state.inbox.length>=MAX_LIST)return false;
          state.inbox.unshift(row);
          if(!write(state))return false;
        }
      }
      return await send(link,{op:'ack',id:body.id});
    }catch{return false;}
  }
  function complete(){
    const state=read();let changed=false;
    for (const row of state.pending)if(row.room===room&&row.rule==='backlog'&&!row.at){row.at=now();changed=true;}
    if(changed&&write(state))flush();
    return true;
  }
  function backlog(){
    if(!live()||!ctx.isHost())return;
    complete();
    const done={op:'done',id:randomId()};
    for(const id of client.peers.keys())ctx.send(done,id);
  }
  function schedule(ms){
    clearTimeout(timer);
    timer=0;
    if(live()&&Number.isFinite(ms))timer=setTimeout(flush,Math.max(50,Math.min(ms,2147480000)));
  }
  async function flush(){
    if(!live())return;
    if(flushing){more=true;return;}
    flushing=true;
    let next=Infinity;
    try{
      // Um envio de cada vez por envelope. Repetições usam IV novo e o mesmo id.
      for(const row of read().pending){
        if(row.room!==room)continue;
        const link=[...links.values()].find(l=>identity(l.id)===row.who);
        if(!link)continue;
        if(!readyLetter(row,link.crypto.visit,now())){
          if(row.at>now())next=Math.min(next,row.at-now());
          continue;
        }
        const attempt=retries.get(row.id);
        if(attempt?.visit===link.crypto.visit&&attempt.after>now()){
          next=Math.min(next,attempt.after-now());continue;
        }
        const attempts=(attempt?.visit===link.crypto.visit?attempt.attempts:0)||0;
        const delay=retryMs[Math.min(attempts,retryMs.length-1)];
        let letter;
        try {letter=await unseal((await keyring()).local,aad(row,'pending'),row);}
        catch {ctx.failed?.();continue;} // Um registro ilegível não impede os outros envios.
        if(!usable(link)||!validLetter(letter)||!read().pending.some(item=>item.id===row.id))continue;
        retries.set(row.id,{visit:link.crypto.visit,after:now()+delay,attempts:attempts+1});
        next=Math.min(next,delay);
        await send(link,{op:'letter',...metadata(row),letter});
      }
    }catch{ctx.failed?.();}
    finally{flushing=false;schedule(more?60:next);more=false;}
  }
  async function compose(id,letter,condition,day=''){
    const who=identity(id), link=links.get(id), created=now(), at=when(condition,day,created);
    if(!who||at===null||!await checkLetter(ctx,letter)||!usable(link))return false;
    const row={room,who,id:randomId(),name:peerName(id),created,rule:condition,at,visit:link.crypto.visit,read:false};
    Object.assign(row,await seal((await keyring()).local,aad(row,'pending'),letter));
    if(!live())return false;
    const s=read();
    if(s.pending.length>=MAX_LIST)return false;
    s.pending.unshift(row);
    if(!write(s))return false;
    flush();
    return true;
  }
  async function open(row){
    if(!live()||!validRecord(row)||row.room!==room)return null;
    const letter=await unseal((await keyring()).local,aad(row,'inbox'),row);
    if(!validLetter(letter)||!live())return null;
    const state=read(), found=state.inbox.find(v=>v.room===room&&v.id===row.id&&v.who===row.who);
    if(!found)return null;
    if(!found.read){found.read=true;if(!write(state))return null;}
    return letter;
  }
  function discard(row,box){
    if(!['inbox','pending'].includes(box)||row.room!==room)return false;
    const state=read();
    state[box]=state[box].filter(v=>v.room!==room||v.id!==row.id||v.who!==row.who);
    const ok=write(state);
    if(ok)retries.delete(row.id);
    return ok;
  }
  function refresh(){
    for(const link of links.values()){
      if(!client.peers.has(link.id)||link.peer.closed||link.dc!==link.peer.controlDc)drop(link);
    }
  }
  return {receive,identity,sync,compose,open,discard,backlog,flush,refresh,unavailable:()=>keyError,
    destroy(){closed=true;clearTimeout(timer);for(const link of links.values())drop(link);}};
}
function add(parent,tag,cls,label){
  const node=document.createElement(tag);
  if(cls)node.className='tc-'+cls;
  if(label)node.textContent=label;
  parent.append(node);
  return node;
}
function control(parent,label,tag,id){
  const l=add(parent,'label','field');
  add(l,'span','label',label);
  const el=add(l,tag);
  el.id='tc-'+id;
  return el;
}
function button(parent,cls,text,click){
  const el=add(parent,'button',cls,text);
  el.type='button';el.onclick=click;
  return el;
}
function art(parent,a){
  if(!a)return;
  if(a.kind==='plushie'){
    const {w,h,data}=renderPlushie(a.recipe);
    const c=add(parent,'canvas','plush');
    c.width=w;c.height=h;
    c.getContext('2d').putImageData(new ImageData(data,w,h),0,0);
  }else if(a.kind==='stamp'){
    parent.append(worldCanvas({kind:'seat',reaction:a.stamp},2));
  }else{
    const card=add(parent,'div','card');
    card.append(worldCanvas({kind:'kami',theme:a.theme,expression:a.theme==='terror'?'dark':'celebrating'},1));
    add(card,'strong','title',a.title);
  }
}
function dateField(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}

export function mountCapsule(ctx){
  const {panel,signal}=ctx, room=ctx.getClient().roomCode;
  const mailbox=createMailbox({...ctx,changed:()=>refresh(true),
    verified:(peerId,identity)=>window.dispatchEvent(new CustomEvent('kami-identity',{detail:{peerId,identity}})),
    failed:()=>ctx.notify('Não foi possível abrir a cópia local do bilhete.')});
  const wrap=add(panel,'div','wrap');
  const form=add(wrap,'form','paper');
  const heading=add(form,'div','head');
  heading.append(worldCanvas({kind:'envelope',theme:ctx.getTheme(),frame:0},1));
  add(heading,'h3',null,'Bilhete lacrado');
  const recipient=control(form,'Para quem?', 'select','recipient');
  recipient.required=true;
  const text=control(form,'Seu recado','textarea','text');
  text.required=true;text.rows=3;text.placeholder='Uma história só de vocês…';text.maxLength=800;
  const count=add(form,'small','count','0 / 400');
  text.oninput=()=>{
    text.value=[...text.value.replace(/[\r\n]+/g,' ')].slice(0,400).join('');
    count.textContent=[...text.value].length+' / 400';
  };
  const condition=control(form,'Entregar quando?', 'select','rule');
  for(const [v,t] of Object.entries(RULES))condition.add(new Option(t,v));
  const date=control(form,'Data de abertura','input','date');
  date.type='date';date.max='2099-12-31';date.value=date.min=dateField();
  condition.onchange=()=>{date.parentElement.hidden=condition.value!=='date';date.required=!date.parentElement.hidden;};
  condition.onchange();
  const attach=control(form,'Anexo opcional','select','attachment');
  const seal=add(form,'button','seal','Lacrar bilhete');
  seal.id='tc-seal';seal.type='submit';
  add(form,'small','detail','Guardado neste aparelho. Para entregar, os dois precisam voltar à sala nos mesmos navegadores. O backup não inclui bilhetes.');
  const box=add(wrap,'div','box');
  const stamp=add(box,'div','stamp');
  stamp.setAttribute('aria-hidden','true');
  add(box,'h3',null,'Cápsula do tempo');
  const list=add(box,'div','list');
  const reader=add(box,'div','reader');
  reader.hidden=true;
  let selected=null, token=0, busy=false, whoKey='',attachments=new Map();
  let intended='';
  seal.disabled=true;
  recipient.onchange=()=>{
    intended=recipient.value;
    seal.disabled=busy||!intended;
  };

  function choices(){
    const old=attach.value;
    attach.replaceChildren(new Option('Sem anexo',''));
    attachments=new Map([['',null]]);
    const addItem=(id,title,v)=>{attach.add(new Option(title,id));attachments.set(id,v);};
    for(const [key,name] of Object.entries(STAMPS))addItem(key,'Carimbo · '+name,{kind:'stamp',stamp:key});
    const title=labels(ctx.session?.().title,100)||'Uma noite com a Kami';
    addItem('card','Cartão · '+title,{kind:'card',title,theme:ctx.getTheme()});
    for(const item of ctx.profile.get('shelf').items)addItem('p-'+item.id,'Pelúcia · '+item.title,{kind:'plushie',recipe:item.recipe});
    attach.value=attachments.has(old)?old:'';
  }
  function refresh(force=false){
    mailbox.refresh();
    if(!force&&panel.hidden)return;
    const people=ctx.getParticipants().map(p=>({...p,key:mailbox.identity(p.id)})).filter(p=>p.key);
    const hash=JSON.stringify(people.map(p=>[p.id,p.key,p.name]));
    if(whoKey!==hash||force){
      whoKey=hash;
      const present=people.some(p=>p.key===intended);
      if(intended&&!present){
        intended='';
        ctx.notify('O destinatário saiu. Escolha novamente para lacrar o bilhete.');
      }
      const empty=people.length?'Escolha o destinatário':mailbox.unavailable()?'Ative o armazenamento local':'Aguardando alguém na sala…';
      recipient.replaceChildren(new Option(empty,''));
      for(const p of people)recipient.add(new Option(p.name+' · '+p.key.slice(0,6),p.key));
      recipient.value=intended;
      recipient.disabled=!people.length;
      seal.disabled=!intended||busy;
    }
  }
  function closeReader(){
    token++;selected=null;reader.hidden=true;
    reader.replaceChildren();list.hidden=false;
  }
  async function read(row){
    const job=++token;
    selected=row.id;
    const result=await mailbox.open(row).catch(()=>null);
    if(job!==token||signal.aborted)return;
    if(!result){ctx.notify('A chave deste bilhete não está disponível aqui.');closeReader();return;}
    list.hidden=true;reader.hidden=false;reader.replaceChildren();
    const sprite=worldCanvas({kind:'envelope',theme:ctx.getTheme(),frame:0},2);
    reader.append(sprite);
    const reduced=ctx.isEco()||matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!reduced)for(const frame of [1,2,3])setTimeout(()=>{
      if(job===token&&!signal.aborted&&sprite.isConnected)worldCanvas({kind:'envelope',theme:ctx.getTheme(),frame},2,sprite);
    },frame*110);
    else worldCanvas({kind:'envelope',theme:ctx.getTheme(),frame:3},2,sprite);
    add(reader,'strong','sender','De '+row.name);
    const message=add(reader,'p','message',result.text);
    if(!reduced&&!ctx.busy?.())message.classList.add('tc-opened');
    art(reader,result.attachment);
    button(reader,'back','Voltar aos bilhetes',closeReader).focus({preventScroll:true});
    reader.scrollIntoView({block:'nearest'});
  }
  function draw(){
    const {inbox,pending}=ctx.profile.get('capsule');
    const incoming=inbox.filter(v=>v.room===room), outgoing=pending.filter(v=>v.room===room);
    const unread=incoming.filter(v=>!v.read).length;
    ctx.badge('capsule',unread?String(unread)+' por abrir':'');
    list.replaceChildren();
    if(!incoming.length&&!outgoing.length)add(list,'p','empty','Quando chegar um bilhete, o selo vai brilhar aqui.');
    function item(row,inbox){
      const card=add(list,'div','entry');
      const line=inbox ? button(card,'envelope','',()=>read(row)):add(card,'div','waiting');
      if(inbox&&!row.read)line.classList.add('tc-glowing');
      line.append(worldCanvas({kind:'envelope',theme:ctx.getTheme(),frame:row.read?3:0},1));
      const info=add(line,'span','meta');
      add(info,'strong',null,(inbox?'De ':'Para ')+row.name);
      const label=row.at?new Date(row.at).toLocaleDateString('pt-BR'):RULES[row.rule];
      add(info,'small',null,inbox?(row.read?'Ler de novo':'Abrir bilhete'):label);
      const remove=button(card,'remove',inbox?'Excluir':'Cancelar',()=>{
        if(remove.dataset.confirm!=='yes'){
          remove.textContent='Confirmar?';remove.dataset.confirm='yes';
          return;
        }
        if(mailbox.discard(row,inbox?'inbox':'pending')&&selected===row.id)closeReader();
      });
    }
    for(const row of incoming)item(row,true);
    if(outgoing.length)add(list,'h4',null,'Aguardando entrega');
    for(const row of outgoing)item(row,false);
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    const target=intended&&recipient.value===intended&&ctx.getParticipants().find(p=>mailbox.identity(p.id)===intended);
    if(!target){ctx.notify('Aguarde o destinatário entrar na sala.');return;}
    const letter={text:text.value.trim(),attachment:attachments.get(attach.value)};
    if(!validLetter(letter)){ctx.notify('Escreva até 400 caracteres. Evite os sinais de maior e menor.');return;}
    if(when(condition.value,date.value)===null){ctx.notify('Escolha uma data a partir de hoje.');return;}
    busy=seal.disabled=true;
    try{
      const ok=await mailbox.compose(target.id,letter,condition.value,date.value);
      if(ok){
        text.value='';text.oninput();attach.value='';closeReader();
        ctx.notify('Bilhete lacrado para '+target.name+'.');
      }else ctx.notify('Confira o espaço da cápsula e a conexão com a sala.');
    }catch{ctx.notify('A cápsula não conseguiu lacrar o bilhete neste aparelho.');}
    finally{busy=false;refresh(true);}
  };
  const off=ctx.profile.subscribe(key=>{
    if(key==='capsule')draw();
    if(key==='shelf'&&!panel.hidden)choices();
  });
  window.addEventListener('kami-backlog-done',mailbox.backlog,{signal});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)mailbox.flush();},{signal});
  for(const id of ctx.getClient().peers.keys())mailbox.sync(id);
  draw();
  return {
    identity:mailbox.identity,receive:mailbox.receive,sync:mailbox.sync,refresh,
    open(){
      closeReader();
      date.min=dateField();
      if(date.value<date.min)date.value=date.min;
      choices();
      refresh(true);draw();
    },
    destroy(){off();mailbox.destroy();token++;wrap.remove();},
  };
}
