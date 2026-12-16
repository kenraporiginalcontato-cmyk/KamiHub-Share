// Um encerramento reconhecido pelo controle gera um único recibo local.
// O tópico social não aceita comandos de cunhagem nem transporta esses eventos.
const issued = new WeakMap();
export function finishBox(finish, id) {
  if (!finish || !finish.participants.includes(id)) return false;
  const detail=Object.freeze({id:'box.'+finish.id,bonus:finish.champions.includes(id)});
  const event=new CustomEvent('kami-game-end',{detail});
  issued.set(event,detail);
  try { window.dispatchEvent(event); } finally { issued.delete(event); }
  return true;
}
function takeBoxReceipt(event) {
  if (!issued.has(event) || issued.get(event)!==event.detail) return false;
  issued.delete(event);
  return true;
}

const DAILY=180, GAME_INTERVAL=5000;
export const COINS_PER_TOKEN=25, MAX_BALANCE=1_000_000_000;
export const dayKey=(d=new Date())=>[d.getFullYear(),d.getMonth()+1,d.getDate()].map(x=>String(x).padStart(2,'0')).join('-');
export function emptyWallet(){return {version:2,balance:3*COINS_PER_TOKEN,earned:[],day:dayKey(),daily:0,seconds:0,lastGame:0}}
const eligible=k=>typeof k==='string'&&/^(session|bingo|game|bonus):[a-zA-Z0-9_.:-]{1,126}$/.test(k);
const bounded=(v,n)=>Number.isInteger(v)&&v>=0&&v<=n;
const dateKey=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
function walletShape(v,n){
  return !!v && Object.getPrototypeOf(v)===Object.prototype && Object.keys(v).length===n &&
    dateKey(v.day)&&Array.isArray(v.earned)&&v.earned.length<=256&&new Set(v.earned).size===v.earned.length&&v.earned.every(eligible);
}
export function legacyWallet(v){
  return walletShape(v,5)&&bounded(v.balance,1e6)&&bounded(v.seconds,1499)&&bounded(v.daily,12);
}
export function validWallet(v){
  return walletShape(v,7)&&v.version===2&&bounded(v.balance,MAX_BALANCE)&&bounded(v.seconds,59)&&
    bounded(v.daily,DAILY)&&bounded(v.lastGame,8640000000000000);
}
export function migrateWallet(v){
  if(validWallet(v))return structuredClone(v);
  if(!legacyWallet(v))throw Error('Carteira inválida.');
  // Cada ficha cobre o mesmo giro de antes. Aproveite até os minutos do intervalo incompleto.
  const partial=Math.floor(v.seconds/60);
  return {...v,version:2,earned:[...v.earned],lastGame:0,balance:v.balance*COINS_PER_TOKEN+partial,
    daily:Math.min(DAILY,v.daily*COINS_PER_TOKEN+partial),seconds:v.seconds%60};
}
export function awardOnce(wallet,key,now=Date.now()){
  if(!eligible(key)||wallet.earned.includes(key))return wallet;
  const game=key.startsWith('game:'),bonus=key.startsWith('bonus:');
  if(bonus&&!wallet.earned.includes('game:'+key.slice(6)))return wallet;
  if(game&&(!bounded(now,8640000000000000)||wallet.lastGame&&now-wallet.lastGame<GAME_INTERVAL&&now>=wallet.lastGame))return wallet;
  const credit=bonus?5:10;
  if(wallet.balance+credit>MAX_BALANCE)return wallet;
  return {...wallet,balance:wallet.balance+credit,lastGame:game?now:wallet.lastGame,earned:[...wallet.earned.slice(-255),key]};
}
export function activeTime(wallet,delta,day=dayKey()){
  if(!Number.isFinite(delta)||delta<=0||delta>75||!dateKey(day)||day<wallet.day)return wallet;
  const daily=wallet.day===day?wallet.daily:0;
  const seconds=wallet.seconds+Math.floor(delta);
  const credit=Math.min(DAILY-daily,Math.floor(seconds/60),MAX_BALANCE-wallet.balance);
  return {...wallet,day,daily:daily+credit,seconds:daily+credit>=DAILY?0:seconds%60,balance:wallet.balance+credit};
}
export function mountWallet(ctx){
  const {profile,signal}=ctx;
  const options={signal,passive:true};
  const award=(key,bonus=false)=>{
    const value=profile.get('wallet');
    let next=awardOnce(value,key);
    if(next===value)return false;
    if(bonus&&key.startsWith('game:'))next=awardOnce(next,'bonus:'+key.slice(5));
    return profile.set('wallet',next);
  };
  window.addEventListener('kami-award',e=>{
    if(typeof e.detail==='string' && !/^(game|bonus):box\./.test(e.detail)) award(e.detail);
  },options);
  window.addEventListener('kami-game-end',event=>{
    const {id,bonus}=event.detail||{};
    if(typeof id!=='string'||(id.startsWith('box.')&&!takeBoxReceipt(event)))return;
    award('game:'+id,bonus===true);
  },options);
  window.addEventListener('kami-session-end',({detail})=>{
    if(detail?.ended===true&&typeof detail.id==='string'&&Number.isFinite(detail.durationSec)&&detail.durationSec>=60)
      award('session:'+detail.id);
  },options);
  let last=performance.now(),activity=last;
  function awake(){activity=performance.now()}
  for(const name of ['pointerdown','touchstart','keydown'])document.addEventListener(name,awake,options);
  function tick(){
    const now=performance.now(),sec=Math.round((now-last)/1000);
    last=now;
    const peers=ctx.getParticipants();
    if(sec<=0||sec>70||peers.length<2)return;
    if(!ctx.videoActive() && !peers.some(p=>p.speaking) && (document.hidden||now-activity>4*60000))return;
    const w=profile.get('wallet'), next=activeTime(w,sec);
    if(next.seconds!==w.seconds||next.day!==w.day||next.daily!==w.daily)profile.set('wallet',next);
  }
  const timer=setInterval(tick,30000);
  signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
  return award;
}
