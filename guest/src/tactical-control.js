// O apontador é social. Só usa o control original da sala, nunca o HID ou
// o canal homônimo de soltura do transporte de vídeo nativo.
import { LASER_COLORS, MAX_TACTICAL_TEXT_LEN } from './tactical-overlay.js?v=171';

import { validTip } from './laser-art.js?v=171';

// Os clientes antigos reconhecem seis cores. Mantemos uma cor próxima
// no campo original e restauramos a tinta exata entre versões novas.
const legacy = {laranja:'amarelo',coral:'vermelho',lima:'verde',turquesa:'ciano',
  violeta:'azul',lilas:'rosa',magenta:'rosa',branco:'ciano',ouro:'amarelo',
  menta:'verde',celeste:'azul',pessego:'rosa'};

const inbound = new WeakMap();
const validNorm = n => Number.isFinite(n) && n >= 0 && n <= 1;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,96}$/.test(id);
const live = (mesh, peer) => Boolean(peer && !peer.closed && !peer.interrupted &&
  mesh.peers.get(peer.id) === peer && peer.controlDc?.readyState === 'open');
const owner = mesh => mesh.isVisitingForeignRoom === false;
const label = s => (typeof s === 'string' ? s.slice(0,48).replace(/[\x00-\x1F\x7F]/g,'').trim() : '') || 'Amigo';

function admit(peer, type, limit = 60) {
  const now = performance.now();
  let bucket = inbound.get(peer);
  if (!bucket || now - bucket.time >= 1000) {
    bucket = { time: now, packets: 0, clears: 0, policies: 0 };
    inbound.set(peer, bucket);
  }
  // Uma conexão com o host pode carregar vários autores. Cada autor enviado
  // ao host é limitado separadamente pela conexão que a sala autenticou.
  if (type === 'tactical-policy') return ++bucket.policies <= 12;
  return ++bucket.packets <= limit && (type !== 'draw-clear' || ++bucket.clears <= 3);
}

function packet(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const targetPeerId = msg.targetPeerId ?? null;
  if (targetPeerId !== null && !validId(targetPeerId)) return null;
  const {type} = msg;
  const color = msg.ink ?? msg.color;
  if (type === 'draw-clear') return {type, targetPeerId};
  if (!LASER_COLORS.includes(color)) return null;
  if (type === 'laser-ping') {
    const x = msg.xNorm ?? msg.x, y = msg.yNorm ?? msg.y;
    const phase = msg.phase ?? 'ping';
    if (!validNorm(x) || !validNorm(y) || !['start','move','end','ping'].includes(phase)) return null;
    if (msg.tip !== undefined && !validTip(msg.tip)) return null;
    return {type, targetPeerId, color, ...(msg.tip && msg.tip !== 'colecao' ? {tip:msg.tip} : {}), phase, x, y, xNorm:x, yNorm:y};
  }
  if (type === 'tactical-text') {
    const x = msg.xNorm ?? msg.x, y = msg.yNorm ?? msg.y;
    if (!validId(msg.textId) || !validNorm(x) || !validNorm(y) || typeof msg.text !== 'string') return null;
    if (/[\u0000-\u001F\u007F]/.test(msg.text)) return null;
    const text = msg.text.trim();
    if (!text || text.length > MAX_TACTICAL_TEXT_LEN) return null;
    return {type, targetPeerId, color, textId:msg.textId, x, y, xNorm:x, yNorm:y, text};
  }
  if (type !== 'draw-stroke' || !validId(msg.strokeId) ||
      !Array.isArray(msg.points) || msg.points.length > 48 ||
      (!msg.points.length && msg.done !== true) || typeof msg.done !== 'boolean') return null;
  const points = [];
  for (const p of msg.points) {
    if (!validNorm(p?.x) || !validNorm(p?.y)) return null;
    points.push({x:p.x,y:p.y});
  }
  return {type, targetPeerId, color, strokeId:msg.strokeId, points, done:msg.done};
}

function deliver(mesh, msg, except) {
  if (Object.hasOwn(legacy,msg.color)) msg = {...msg, ink:msg.color, color:legacy[msg.color]};
  let sent = false;
  for (const peer of mesh.peers.values()) {
    if (!live(mesh, peer) || peer.id === except ||
        (!owner(mesh) && peer.id !== mesh.roomOwnerPeerId)) continue;
    // Evite transformar movimentos antigos em uma fila atrás de outras
    // mensagens. As ferramentas expiram sozinhas mesmo se a conexão cair.
    if (peer.controlDc.bufferedAmount > 32768) continue;
    sent = mesh.sendControlToPeer(peer.id, msg) || sent;
  }
  return sent;
}

export function sendTactical(mesh, msg) {
  if (!mesh.roomCode || (msg.type === 'draw-clear' && !owner(mesh))) return false;
  const data = packet(msg);
  if (!data) return false;
  return deliver(mesh, {...data, room:mesh.roomCode, author:label(mesh.displayName)});
}

export function receiveTactical(mesh, peer, msg) {
  if (!mesh.roomCode || !live(mesh, peer) || !msg ||
      (msg.room !== undefined && msg.room !== mesh.roomCode)) return false;
  const host = owner(mesh);
  if (!host && peer.id !== mesh.roomOwnerPeerId) return false;
  if (msg.type === 'tactical-policy') {
    if (host || typeof msg.laserMuted !== 'boolean' || typeof msg.drawBlocked !== 'boolean' ||
        !admit(peer, msg.type)) return false;
    mesh.callbacks.onTacticalPolicy?.({laserMuted:msg.laserMuted,drawBlocked:msg.drawBlocked},peer.id);
    return true;
  }
  if (host && (msg.via !== undefined || msg.type === 'draw-clear')) return false;
  const via = !host && msg.via !== undefined;
  if (via && (!validId(msg.via) || msg.via === mesh.localPeerId || msg.type === 'draw-clear')) return false;
  if (!admit(peer, msg.type, host ? 60 : 240)) return false;
  const data = packet(msg);
  if (!data) return false;
  const authorId = via ? msg.via : peer.id;
  const author = label(via ? msg.author : peer.name);
  const payload = {...data, author, room:mesh.roomCode};
  const cb = data.type === 'laser-ping' ? 'onLaserPing' :
    data.type === 'draw-stroke' ? 'onDrawStroke' :
    data.type === 'tactical-text' ? 'onTacticalText' : 'onDrawClear';
  if (mesh.callbacks[cb]?.(payload, authorId, author) === false) return false;
  // Um único salto. O nome e a identidade enviados pelo convidado nunca
  // são usados como identidade da retransmissão. O autor já desenhou localmente.
  if (host) deliver(mesh, {...payload, via:peer.id},peer.id);
  return true;
}
