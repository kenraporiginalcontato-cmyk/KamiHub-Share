// Uma troca de rede pode coincidir com onResume. Cada transporte tem seu
// próprio limite para que uma falha nova não espere pelo resto da sala.
const lastAttempt = new WeakMap();
const RETRY_MS = 2000;

function due(transport, now) {
  if (now - (lastAttempt.get(transport) ?? -Infinity) < RETRY_MS) return false;
  lastAttempt.set(transport, now);
  return true;
}

function interrupted(pc) {
  return pc && pc.connectionState !== 'closed' && pc.signalingState !== 'closed' &&
    pc.iceConnectionState !== 'closed' && [pc.connectionState, pc.iceConnectionState]
      .some(state => state === 'disconnected' || state === 'failed');
}

function isLivePc(pc) {
  return Boolean(
    pc &&
    pc.connectionState !== 'closed' &&
    pc.signalingState !== 'closed' &&
    pc.iceConnectionState !== 'closed' &&
    [pc.connectionState, pc.iceConnectionState].some(
      state => state === 'connected' || state === 'connecting' || state === 'completed' || state === 'checking',
    ),
  );
}

export function recoverAndroidRoom(client, reason) {
  const handover = reason === 'handover';
  if ((!handover && reason !== 'resume' && reason !== 'network') || !client?._joined ||
      !client.rendezvous || client.roomGate?.status === 'declined') return;

  const now = typeof client._now === 'function' ? client._now() : Date.now();
  if (handover) {
    // Em troca real Wi-Fi ↔ 4G/5G, revalida MQTT e sessão KH02 imediatamente
    // sem esperar o timeout de desconexão da interface anterior.
    lastAttempt.set(client.rendezvous, now);
    client.rendezvous.recoverAndroid?.();
    lastAttempt.set(client, now);
    client._sendHello?.();
  } else {
    if (due(client.rendezvous, now)) client.rendezvous.recoverAndroid?.();

    // O hello mantém o peer e a sessão da campainha. A KamiBox recupera a
    // vaga pelo desafio do host no sync normal do canal de controle.
    const host = client.peers.get(client.roomOwnerPeerId);
    if ((!host || interrupted(host.pc)) && due(client, now)) client._sendHello?.();
  }

  for (const peer of client.peers.values()) {
    const { pc, nativeRx } = peer;
    if (peer.closed || !pc) continue;
    const pcInterrupted = interrupted(pc);
    const proactivePc = handover && !pcInterrupted && isLivePc(pc);

    if (pcInterrupted || proactivePc) {
      if (pcInterrupted) peer.recovery?.changed?.();
      if (!peer.makingOffer && !peer.isSettingRemoteAnswerPending) {
        if (pc.signalingState === 'stable' && due(pc, now)) {
          // O negotiationneeded do cliente já serializa as ofertas KH02.
          try { pc.restartIce?.(); } catch { /* A recuperação normal continua. */ }
        } else if (pc.signalingState === 'have-local-offer' && pc.localDescription && due(pc, now)) {
          client._publishSignal?.({ type: 'description', to: peer.id, description: pc.localDescription });
        }
      }
      if (pcInterrupted) continue;
    }

    // Só o daemon pode oferecer a conexão de vídeo nativo. O canal social
    // que transporta o pedido precisa estar operacional.
    if (peer.interrupted) peer.recovery?.changed?.();
    const nativeReady = !peer.interrupted &&
      peer.controlDc?.readyState === 'open' &&
      peer.nativeStream && !peer.streamStopped && !peer.curtain &&
      nativeRx?.answered && nativeRx.pc &&
      nativeRx.pc.connectionState !== 'closed' &&
      nativeRx.pc.signalingState !== 'closed';
    if (!nativeReady) continue;

    const shouldRetryNative = handover
      ? (interrupted(nativeRx.pc) || isLivePc(nativeRx.pc))
      : (pc.connectionState === 'connected' && interrupted(nativeRx.pc));
    if (shouldRetryNative && due(nativeRx.pc, now)) {
      client.sendControlToPeer?.(peer.id, { type: 'native-rtc', op: 'retry', id: nativeRx.id });
    }
  }
}
