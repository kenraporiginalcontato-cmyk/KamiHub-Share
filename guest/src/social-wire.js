// Somente efeitos e atividades da sala. Nunca entrega pacotes de entrada, permissões ou comandos do SO.
import { kamiBoxCommand, kamiBoxPrivate, validKamiBoxPacket } from './kamibox-protocol.js?v=194';
import { validPetSocialPacket } from './pet-social.js?v=194';
import { validPetRacePacket } from './pet-race.js?v=194';
import { validTierListPacket } from './tier-list.js?v=194';
import { sendCamera } from './cam-wire.js?v=194';
import { validKamiCamPacket } from './kami-cam.js?v=194';
import { validMiniArcadePacket } from './mini-arcade.js?v=194';

const limits = new Map([
  ['cinema', [768, 5, 2]], ['bingo', [4096, 22, 12]],
  ['shelf',[4096,4,0.4]], ['pet',[384,8,2]], ['capsule',[10240,24,8]],
  ['gifts',[512,10,2]], ['cosmetics',[256,8,2]],
  ['party',[24576,32,18]],
  ['kami-voice',[4608,28,16]],
  ['kamibox',[8192,10,4]],
  ['pet-social',[2048,14,4]],
  ['petrace',[4096,28,16]],
  ['tierlist',[28672,24,10]],
  ['kamicam',[8192,24,12]],
  ['miniarcade',[8192,36,20]],
]);
const clients = new WeakMap();
const utf8 = new TextEncoder();
const plainObject = o => o && Object.getPrototypeOf(o) === Object.prototype;
const unsafe = /[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/u;
function safeTree(value,depth=0) {
  if (depth > 10) return false;
  if (typeof value === 'string') return value.length <= 12288 && !unsafe.test(value);
  if (value == null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 128 && value.every(v=>safeTree(v,depth+1));
  if (!plainObject(value)) return false;
  const keys=Object.keys(value);
  return keys.length<=64 && keys.every(k=>/^[a-zA-Z0-9_-]{1,64}$/.test(k) &&
    !['constructor','prototype','__proto__'].includes(k) && safeTree(value[k],depth+1));
}
// Apenas fala da apresentadora e sondas de relógio. O remetente é sempre o
// par do DataChannel. Nunca aceitar URLs, HTML, ações ou IDs de terceiros.
const voiceClock = n => Number.isSafeInteger(n) && n >= 0;
export function validKamiVoicePacket(p) {
  if (!plainObject(p)) return false;
  const exact = keys => keys.length === Object.keys(p).length && keys.every(k => Object.hasOwn(p,k));
  if (p.op === 'ready') return exact(['op']);
  if (p.op === 'clock') return exact(['op','t0']) && voiceClock(p.t0);
  if (p.op === 'time') return exact(['op','t0','t1']) && voiceClock(p.t0) && voiceClock(p.t1);
  if (typeof p.speechId !== 'string' || !/^[a-f0-9]{32}$/.test(p.speechId)) return false;
  if (p.op === 'stop') return exact(['op','speechId']);
  if (p.op === 'audio') {
    return exact(['op','speechId','index','data']) && voiceClock(p.index) && p.index < 12 &&
      typeof p.data === 'string' && p.data.length > 0 && p.data.length <= 4096 &&
      p.data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data) &&
      (!p.data.endsWith('=') || (p.data.endsWith('==') ? /[AQgw]==$/.test(p.data) : /[AEIMQUYcgkosw048]=$/.test(p.data)));
  }
  return p.op === 'start' &&
    exact(['op','speechId','text','emotion','durationMs','envelope','kind','pitch','size','sent','start']) &&
    typeof p.text === 'string' && p.text.length <= 360 && p.text.trim() === p.text && /[\p{L}\p{N}]/u.test(p.text) &&
    [...p.text].length <= 180 && !unsafe.test(p.text) &&
    !/[\p{Cs}\u200B-\u200F\u2028\u2029\uFEFF\[\]\\@]|:\/\/|www\.|javascript:|data:audio|&lt;|&gt;|&#|sk-|bearer |api_key/iu.test(p.text) &&
    ['animada','rindo','chocada','desconfiada','aplaudindo','terror'].includes(p.emotion) &&
    voiceClock(p.durationMs) && p.durationMs >= 300 && p.durationMs <= 12000 &&
    typeof p.envelope === 'string' && p.envelope.length === Math.ceil(p.durationMs/60) &&
    /^[0-3]+$/.test(p.envelope) && voiceClock(p.pitch) && p.pitch >= 75 && p.pitch <= 130 &&
    voiceClock(p.size) && p.size <= 49152 && p.size % 4 === 0 &&
    (p.size === 0 ? ['retro','mute'] : ['neural','studio']).includes(p.kind) &&
    voiceClock(p.start) && voiceClock(p.sent) && p.start - p.sent <= 300 && p.sent - p.start < p.durationMs;
}
function valid({topic,payload}) {
  const cap = limits.get(topic)?.[0];
  if (!cap || !plainObject(payload)) return false;
  try {
    const data = JSON.stringify(payload);
    return data.length <= cap && utf8.encode(data).length <= cap && safeTree(payload) &&
      (topic !== 'kami-voice' || validKamiVoicePacket(payload)) &&
      (topic !== 'kamibox' || validKamiBoxPacket(payload)) &&
      (topic !== 'pet-social' || validPetSocialPacket(payload)) &&
      (topic !== 'petrace' || validPetRacePacket(payload)) &&
      (topic !== 'tierlist' || validTierListPacket(payload)) &&
      (topic !== 'kamicam' || validKamiCamPacket(payload)) &&
      (topic !== 'miniarcade' || validMiniArcadePacket(payload));
  } catch {return false}
}
const ready = (client,p) => p && !p.closed && !p.interrupted &&
  client.peers?.get(p.id) === p && p.controlDc?.readyState==='open';
// Somente o dono da sala distribui projeções. Um destino privado ausente
// nunca deve virar envio para a sala inteira, inclusive durante uma reconexão.
function boxRoute(client, payload, peerId, outgoing) {
  const owner = client.roomOwnerPeerId;
  const hosting = client.isVisitingForeignRoom === false && (!owner || owner === client.localPeerId);
  if (!hosting && (!owner || owner !== peerId)) return false;
  if (outgoing && kamiBoxPrivate(payload) && !peerId) return false;
  return kamiBoxCommand(payload) === (outgoing ? !hosting : hosting);
}
export function sendSocial(client,topic,payload,peerId) {
  if(!client?.roomCode || !valid({topic,payload}) || !client.peers) return false;
  if (topic === 'kamibox' && !boxRoute(client,payload,peerId,true)) return false;
  const msg={type:'social-1',room:client.roomCode,topic,payload};
  let sent=false;
  for(const p of client.peers.values()) {
    if(peerId != null && p.id!==peerId) continue;
    if (!ready(client,p)) continue;
    if (topic === 'kamicam') {
      const result = sendCamera(p, msg);
      if (result !== null) { sent ||= result; continue; }
    }
    if(!(p.controlDc.bufferedAmount>65536) && client.sendControlToPeer(p.id,msg)) sent=true;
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
export function receiveSocial(client,peer,msg,validate=null,camChannel=null) {
  const cameraCurrent = () => !camChannel || (msg.topic === 'kamicam' && peer.camRx === camChannel && camChannel.readyState === 'open');
  if (!cameraCurrent()) return false;
  if (!ready(client,peer) || !client.roomCode || msg.room!==client.roomCode ||
      msg.type!=='social-1' || !limits.has(msg.topic) || Object.keys(msg).length!==4) return false;
  // Rejeitar fala de outro convidado antes de reservar a fila do validador.
  if (msg.topic === 'kami-voice') {
    const owner = client.roomOwnerPeerId;
    const hosting = client.isVisitingForeignRoom === false && (!owner || owner === client.localPeerId);
    if (hosting ? msg.payload?.op !== 'clock' : !owner || owner !== peer.id || msg.payload?.op === 'clock') return false;
  }
  const allowed = () => msg.topic !== 'kamibox' || boxRoute(client,msg.payload,peer.id,false);
  if (!allowed()) return false;
  let flows=clients.get(peer);
  if(!flows) clients.set(peer,flows=new Map());
  // O dono pode emitir os estados simultâneos de oito jogadores. Os comandos
  // de cada controle continuam no orçamento menor, antes de consultar o daemon.
  const [,burst,rate]=msg.topic === 'kamibox' && !kamiBoxCommand(msg.payload)
    ? [8192,64,32] : limits.get(msg.topic);
  const now=performance.now();
  const dc=peer.controlDc;
  let flow=flows.get(msg.topic);
  if(!flow || flow.dc!==dc) flows.set(msg.topic,flow={dc,at:now,tokens:burst,pending:0,tail:Promise.resolve()});
  flow.tokens=Math.min(burst,flow.tokens+(now-flow.at)*rate/1000);
  flow.at=now;
  if(flow.tokens<1 || flow.pending>=burst) return false;
  flow.tokens--;
  if(!valid(msg)) return false;
  flow.pending++;
  const current=()=>cameraCurrent()&&ready(client,peer)&&peer.controlDc===dc&&client.roomCode===msg.room&&allowed();
  flow.tail=flow.tail.then(async()=>{
    if(!current() || (validate && !await validate(msg)) || !current()) return false;
    await client.callbacks.onSocial?.(peer,msg.topic,msg.payload);
    return true;
  }).catch(()=>false).finally(()=>flow.pending--);
  return flow.tail;
}
export const receiveDesktopSocial=(client,peer,msg,camChannel)=>receiveSocial(client,peer,msg,validateDesktop,camChannel);
