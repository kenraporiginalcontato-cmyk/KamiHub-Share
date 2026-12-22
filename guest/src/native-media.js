import { isNeutralGamepadState, NEUTRAL_GAMEPAD_STATE, sanitizeGamepadState, statesEqual } from './pad-mapping.js?v=192';

// Os canais desta conexão terminam no daemon. A ACL recebida da sala só habilita
// a interface. O epoch aceito no fio vem exclusivamente do control nativo.
const positive = n => Number.isSafeInteger(n) && n > 0;
const open = dc => dc?.readyState === 'open';

export function usesNativeHid(peer) {
  return peer?.nativeHid === true;
}

function resetNativeInput(peer) {
  clearTimeout(peer.padTx?.retry);
  peer.padTx = peer.pendingNativePad = null;
  peer.padActive = false;
  peer.heldInputs?.clear();
}

export function setNativeHidMode(peer, message) {
  // Um fim de stream ou uma reconexão nunca habilita o envio legado por si só.
  if (message.active !== true) {
    if (usesNativeHid(peer)) resetNativeInput(peer);
    return;
  }
  const direct = message.native === true && message.nativeHid === true;
  if (direct !== usesNativeHid(peer)) resetNativeInput(peer);
  peer.nativeHid = direct;
}

// Reaproveita getStats da sessão. Alguns decoders só pedem PLI depois
// de vários segundos sem conseguir reconstruir um quadro de referência.
export function checkNativeDecode(rx, report, now) {
  if (!rx || !open(rx.control) || rx.suspended) return;
  for (const row of report.values()) {
    if (row.type !== 'inbound-rtp' || row.kind !== 'video' || !Number.isFinite(row.framesDecoded)) continue;
    const prev = rx.decode;
    rx.decode = { ssrc: row.ssrc, frames: row.framesDecoded, bytes: row.bytesReceived,
      nack: row.nackCount, lost: row.packetsLost, time: now };
    if (!prev || row.ssrc !== prev.ssrc || now-prev.time < 450 || now-prev.time > 2500 ||
        row.bytesReceived <= prev.bytes || row.framesDecoded < prev.frames ||
        row.framesDecoded - prev.frames > 2 ||
        !(row.nackCount > prev.nack || row.packetsLost > prev.lost) ||
        now - (rx.lastRefresh ?? -Infinity) < 900 || rx.control.bufferedAmount > 4096) return;
    if (write(rx.control, '{"type":"video-refresh"}')) rx.lastRefresh = now;
    return;
  }
}

// O relatório geral é de 1 Hz. Só consultar contadores extras se a fonte
// entregue pelo receptor realmente parar. Nenhum timer por quadro ou fila
// de relatórios. Comandos não transitam por aqui.
export function checkVideoStall(rx, row, now) {
  const prev = rx.stall;
  rx.stall = null;
  if (!row || row.type !== 'inbound-rtp' || row.kind !== 'video' ||
      !Number.isFinite(row.framesDecoded) || !Number.isFinite(row.bytesReceived) ||
      !open(rx.control) || rx.suspended) return false;
  rx.stall = { ssrc:row.ssrc, frames:row.framesDecoded, bytes:row.bytesReceived,
    nack:row.nackCount, lost:row.packetsLost, time:now };
  if (!prev || prev.ssrc !== row.ssrc || now-prev.time < 42 || now-prev.time > 250 ||
      prev.frames !== row.framesDecoded || row.bytesReceived <= prev.bytes ||
      !(row.nackCount > prev.nack || row.packetsLost > prev.lost) ||
      now - (rx.lastRefresh ?? -Infinity) < 680 || rx.control.bufferedAmount > 4096) return false;
  if (!write(rx.control, '{"type":"video-refresh"}')) return false;
  rx.lastRefresh = now;
  return true;
}

