import { PAYOUTS } from './wardrobe-store.js?v=161';
import { WEARABLES, PLUSHIES, drawItem } from './wardrobe-art.js?v=161';
import { ITEMS, RARITIES } from './gacha-catalog.js?v=161';
import { worldCanvas } from './kami_world_assets.js?v=161';

const catalogue = new Map(ITEMS.map(i=>[i.id,i]));
// Ao vivo só exibe um prêmio. As rotas de entrega continuam restritas ao inventário clássico.
const broadcasts=new Map(catalogue);
const tiers=Object.keys(RARITIES);
for(const i of [...WEARABLES,...PLUSHIES])broadcasts.set(i.id,{...i,rarity:tiers[i.rarity-1]});
PAYOUTS.forEach((coins,i)=>broadcasts.set('coin-'+(i+1),{label:'+'+coins+' Kami Coins',rarity:tiers[i]}));
const sequence = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const hex = (s,n) => typeof s==='string' && s.length===n && /^[a-f0-9]+$/.test(s);
const roomCode = s => typeof s==='string' && /^[A-Z0-9]{6}$/.test(s);
const fields = (v,...keys) => !!v && Object.getPrototypeOf(v)===Object.prototype &&
  Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const unique = () => crypto.randomUUID().replaceAll('-','');
const MAX_LINKS=256;
const MAX_COUNT=1_000_000;
const safeName = s => [...String(s||'').replace(/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/gu,'').trim()].slice(0,24).join('')||'Participante';
export const emptyParcels = () => ({links:[]});
export function validParcels(v) {
  if(!fields(v,'links') || !Array.isArray(v.links) || v.links.length>MAX_LINKS) return false;
  const visited=new Set();
  for(const link of v.links) {
    if(!fields(link,'room','who','sent','received','pending') || !roomCode(link.room) || !hex(link.who,64) ||
      !sequence(link.sent) || !sequence(link.received) || visited.has(link.room+link.who))return false;
    visited.add(link.room+link.who);
    const p=link.pending;
    if(p!==null && (!fields(p,'id','item') || !hex(p.id,32) || !catalogue.has(p.item) || !link.sent))return false;
  }
  return true;
}
export function validGiftPacket(p) {
  if(!hex(p?.id,32)) return false;
  if(p.op==='live')return fields(p,'op','id','item') && broadcasts.has(p.item);
  if(!sequence(p.seq)||p.seq===0)return false;
  if(p.op==='ack')return fields(p,'op','id','seq');
  return p.op==='give' && fields(p,'op','id','seq','item') && catalogue.has(p.item);
}

