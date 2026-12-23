// Terceiro canal da malha social. Só o dono da sala decide quais itens
// entram no palco. Nem metadados nem blocos passam por control ou hid.
import {
  sameStageField, stageMediaItem, validStageFrame, validStageHash, validStageId,
  validStagePosition, validStageRotation, validateStagePhysics, validateStageWidget,
} from './stage-media-overlay.js?v=194';
import { inspectStageMedia, prepareStageMedia, sniffStageMedia } from './stage-media-codec.js?v=194';
import {
  CHUNK_BYTES, LOW_WATER, MAX_BYTES, StageMediaCache, chunkCount, createSha256, decodeChunk,
  newTransferId, sendChunks, sha256Hex, validTransfer,
} from './stage-media-wire.js?v=194';

const RX_PART_BYTES = 4 * 1024 * 1024;
const GIF_MAX_BYTES = 64 * 1024 * 1024;

export const DEFAULT_MEDIA_POLICY = Object.freeze({
  enabled:true, allowAudio:false, allowPin:true, allowVideo:true,
  maxPerPeer:3, maxTotal:6, maxBytes:MAX_BYTES,
});
// Só códigos fechados trafegam. O cliente nunca mostra texto de erro de outro peer.
const refusals = Object.freeze({
  capacity:'Limite de mídias atingido. Feche um item ou aguarde uma vaga no palco.',
  rate:'Muitos envios seguidos. Aguarde um instante e tente novamente.',
  policy:'O anfitrião desativou esta opção de mídia.',
  transfer:'Não foi possível concluir o envio da mídia. Tente novamente.',
});
const words = new TextEncoder();
const object = o => o && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype;
const fields = (o, list) => object(o) && Object.keys(o).every(k=>list.includes(k));
const policyKeys = Object.keys(DEFAULT_MEDIA_POLICY);
const base = ['type','room'];
const meta = [...base,'id','targetPeerId','sourceKind','packId','sha256','mediaKind','mime','totalBytes',
  'totalChunks','xNorm','yNorm','wNorm','aspect','rot','flipX','frame','physics','widget','ttlMs','pinned','muted','paused','hasAudio'];
const moveKeys = ['xNorm','yNorm','wNorm','rot','flipX','frame','physics','widget','pinned','paused','muted'];
const inRange = (n,min,max) => Number.isSafeInteger(n) && n >= min && n <= max;
const owned = (mesh) => mesh.isVisitingForeignRoom === false &&
  (!mesh.roomOwnerPeerId || mesh.localPeerId === mesh.roomOwnerPeerId);
const schedule = (fn,ms) => {
  const timer = setTimeout(fn,ms);
  timer.unref?.();
  return timer;
};

function policyFor(value) {
  if (!fields(value,policyKeys) || !inRange(value.maxTotal,1,6) ||
      !inRange(value.maxPerPeer,1,3) || !inRange(value.maxBytes,2*1024*1024,MAX_BYTES) ||
      ['enabled','allowAudio','allowPin','allowVideo'].some(k=>typeof value[k] !== 'boolean')) return null;
  return Object.freeze({...value});
}

// Janela deslizante por conexão autenticada. Um convidado não cria cotas extras
// trocando o nome ou o identificador de uma mídia.
function admit(link, group, max) {
  const now = performance.now();
  const times = link.limits[group] ??= [];
  while (times.length && times[0] <= now-1000) times.shift();
  if (times.length >= max) return false;
  times.push(now);
  return true;
}

function metadata(item,size,host) {
  const {author,authorPeerId,room,...rest} = item;
  return {
    type:host ? 'media-place' : 'media-announce', ...rest,
    totalBytes:size,totalChunks:chunkCount(size),
    ...(host ? {author,authorPeerId} : {}),
  };
}

function isValidSize(item,size,count,policy) {
  if (item.sourceKind === 'pack') return size === 0 && count === 0;
  const max = item.mediaKind === 'gif' ? Math.min(policy.maxBytes,GIF_MAX_BYTES) : policy.maxBytes;
  return inRange(size,1,max) && count === chunkCount(size);
}

