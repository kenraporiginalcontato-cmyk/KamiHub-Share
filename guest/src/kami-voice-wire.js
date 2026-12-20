// Uma instância por sala. Usa exclusivamente o canal social ordenado.
// Sondas em relógios monotônicos locais. Em nenhum momento sincroniza o SO.
import { sendSocial, validKamiVoicePacket } from './social-wire.js?v=146';

const TOPIC = 'kami-voice';
const CHUNK = 4096;
const HIGH_WATER = 12 * 1024;
const ageLimit = 120000;
const delayBetweenProbes = 1000;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function oggOpus(audio) {
  if (typeof audio !== 'string' || !audio.length || audio.length > CHUNK * 12 ||
      audio.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return false;
  try {
    const head = atob(audio.slice(0, 400));
    return head.startsWith('OggS\x00') && head.charCodeAt(26) > 0 &&
      head.startsWith('OpusHead', 27 + head.charCodeAt(26));
  } catch { return false; }
}

function header(cue, sent, start) {
  const { speechId, text, emotion, durationMs, envelope, kind, pitch, audio } = cue;
  return { op: 'start', speechId, text, emotion, durationMs, envelope, kind, pitch,
    size: audio.length, sent, start };
}

export function createKamiVoiceWire({getClient, isHost, play, stop, now = () => performance.now()}) {
  const client = getClient();
  const room = client?.roomCode;
  const current = p => !!p && p.id != null && !p.closed && !p.interrupted &&
    client?.peers?.get(p.id) === p && p.controlDc?.readyState === 'open';
  const live = () => !destroyed && room && getClient() === client && client.roomCode === room;
  const hosting = () => isHost() && !client.isVisitingForeignRoom &&
    (!client.roomOwnerPeerId || client.roomOwnerPeerId === client.localPeerId);
  const clock = () => Math.floor(now());
  const send = (peer, packet) => !!live() && current(peer) && sendSocial(client, TOPIC, packet, peer.id);
  const replies = new WeakMap();
  const recent = new Set();
  const transfers = new Map();
  let active = null, pending = null, reference = null, probe = null, destroyed = false;

  function remember(id) {
    recent.add(id);
    if (recent.size > 32) recent.delete(recent.values().next().value);
  }

  function cancel(notify) {
    if (pending) clearTimeout(pending.timer);
    for (const tx of transfers.values()) clearTimeout(tx.timer);
    transfers.clear();
    pending = null;
    if (!active) return;
    const old = active;
    active = null;
    if (notify && old.local && live() && hosting() && now() < old.at + old.cue.durationMs) {
      for (const peer of client.peers.values()) send(peer, {op:'stop',speechId:old.cue.speechId});
    }
    stop?.();
  }

  function render(cue, at) {
    // O player lida com offset, saída em mudo e suspensão do AudioContext.
    try { Promise.resolve(play(cue, at)).catch(() => {}); } catch { /* player indisponível */ }
  }

  function sync(peerId) {
    const peer = client?.peers?.get(peerId);
    if (!live() || !current(peer)) return false;
    if (hosting()) return send(peer, {op:'ready'});
    if (peer.id !== client.roomOwnerPeerId) return false;
    const t0 = clock();
    if (probe?.dc === peer.controlDc && t0 - probe.t0 < delayBetweenProbes) return false;
    probe = {dc:peer.controlDc, t0};
    return send(peer, {op:'clock', t0});
  }

  function transmit(peer, line) {
    if (!current(peer) || !line?.local) return;
    const dc = peer.controlDc;
    const sent = clock();
    if (line.sent.has(dc) || sent >= line.at + line.cue.durationMs) return;
    const {audio,speechId} = line.cue;
    const packet = header(line.cue, sent, line.at);
    // Sob pressão não enfileire uma gravação atrás de entradas do jogador.
    // A legenda e o chiptune bastam para manter o ritmo.
    if (audio && (dc.bufferedAmount > HIGH_WATER || line.at - sent <= 25)) {
      packet.size = 0;
      packet.kind = 'retro';
    }
    if (!send(peer, packet)) return;
    line.sent.add(dc);
    if (!packet.size) return;
    const tx = {index:0, timer:null, last:sent};
    transfers.set(dc, tx);
    const pump = () => {
      if (active !== line || !live() || !hosting() || !current(peer) || peer.controlDc !== dc ||
          clock() > line.at - 25) {
        transfers.delete(dc);
        return;
      }
      // O timer no Windows pode acordar só após 15,6 ms. Recuperar no máximo
      // um bloco de atraso, sempre verificando a fila após cada envio.
      const stamp = clock();
      let quota = stamp - tx.last >= 10 ? 2 : 1;
      tx.last = stamp;
      while (quota-- > 0 && !(dc.bufferedAmount > HIGH_WATER)) {
        const index = tx.index;
        const data = audio.slice(index * CHUNK, (index+1) * CHUNK);
        if (!send(peer, {op:'audio',speechId,index,data}) || ++tx.index * CHUNK >= audio.length) {
          transfers.delete(dc);
          return;
        }
      }
      tx.timer = setTimeout(pump, 5);
    };
    pump();
  }

  function speak(cue) {
    if (!live() || !hosting() || !cue || typeof cue.audio !== 'string' || recent.has(cue.speechId)) return false;
    const sent = clock();
    const at = sent + (cue.audio ? 165 + Math.ceil(cue.audio.length/CHUNK)*5 : 90);
    const packet = header(cue, sent, at);
    if (!validKamiVoicePacket(packet) || (packet.size && !oggOpus(cue.audio))) return false;
    cancel(true);
    remember(cue.speechId);
    active = {local:true,cue:{...cue},at,sent:new WeakSet()};
    for (const peer of client.peers.values()) transmit(peer, active);
    render(active.cue, at);
    return true;
  }

  function presentationTime(peer, p) {
    const local = now();
    const rtt = Math.max(0, Number(peer.stats?.rttMs) || 0);
    // t1 é o relógio do host no instante da resposta, a meio caminho do RTT.
    if (reference?.dc === peer.controlDc && local - reference.stamp < ageLimit) {
      const at = p.start + reference.offset;
      if (at - local <= 330) return at;
    }
    // O primeiro pacote pode chegar antes da primeira amostra de relógio.
    sync(peer.id);
    return local + (p.start - p.sent) - clamp(rtt/2, 0, 180);
  }

  function refresh() {
    if (!live()) { cancel(false); reference = probe = null; return; }
    if (!active) return;
    if (active.local ? !hosting() : hosting() || !current(active.peer) ||
        client.roomOwnerPeerId !== active.peer.id || active.peer.controlDc !== active.dc) {
      cancel(false);
      reference = probe = null;
    } else if (now() >= active.at + active.cue.durationMs) cancel(false);
  }

  function deliver(line) {
    if (pending !== line) return;
    clearTimeout(line.timer);
    pending = null;
    refresh();
    if (active !== line || now() >= line.at + line.cue.durationMs) return;
    const audio = line.parts.join('');
    if (line.size) {
      if (audio.length === line.size && oggOpus(audio)) line.cue.audio = audio;
      else line.cue.kind = 'retro';
    }
    line.parts.length = 0;
    render(line.cue, line.at);
  }

  function receive(peer, p) {
    if (!live() || !current(peer) || !validKamiVoicePacket(p)) return false;
    const dc = peer.controlDc;
    if (hosting()) {
      // Nenhum convidado pode emitir ou interromper falas de terceiros.
      if (p.op !== 'clock') return false;
      const stamp = clock();
      if (stamp - (replies.get(dc) ?? -Infinity) < 400) return false;
      replies.set(dc, stamp);
      if (!send(peer, {op:'time', t0:p.t0, t1:stamp})) return false;
      transmit(peer, active);
      return true;
    }
    if (!client.roomOwnerPeerId || peer.id !== client.roomOwnerPeerId) return false;
    if (p.op === 'ready') return sync(peer.id);
    if (p.op === 'time') {
      const stamp = clock(), rtt = stamp - p.t0;
      if (probe?.dc !== dc || probe.t0 !== p.t0 || probe.answered || rtt < 0 || rtt > 1000) return false;
      probe.answered = true;
      reference = {dc,stamp,offset:stamp - rtt/2 - p.t1};
      return true;
    }
    if (p.op === 'start') {
      if (recent.has(p.speechId)) return false;
      const at = presentationTime(peer,p);
      if (at + p.durationMs <= now()) return false;
      cancel(false);
      const {speechId,text,emotion,durationMs,envelope,kind,pitch,size} = p;
      const cue = {speechId,text,emotion,durationMs,envelope,kind,pitch,audio:''};
      remember(speechId);
      const line = {local:false,peer,dc,cue,at,size,parts:[],timer:null};
      active = pending = line;
      if (size) line.timer = setTimeout(() => deliver(line), Math.max(0, at-now()-22));
      else deliver(line);
      return true;
    }
    if (!active || active.dc !== dc || active.peer !== peer || active.cue.speechId !== p.speechId) return false;
    if (p.op === 'stop') { cancel(false); return true; }
    if (p.op !== 'audio' || !pending || p.index !== pending.parts.length) return false;
    const remaining = pending.size - p.index * CHUNK;
    if (p.data.length !== Math.min(remaining,CHUNK) || (remaining > CHUNK && p.data.includes('='))) return false;
    pending.parts.push(p.data);
    if (remaining <= CHUNK) deliver(pending);
    return true;
  }

  return {
    speak,receive,sync,refresh,stop:()=>cancel(true),
    destroy() {
      cancel(true);
      destroyed = true;
      reference = probe = null;
      recent.clear();
    }
  };
}
