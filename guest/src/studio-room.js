import { mountLiveStage } from './live-stage.js?v=191';
import { studioStore } from './social-profile.js?v=191';
import { mountShelf } from './memory-shelf.js?v=191';
import { paintProp, boxWorkCanvas, validBoxGrid } from './kamibox-art.js?v=191';
import { blake3Hex } from './blake3-lite.js?v=191';
import { mountPet, petStage } from './room-pet.js?v=191';
import { wardrobe } from './wardrobe-store.js?v=191';
import { mountCapsule } from './time-capsule.js?v=191';
import { mountWallet } from './kami-wallet.js?v=191';
import { ITEMS } from './gacha-catalog.js?v=191';
import { mountGacha } from './gacha.js?v=191';
import { mountGifts } from './gacha-gifts.js?v=191';
import { mountCosmetics } from './gacha-cosmetics.js?v=191';

import { mountShop } from './kami-shop.js?v=191';

const modules={
  shelf:['Pelúcias',ctx=>mountShelf({...ctx,boxArt:{paintProp,boxWorkCanvas,validBoxGrid,blake3Hex}})],
  pet:['Guarda-roupa',mountPet],
  shop:['Loja da Kami',mountShop],
  gacha:['Gachapon',mountGacha],
  capsule:['Bilhetes',mountCapsule]
};
const uid=()=>crypto.randomUUID().replaceAll('-','');
const safe=(v,n=120)=>[...String(v??'').replace(/[\p{Cc}\p{Cs}<>\u202a-\u202e\u2066-\u2069]/gu,'').trim()].slice(0,n).join('');
function add(parent,tag,id,label){
  const e=document.createElement(tag);
  if(id)e.id=id;
  if(label)e.textContent=label;
  if(tag==='button')e.type='button';
  parent.append(e);
  return e;
}
export function mountStudio(ctx){
  const {desktop,signal}=ctx;
  document.getElementById('studio-dock')?.remove();
  document.getElementById('studio-dialog')?.remove();
  const profile=studioStore(ctx);
  const views=new Map(),tabs=new Map(),panels=new Map(),badges=new Map();
  const dock=add(desktop?document.querySelector('.room-watchlist-bar').parentElement:document.querySelector('#guest-side-panel'),'div','studio-dock');
  if(desktop)document.querySelector('.room-watchlist-bar').before(dock);
  else document.querySelector('.guest-drawer-head').after(dock);
  const corner=add(dock,'div','studio-corner');
  const bar=add(dock,'div','studio-controls');
  const launch=add(bar,'button','studio-open','Estúdio');
  const roll=add(bar,'button','studio-roll');
  roll.onclick=()=>openTab('gacha');
  const quick=add(ctx.toolbar,'button','studio-menu','Estúdio');
  const stageQuick=add(ctx.toolbar,'button','studio-live-stage','🐾 Palco na Sala');
  stageQuick.title='Mostrar ou ocultar os mascotes da sala andando no palco';
  const modal=add(document.body,'dialog','studio-dialog');
  modal.setAttribute('aria-labelledby','studio-title');
  const header=add(modal,'header','studio-header');
  add(header,'strong','studio-title','Estúdio 16-bit');
  const account=add(header,'button','studio-balance');
  const amount=add(account,'span','studio-amount');
  add(account,'span','studio-unit','Kami Coins');
  account.title='Como ganhar Kami Coins';
  const close=add(header,'button','studio-close','×');
  close.setAttribute('aria-label','Fechar Estúdio');
  const info=add(modal,'aside','studio-info');
  info.hidden=true;
  account.setAttribute('aria-controls',info.id);
  function showInfo(visible){
    account.setAttribute('aria-expanded',String(visible));
    info.hidden=!visible;
  }
  showInfo(false);
  account.onclick=()=>showInfo(info.hidden);
  const minutes=add(info,'strong');
  add(info,'span',null,'+1 por minuto ativo com amigos, até 180 por dia. +10 por partida, bingo ou sessão de pelo menos 1 minuto. Vitória vale mais 5. Aguarde 5 s entre partidas premiadas.');
  if (ctx.openProfile) {
    const backup=add(info,'button','studio-profile','Backup do perfil');
    backup.onclick=()=>{showInfo(false);modal.close();ctx.openProfile();};
  }
  const hide=add(info,'button',null,'Entendi');
  hide.onclick=()=>{showInfo(false);account.focus()};
  const gain=add(roll,'span','studio-gain');
  gain.hidden=true;
  gain.setAttribute('role','status');
  let previousBalance=null, gainTimer;
  function balance(){
    const w=profile.get('wallet');
    const value=w.balance.toLocaleString('pt-BR');
    roll.replaceChildren(document.createTextNode(value),gain);
    if(previousBalance!==null && previousBalance!==w.balance) {
      clearTimeout(gainTimer);
      gain.hidden=w.balance<previousBalance;
      if(!gain.hidden){
        gain.textContent='+'+(w.balance-previousBalance);
        gainTimer=setTimeout(()=>{gain.hidden=true},3800);
      }
    }
    previousBalance=w.balance;
    amount.textContent=value;
    minutes.textContent='Tempo em sala · '+w.daily+' / 180';
    account.setAttribute('aria-label',value+' Kami Coins · Como ganhar');
    roll.title='Gachapon · '+value+' Kami Coins';roll.setAttribute('aria-label',roll.title);
  }
  profile.subscribe(s=>{if(s==='wallet')balance()});
  balance();
  close.onclick=()=>modal.close();
  const nav=add(modal,'nav','studio-tabs');
  nav.setAttribute('aria-label','Coleções e atividades');
  const status=add(modal,'div','studio-status');
  const wrap=add(modal,'section','studio-gift');
  wrap.hidden=true;
  status.setAttribute('role','status');
  let active='shelf',latest=null,current=null,tipTimer,tip;
  const options={signal};
  const session=()=>current ? {...current,durationSec:Math.max(0,Math.round((Date.now()-current.started)/1000))}
    : latest??{title:ctx.getTitle(),kind:ctx.kind(),participants:names(),id:'',ended:false,durationSec:0};
  function names(){return ctx.getParticipants().slice(0,4).map(v=>v.name)}
  function start({title,kind}={}){
    if(!current) current={id:uid(),started:Date.now(),participants:names(),ended:false};
    current.title=safe(title||ctx.getTitle()||current.title);
    current.kind=kind==='cinema'?'cinema':'coop';
    tip?.remove();
  }
  function finish(details={}){
    if(!current)return;
    latest={...session(),ended:true};
    if(details.title)latest.title=safe(details.title);
    if(details.participants?.length) latest.participants=details.participants.slice(0,4).map(n=>safe(n,24));
    if(Number.isFinite(details.durationSec))latest.durationSec=details.durationSec;
    current=null;
    window.dispatchEvent(new CustomEvent('kami-session-end',{detail:latest}));
    badge('shelf','Nova sessão');
    if(!desktop){
      tip?.remove();
      tip=add(ctx.toolbar,'button','studio-guest-finish','Gerar pelúcia da sessão');
      tip.onclick=generate;
    }
    refresh();
  }
  function badge(key,value){
    if(!tabs.has(key))return;
    const text=safe(value,24);
    if(text)badges.set(key,text);else badges.delete(key);
    const count=badges.size;
    for(const btn of [launch,quick]){
      btn.classList.toggle('studio-unread',count>0);
      btn.title=count?[...badges.values()].join(' · '):'Estúdio 16-bit';
    }
    tabs.get(key).classList.toggle('studio-unread',!!text);
    tabs.get(key).title=text||modules[key][0];
  }
  function notify(text){
    if(!modal.open)return ctx.notify(text);
    clearTimeout(tipTimer);
    status.textContent=text;
    tipTimer=setTimeout(()=>{status.textContent=''},4500);
  }
  function openTab(key,opts={}){
    if(!tabs.has(key)||signal.aborted)return;
    if(ctx.isInputCaptured())return ctx.notify('Solte o controle remoto para abrir o Estúdio.');
    ctx.closeToolbar();
    active=key;
    showInfo(false);
    wrap.hidden=true;
    status.textContent='';
    for(const [name,btn] of tabs){
      panels.get(name).hidden=name!==key;
      btn.setAttribute('aria-pressed',String(name===key));
    }
    badge(key,'');
    if(!modal.open)modal.showModal();
    views.get(key)?.open?.(opts);
    panels.get(key).scrollTop=0;
    refresh();
  }
  const generate=()=>openTab('shelf',{generate:true});
  launch.onclick=quick.onclick=()=>openTab(active);
  document.querySelector('#session-plushie')?.addEventListener('click',generate,options);
  function petItems(){
    const {counts,equipped}=profile.get('gacha');
    const items=[];
    for(const item of ITEMS){
      if(!counts[item.id])continue;
      if(item.type==='pet')items.push(item);
      if(['toy','snack'].includes(item.type) && (counts[item.id]>1||equipped[item.type]===item.id)){
        items.push({...item,consumable:true,action:item.type,
          label:item.label+(counts[item.id]>1?' ×'+(counts[item.id]-1):' · equipado')});
      }
    }
    return items;
  }
  function usePetItem(id){
    const gacha=profile.get('gacha');
    if(!petItems().some(i=>i.id===id&&i.consumable))return false;
    if(gacha.counts[id]===1)return true;
    gacha.counts[id]--;
    return profile.set('gacha',gacha);
  }
  const shared={...ctx,modal,profile,corner,session,openTab,badge,notify,petItems,usePetItem,
    getRoomPets:ctx.getRoomPets,
    onRoomPetInteract:ctx.onRoomPetInteract,
    toggleLiveStage:()=>{ctx.closeToolbar?.();return shared.living?.toggleExpanded?.();},
    identity:id=>views.get('capsule')?.identity(id),
    liveSpin:id=>views.get('gifts')?.liveSpin(id),gift:id=>views.get('gifts')?.open(id),
    equip:id=>views.get('cosmetics')?.equip(id),
    busy:()=>ctx.busy()||!!document.fullscreenElement};
  shared.living=mountLiveStage(shared);
  stageQuick.onclick=()=>shared.toggleLiveStage();
  views.set('living',shared.living);
  const credit=mountWallet(shared);
  for(const [topic,[title,mount]] of Object.entries(modules)){
    const tab=add(nav,'button','studio-tab-'+topic);
    const compact={shelf:'Pelúcias',pet:'Roupas',shop:'Loja',gacha:'Giros',capsule:'Bilhetes'};
    tab.setAttribute('aria-label',title);
    tab.title=title;
    add(tab,'span',null,title).className='studio-full';
    add(tab,'span',null,compact[topic]).className='studio-short';
    const panel=add(modal,'section','studio-'+topic);
    tab.setAttribute('aria-controls',panel.id);
    panel.setAttribute('aria-label',title);
    panel.className='studio-page';panel.hidden=true;
    tabs.set(topic,tab);panels.set(topic,panel);
    tab.onclick=()=>openTab(topic);
    views.set(topic,mount({...shared,panel,send:(payload,id)=>ctx.sendTo(topic,payload,id)}));
  }
  views.set('gifts',mountGifts({...shared,panel:wrap,send:(payload,id)=>ctx.sendTo('gifts',payload,id)}));
  views.set('cosmetics',mountCosmetics({...shared,send:(payload,id)=>ctx.sendTo('cosmetics',payload,id)}));
  function refresh(){
    if(signal.aborted)return;
    if(!desktop){
      if(ctx.videoActive()&&!current)start({kind:ctx.kind()});
      else if(!ctx.videoActive()&&current){finish();return}
    }
    if(current && !current.title)current.title=safe(ctx.getTitle());
    if(current && names().length>current.participants.length)current.participants=names();
    for(const view of views.values())view.refresh?.();
  }
  modal.addEventListener('close',()=>{for(const panel of panels.values())panel.hidden=true;refresh()});
  modal.addEventListener('keydown',e=>e.stopPropagation());
  document.addEventListener('fullscreenchange',refresh,options);
  function getLocalPetLook() {
    try {
      const pet = profile.get('pet');
      const wd = wardrobe(profile);
      const look = wd?.looks?.['pet:' + pet.species] || {};
      return { species: pet.species, stage: petStage(pet).level, look: { ...look } };
    } catch {
      return { species: 'bunny', stage: 1, look: {} };
    }
  }
  function syncLive() {
    shared.living?.rosterChanged?.();
  }
  function reactRemotePet(fromId, targetId, actionId) {
    shared.living?.reactRemote?.(fromId, targetId, actionId);
  }
  return {start,finish,openTab,refresh,profile,getLocalPetLook,syncLive,reactRemotePet,
    saveBoxTrophy:(finish,scene)=>views.get('shelf').saveBoxTrophy(finish,scene),
    rewardMemory(){if(!current && latest?.ended && latest.durationSec>=60)credit('session:'+latest.id)},
    sync:id=>{for(const view of views.values())view.sync?.(id)},
    receive:(peer,topic,payload)=>views.get(topic)?.receive?.(peer,payload),
    destroy(){
      clearTimeout(tipTimer);clearTimeout(gainTimer);
      for(const view of views.values())view.destroy?.();
      profile.destroy();
      modal.remove();dock.remove();quick.remove();stageQuick.remove();tip?.remove();
    }};
}
