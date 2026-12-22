import { questionIdentity, rememberPeerAvatar } from './profile-avatar.js?v=193';
import { applyKamiDelta } from './kami-stream.js?v=193';
// KamiHub Desktop v0.7.5 — Motor WebRTC P2P do Convidado Web/Mobile
// 100% compatível com `ui/src/media-engine.js` via sinalização cifrada KH02 (MQTT-over-WSS),
// Perfect Negotiation, P2P-First (5,5 s -> TURN opcional do Host), Mixer Web Audio 0–300%,
// Voz opcional, Chat, Apontador Laser, Watch-Party, Cortina de Privacidade e Telemetria real.

import { bytesToHex, isValidRoomCode, normalizeRoomCode } from './kh02-protocol.js?v=193';
import { RoomGate, bindIceExchange, enableRelay, watchConnection } from './room-session.js?v=193';
import {
  checkNativeDecode, closeNativeReceiver, receiveNativeMedia, setNativeHidMode, nativeHidReady, usesNativeHid, sendNativePad, sendNativeInput,
} from './native-media.js?v=193';
import { applyVoicePlayback, receiveMicMute, syncVoiceSender } from './voice-audio.js?v=193';
import { CAMERA_CHANNEL, bindCameraChannel, closeCameraChannels } from './cam-wire.js?v=193';
import { receiveSocial } from './social-wire.js?v=193';
import { transmitPad, NEUTRAL_GAMEPAD_STATE, isNeutralGamepadState, sanitizeGamepadState } from './pad-mapping.js?v=193';
import { readReceiverStats, setReceiverDelay, videoFeedback } from './video-receiver.js?v=193';
import {
  DEFAULT_WSS_BROKERS,
  Kh02MqttRendezvous,
  resolveLoopbackBrokerOverride,
} from './mqtt-wss.js?v=193';

export const DEFAULT_STUN_SERVERS = Object.freeze([
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
]);

export const P2P_ONLY_GRACE_MS = 5500;
const HELLO_REPEAT_MS = 3500;
const STATS_POLL_MS = 1000;
const RENDER_SAMPLE_TTL_MS = 2 * STATS_POLL_MS;
const VOLUME_RAMP_SECONDS = 0.025;
const MIC_VAD_POLL_MS = 60;
const MIC_SPEAKING_THRESHOLD_DB = -45;
const MIC_SPEAKING_HOLD_MS = 250;
const MIC_FLOOR_DB = -90;
const MAX_MULTIVIEW_STREAMS = 2;
import { LASER_RATE_LIMIT_PER_SEC, sanitizeLaserColor } from './tactical-overlay.js?v=193';
export { LASER_COLORS, LASER_HEX, sanitizeLaserColor, clampNorm, computeVideoContentRect,
  mapVideoNormToCanvasPoint, mapClientPointToTacticalNorm } from './tactical-overlay.js?v=193';
import { sendTactical, receiveTactical } from './tactical-control.js?v=193';
import { StageMediaControl } from './stage-media-control.js?v=193';

const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:']);
const VALID_AVATAR_RE = /^[a-z0-9_-]{1,32}$/i;

function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

function clampInt(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampFloat(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cleanDisplayName(raw) {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned || 'Convidado';
}

function sanitizeAvatarId(raw, fallback = 'pinguim-gorro') {
  const clean = String(raw ?? '').trim();
  if (clean && VALID_AVATAR_RE.test(clean)) return clean;
  return fallback;
}

function sanitizeCropNormRect(raw) {
  if (!raw || typeof raw !== 'object') {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const x = clampFloat(raw.x, 0, 0.99, 0);
  const y = clampFloat(raw.y, 0, 0.99, 0);
  const w = clampFloat(raw.w, 0.01, 1 - x, 1 - x);
  const h = clampFloat(raw.h, 0.01, 1 - y, 1 - y);
  return { x, y, w, h };
}

function sanitizeTurnServers(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const urls = item.urls ?? item.url;
    const validUrls = Array.isArray(urls)
      ? urls.filter((u) => typeof u === 'string' && u.trim())
      : typeof urls === 'string' && urls.trim()
        ? urls.trim()
        : null;
    if (!validUrls || (Array.isArray(validUrls) && !validUrls.length)) continue;
    const entry = { urls: validUrls };
    if (typeof item.username === 'string' && item.username) entry.username = item.username;
    if (typeof item.credential === 'string' && item.credential) entry.credential = item.credential;
    out.push(entry);
  }
  return out;
}

/**
 * Detecta capacidades do convidado Web/Mobile para negociação inteligente de codec por peer
 * no Desktop (`ui/src/media-engine.js:preferredVideoCodecsForPeer`).
 */
export function detectGuestCapabilities(env = null) {
  const ctx = env && typeof env === 'object' ? env : {};
  const win = ctx.window || (typeof window !== 'undefined' ? window : null);
  const nav = ctx.navigator || win?.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  const scr = ctx.screen || win?.screen || (typeof screen !== 'undefined' ? screen : null);
  const ua = String(ctx.userAgent ?? nav?.userAgent ?? '');

  let clientPlatform;
  if (ctx.clientPlatform === 'mobile' || ctx.clientPlatform === 'web') {
    clientPlatform = ctx.clientPlatform;
  } else if (/android|iphone|ipad|ipod|mobile/i.test(ua)) {
    clientPlatform = 'mobile';
  } else {
    clientPlatform = 'web';
  }

  let rawCodecs = null;
  if (Array.isArray(ctx.receiverCapabilities)) {
    rawCodecs = ctx.receiverCapabilities;
  } else if (Array.isArray(ctx.receiverCapabilities?.codecs)) {
    rawCodecs = ctx.receiverCapabilities.codecs;
  } else {
    const ReceiverCtor =
      ctx.RTCRtpReceiver || (typeof RTCRtpReceiver !== 'undefined' ? RTCRtpReceiver : null);
    if (ReceiverCtor && typeof ReceiverCtor.getCapabilities === 'function') {
      try {
        rawCodecs = ReceiverCtor.getCapabilities('video')?.codecs || null;
      } catch {}
    }
  }

  let hwDecoders = [];
  if (Array.isArray(rawCodecs) && rawCodecs.length) {
    const found = new Set();
    for (const c of rawCodecs) {
      const mime = String(c?.mimeType || '').trim().toLowerCase();
      if (mime === 'video/av1') found.add('av1');
      else if (mime === 'video/vp9') found.add('vp9');
      else if (mime === 'video/h264') found.add('h264');
      else if (mime === 'video/vp8') found.add('vp8');
    }
    for (const ordered of ['av1', 'vp9', 'h264', 'vp8']) {
      if (found.has(ordered)) hwDecoders.push(ordered);
    }
  } else {
    hwDecoders = clientPlatform === 'mobile' ? ['h264'] : ['av1', 'vp9', 'h264'];
  }

  const defaultMaxW = clientPlatform === 'mobile' ? 1280 : 1920;
  const defaultMaxH = clientPlatform === 'mobile' ? 720 : 1080;

  const vpW = clampInt(
    ctx.innerWidth ?? win?.innerWidth ?? scr?.width,
    320,
    7680,
    defaultMaxW,
  );
  const vpH = clampInt(
    ctx.innerHeight ?? win?.innerHeight ?? scr?.height,
    320,
    7680,
    defaultMaxH,
  );
  const dpr = clampFloat(ctx.devicePixelRatio ?? win?.devicePixelRatio, 1, 4, 1);

  const rawMax = ctx.maxDecodeRes && typeof ctx.maxDecodeRes === 'object' ? ctx.maxDecodeRes : null;
  // Advertise Full HD only for a sufficiently large Wi-Fi display.
  // The host still caps mobile Auto at 720p.
  const fullHd = clientPlatform === 'mobile' && nav?.connection?.type === 'wifi' &&
    !nav.connection.saveData && Math.max(vpW, vpH) * dpr >= 1920 && Math.min(vpW, vpH) * dpr >= 1080;
  const maxDecodeRes = {
    width: clampInt(rawMax?.width ?? rawMax?.w, 320, 7680, fullHd ? 1920 : defaultMaxW),
    height: clampInt(rawMax?.height ?? rawMax?.h, 320, 7680, fullHd ? 1080 : defaultMaxH),
  };

  return {
    clientPlatform,
    stageMedia: true, camChannel: true,
    hwDecoders,
    maxDecodeRes,
    viewport: {
      width: vpW,
      height: vpH,
      dpr,
      aspect: Number((vpW / Math.max(1, vpH)).toFixed(4)),
    },
  };
}

/**
 * Valida estritamente URLs de mídia direta para Watch-Party (`http:` ou `https:` apenas).
 * Idêntica a `ui/src/watch-party.js:validateWatchPartyUrl`.
 */
export function validateWatchPartyUrl(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, url: '', reason: 'URL ausente ou inválida.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, url: '', reason: 'Informe um link direto http:// ou https://.' };
  }
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return { ok: false, url: '', reason: 'URL contém caracteres inválidos.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, url: '', reason: 'Formato de URL inválido.' };
  }
  const proto = String(parsed.protocol || '').toLowerCase();
  if (!SAFE_URL_PROTOCOLS.has(proto)) {
    return {
      ok: false,
      url: '',
      reason: `Protocolo não permitido (${proto || 'desconhecido'}). Use apenas http:// ou https://.`,
    };
  }
  if (!parsed.hostname) {
    return { ok: false, url: '', reason: 'Host ausente na URL.' };
  }
  return { ok: true, url: parsed.href, reason: '' };
}

/**
 * Remove integralmente blocos `<script>`/`<style>` e tags HTML para legendas Watch-Party seguras.
 */
export function stripSubtitleHtml(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .trim();
}

function tuneOpusSdp(sdp) {
  if (!sdp || typeof sdp !== 'string') return sdp;
  const lines = sdp.split(/\r?\n/);
  const opusPts = new Set();

  for (const line of lines) {
    const m = /^a=rtpmap:(\d+)\s+opus\/48000/i.exec(line);
    if (m) opusPts.add(m[1]);
  }
  if (!opusPts.size) return sdp;

  const desired = {
    minptime: '10',
    useinbandfec: '1',
    usedtx: '0',
    stereo: '1',
    'sprop-stereo': '1',
    maxplaybackrate: '48000',
    'sprop-maxcapturerate': '48000',
    maxaveragebitrate: '510000',
    cbr: '0',
  };

  const tunedPts = new Set();
  const out = lines.map((line) => {
    const m = /^a=fmtp:(\d+)\s+(.+)$/i.exec(line);
    if (!m || !opusPts.has(m[1])) return line;
    const pt = m[1];
    tunedPts.add(pt);
    const kv = new Map();
    for (const part of m[2].split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0) kv.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
      else kv.set(trimmed, '');
    }
    for (const [k, v] of Object.entries(desired)) {
      kv.set(k, v);
    }
    const merged = Array.from(kv.entries())
      .map(([k, v]) => (v === '' ? k : `${k}=${v}`))
      .join(';');
    return `a=fmtp:${pt} ${merged}`;
  });

  const finalLines = [];
  const defaultFmtp = Object.entries(desired)
    .map(([k, v]) => `${k}=${v}`)
    .join(';');
  for (const line of out) {
    finalLines.push(line);
    const m = /^a=rtpmap:(\d+)\s+opus\/48000/i.exec(line);
    if (m && !tunedPts.has(m[1])) {
      finalLines.push(`a=fmtp:${m[1]} ${defaultFmtp}`);
    }
  }
  return finalLines.join('\r\n');
}