// Uma transferência por direção e amizade. O contador recebido e a cópia são gravados
// na mesma transação. Reenvios após perda de confirmação repetem apenas o ACK.
export function parcelChannel(ctx,{now=Date.now,makeId=unique}={}){
  const client=ctx.getClient(), room=client.roomCode, local=client.localPeerId;
  const retries=new Map(), recent=new Map(), rates=new Map();
  const live=()=>!stopped && !ctx.signal?.aborted && ctx.getClient()===client &&
    client.roomCode===room && roomCode(room) && client.localPeerId===local;
  const identity=peer=>{
    if(!live() || !peer || peer.id===local || client.peers.get(peer.id)!==peer ||
      peer.closed || peer.interrupted || peer.controlDc?.readyState!=='open')return null;
    const who=ctx.identity(peer.id);
    return hex(who,64)?who:null;
  };
  function recipients(){
    if(!live())return [];
    const byKey=new Map();
    for(const p of ctx.getParticipants()){
      const who=identity(client.peers.get(p.id));
      if(who&&!byKey.has(who))byKey.set(who,{who,id:p.id,name:safeName(p.name)});
    }
    return [...byKey.values()];
  }
  const target=who=>recipients().find(r=>r.who===who);
  const read=()=>ctx.profile.get('parcels');
  const find=(data,who)=>data.links.find(link=>link.room===room&&link.who===who);
  function linkFor(data,who){
    let link=find(data,who);
    if(!link&&data.links.length<MAX_LINKS){
      link={room,who,sent:0,received:0,pending:null};
      data.links.push(link);
    }
    return link;
  }
  let timer,stopped=false;
  function flush(){
    clearTimeout(timer);
    if(!live())return;
    const tick=now();
    let wait=Infinity;
    for(const link of read().links){
      if(link.room!==room || !link.pending)continue;
      const recipient=target(link.who);
      if(!recipient)continue; // A próxima conexão verificada retoma o envio.
      const {id,item}=link.pending;
      const attempt=retries.get(id) || {deadline:0,count:0};
      if(tick>=attempt.deadline){
        const delay=[1800,5000,15000,60000][Math.min(3,attempt.count++)];
        attempt.deadline=tick+delay;
        retries.set(id,attempt);
        ctx.send({op:'give',id,item,seq:link.sent},recipient.id);
      }
      wait=Math.min(wait,attempt.deadline-tick);
    }
    if(Number.isFinite(wait)) timer=setTimeout(flush,Math.max(80,wait));
  }
  function sync(id) {
    if(!live())return;
    const who=identity(client.peers.get(id));
    if(!who)return;
    const link=find(read(),who);
    if(link?.pending) {
      retries.delete(link.pending.id);
      flush();
    }
  }
  function wrap(item,who){
    if(!catalogue.has(item)||!target(who))return false;
    const gacha=ctx.profile.get('gacha'), parcels=read();
    if(!(gacha.counts[item]>=2))return false;
    const link=linkFor(parcels,who);
    if(!link || link.pending || link.sent===0xffffffff)return false;
    link.pending={id:makeId(),item};
    link.sent++;
    gacha.counts[item]--;
    if(!ctx.profile.commit({gacha,parcels}))return false;
    flush();
    return true;
  }
  function allow(who,kind){
    const key=who+kind, t=now(), windowMs=kind==='live'?1500:10000;
    const times=(rates.get(key)||[]).filter(time=>t-time<windowMs);
    if(times.length>=(kind==='live'?1:5))return false;
    if(rates.size>=512&&!rates.has(key))rates.delete(rates.keys().next().value);
    rates.set(key,[...times,t]);
    return true;
  }
  function receive(peer,p){
    if(!validGiftPacket(p))return false;
    const who=identity(peer);
    if(!who)return false;
    const name=safeName(peer.name);
    if(p.op==='live'){
      if(recent.has(who+p.id)||!allow(who,'live'))return false;
      if(recent.size>=64)recent.delete(recent.keys().next().value);
      recent.set(who+p.id,true);
      ctx.celebrate?.('live',broadcasts.get(p.item),name);
      return true;
    }
    const parcels=read();
    if(p.op==='ack'){
      const link=find(parcels,who);
      if(link?.pending?.id!==p.id || link.sent!==p.seq)return false;
      const item=link.pending.item;
      link.pending=null;
      if(!ctx.profile.commit({parcels}))return false;
      retries.delete(p.id);
      ctx.celebrate?.('sent',catalogue.get(item),name);
      return true;
    }
    const link=linkFor(parcels,who);
    if(!link||p.seq<link.received||p.seq>link.received+1)return false;
    if(p.seq!==link.received) {
      if(!allow(who,'give'))return false;
      const gacha=ctx.profile.get('gacha');
      const count=gacha.counts[p.item]||0;
      if(count>=MAX_COUNT)return false;
      link.received=p.seq;
      gacha.counts[p.item]=count+1;
      if(!ctx.profile.commit({parcels,gacha}))return false;
      ctx.celebrate?.('gift',catalogue.get(p.item),name);
    }
    return ctx.send({op:'ack',id:p.id,seq:p.seq},peer.id);
  }
  return {wrap,receive,sync,recipients,
    pending:who=>!!find(read(),who)?.pending,
    liveSpin:item=>live()&&broadcasts.has(item)&&ctx.send({op:'live',item,id:makeId()}),
    destroy(){stopped=true;clearTimeout(timer);retries.clear();recent.clear();rates.clear()}};
}