function watchDecoder(mesh, peer, rx, receiver, current) {
  if (!receiver?.getSynchronizationSources || !receiver.getStats) return;
  const active = () => current() && !peer.interrupted && !peer.curtain && !peer.streamStopped && !rx.suspended &&
    !globalThis.document?.hidden && open(rx.control) && rx.pc.connectionState === 'connected';
  let latest, repeats = 0;
  const tick = async () => {
    if (!current()) return;
    let wait = 46;
    try {
      if (!active()) {
        latest = rx.stall = null;
        repeats = 0;
        wait = 300;
        return;
      }
      const source = receiver.getSynchronizationSources()[0];
      if (!source || source.timestamp !== latest) {
        latest = source?.timestamp;
        rx.stall = null;
        repeats = 0;
        return;
      }
      // O quadro entregue não avançou. Confirmar pela mesma SSRC que
      // chegaram pacotes e o decoder não avançou apesar das retransmissões.
      repeats++;
      if (repeats > 6) wait = 180;
      const stats = await receiver.getStats();
      if (!active() || receiver.getSynchronizationSources()[0]?.timestamp !== latest) return;
      for (const row of stats.values()) {
        if (row.type === 'inbound-rtp' && row.kind === 'video' && row.ssrc === source.source) {
          checkVideoStall(rx, row, mesh._now());
          break;
        }
      }
    } catch {
      // Navegador sem implementação funcional. O relatório normal continua ativo.
      wait = 1000;
    } finally {
      if (current()) rx.watch = setTimeout(tick, wait);
    }
  };
  rx.watch = setTimeout(tick, 100);
}

export function nativeHidReady(peer) {
  const rx = peer?.nativeRx;
  return usesNativeHid(peer) && peer.nativeStream === true && !peer.closed && !peer.interrupted &&
    !peer.streamStopped && open(peer.controlDc) && rx?.enabled === true && positive(rx.epoch) &&
    open(rx.hid) && open(rx.control) && !rx.suspended && !['failed','closed','disconnected'].includes(rx.pc.connectionState);
}

function write(dc, data) {
  if (!open(dc)) return false;
  try { dc.send(data); return true; } catch { return false; }
}

function padPacket(rx, state, seq, unplugged) {
  const pad_epoch = rx.epoch;
  if (!rx.binary || pad_epoch > 65535 || seq > 0xffffffff) {
    return JSON.stringify({ op: 'input', event: { Gamepad: state }, virtualPadSeq: seq, pad_epoch, unplugged });
  }
  const view = new DataView(new ArrayBuffer(20));
  view.setUint8(0, 0x4b);
  view.setUint8(1, unplugged ? 0x81 : 1);
  view.setUint16(2, pad_epoch, true);
  view.setUint32(4, seq, true);
  view.setUint16(8, state.buttons, true);
  view.setUint8(10, state.lt);
  view.setUint8(11, state.rt);
  view.setInt16(12, state.lx, true);
  view.setInt16(14, state.ly, true);
  view.setInt16(16, state.rx, true);
  view.setInt16(18, state.ry, true);
  return view.buffer;
}

function padGrantKey(peer) {
  const acl = peer.padGrant || peer.inputGrant;
  const slot = acl?.slot ?? acl?.gamepad_slot ?? acl?.copilot_slot;
  if (!Number.isInteger(slot) || slot < 1 || slot > 4) return null;
  return [slot, acl.epoch, acl.role, acl.kind, acl.copilot_slot, acl.copilot_mode, acl.gamepad_kind].join('/');
}

