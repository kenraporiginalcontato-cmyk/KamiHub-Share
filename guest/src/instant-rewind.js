// KamiHub Desktop — Rever Últimos 10 Segundos ("O que aconteceu ali?!")
// Buffer circular estritamente no lado do espectador (opt-in, 0% CPU/RAM quando desligado ou em Modo Economia).
// Preserva o segmento de inicialização EBML/WebM antes do 1º Cluster (0x1F 0x43 0xB6 0x75)
// para garantir Blob reproduzível mesmo após horas de rotação de fatias.

export const MAX_REWIND_SLICES = 6;
export const REWIND_SLICE_MS = 2000;
export const REWIND_ECO_MESSAGE =
  'Rever 10s pausado no Modo Economia (0% CPU/RAM). Desative o modo Eco para ativar.';

const EBML_CLUSTER_MAGIC = [0x1f, 0x43, 0xb6, 0x75];
const PREFERRED_MIME_TYPES = [
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8',
  'video/webm',
];

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

/**
 * Localiza o primeiro Cluster EBML (`0x1F 0x43 0xB6 0x75`) dentro de um buffer WebM
 * para isolar o segmento de inicialização (EBML Header + Segment + Info + Tracks).
 */
export function extractEbmlInitSegment(input) {
  const bytes = toUint8Array(input);
  if (!bytes || bytes.byteLength < 4) {
    return { found: false, offset: -1, initSegment: null };
  }
  const limit = bytes.byteLength - 4;
  for (let i = 0; i <= limit; i += 1) {
    if (
      bytes[i] === EBML_CLUSTER_MAGIC[0] &&
      bytes[i + 1] === EBML_CLUSTER_MAGIC[1] &&
      bytes[i + 2] === EBML_CLUSTER_MAGIC[2] &&
      bytes[i + 3] === EBML_CLUSTER_MAGIC[3]
    ) {
      return {
        found: true,
        offset: i,
        initSegment: i > 0 ? bytes.slice(0, i) : new Uint8Array(0),
      };
    }
  }
  return { found: false, offset: -1, initSegment: null };
}

