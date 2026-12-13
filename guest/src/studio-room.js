import { studioStore } from './social-profile.js?v=110';
import { mountShelf } from './memory-shelf.js?v=110';
import { mountPet } from './room-pet.js?v=110';
import { mountCapsule } from './time-capsule.js?v=110';
import { mountWallet } from './kami-wallet.js?v=110';
import { ITEMS } from './gacha-catalog.js?v=110';
import { mountGacha } from './gacha.js?v=110';
import { mountGifts } from './gacha-gifts.js?v=110';
import { mountCosmetics } from './gacha-cosmetics.js?v=110';

const modules={shelf:['Pelúcias',mountShelf],pet:['Mascote',mountPet],capsule:['Bilhetes',mountCapsule],gacha:['Gachapon',mountGacha]};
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
  const profile=studioStore(ctx);
  const views=new Map(),tabs=new Map(),panels=new Map(),badges=new Map();
  const dock=add(desktop?document.querySelector('.room-watchlist-bar').parentElement:document.querySelector('#guest-side-panel'),'div','studio-dock');
  if(desktop)document.querySelector('.room-watchlist-bar').before(dock);
  else document.querySelector('.guest-drawer-head').after(dock);
  const corner=add(dock,'div','studio-corner');
  const bar=add(dock,'div','studio-controls');
  const launch=add(bar,'button','studio-open','Estúdio');
  const roll=add(bar,'button','studio-roll');
  const balance=()=>{const n=profile.get('wallet').balance;roll.textContent=n+(n===1?' ficha':' fichas');
    roll.title='Gachapon · '+n+' fichas';roll.setAttribute('aria-label',roll.title)};
  roll.onclick=()=>openTab('gacha');
  profile.subscribe(s=>{if(s==='wallet')balance()});
  balance();
  const quick=add(ctx.toolbar,'button','studio-menu','Estúdio');
  const modal=add(document.body,'dialog','studio-dialog');
  modal.setAttribute('aria-labelledby','studio-title');
  const header=add(modal,'header','studio-header');
  add(header,'strong','studio-title','Estúdio 16-bit');
  const close=add(header,'button','studio-close','Fechar ×');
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
    identity:id=>views.get('capsule')?.identity(id),
    liveSpin:id=>views.get('gifts')?.liveSpin(id),gift:id=>views.get('gifts')?.open(id),
    equip:id=>views.get('cosmetics')?.equip(id),
    busy:()=>ctx.busy()||!!document.fullscreenElement};
  const credit=mountWallet(shared);
  for(const [topic,[title,mount]] of Object.entries(modules)){
    const tab=add(nav,'button','studio-tab-'+topic,title);
    const panel=add(modal,'section','studio-'+topic);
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
  return {start,finish,openTab,refresh,profile,
    rewardMemory(){if(!current && latest?.ended)credit('session:'+latest.id)},
    sync:id=>{for(const view of views.values())view.sync?.(id)},
    receive:(peer,topic,payload)=>views.get(topic)?.receive?.(peer,payload),
    destroy(){
      clearTimeout(tipTimer);
      for(const view of views.values())view.destroy?.();
      profile.destroy();
      modal.remove();dock.remove();quick.remove();tip?.remove();
    }};
}