function change(item,patch) {
  if (!fields(patch,moveKeys) || !Object.keys(patch).length) return null;
  const next = {...item,...patch};
  const cleanPhysics = validateStagePhysics(next.physics);
  const cleanWidget = validateStageWidget(next.widget);
  if (!validStagePosition(next) || !validStageRotation(next.rot) || typeof next.flipX !== 'boolean' ||
      !validStageFrame(next.frame ?? 'none') || cleanPhysics === undefined || cleanWidget === undefined ||
      typeof next.paused !== 'boolean' || typeof next.pinned !== 'boolean' || typeof next.muted !== 'boolean') return null;
  next.frame = next.frame ?? 'none';
  next.physics = cleanPhysics;
  next.widget = cleanWidget;
  // A preferência de som é sempre local. Um controle remoto não liga áudio.
  next.muted = true;
  if (next.pinned !== item.pinned) next.ttlMs = next.pinned ? 0 : 10000;
  return Object.freeze(next);
}

export class StageMediaControl {
  constructor(mesh) {
    this.mesh = mesh;
    this._resetPolicy();
    this.cache = new StageMediaCache();
    this.items = new Map();
    this.pending = new Map();
    this.links = new Map();
    this.blobs = new Map();
    this.timers = new Map();
  }

  _resetPolicy() {
    this.configuredPolicy = this.policy = DEFAULT_MEDIA_POLICY;
    this.suspended = false;
    this._epoch = undefined;
  }

  _emit(type, data = {}) {
    this.mesh.callbacks?.onStageMedia?.({type, ...data});
  }

  _live(link) {
    if (!link) return false;
    const {peer,dc,room} = link;
    return validStageId(room) && room === this.mesh.roomCode && validStageId(peer.id) &&
      this.mesh.peers.get(peer.id) === peer && !peer.closed && !peer.interrupted &&
      this.links.get(peer) === link && peer.stageMediaDc === dc && dc.readyState === 'open' &&
      peer.capabilities?.stageMedia === true && (owned(this.mesh) || peer.id === this.mesh.roomOwnerPeerId);
  }

  _hostLink() {
    return this.links.get(this.mesh.peers.get(this.mesh.roomOwnerPeerId));
  }

  bind(peer,dc) {
    if (!dc || dc.label !== 'stage-media' || !peer || peer.closed || dc.ordered === false ||
        dc.maxRetransmits != null || dc.maxPacketLifeTime != null) return false;
    const old = this.links.get(peer);
    if (old?.dc === dc) return true;
    if (old && old.dc.readyState !== 'closed') {
      dc.close();
      return false;
    }
    if (old) this.closePeer(peer);
    peer.stageMediaDc = dc;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = LOW_WATER;
    const link = {peer,dc,room:this.mesh.roomCode,rx:new Map(),offers:new Map(),limits:{},ready:false,hasPolicy:false,
      moves:new Set(),lastMove:-Infinity,moveTimer:null,resuming:false,resumeTimer:null};
    this.links.set(peer,link);
    const open = () => this.syncPeer(peer);
    const stop = () => { if (this.links.get(peer) === link) this.closePeer(peer); };
    const receive = e => {
      if (!this._live(link)) return;
      if (typeof e.data === 'string') this._message(link,e.data);
      else this._chunk(link,e.data);
    };
    const events = {open,close:stop,error:stop,message:receive,
      bufferedamountlow:() => this._flushMoves(link)};
    for (const [event,fn] of Object.entries(events)) dc.addEventListener(event,fn);
    link.detach = () => {
      for (const [event,fn] of Object.entries(events)) dc.removeEventListener(event,fn);
    };
    open();
    return true;
  }

  syncPeer(peer) {
    const link = this.links.get(peer);
    if (!this._live(link) || link.ready) return;
    link.ready = true;
    if (owned(this.mesh)) {
      // Só o dono pode ter percebido a queda. Refaça o palco dessa ponta
      // antes das ofertas, inclusive se um fixo sumiu sem mudar a época.
      if (link.resuming) this._send(link,{type:'media-clear',mediaEpoch:this._epoch});
      this._welcome(link);
    } else this._send(link,{type:'media-sync',resume:link.resuming || undefined});
    link.resuming = false;
  }