// ---------------------------------------------------------------------------
// Mixer Web Audio 0–300% sem clipping (compatível com `media-engine.js`)
// ---------------------------------------------------------------------------

class GuestAudioChannel {
  constructor(ctx, track, { attachToSink, detachFromSink, boostEnabled = false } = {}) {
    this.ctx = ctx;
    this.track = track || null;
    this._detachFromSink = detachFromSink || null;

    if (track) attachToSink?.(track);

    this.source = ctx.createMediaStreamSource(new MediaStream([track]));
    this.input = ctx.createGain();

    this.boost = ctx.createDynamicsCompressor();
    this.boost.threshold.value = -28;
    this.boost.knee.value = 12;
    this.boost.ratio.value = 4;
    this.boost.attack.value = 0.006;
    this.boost.release.value = 0.28;

    this.gain = ctx.createGain();
    this.gain.gain.value = 0;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.12;

    this.boostEnabled = Boolean(boostEnabled);
    this.volumePct = 100;
    this.muted = true; // Só abre depois de classificar a faixa e aplicar as preferências.
    this.deafened = false;

    this.source.connect(this.input);
    this.boost.connect(this.gain);
    this.gain.connect(this.limiter);
    this.limiter.connect(this.ctx.destination);

    this._rewire();
    this._applyGain();
  }

  _rewire() {
    try {
      this.input.disconnect();
    } catch {}
    if (this.boostEnabled) {
      this.input.connect(this.boost);
    } else {
      this.input.connect(this.gain);
    }
  }

  _applyGain() {
    const effective = this.muted || this.deafened ? 0 : Math.max(0, Math.min(3, this.volumePct / 100));
    const param = this.gain.gain;
    const now = this.ctx.currentTime;
    try {
      param.cancelScheduledValues(now);
      if (effective === 0) {
        param.setValueAtTime(0, now);
      } else if (this.ctx.state === 'running') {
        param.setValueAtTime(param.value, now);
        param.setTargetAtTime(effective, now, VOLUME_RAMP_SECONDS / 3);
      } else {
        param.value = effective;
      }
    } catch {
      param.value = effective;
    }
  }

  setVolume(pct) {
    this.volumePct = Math.max(0, Math.min(300, Number(pct) || 0));
    this._applyGain();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyGain();
  }

  setDeafened(deafened) {
    this.deafened = Boolean(deafened);
    this._applyGain();
  }

  setBoost(enabled) {
    const next = Boolean(enabled);
    if (this.boostEnabled === next) return;
    this.boostEnabled = next;
    this._rewire();
  }

  destroy() {
    try {
      this.source.disconnect();
      this.input.disconnect();
      this.boost.disconnect();
      this.gain.disconnect();
      this.limiter.disconnect();
    } catch {}
    if (this.track) {
      this._detachFromSink?.(this.track);
      this.track = null;
    }
  }
}

// ---------------------------------------------------------------------------
// Cliente WebRTC P2P do Convidado Web/Mobile
// ---------------------------------------------------------------------------

export class GuestWebRtcClient {
  constructor(callbacks = {}, options = {}) {
    this.callbacks = callbacks && typeof callbacks === 'object' ? callbacks : {};
    this.roomGate = new RoomGate({
      onStatus: status => this.callbacks.onEntryStatus?.(status),
    });
    this.stunServers = Array.isArray(options.stunServers) && options.stunServers.length
      ? [...options.stunServers]
      : [...DEFAULT_STUN_SERVERS];
    this.WebSocketImpl = options.WebSocketImpl || null;
    this.RTCPeerConnectionImpl =
      options.RTCPeerConnectionImpl ||
      (typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : null);
    this._getUserMediaImpl = options.getUserMedia || null;
    this.sendVideoFeedback = options.sendVideoFeedback !== false;
    this._now = typeof options.now === 'function'
      ? options.now
      : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

    this.roomCode = '';
    this.roomOwnerPeerId = null;
    this.padGrant = null;
    this.inputGrant = null;
    this.displayName = 'Convidado';
    this.avatarId = 'pinguim-gorro';
    this.localPeerId = '';
    this.rendezvous = null;
    this.turnServers = [];

    this.peers = new Map();
    this.remoteStreamsByPeer = new Map();
    this.focusedRemotePeerId = null;

    this.audioCtx = null;
    this.audioSink = null;
    this.audioChannels = new Map();
    this.peerVoicePrefs = new Map();
    this.voiceVolumePct = 100;
    this.voicesMuted = false;
    this.streamVolumePct = 100;
    this.streamMuted = false;
    this.streamBoostEnabled = true;
    this.deafened = false;
    this.autoplayBlocked = false;

    this.localVoiceStream = null;
    this.micMuted = true;
    this._micRequest = null;
    this.localSpeaking = false;
    this._micSource = null;
    this._micAnalyser = null;
    this._micAnalyserBuf = null;
    this._micAnalyserByteBuf = null;
    this._micVadTimer = null;
    this._micSpeakingHoldUntil = 0;

    this._helloTimer = null;
    this._statsTimer = null;
    this._laserTimestamps = [];
    this._joined = false;
    this.stageMedia = new StageMediaControl(this);
  }

  getLocalCapabilities() {
    return detectGuestCapabilities();
  }

  getCapabilities() {
    return this.getLocalCapabilities();
  }

  _updatePeerCapabilities(peer, caps) {
    if (peer.closed || this.peers.get(peer.id) !== peer || !caps || typeof caps !== 'object') return;
    peer.capabilities = { stageMedia: caps.stageMedia === true, camChannel: caps.camChannel === true };
    this.stageMedia?.syncPeer(peer);
  }

  /**
   * Entra na sala cifrada KH02 usando apenas o código de 6 caracteres.
   */
  join({ roomCode, displayName = 'Convidado', brokers = null, avatarId = 'pinguim-gorro' } = {}) {
    const norm = normalizeRoomCode(roomCode);
    if (!isValidRoomCode(norm)) {
      throw new RangeError('Código de sala inválido: esperados 6 caracteres alfanuméricos.');
    }

    if (this._joined) {
      this.leave();
    }

    this.roomCode = norm;
    this.roomGate.reset(true);
    this.displayName = cleanDisplayName(displayName);
    this.avatarId = sanitizeAvatarId(avatarId, 'pinguim-gorro');
    this.localPeerId = `web_${randomHex(4)}`;
    this.turnServers = [];
    this._joined = true;

    let resolvedBrokers;
    if (Array.isArray(brokers) && brokers.length) {
      resolvedBrokers = [...brokers];
    } else {
      const loopbackOverride = resolveLoopbackBrokerOverride();
      resolvedBrokers = loopbackOverride ? [loopbackOverride] : [...DEFAULT_WSS_BROKERS];
    }

    const rendezvous = new Kh02MqttRendezvous({
      roomCode: this.roomCode,
      localPeerId: this.localPeerId,
      brokers: resolvedBrokers,
      WebSocketImpl: this.WebSocketImpl,
      onMessage: (msg) => {
        if (this.rendezvous === rendezvous) this._handleSignalMessage(msg);
      },
      onStatus: (status) => {
        this.callbacks.onStatus?.(status);
        this.callbacks.onBridgeStatus?.(status);
      },
    });
    this.rendezvous = rendezvous;
    rendezvous.start();

    this._sendHello();
    this._helloTimer = globalThis.setInterval(() => {
      if (!this._joined) return;
      if (!this._hasConnectedPeer() || this.roomGate.gated) {
        this._sendHello();
      }
    }, HELLO_REPEAT_MS);

    this._statsTimer = globalThis.setInterval(() => {
      if (!this._joined) return;
      this._pollAllPeerStats();
    }, STATS_POLL_MS);

    return { roomCode: this.roomCode, peerId: this.localPeerId };
  }

  _hasConnectedPeer() {
    for (const peer of this.peers.values()) {
      if (peer.closed) continue;
      const ice = peer.pc?.iceConnectionState;
      if (ice === 'connected' || ice === 'completed' || peer.controlDc?.readyState === 'open') {
        return true;
      }
    }
    return false;
  }

  _publishSignal(payload) {
    if (!this.rendezvous || !this._joined) return;
    this.rendezvous.publishJson({
      ...this.roomGate.outgoing(payload),
      from: this.localPeerId,
      name: this.displayName,
      ts: Date.now(),
    });
  }

  _sendHello() {
    this._publishSignal({
      type: 'hello',
      roomOwner: false,
      avatarId: this.avatarId,
      streaming: false,
      displayStreamId: null,
      capabilities: this.getCapabilities(),
    });
  }

  // -------------------- Sinalização KH02 & Perfect Negotiation --------------------

  _enqueueSignal(peer, task) {
    const prev = peer.signalingChain || Promise.resolve();
    const next = prev.then(
      () => (peer.closed ? undefined : task()),
      () => (peer.closed ? undefined : task()),
    );
    peer.signalingChain = next.catch(() => {});
    return next;
  }