function node(parent,tag,cls,text){
  const el=document.createElement(tag);
  el.className='gift-'+cls;
  if(text)el.textContent=text;
  if(tag==='button')el.type='button';
  parent.append(el);
  return el;
}
export function mountGifts(ctx){
  const {modal,panel,signal}=ctx;
  const noMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const form=node(panel,'form','wrap');
  const box=node(form,'div','box');
  box.setAttribute('aria-hidden','true');
  const body=node(form,'div','body');
  const title=node(body,'strong','title');
  const label=node(body,'label','label','Para quem?');
  const recipient=node(label,'select','recipient');
  recipient.id='gift-recipient';
  const detail=node(body,'small','detail');
  const tools=node(body,'div','actions');
  const cancel=node(tools,'button','cancel','Cancelar');
  cancel.id='gift-cancel';
  const confirm=node(tools,'button','confirm','Enviar presente');
  confirm.id='gift-confirm';confirm.type='submit';
  let current=null, signature='', notice, timeout, frames=[];
  const stopFx=()=>{
    clearTimeout(timeout);
    for(const token of frames)clearTimeout(token);
    frames=[];
    notice?.remove(); notice=null;
  };
  function celebrate(kind,item,name){
    if(ctx.busy()||document.hidden||signal.aborted){
      if(kind==='gift')ctx.badge?.('gacha','Presente');
      return;
    }
    stopFx();
    const fixed=ctx.isEco()||noMotion.matches;
    notice=node(modal.open?modal:document.body,'div','party');
    notice.dataset.kind=kind;
    notice.setAttribute('role','status');
    notice.classList.toggle('gift-still',fixed);
    if(kind==='live'){
      const icon=worldCanvas({kind:'capsule',rarity:item.rarity,frame:fixed?3:0},2);
      notice.append(icon);
      if(fixed&&item.slot)drawItem(icon,item.id);
      if(!fixed)for(const frame of [1,2,3])frames.push(setTimeout(()=>{
        if(ctx.busy()||document.hidden)return stopFx();
        if(frame===3&&item.slot)drawItem(icon,item.id);
        else worldCanvas({kind:'capsule',rarity:item.rarity,frame},2,icon);
      },frame*160));
    }else node(notice,'div','box');
    const text=node(notice,'div','copy');
    const lead={live:name+' girou a máquina!',sent:'Entregue a '+name,gift:'Presente de '+name};
    node(text,'small','from',lead[kind]);
    node(text,'strong','prize',item.label);
    timeout=setTimeout(stopFx,3200);
  }
  const channel=parcelChannel({...ctx,celebrate});
  function close(){current=null;panel.hidden=true}
  function refresh(){
    if(ctx.busy() || document.hidden)stopFx();
    if(!current || panel.hidden)return;
    if(!modal.open || !ctx.profile.get('gacha').counts[current.id])return close();
    const people=channel.recipients();
    const list=JSON.stringify(people);
    if(list!==signature) {
      const selected=recipient.value;
      signature=list;
      recipient.replaceChildren();
      if(!people.length)recipient.add(new Option('Aguardando um amigo…',''));
      for(const p of people)recipient.add(new Option(p.name+' · '+p.who.slice(0,6),p.who));
      if(selected)recipient.value=selected;
    }
    recipient.disabled=!people.length;
    const pending=recipient.value && channel.pending(recipient.value);
    confirm.disabled=!recipient.value || !!pending || ctx.profile.get('gacha').counts[current.id]<2;
    detail.textContent=pending?'A entrega anterior aguarda confirmação.':
      !recipient.value?'Escolha um amigo conectado e verificado.':
      'Você guarda uma cópia. Se a conexão cair, a entrega continua quando vocês voltarem.';
  }
  function open(item){
    if(!catalogue.has(item)||!(ctx.profile.get('gacha').counts[item]>=2))return false;
    current=catalogue.get(item);
    title.textContent='Embrulhar '+current.label;
    signature='';
    recipient.replaceChildren();
    panel.hidden=false;
    refresh();
    recipient.focus({preventScroll:true});
    return true;
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(!current||confirm.disabled||panel.hidden)return;
    if(channel.wrap(current.id,recipient.value)){
      close();
      ctx.notify('Presente reservado. Aguardando confirmação do amigo.');
    }else{
      refresh();
      ctx.notify('Não foi possível reservar o presente. Confira as cópias e a conexão.');
    }
  };
  cancel.onclick=close;
  recipient.onchange=refresh;
  const opts={signal};
  window.addEventListener('kami-identity',e=>{channel.sync(e.detail?.peerId);refresh()},opts);
  document.addEventListener('visibilitychange',refresh,opts);
  modal.addEventListener('close',()=>{close();stopFx()},opts);
  modal.querySelector('#studio-tabs')?.addEventListener('click',close,opts);
  const unsubscribe=ctx.profile.subscribe(k=>{if(k==='parcels'||k==='gacha')refresh()});
  for(const p of channel.recipients())channel.sync(p.id);
  return {open,liveSpin:channel.liveSpin,receive:channel.receive,refresh,
    sync(id){channel.sync(id);refresh()},
    destroy(){unsubscribe();channel.destroy();stopFx();close();form.remove()}};
}
