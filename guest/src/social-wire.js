// Somente efeitos e atividades da sala. Nunca entrega pacotes de entrada, permissões ou comandos do SO.
const limits = new Map([
  ['cinema', [768, 5, 2]], ['bingo', [4096, 22, 12]],
  ['shelf',[4096,4,0.4]], ['pet',[384,8,2]], ['capsule',[10240,24,8]],
  ['gifts',[512,10,2]], ['cosmetics',[256,8,2]],
  ['party',[24576,32,18]],
]);
const clients = new WeakMap();
const utf8 = new TextEncoder();
const plainObject = o => o && Object.getPrototypeOf(o) === Object.prototype;
const unsafe = /[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/u;
function safeTree(value,depth=0) {
  if (depth > 10) return false;
  if (typeof value === 'string') return value.length <= 8192 && !unsafe.test(value);
  if (value == null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 128 && value.every(v=>safeTree(v,depth+1));
  if (!plainObject(value)) return false;
  const keys=Object.keys(value);
  return keys.length<=64 && keys.every(k=>/^[a-zA-Z0-9_-]{1,64}$/.test(k) &&
    !['constructor','prototype','__proto__'].includes(k) && safeTree(value[k],depth+1));
}
function valid({topic,payload}) {
  const cap=limits.get(topic)?.[0];
  if (!cap || !plainObject(payload)) return false;
  try {
    const data = JSON.stringify(payload);
    return data.length <= cap && utf8.encode(data).length <= cap && safeTree(payload);
  } catch {return false}
}
const ready = (client,p) => p && !p.closed && !p.interrupted &&
  client.peers?.get(p.id) === p && p.controlDc?.readyState==='open';
export function sendSocial(client,topic,payload,peerId) {
  if(!client?.roomCode || !valid({topic,payload}) || !client.peers) return false;
  const msg={type:'social-1',room:client.roomCode,topic,payload};
  let sent=false;
  for(const p of client.peers.values()) {
    if(peerId != null && p.id!==peerId) continue;
    if(ready(client,p) && !(p.controlDc.bufferedAmount>65536) && client.sendControlToPeer(p.id,msg)) sent=true;
  }
  return sent;
}
async function validateDesktop({topic,payload}) {
  const response=await fetch('/api/kami-ai/social/validate',{
    method:'POST', headers:{'X-Kami-Local':'1','Content-Type':'application/json'},
    body:JSON.stringify({topic,payload}),signal:AbortSignal.timeout(1800)
  });
  return response.status===204;
}
// A fila de validação pertence ao par e ao tópico, sem aguardar no callback do DataChannel.
export function receiveSocial(client,peer,msg,validate=null) {
  if (!ready(client,peer) || !client.roomCode || msg.room!==client.roomCode ||
      msg.type!=='social-1' || !limits.has(msg.topic) || Object.keys(msg).length!==4) return false;
  let flows=clients.get(peer);
  if(!flows) clients.set(peer,flows=new Map());
  const [,burst,rate]=limits.get(msg.topic), now=performance.now();
  const dc=peer.controlDc;
  let flow=flows.get(msg.topic);
  if(!flow || flow.dc!==dc) flows.set(msg.topic,flow={dc,at:now,tokens:burst,pending:0,tail:Promise.resolve()});
  flow.tokens=Math.min(burst,flow.tokens+(now-flow.at)*rate/1000);
  flow.at=now;
  if(flow.tokens<1 || flow.pending>=burst) return false;
  flow.tokens--;
  if(!valid(msg)) return false;
  flow.pending++;
  const current=()=>ready(client,peer)&&peer.controlDc===dc&&client.roomCode===msg.room;
  flow.tail=flow.tail.then(async()=>{
    if(!current() || (validate && !await validate(msg)) || !current()) return false;
    await client.callbacks.onSocial?.(peer,msg.topic,msg.payload);
    return true;
  }).catch(()=>false).finally(()=>flow.pending--);
  return flow.tail;
}
export const receiveDesktopSocial=(client,peer,msg)=>receiveSocial(client,peer,msg,validateDesktop);
