import { emptyShelf,validShelf } from './memory-shelf.js?v=100';
import { emptyPet,validPet } from './room-pet.js?v=100';
import { emptyCapsule,validCapsule } from './time-capsule.js?v=100';
import { emptyWallet,validWallet } from './kami-wallet.js?v=100';
import { emptyGacha,validGacha } from './gacha-catalog.js?v=100';
import { emptyParcels,validParcels } from './gacha-gifts.js?v=100';

export const STUDIO_KEY='kamihub.studio.v1';
const SEALED='kamihub.sealed.v1';
const sections={
  shelf:[emptyShelf,validShelf], pet:[emptyPet,validPet], capsule:[emptyCapsule,validCapsule],
  wallet:[emptyWallet,validWallet],gacha:[emptyGacha,validGacha],parcels:[emptyParcels,validParcels],
};
const portable=Object.keys(sections).filter(s=>s!=='capsule');
const clone=structuredClone.bind(globalThis);
const endpoint='/api/kami-ai/social/profile';
const headers={'Content-Type':'application/json','X-Kami-Local':'1'};
const small=v=>new TextEncoder().encode(JSON.stringify(v)).length<=1024*1024;
export function validStudio(v){
  try{
    return !!v && Object.getPrototypeOf(v)===Object.prototype && Object.keys(v).length===portable.length &&
      portable.every(s=>Object.hasOwn(v,s)&&sections[s][1](v[s])) && small(v);
  }catch{return false}
}
export function defaultStudio(){
  return Object.fromEntries(portable.map(s=>[s,sections[s][0]()]));
}
export function readStudio(storage,forBackup=false){
  const raw=storage.getItem(STUDIO_KEY);
  if(raw==null) return null;
  const parsed=JSON.parse(raw);
  if(!validStudio(parsed)) throw Error('Estúdio incompatível. Os dados originais foram preservados.');
  if(forBackup)parsed.parcels=emptyParcels(); // Identidades e códigos da sala não são portáteis.
  return parsed;
}
// O arquivo do perfil mantém os itens mesmo se a porta local do WebView mudar.
export async function writeDesktopStudio(data) {
  if(!validStudio(data)) throw Error('Estúdio inválido');
  const response=await fetch(endpoint,{headers,method:'POST',body:JSON.stringify(data),signal:AbortSignal.timeout(4000)});
  if(response.status!==204) throw Error('O perfil do Estúdio não foi salvo.');
}
let writing=Promise.resolve();
const pendingKey=STUDIO_KEY+'.pending';
function mirror(storage,json,warn) {
  writing=writing.catch(()=>{}).then(async()=>{
    if(storage.getItem(STUDIO_KEY)!==json) return;
    await writeDesktopStudio(JSON.parse(json));
    if(storage.getItem(STUDIO_KEY)===json) storage.removeItem(pendingKey);
  }).catch(()=>warn('O Estúdio ficou salvo no navegador. A cópia do perfil será repetida ao abrir.'));
}
export async function loadDesktopStudio(warn) {
  try{
    const storage=localStorage;
    const local=readStudio(storage);
    if(local && storage.getItem(pendingKey)==='1') {
      mirror(storage,JSON.stringify(local),warn);
      return;
    }
    const r=await fetch(endpoint,{headers,cache:'no-store',signal:AbortSignal.timeout(2400)});
    if(r.status===204) {
      if(local) mirror(storage,JSON.stringify(local),warn);
      return;
    }
    const data=await r.json();
    if(!r.ok||!validStudio(data)) throw Error();
    storage.setItem(STUDIO_KEY,JSON.stringify(data));
  }catch{warn('A cópia do Estúdio no perfil não pôde ser lida. Confira o armazenamento local.')}
}
export function studioStore({storage,desktop=false,notify=()=>{}}={}){
  let initial=null,sealed=null,invalid=false,badSeal=false;
  try{storage??=localStorage; initial=readStudio(storage)}
  catch{invalid=true;notify('Não foi possível ler a coleção. O conteúdo anterior foi preservado.')}
  try{
    const raw=storage.getItem(SEALED);
    if(raw!=null) {
      sealed=JSON.parse(raw);
      if(!validCapsule(sealed))throw Error();
    }
  }catch{badSeal=true;sealed=null;notify('Os bilhetes estão indisponíveis neste navegador.')}
  const data={...(initial??defaultStudio()),capsule:sealed??emptyCapsule()};
  const listeners=new Set();
  const snapshots=new Map([[STUDIO_KEY,initial&&JSON.stringify(initial)],[SEALED,sealed&&JSON.stringify(sealed)]]);
  function publish(changed) {
    for(const key of changed)for(const fn of listeners){try{fn(key)}catch{}}
  }
  function get(section){return clone(data[section])}
  function commit(changes){
    try{
      const names=Object.keys(changes);
      if(!names.length || names.some(s=>!Object.hasOwn(sections,s)||!sections[s][1](changes[s])))return false;
      const secret=names.includes('capsule');
      if(secret ? (badSeal||names.length!==1) : invalid) return false;
      const key=secret?SEALED:STUDIO_KEY;
      const raw=storage.getItem(key);
      const merged=new Set();
      if(raw!==snapshots.get(key)){
        // Uma segunda aba pode ter confirmado um presente enquanto esta estava em segundo plano.
        const current=raw===null?(secret?emptyCapsule():defaultStudio()):JSON.parse(raw);
        if(!(secret?validCapsule(current):validStudio(current)))throw Error();
        for(const [name,latest] of Object.entries(secret?{capsule:current}:current)){
          if(JSON.stringify(data[name])!==JSON.stringify(latest)){
            data[name]=latest;
            merged.add(name);
          }
        }
        snapshots.set(key,raw);
        if(names.some(name=>merged.has(name))){
          publish(merged);
          notify('Outra aba alterou esta coleção. Atualizamos os dados. Tente de novo.');
          return false;
        }
      }
      const value=secret?changes.capsule:Object.fromEntries(portable.map(k=>[k,Object.hasOwn(changes,k)?changes[k]:data[k]]));
      if(!small(value))throw Error();
      const json=JSON.stringify(value);
      if(raw===json){publish(merged);return true}
      if(storage.getItem(key)!==raw){
        notify('Outra aba está salvando. Tente de novo.');
        return false;
      }
      if(!secret && desktop)storage.setItem(pendingKey,'1');
      storage.setItem(key,json);
      snapshots.set(key,json);
      Object.assign(data,clone(changes));
      if(!secret && desktop)mirror(storage,json,notify);
      publish([...merged,...names]);
      return true;
    }catch{
      notify('Espaço insuficiente. A alteração não foi salva.');
      return false;
    }
  }
  return {get,commit,set:(section,value)=>commit({[section]:value}),
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
    export:()=>Object.fromEntries(portable.map(s=>[s,get(s)])),
    destroy(){listeners.clear()}};
}
