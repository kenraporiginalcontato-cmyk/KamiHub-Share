const INTERVAL=25*60, DAILY=12;
export const dayKey=(d=new Date())=>[d.getFullYear(),d.getMonth()+1,d.getDate()].map(x=>String(x).padStart(2,'0')).join('-');
export function emptyWallet(){return {balance:3,earned:[],day:dayKey(),daily:0,seconds:0}}
const eligible=k=>typeof k==='string'&&/^(session|bingo|game|bonus):[a-zA-Z0-9_.:-]{1,126}$/.test(k);
const bounded=(v,n)=>Number.isInteger(v)&&v>=0&&v<=n;
export function validWallet(v){
  return !!v && Object.getPrototypeOf(v)===Object.prototype && Object.keys(v).length===5 &&
    bounded(v.balance,1000000)&&bounded(v.seconds,INTERVAL-1)&&bounded(v.daily,DAILY)&&
    typeof v.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.day)&&
    Array.isArray(v.earned)&&v.earned.length<=256&&new Set(v.earned).size===v.earned.length&&v.earned.every(eligible);
}
export function awardOnce(wallet,key){
  if(!eligible(key)||wallet.earned.includes(key)||wallet.balance===1e6)return wallet;
  return {...wallet,balance:wallet.balance+1,earned:[...wallet.earned.slice(-255),key]};
}
export function activeTime(wallet,delta,day=dayKey()){
  if(!Number.isFinite(delta)||delta<=0||delta>75)return wallet;
  const daily=wallet.day===day?wallet.daily:0;
  const seconds=wallet.seconds+Math.floor(delta);
  const credit=Number(daily<DAILY&&seconds>=INTERVAL&&wallet.balance<1e6);
  return {...wallet,day,daily:daily+credit,seconds:daily>=DAILY?0:seconds%INTERVAL,balance:wallet.balance+credit};
}
export function mountWallet(ctx){
  const {profile,signal}=ctx;
  const options={signal,passive:true};
  const award=key=>{
    const value=profile.get('wallet'),next=awardOnce(value,key);
    return value!==next&&profile.set('wallet',next);
  };
  window.addEventListener('kami-award',e=>award(e.detail),options);
  window.addEventListener('kami-game-end',({detail})=>{
    if(!detail?.id)return;
    award('game:'+detail.id);
    if(detail.bonus===true)award('bonus:'+detail.id);
  },options);
  let last=performance.now(),activity=last,owed=0;
  function awake(){activity=performance.now()}
  for(const name of ['pointerdown','touchstart','keydown'])document.addEventListener(name,awake,options);
  function flush(){
    if(!owed)return;
    const w=profile.get('wallet');
    if(profile.set('wallet',activeTime(w,owed)))owed=0;
  }
  function tick(){
    const now=performance.now(),sec=Math.floor((now-last)/1000);
    last=now;
    const peers=ctx.getParticipants();
    // Sem crédito por suspensão do Windows ou sala deixada aberta e vazia.
    if(sec<=0||sec>70||peers.length<2)return;
    if(!ctx.videoActive() && !peers.some(p=>p.speaking) && (document.hidden||now-activity>4*60000))return;
    owed+=sec;
    flush();
  }
  const timer=setInterval(tick,30000);
  signal.addEventListener('abort',()=>{clearInterval(timer);flush()},{once:true});
  return award;
}