  _welcome(link) {
    this._send(link,{type:'media-policy',...this.policy,mediaEpoch:this._epoch});
    for (const item of this.items.values()) this._offer(link,item);
  }

  _cancelTransfers(link) {
    clearTimeout(link.resumeTimer);
    link.resumeTimer = null;
    link.moves.clear();
    clearTimeout(link.moveTimer);
    link.moveTimer = null;
    for (const offer of link.offers.values()) offer.controller?.abort();
    link.offers.clear();
    for (const [id,p] of this.pending) if (p.link === link) this._drop(id);
    link.rx.clear();
  }

  _resumeGuest(link) {
    if (!this._live(link) || !owned(this.mesh)) return;
    // Se apenas o visitante perdeu ICE, seu cache e pedidos sumiram, mas
    // ainda temos ofertas já consumidas. Renove só as ofertas deste par.
    // Agrupe oscilações repetidas sem abandonar o último pedido.
    if (!admit(link,'resume',2)) {
      link.resumeTimer ??= schedule(()=>{
        link.resumeTimer = null;
        this._resumeGuest(link);
      },1000);
      return;
    }
    this._cancelTransfers(link);
    this._welcome(link);
  }

  interruptPeer(peer) {
    const link = this.links.get(peer);
    if (!link) return;
    link.ready = false;
    link.hasPolicy = false;
    link.resuming = true;
    this._cancelTransfers(link);
    if (owned(this.mesh)) {
      for (const item of this.items.values()) {
        if (item.authorPeerId === peer.id || item.targetPeerId === peer.id) this.remove(item.id);
      }
    } else if (peer.id === this.mesh.roomOwnerPeerId) {
      this._clearLocal();
      this.cache.clear();
    }
  }

  closePeer(peer) {
    const link = this.links.get(peer);
    if (!link) return;
    link.detach();
    this.interruptPeer(peer);
    this.links.delete(peer);
    if (peer.stageMediaDc === link.dc) peer.stageMediaDc = null;
    if (link.dc.readyState !== 'closed') link.dc.close();
  }

  reset() {
    this._clearLocal();
    for (const peer of this.links.keys()) this.closePeer(peer);
    this.cache.clear();
    this._resetPolicy();
  }

  _send(link,packet) {
    if (!this._live(link)) return false;
    if (packet.type === 'media-move' && link.dc.bufferedAmount > 96*1024) return false;
    const data = JSON.stringify({...packet,room:link.room});
    if (words.encode(data).length > 4096) return false;
    try { link.dc.send(data); return true; } catch { return false; }
  }

  _broadcast(packet,except) {
    if (!owned(this.mesh)) return;
    for (const link of this.links.values()) if (link !== except) this._send(link,packet);
  }

  _offer(link,item) {
    if (!this._live(link)) return false;
    const host = owned(this.mesh);
    const blob = this.blobs.get(item.id) ?? this.pending.get(item.id)?.blob;
    if (item.sha256 && !blob) return false;
    const packet = metadata(item,blob?.size ?? 0,host);
    if (!host) packet.mediaEpoch = this._epoch;
    if (host && item.authorPeerId !== this.mesh.localPeerId) packet.via = item.authorPeerId;
    if (blob && !link.offers.has(item.id)) link.offers.set(item.id,{item,blob});
    if (this._send(link,packet)) return true;
    this._cancelSend(link,item.id);
    return false;
  }

  _allowed(item) {
    return this.policy.enabled && (!item.pinned || this.policy.allowPin) &&
      (item.mediaKind !== 'video' || this.policy.allowVideo);
  }

