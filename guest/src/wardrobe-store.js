import { WEARABLES, PLUSHIES } from './wardrobe-art.js?v=148';
import { MACHINES, fridayBonus, validGacha } from './gacha-catalog.js?v=148';
import { COINS_PER_TOKEN, validWallet } from './kami-wallet.js?v=148';

export const PACK_COST=110, PACK_SIZE=5, SPIN_COST=COINS_PER_TOKEN;
export const PAYOUTS=Object.freeze([10,20,30,50,125]);
export const REFUNDS=Object.freeze([10,12,15,18,20]);
const inventory=new Map([...WEARABLES,...PLUSHIES].map(i=>[i.id,i]));
const species=['bunny','cat','penguin','fox','bat'];
const record=o=>!!o&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype;
const exact=(v,...keys)=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const distinct=(v,max)=>Array.isArray(v)&&v.length<=max&&new Set(v).size===v.length;
const pet=t=>species.some(s=>t==='pet:'+s);

export const wardrobe=profile=>profile.get('wardrobe');
export const emptyWardrobe=()=>({owned:[],looks:{},stage:[],tickets:0,history:[]});
export const shopItem=id=>inventory.get(id);
function target(t,w){
  if(typeof t!=='string')return false;
  if(pet(t)||/^(memory|myth):[0-9a-f]{32}$/.test(t))return true;
  const id=t.slice(6);
  return t.startsWith('plush:')&&inventory.get(id)?.slot==='plush'&&w.owned.includes(id);
}
function validPrize(p,w){
  if(!exact(p,'machine','rarity','id','coins','date')||typeof p.machine!=='string'||!Object.hasOwn(MACHINES,p.machine)||
    !Number.isInteger(p.rarity)||p.rarity<1||p.rarity>5||!Number.isSafeInteger(p.date)||p.date<1||p.date>8640000000000000)return false;
  if(p.id===null)return p.coins===PAYOUTS[p.rarity-1];
  const asset=inventory.get(p.id);
  return asset?.machine===p.machine&&asset.rarity===p.rarity&&w.owned.includes(p.id)&&
    (p.coins===0||p.coins===REFUNDS[p.rarity-1]);
}
export function validWardrobe(w){
  if(!exact(w,'owned','looks','stage','history','tickets')||!record(w.looks)||
    !distinct(w.owned,inventory.size)||!w.owned.every(id=>inventory.has(id))||
    !distinct(w.stage,6)||!w.stage.every(t=>!pet(t)&&target(t,w))||
    !Number.isInteger(w.tickets)||w.tickets<0||w.tickets>1e6||
    !Array.isArray(w.history)||w.history.length>30||!w.history.every(p=>validPrize(p,w)))return false;
  return Object.entries(w.looks).every(([t,look])=>target(t,w)&&record(look)&&
    Object.entries(look).every(([slot,id])=>slot!=='plush'&&w.owned.includes(id)&&inventory.get(id)?.slot===slot));
}
export function hasSubject(t,w,shelf,gacha){
  if(!target(t,w))return false;
  if(t.startsWith('memory:'))return shelf.items.some(m=>t==='memory:'+m.id);
  if(t.startsWith('myth:'))return gacha.myths.some(m=>t==='myth:'+m.id);
  return true;
}
export const validSubjects=(w,shelf,gacha)=>[...Object.keys(w.looks),...w.stage].every(t=>hasSubject(t,w,shelf,gacha));

