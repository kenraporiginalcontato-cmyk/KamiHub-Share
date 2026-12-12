// Compartilhado entre o Desktop e o convidado publicado em /guest/.
// A campainha organiza a entrada na malha. Controle continua dependendo da ACL.
const QUEUE_LIMIT = 12;
const REQUEST_LIFETIME = 60_000;

function nonce() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
}

function sessionOf(msg) {
  return typeof msg.session === 'string' ? msg.session.slice(0, 48) : '';
}

export class RoomGate {
  constructor({ send, onRequest, onStatus, resume }) {
    this.send = send;
    this.onRequest = onRequest;
    this.onStatus = onStatus;
    this.resume = resume;
    this.enabled = false;
    this.waiting = new Map();
    this.admitted = new Map();
    this.declined = new Map();
    this.reset();
  }

  reset(visiting = false) {
    this.session = nonce();
    this.visiting = visiting;
    this.owner = null;
    this.gated = false;
    this.admitted.clear();
    this.declined.clear();
    for (const entry of this.waiting.values()) clearTimeout(entry.timer);
    this.waiting.clear();
    this._updateRequest();
    this._setStatus('');
  }

  configure(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled && this.waiting.size) {
      // Desativar a campainha abre a sala e permite os pedidos em espera.
      for (const request of [...this.waiting.values()]) this.answer(request.id, true);
    }
    if (!this.enabled) this.declined.clear();
  }

  _updateRequest() {
    const next = this.waiting.values().next().value;
    this.onRequest?.(next ? { id: next.id, name: next.name, count: this.waiting.size } : null);
  }

  _setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.onStatus?.(status);
  }

  // Vincula cada confirmação à entrada atual, inclusive ao reutilizar o código da sala.
  outgoing(payload) {
    const message = { ...payload, session: this.session };
    if (!this.visiting && (message.type === 'hello' || message.type === 'welcome')) {
      message.doorbell = this.enabled;
      if (this.enabled && message.type === 'welcome') {
        message.forSession = this.admitted.get(message.to);
        message.members = [...this.admitted].slice(0, 64);
      }
    }
    return message;
  }

  _reply(hello, status) {
    this.send({ type: 'entry-status', roomOwner: true, to: hello.from, forSession: sessionOf(hello), status });
  }

  _queue(hello) {
    const from = hello.from;
    if (this.declined.get(from) === sessionOf(hello)) {
      this._reply(hello, 'declined');
      return;
    }
    const current = this.waiting.get(from);
    if (current && sessionOf(current.hello) === sessionOf(hello)) {
      this._reply(hello, 'waiting');
      return;
    }
    if (this.waiting.size >= QUEUE_LIMIT) {
      this._reply(hello, 'declined');
      return;
    }
    if (current) clearTimeout(current.timer);
    const id = nonce();
    const name = String(hello.name || '').trim().slice(0, 24) || 'Convidado';
    this.waiting.set(from, {
      id, name, hello,
      timer: setTimeout(() => this.answer(id, false), REQUEST_LIFETIME),
    });
    this._reply(hello, 'waiting');
    this._updateRequest();
  }

  answer(id, accepted) {
    const request = [...this.waiting.values()].find(entry => entry.id === id);
    if (!request || this.visiting) return false;
    const { hello } = request;
    clearTimeout(request.timer);
    this.waiting.delete(hello.from);
    this._updateRequest();
    if (accepted) {
      this.declined.delete(hello.from);
      this.admitted.set(hello.from, sessionOf(hello));
      this.resume(hello);
    } else {
      if (this.declined.size >= 128) this.declined.delete(this.declined.keys().next().value);
      this.declined.set(hello.from, sessionOf(hello));
      this._reply(hello, 'declined');
    }
    return true;
  }

  forget(from) {
    const request = this.waiting.get(from);
    if (request) {
      clearTimeout(request.timer);
      this.waiting.delete(from);
      this._updateRequest();
    }
    this.admitted.delete(from);
    this.declined.delete(from);
    if (this.owner === from) {
      this.owner = null;
      this.admitted.clear();
      this._setStatus('');
    }
  }

  allow(msg) {
    const { from, type } = msg;
    if (typeof from !== 'string' || !from || from.length > 128) return false;
    const hello = type === 'hello' || type === 'welcome';
    if (type === 'leave') {
      const waiting = this.waiting.get(from);
      if (waiting && sessionOf(waiting.hello) !== sessionOf(msg)) return false;
      if (this.admitted.has(from) && this.admitted.get(from) !== sessionOf(msg)) return false;
      this.forget(from);
      return true;
    }
    if (!this.visiting) {
      if (this.enabled && this.admitted.get(from) !== sessionOf(msg)) {
        if (type === 'hello' && !this.admitted.has(from)) this._queue(msg);
        return false;
      }
      if (hello) this.admitted.set(from, sessionOf(msg));
      return type !== 'entry-status';
    }
    if (type === 'entry-status') {
      if ((!this.owner || from === this.owner) && msg.forSession === this.session &&
          ['waiting', 'declined'].includes(msg.status) && !this.admitted.has(from)) {
        this.owner = from;
        this.gated = true;
        this._setStatus(msg.status);
      }
      return false;
    }
    if (hello && msg.roomOwner === true && (!this.owner || from === this.owner)) {
      this.owner = from;
      this.gated = msg.doorbell === true;
      if (this.gated) {
        if (type === 'hello') return this.admitted.get(from) === sessionOf(msg);
        if (msg.forSession !== this.session || !Array.isArray(msg.members)) return false;
        this.admitted.clear();
        for (const member of msg.members.slice(0, 64)) {
          if (Array.isArray(member) && member.length === 2 && member.every(v => typeof v === 'string')) {
            this.admitted.set(member[0], member[1]);
          }
        }
      }
      this.admitted.set(from, sessionOf(msg));
      this._setStatus('');
      return true;
    }
    if (!this.owner) return false;
    return !this.gated || this.admitted.get(from) === sessionOf(msg);
  }
}