  _roomFor(id,authorPeerId,fromHost = false) {
    if (this.items.has(id) || this.pending.has(id)) return false;
    let total = this.items.size, count = 0;
    for (const item of this.items.values()) if (item.authorPeerId === authorPeerId) count++;
    for (const p of this.pending.values()) {
      // A confirmação do dono tem precedência sobre tentativas locais.
      // Ainda pode chegar um pedido de blocos para uma delas, não as cancele.
      if (fromHost && p.local) continue;
      total++;
      if (p.authorPeerId === authorPeerId) count++;
    }
    return total < this.policy.maxTotal && count < this.policy.maxPerPeer;
  }

  setPolicy(patch) {
    if (!owned(this.mesh) || !fields(patch,policyKeys)) return false;
    const value = policyFor({...this.configuredPolicy,...patch});
    if (!value) return false;
    this.configuredPolicy = value;
    this._publishPolicy();
    return true;
  }

  // A cortina e a troca de tela não alteram as preferências do dono.
  setSuspended(active) {
    if (!owned(this.mesh) || typeof active !== 'boolean') return false;
    if (this.suspended !== active) {
      this.suspended = active;
      this._publishPolicy();
    }
    return true;
  }

  _publishPolicy() {
    const policy = this.suspended ? Object.freeze({...this.configuredPolicy,enabled:false}) : this.configuredPolicy;
    // A ordem do canal vale por sentido. Um anúncio anterior ao bloqueio
    // pode chegar ao dono depois da retomada, até para um GIF já no cache.
    if (!policy.enabled) this._epoch = undefined;
    else if (!this.policy.enabled) this._epoch = newTransferId();
    this._applyPolicy(policy);
    this._broadcast({type:'media-policy',...policy,mediaEpoch:this._epoch});
  }

  _applyPolicy(policy) {
    this.policy = policy;
    if (!policy.enabled) this._clearLocal();
    else {
      const count = new Map();
      let n = 0;
      for (const [id,item] of this.items) {
        const used = count.get(item.authorPeerId) ?? 0;
        if (!this._allowed(item) || this.blobs.get(id)?.size > policy.maxBytes ||
            n >= policy.maxTotal || used >= policy.maxPerPeer) {
          if (owned(this.mesh)) this.remove(id);
          else this._drop(id);
        } else {
          count.set(item.authorPeerId,used+1);
          n++;
        }
      }
      for (const [id,p] of this.pending) {
        const used = count.get(p.authorPeerId) ?? 0;
        if ((p.item && !this._allowed(p.item)) || p.size > policy.maxBytes ||
            n >= policy.maxTotal || used >= policy.maxPerPeer) this._drop(id);
        else {
          count.set(p.authorPeerId,used+1);
          n++;
        }
      }
    }
    this._emit('media-policy',{policy});
  }

  _reserve(id,values) {
    const p = {...values,controller:new AbortController()};
    this.pending.set(id,p);
    p.timer = schedule(()=>this._fail(id,p),30000);
    return p;
  }