function checkout(profile,w,cost){
  const wallet=profile.get('wallet');
  if(!Number.isSafeInteger(cost)||cost<1||!validWallet(wallet)||wallet.balance<cost||!validWardrobe(w))return false;
  wallet.balance-=cost;
  return profile.commit({wallet,wardrobe:w});
}
export function buy(profile,id){
  const item=inventory.get(id),w=wardrobe(profile);
  if(!item||w.owned.includes(id))return false;
  w.owned.push(id);
  return checkout(profile,w,item.price);
}
export function buyPack(profile){
  const w=wardrobe(profile);
  w.tickets+=PACK_SIZE;
  return checkout(profile,w,PACK_COST);
}
export function wear(profile,t,slot,id){
  const w=wardrobe(profile);
  if(!hasSubject(t,w,profile.get('shelf'),profile.get('gacha')))return false;
  const look=w.looks[t]??{};
  if(id===null){
    if(typeof slot!=='string'||!Object.hasOwn(look,slot))return false;
    delete look[slot];
  }else{
    if(slot==='plush'||inventory.get(id)?.slot!==slot||!w.owned.includes(id))return false;
    look[slot]=id;
  }
  if(Object.keys(look).length)w.looks[t]=look;else delete w.looks[t];
  return profile.set('wardrobe',w);
}
// O perfil continua guardando só os seis lugares escolhidos. A preferência
// local distingue uma lista nova de uma lista esvaziada de propósito.
const manualKey='kamihub.live.stageCustom';
// Em navegação sem storage, só o controlador em memória guarda a escolha.
const localMode=Symbol.for(manualKey);
function manualStage(profile){
  if(Object.hasOwn(profile,localMode))return profile[localMode];
  try{return globalThis.localStorage?.getItem(manualKey)==='1'}catch{return false}
}
function rememberStage(profile,manual){
  try{
    if(globalThis.localStorage){
      globalThis.localStorage.setItem(manualKey,manual?'1':'0');
      delete profile[localMode];
      return;
    }
  }catch{}
  Object.defineProperty(profile,localMode,{value:manual,configurable:true});
}
export function stageRoster(profile,w,shelf,gacha){
  if(w.stage.length||manualStage(profile))return {automatic:false,targets:w.stage.slice(0,6)};
  // As compras entram no fim de owned. Memórias e míticas têm data própria.
  const recent=(items,prefix)=>[...items].sort((a,b)=>b.date-a.date).map(item=>prefix+item.id);
  const pools=[
    w.owned.filter(id=>inventory.get(id)?.slot==='plush').reverse().map(id=>'plush:'+id),
    recent(shelf.items,'memory:'),recent(gacha?.myths??[],'myth:'),
  ];
  const guests=new Set();
  for(let i=0;guests.size<5&&pools.some(pool=>i<pool.length);i++){
    for(const pool of pools)if(pool[i]&&guests.size<5)guests.add(pool[i]);
  }
  return {automatic:true,targets:[...guests]};
}
function saveStage(profile,w,manual){
  // Os assinantes do perfil consultam a preferência já durante set().
  const previous=manualStage(profile);
  if(previous!==manual)rememberStage(profile,manual);
  if(profile.set('wardrobe',w))return true;
  if(previous!==manual)rememberStage(profile,previous);
  return false;
}
export function setAutoInvite(profile,enabled){
  const w=wardrobe(profile);
  w.stage=[];
  return saveStage(profile,w,!enabled);
}
export function toggleStage(profile,t){
  const w=wardrobe(profile);
  if(pet(t)||!hasSubject(t,w,profile.get('shelf'),profile.get('gacha')))return false;
  if(w.stage.includes(t))w.stage=w.stage.filter(s=>s!==t);
  else if(w.stage.length<6)w.stage.push(t);
  else return false;
  return saveStage(profile,w,true);
}

// As garantias somam giros entre todas as máquinas, inclusive os da coleção clássica.
export function rarityOdds(machine,date,spins=0){
  const odds=fridayBonus(machine,date)?[35,30,20,10,5]:[45,30,15,8,2];
  const floor=(spins+1)%10===0?3:(spins+1)%5===0?2:0;
  for(let i=0;i<floor;i++){
    odds[floor]+=odds[i];
    odds[i]=0;
  }
  return odds;
}
export function roll(g,machine,random,date,owned=[]){
  if(typeof machine!=='string'||!Object.hasOwn(MACHINES,machine)||g.spins>=1e6)return null;
  const odds=rarityOdds(machine,date,g.spins);
  const samples=[random(),random(),random()];
  if(!samples.every(n=>Number.isFinite(n)&&n>=0&&n<1))return null;
  const [tier,kind,index]=samples;
  let ceiling=0;
  const rarity=1+odds.findIndex(n=>tier<(ceiling+=n)/100);
  if(kind>=.85)return {machine,rarity,id:null,coins:PAYOUTS[rarity-1]};
  const pool=[...inventory.values()].filter(i=>i.machine===machine&&i.rarity===rarity);
  const fresh=pool.filter(i=>!owned.includes(i.id));
  const choose=fresh.length?fresh:pool;
  if(!choose.length)return null;
  return {machine,rarity,id:choose[Math.floor(index*choose.length)].id,coins:fresh.length?0:REFUNDS[rarity-1]};
}
export function spinPrice(w,count){
  if(count!==1&&count!==PACK_SIZE)return null;
  const tickets=Math.min(count,w.tickets);
  return {tickets,cost:(count-tickets)*SPIN_COST};
}
// O lote inteiro é liquidado de uma vez. Créditos do sorteio nunca financiam o próprio lote.
export function spin(profile,machine,random,date,createMyth,count=1){
  const gacha=profile.get('gacha'),wallet=profile.get('wallet'),w=wardrobe(profile);
  const price=spinPrice(w,count);
  if(!price||!validWallet(wallet)||wallet.balance<price.cost||!validWardrobe(w)||!validGacha(gacha))return null;
  wallet.balance-=price.cost;
  w.tickets-=price.tickets;
  const results=[];
  for(let i=0;i<count;i++){
    const prize=roll(gacha,machine,random,date,w.owned);
    if(!prize)return null;
    const extra=prize.rarity===5&&gacha.myths.length<200?createMyth?.():null;
    if(extra)gacha.myths.unshift(extra);
    if(prize.id&&!prize.coins)w.owned.push(prize.id);
    wallet.balance+=prize.coins;
    gacha.spins++;
    const entry={...prize,date:date.getTime()};
    w.history.unshift(entry);
    results.push({...entry,extra});
  }
  w.history.length=Math.min(w.history.length,30);
  if(!validGacha(gacha)||!validWallet(wallet)||!validWardrobe(w)||!profile.commit({wallet,gacha,wardrobe:w}))return null;
  return results;
}