export function sendNativePad(peer, raw, { unplugged = false } = {}) {
  if (!usesNativeHid(peer) || !peer.nativeStream || peer.closed || peer.interrupted ||
      peer.streamStopped || !open(peer.controlDc)) return false;
  const rx = peer.nativeRx;
  const state = unplugged ? NEUTRAL_GAMEPAD_STATE : sanitizeGamepadState(raw);
  const neutral = isNeutralGamepadState(state);
  if (!neutral && (peer.curtain || peer.remoteProfile === 'cinema' || !padGrantKey(peer))) return false;
  if (!nativeHidReady(peer)) {
    // Uma única foto durante a negociação. Soltar antes da autorização a cancela.
    if (rx && rx.enabled !== false && !rx.suspended && !rx.wasReady) {
      peer.pendingNativePad = neutral ? null : { state, grant: padGrantKey(peer) };
    }
    return false;
  }
  peer.pendingNativePad = null;
  const old = peer.padTx;
  const previous = old?.channel === rx.hid && old.epoch === rx.epoch ? old.state : null;
  if (previous && old.unplugged === unplugged && statesEqual(previous, state)) return true;
  const seq = (peer.virtualPadTxSeq || 0) + 1;
  if (!positive(seq)) return false;
  peer.virtualPadTxSeq = seq;
  clearTimeout(old?.retry);
  const next = { state, epoch: rx.epoch, unplugged, channel: rx.hid };
  const packet = padPacket(rx, state, seq, unplugged);
  const sent = write(rx.hid, packet);
  const reliable = neutral || Boolean(previous?.buttons & ~state.buttons);
  const confirmed = reliable && write(rx.control, JSON.stringify({
    type: 'virtual-pad-state', seq, state, pad_epoch: rx.epoch, unplugged,
  }));
  if (!sent && !confirmed) return false;
  peer.padTx = next;
  if (!reliable) {
    // O último estado recebe uma repetição no próprio HID, sem avançar a sequência.
    const press = state.buttons & ~(previous?.buttons || 0);
    next.retry = setTimeout(() => {
      if (peer.padTx === next && peer.nativeRx === rx && rx.epoch === next.epoch &&
          nativeHidReady(peer) && !peer.curtain && peer.remoteProfile !== 'cinema' && padGrantKey(peer)) {
        write(rx.hid, packet);
      }
    }, press ? 8 : 40);
  }
  return true;
}

export function sendNativeInput(peer, event, inputSeq, releasing = false) {
  if (!nativeHidReady(peer) || !event || Object.keys(event).length !== 1) return false;
  if (event.Gamepad) return sendNativePad(peer, event.Gamepad);
  const grant = peer.inputGrant;
  const key = event.KeyScan || event.MouseButton;
  const release = key?.pressed === false;
  if (releasing && !release) return false;
  if (!release && (peer.curtain || peer.remoteProfile === 'cinema')) return false;
  if (event.MiniDeckTrigger) {
    if (!grant?.mini_deck) return false;
    inputSeq ??= peer.inputTxSeq = (peer.inputTxSeq || 0) + 1;
  } else if (event.KeyScan) {
    if (!grant?.keyboard) return false;
  } else if (event.MouseButton || event.MouseMoveAbs || event.MouseMoveRel || event.MouseWheel) {
    if (!grant?.mouse) return false;
  } else return false;
  if ((key || event.MiniDeckTrigger) && !positive(inputSeq)) return false;
  const { hid, control, epoch: pad_epoch } = peer.nativeRx;
  const sent = write(hid, JSON.stringify({ op: 'input', event, inputSeq, pad_epoch }));
  const confirmed = release && write(control, JSON.stringify({ type: 'input-release', inputSeq, event, pad_epoch }));
  return sent || confirmed;
}

// Uma oscilação ICE não encerra a sessão. Solturas usam a mesma sequência
// dos comandos normais. Nunca reenvie o último estado pressionado na volta.
function suspendInput(peer, rx) {
  rx.suspended = true;
  if (rx.enabled && positive(rx.epoch)) {
    const state = NEUTRAL_GAMEPAD_STATE;
    const seq = (peer.virtualPadTxSeq || 0) + 1;
    if (positive(seq) && peer.padTx?.epoch === rx.epoch) {
      peer.virtualPadTxSeq = seq;
      write(rx.hid, padPacket(rx, state, seq, false));
      write(rx.control, JSON.stringify({
        type: 'virtual-pad-state', seq, state, pad_epoch: rx.epoch, unplugged: false,
      }));
    }
    for (const held of peer.heldInputs?.values() || []) {
      const key = held.KeyScan ? 'KeyScan' : 'MouseButton';
      const event = { [key]: { ...held[key], pressed: false } };
      const inputSeq = peer.inputTxSeq = (peer.inputTxSeq || 0) + 1;
      write(rx.hid, JSON.stringify({ op:'input', event, inputSeq, pad_epoch:rx.epoch }));
      write(rx.control, JSON.stringify({ type:'input-release', event, inputSeq, pad_epoch:rx.epoch }));
    }
  }
  resetNativeInput(peer);
}