  _handleSignalMessage(msg) {
    if (!this._joined || !msg || typeof msg !== 'object') return;
    const from = msg.from;
    if (!from || from === this.localPeerId) return;
    if (msg.to && msg.to !== this.localPeerId) return;
    if (msg.roomCode && msg.roomCode !== this.roomCode) return;
    if (!this.roomGate.allow(msg)) return;
    if ((msg.type === 'hello' || msg.type === 'welcome') && msg.roomOwner === true && !this.roomOwnerPeerId) {
      this.roomOwnerPeerId = from;
      const owner = this.peers.get(from);
      if (owner) this.stageMedia?.syncPeer(owner);
      if (owner?.controlDc?.readyState === 'open') this.requestKamiContext();
    }

    if (msg.type === 'chat') {
      const peer = this.peers.get(from);
      const avatarId = sanitizeAvatarId(msg.avatarId, peer?.avatarId || '');
      this.callbacks.onChatMessage?.(
        msg.author || msg.name || peer?.name || 'Amigo',
        String(msg.text || ''),
        from,
        avatarId,
      );
      return;
    }

    if (msg.type === 'leave') {
      this._removePeer(from, 'saiu da sala');
      return;
    }

    if (msg.type === 'hello') {
      const safeAvatar = sanitizeAvatarId(msg.avatarId, '');
      rememberPeerAvatar(safeAvatar, msg.avatarSprite);
      const peer = this._ensurePeer(from, msg.name, safeAvatar);
      this._updatePeerCapabilities(peer, msg.capabilities);
      peer.lastSeen = Date.now();
      if (msg.profile) this._setVideoMode(peer, msg.profile);
      if (msg.displayStreamId) {
        peer.remoteDisplayStreamId = msg.displayStreamId;
        this._promoteMatchingStreamAudio(peer, msg.displayStreamId);
      } else if (msg.streaming === false) {
        peer.remoteDisplayStreamId = null;
      }

      this._publishSignal({
        type: 'welcome',
        to: from,
        roomOwner: false,
        avatarId: this.avatarId,
        streaming: false,
        displayStreamId: null,
        capabilities: this.getCapabilities(),
      });
      return;
    }

    if (msg.type === 'welcome') {
      const incomingTurn = sanitizeTurnServers(msg.turnServers);
      if (incomingTurn.length && !this.turnServers.length) {
        this.turnServers = incomingTurn;
      }
      const safeAvatar = sanitizeAvatarId(msg.avatarId, '');
      rememberPeerAvatar(safeAvatar, msg.avatarSprite);
      const peer = this._ensurePeer(from, msg.name, safeAvatar);
      this._updatePeerCapabilities(peer, msg.capabilities);
      peer.remoteRelay = msg.relayAvailable === true;
      if (msg.personalHostAvailable !== undefined) {
        peer.personalHostAvailable = Boolean(msg.personalHostAvailable);
        this.callbacks.onPersonalHostStatus?.(peer.id, peer.personalHostAvailable);
      }
      peer.lastSeen = Date.now();
      if (msg.profile) this._setVideoMode(peer, msg.profile);
      if (msg.displayStreamId) {
        peer.remoteDisplayStreamId = msg.displayStreamId;
        this._promoteMatchingStreamAudio(peer, msg.displayStreamId);
      } else if (msg.streaming === false) {
        peer.remoteDisplayStreamId = null;
      }
      return;
    }

    if (msg.type === 'description' && msg.description) {
      const peer = this._ensurePeer(from, msg.name);
      this._enqueueSignal(peer, () => this._handleRemoteDescription(peer, msg.description));
      return;
    }

    if (msg.type === 'ice-candidate' && msg.candidate) {
      const peer = this._ensurePeer(from, msg.name);
      this._enqueueSignal(peer, () => peer.ice.receive(msg.candidate));
    }
  }

  _buildIceServers(allowRelay) {
    const servers = [{ urls: [...this.stunServers] }];
    if (allowRelay && this.turnServers.length) {
      for (const t of this.turnServers) {
        const entry = { urls: t.urls };
        if (t.username) entry.username = t.username;
        if (t.credential) entry.credential = t.credential;
        servers.push(entry);
      }
    }
    return servers;
  }

  _ensurePeer(remotePeerId, name = 'Amigo', avatarId = '') {
    const safeAvatar = sanitizeAvatarId(avatarId, '');
    const existing = this.peers.get(remotePeerId);
    if (existing) {
      const prevName = existing.name;
      const prevAvatar = existing.avatarId;
      if (name && existing.name !== name) existing.name = cleanDisplayName(name);
      if (safeAvatar && existing.avatarId !== safeAvatar) existing.avatarId = safeAvatar;
      if (existing.name !== prevName) {
        const streamEntry = this.remoteStreamsByPeer.get(existing.id);
        if (streamEntry) {
          streamEntry.peerName = existing.name;
          this.callbacks.onRemoteStreamsChanged?.(this.getRemoteStreams(), this.focusedRemotePeerId);
        }
      }
      if (existing.name !== prevName || existing.avatarId !== prevAvatar) {
        this.callbacks.onPeerUpdated?.(existing.id, existing.name, existing.avatarId);
      }
      return existing;
    }

    const PcCtor = this.RTCPeerConnectionImpl;
    if (!PcCtor) {
      throw new Error('RTCPeerConnection indisponível neste navegador.');
    }

    const polite = this.localPeerId > remotePeerId;
    // FASE 1 (0–5,5 s): P2P-First estrito (somente STUN, zero Relay!)
    const pc = new PcCtor({
      iceServers: this._buildIceServers(false),
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: 2,
    });

    const peer = {
      id: remotePeerId,
      name: cleanDisplayName(name || 'Amigo'),
      avatarId: safeAvatar,
      polite,
      pc,
      closed: false,
      makingOffer: false,
      isSettingRemoteAnswerPending: false,
      ignoreOffer: false,
      signalingChain: Promise.resolve(),
      relayEscalated: false,
      p2pTimer: null,
      controlDc: null,
      hidDc: null,
      stageMediaDc: null,
      capabilities: null,
      voiceSender: null,
      remoteDisplayStreamId: null,
      remoteProfile: 'coop',
      gameVideoEnabled: true,
      remoteAdaptiveCrop: { x: 0, y: 0, w: 1, h: 1 },
      heldInputs: new Map(),
      inputGrant: null,
      personalHostAvailable: false,
      speaking: false,
      remoteVideoTrack: null,
      remoteVideoStream: null,
      remoteVideoStreamIds: new Set(),
      audioByTrackId: new Map(),
      route: 'connecting',
      stats: {
        route: 'connecting',
        rttMs: null,
        fps: null,
        frameWidth: 0,
        frameHeight: 0,
        bitrateMbps: null,
        bitrateKbps: null,
        lossPct: null,
        codec: '',
      },
      previousVideoStats: new Map(),
      lastSeen: Date.now(),
    };
    this.peers.set(remotePeerId, peer);
    peer.recovery = watchConnection(peer, {
      send: payload => this._publishSignal(payload),
      interrupt: wasConnected => {
        this._resetVideoSamples(peer);
        this.stageMedia?.interruptPeer(peer);
        this._refreshPadGrant();
        this.callbacks.onPeerInterrupted?.(peer.id, peer.name, wasConnected);
      },
      resume: () => {
        this.stageMedia?.syncPeer(peer);
        this._refreshPadGrant();
        this.callbacks.onPeerRestored?.(peer.id, peer.name);
      },
      expire: () => this._removePeer(peer.id, 'tempo de reconexão esgotado'),
      relay: () => this._maybeEscalateToRelay(peer, 'retry'),
    });

    this.callbacks.onPeerJoined?.(remotePeerId, peer.name, peer.avatarId);

    peer.p2pTimer = globalThis.setTimeout(() => {
      this._maybeEscalateToRelay(peer, 'timeout_p2p');
    }, P2P_ONLY_GRACE_MS);

    pc.onnegotiationneeded = () => {
      this._enqueueSignal(peer, async () => {
        if (peer.closed || peer.makingOffer || pc.signalingState !== 'stable') return;
        peer.makingOffer = true;
        try {
          const offer = await pc.createOffer();
          const tuned = { type: offer.type, sdp: tuneOpusSdp(offer.sdp) };
          await pc.setLocalDescription(tuned);
          this._publishSignal({
            type: 'description',
            to: peer.id,
            description: pc.localDescription,
          });
        } catch {
          // Ignora corrida durante fechamento
        } finally {
          peer.makingOffer = false;
        }
      });
    };

    peer.ice = bindIceExchange(peer, payload => this._publishSignal(payload));

    pc.oniceconnectionstatechange = () => {
      if (peer.closed) return;
      peer.recovery.changed();
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        if (peer.p2pTimer !== null) {
          globalThis.clearTimeout(peer.p2pTimer);
          peer.p2pTimer = null;
        }
        this._pollPeerStats(peer);
      } else if (st === 'failed') {
        this._maybeEscalateToRelay(peer, 'ice_failed');
      } else if (st === 'closed') {
        this._removePeer(peer.id, 'conexão encerrada');
      }
    };

    pc.onconnectionstatechange = () => {
      if (peer.closed) return;
      peer.recovery.changed();
      this.callbacks.onConnectionChanged?.();
      if (pc.connectionState === 'closed') {
        this._removePeer(peer.id, 'desconectado');
      }
    };

    pc.ondatachannel = (ev) => {
      this._bindDataChannel(peer, ev.channel);
    };

    pc.ontrack = (ev) => {
      this._handleRemoteTrack(peer, ev);
    };

    if (this.localVoiceStream) {
      this._attachVoiceToPeer(peer);
    }

    if (!peer.polite) {
      this._createInitialDataChannels(peer);
    }