function pickSupportedMimeType(MediaRecorderImpl) {
  if (!MediaRecorderImpl || typeof MediaRecorderImpl.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  for (const candidate of PREFERRED_MIME_TYPES) {
    if (MediaRecorderImpl.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return 'video/webm';
}

// No WebM do WebView2 as fatias podem começar no meio de um quadro.
// Reconstrua só ao abrir o replay, sem modificar o buffer que segue gravando.
function rotatedWebm(slices) {
  const bytes = new Uint8Array(slices.reduce((n, slice) => n + slice.length, 0));
  let position = 0;
  for (const slice of slices) {
    bytes.set(slice, position);
    position += slice.length;
  }
  let start = -1;
  let origin = 0;
  for (let i = bytes.indexOf(0x1f); i !== -1; i = bytes.indexOf(0x1f, i + 1)) {
    if (bytes[i + 1] !== 0x43 || bytes[i + 2] !== 0xb6 || bytes[i + 3] !== 0x75) continue;
    // A posição do primeiro bit 1 indica a largura de um inteiro EBML (VINT).
    const sizeWidth = Math.clz32(bytes[i + 4]) - 23;
    const time = i + 4 + sizeWidth;
    if (sizeWidth > 8 || bytes[time] !== 0xe7) continue;
    const width = bytes[time + 1] - 0x80;
    if (width < 1 || width > 6 || time + 2 + width >= bytes.length) continue;
    const block = time + 2 + width;
    if (bytes[block] !== 0xa0 && bytes[block] !== 0xa3) continue;
    let timestamp = 0;
    for (let j = time + 2; j < block; j++) timestamp = timestamp * 256 + bytes[j];
    if (start === -1) {
      // O Chromium usa BlockGroup ou um SimpleBlock chave na faixa 1 (vídeo).
      // Uma fatia que começa na faixa 2 (Opus) depende do quadro anterior.
      if (bytes[block] === 0xa3) {
        const track = block + 1 + (Math.clz32(bytes[block + 1]) - 23);
        if (bytes[track] !== 0x81 || !(bytes[track + 3] & 0x80)) continue;
      }
      start = i;
      origin = timestamp;
    }
    if (timestamp < origin) continue;
    let relative = timestamp - origin;
    for (let j = block - 1; j >= time + 2; j--) {
      bytes[j] = relative % 256;
      relative = Math.floor(relative / 256);
    }
  }
  return start >= 0 ? [bytes.subarray(start)] : slices;
}

/**
 * Cria controlador do buffer circular local de 10–12 segundos (6 fatias × 2s).
 */
export function createInstantRewind({
  getTracks = null,
  isEcoMode = null,
  onStateChange = null,
  MediaRecorderCtor = null,
  MediaStreamCtor = null,
  urlApi = null,
} = {}) {
  const urlImpl = urlApi || (typeof URL !== 'undefined' ? URL : null);
  const RecorderImpl =
    MediaRecorderCtor || (typeof MediaRecorder !== 'undefined' ? MediaRecorder : null);
  const StreamImpl =
    MediaStreamCtor || (typeof MediaStream !== 'undefined' ? MediaStream : null);

  let optIn = false; // SEMPRE desligado por padrão (0% CPU / 0 B RAM)
  let ecoMode = Boolean(typeof isEcoMode === 'function' ? isEcoMode() : false);
  let recording = false;
  let mimeType = 'video/webm';
  let recorder = null;
  let initSegment = null; // Uint8Array com cabeçalho EBML
  let slices = []; // Array de Uint8Array (máx. MAX_REWIND_SLICES)
  let totalBytes = 0;
  let slicesRecorded = 0;
  let activeReplayUrl = null;
  let activeReplay = null;
  let generation = 0;
  let destroyed = false;

  function isEcoActive() {
    if (typeof isEcoMode === 'function') {
      ecoMode = Boolean(isEcoMode());
    }
    return ecoMode;
  }

  function recomputeTotalBytes() {
    let bytes = initSegment ? initSegment.byteLength : 0;
    for (let i = 0; i < slices.length; i += 1) {
      bytes += slices[i].byteLength;
    }
    totalBytes = bytes;
  }

  function emitState() {
    if (typeof onStateChange === 'function') {
      onStateChange(getState());
    }
  }

  function revokeReplayUrl() {
    if (!activeReplayUrl) return;
    const toRevoke = activeReplayUrl;
    activeReplayUrl = null;
    activeReplay = null;
    if (urlImpl && typeof urlImpl.revokeObjectURL === 'function') {
      try {
        urlImpl.revokeObjectURL(toRevoke);
      } catch {
        // ignora revogação duplicada
      }
    }
  }

  function ingestBytes(rawBytes) {
    if (destroyed || isEcoActive()) return false;
    const bytes = toUint8Array(rawBytes);
    if (!bytes || bytes.byteLength === 0) return false;

    let payload = bytes;
    if (!initSegment) {
      const parsed = extractEbmlInitSegment(bytes);
      if (parsed.found && parsed.offset > 0 && parsed.initSegment) {
        initSegment = parsed.initSegment;
        payload = bytes.slice(parsed.offset);
      } else {
        // Ainda sem Cluster EBML — armazena como initSegment provisório se muito curto
        // ou trata como fatia bruta para não perder dados.
        payload = bytes.slice();
      }
    } else {
      payload = bytes.slice();
    }

    if (payload.byteLength > 0) {
      slices.push(payload);
      slicesRecorded += 1;
      while (slices.length > MAX_REWIND_SLICES) {
        slices.shift();
      }
    }
    recomputeTotalBytes();
    emitState();
    return true;
  }

  function stopAndClear() {
    generation += 1;
    if (recorder) {
      const prev = recorder;
      recorder = null;
      prev.ondataavailable = null;
      prev.onerror = null;
      prev.onstop = null;
      try {
        if (prev.state && prev.state !== 'inactive') {
          prev.stop();
        }
      } catch {
        // ignora erro se stream já encerrou
      }
    }
    recording = false;
    initSegment = null;
    slices = [];
    slicesRecorded = 0;
    totalBytes = 0;
    revokeReplayUrl();
    emitState();
  }

  function setOptIn(enabled) {
    const want = Boolean(enabled);
    if (want && isEcoActive()) {
      optIn = false;
      stopAndClear();
      return {
        ok: false,
        reason: 'eco_mode',
        message: REWIND_ECO_MESSAGE,
      };
    }
    optIn = want;
    if (!optIn) {
      stopAndClear();
    } else {
      emitState();
    }
    return { ok: true, optIn };
  }

  function setEcoMode(enabled) {
    ecoMode = Boolean(enabled);
    if (ecoMode) {
      stopAndClear();
    } else {
      emitState();
    }
    return { ecoMode, recording, sliceCount: slices.length, totalBytes };
  }

  function resolveStream(streamOrTracks) {
    if (!streamOrTracks) {
      const tracks = typeof getTracks === 'function' ? getTracks() : null;
      if (!tracks) return null;
      if (typeof tracks.getTracks === 'function') return tracks;
      if (Array.isArray(tracks) && tracks.length > 0 && StreamImpl) {
        return new StreamImpl(tracks);
      }
      return null;
    }
    if (typeof streamOrTracks.getTracks === 'function') {
      return streamOrTracks;
    }
    if (Array.isArray(streamOrTracks) && streamOrTracks.length > 0 && StreamImpl) {
      return new StreamImpl(streamOrTracks);
    }
    return null;
  }

  function start(streamOrTracks = null) {
    if (destroyed) {
      return { ok: false, reason: 'destroyed', message: 'Rever 10s encerrado.' };
    }
    if (isEcoActive()) {
      stopAndClear();
      return {
        ok: false,
        reason: 'eco_mode',
        message: REWIND_ECO_MESSAGE,
      };
    }
    if (!optIn) {
      return {
        ok: false,
        reason: 'not_opted_in',
        message: 'Ative o Rever 10s para iniciar a gravação circular local.',
      };
    }
    if (!RecorderImpl) {
      return {
        ok: false,
        reason: 'unsupported',
        message: 'MediaRecorder indisponível neste ambiente.',
      };
    }

    const stream = resolveStream(streamOrTracks);
    const liveTracks = stream && typeof stream.getTracks === 'function' ? stream.getTracks() : [];
    if (!stream || liveTracks.length === 0) {
      return {
        ok: false,
        reason: 'no_tracks',
        message: 'Nenhuma faixa de vídeo ativa para gravar no buffer.',
      };
    }

    stopAndClear();
    const myGen = generation;
    mimeType = pickSupportedMimeType(RecorderImpl);

    try {
      const rec = new RecorderImpl(stream, {
        mimeType,
        videoKeyFrameIntervalDuration: REWIND_SLICE_MS,
        videoBitsPerSecond: 1_500_000,
      });
      rec.ondataavailable = (ev) => {
        if (myGen !== generation || destroyed || isEcoActive()) return;
        const blob = ev?.data;
        if (!blob || blob.size === 0) return;
        if (typeof blob.arrayBuffer === 'function') {
          blob
            .arrayBuffer()
            .then((buf) => {
              if (myGen !== generation || destroyed || isEcoActive()) return;
              ingestBytes(new Uint8Array(buf));
            })
            .catch(() => {});
        }
      };
      rec.onerror = () => {
        if (myGen !== generation) return;
        stopAndClear();
      };
      rec.onstop = () => {
        if (myGen !== generation) return;
        recording = false;
        emitState();
      };
      recorder = rec;
      recording = true;
      rec.start(REWIND_SLICE_MS);
      emitState();
      return { ok: true, mimeType };
    } catch (err) {
      stopAndClear();
      return {
        ok: false,
        reason: 'recorder_error',
        message: err?.message || 'Falha ao iniciar buffer local de 10s.',
      };
    }
  }

  /**
   * Injeta uma fatia binária diretamente no buffer circular (usado em testes determinísticos).
   */
  function pushSliceForTest(bytes) {
    return ingestBytes(bytes);
  }

  function buildReplayBlob() {
    if (destroyed || isEcoActive() || slices.length === 0) {
      return null;
    }
    const parts = [];
    if (initSegment && initSegment.byteLength > 0) {
      parts.push(initSegment);
    }
    const media = initSegment && slicesRecorded > MAX_REWIND_SLICES ? rotatedWebm(slices) : slices;
    parts.push(...media);
    return new Blob(parts, { type: mimeType || 'video/webm' });
  }

  function createReplayUrl() {
    if (destroyed) {
      return { ok: false, reason: 'destroyed', message: 'Rever 10s encerrado.' };
    }
    if (isEcoActive()) {
      stopAndClear();
      return {
        ok: false,
        reason: 'eco_mode',
        message: REWIND_ECO_MESSAGE,
      };
    }
    const blob = buildReplayBlob();
    if (!blob || blob.size === 0) {
      return {
        ok: false,
        reason: 'empty',
        message: 'Aguardando alguns segundos de vídeo no buffer...',
      };
    }
    if (!urlImpl || typeof urlImpl.createObjectURL !== 'function') {
      return {
        ok: false,
        reason: 'no_url_api',
        message: 'API de Blob URL indisponível.',
      };
    }
    revokeReplayUrl();
    activeReplayUrl = urlImpl.createObjectURL(blob);
    activeReplay = { url: activeReplayUrl, blob };
    emitState();
    return {
      ok: true,
      url: activeReplayUrl,
      bytes: blob.size,
      slices: slices.length,
      durationApproxSec: Math.round((slices.length * REWIND_SLICE_MS) / 1000),
    };
  }

  function getState() {
    return {
      optIn,
      ecoMode: isEcoActive(),
      recording,
      mimeType,
      sliceCount: slices.length,
      maxSlices: MAX_REWIND_SLICES,
      hasInitSegment: Boolean(initSegment && initSegment.byteLength > 0),
      initSegmentBytes: initSegment ? initSegment.byteLength : 0,
      totalBytes,
      slicesRecorded,
      hasReplayUrl: Boolean(activeReplayUrl),
    };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    optIn = false;
    stopAndClear();
  }

  return {
    setOptIn,
    setEcoMode,
    start,
    stopAndClear,
    pushSliceForTest,
    buildReplayBlob,
    createReplayUrl,
    getReplay: () => activeReplay,
    openReplay: createReplayUrl,
    revokeReplayUrl,
    getState,
    destroy,
  };
}