function refreshNativeInput(mesh, peer) {
  mesh._refreshPadGrant?.();
  const rx = peer.nativeRx;
  if (!nativeHidReady(peer) || rx.wasReady) return;
  rx.wasReady = true;
  const pending = peer.pendingNativePad;
  peer.pendingNativePad = null;
  if (pending && pending.grant === padGrantKey(peer)) sendNativePad(peer, pending.state);
}

function receiveNativeControl(mesh, peer, data) {
  if (typeof data !== 'string' || data.length > 4096) return;
  let msg;
  try { msg = JSON.parse(data); } catch { return; }
  if (msg?.type === 'native-stats') {
    mesh.callbacks.onNativeStats?.(peer.id, msg);
  } else if (msg?.type === 'deck-result' && msg.ok === false && mesh._activeInputHost?.() === peer.id &&
      typeof msg.reason === 'string' && msg.reason.length <= 256) {
    mesh.callbacks.onDeckRejected?.(msg.reason);
  } else if (msg?.type === 'native-hid' && usesNativeHid(peer)) {
    const rx = peer.nativeRx;
    if (!positive(msg.pad_epoch) || typeof msg.enabled !== 'boolean' || msg.pad_epoch <= (rx.epoch || 0)) return;
    if (rx.epoch || !msg.enabled) resetNativeInput(peer);
    rx.epoch = msg.pad_epoch;
    rx.enabled = msg.enabled;
    rx.binary = msg.binary === true;
    refreshNativeInput(mesh, peer);
  }
}
const validIce = s => typeof s === 'string' && s.length <= 1024 && /^candidate:[^\r\n\0]+$/.test(s);
// Ao negociar com o Desktop, basta uma rota ilegível para perder todas as
// rotas do convidado. Filtrar na ponte, inclusive para APKs e hosts antigos.
// O navegador continua usando a descrição local original, sem alterar o codec.
function numericAddress(value) {
  if (!value || !/^[0-9a-f:.]+$/i.test(value)) return false;
  if (!value.includes(':')) return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) &&
    value.split('.').every(part => +part <= 255 && String(+part) === part);
  try { return new URL('http://[' + value + ']/').hostname.startsWith('['); }
  catch { return false; }
}

export function nativeRoute(line) {
  if (!validIce(line)) return null;
  const fields = line.trim().split(/\s+/);
  const [foundation, component, proto, priority, address, port, typ, kind] = fields;
  if (foundation.length <= 10 || component !== '1' || proto?.toLowerCase() !== 'udp' ||
      !/^\d{1,10}$/.test(priority) || +priority > 0xffffffff || !numericAddress(address) ||
      !/^\d{1,5}$/.test(port) || !+port || +port > 65535 || typ !== 'typ' ||
      !['host','srflx','prflx','relay'].includes(kind)) return null;
  // raddr/rport são metadados. Um endereço mascarado não invalida a rota pública.
  const parts = fields.slice(0, 8);
  for (let i = 8; i + 1 < fields.length; i += 2) {
    const [key, value] = [fields[i], fields[i+1]];
    if (key === 'raddr' && !numericAddress(value)) continue;
    if (key === 'rport' && (!/^\d{1,5}$/.test(value) || +value > 65535)) continue;
    if (key !== 'tcptype') parts.push(key, value);
  }
  return parts.join(' ');
}

