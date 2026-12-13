// Uma chave por origem e sala. Nunca sai do IndexedDB nem aparece no backup.
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });
const hex = bytes => Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,'0')).join('');
const bytes = s => Uint8Array.from(s.match(/../g), n=>parseInt(n,16));
const utf8 = v => enc.encode(JSON.stringify(v));
export const randomId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const hexSize = (s,n) => typeof s==='string' && s.length===n && /^[a-f0-9]+$/.test(s);
export const ciphertext = s => typeof s==='string' && s.length>=34 && s.length<=8192 && s.length%2===0 && hexSize(s,s.length);
export const exact = (o, keys) => !!o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
export const digest = async v => hex(await crypto.subtle.digest('SHA-256',utf8(v)));
const curve = {name:'ECDH',namedCurve:'P-256'};
export async function generateKeys(){
  const pair = await crypto.subtle.generateKey(curve,false,['deriveBits']);
  const local = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  return {pair,local,key:hex(await crypto.subtle.exportKey('raw',pair.publicKey))};
}
export async function keysForRoom(room){
  const db = await new Promise((ok,fail)=>{
    const req = indexedDB.open('kami.letters.v1',1);
    req.onupgradeneeded = ()=>req.result.createObjectStore('keys');
    req.onsuccess = ()=>ok(req.result);
    req.onerror = ()=>fail(req.error);
  });
  try {
    // Read and add in the same transaction to avoid split identities across tabs.
    const fresh = await generateKeys();
    return await new Promise((ok,fail)=>{
      const tx = db.transaction('keys','readwrite');
      const store = tx.objectStore('keys');
      const r = store.get(room);
      let value;
      r.onsuccess = ()=>{
        value = r.result || fresh;
        if (!r.result) store.add(value,room);
      };
      tx.oncomplete = ()=>ok(value);
      tx.onabort = ()=>fail(tx.error);
    });
  } finally {db.close();}
}
export async function seal(key,aad,body){
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = hex(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8(aad)},key,utf8(body)));
  if (!ciphertext(data)) throw new RangeError('Bilhete grande demais.');
  return {iv:hex(iv),data};
}
export async function unseal(key,aad,{iv,data}){
  if (!hexSize(iv,24)||!ciphertext(data)) throw new Error('Bilhete inválido.');
  const buf = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:utf8(aad)},key,bytes(data));
  return JSON.parse(dec.decode(buf));
}
export function validPacket(p){
  if (p?.op==='hello') return exact(p,['op','key','nonce']) && hexSize(p.key,130) && p.key.startsWith('04') && hexSize(p.nonce,32);
  if (p?.op==='box') return exact(p,['op','iv','data']) && hexSize(p.iv,24) && ciphertext(p.data);
  return p?.op==='done' && exact(p,['op','id']) && hexSize(p.id,32);
}

// A chave da sessão depende das duas provas de presença, das chaves públicas,
// dos IDs dos canais e da sala. O interlocutor ainda precisa provar a posse.
export async function negotiate(keys,room,own,remote){
  if(remote.key===keys.key || own.id===remote.id) throw new Error('Destinatário inválido.');
  const pub = await crypto.subtle.importKey('raw',bytes(remote.key),curve,false,[]);
  const material = await crypto.subtle.deriveBits({name:'ECDH',public:pub},keys.pair.privateKey,256);
  const hk = await crypto.subtle.importKey('raw',material,'HKDF',false,['deriveKey']);
  const endpoints = [own,remote].map(({id,key,nonce})=>[id,key,nonce]).sort(([a],[b])=>a<b?-1:1);
  const key = await crypto.subtle.deriveKey({
    name:'HKDF',hash:'SHA-256',salt:utf8(['kami-letters-v1',room]),info:utf8(endpoints),
  },hk,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const peerHash = await digest([room,remote.key]);
  return {
    identity:peerHash,
    visit:await digest(endpoints),
    async encode(body){return {op:'box',...await seal(key,[own.id,remote.id],body)};},
    decode(box){return unseal(key,[remote.id,own.id],box);},
  };
}
