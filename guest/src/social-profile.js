import { emptyShelf,validShelf } from './memory-shelf.js?v=133';
import { emptyPet,validPet } from './room-pet.js?v=133';
import { emptyCapsule,validCapsule } from './time-capsule.js?v=133';
import { emptyWardrobe,validWardrobe,validSubjects } from './wardrobe-store.js?v=133';
import { emptyWallet,validWallet,legacyWallet,migrateWallet } from './kami-wallet.js?v=133';
import { emptyGacha,validGacha } from './gacha-catalog.js?v=133';
import { emptyParcels,validParcels } from './gacha-gifts.js?v=133';

export const STUDIO_KEY='kamihub.studio.v1';
const SEALED='kamihub.sealed.v1';
const sections={
  shelf:[emptyShelf,validShelf], pet:[emptyPet,validPet], capsule:[emptyCapsule,validCapsule],
  wardrobe:[emptyWardrobe,validWardrobe],wallet:[emptyWallet,validWallet],gacha:[emptyGacha,validGacha],parcels:[emptyParcels,validParcels],
};
const portable=Object.keys(sections).filter(s=>s!=='capsule');
const clone=structuredClone.bind(globalThis);
const endpoint='/api/kami-ai/social/profile';
const headers={'Content-Type':'application/json','X-Kami-Local':'1'};
const small=v=>new TextEncoder().encode(JSON.stringify(v)).length<=1024*1024;
export function validStudio(v){
  try{
    if(!v||Object.getPrototypeOf(v)!==Object.prototype)return false;
    const legacy=!Object.hasOwn(v,'wardrobe');
    const keys=legacy?portable.filter(k=>k!=='wardrobe'):portable;
    return Object.keys(v).length===keys.length&&keys.every(s=>Object.hasOwn(v,s)&&
      (legacy&&s==='wallet'?legacyWallet(v[s]):sections[s][1](v[s])))&&
      (legacy||validSubjects(v.wardrobe,v.shelf,v.gacha))&&small(v);
  }catch{return false}
}
export function migrateStudio(v){
  if(!validStudio(v))throw Error('Estúdio incompatível. Os dados originais foram preservados.');
  if(Object.hasOwn(v,'wardrobe'))return clone(v);
  return {...clone(v),wardrobe:emptyWardrobe(),wallet:migrateWallet(v.wallet)};
}
export function defaultStudio(){
  return Object.fromEntries(portable.map(s=>[s,sections[s][0]()]));
}
export function readStudio(storage,forBackup=false){
  const raw=storage.getItem(STUDIO_KEY);
  if(raw==null) return null;
  const parsed=migrateStudio(JSON.parse(raw));
  if(forBackup)parsed.parcels=emptyParcels(); // Identidades e códigos da sala não são portáteis.
  return parsed;
}
// O arquivo do perfil mantém os itens mesmo se a porta local do WebView mudar.
export async function writeDesktopStudio(data) {
  data=migrateStudio(data);
  const response=await fetch(endpoint,{headers,method:'POST',body:JSON.stringify(data),signal:AbortSignal.timeout(4000)});
  if(response.status!==204) throw Error('O perfil do Estúdio não foi salvo.');
}
let writing=Promise.resolve();
const pendingKey=STUDIO_KEY+'.pending';
const sessions=new WeakMap();
function session(storage){
  if(!sessions.has(storage))sessions.set(storage,{ready:false,epoch:0,stores:new Set()});
  return sessions.get(storage);
}
// Só marcar pendência após salvar o JSON. Se nem o marcador couber, reverter a compra.
// Assim uma falha de quota não elege o perfil antigo como a versão a enviar ao daemon.
function persistDesktop(storage,json){
  const previous=storage.getItem(STUDIO_KEY);
  const pending=storage.getItem(pendingKey)==='1';
  if(previous!==json)storage.setItem(STUDIO_KEY,json);
  if(pending)return;
  try{storage.setItem(pendingKey,'1')}
  catch(error){
    if(previous!==json&&storage.getItem(STUDIO_KEY)===json){
      if(previous===null)storage.removeItem(STUDIO_KEY);
      else storage.setItem(STUDIO_KEY,previous);
    }
    throw error;
  }
}
function mirror(storage,json,warn) {
  const state=session(storage),epoch=state.epoch;
  const current=()=>state.ready&&state.epoch===epoch&&storage.getItem(STUDIO_KEY)===json;
  writing=writing.catch(()=>{}).then(async()=>{
    if(!current()||storage.getItem(pendingKey)!=='1')return;
    await writeDesktopStudio(JSON.parse(json));
    if(current())storage.removeItem(pendingKey);
  }).catch(()=>warn('O Estúdio ficou salvo no navegador. A cópia do perfil será repetida ao abrir.'));
}
function upgradeInStorage(storage,desktop,warn){
  const raw=storage.getItem(STUDIO_KEY);
  if(raw===null)return null;
  const value=JSON.parse(raw),local=migrateStudio(value);
  if(!Object.hasOwn(value,'wardrobe')&&storage.getItem(STUDIO_KEY)===raw){
    if(desktop&&!session(storage).ready)return local;
    try{
      const json=JSON.stringify(local);
      if(desktop){
        persistDesktop(storage,json);
        mirror(storage,json,warn);
      }else storage.setItem(STUDIO_KEY,json);
    }catch{warn('Não foi possível salvar a conversão. Suas fichas antigas estão preservadas.')}
  }
  return local;
}
export async function loadDesktopStudio(warn) {
  try{
    const storage=localStorage,state=session(storage),epoch=++state.epoch;
    state.ready=false;
    // Uma porta nova do WebView pode ter storage vazio mesmo com uma coleção no PC.
    // Somente 204 ou um perfil 200 válido permitem gravar. A pendência também aguarda o GET.
    await writing;
    const snapshot=storage.getItem(STUDIO_KEY),pending=storage.getItem(pendingKey)==='1';
    const raw=snapshot===null?null:JSON.parse(snapshot);
    if(raw!==null&&!validStudio(raw))throw Error();
    const r=await fetch(endpoint,{headers,cache:'no-store',signal:AbortSignal.timeout(2400)});
    if(r.status!==200&&r.status!==204)throw Error();
    const remote=r.status===200?await r.json():null;
    if(r.status===200&&!validStudio(remote))throw Error();
    if(epoch!==state.epoch)return false;
    if(snapshot!==storage.getItem(STUDIO_KEY)||pending!==(storage.getItem(pendingKey)==='1'))throw Error();
    const source=raw&&(pending||!remote)?raw:remote;
    const value=source&&migrateStudio(source);
    const sync=source&&(source===raw||!Object.hasOwn(source,'wardrobe'));
    const json=value&&JSON.stringify(value);
    if(sync)persistDesktop(storage,json);
    else if(value&&json!==snapshot)storage.setItem(STUDIO_KEY,json);
    state.ready=true;
    if(sync)mirror(storage,json,warn);
    for(const reload of state.stores)reload(value,json);
    return true;
  }catch{
    warn('Não foi possível confirmar o perfil do Estúdio. As alterações estão bloqueadas para proteger sua coleção. Reabra o KamiHub para tentar de novo.');
    return false;
  }
}
export function studioStore({storage,desktop=false,notify=()=>{}}={}){
  let initial=null,sealed=null,invalid=false,badSeal=false;
  try{storage??=localStorage; initial=upgradeInStorage(storage,desktop,notify)}
  catch{invalid=true;notify('Não foi possível ler a coleção. O conteúdo anterior foi preservado.')}
  try{
    const raw=storage.getItem(SEALED);
    if(raw!=null) {
      sealed=JSON.parse(raw);
      if(!validCapsule(sealed))throw Error();
    }
  }catch{badSeal=true;sealed=null;notify('Os bilhetes estão indisponíveis neste navegador.')}
  const data={...(initial??defaultStudio()),capsule:sealed??emptyCapsule()};
  const access=desktop&&!invalid?session(storage):null;
  if(desktop&&!access?.ready&&!initial)data.wallet.balance=0;
  const listeners=new Set();
  const snapshots=new Map([[STUDIO_KEY,initial&&JSON.stringify(initial)],[SEALED,sealed&&JSON.stringify(sealed)]]);
  function publish(changed) {
    for(const key of changed)for(const fn of listeners){try{fn(key)}catch{}}
  }
  function reload(value,json){
    Object.assign(data,value?clone(value):defaultStudio());
    snapshots.set(STUDIO_KEY,json);
    publish(portable);
  }
  access?.stores.add(reload);
  function get(section){return clone(data[section])}
  function commit(changes){
    try{
      const names=Object.keys(changes);
      if(!names.length || names.some(s=>!Object.hasOwn(sections,s)||!sections[s][1](changes[s])))return false;
      const secret=names.includes('capsule');
      if(secret ? (badSeal||names.length!==1) : invalid) return false;
      if(!secret&&desktop&&!access?.ready)return false;
      const key=secret?SEALED:STUDIO_KEY;
      const raw=storage.getItem(key);
      const merged=new Set();
      if(raw!==snapshots.get(key)){
        // Uma segunda aba pode ter confirmado um presente enquanto esta estava em segundo plano.
        const current=raw===null?(secret?emptyCapsule():defaultStudio()):secret?JSON.parse(raw):migrateStudio(JSON.parse(raw));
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
      if(!secret){
        if(names.includes('shelf')&&!names.includes('wardrobe')){
          // Uma lembrança removida leva consigo o próprio look, nunca as roupas da coleção.
          const removed=data.shelf.items.filter(m=>!value.shelf.items.some(v=>v.id===m.id)).map(m=>'memory:'+m.id);
          const w=get('wardrobe');
          if(removed.some(t=>w.stage.includes(t)||Object.hasOwn(w.looks,t))){
            w.stage=w.stage.filter(t=>!removed.includes(t));
            for(const t of removed)delete w.looks[t];
            value.wardrobe=w;
            changes={...changes,wardrobe:w};
            names.push('wardrobe');
          }
        }
        if(!validSubjects(value.wardrobe,value.shelf,value.gacha))return false;
      }
      if(!small(value))throw Error();
      const json=JSON.stringify(value);
      if(raw===json){publish(merged);return true}
      if(storage.getItem(key)!==raw){
        notify('Outra aba está salvando. Tente de novo.');
        return false;
      }
      if(!secret&&desktop)persistDesktop(storage,json);
      else storage.setItem(key,json);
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
    destroy(){access?.stores.delete(reload);listeners.clear()}};
}