export function nativeAnswer(sdp) {
  return sdp.replace(/^a=(candidate:[^\r\n]*)(\r?\n|$)/gm, (_, line, eol) => {
    const route = nativeRoute(line);
    return route ? 'a=' + route + eol : '';
  });
}

const validSdp = s => typeof s === 'string' && s.length <= 60000 &&
  s.startsWith('v=0') && /^m=video /m.test(s) && /^m=audio /m.test(s) &&
  !s.includes('\0') && new TextEncoder().encode(JSON.stringify(s)).length <= 64000;
const live = (mesh, peer) => !peer.closed && mesh.peers.get(peer.id) === peer &&
  peer.controlDc?.readyState === 'open';

export function closeNativeReceiver(mesh, peer) {
  const rx = peer.nativeRx;
  if (!rx) return;
  peer.nativeRx = null;
  clearTimeout(rx.watch);
  clearTimeout(rx.timer);
  rx.pc.ontrack = rx.pc.onicecandidate = rx.pc.onconnectionstatechange = rx.pc.ondatachannel = null;
  for (const dc of [rx.control, rx.hid]) {
    if (dc) dc.onclose = dc.onopen = dc.onmessage = null;
  }
  if (usesNativeHid(peer)) {
    resetNativeInput(peer);
    mesh._refreshPadGrant?.();
  }
  mesh.callbacks.onNativeStats?.(peer.id, null);
  for (const { track, receiver, streams } of rx.tracks) {
    track.stop();
    if (track.kind === 'video') {
      peer.remoteVideoStreamIds.delete(streams?.[0]?.id);
      if (peer.remoteVideoTrack === track) {
        peer.remoteVideoTrack = peer.remoteVideoStream = null;
        mesh._removeRemoteVideoStream(peer.id, track);
      }
    } else {
      peer.receiverIsStreamAudio?.delete(receiver);
      const entry = peer.audioByTrackId.get(track.id);
      if (entry?.isStreamAudio) {
        peer.audioByTrackId.delete(track.id);
        if (mesh.audioChannels.get(entry.key) === entry.ch) mesh.audioChannels.delete(entry.key);
        entry.ch.destroy();
      }
    }
  }
  rx.pc.close();
}

