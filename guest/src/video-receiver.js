// Sugestões ao navegador, não medições. O jogo precisa de vídeo imediato,
// o áudio da transmissão e a voz mantêm uma margem contra picotes.
const originalDelay = new WeakMap();

export function localRenderDelay(meta) {
  const local = meta.expectedDisplayTime - meta.receiveTime;
  if (meta.receiveTime > 0 && Number.isFinite(local) && local >= 0 && local <= 10000) return local;
  return null;
}

function videoDelay({ route, jitterMs } = {}) {
  const known = Number.isFinite(jitterMs) && jitterMs >= 0;
  if (!known) return 16;
  // LAN e P2P estáveis usam margens curtas. Só o jitter medido amplia a fila.
  const floor = route === 'lan' ? 6 : route === 'p2p' ? 10 : route === 'relay' ? 18 : 16;
  return Math.min(28, Math.max(floor, Math.ceil(jitterMs * 1.5)));
}

export function setReceiverDelay(receiver, enabled, streamAudio = false, stats) {
  const kind = receiver?.track?.kind;
  if (kind !== 'video' && kind !== 'audio') return;
  const previous = originalDelay.get(receiver);
  if (!enabled || receiver.track.readyState === 'ended') {
    if (previous) {
      try { receiver[previous.key] = previous.value; } catch {}
      originalDelay.delete(receiver);
    }
    return;
  }
  const ms = kind === 'video' ? videoDelay(stats) : streamAudio ? 20 : 80;
  // jitterBufferTarget usa ms. O hint legado de Chromium usa segundos.
  for (const key of ['jitterBufferTarget', 'playoutDelayHint']) {
    if (!(key in receiver)) continue;
    try {
      const value = receiver[key];
      const target = key === 'jitterBufferTarget' ? ms : ms / 1000;
      if (previous && previous.key === key && value === target) return;
      receiver[key] = target;
      if (!previous) originalDelay.set(receiver, { key, value });
      return;
    } catch { /* Alguns motores expõem apenas o getter. */ }
  }
}

function activePair(report, video) {
  let selected = report.get(video?.transportId)?.selectedCandidatePairId;
  let nominated;
  for (const row of report.values()) {
    if (row.type === 'transport' && !selected) selected = row.selectedCandidatePairId;
    if (row.type === 'candidate-pair' && row.state === 'succeeded' && (row.selected || row.nominated)) {
      if (!nominated || row.selected) nominated = row;
    }
  }
  return selected ? report.get(selected) : nominated;
}

function readRoute(report, video) {
  const pair = activePair(report, video);
  const local = report.get(pair?.localCandidateId)?.candidateType;
  const remote = report.get(pair?.remoteCandidateId)?.candidateType;
  let route = 'connecting';
  if (local === 'relay' || remote === 'relay') route = 'relay';
  else if (local === 'host' && remote === 'host') route = 'lan';
  else if (local && remote) route = 'p2p';
  return { route, rttMs: secondsToMs(pair?.currentRoundTripTime) };
}

function secondsToMs(value) {
  return Number.isFinite(value) && value >= 0 ? value * 1000 : null;
}

function delta(row, prev, key) {
  if (!Number.isFinite(row?.[key]) || !Number.isFinite(prev?.[key])) return null;
  return row[key] >= prev[key] ? row[key] - prev[key] : null;
}

function meanMs(duration, count) {
  return duration != null && count > 0 ? duration * 1000 / count : null;
}

function percent(part, total) {
  return part != null && total > 0 ? Math.min(100, 100 * part / total) : null;
}

// Um relatório pode conter o SSRC anterior após renegociar. O trackIdentifier
// da faixa no palco prevalece sobre a contagem de bytes das demais faixas.
function inboundVideo(report, previous, track) {
  const current = new Map();
  let best;
  if (!track || track.readyState === 'ended') return { current };
  for (const row of report.values()) {
    if (row.type !== 'inbound-rtp' || (row.kind || row.mediaType) !== 'video' || row.active === false) continue;
    const trackId = row.trackIdentifier || report.get(row.trackId)?.trackIdentifier;
    if (trackId && track.id && trackId !== track.id) continue;
    const codec = report.get(row.codecId)?.mimeType || '';
    if (/^video\/(rtx|red|ulpfec|flexfec)/i.test(codec)) continue;
    current.set(row.id, row);
    let prev = previous.get(row.id);
    if (prev && (prev.ssrc !== row.ssrc || prev.codecId !== row.codecId ||
        !(row.timestamp > prev.timestamp) || row.bytesReceived < prev.bytesReceived ||
        row.packetsReceived < prev.packetsReceived || row.framesDecoded < prev.framesDecoded)) {
      prev = null;
    }
    const bytes = delta(row, prev, 'bytesReceived');
    const elapsed = prev ? row.timestamp - prev.timestamp : 0;
    const bps = elapsed > 0 && bytes != null ? 8000 * bytes / elapsed : null;
    const match = Boolean(trackId);
    if (!best || (match && !best.match) || (match === best.match &&
        ((bps ?? 0) > (best.bps ?? 0) || (!(bps || best.bps) && row.framesPerSecond > best.row.framesPerSecond)))) {
      best = { row, prev, elapsed, bps, codec, match };
    }
  }
  return { current, ...best };
}

export function readReceiverStats(report, previous = new Map(), track) {
  const { current, row, prev, elapsed, bps, codec } = inboundVideo(report, previous, track);
  const diff = key => delta(row, prev, key);
  const decoded = diff('framesDecoded');
  const rendered = diff('framesRendered');
  const dropped = diff('framesDropped');
  const frames = rendered ?? decoded;
  const received = diff('packetsReceived');
  // packetsLost pode diminuir quando chegam pacotes atrasados.
  const lost = Number.isFinite(row?.packetsLost) && Number.isFinite(prev?.packetsLost)
    ? Math.max(0, row.packetsLost - prev.packetsLost) : null;
  const fps = frames != null && elapsed > 0 ? 1000 * frames / elapsed : row?.framesPerSecond;
  const stats = {
    ...readRoute(report, row),
    fps: Number.isFinite(fps) && fps >= 0 ? Math.round(fps) : null,
    frameWidth: row?.frameWidth || 0,
    frameHeight: row?.frameHeight || 0,
    codec: (codec || '').replace(/^video\//i, '').toUpperCase(),
    bitrateMbps: bps == null ? null : Math.round(bps / 10000) / 100,
    bitrateKbps: bps == null ? null : Math.round(bps / 1000),
    decodeMs: meanMs(diff('totalDecodeTime'), decoded),
    bufferMs: meanMs(diff('jitterBufferDelay'), diff('jitterBufferEmittedCount')),
    jitterMs: secondsToMs(row?.jitter),
    lossPct: percent(lost, received == null ? null : lost + received),
    dropPct: percent(dropped, frames == null ? null : dropped + frames),
  };
  return { stats, current, sampled: Boolean(prev && (bps > 0 || received > 0 || lost > 0 || decoded > 0)) };
}

// Só medidas da faixa selecionada. Não compartilhar endereços, IDs ICE nem SDP.
export function videoFeedback(stats) {
  const msg = { type: 'video-feedback' };
  for (const field of ['bufferMs', 'decodeMs', 'fps', 'lossPct', 'dropPct', 'renderMs', 'jitterMs', 'rttMs']) {
    if (Number.isFinite(stats[field])) msg[field] = Math.round(stats[field] * 100) / 100;
  }
  return msg;
}
