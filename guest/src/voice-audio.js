// A faixa de voz e a faixa de áudio da tela têm emissores independentes.
// O próprio track fecha imediatamente, mesmo se replaceTrack for lento ou falhar.
export async function syncVoiceSender(peer, stream, muted) {
  if (!peer?.pc || peer.closed) return;
  const next = muted ? null : stream?.getAudioTracks().find(t => t.readyState !== 'ended') ?? null;
  const sender = peer.voiceSender;
  if (!sender) {
    if (next) peer.voiceSender = peer.pc.addTrack(next, stream);
    return;
  }
  if (sender.track && sender.track !== next) sender.track.enabled = false;
  // Uma segunda troca pode chegar antes que sender.track reflita a primeira.
  // O WebRTC serializa as chamadas de replaceTrack na mesma conexão.
  if (!peer.voiceSwap && sender.track === next) return;
  const swap = sender.replaceTrack(next);
  peer.voiceSwap = swap;
  try {
    await swap;
  } finally {
    if (peer.voiceSwap === swap) peer.voiceSwap = null;
  }
}

// O aviso de mudo na origem também fecha a reprodução do áudio já em trânsito.
// Nunca sobrescreve a escolha de quem está ouvindo.
export function applyVoicePlayback(client, peerId) {
  const channel = client.audioChannels.get(peerId + ':voice');
  if (!channel) return;
  const prefs = client.peerVoicePrefs.get(peerId);
  const muted = client.voicesMuted || prefs?.muted || client.peers.get(peerId)?.remoteMicMuted;
  const volume = (client.voiceVolumePct ?? 100) * (prefs?.volumePct ?? 100) / 100;
  channel.setVolume(volume);
  channel.setMuted(Boolean(muted));
  channel.setDeafened(client.voiceState?.deafened ?? client.deafened);
}

export function receiveMicMute(client, peer, msg) {
  if (peer.closed || client.peers.get(peer.id) !== peer || typeof msg.muted !== 'boolean') return;
  peer.remoteMicMuted = msg.muted;
  applyVoicePlayback(client, peer.id);
  if (msg.muted && peer.speaking) {
    peer.voiceActive = peer.speaking = false;
    client.callbacks.onPeerSpeakingChanged?.(peer.id, false);
  }
}
