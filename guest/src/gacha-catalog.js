import { validatePlushie } from './kami_plushie_forge.js?v=110';

export const MACHINES = Object.freeze({
  natal: 'Lareira & Natal',
  terror: 'Sexta de Terror',
  arcade: 'Fliperama 16-bit',
  cinema: 'Noite de Cinema',
  aurora: 'Aurora Cósmica',
});
export const RARITIES = Object.freeze({
  common: 'Comum', rare: 'Raro', epic: 'Épico', legendary: 'Lendário', mythic: 'Mítico',
});
export const TYPES = Object.freeze({
  hat: 'Avatar', frame: 'Moldura', laser: 'Laser', pad: 'Controle', stamp: 'Carimbo',
  jingle: 'Jingle', weather: 'Clima', pet: 'Mascote', snack: 'Petisco', toy: 'Brinquedo',
});
const stock = {
  hat: ['common','Gorro de Natal','Chapéu de bruxa','Fone arcade','Óculos 3D','Tiara lunar'],
  frame: ['legendary','Guirlanda','Névoa rubra','Neon','Cena dourada','Órbita'],
  laser: ['epic','Floco de neve','Fantasminha','Espadinha','Coração','Estrela cadente'],
  pad: ['rare','Natal','Sexta de Terror','Roxo translúcido','Famicom dourado','Aurora polar'],
  stamp: ['rare','HO HO HO','BU!','GG!','BIS!','UAAU!'],
  jingle: ['legendary','Sinos de Natal','Riso da meia-noite','Combo','Música de estreia','Som das estrelas'],
  weather: ['mythic','Nevasca','Sangue rubi','Sakura','Chuva de meteoros','Aurora dourada'],
  pet: ['epic','Gorro de lã','Lanterna de névoa','Laço de fliperama','Gorro de estreia','Coroa lunar'],
  snack: ['common','Biscoito de neve','Doce fantasma','Bala de pixel','Pipoca doce','Cenoura lunar'],
  toy: ['rare','Trenzinho','Morceguinho','Ioiô pixel','Claquete','Cometa de pano'],
};
const gear = ['hat','lantern','bow','hat','crown'];
export const ITEMS = Object.freeze(Object.keys(MACHINES).flatMap((machine,i)=>
  Object.entries(stock).map(([type,[rarity,...names]])=>Object.freeze({
    id:machine+'-'+type, machine, type, label:names[i], rarity,
    ...(type==='pet'?{accessory:gear[i]}:{}),
  }))
));
const byId = new Map(ITEMS.map(item=>[item.id,item]));
export function findItem(id){return byId.get(id)}
export const emptyGacha=()=>({counts:{},equipped:{},spins:0,myths:[]});
const record = o => !!o && typeof o==='object' && Object.getPrototypeOf(o)===Object.prototype;
const exact = (v,keys)=>record(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
const number = n => Number.isSafeInteger(n) && n>=0 && n<=1000000;
export function validMyth(m){
  return exact(m,['id','name','date','recipe']) && typeof m.id==='string' && /^[0-9a-f]{32}$/.test(m.id) &&
    Number.isSafeInteger(m.date) && m.date>=1 && m.date<=8640000000000000 &&
    typeof m.name==='string' && !!m.name.trim() && [...m.name].length<=36 &&
    !/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(m.name) && validatePlushie(m.recipe);
}
export function validGacha(v){
  if(!exact(v,['counts','equipped','spins','myths']) || !number(v.spins) || !record(v.counts) ||
     !record(v.equipped) || !Array.isArray(v.myths) || v.myths.length>200) return false;
  return Object.entries(v.counts).every(([key,n])=>byId.has(key)&&number(n)&&n>0) &&
    Object.entries(v.equipped).every(([type,id])=>byId.get(id)?.type===type && Object.hasOwn(v.counts,id)) &&
    v.myths.every(validMyth) && new Set(v.myths.map(m=>m.id)).size===v.myths.length;
}

export const collectionSize=(g,machine)=>ITEMS.filter(item=>item.machine===machine && g.counts[item.id]>0).length;
export const duplicates=g=>Object.values(g.counts).reduce((n,count)=>n+count-1,0);
export const fridayBonus=(machine,date)=>machine==='terror' && date.getDay()===5;

export function roll(g,machine,random,date){
  if (!Object.hasOwn(MACHINES,machine) || !number(g.spins+1)) return null;
  const spin=g.spins+1;
  // Pisos de raridade, sem reiniciar o contador em trocas de máquina.
  const cuts=fridayBonus(machine,date) ? [.35,.65,.85,.95,1] : [.45,.75,.90,.98,1];
  const sample=random();
  const tier=cuts.findIndex(ceiling=>sample<ceiling);
  if (tier<0 || sample<0) return null;
  const index=Math.max(tier,spin%10===0 ? 3 : spin%5===0 ? 2 : 0);
  const rarity=Object.keys(RARITIES)[index];
  const pool=ITEMS.filter(item=>item.machine===machine&&item.rarity===rarity);
  const remaining=pool.filter(item=>!g.counts[item.id]);
  const choose=remaining.length ? remaining : pool;
  return choose[Math.floor(random()*choose.length)] || null;
}

// As fichas e o prêmio entram no mesmo commit do perfil. Uma falha na gravação
// não consome a ficha nem gera uma abertura para os demais participantes.
export function spin(profile,machine,random,date,createMyth){
  const g=profile.get('gacha'), wallet=profile.get('wallet');
  if (!Number.isSafeInteger(wallet.balance) || wallet.balance<1) return null;
  const item=roll(g,machine,random,date);
  if (!item) return null;
  const extra=item.rarity==='mythic' && g.myths.length<200 ? createMyth() : null;
  if(extra) g.myths.unshift(extra);
  g.spins++;
  const duplicate=!!g.counts[item.id];
  g.counts[item.id]=(g.counts[item.id]||0)+1;
  if(!validGacha(g) || !profile.commit({gacha:g,wallet:{...wallet,balance:wallet.balance-1}})) return null;
  return {item,extra,duplicate,trophy:!duplicate&&collectionSize(g,machine)===10};
}

// O Vale-Estrela só existe durante esta transação. A prévia deixa o jogador
// escolher exatamente quais três cópias deseja trocar, em qualquer máquina.
export function trade(profile,spend,id){
  const g=profile.get('gacha');
  if (!byId.has(id) || g.counts[id] || !Array.isArray(spend) || spend.length!==3) return false;
  for(const source of spend){
    if (!byId.has(source) || !(g.counts[source]>1)) return false;
    g.counts[source]--;
  }
  g.counts[id]=1;
  return validGacha(g) && profile.set('gacha',g);
}

export function equip(profile,id){
  const item=findItem(id), g=profile.get('gacha');
  if(!item || !g.counts[id])return false;
  const on=g.equipped[item.type]!==id;
  if (on)g.equipped[item.type]=id;
  else delete g.equipped[item.type];
  const changes={gacha:g};
  if(item.type==='pet')changes.pet={...profile.get('pet'),accessory:on?item.accessory:'auto'};
  return profile.commit(changes);
}