    return peer;
  }

  _createInitialDataChannels(peer) {
    try {
      const control = peer.pc.createDataChannel('control', { ordered: true });
      this._bindDataChannel(peer, control);
      const hid = peer.pc.createDataChannel('hid', { ordered: false, maxRetransmits: 0 });
      this._bindDataChannel(peer, hid);
      const stageMedia = peer.pc.createDataChannel('stage-media', { ordered: true });
      this._bindDataChannel(peer, stageMedia);
    } catch {}
  }

  _bindDataChannel(peer, dc) {
    if (!dc) return;
    if (dc.label === CAMERA_CHANNEL) return bindCameraChannel(this, peer, dc, (client, from, msg, channel) => receiveSocial(client, from, msg, null, channel));
    if (dc.label === 'stage-media') return this.stageMedia?.bind(peer, dc);
    if (dc.label === 'control') {
      peer.padGrant = null;
      peer.controlDc = dc;
      this._refreshPadGrant();
      dc.addEventListener('open', () => {
        if (dc !== peer.controlDc || peer.closed) return;
        this._refreshPadGrant();
        this.sendControlToPeer(peer.id, {
          type: 'peer-capabilities',
          capabilities: this.getCapabilities(),
        });
        this.sendControlToPeer(peer.id, { type: 'voice-muted', muted: this.micMuted });
        if (this.localSpeaking) {
          this.sendControlToPeer(peer.id, {
            type: 'voice-activity',
            speaking: true,
          });
        }
        this.callbacks.onPeerControlReady?.(peer.id);
        if (peer.id === this.roomOwnerPeerId) this.requestKamiContext();
      });
      dc.addEventListener('message', (ev) => {
        if (dc !== peer.controlDc) return;
        try {
          const msg = JSON.parse(ev.data);
          this._handleControlMessage(peer, msg);
        } catch {}
      });
      dc.addEventListener('close', () => {
        if (dc === peer.controlDc) closeNativeReceiver(this, peer);
        if (dc === peer.controlDc && peer.id === this.roomOwnerPeerId) {
          this.releaseAllInputs();
          peer.padGrant = null;
          peer.inputGrant = null;
          this._refreshPadGrant();
          this.callbacks.onKamiTyping?.(false);
          this.callbacks.onKamiContext?.();
        }
      });
    } else if (dc.label === 'hid') {
      peer.hidDc = dc;
      this._refreshPadGrant();
      dc.addEventListener('open', () => this._refreshPadGrant());
      dc.addEventListener('close', () => this._refreshPadGrant());
    }
  }

  _handleControlMessage(peer, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'peer-capabilities') return this._updatePeerCapabilities(peer, msg.capabilities);
    if (msg.type === 'native-rtc') return receiveNativeMedia(this, peer, msg, tuneOpusSdp);
    if (msg.type === 'voice-muted') return receiveMicMute(this, peer, msg);
    if (msg.type === 'social-1') return receiveSocial(this, peer, msg);

    if (msg.type === 'game-video') {
      if (this._joined && !peer.closed && this.peers.get(peer.id) === peer &&
          peer.controlDc?.readyState === 'open' && typeof msg.enabled === 'boolean') {
        this._setVideoMode(peer, peer.remoteProfile, msg.enabled);
      }
      return;
    }

    if (msg.type === 'acl-grant') {
      if (!this._joined || peer.closed || peer.id !== this.roomOwnerPeerId ||
          this.peers.get(peer.id) !== peer || peer.controlDc?.readyState !== 'open') return;
      const copilot = msg.copilot_slot != null;
      const slot = copilot ? msg.copilot_slot : msg.gamepad_slot;
      const mode = msg.copilot_mode;
      let role = copilot ? 'Copiloto' : '';
      if (mode === 'split' || mode === 'split_reversed') {
        role = copilot === (mode === 'split_reversed') ? 'Movimento' : 'Ações';
      }
      // Hosts anteriores à 0.9.1 não enviam pad_epoch. Nunca inferir um slot pelo vídeo.
      const valid = Number.isInteger(slot) && slot >= 1 && slot <= 4 &&
        !(copilot && msg.gamepad_slot != null) &&
        (msg.pad_epoch === undefined || (Number.isSafeInteger(msg.pad_epoch) && msg.pad_epoch > 0));
      peer.padGrant = valid ? {
        peerId: peer.id, slot, role, epoch: msg.pad_epoch,
        kind: msg.gamepad_kind === 'ds4' ? 'ds4' : 'xbox360',
      } : null;
      const nextMouse = Boolean(msg.mouse);
      const nextKeyboard = Boolean(msg.keyboard);
      if ((peer.inputGrant?.mouse && !nextMouse) || (peer.inputGrant?.keyboard && !nextKeyboard)) {
        this.releaseAllInputs();
      }
      peer.inputGrant = {
        peerId: peer.id,
        mouse: nextMouse,
        keyboard: nextKeyboard,
        mini_deck: Boolean(msg.mini_deck),
        epoch: msg.pad_epoch,
      };
      this._refreshPadGrant();
      return;
    }

    if (msg.type === 'kami-answer' || msg.type === 'kami-posted' || msg.type === 'kami-typing' || msg.type === 'kami-context') {
      if (!this._joined || this.peers.get(peer.id) !== peer || peer.closed ||
          peer.id !== this.roomOwnerPeerId || msg.room !== this.roomCode) return;
      if (msg.type === 'kami-context') {
        if (Number.isInteger(msg.used) && Number.isInteger(msg.limit) &&
            msg.limit >= 1 && msg.limit <= 12 && msg.used >= 0 && msg.used <= msg.limit) {
          this.callbacks.onKamiContext?.(msg.used, msg.limit);
        }
      } else if (msg.type === 'kami-typing') {
        if (typeof msg.active === 'boolean') {
          peer.kamiDraft = applyKamiDelta(peer.kamiDraft, msg);
          this.callbacks.onKamiTyping?.(msg.active, peer.kamiDraft);
        }
      } else if (msg.type === 'kami-posted') {
        const author = typeof msg.author === 'string' ? msg.author.trim().slice(0, 64) : '';
        const question = typeof msg.question === 'string' ? msg.question.trim().slice(0, 2000) : '';
        if (question) this.callbacks.onKamiMessage?.(author || 'Participante', question, questionIdentity(this, msg));
      } else {
        const answer = typeof msg.text === 'string' ? Array.from(msg.text.trim()).slice(0, 8000).join('') : '';
        if (answer && this.callbacks.onKamiMessage) this.callbacks.onKamiMessage('Kami AI', answer, { kami: true });
        else if (answer) this.callbacks.onChatMessage?.('Kami AI', answer, peer.id, '');
      }
      return;
    }

    if (msg.type === 'chat') {
      const avatarId = sanitizeAvatarId(msg.avatarId, peer.avatarId || '');
      this.callbacks.onChatMessage?.(
        msg.author || peer.name,
        String(msg.text || ''),
        peer.id,
        avatarId,
      );
      return;
    }

    if (msg.type === 'stream-meta') {
      setNativeHidMode(peer, msg);
      peer.nativeStream = msg.active === true && msg.native === true;
      if (!peer.nativeStream) closeNativeReceiver(this, peer);
      peer.studioTitle=msg.active && typeof msg.sourceTitle==='string' ? cleanDisplayName(msg.sourceTitle.slice(0,120)) : '';
      peer.streamStopped = !msg.active;
      if (msg.profile) this._setVideoMode(peer, msg.profile);
      if (msg.active && msg.displayStreamId) {
        peer.remoteDisplayStreamId = msg.displayStreamId;
        this._promoteMatchingStreamAudio(peer, msg.displayStreamId);
      } else if (!msg.active) {
        peer.remoteDisplayStreamId = null;
      }
      if (!msg.active) {
        peer.remoteVideoTrack = null;
        peer.remoteVideoStream = null;
        this._removeRemoteVideoStream(peer.id);
      }
      this._refreshPadGrant();
      return;
    }

    if (msg.type === 'privacy-curtain') {
      const active = Boolean(msg.active);
      peer.curtain = active;
      this._refreshPadGrant();
      const targetTitle = typeof msg.targetTitle === 'string' ? msg.targetTitle : '';
      this.callbacks.onPrivacyCurtain?.(peer.id, active, targetTitle);
      this.callbacks.onRemotePrivacyCurtain?.(peer.id, active, targetTitle);
      return;
    }

    if (msg.type === 'adaptive-crop') {
      peer.remoteAdaptiveCrop = sanitizeCropNormRect(msg.cropNormRect);
      const meta = {
        outWidth: Number(msg.outWidth) || 0,
        outHeight: Number(msg.outHeight) || 0,
      };
      this.callbacks.onAdaptiveCrop?.(peer.id, peer.remoteAdaptiveCrop, meta);
      this.callbacks.onRemoteAdaptiveCrop?.(peer.id, peer.remoteAdaptiveCrop, meta);
      return;
    }

    if (msg.type === 'wp-load' || msg.type === 'wp-sync' || msg.type === 'wp-stop') {
      if (msg.type === 'wp-load' && (msg.mode === 'url' || typeof msg.url === 'string')) {
        const check = validateWatchPartyUrl(msg.url);
        if (!check.ok) return;
        this.callbacks.onWatchPartyMessage?.({ ...msg, url: check.url }, peer.id, peer.name);
        return;
      }
      this.callbacks.onWatchPartyMessage?.(msg, peer.id, peer.name);
      return;
    }

    if (msg.type === 'laser-ping' || msg.type === 'draw-stroke' ||
        msg.type === 'tactical-text' ||
        msg.type === 'draw-clear' || msg.type === 'tactical-policy') {
      return receiveTactical(this, peer, msg);
    }

    if (msg.type === 'personal-host-status') {
      if (peer.id !== this.roomOwnerPeerId) return;
      peer.personalHostAvailable = Boolean(msg.available);
      this.callbacks.onPersonalHostStatus?.(peer.id, peer.personalHostAvailable);
      return;
    }

    if (msg.type === 'active-game') {
      const exe = typeof msg.exe === 'string' && msg.exe.trim() ? msg.exe.trim().toLowerCase().slice(0, 64) : null;
      const label = typeof msg.label === 'string' && msg.label.trim() ? msg.label.trim().slice(0, 40) : null;
      this.callbacks.onRemoteActiveGame?.(peer.id, { exe, label });
      return;
    }

    if (msg.type === 'personal-auth-challenge-reply') {
      if (peer.id !== this.roomOwnerPeerId) return;
      this.callbacks.onPersonalAuthChallengeReply?.(peer.id, {
        ok: msg.ok !== false,
        challengeId: typeof msg.challengeId === 'string' ? msg.challengeId : '',
        nonceHex: typeof msg.nonceHex === 'string' ? msg.nonceHex : '',
        saltHex: typeof msg.saltHex === 'string' ? msg.saltHex : '',
        iterations: Number(msg.iterations) || undefined,
        reason: typeof msg.reason === 'string' ? msg.reason : '',
        lockedOut: Boolean(msg.lockedOut),
        lockoutRemainingSecs: Number(msg.lockoutRemainingSecs || 0),
      });
      return;
    }

    if (msg.type === 'personal-auth-result') {
      if (peer.id !== this.roomOwnerPeerId) return;
      this.callbacks.onPersonalAuthResult?.(peer.id, {
        ok: Boolean(msg.ok),
        reason: typeof msg.reason === 'string' ? msg.reason : '',
        lockedOut: Boolean(msg.lockedOut),
        lockoutRemainingSecs: Number(msg.lockoutRemainingSecs || 0),
        failedAttempts: Number(msg.failedAttempts || 0),
        maxAttempts: Number(msg.maxAttempts || 5),
        allowRemoteStart: msg.allowRemoteStart !== false,
      });
      return;
    }

    if (msg.type === 'personal-ops-res') {
      if (peer.id !== this.roomOwnerPeerId) return;
      const reqId = typeof msg.reqId === 'string' ? msg.reqId : '';
      const entry = this._personalOpPending?.get(reqId);
      if (entry) {
        this._personalOpPending.delete(reqId);
        clearTimeout(entry.timer);
        entry.resolve(msg.result && typeof msg.result === 'object' ? msg.result : { ok: false });
      }
      return;
    }

    if (msg.type === 'voice-activity') {
      const next = !peer.remoteMicMuted && Boolean(msg.speaking);
      const changed = Boolean(peer.speaking) !== next;
      peer.speaking = next;
      if (changed) {
        this.callbacks.onPeerSpeakingChanged?.(peer.id, next);
      }
    }
  }

  async _handleRemoteDescription(peer, description) {
    const pc = peer.pc;
    if (!pc || peer.closed || !description) return;

    const readyForOffer =
      !peer.makingOffer &&
      (pc.signalingState === 'stable' || peer.isSettingRemoteAnswerPending);
    const offerCollision = description.type === 'offer' && !readyForOffer;
    peer.ignoreOffer = !peer.polite && offerCollision;
    if (peer.ignoreOffer) return;

    if (offerCollision && peer.polite && pc.signalingState === 'have-local-offer') {
      try {
        await pc.setLocalDescription({ type: 'rollback' });
      } catch {}
    }

    try {
      peer.isSettingRemoteAnswerPending = description.type === 'answer';
      try {
        await pc.setRemoteDescription(description);
        this._applyReceiverDelays(peer);
      } finally {
        peer.isSettingRemoteAnswerPending = false;
      }
      peer.ignoreOffer = false;

      await peer.ice.flush();

      if (description.type === 'offer') {
        const answer = await pc.createAnswer();
        const tuned = { type: answer.type, sdp: tuneOpusSdp(answer.sdp) };
        await pc.setLocalDescription(tuned);
        this._publishSignal({
          type: 'description',
          to: peer.id,
          description: pc.localDescription,
        });
      }
    } catch {}
  }

  _maybeEscalateToRelay(peer, reason) {
    if (peer.closed || peer.relayEscalated) return;
    const st = peer.pc.iceConnectionState;
    if (st === 'connected' || st === 'completed' || st === 'closed') return;

    if (!this.turnServers.length) {
      if (!peer.remoteRelay && (reason === 'ice_failed' || reason === 'retry')) {
        if (peer.warnedNoRelay) return;
        peer.warnedNoRelay = true;
        this.callbacks.onP2pBlockedNoTurn?.(peer.id, peer.name);
      }
      return;
    }

    try {
      enableRelay(peer, this._buildIceServers(true));
    } catch {
      this.callbacks.onRelayFailed?.(peer.id, peer.name);
      return false;
    }
    this.callbacks.onRelayEscalated?.(peer.id, peer.name);
    return true;
  }

  // -------------------- Mídia Remota & Mixer Web Audio 0–300% --------------------

  _setAutoplayBlocked(blocked) {
    const next = Boolean(blocked);
    if (this.autoplayBlocked === next) return;
    this.autoplayBlocked = next;
    this.callbacks.onAutoplayBlocked?.(next);
  }

  _ensureAudioCtx() {
    if (!this.audioCtx) {
      const AC =
        (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
        (typeof globalThis !== 'undefined' && globalThis.AudioContext) ||
        null;
      if (!AC) return null;
      try {
        this.audioCtx = new AC({ latencyHint: 'playback' });
      } catch {
        this.audioCtx = new AC();
      }
      this.audioCtx.addEventListener?.('statechange', () => {
        if (this.audioCtx?.state === 'running') {
          this._setAutoplayBlocked(false);
          for (const ch of this.audioChannels.values()) {
            ch._applyGain();
          }
        }
      });
    }

    if (this.audioCtx.state === 'suspended') {
      try {
        const res = this.audioCtx.resume();
        if (res && typeof res.then === 'function') {
          res
            .then(() => {
              if (this.audioCtx && this.audioCtx.state !== 'running') {
                this._setAutoplayBlocked(true);
              } else {
                this._setAutoplayBlocked(false);
              }
            })
            .catch(() => {
              this._setAutoplayBlocked(true);
            });
        }
      } catch {
        this._setAutoplayBlocked(true);
      }
      // Se continua suspended imediatamente, sinaliza para a UI oferecer o botão "Ativar Som".
      if (this.audioCtx.state === 'suspended') {
        this._setAutoplayBlocked(true);
      }
    }

    return this.audioCtx;
  }

  _ensureAudioSink() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (!this.audioSink) {
      const sink = document.createElement('audio');
      sink.muted = true;
      sink.autoplay = true;
      sink.playsInline = true;
      sink.setAttribute('playsinline', '');
      sink.hidden = true;
      if (typeof MediaStream !== 'undefined') {
        sink.srcObject = new MediaStream();
      }
      document.body.appendChild(sink);
      this.audioSink = sink;
    }
    return this.audioSink;
  }

  _attachToSink(track) {
    if (!track) return;
    const sink = this._ensureAudioSink();
    if (!sink) return;
    const stream = sink.srcObject;
    if (stream && typeof stream.getAudioTracks === 'function' && !stream.getAudioTracks().includes(track)) {
      stream.addTrack(track);
    }
    try {
      const p = sink.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err?.name === 'NotAllowedError' || err?.name === 'AbortError' || this.audioCtx?.state === 'suspended') {
            this._setAutoplayBlocked(true);
          }
        });
      }
    } catch {
      this._setAutoplayBlocked(true);
    }
  }

  _detachFromSink(track) {
    if (!track) return;
    const stream = this.audioSink?.srcObject;
    if (stream && typeof stream.getAudioTracks === 'function' && stream.getAudioTracks().includes(track)) {
      stream.removeTrack(track);
    }
  }

  /**
   * Desbloqueia áudio após gesto do usuário (botão "Ativar Som" em bloqueio de autoplay).
   */
  async unlockAudio() {
    let blocked = false;
    const ctx = this.audioCtx || this._ensureAudioCtx();
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        blocked = true;
      }
    }
    if (ctx && ctx.state !== 'running') {
      blocked = true;
    }

    if (this.audioSink) {
      try {
        await this.audioSink.play();
      } catch (err) {
        if (err?.name === 'NotAllowedError') {
          blocked = true;
        }
      }
    }

    for (const ch of this.audioChannels.values()) {
      ch._applyGain();
    }

    this._setAutoplayBlocked(blocked);
    return { unlocked: !blocked, state: ctx?.state || 'none' };
  }

  setStreamVolume(pct) {
    this.streamVolumePct = Math.max(0, Math.min(300, Number(pct) || 0));
    for (const [key, ch] of this.audioChannels.entries()) {
      if (key.endsWith(':stream')) {
        ch.setVolume(this.streamVolumePct);
      }
    }
  }

  setStreamMuted(muted) {
    this.streamMuted = Boolean(muted);
    for (const [key, ch] of this.audioChannels.entries()) {
      if (key.endsWith(':stream')) {
        ch.setMuted(this.streamMuted);
      }
    }
  }

  setStreamBoost(enabled) {
    const next = Boolean(enabled);
    if (this.streamBoostEnabled === next) return;
    this.streamBoostEnabled = next;
    for (const [key, ch] of this.audioChannels.entries()) {
      if (key.endsWith(':stream')) {
        ch.setBoost(this.streamBoostEnabled);
      }
    }
  }

  setVoiceMix(volumePct, muted) {
    this.voiceVolumePct = Math.max(0, Math.min(300, Number(volumePct) || 0));
    this.voicesMuted = Boolean(muted);
    for (const id of this.peers.keys()) applyVoicePlayback(this, id);
  }

  setPeerVoiceVolume(peerId, pct, muted) {
    const prev = this.peerVoicePrefs.get(peerId) || { volumePct: 100, muted: false };
    const next = {
      volumePct: pct === undefined ? prev.volumePct : Math.max(0, Math.min(300, Number(pct) || 0)),
      muted: muted === undefined ? prev.muted : Boolean(muted),
    };
    this.peerVoicePrefs.set(peerId, next);

    applyVoicePlayback(this, peerId);
  }

  setDeafened(deafened) {
    this.deafened = Boolean(deafened);
    for (const ch of this.audioChannels.values()) {
      ch.setDeafened(this.deafened);
    }
  }

  _promoteMatchingStreamAudio(peer, streamId) {
    if (!peer || !streamId || !peer.audioByTrackId) return;
    for (const entry of peer.audioByTrackId.values()) {
      if (entry.streamId !== streamId || entry.isStreamAudio) continue;
      const oldKey = entry.key;
      const newKey = `${peer.id}:stream`;
      entry.isStreamAudio = true;
      setReceiverDelay(entry.receiver, this._gameVideoActive(peer), true);
      entry.key = newKey;

      if (this.audioChannels.get(oldKey) === entry.ch) {
        this.audioChannels.delete(oldKey);
      }
      const prevStream = this.audioChannels.get(newKey);
      if (prevStream && prevStream !== entry.ch) {
        prevStream.destroy();
      }
      this.audioChannels.set(newKey, entry.ch);
      entry.ch.setDeafened(this.deafened);
      entry.ch.setVolume(this.streamVolumePct);
      entry.ch.setMuted(this.streamMuted);
      entry.ch.setBoost(this.streamBoostEnabled);

      const voiceKey = `${peer.id}:voice`;
      if (!this.audioChannels.has(voiceKey)) {
        for (const other of peer.audioByTrackId.values()) {
          if (!other.isStreamAudio && other.ch) {
            this.audioChannels.set(voiceKey, other.ch);
            applyVoicePlayback(this, peer.id);
            break;
          }
        }
      }
    }
  }

  _gameVideoActive(peer) {
    return !peer.closed && peer.gameVideoEnabled !== false && peer.remoteProfile !== 'cinema';
  }

  _applyReceiverDelays(peer) {
    const enabled = this._gameVideoActive(peer);
    for (const receiver of [...(peer.pc?.getReceivers?.() || []), ...(peer.nativeRx?.pc.getReceivers() || [])]) {
      const audio = peer.audioByTrackId?.get(receiver.track?.id);
      setReceiverDelay(receiver, enabled, audio?.isStreamAudio, peer.stats);
    }
  }

  _setVideoMode(peer, profile, enabled = peer.gameVideoEnabled) {
    const next = profile === 'cinema' ? 'cinema' : 'coop';
    if (peer.remoteProfile === next && peer.gameVideoEnabled === enabled) return;
    peer.remoteProfile = next;
    peer.gameVideoEnabled = enabled;
    this._resetVideoSamples(peer);
    this._applyReceiverDelays(peer);
    this._refreshPadGrant();
    const entry = this.remoteStreamsByPeer.get(peer.id);
    if (entry && entry.profile !== next) {
      entry.profile = next;
      this.callbacks.onRemoteStreamsChanged?.(this.getRemoteStreams(), this.focusedRemotePeerId);
    }
  }

  _handleRemoteTrack(peer, ev, nativeDisplay = false) {
    if (peer.closed) return;
    const track = ev.track;
    const stream =
      ev.streams?.[0] ||
      (typeof MediaStream !== 'undefined'
        ? new MediaStream([track])
        : {
            id: `stream-${peer.id}-${track?.id || '0'}`,
            getVideoTracks: () => (track?.kind === 'video' ? [track] : []),
          });

    if (track.kind === 'video') {
      setReceiverDelay(ev.receiver, this._gameVideoActive(peer));
      if (track !== peer.remoteVideoTrack) this._resetVideoSamples(peer);
      const videoStream = typeof MediaStream !== 'undefined' ? new MediaStream([track]) : stream;
      peer.remoteVideoTrack = track;
      peer.remoteVideoStream = videoStream;
      peer.remoteVideoStreamIds.add(stream.id);
      this._promoteMatchingStreamAudio(peer, stream.id);

      if (!this.remoteStreamsByPeer.has(peer.id) && this.remoteStreamsByPeer.size >= MAX_MULTIVIEW_STREAMS) {
        let victimId = null;
        let oldestTs = Infinity;
        for (const [id, entry] of this.remoteStreamsByPeer.entries()) {
          if (id === this.focusedRemotePeerId) continue;
          if ((entry.addedAt || 0) < oldestTs) {
            oldestTs = entry.addedAt || 0;
            victimId = id;
          }
        }
        if (victimId) this.remoteStreamsByPeer.delete(victimId);
      }

      const existingEntry = this.remoteStreamsByPeer.get(peer.id);
      this.remoteStreamsByPeer.set(peer.id, {
        peerId: peer.id,
        peerName: peer.name,
        stream: videoStream,
        track,
        profile: peer.remoteProfile || 'coop',
        addedAt: existingEntry ? existingEntry.addedAt : Date.now(),
      });

      if (!this.focusedRemotePeerId || !this.remoteStreamsByPeer.has(this.focusedRemotePeerId)) {
        this.focusedRemotePeerId = peer.id;
      }

      peer.streamStopped = false;
      this._refreshPadGrant();
      this.callbacks.onRemoteStreamsChanged?.(this.getRemoteStreams(), this.focusedRemotePeerId);
      if (this.focusedRemotePeerId === peer.id) {
        this.callbacks.onRemoteVideoTrack?.(peer.id, peer.name, videoStream);
      }

      if (typeof track.addEventListener === 'function') {
        track.addEventListener('ended', () => {
          peer.remoteVideoStreamIds.delete(stream.id);
          this._removeRemoteVideoStream(peer.id, track);
        });
      }
      return;
    }

    if (track.kind === 'audio') {
      const isStreamAudio = nativeDisplay ||
        (typeof stream.getVideoTracks === 'function' && stream.getVideoTracks().length > 0) ||
        peer.remoteVideoStreamIds.has(stream.id) ||
        Boolean(peer.remoteDisplayStreamId && stream.id === peer.remoteDisplayStreamId);
      setReceiverDelay(ev.receiver, this._gameVideoActive(peer), isStreamAudio);

      const key = `${peer.id}:${isStreamAudio ? 'stream' : 'voice'}`;
      const prev = this.audioChannels.get(key);
      const prevEntry = prev
        ? Array.from(peer.audioByTrackId.values()).find((e) => e.ch === prev)
        : null;
      if (prev && (!prevEntry || prevEntry.streamId === stream.id || isStreamAudio)) {
        prev.destroy();
        if (prevEntry) peer.audioByTrackId.delete(prevEntry.trackId);
      } else if (prev) {
        // O vídeo pode chegar depois. Nenhuma faixa sem controle pode ficar audível.
        prev.setMuted(true);
      }

      try {
        const ctx = this._ensureAudioCtx();
        if (!ctx) return;
        const ch = new GuestAudioChannel(ctx, track, {
          attachToSink: (t) => this._attachToSink(t),
          detachFromSink: (t) => this._detachFromSink(t),
          boostEnabled: isStreamAudio ? this.streamBoostEnabled : false,
        });
        ch.setDeafened(this.deafened);
        if (isStreamAudio) {
          ch.setVolume(this.streamVolumePct);
          ch.setMuted(this.streamMuted);
          ch.setBoost(this.streamBoostEnabled);
        }
        const entry = {
          trackId: track.id,
          receiver: ev.receiver,
          streamId: stream.id,
          isStreamAudio,
          ch,
          key,
        };
        peer.audioByTrackId.set(track.id, entry);
        this.audioChannels.set(key, ch);
        if (!isStreamAudio) applyVoicePlayback(this, peer.id);

        if (typeof track.addEventListener === 'function') {
          track.addEventListener('ended', () => {
            if (peer.audioByTrackId.get(track.id) !== entry) return;
            peer.audioByTrackId.delete(track.id);
            if (this.audioChannels.get(entry.key) === ch) {
              this.audioChannels.delete(entry.key);
            }
            ch.destroy();
          });
        }
      } catch {}
    }
  }

  _removeRemoteVideoStream(peerId, expectedTrack = null) {
    const entry = this.remoteStreamsByPeer.get(peerId);
    if (!entry) return false;
    if (expectedTrack && entry.track && entry.track !== expectedTrack) return false;
    this.remoteStreamsByPeer.delete(peerId);
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.streamStopped = true;
      this._resetVideoSamples(peer);
    }
    this.callbacks.onRemoteVideoRemoved?.(peerId);

    if (this.focusedRemotePeerId === peerId) {
      const next = this.remoteStreamsByPeer.values().next().value || null;
      this.focusedRemotePeerId = next ? next.peerId : null;
      if (next) {
        this.callbacks.onRemoteVideoTrack?.(next.peerId, next.peerName, next.stream);
      }
    }
    this._refreshPadGrant();
    this.callbacks.onRemoteStreamsChanged?.(this.getRemoteStreams(), this.focusedRemotePeerId);
    return true;
  }

  getRemoteStreams() {
    return Array.from(this.remoteStreamsByPeer.values()).map((entry) => ({
      peerId: entry.peerId,
      peerName: entry.peerName,
      stream: entry.stream,
      profile: entry.profile,
      focused: entry.peerId === this.focusedRemotePeerId,
    }));
  }

  focusStream(peerId) {
    const entry = this.remoteStreamsByPeer.get(peerId);
    if (!entry) return false;
    if (this.focusedRemotePeerId !== peerId) {
      this.setVideoRenderDelay(this.focusedRemotePeerId, null);
      this._resetVideoSamples(this.peers.get(peerId));
      this.focusedRemotePeerId = peerId;
    }
    this._refreshPadGrant();
    this.callbacks.onRemoteStreamsChanged?.(this.getRemoteStreams(), this.focusedRemotePeerId);
    this.callbacks.onRemoteVideoTrack?.(entry.peerId, entry.peerName, entry.stream);
    return true;
  }

  // -------------------- Microfone Opcional + Voice Activity --------------------

  async enableMic() {
    if (this.localVoiceStream) {
      this.setMicMuted(false);
      return { active: true, muted: this.micMuted };
    }
    if (this._micRequest) return { active: false, muted: true, pending: true };
    const request = this._captureGuestMic();
    this._micRequest = request;
    this.callbacks.onMicStateChanged?.({ active: false, muted: true, pending: true });
    let stream;
    try {
      stream = await request;
    } catch (error) {
      if (request !== this._micRequest) return { active: false, muted: true };
      this.stopMic();
      throw error;
    }
    // Uma permissão atrasada não pode reabrir a voz após mutar ou sair da sala.
    if (request !== this._micRequest) {
      for (const t of stream.getTracks()) t.stop();
      return { active: false, muted: true };
    }
    this._micRequest = null;
    const tracks = stream.getAudioTracks().filter(t => t.readyState !== 'ended');
    if (!tracks.length) {
      this.stopMic();
      throw new Error('Nenhum microfone disponível.');
    }
    for (const track of tracks) {
      try { track.contentHint = 'speech'; } catch {}
      track.addEventListener?.('ended', () => {
        if (this.localVoiceStream === stream) this.stopMic();
      }, { once: true });
    }
    this.localVoiceStream = stream;
    this.setMicMuted(false);
    this._startMicMonitor(stream);
    return { active: true, muted: false };
  }

  async _captureGuestMic() {
    const getUserMedia =
      this._getUserMediaImpl ||
      (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia
        ? (c) => navigator.mediaDevices.getUserMedia(c)
        : null);

    if (!getUserMedia) {
      throw new Error('Captura de microfone indisponível neste navegador.');
    }

    return getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  }

  async toggleMic() {
    if (!this._micRequest && this.micMuted) return this.enableMic();
    this.stopMic();
    return { active: false, muted: true };
  }

  setMicMuted(muted) {
    if (muted) this._micRequest = null;
    this.micMuted = Boolean(muted || !this.localVoiceStream);
    if (this.localVoiceStream) {
      for (const track of this.localVoiceStream.getAudioTracks()) {
        track.enabled = !this.micMuted;
      }
    }
    for (const peer of this.peers.values()) this._attachVoiceToPeer(peer);
    this.broadcastControl({ type: 'voice-muted', muted: this.micMuted });
    if (this.micMuted && this.localSpeaking) {
      this._setLocalSpeaking(false);
    }
    this.callbacks.onMicStateChanged?.({
      active: Boolean(this.localVoiceStream),
      muted: this.micMuted,
      speaking: this.localSpeaking,
    });
    return this.micMuted;
  }

  stopMic() {
    const stream = this.localVoiceStream;
    this.localVoiceStream = null;
    for (const track of stream?.getTracks() ?? []) {
      track.enabled = false;
      track.stop();
    }
    this.setMicMuted(true);
    this._stopMicMonitor();
  }

  _attachVoiceToPeer(peer) {
    return syncVoiceSender(peer, this.localVoiceStream, this.micMuted).catch(() => {});
  }

  _startMicMonitor(stream) {
    this._stopMicMonitor();
    try {
      const ctx = this._ensureAudioCtx();
      if (!ctx || typeof ctx.createMediaStreamSource !== 'function' || typeof ctx.createAnalyser !== 'function') {
        return;
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);

      this._micSource = source;
      this._micAnalyser = analyser;
      this._micAnalyserBuf = new Float32Array(analyser.fftSize);
      this._micAnalyserByteBuf = new Uint8Array(analyser.fftSize);

      this._micVadTimer = globalThis.setInterval(() => {
        this._sampleMicActivity();
      }, MIC_VAD_POLL_MS);
    } catch {}
  }

  _stopMicMonitor() {
    if (this._micVadTimer !== null) {
      globalThis.clearInterval(this._micVadTimer);
      this._micVadTimer = null;
    }
    if (this._micSource) {
      try {
        this._micSource.disconnect();
      } catch {}
      this._micSource = null;
    }
    if (this._micAnalyser) {
      try {
        this._micAnalyser.disconnect();
      } catch {}
      this._micAnalyser = null;
    }
    this._micAnalyserBuf = null;
    this._micAnalyserByteBuf = null;
    this._micSpeakingHoldUntil = 0;
  }

  _sampleMicActivity() {
    if (!this._micAnalyser || !this.localVoiceStream || this.micMuted) {
      this._setLocalSpeaking(false);
      return;
    }

    let rms = 0;
    if (typeof this._micAnalyser.getFloatTimeDomainData === 'function' && this._micAnalyserBuf) {
      this._micAnalyser.getFloatTimeDomainData(this._micAnalyserBuf);
      let sumSq = 0;
      for (let i = 0; i < this._micAnalyserBuf.length; i += 1) {
        const s = this._micAnalyserBuf[i];
        sumSq += s * s;
      }
      rms = Math.sqrt(sumSq / this._micAnalyserBuf.length);
    } else if (this._micAnalyserByteBuf) {
      this._micAnalyser.getByteTimeDomainData(this._micAnalyserByteBuf);
      let sumSq = 0;
      for (let i = 0; i < this._micAnalyserByteBuf.length; i += 1) {
        const s = (this._micAnalyserByteBuf[i] - 128) / 128;
        sumSq += s * s;
      }
      rms = Math.sqrt(sumSq / this._micAnalyserByteBuf.length);
    }

    const db = rms > 1e-5 ? 20 * Math.log10(rms) : MIC_FLOOR_DB;
    const now = this._now();
    if (db >= MIC_SPEAKING_THRESHOLD_DB) {
      this._micSpeakingHoldUntil = now + MIC_SPEAKING_HOLD_MS;
      this._setLocalSpeaking(true);
    } else if (now >= this._micSpeakingHoldUntil) {
      this._setLocalSpeaking(false);
    }
  }

  _setLocalSpeaking(speaking) {
    const next = Boolean(speaking);
    if (this.localSpeaking === next) return;
    this.localSpeaking = next;
    this.broadcastControl({ type: 'voice-activity', speaking: next });
    this.callbacks.onLocalSpeakingChanged?.(next);
    this.callbacks.onMicStateChanged?.({
      active: Boolean(this.localVoiceStream),
      muted: this.micMuted,
      speaking: next,
    });
  }

  // -------------------- Controle, Chat, Apontador Laser & Watch-Party --------------------

  _refreshPadGrant() {
    const peer = this.peers.get(this.roomOwnerPeerId);
    const next = this._joined && peer && !peer.closed && !peer.interrupted &&
      !peer.curtain && !peer.streamStopped && peer.remoteProfile !== 'cinema' &&
      (!this.focusedRemotePeerId || this.focusedRemotePeerId === peer.id) &&
      peer.controlDc?.readyState === 'open' &&
      (usesNativeHid(peer) ? nativeHidReady(peer) ||
        (peer.nativeStream && peer.nativeRx && !peer.nativeRx.wasReady && peer.nativeRx.enabled !== false)
        : peer.hidDc?.readyState === 'open')
      ? peer.padGrant || null : null;
    const prev = this.padGrant;
    const padChanged = !(prev === next || (prev && next && prev.peerId === next.peerId && prev.slot === next.slot &&
        prev.role === next.role && prev.kind === next.kind && prev.epoch === next.epoch));
    if (padChanged) {
      this.releasePad();
      this.padGrant = next;
      this.callbacks.onPadGrant?.(next);
    }

    const canHid = Boolean(
      this._joined && peer && !peer.closed && !peer.interrupted &&
      !peer.curtain && !peer.streamStopped && peer.remoteProfile !== 'cinema' &&
      (!this.focusedRemotePeerId || this.focusedRemotePeerId === peer.id) &&
      peer.controlDc?.readyState === 'open' &&
      (usesNativeHid(peer) ? nativeHidReady(peer) : peer.hidDc?.readyState === 'open')
    );
    const nextInput = canHid && peer.inputGrant && (peer.inputGrant.mouse || peer.inputGrant.keyboard)
      ? { peerId: peer.id, mouse: Boolean(peer.inputGrant.mouse), keyboard: Boolean(peer.inputGrant.keyboard), epoch: peer.inputGrant.epoch }
      : null;
    const prevInput = this.inputGrant;
    const inputChanged = !(prevInput === nextInput || (prevInput && nextInput &&
      prevInput.peerId === nextInput.peerId && prevInput.mouse === nextInput.mouse &&
      prevInput.keyboard === nextInput.keyboard && prevInput.epoch === nextInput.epoch));
    if (inputChanged) {
      if (!nextInput || (prevInput && (!nextInput.mouse && prevInput.mouse || !nextInput.keyboard && prevInput.keyboard))) {
        this.releaseAllInputs();
      }
      this.inputGrant = nextInput;
      this.callbacks.onInputGrant?.(nextInput);
    }
  }

  _heldInputKey(event) {
    if (event?.KeyScan && Number.isInteger(event.KeyScan.scancode) &&
        event.KeyScan.scancode >= 0 && event.KeyScan.scancode <= 255) {
      return `k:${event.KeyScan.scancode}:${Boolean(event.KeyScan.extended)}`;
    }
    if (event?.MouseButton && ['Left', 'Right', 'Middle', 'X1', 'X2'].includes(event.MouseButton.button)) {
      return `m:${event.MouseButton.button}`;
    }
    return null;
  }

  sendInputEvent(event) {
    if (!event || typeof event !== 'object' || Object.keys(event).length !== 1) return false;
    const peer = this.peers.get(this.roomOwnerPeerId);
    if (!peer || peer.closed || peer.interrupted || peer.streamStopped || peer.controlDc?.readyState !== 'open') return false;
    const inputKey = this._heldInputKey(event);
    const releasing = Boolean(inputKey && (event.KeyScan || event.MouseButton).pressed === false);
    const grant = peer.inputGrant;
    if (!releasing) {
      if (peer.curtain || peer.remoteProfile === 'cinema') return false;
      if (event.KeyScan && !grant?.keyboard) return false;
      if ((event.MouseButton || event.MouseMoveAbs || event.MouseMoveRel || event.MouseWheel) && !grant?.mouse) return false;
    }
    const inputSeq = (peer.inputTxSeq || 0) + 1;
    peer.inputTxSeq = inputSeq;
    let sent = false;
    if (usesNativeHid(peer)) {
      sent = sendNativeInput(peer, event, inputSeq, releasing);
    } else {
      if (peer.hidDc?.readyState === 'open') {
        try {
          peer.hidDc.send(JSON.stringify({ op: 'input', event, inputSeq }));
          sent = true;
        } catch {}
      }
      if (releasing) {
        const confirmed = this.sendControlToPeer(peer.id, { type: 'input-release', inputSeq, event });
        sent = sent || confirmed;
      }
    }
    if (sent && inputKey) {
      if ((event.KeyScan || event.MouseButton).pressed) peer.heldInputs.set(inputKey, event);
      else peer.heldInputs.delete(inputKey);
    }
    return sent;
  }

  releaseAllInputs() {
    const peer = this.peers.get(this.roomOwnerPeerId);
    if (!peer?.heldInputs?.size) return 0;
    const list = [...peer.heldInputs.values()];
    peer.heldInputs.clear();
    let count = 0;
    for (const held of list) {
      const kind = held.KeyScan ? 'KeyScan' : 'MouseButton';
      if (this.sendInputEvent({ [kind]: { ...held[kind], pressed: false } })) count++;
    }
    return count;
  }

  sendPersonalAuthChallenge() {
    const id = this.roomOwnerPeerId;
    if (!id) return false;
    return this.sendControlToPeer(id, { type: 'personal-auth-challenge' });
  }

  sendPersonalAuthVerify({ challengeId, proofHex } = {}) {
    const id = this.roomOwnerPeerId;
    if (!id || !challengeId || !proofHex) return false;
    return this.sendControlToPeer(id, {
      type: 'personal-auth-verify',
      challengeId: String(challengeId).trim(),
      proofHex: String(proofHex).trim(),
    });
  }

  sendPersonalRemoteStart(profile = 'coop') {
    const id = this.roomOwnerPeerId;
    if (!id) return false;
    return this.sendControlToPeer(id, {
      type: 'personal-remote-start',
      profile: profile === 'cinema' ? 'cinema' : 'coop',
    });
  }

  sendPersonalOp(op, payload = {}) {
    const id = this.roomOwnerPeerId;
    if (!id || !op) return Promise.resolve({ ok: false, error: 'Host indisponível.' });
    this._personalOpPending ??= new Map();
    const reqId = `pop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._personalOpPending.delete(reqId);
        resolve({ ok: false, error: 'O PC demorou para responder.' });
      }, 12000);
      this._personalOpPending.set(reqId, { resolve, timer });
      const sent = this.sendControlToPeer(id, {
        type: 'personal-ops-req',
        reqId,
        op: String(op),
        ...(payload && typeof payload === 'object' ? payload : {}),
      });
      if (!sent) {
        clearTimeout(timer);
        this._personalOpPending.delete(reqId);
        resolve({ ok: false, error: 'Canal de controle fechado.' });
      }
    });
  }

  // O navegador envia apenas o estado do controle. O daemon do host decide o
  // slot e aplica a divisão de funções, inclusive no modo copiloto.
  sendPadState(raw) {
    this._refreshPadGrant();
    const grant = this.padGrant;
    if (!grant) return false;
    const peer = this.peers.get(grant.peerId);
    const state = sanitizeGamepadState(raw);
    if (isNeutralGamepadState(state)) return this.releasePad();
    peer.padActive = true;
    return this._sendPadFrame(peer, grant, state);
  }

  releasePad() {
    const grant = this.padGrant;
    const peer = grant && this.peers.get(grant.peerId);
    if (!peer?.padActive) return false;
    peer.padActive = false;
    return this._sendPadFrame(peer, grant, NEUTRAL_GAMEPAD_STATE);
  }

  _sendPadFrame(peer, grant, state) {
    if (usesNativeHid(peer)) return sendNativePad(peer, state);
    return transmitPad(peer, state, msg => this.sendControlToPeer(peer.id, msg), { epoch: grant.epoch });
  }

  sendControlToPeer(peerId, msg) {
    const peer = this.peers.get(peerId);
    if (peer?.controlDc?.readyState === 'open') {
      try {
        peer.controlDc.send(JSON.stringify(msg));
        return true;
      } catch {}
    }
    return false;
  }

  broadcastControl(msg) {
    let data;
    try {
      data = JSON.stringify(msg);
    } catch {
      return 0;
    }
    let sent = 0;
    for (const peer of this.peers.values()) {
      if (peer.controlDc?.readyState === 'open') {
        try {
          peer.controlDc.send(data);
          sent += 1;
        } catch {}
      }
    }
    return sent;
  }

  /**
   * Envia mensagem de chat via DataChannel `control` aberto;
   * se nenhum canal `control` estiver aberto ainda, faz fallback cifrado via KH02.
   */
  sendChat(text) {
    const clean = String(text ?? '').trim().slice(0, 400);
    if (!clean || !this._joined) return false;
    if (/^@kami\b/i.test(clean)) {
      return this.sendKami(clean.replace(/^@kami\b[,:]?\s*/i, ''));
    }
    const payload = {
      type: 'chat',
      author: this.displayName,
      text: clean,
      avatarId: this.avatarId,
      ts: Date.now(),
    };
    const sentViaDc = this.broadcastControl(payload);
    if (sentViaDc === 0 && this.rendezvous && !this.roomGate.gated) {
      this._publishSignal(payload);
    }
    return true;
  }

  requestKamiContext() {
    return Boolean(this._joined && this.roomOwnerPeerId && this.sendControlToPeer(this.roomOwnerPeerId, {
      type: 'kami-context-request', room: this.roomCode,
    }));
  }

  sendKami(text) {
    const question = typeof text === 'string' ? text.trim().slice(0, 2000) : '';
    return Boolean(this._joined && question && this.roomOwnerPeerId && this.sendControlToPeer(this.roomOwnerPeerId, {
      type: 'kami-question', room: this.roomCode, kind: 'all', question,
    }));
  }

  /**
   * Envia pulso de Apontador Laser com rate-limit estrito `<= 5/s`.
   * Inclui `x`/`y` e `xNorm`/`yNorm` para interoperabilidade total com o Desktop.
   */
  sendLaserPing(xNorm, yNorm, color = 'amarelo', targetPeerId = null) {
    const nx = Number(xNorm);
    const ny = Number(yNorm);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return false;

    const now = this._now();
    const cutoff = now - 1000;
    while (this._laserTimestamps.length && this._laserTimestamps[0] <= cutoff) {
      this._laserTimestamps.shift();
    }
    if (this._laserTimestamps.length >= LASER_RATE_LIMIT_PER_SEC) {
      return false;
    }
    this._laserTimestamps.push(now);

    return sendTactical(this, {type:'laser-ping',xNorm:nx,yNorm:ny,
      color:sanitizeLaserColor(color,this.localPeerId), targetPeerId:targetPeerId || this.focusedRemotePeerId});
  }

  sendTacticalText(data = {}) {
    return sendTactical(this, {
      ...data,
      type: 'tactical-text',
      color: sanitizeLaserColor(data?.color, this.localPeerId),
      targetPeerId: data?.targetPeerId || this.focusedRemotePeerId || null,
    });
  }

  /**
   * Envia confirmação `wp-ready` de Watch-Party pelo DataChannel `control`.
   */
  sendWatchPartyReady(payload = {}) {
    const body = payload && typeof payload === 'object' ? { ...payload } : {};
    body.type = 'wp-ready';
    if (!body.sentAt) body.sentAt = Date.now();
    return this.broadcastControl(body) > 0;
  }

  // -------------------- Estatísticas Reais (`getStats()`) --------------------

  _resetVideoSamples(peer) {
    if (!peer) return;
    peer.previousVideoStats = new Map();
    peer.renderMs = null;
    peer.renderAt = null;
    peer.lastFeedbackAt = null;
  }

  // O relógio de apresentação vem do elemento <video> em foco. Um valor nulo
  // significa que o navegador não forneceu uma marca de captura comparável.
  setVideoRenderDelay(peerId, ms) {
    const peer = this.peers.get(peerId);
    if (!peer || peer.closed) return;
    const valid = this.focusedRemotePeerId === peerId && !peer.interrupted &&
      Number.isFinite(ms) && ms >= 0 && ms <= 60000;
    peer.renderMs = valid ? ms : null;
    peer.renderAt = valid ? this._now() : null;
  }

  async _pollAllPeerStats() {
    await Promise.all(Array.from(this.peers.values(), peer => this._pollPeerStats(peer)));
  }

  async _pollPeerStats(peer) {
    if (!peer?.pc || peer.closed || peer.interrupted || peer.statsPending ||
        peer.pc.connectionState === 'closed' || typeof peer.pc.getStats !== 'function') return;
    peer.statsPending = true;
    const previous = peer.previousVideoStats;
    try {
      const rx = peer.nativeRx;
      const report = await (rx?.pc || peer.pc).getStats();
      // Uma interrupção ou mudança de trilha durante o await invalida o relatório.
      if (peer.closed || peer.interrupted || this.peers.get(peer.id) !== peer ||
          previous !== peer.previousVideoStats) return;
      const track = this.remoteStreamsByPeer.get(peer.id)?.track;
      const { stats, current, sampled } = readReceiverStats(report, previous, track);
      const now = this._now();
      if (rx && rx === peer.nativeRx && !peer.curtain && !peer.streamStopped && !globalThis.document?.hidden) {
        checkNativeDecode(rx, report, now);
      }
      stats.focused = peer.id === this.focusedRemotePeerId;
      stats.videoActive = Boolean(track && track.readyState !== 'ended' && !peer.streamStopped);
      stats.gameVideoEnabled = this._gameVideoActive(peer);
      stats.renderMs = stats.focused && stats.videoActive && Number.isFinite(peer.renderAt) &&
        now >= peer.renderAt && now - peer.renderAt <= RENDER_SAMPLE_TTL_MS ? peer.renderMs : null;
      peer.previousVideoStats = current;
      peer.route = stats.route;
      peer.stats = stats;
      this._applyReceiverDelays(peer);
      // Não ocupar o canal de entrada em congestionamento nem adaptar a imagem
      // a partir de uma aba em segundo plano ou de uma trilha fora de foco.
      if (sampled && stats.focused && stats.videoActive && stats.gameVideoEnabled &&
          this.sendVideoFeedback && !peer.curtain && !track.muted && !globalThis.document?.hidden &&
          peer.controlDc?.readyState === 'open' && !(peer.controlDc.bufferedAmount > 8192) &&
          (peer.lastFeedbackAt == null || now - peer.lastFeedbackAt >= STATS_POLL_MS * 0.9)) {
        if (this.sendControlToPeer(peer.id, videoFeedback(stats))) peer.lastFeedbackAt = now;
      }
      this.callbacks.onPeerStats?.(peer.id, peer.name, stats);
    } catch { /* A conexão pode encerrar enquanto getStats está em andamento. */ }
    finally { peer.statsPending = false; }
  }

  getBestPeerRttMs() {
    let sum = 0;
    let count = 0;
    for (const peer of this.peers.values()) {
      if (peer.closed || peer.pc?.connectionState === 'closed') continue;
      const rtt = Number(peer.stats?.rttMs);
      if (Number.isFinite(rtt) && rtt > 0) {
        sum += rtt;
        count += 1;
      }
    }
    return count > 0 ? Number((sum / count).toFixed(1)) : 0;
  }

  getPeers() {
    return Array.from(this.peers.values()).map((p) => ({
      id: p.id,
      connected: p.pc?.connectionState === 'connected' || p.controlDc?.readyState === 'open',
      interrupted: !!p.interrupted,
      relayAvailable: !!(p.remoteRelay || this.turnServers.length),
      // Na parada nativa a trilha sai antes do último ID de exibição.
      // O callback de remoção já precisa enxergar a sala ociosa.
      streaming: !p.streamStopped && !!(p.remoteDisplayStreamId || p.remoteVideoTrack),
      name: p.name,
      avatarId: p.avatarId,
      route: p.route,
      speaking: Boolean(p.speaking),
      hasVideo: Boolean(p.remoteVideoStream),
      stats: { ...p.stats },
    }));
  }

  // -------------------- Encerramento Limpo --------------------

  _removePeer(remotePeerId, reason = '') {
    this.roomGate.forget(remotePeerId);
    const peer = this.peers.get(remotePeerId);
    if (peer) { closeCameraChannels(peer); this.stageMedia?.closePeer(peer); }
    if (this.roomOwnerPeerId === remotePeerId) {
      this.roomOwnerPeerId = null;
      this._refreshPadGrant();
      this.callbacks.onKamiTyping?.(false);
      this.callbacks.onKamiContext?.();
    }
    if (!peer) return;
    closeNativeReceiver(this, peer);
    peer.closed = true;
    this._resetVideoSamples(peer);
    this._applyReceiverDelays(peer);
    peer.recovery?.clear();
    peer.ice?.clear();
    peer.remoteVideoTrack = null;
    if (peer.p2pTimer !== null) {
      globalThis.clearTimeout(peer.p2pTimer);
      peer.p2pTimer = null;
    }
    this.peers.delete(remotePeerId);

    for (const suffix of ['stream', 'voice']) {
      const k = `${remotePeerId}:${suffix}`;
      const ch = this.audioChannels.get(k);
      if (ch) {
        ch.destroy();
        this.audioChannels.delete(k);
      }
    }
    for (const entry of peer.audioByTrackId.values()) {
      try {
        entry.ch?.destroy();
      } catch {}
    }
    peer.audioByTrackId.clear();

    try {
      peer.pc.close();
    } catch {}

    this._removeRemoteVideoStream(remotePeerId);
    this.callbacks.onPeerLeft?.(remotePeerId, peer.name, reason);
  }

  /**
   * Anuncia `{ type: 'leave' }` no KH02, encerra peers, microfone, AudioContext e rendezvous.
   */
  leave() {
    const wasJoined = this._joined;
    this.releasePad();
    this.releaseAllInputs();
    if (wasJoined && this.rendezvous) {
      try {
        this._publishSignal({ type: 'leave' });
      } catch {}
    }
    this._joined = false;
    this.roomOwnerPeerId = null;
    this._refreshPadGrant();
    this.roomGate.reset();

    if (this._helloTimer !== null) {
      globalThis.clearInterval(this._helloTimer);
      this._helloTimer = null;
    }
    if (this._statsTimer !== null) {
      globalThis.clearInterval(this._statsTimer);
      this._statsTimer = null;
    }

    for (const peerId of [...this.peers.keys()]) {
      this._removePeer(peerId, 'saiu da sala');
    }
    this.stageMedia?.reset();
    this.remoteStreamsByPeer.clear();
    this.focusedRemotePeerId = null;

    this.stopMic();

    if (this.audioSink) {
      try {
        this.audioSink.pause();
        this.audioSink.srcObject = null;
        this.audioSink.remove();
      } catch {}
      this.audioSink = null;
    }

    if (this.audioCtx) {
      try {
        this.audioCtx.close();
      } catch {}
      this.audioCtx = null;
    }

    if (this.rendezvous) {
      try {
        this.rendezvous.stop();
      } catch {}
      this.rendezvous = null;
    }

    this._laserTimestamps.length = 0;
    this.turnServers = [];
    this._setAutoplayBlocked(false);
  }

  destroy() {
    this.leave();
  }
}