  _release(id) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (p.transferId) {
      p.link.rx.delete(p.transferId);
      queueMicrotask(()=>this._next(p.link));
    }
    p.controller.abort();
  }

  _refused(id,reason) {
    this._emit('media-rejected',{id,reason,message:refusals[reason]});
    return false;
  }

  _fail(id,p,reason = 'transfer') {
    if (this.pending.get(id) !== p) return false;
    this._drop(id);
    if (p.link && owned(this.mesh)) this._send(p.link,{type:'media-remove',id,reason});
    else if (p.link && p.local && p.item) this._send(p.link,{type:'media-remove',id});
    return p.local ? this._refused(id,reason) : false;
  }

  async place({id = newTransferId(), blob, ...options} = {}) {
    const {roomCode:room,localPeerId:authorPeerId,displayName:author} = this.mesh;
    const host = owned(this.mesh);
    const link = host ? null : this._hostLink();
    if (!validStageId(id) || !validStageId(room) || !validStageId(authorPeerId) ||
        (!host && (!this._live(link) || !link.hasPolicy))) return false;
    if (!this.policy.enabled) return this._refused(id,'policy');
    if (!this._roomFor(id,authorPeerId)) return this._refused(id,'capacity');
    const p = this._reserve(id,{link,local:true,authorPeerId});
    try {
      let content;
      if (blob) {
        const data = await prepareStageMedia(blob,{maxBytes:this.policy.maxBytes,signal:p.controller.signal});
        if (p.controller.signal.aborted) return false;
        const sha256 = await sha256Hex(data.blob,p.controller.signal);
        if (p.controller.signal.aborted) return false;
        content = {...data,sha256,sourceKind:'blob'};
      }
      const item = stageMediaItem({...options,...content,id},{room,author,authorPeerId});
      const size = content?.blob.size ?? 0;
      if (item && !this._allowed(item)) return this._fail(id,p,'policy');
      if (!item || !isValidSize(item,size,chunkCount(size),this.policy) ||
          room !== this.mesh.roomCode || host !== owned(this.mesh)) return this._fail(id,p);
      if (blob) this.cache.set(item.sha256,content);
      Object.assign(p,{item,blob:content?.blob,size});
      if (host) return this._commit(item,p.blob);
      if (!this._offer(link,item)) return this._fail(id,p);
      return true; // o convidado só exibe após o media-place do anfitrião
    } catch (error) {
      if (p.controller.signal.aborted) return false;
      this._release(id);
      throw error;
    }
  }

  _message(link,data) {
    if (data.length > 4096 || words.encode(data).length > 4096 || !admit(link,'all',220)) return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!object(m) || m.room !== link.room) return;
    const host = owned(this.mesh);
    if (m.type === 'media-sync') {
      if (host && m.resume === true && fields(m,[...base,'resume'])) this._resumeGuest(link);
      else if (host && fields(m,base) && admit(link,'sync',2)) this._welcome(link);
      return;
    }
    if (m.type === 'media-policy') {
      // Já limitado por conexão em 'all'. Não perder a última decisão de
      // moderação quando o dono altera várias preferências em sequência.
      if (host) return;
      const {type,room,mediaEpoch,...options} = m;
      if (mediaEpoch !== undefined && !validTransfer(mediaEpoch)) return;
      const policy = policyFor(options);
      if (policy) {
        // Se apenas o dono detectou uma queda de ICE, o visitante pode
        // ter perdido a limpeza ou a pausa inteira entre duas boas-vindas.
        const missedClear = link.hasPolicy && this.policy.enabled && policy.enabled && this._epoch !== mediaEpoch;
        link.hasPolicy = true;
        this._epoch = mediaEpoch;
        if (missedClear) {
          this._clearLocal();
          this._emit('media-clear');
        }
        this.configuredPolicy = policy;
        this._applyPolicy(policy);
      }
      return;
    }
    if (m.type === 'media-clear') {
      if (!host && fields(m,[...base,'mediaEpoch']) &&
          (m.mediaEpoch === undefined || validTransfer(m.mediaEpoch))) {
        this._epoch = m.mediaEpoch;
        this._clearLocal();
        this._emit('media-clear');
      }
      return;
    }
    if ((!host && !link.hasPolicy) || !validStageId(m.id)) return;
    if (m.type === 'media-need') return this._need(link,m);
    if (m.type === (host ? 'media-announce' : 'media-place')) {
      if (host && m.mediaEpoch !== this._epoch) return;
      if (admit(link,'place',host ? 6 : 24)) this._announce(link,m,host);
      else if (host && !this.pending.has(m.id) && !this.items.has(m.id) && admit(link,'reject',6)) {
        this._send(link,{type:'media-remove',id:m.id,reason:'rate'});
      }
      return;
    }
    const item = this.items.get(m.id) ?? this.pending.get(m.id)?.item;
    if (!item || (host && item.authorPeerId !== link.peer.id)) return;
    if (!host && m.type === 'media-remove' && typeof m.reason === 'string' &&
        fields(m,[...base,'id','reason']) && Object.hasOwn(refusals,m.reason)) {
      if (this.pending.get(m.id)?.local) {
        this._drop(m.id);
        this._refused(m.id,m.reason);
      }
      return;
    }
    if (m.type === 'media-remove' && fields(m,[...base,'id'])) {
      this._drop(m.id);
      if (host) this._broadcast({type:m.type,id:m.id});
      return;
    }
    if (m.type !== 'media-move' || !admit(link,'move',35)) return;
    const {type,room,id,...patch} = m;
    const next = change(item,patch);
    if (!next || !this._allowed(next)) return;
    if (this.items.has(id)) {
      // Não sobrescrever a posição local que ainda aguarda envio.
      if (!host && link.moves.has(id)) return;
      if (moveKeys.some(key=>!sameStageField(next[key], item[key]))) this._update(next);
      if (host) this._queueMove(next);
    } else if (!host) {
      // Pode haver um arraste do autor enquanto os blocos ainda chegam.
      this.pending.get(id).item = next;
    }
  }

  _announce(link,m,host) {
    // O convidado não determina via, autor, URL nem nome de arquivo.
    if (!fields(m,host ? [...meta,'mediaEpoch'] : [...meta,'via','authorPeerId','author'])) return;
    const authorPeerId = host ? link.peer.id : m.via ?? link.peer.id;
    if (!host && (m.authorPeerId !== authorPeerId ||
        (m.via !== undefined && (!validStageId(m.via) || m.via === link.peer.id)) ||
        typeof m.author !== 'string')) return;
    const item = stageMediaItem(m,{
      room:link.room,authorPeerId,author:host || !m.via ? link.peer.name : m.author,
    });
    if (!item || !isValidSize(item,m.totalBytes,m.totalChunks,this.policy)) return;
    if (!this._allowed(item)) {
      if (host) this._send(link,{type:'media-remove',id:item.id,reason:'policy'});
      return;
    }
    const {id,sha256} = item;
    const pending = this.pending.get(id);
    if (!host && pending?.local && authorPeerId === this.mesh.localPeerId &&
        pending.item?.sha256 === sha256 && pending.item?.packId === item.packId &&
        pending.size === m.totalBytes && pending.item.mime === item.mime) {
      this._cancelSend(link,id);
      this._commit(item,pending.blob);
      return;
    }
    if (!host && pending?.local && pending.authorPeerId !== authorPeerId) this._drop(id);
    if (!this._roomFor(id,authorPeerId,!host)) {
      if (host && !pending && !this.items.has(id)) this._send(link,{type:'media-remove',id,reason:'capacity'});
      return;
    }
    if (item.sourceKind === 'pack') return this._commit(item);
    const p = this._reserve(id,{link,item,authorPeerId,size:m.totalBytes,total:m.totalChunks});
    this._request(p);
  }

  _request(p) {
    const {link,item} = p;
    // Até seis itens na entrada de um visitante novo, em lotes de três.
    // Duas colocações com o mesmo hash também podem chegar juntas
    // ao entrar em uma sala. Aguarde a primeira antes de pedir mais bytes.
    const cached = this.cache.get(item.sha256);
    if (cached) {
      if (cached.mime !== item.mime || cached.blob.size !== p.size) return this._fail(item.id,p);
      return this._validated(item,cached);
    }
    if (link.rx.size >= 3) return;
    for (const active of link.rx.values()) if (active.item.sha256 === item.sha256) return;
    p.transferId = newTransferId();
    p.index = 0;
    link.rx.set(p.transferId,p);
    if (!this._send(link,{type:'media-need',id:item.id,sha256:item.sha256,transferId:p.transferId})) {
      this._fail(item.id,p);
    }
  }

  _next(link) {
    for (const p of this.pending.values()) {
      if (link.rx.size >= 3 || !this._live(link)) break;
      if (p.link === link && !p.local && !p.transferId) this._request(p);
    }
  }

  _need(link,m) {
    if (!fields(m,[...base,'id','sha256','transferId']) || !validTransfer(m.transferId) ||
        !validStageHash(m.sha256) || !admit(link,'need',12)) return;
    const offer = link.offers.get(m.id);
    // Um hash conhecido não concede acesso ao cache. O pedido deve ter
    // uma oferta viva para esta conexão, e só vale uma vez.
    if (!offer || offer.controller || offer.item.sha256 !== m.sha256) return;
    let active = 0;
    for (const value of link.offers.values()) if (value.sending) active++;
    if (active >= 3) return;
    offer.controller = new AbortController();
    offer.sending = true;
    const signal = offer.controller.signal;
    const live = () => this._live(link) && link.offers.get(m.id) === offer;
    const showProgress = offer.blob.size >= 2 * 1024 * 1024;
    let lastBucket = -1;
    const onProgress = showProgress ? (sent, total) => {
      const pct = Math.min(100, Math.round((sent / total) * 100));
      const bucket = Math.floor(pct / 10);
      if (bucket !== lastBucket || pct === 100) {
        lastBucket = bucket;
        this._emit('media-progress', {id:m.id, direction:'tx', pct});
      }
    } : undefined;
    sendChunks(link.dc,offer.blob,m.transferId,signal,live,onProgress).catch(()=>false).then(ok=>{
      offer.sending = false;
      if (ok || signal.aborted || !live()) return;
      if (owned(this.mesh)) this._send(link,{type:'media-remove',id:m.id});
      else this.remove(m.id);
    });
  }

  _chunk(link,data) {
    if (!link.rx.size) return;
    const chunk = decodeChunk(data);
    if (!chunk) return;
    const p = link.rx.get(chunk.transferId);
    if (!p || p.checking) return;
    const {id,mime} = p.item;
    const offset = chunk.index * CHUNK_BYTES;
    if (chunk.total !== p.total || chunk.index !== p.index ||
        chunk.bytes.length !== Math.min(CHUNK_BYTES,p.size-offset) ||
        (chunk.index === 0 && sniffStageMedia(chunk.bytes) !== mime)) return this._fail(id,p);
    // Watchdog de inatividade: reinicia a cada bloco válido para permitir envios grandes até 1 GB.
    clearTimeout(p.timer);
    p.timer = schedule(()=>this._fail(id,p),30000);
    // Monta em fatias de até 4 MiB + SHA-256 incremental (evita 1 GB contínuo em RAM).
    if (!p.parts) {
      p.parts = [];
      p.buf = new Uint8Array(Math.min(RX_PART_BYTES, p.size));
      p.bufLen = 0;
      p.hasher = createSha256();
    }
    p.hasher.update(chunk.bytes);
    let srcOff = 0;
    while (srcOff < chunk.bytes.length) {
      const space = p.buf.length - p.bufLen;
      const take = Math.min(space, chunk.bytes.length - srcOff);
      p.buf.set(chunk.bytes.subarray(srcOff, srcOff + take), p.bufLen);
      p.bufLen += take;
      srcOff += take;
      if (p.bufLen === p.buf.length) {
        p.parts.push(new Blob([p.buf]));
        const remaining = p.size - (offset + srcOff);
        p.buf = remaining > 0 ? new Uint8Array(Math.min(RX_PART_BYTES, remaining)) : null;
        p.bufLen = 0;
      }
    }
    if (++p.index !== p.total) {
      if (p.size >= 2 * 1024 * 1024) {
        const pct = Math.min(99, Math.round((p.index / p.total) * 100));
        const bucket = Math.floor(pct / 10);
        if (bucket !== p.lastRxBucket) {
          p.lastRxBucket = bucket;
          this._emit('media-progress', {id, direction:'rx', pct});
        }
      }
      return;
    }
    if (p.buf && p.bufLen > 0) {
      p.parts.push(new Blob([p.buf.subarray(0, p.bufLen)]));
      p.buf = null;
      p.bufLen = 0;
    }
    p.checking = true;
    this._verify(p).catch(()=>this._fail(id,p));
  }

  async _verify(p) {
    const {item,link,controller:{signal}} = p;
    const digest = p.hasher.hex();
    p.hasher = null;
    if (signal.aborted) return;
    if (digest !== item.sha256) return this._fail(item.id,p);
    const blob = new Blob(p.parts,{type:item.mime});
    p.parts = null;
    const content = await inspectStageMedia(blob,{maxBytes:this.policy.maxBytes,signal});
    if (signal.aborted) return;
    if (!this._live(link) || content.mime !== item.mime || content.mediaKind !== item.mediaKind ||
        !this._allowed(p.item) || blob.size > this.policy.maxBytes) return this._fail(item.id,p);
    this.cache.set(digest,content);
    this._validated(p.item,content);
  }

  _validated(item,{blob,aspect,hasAudio}) {
    return this._commit(Object.freeze({...item,aspect,hasAudio,muted:true}),blob);
  }

  _commit(item,blob) {
    this._release(item.id);
    this.items.set(item.id,item);
    if (blob) this.blobs.set(item.id,blob);
    this._expiry(item);
    if (owned(this.mesh)) for (const link of this.links.values()) this._offer(link,item);
    this._emit('media-place',{item,blob});
    return true;
  }

  _expiry(item) {
    const {id,ttlMs} = item;
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    if (ttlMs) this.timers.set(id,schedule(()=>{
      if (owned(this.mesh)) this.remove(id);
      else this._drop(id);
    },ttlMs));
  }

  _update(item) {
    const old = this.items.get(item.id);
    this.items.set(item.id,item);
    if (old.pinned !== item.pinned) this._expiry(item);
    this._emit('media-move',{item});
  }

  // Uma fila curta por conexão, inclusive quando há vários itens em movimento.
  // A posição vem do estado atual, nunca reproduz o histórico do arraste.
  _queueMove(item) {
    for (const link of this.links.values()) {
      if (!this._live(link)) continue;
      link.moves.add(item.id);
      this._flushMoves(link);
    }
  }

  _flushMoves(link) {
    if (!link.moves.size || link.moveTimer || !this._live(link) ||
        link.dc.bufferedAmount > 96*1024) return; // retoma em bufferedamountlow
    const now = performance.now();
    const wait = link.lastMove + 40 - now;
    if (wait > 0) {
      link.moveTimer = schedule(() => {
        link.moveTimer = null;
        this._flushMoves(link);
      },Math.ceil(wait));
      return;
    }
    const id = link.moves.values().next().value;
    link.moves.delete(id);
    const current = this.items.get(id);
    if (current) {
      link.lastMove = now;
      const msg = {type:'media-move',id};
      for (const key of moveKeys) msg[key] = current[key];
      this._send(link,msg);
    }
    if (link.moves.size) this._flushMoves(link);
  }

  move(id,patch) {
    const current = this.items.get(id);
    if (!current || (!owned(this.mesh) && current.authorPeerId !== this.mesh.localPeerId)) return false;
    const item = change(current,patch);
    if (!item || !this._allowed(item)) return false;
    this._update(item);
    this._queueMove(item);
    return true;
  }

  _cancelSend(link,id) {
    link.offers.get(id)?.controller?.abort();
    link.offers.delete(id);
  }

  _drop(id) {
    for (const link of this.links.values()) {
      this._cancelSend(link,id);
      link.moves.delete(id);
    }
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this._release(id);
    this.blobs.delete(id);
    if (this.items.delete(id)) this._emit('media-remove',{id});
  }

  remove(id) {
    const author = this.items.get(id)?.authorPeerId ?? this.pending.get(id)?.authorPeerId;
    if (!author || (!owned(this.mesh) && author !== this.mesh.localPeerId)) return false;
    this._drop(id);
    const packet = {type:'media-remove',id};
    if (owned(this.mesh)) this._broadcast(packet);
    else this._send(this._hostLink(),packet);
    return true;
  }

  _clearLocal() {
    for (const link of this.links.values()) {
      clearTimeout(link.moveTimer);
      link.moveTimer = null;
      link.moves.clear();
    }
    for (const id of this.pending.keys()) this._drop(id);
    for (const id of this.items.keys()) this._drop(id);
  }

  clear() {
    if (!owned(this.mesh)) return false;
    if (this.policy.enabled) this._epoch = newTransferId();
    this._clearLocal();
    this._broadcast({type:'media-clear',mediaEpoch:this._epoch});
    this._emit('media-clear');
    return true;
  }
}