// O sinal pode chegar por brokers diferentes. Um candidato pode chegar antes
// da oferta da sua geração, mesmo com a descrição anterior ainda instalada.
function matchesIce(description, candidate) {
  if (!description) return false;
  const ufrag = candidate.usernameFragment;
  if (!ufrag || !description.sdp?.includes('a=ice-ufrag:')) return true;
  return description.sdp.split(/\r?\n/).includes('a=ice-ufrag:' + ufrag);
}

export function bindIceExchange(peer, send) {
  const { pc } = peer;
  const pending = new Map();
  const applied = new Set();
  const local = new Map();
  const key = c => JSON.stringify([c.usernameFragment, c.sdpMid, c.sdpMLineIndex, c.candidate]);
  let retry;
  function publish(candidate) {
    send({ type: 'ice-candidate', to: peer.id, candidate });
  }
  function replay(last) {
    retry = undefined;
    if (peer.closed || ['connected', 'completed', 'closed'].includes(pc.iceConnectionState)) {
      local.clear();
      return;
    }
    for (const c of local.values()) {
      if (matchesIce(pc.localDescription, c)) publish(c);
    }
    if (last) local.clear();
    else retry = setTimeout(() => replay(true), 2200);
  }
  pc.onicecandidate = ({ candidate }) => {
    if (!candidate?.candidate || peer.closed) return;
    const c = candidate.toJSON?.() ?? candidate;
    publish(c);
    // Reenvio curto, apenas durante o estabelecimento. Não reinicia o ICE
    // enquanto a primeira rota ainda pode funcionar.
    if (local.size < 64) local.set(key(c), c);
    if (retry === undefined) retry = setTimeout(() => replay(false), 1100);
  };
  async function receive(c) {
    if (peer.closed || !c?.candidate || typeof c.candidate !== 'string') return;
    const id = key(c);
    if (applied.has(id)) return;
    if (!matchesIce(pc.remoteDescription, c)) {
      if (pending.size >= 64) pending.delete(pending.keys().next().value);
      pending.set(id, c);
      return;
    }
    pending.delete(id);
    try {
      await pc.addIceCandidate(c);
      if (applied.size >= 128) applied.delete(applied.values().next().value);
      applied.add(id);
    } catch {
      // Um candidato recusado não deve bloquear os demais nem seus reenvios.
    }
  }
  return {
    receive,
    async flush() {
      for (const c of [...pending.values()]) {
        if (matchesIce(pc.remoteDescription, c)) await receive(c);
      }
    },
    clear() {
      clearTimeout(retry);
      pc.onicecandidate = null;
      local.clear();
      pending.clear();
      applied.clear();
    },
  };
}