async function acceptOffer(mesh, peer, msg, tuneOpus) {
  const { id } = msg;
  const send = (op, body = {}) => mesh.sendControlToPeer(peer.id, { type: 'native-rtc', op, id, ...body });
  closeNativeReceiver(mesh, peer);
  if (msg.nativeHid === true) setNativeHidMode(peer, { active: true, native: true, nativeHid: true });
  let rx;
  const current = () => peer.nativeRx === rx && live(mesh, peer);
  const retry = () => {
    if (!current()) return;
    closeNativeReceiver(mesh, peer);
    send('retry');
  };
  try {
    const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle', iceServers: mesh._buildIceServers(Boolean(peer.relayEscalated)) });
    rx = peer.nativeRx = { id, pc, tracks: [], local: [], remote: [], count: 0, answered: false };
    // Apenas os dois canais criados pelo daemon para esta conexão. O canal
    // social anterior não é um caminho de contingência para estes comandos.
    pc.ondatachannel = ({ channel }) => {
      const label = channel.label;
      if (!current() || !['hid', 'control'].includes(label) || rx[label] ||
          (label === 'hid' && (!usesNativeHid(peer) || channel.ordered !== false || channel.maxRetransmits !== 0)) ||
          (label === 'control' && channel.ordered === false)) return channel.close();
      rx[label] = channel;
      if (label === 'control') {
        channel.onmessage = ({ data }) => {
          if (current()) receiveNativeControl(mesh, peer, data);
        };
      }
      channel.onclose = retry;
      channel.onopen = () => { if (current()) refreshNativeInput(mesh, peer); };
      if (open(channel)) refreshNativeInput(mesh, peer);
    };
    if (usesNativeHid(peer)) mesh._refreshPadGrant?.();
    pc.onicecandidate = ({ candidate }) => {
      if (!current()) return;
      const route = nativeRoute(candidate?.candidate);
      if (!route) return;
      if (rx.answered) send('ice', { candidate: route });
      else if (rx.local.length < 64) rx.local.push(route);
    };
    pc.ontrack = ev => {
      if (!current() || rx.tracks.some(t => t.track.kind === ev.track.kind) ||
          peer.audioByTrackId.has(ev.track.id)) {
        ev.track.stop();
        return;
      }
      rx.tracks.push(ev);
      // Mesmo sem msid, ou se o áudio chegar primeiro, nunca o trate como voz.
      mesh._handleRemoteTrack(peer, ev, true);
      if (ev.track.kind === 'video') watchDecoder(mesh, peer, rx, ev.receiver, current);
    };
    pc.onconnectionstatechange = () => {
      if (!current()) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') return retry();
      if (pc.connectionState === 'connected') {
        clearTimeout(rx.timer);
        rx.timer = null;
        if (rx.suspended) {
          rx.suspended = false;
          refreshNativeInput(mesh, peer);
        }
      } else if (pc.connectionState === 'disconnected' && !rx.timer) {
        const direct = usesNativeHid(peer);
        if (direct) {
          suspendInput(peer, rx);
          mesh._refreshPadGrant?.();
        }
        rx.timer = setTimeout(retry, direct ? 1800 : 5500);
      }
    };
    await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
    if (!current()) return;
    for (const candidate of rx.remote.splice(0)) pc.addIceCandidate(candidate).catch(() => {});
    const answer = await pc.createAnswer();
    if (!current()) return;
    const tuned = tuneOpus(answer.sdp);
    try {
      await pc.setLocalDescription({ type: 'answer', sdp: tuned });
    } catch (error) {
      // Algumas versões do WebView recusam ajustes nas opções do Opus.
      if (!current() || tuned === answer.sdp || pc.signalingState !== 'have-remote-offer') throw error;
      await pc.setLocalDescription(answer);
    }
    if (!current()) return;
    if (!send('answer', { sdp: nativeAnswer(pc.localDescription.sdp) })) return retry();
    rx.answered = true;
    for (const candidate of rx.local.splice(0)) send('ice', { candidate });
  } catch {
    if (!rx) send('retry');
    else retry();
  }
}

export function receiveNativeMedia(mesh, peer, msg, tuneOpus) {
  if (!live(mesh, peer) || typeof msg.id !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(msg.id)) return;
  if (msg.op === 'offer') {
    if (!peer.nativeStream || !validSdp(msg.sdp) || peer.nativeRx?.id === msg.id) return;
    const now = Date.now();
    if (now - (peer.nativeOfferAt || 0) < 250) {
      return mesh.sendControlToPeer(peer.id, { type: 'native-rtc', op: 'retry', id: msg.id });
    }
    peer.nativeOfferAt = now;
    return acceptOffer(mesh, peer, msg, tuneOpus);
  }
  const rx = peer.nativeRx;
  if (rx && rx.id === msg.id) {
    if (msg.op === 'end') closeNativeReceiver(mesh, peer);
    if (msg.op === 'ice' && validIce(msg.candidate) && ++rx.count <= 64) {
      const ice = { candidate: msg.candidate, sdpMLineIndex: 0 };
      if (rx.pc.remoteDescription) rx.pc.addIceCandidate(ice).catch(() => {});
      else rx.remote.push(ice);
    }
    return;
  }
  if (msg.op === 'answer' && validSdp(msg.sdp)) {
    mesh.nativeRtc?.reply(peer, { ...msg, sdp: nativeAnswer(msg.sdp) });
  } else if (msg.op === 'ice') {
    const candidate = nativeRoute(msg.candidate);
    if (candidate) mesh.nativeRtc?.reply(peer, { ...msg, candidate });
  } else if (msg.op === 'retry') mesh.nativeRtc?.reply(peer, msg);
}