export function enableRelay(peer, iceServers) {
  const { pc } = peer;
  // O tamanho do pool não pode mudar depois de setLocalDescription.
  // Omiti-lo aqui equivale a trocar 2 por 0 no Chromium.
  pc.setConfiguration({ ...pc.getConfiguration(), iceServers });
  // O lado que tem o relay precisa coletar os novos candidatos mesmo
  // quando é o participante que cede diante de ofertas simultâneas.
  pc.restartIce();
  peer.relayEscalated = true;
}

// A mesma RTCPeerConnection conserva transceptores, tracks e canais durante o ICE restart.
// Se a associação DTLS fechar de vez, o próximo hello recria o peer usando as fontes locais.
export function watchConnection(peer, { send, interrupt, resume, expire, relay }) {
  const { pc } = peer;
  let timer;
  let offerTimer;
  let attempts = 0;
  let connected = false;
  let interruptedAt = 0;
  const recovered = () => ['connected', 'completed'].includes(pc.iceConnectionState) &&
    (!pc.connectionState || pc.connectionState === 'connected');

  function clear() {
    clearTimeout(timer);
    clearTimeout(offerTimer);
    timer = undefined;
  }

  function restored() {
    clear();
    connected = true;
    peer.warnedNoRelay = false;
    attempts = 0;
    if (!peer.interrupted) return;
    peer.interrupted = false;
    resume();
  }

  function retry() {
    if (peer.closed) return;
    if (recovered()) return restored();
    const elapsed = Date.now() - interruptedAt;
    if (elapsed >= 30000) {
      expire();
      return;
    }
    const startedRelay = elapsed >= 5500 && !peer.relayEscalated && relay();
    if (pc.signalingState === 'have-local-offer' && pc.localDescription) {
      // O transporte de sinalização pode ter voltado depois do envio original.
      send({ type: 'description', to: peer.id, description: pc.localDescription });
    } else if (!startedRelay && pc.signalingState === 'stable' && !peer.makingOffer) {
      try { pc.restartIce(); } catch {}
    }
    attempts++;
    timer = setTimeout(retry, Math.min(6000, 1500 * 2 ** attempts, 30000 - elapsed));
  }

  function changed() {
    if (peer.closed) return;
    if (recovered()) return restored();
    if (peer.interrupted) return;
    const states = [pc.connectionState, pc.iceConnectionState];
    if (!states.includes('disconnected') && !states.includes('failed')) return;
    peer.interrupted = true;
    interruptedAt = Date.now();
    interrupt(connected);
    clear();
    timer = setTimeout(retry, peer.polite ? 2300 : 850);
  }

  // Uma oferta inicial também pode se perder antes da primeira verificação ICE.
  offerTimer = setTimeout(() => {
    if (!peer.closed && !recovered() && pc.signalingState === 'have-local-offer' && pc.localDescription) {
      send({ type: 'description', to: peer.id, description: pc.localDescription });
    }
  }, 2500);
  timer = setTimeout(() => {
    if (peer.closed || peer.interrupted || recovered()) return;
    peer.interrupted = true;
    interruptedAt = Date.now();
    interrupt(false);
    // Evite duas ofertas de reinício simultâneas nos dois extremos.
    if (peer.polite) timer = setTimeout(retry, 1450);
    else retry();
  }, 8500);
  return { changed, clear };
}
