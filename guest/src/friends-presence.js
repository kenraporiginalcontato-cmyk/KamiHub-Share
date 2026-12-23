// KamiHub v1.8.0 — Presença de Amigos em Tempo Real, Pedidos de Amizade,
// Convites de Sala em 1 Clique & Modo Invisível (KH02 sobre MQTT-WSS + BroadcastChannel).
// Construção de DOM 100% segura via createElement/textContent.

import {
  deriveRoomTopic,
  sealEnvelope,
  openEnvelope,
  normalizeRoomCode,
} from './kh02-protocol.js?v=195';
import {
  DEFAULT_WSS_BROKERS,
  DedupeCache,
  encodeMqttConnect,
  encodeMqttSubscribe,
  encodeMqttPublish,
  encodeMqttPingreq,
  decodeRemainingLength,
  resolveLoopbackBrokerOverride,
} from './mqtt-wss.js?v=195';

export const GUEST_FRIEND_CODE_KEY = 'kh.guest.myFriendCode.1';
export const APPEAR_OFFLINE_KEY = 'kh.friends.appearOffline.1';
export const PRESENCE_TTL_MS = 48000;
export const MAX_TRACKED_FRIENDS = 24;

const FRIEND_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_PACKET_BYTES = 1024;
const HEARTBEAT_INTERVAL_MS = 22000;
const EXPIRY_SWEEP_MS = 8000;
const ACTIVITY_DEBOUNCE_MS = 350;
const WHO_REPLY_COOLDOWN_MS = 1000;
const ADD_INBOUND_COOLDOWN_MS = 5000;
const INVITE_INBOUND_COOLDOWN_MS = 5000;
const INVITE_OUTBOUND_COOLDOWN_MS = 6000;
const PING_INTERVAL_MS = 20000;
const INITIAL_BACKOFF_MS = 1200;
const MAX_BACKOFF_MS = 15000;
const MAX_PENDING_PUBLISHES = 48;
const INVITE_TOAST_DEFAULT_MS = 22000;

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const VALID_STATUSES = new Set(['online', 'in_room', 'playing', 'offline']);
const VALID_AVATAR_RE = /^[a-z0-9_-]{1,32}$/i;
const VALID_PROFILE_RE = /^[a-z0-9_-]{1,16}$/i;
const VALID_INVITE_ID_RE = /^[A-Za-z0-9_-]{4,48}$/;
const UNSAFE_TEXT_RE = /[\u0000-\u001f\u007f-\u009f<>\u202a-\u202e\u2066-\u2069]/gu;

// ---------------------------------------------------------------------------
// Helpers puros & testáveis
// ---------------------------------------------------------------------------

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
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function sanitizeText(raw, maxLen) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const cleaned = String(raw)
    .replace(UNSAFE_TEXT_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, maxLen).join('');
}

function sanitizeAvatar(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  return VALID_AVATAR_RE.test(trimmed) ? trimmed : '';
}

function sanitizeProfile(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  return VALID_PROFILE_RE.test(trimmed) ? trimmed : '';
}

function toUint8ArraySafe(buf) {
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  if (ArrayBuffer.isView(buf)) {
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  return null;
}

function getDefaultStorage() {
  try {
    return typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null;
  } catch {
    return null;
  }
}

function cleanHashCandidate(fragment) {
  let frag = String(fragment ?? '').trim();
  const stopIdx = frag.search(/[?&\s]/);
  if (stopIdx >= 0) frag = frag.slice(0, stopIdx);
  frag = frag.replace(/^(?:sala|room|code|amigo|friend)=/i, '');
  frag = frag.replace(/^KAMI[-:_]+/i, '');
  frag = frag.replace(/[\s-]+/g, '');
  return /^[A-Za-z0-9]{6}$/.test(frag) ? frag.toUpperCase() : '';
}

/**
 * Extrai código de amigo/sala de 6 caracteres `[A-Z0-9]{6}` a partir de:
 * `'ab12cd'`, `'#AB12CD'`, `'KAMI-AB12CD'`, `'KAMI:AB12CD'` ou link completo
 * `'https://.../guest/#AB12CD'`. Retorna `''` quando inválido.
 */
export function extractFriendCode(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const s = String(raw).trim();
  if (!s) return '';

  // 1. URL ou fragmento com `#`
  const hashIdx = s.indexOf('#');
  if (hashIdx >= 0) {
    const fromHash = cleanHashCandidate(s.slice(hashIdx + 1));
    if (fromHash) return fromHash;
    if (/^https?:\/\//i.test(s)) return '';
  }

  // URL sem fragmento válido nunca deve capturar pedaços do domínio/caminho
  if (/^https?:\/\//i.test(s)) {
    return '';
  }

  // 2. Código direto ou prefixado (`KAMI-AB12CD`, `KAMI:AB12CD`, `ab-12 cd`)
  const direct = s
    .replace(/^KAMI[-:\s_]+/i, '')
    .replace(/[\s-]+/g, '');
  if (/^[A-Za-z0-9]{6}$/.test(direct)) {
    return direct.toUpperCase();
  }

  // 3. Link completo ou tag `KAMI-XXXXXX` colada junto de uma frase
  const urlMatch = /https?:\/\/[^\s#"'<>]*#([^\s"'<>]+)/i.exec(s);
  if (urlMatch) {
    const fromEmbeddedUrl = cleanHashCandidate(urlMatch[1]);
    if (fromEmbeddedUrl) return fromEmbeddedUrl;
  }

  const kamiTagMatch = /(?:^|[\s(])KAMI[-:]([A-Za-z0-9]{6})(?:$|[\s).,!?])/i.exec(s);
  if (kamiTagMatch) {
    return kamiTagMatch[1].toUpperCase();
  }

  return '';
}

/**
 * Deriva o código de caixa postal de amigos (`'PR' + clean6`, 8 caracteres),
 * criptograficamente isolado dos tópicos de sinalização de sala (6 caracteres).
 */
export function deriveFriendMailboxCode(code6) {
  const clean6 = extractFriendCode(code6);
  if (!clean6) return '';
  return `PR${normalizeRoomCode(clean6)}`;
}

/**
 * Faz o parse de pacotes MQTT 3.1.1 PUBLISH (`0x30`) a partir de um buffer binário,
 * retornando `Array<{ topic: string, payload: Uint8Array }>`.
 */
export function parseMqttTopicFrames(buf) {
  const view = toUint8ArraySafe(buf);
  if (!view || view.length < 2) return [];

  const frames = [];
  let pos = 0;

  while (pos + 2 <= view.length) {
    const header = view[pos];
    const dec = decodeRemainingLength(view, pos + 1);
    if (!dec) break;

    const total = 1 + dec.bytesRead + dec.value;
    if (pos + total > view.length) break;

    const bodyStart = pos + 1 + dec.bytesRead;
    const bodyEnd = pos + total;
    const bodyLen = dec.value;
    const pktType = header & 0xf0;

    if (pktType === 0x30 && bodyLen >= 2) {
      const topicLen = (view[bodyStart] << 8) | view[bodyStart + 1];
      const qos = (header >> 1) & 0x03;
      const headerExtra = qos > 0 ? 2 : 0;
      const payloadOffset = 2 + topicLen + headerExtra;
      if (2 + topicLen <= bodyLen && payloadOffset <= bodyLen) {
        const topic = UTF8_DECODER.decode(view.subarray(bodyStart + 2, bodyStart + 2 + topicLen));
        const payload = view.slice(bodyStart + payloadOffset, bodyEnd);
        frames.push({ topic, payload });
      }
    }

    pos += total;
  }

  return frames;
}

/**
 * Lê ou gera um código pessoal de amigo `[A-Z0-9]{6}` persistido em `kh.guest.myFriendCode.1`.
 */
export function getOrCreateGuestFriendCode(storage = getDefaultStorage()) {
  try {
    const existing = storage?.getItem?.(GUEST_FRIEND_CODE_KEY);
    const clean = extractFriendCode(existing);
    if (clean) return clean;
  } catch {}

  const bytes = new Uint8Array(6);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += FRIEND_CODE_ALPHABET[bytes[i] % FRIEND_CODE_ALPHABET.length];
  }

  try {
    storage?.setItem?.(GUEST_FRIEND_CODE_KEY, code);
  } catch {}

  return code;
}

/**
 * Lê a preferência de Modo Invisível (`kh.friends.appearOffline.1`).
 */
export function readAppearOffline(storage = getDefaultStorage()) {
  try {
    const raw = storage?.getItem?.(APPEAR_OFFLINE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

/**
 * Grava a preferência de Modo Invisível (`kh.friends.appearOffline.1`).
 */
export function writeAppearOffline(bool, storage = getDefaultStorage()) {
  const next = Boolean(bool);
  try {
    storage?.setItem?.(APPEAR_OFFLINE_KEY, next ? '1' : '0');
  } catch {}
  return next;
}

/**
 * Formata um objeto de presença em texto pt-BR e classes 16-bit consistentes.
 */
export function formatPresenceStatus(presence) {
  if (!presence || !presence.online || presence.status === 'offline') {
    return {
      online: false,
      dotClass: 'is-offline',
      pillClass: 'is-offline',
      label: 'Offline',
      text: '⚫ Offline',
      shortLabel: 'Offline',
    };
  }
  if (presence.status === 'playing') {
    const game = sanitizeText(presence.gameLabel || '', 32);
    const label = game ? `Jogando ${game}` : 'Jogando';
    return {
      online: true,
      dotClass: 'is-playing',
      pillClass: 'is-playing',
      label,
      text: `🎮 ${label}`,
      shortLabel: 'Jogando',
    };
  }
  if (presence.status === 'in_room') {
    const isCinema = presence.roomProfile === 'cinema';
    const label = isCinema ? 'No Cinema' : 'Na sala';
    return {
      online: true,
      dotClass: 'is-in-room',
      pillClass: 'is-in-room',
      label,
      text: isCinema ? '🎬 No Cinema' : '🎬 Na sala',
      shortLabel: label,
    };
  }
  return {
    online: true,
    dotClass: 'is-online',
    pillClass: 'is-online',
    label: 'Online',
    text: '🟢 Online',
    shortLabel: 'Online',
  };
}

// ---------------------------------------------------------------------------
// Motor de Presença Multiplexado (MQTT-over-WSS + BroadcastChannel KH02)
// ---------------------------------------------------------------------------

function attachWsListener(ws, eventName, handler) {
  if (typeof ws.addEventListener === 'function') {
    ws.addEventListener(eventName, handler);
  } else {
    ws[`on${eventName}`] = handler;
  }
}

async function extractWsBinaryBytes(data) {
  const direct = toUint8ArraySafe(data);
  if (direct) return direct;
  if (typeof Blob !== 'undefined' && data instanceof Blob && typeof data.arrayBuffer === 'function') {
    return new Uint8Array(await data.arrayBuffer());
  }
  if (data && typeof data.arrayBuffer === 'function') {
    return new Uint8Array(await data.arrayBuffer());
  }
  return null;
}

function resolveBrokerList(brokersOpt) {
  if (Array.isArray(brokersOpt)) {
    return brokersOpt.map(String).filter(Boolean);
  }
  const override = resolveLoopbackBrokerOverride();
  if (override) return [override];
  return [...DEFAULT_WSS_BROKERS];
}

/**
 * Cria o motor multiplexado de Presença, Pedidos de Amizade, Convites de Sala
 * e Modo Invisível em 1 único pool MQTT-over-WSS + BroadcastChannel local.
 */
export function createFriendsPresence({
  myCode = '',
  getIdentity = null,
  getFriendsCodes = null,
  initialAppearOffline = false,
  onAppearOfflineChange = null,
  onPresenceChange = null,
  onFriendRequest = null,
  onRoomInvite = null,
  onInviteAck = null,
  brokers = null,
  WebSocketImpl = null,
  broadcastChannelName = 'kamihub-friends-v1',
} = {}) {
  let localCode = extractFriendCode(myCode);
  let appearOffline = Boolean(initialAppearOffline);
  let started = false;
  let nextPacketId = 1;

  const brokerList = resolveBrokerList(brokers);
  const WsCtor =
    WebSocketImpl || (typeof globalThis !== 'undefined' ? globalThis.WebSocket : null);

  const dedupe = new DedupeCache(512);
  const trackedFriends = new Set();
  const topicToMailbox = new Map();
  const presences = new Map(); // code -> record
  const inboundAddTimes = new Map(); // fromCode -> ts
  const inboundInviteTimes = new Map(); // fromCode -> ts
  const outboundInviteTimes = new Map(); // targetCode -> ts

  let slots = [];
  let pendingPublishes = [];
  let bc = null;
  let heartbeatTimer = null;
  let expiryTimer = null;
  let activityDebounceTimer = null;
  let lastWhoReplyAt = 0;
  let pageHideHandler = null;

  const localActivity = {
    activeRoom: '',
    roomProfile: '',
    gameLabel: '',
    name: '',
    avatarId: '',
  };

  function allocPacketId() {
    const pid = nextPacketId;
    nextPacketId = nextPacketId >= 0xffff ? 1 : nextPacketId + 1;
    return pid;
  }

  function registerMailbox(code6) {
    const mb = deriveFriendMailboxCode(code6);
    if (!mb) return '';
    const topic = deriveRoomTopic(mb);
    if (!topicToMailbox.has(topic)) {
      topicToMailbox.set(topic, mb);
    }
    return topic;
  }

  function rebuildTopicIndex() {
    topicToMailbox.clear();
    if (localCode) registerMailbox(localCode);
    for (const fc of trackedFriends) {
      registerMailbox(fc);
    }
  }

  function subscribeTopicsOnSlot(slot, topics) {
    if (!slot.open || !slot.ws || slot.ws.readyState !== 1) return;
    for (const topic of topics) {
      if (slot.subscribedTopics.has(topic)) continue;
      try {
        slot.ws.send(encodeMqttSubscribe(allocPacketId(), topic));
        slot.subscribedTopics.add(topic);
      } catch {
        break;
      }
    }
  }

  function subscribeNewTopicsEverywhere(topics) {
    if (!topics.length) return;
    for (const slot of slots) {
      subscribeTopicsOnSlot(slot, topics);
    }
  }

  function resolveLocalIdentity() {
    let raw = null;
    if (typeof getIdentity === 'function') {
      try {
        raw = getIdentity() || null;
      } catch {
        raw = null;
      }
    }
    const name = sanitizeText(localActivity.name || raw?.name || raw?.nick || '', 24);
    const avatarId = sanitizeAvatar(localActivity.avatarId || raw?.avatarId || raw?.avatar || '');
    const activeRoom = localActivity.activeRoom || extractFriendCode(raw?.activeRoom || '');
    const roomProfile = localActivity.roomProfile || sanitizeProfile(raw?.roomProfile || '');
    const gameLabel = localActivity.gameLabel || sanitizeText(raw?.gameLabel || '', 40);
    return { name, avatarId, activeRoom, roomProfile, gameLabel };
  }

  function computeLocalStatus(id) {
    if (id.gameLabel) return 'playing';
    if (id.activeRoom) return 'in_room';
    return 'online';
  }

  function publishToMailbox(targetCode6, obj) {
    const mailboxCode = deriveFriendMailboxCode(targetCode6);
    if (!mailboxCode) return { ok: false, sent: 0 };

    const topic = deriveRoomTopic(mailboxCode);
    const payloadObj = { ...obj };
    if (!payloadObj.mid) payloadObj.mid = randomHex(8);

    const rawBytes = UTF8_ENCODER.encode(JSON.stringify(payloadObj));
    if (rawBytes.byteLength > MAX_PACKET_BYTES) {
      return { ok: false, sent: 0 };
    }

    const sealed = sealEnvelope(mailboxCode, rawBytes);
    let sent = 0;

    // 1. BroadcastChannel local (multi-aba / testes offline < 5 ms)
    if (bc) {
      try {
        bc.postMessage({ v: 1, topic, sealed });
        sent += 1;
      } catch {}
    }

    // 2. Pool MQTT-over-WSS multiplexado
    const mqttPacket = encodeMqttPublish(topic, sealed);
    let wsSent = 0;
    for (const slot of slots) {
      if (slot.open && slot.ws && slot.ws.readyState === 1) {
        try {
          slot.ws.send(mqttPacket);
          wsSent += 1;
          sent += 1;
        } catch {}
      }
    }

    if (wsSent === 0 && started && slots.length > 0) {
      if (pendingPublishes.length >= MAX_PENDING_PUBLISHES) {
        pendingPublishes.shift();
      }
      pendingPublishes.push({ topic, sealed });
    }

    return { ok: true, sent, mid: payloadObj.mid };
  }

  function broadcastOwnPresence(forceOffline = false) {
    if (!started || !localCode) return false;
    if (forceOffline) {
      const { name, avatarId } = resolveLocalIdentity();
      publishToMailbox(localCode, {
        type: 'friend-presence',
        fromCode: localCode,
        name,
        avatarId,
        status: 'offline',
        activeRoom: '',
        roomProfile: '',
        gameLabel: '',
        ts: Date.now(),
      });
      return true;
    }

    if (appearOffline) return false;

    const identity = resolveLocalIdentity();
    const status = computeLocalStatus(identity);
    publishToMailbox(localCode, {
      type: 'friend-presence',
      fromCode: localCode,
      name: identity.name,
      avatarId: identity.avatarId,
      status,
      activeRoom: identity.activeRoom,
      roomProfile: identity.roomProfile,
      gameLabel: identity.gameLabel,
      ts: Date.now(),
    });
    return true;
  }

  function buildPresenceSnapshot(code6) {
    const clean = extractFriendCode(code6);
    if (!clean) {
      return {
        online: false,
        status: 'offline',
        name: '',
        avatarId: '',
        activeRoom: '',
        roomProfile: '',
        gameLabel: '',
        lastSeenAt: 0,
      };
    }
    const rec = presences.get(clean);
    if (!rec) {
      return {
        online: false,
        status: 'offline',
        name: '',
        avatarId: '',
        activeRoom: '',
        roomProfile: '',
        gameLabel: '',
        lastSeenAt: 0,
      };
    }
    const fresh = rec.status !== 'offline' && Date.now() - rec.lastSeenAt < PRESENCE_TTL_MS;
    return {
      online: fresh,
      status: fresh ? rec.status : 'offline',
      name: rec.name || '',
      avatarId: rec.avatarId || '',
      activeRoom: fresh ? rec.activeRoom || '' : '',
      roomProfile: fresh ? rec.roomProfile || '' : '',
      gameLabel: fresh ? rec.gameLabel || '' : '',
      lastSeenAt: rec.lastSeenAt || 0,
    };
  }

  function getAllPresences() {
    const out = {};
    for (const fc of trackedFriends) {
      out[fc] = buildPresenceSnapshot(fc);
    }
    for (const code of presences.keys()) {
      if (!(code in out)) {
        out[code] = buildPresenceSnapshot(code);
      }
    }
    return out;
  }

  function emitPresenceChange() {
    if (typeof onPresenceChange !== 'function') return;
    try {
      onPresenceChange(getAllPresences());
    } catch {}
  }

  function handleDecodedMessage(val, mailboxCode) {
    if (!val || typeof val !== 'object') return;
    const type = typeof val.type === 'string' ? val.type : '';
    if (!type) return;

    const ownerCode = typeof mailboxCode === 'string' && mailboxCode.startsWith('PR')
      ? mailboxCode.slice(2)
      : '';
    if (!ownerCode) return;
    const isMyMailbox = Boolean(localCode && ownerCode === localCode);

    // Mensagens privadas de caixa postal só são processadas no PRÓPRIO tópico `PR<myCode>`
    if (type !== 'friend-presence' && !isMyMailbox) {
      return;
    }

    // Deduplicação contra múltiplos brokers / ponte BroadcastChannel
    const dedupeKey =
      typeof val.mid === 'string' && val.mid
        ? `${ownerCode}:${val.mid}`
        : `${ownerCode}:${type}:${String(val.fromCode || val.targetCode || '')}:${String(val.inviteId || val.status || '')}:${String(val.ts || '')}`;
    if (!dedupe.insertIfNew(dedupeKey)) return;

    const now = Date.now();

    if (type === 'friend-presence') {
      const fromCode = extractFriendCode(val.fromCode);
      if (!fromCode || fromCode === localCode || fromCode !== ownerCode) return;
      const status = typeof val.status === 'string' && VALID_STATUSES.has(val.status) ? val.status : '';
      if (!status) return;

      const prev = presences.get(fromCode);
      const name = sanitizeText(val.name, 24) || prev?.name || '';
      const avatarId = sanitizeAvatar(val.avatarId) || prev?.avatarId || '';
      const isOnline = status !== 'offline';
      const activeRoom = isOnline ? extractFriendCode(val.activeRoom) : '';
      const roomProfile = isOnline ? sanitizeProfile(val.roomProfile) : '';
      const gameLabel = isOnline ? sanitizeText(val.gameLabel, 40) : '';

      presences.set(fromCode, {
        online: isOnline,
        status,
        name,
        avatarId,
        activeRoom,
        roomProfile,
        gameLabel,
        lastSeenAt: isOnline ? now : prev?.lastSeenAt || now,
        wasOnline: isOnline,
      });
      emitPresenceChange();
      return;
    }

    if (type === 'friend-who') {
      const targetCode = extractFriendCode(val.targetCode);
      if (!targetCode || targetCode !== localCode) return;
      // Invariante de privacidade: Modo Invisível ignora silenciosamente (ZERO vazamento)
      if (appearOffline) return;
      if (now - lastWhoReplyAt < WHO_REPLY_COOLDOWN_MS) return;
      lastWhoReplyAt = now;
      broadcastOwnPresence(false);
      return;
    }

    if (type === 'friend-add') {
      const fromCode = extractFriendCode(val.fromCode);
      if (!fromCode || fromCode === localCode) return;
      const prevTs = inboundAddTimes.get(fromCode) || 0;
      if (now - prevTs < ADD_INBOUND_COOLDOWN_MS) return;
      inboundAddTimes.set(fromCode, now);

      const req = {
        fromCode,
        fromName: sanitizeText(val.fromName, 24) || 'Amigo',
        avatarId: sanitizeAvatar(val.avatarId),
        ts: Number.isFinite(Number(val.ts)) ? Number(val.ts) : now,
      };
      try {
        onFriendRequest?.(req);
      } catch {}
      return;
    }

    if (type === 'friend-invite') {
      const fromCode = extractFriendCode(val.fromCode);
      const roomCode = extractFriendCode(val.roomCode);
      if (!fromCode || fromCode === localCode || !roomCode) return;

      const prevTs = inboundInviteTimes.get(fromCode) || 0;
      if (now - prevTs < INVITE_INBOUND_COOLDOWN_MS) return;
      inboundInviteTimes.set(fromCode, now);

      const inviteId =
        typeof val.inviteId === 'string' && VALID_INVITE_ID_RE.test(val.inviteId)
          ? val.inviteId
          : `inv_${randomHex(4)}`;

      const invite = {
        inviteId,
        fromCode,
        fromName: sanitizeText(val.fromName, 24) || 'Amigo',
        avatarId: sanitizeAvatar(val.avatarId),
        roomCode,
        roomProfile: sanitizeProfile(val.roomProfile),
        gameLabel: sanitizeText(val.gameLabel, 40),
        ts: Number.isFinite(Number(val.ts)) ? Number(val.ts) : now,
      };

      try {
        onRoomInvite?.(invite);
      } catch {}

      // Invariante de privacidade: somente envia ACK se NÃO estiver no Modo Invisível!
      if (!appearOffline && localCode) {
        publishToMailbox(fromCode, {
          type: 'friend-invite-ack',
          inviteId,
          fromCode: localCode,
          ts: Date.now(),
        });
      }
      return;
    }

    if (type === 'friend-invite-ack') {
      const fromCode = extractFriendCode(val.fromCode);
      const inviteId =
        typeof val.inviteId === 'string' && VALID_INVITE_ID_RE.test(val.inviteId)
          ? val.inviteId
          : '';
      if (!fromCode || fromCode === localCode || !inviteId) return;

      try {
        onInviteAck?.({
          inviteId,
          fromCode,
          ts: Number.isFinite(Number(val.ts)) ? Number(val.ts) : now,
        });
      } catch {}
    }
  }

  function handleSealedFrame(topic, sealedBytes) {
    if (!started || !topic) return;
    const mailboxCode = topicToMailbox.get(topic);
    if (!mailboxCode) return;

    let plain;
    try {
      plain = openEnvelope(mailboxCode, sealedBytes);
    } catch {
      return;
    }
    if (!plain || plain.byteLength === 0 || plain.byteLength > MAX_PACKET_BYTES) return;

    let val;
    try {
      val = JSON.parse(UTF8_DECODER.decode(plain));
    } catch {
      return;
    }
    handleDecodedMessage(val, mailboxCode);
  }

  function clearSlotTimers(slot) {
    if (slot.pingTimer !== null) {
      globalThis.clearInterval(slot.pingTimer);
      slot.pingTimer = null;
    }
    if (slot.reconnectTimer !== null) {
      globalThis.clearTimeout(slot.reconnectTimer);
      slot.reconnectTimer = null;
    }
  }

  function flushPendingToSlot(slot) {
    if (!pendingPublishes.length || !slot.open || !slot.ws || slot.ws.readyState !== 1) return;
    const queued = pendingPublishes.splice(0, pendingPublishes.length);
    for (let i = 0; i < queued.length; i += 1) {
      const item = queued[i];
      try {
        slot.ws.send(encodeMqttPublish(item.topic, item.sealed));
      } catch {
        pendingPublishes.unshift(...queued.slice(i));
        if (pendingPublishes.length > MAX_PENDING_PUBLISHES) {
          pendingPublishes.length = MAX_PENDING_PUBLISHES;
        }
        break;
      }
    }
  }

  function scheduleReconnect(slot) {
    if (!started || slot.reconnectTimer !== null) return;
    const delay = slot.backoffMs;
    slot.backoffMs = Math.min(slot.backoffMs * 2, MAX_BACKOFF_MS);
    slot.reconnectTimer = globalThis.setTimeout(() => {
      slot.reconnectTimer = null;
      if (started) connectSlot(slot);
    }, delay);
  }

  function connectSlot(slot) {
    if (!started || !WsCtor) return;
    clearSlotTimers(slot);

    let ws;
    try {
      ws = new WsCtor(slot.url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
    } catch {
      scheduleReconnect(slot);
      return;
    }

    slot.ws = ws;
    slot.subscribedTopics = new Set();
    let closed = false;

    const handleDisconnect = () => {
      if (closed) return;
      closed = true;
      clearSlotTimers(slot);
      slot.open = false;
      slot.subscribedTopics.clear();
      if (slot.ws === ws) slot.ws = null;
      if (started) scheduleReconnect(slot);
    };

    attachWsListener(ws, 'open', () => {
      if (!started || slot.ws !== ws) {
        try {
          ws.close();
        } catch {}
        return;
      }

      slot.backoffMs = INITIAL_BACKOFF_MS;
      const clientId = `kh2f_${slot.idx}_${randomHex(4)}`;
      try {
        ws.send(encodeMqttConnect(clientId));
      } catch {
        handleDisconnect();
        return;
      }

      slot.open = true;
      subscribeTopicsOnSlot(slot, Array.from(topicToMailbox.keys()));

      slot.pingTimer = globalThis.setInterval(() => {
        if (!started || slot.ws !== ws || !slot.open) return;
        try {
          ws.send(encodeMqttPingreq());
        } catch {
          handleDisconnect();
        }
      }, PING_INTERVAL_MS);
      slot.pingTimer?.unref?.();

      flushPendingToSlot(slot);
    });

    attachWsListener(ws, 'message', (ev) => {
      if (!started || slot.ws !== ws) return;
      const rawData = ev && typeof ev === 'object' && 'data' in ev ? ev.data : ev;
      const direct = toUint8ArraySafe(rawData);
      if (direct) {
        for (const frame of parseMqttTopicFrames(direct)) {
          handleSealedFrame(frame.topic, frame.payload);
        }
      } else {
        extractWsBinaryBytes(rawData)
          .then((bytes) => {
            if (!bytes || !started || slot.ws !== ws) return;
            for (const frame of parseMqttTopicFrames(bytes)) {
              handleSealedFrame(frame.topic, frame.payload);
            }
          })
          .catch(() => {});
      }
    });

    attachWsListener(ws, 'error', () => {
      if (ws.readyState === 3 || ws.readyState === 2) {
        handleDisconnect();
      }
    });

    attachWsListener(ws, 'close', () => {
      handleDisconnect();
    });
  }

  function sweepExpiredPresences() {
    const now = Date.now();
    let changed = false;
    for (const [, rec] of presences) {
      if (rec.wasOnline && (rec.status === 'offline' || now - rec.lastSeenAt >= PRESENCE_TTL_MS)) {
        rec.wasOnline = false;
        rec.online = false;
        rec.status = 'offline';
        rec.activeRoom = '';
        rec.roomProfile = '';
        rec.gameLabel = '';
        changed = true;
      }
    }
    if (changed) emitPresenceChange();
  }

  function probeFriends(subsetCodes = null) {
    if (!started) return 0;
    const targets = subsetCodes ? Array.from(subsetCodes) : Array.from(trackedFriends);
    let sent = 0;
    const ts = Date.now();
    for (const raw of targets) {
      const code = extractFriendCode(raw);
      if (!code || code === localCode) continue;
      // Sonda anônima: não contém fromCode nem identidade (seguro para Modo Invisível)
      const res = publishToMailbox(code, {
        type: 'friend-who',
        targetCode: code,
        ts,
      });
      if (res.ok) sent += 1;
    }
    return sent;
  }

  function setFriendsCodes(codes) {
    const prevSet = new Set(trackedFriends);
    const nextList = [];
    const seen = new Set();
    if (codes && typeof codes[Symbol.iterator] === 'function') {
      for (const raw of codes) {
        const clean = extractFriendCode(raw);
        if (!clean || clean === localCode || seen.has(clean)) continue;
        seen.add(clean);
        nextList.push(clean);
        if (nextList.length >= MAX_TRACKED_FRIENDS) break;
      }
    }

    trackedFriends.clear();
    const addedCodes = [];
    const addedTopics = [];
    for (const code of nextList) {
      trackedFriends.add(code);
      if (!prevSet.has(code)) {
        addedCodes.push(code);
      }
    }

    rebuildTopicIndex();
    for (const code of addedCodes) {
      const topic = registerMailbox(code);
      if (topic) addedTopics.push(topic);
    }

    if (started) {
      subscribeNewTopicsEverywhere(addedTopics);
      if (addedCodes.length) {
        probeFriends(addedCodes);
      }
    }
  }

  function setMyCode(code) {
    const next = extractFriendCode(code);
    if (next === localCode) return localCode;
    localCode = next;
    if (localCode) trackedFriends.delete(localCode);
    rebuildTopicIndex();

    if (started && localCode) {
      const myTopic = registerMailbox(localCode);
      if (myTopic) subscribeNewTopicsEverywhere([myTopic]);
      if (!appearOffline) {
        broadcastOwnPresence(false);
      }
    }
    return localCode;
  }

  function setAppearOffline(bool) {
    const next = Boolean(bool);
    if (next === appearOffline) return appearOffline;
    appearOffline = next;

    if (activityDebounceTimer !== null) {
      globalThis.clearTimeout(activityDebounceTimer);
      activityDebounceTimer = null;
    }

    if (started) {
      if (appearOffline) {
        // Transição Online -> Invisível: publica offline UMA única vez e silencia o resto
        broadcastOwnPresence(true);
      } else {
        // Transição Invisível -> Online: anuncia presença imediata e sonda amigos
        broadcastOwnPresence(false);
        probeFriends();
      }
    }

    try {
      onAppearOfflineChange?.(appearOffline);
    } catch {}

    return appearOffline;
  }

  function isAppearOffline() {
    return appearOffline;
  }

  function updateLocalActivity(patch = {}) {
    if (!patch || typeof patch !== 'object') return;
    if ('activeRoom' in patch) localActivity.activeRoom = extractFriendCode(patch.activeRoom);
    if ('roomProfile' in patch) localActivity.roomProfile = sanitizeProfile(patch.roomProfile);
    if ('gameLabel' in patch) localActivity.gameLabel = sanitizeText(patch.gameLabel, 40);
    if ('name' in patch) localActivity.name = sanitizeText(patch.name, 24);
    if ('avatarId' in patch) localActivity.avatarId = sanitizeAvatar(patch.avatarId);

    // Nunca agenda nem envia nada em Modo Invisível
    if (!started || appearOffline) return;

    if (activityDebounceTimer !== null) {
      globalThis.clearTimeout(activityDebounceTimer);
    }
    activityDebounceTimer = globalThis.setTimeout(() => {
      activityDebounceTimer = null;
      if (started && !appearOffline) {
        broadcastOwnPresence(false);
      }
    }, ACTIVITY_DEBOUNCE_MS);
  }

  function sendFriendAdd(targetCode) {
    const target = extractFriendCode(targetCode);
    if (!target) return { ok: false, reason: 'invalid_target' };
    if (target === localCode) return { ok: false, reason: 'self_target' };
    if (!localCode) return { ok: false, reason: 'missing_local_code' };

    const { name, avatarId } = resolveLocalIdentity();
    const res = publishToMailbox(target, {
      type: 'friend-add',
      fromCode: localCode,
      fromName: name || 'Amigo',
      avatarId,
      ts: Date.now(),
    });
    return { ok: res.ok, targetCode: target, reason: res.ok ? '' : 'publish_failed' };
  }

  function sendRoomInvite(targetCode, { roomCode = '', roomProfile = '', gameLabel = '' } = {}) {
    const target = extractFriendCode(targetCode);
    if (!target) return { ok: false, inviteId: '', reason: 'invalid_target' };
    if (target === localCode) return { ok: false, inviteId: '', reason: 'self_target' };
    if (!localCode) return { ok: false, inviteId: '', reason: 'missing_local_code' };

    const cleanRoom = extractFriendCode(roomCode || localActivity.activeRoom);
    if (!cleanRoom) return { ok: false, inviteId: '', reason: 'invalid_room' };

    const now = Date.now();
    const lastSent = outboundInviteTimes.get(target) || 0;
    if (now - lastSent < INVITE_OUTBOUND_COOLDOWN_MS) {
      return {
        ok: false,
        inviteId: '',
        reason: 'cooldown',
        retryAfterMs: INVITE_OUTBOUND_COOLDOWN_MS - (now - lastSent),
      };
    }

    outboundInviteTimes.set(target, now);
    const inviteId = `inv_${randomHex(6)}`;
    const { name, avatarId } = resolveLocalIdentity();

    const res = publishToMailbox(target, {
      type: 'friend-invite',
      inviteId,
      fromCode: localCode,
      fromName: name || 'Amigo',
      avatarId,
      roomCode: cleanRoom,
      roomProfile: sanitizeProfile(roomProfile || localActivity.roomProfile),
      gameLabel: sanitizeText(gameLabel || localActivity.gameLabel, 40),
      ts: now,
    });

    return {
      ok: res.ok,
      inviteId: res.ok ? inviteId : '',
      reason: res.ok ? '' : 'publish_failed',
    };
  }

  function getPresence(code) {
    return buildPresenceSnapshot(code);
  }

  function getOnlineCount() {
    let count = 0;
    for (const fc of trackedFriends) {
      if (buildPresenceSnapshot(fc).online) count += 1;
    }
    return count;
  }

  function start() {
    if (started) return;
    started = true;

    if (typeof getFriendsCodes === 'function') {
      try {
        const initialCodes = getFriendsCodes();
        if (initialCodes) setFriendsCodes(initialCodes);
      } catch {}
    } else {
      rebuildTopicIndex();
    }

    // Ponte BroadcastChannel local
    if (broadcastChannelName && typeof globalThis.BroadcastChannel === 'function') {
      try {
        bc = new globalThis.BroadcastChannel(String(broadcastChannelName));
        bc.onmessage = (ev) => {
          if (!started) return;
          const data = ev?.data;
          if (!data || typeof data !== 'object' || typeof data.topic !== 'string') return;
          const bytes = toUint8ArraySafe(data.sealed);
          if (!bytes) return;
          handleSealedFrame(data.topic, bytes);
        };
      } catch {
        bc = null;
      }
    }

    // Pool MQTT-over-WSS multiplexado
    slots = brokerList.map((url, idx) => ({
      idx,
      url,
      ws: null,
      open: false,
      backoffMs: INITIAL_BACKOFF_MS,
      reconnectTimer: null,
      pingTimer: null,
      subscribedTopics: new Set(),
    }));
    for (const slot of slots) {
      connectSlot(slot);
    }

    // Heartbeat de presença e limpeza de TTL
    heartbeatTimer = globalThis.setInterval(() => {
      if (started && !appearOffline) {
        broadcastOwnPresence(false);
      }
    }, HEARTBEAT_INTERVAL_MS);
    heartbeatTimer?.unref?.();

    expiryTimer = globalThis.setInterval(() => {
      if (started) sweepExpiredPresences();
    }, EXPIRY_SWEEP_MS);
    expiryTimer?.unref?.();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      pageHideHandler = () => {
        if (started && !appearOffline) {
          broadcastOwnPresence(true);
        }
      };
      window.addEventListener('pagehide', pageHideHandler);
    }

    if (!appearOffline && localCode) {
      broadcastOwnPresence(false);
    }
    probeFriends();
  }

  function stop() {
    if (!started) return;
    if (!appearOffline && localCode) {
      broadcastOwnPresence(true);
    }
    started = false;

    if (heartbeatTimer !== null) {
      globalThis.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (expiryTimer !== null) {
      globalThis.clearInterval(expiryTimer);
      expiryTimer = null;
    }
    if (activityDebounceTimer !== null) {
      globalThis.clearTimeout(activityDebounceTimer);
      activityDebounceTimer = null;
    }
    if (pageHideHandler && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', pageHideHandler);
      pageHideHandler = null;
    }

    pendingPublishes = [];

    for (const slot of slots) {
      clearSlotTimers(slot);
      slot.open = false;
      slot.subscribedTopics.clear();
      const ws = slot.ws;
      slot.ws = null;
      if (ws) {
        try {
          ws.close();
        } catch {}
      }
    }
    slots = [];

    if (bc) {
      try {
        bc.onmessage = null;
        bc.close();
      } catch {}
      bc = null;
    }
  }

  rebuildTopicIndex();

  return {
    start,
    stop,
    setMyCode,
    setFriendsCodes,
    setAppearOffline,
    isAppearOffline,
    updateLocalActivity,
    probeFriends,
    sendFriendAdd,
    sendRoomInvite,
    getPresence,
    getOnlineCount,
    getAllPresences,
  };
}

// ---------------------------------------------------------------------------
// Helpers de UI 16-bit (DOM puro via createElement, pt-BR)
// ---------------------------------------------------------------------------

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

let activeInviteToastTimer = null;

/**
 * Exibe cartão flutuante 16-bit de convite de sala (`#kh-friend-invite-toast`),
 * com `[▶ Entrar Agora]`, `[Depois]` e fechamento automático em 22 segundos.
 */
export function showIncomingInviteToast({
  invite,
  onJoin,
  onDismiss,
  durationMs = INVITE_TOAST_DEFAULT_MS,
} = {}) {
  if (typeof document === 'undefined' || !invite || typeof invite !== 'object') {
    return { el: null, dismiss: () => {} };
  }

  if (activeInviteToastTimer !== null) {
    globalThis.clearTimeout(activeInviteToastTimer);
    activeInviteToastTimer = null;
  }
  const prev = document.getElementById('kh-friend-invite-toast');
  if (prev) prev.remove();

  const senderName = sanitizeText(invite.fromName, 24) || 'Amigo';
  const roomCode = extractFriendCode(invite.roomCode) || '------';
  const isCinema = invite.roomProfile === 'cinema';
  const modeLabel = isCinema ? '🎬 Cinema' : '🎮 Jogar Junto';
  const gameLabel = sanitizeText(invite.gameLabel, 40);

  const toast = el('aside', 'fp-invite-toast');
  toast.id = 'kh-friend-invite-toast';
  toast.setAttribute('role', 'alertdialog');
  toast.setAttribute('aria-live', 'assertive');
  toast.setAttribute('aria-label', `Convite de sala de ${senderName}`);

  let dismissed = false;
  const dismiss = (notify = false) => {
    if (dismissed) return;
    dismissed = true;
    if (activeInviteToastTimer !== null) {
      globalThis.clearTimeout(activeInviteToastTimer);
      activeInviteToastTimer = null;
    }
    toast.remove();
    if (notify && typeof onDismiss === 'function') {
      try {
        onDismiss(invite);
      } catch {}
    }
  };

  const head = el('div', 'fp-invite-toast-head');
  const title = el('span', 'fp-invite-toast-title', '📣 Convite de Sala');
  const closeBtn = el('button', 'fp-invite-close-btn', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Fechar convite');
  closeBtn.addEventListener('click', () => dismiss(true));
  head.append(title, closeBtn);

  const body = el('div', 'fp-invite-toast-body');
  const msgLine = el('p', 'fp-invite-toast-msg');
  const whoEl = el('strong', 'fp-invite-sender', senderName);
  const codeEl = el('span', 'fp-invite-code', roomCode);
  msgLine.append(whoEl, document.createTextNode(' te chamou para a sala '), codeEl);

  const tagsRow = el('div', 'fp-invite-tags');
  tagsRow.append(el('span', 'fp-invite-tag is-mode', modeLabel));
  if (gameLabel) {
    tagsRow.append(el('span', 'fp-invite-tag is-game', `🕹 ${gameLabel}`));
  }
  body.append(msgLine, tagsRow);

  const actions = el('div', 'fp-invite-toast-actions');
  const joinBtn = el('button', 'fp-invite-join-btn', '▶ Entrar Agora');
  joinBtn.type = 'button';
  joinBtn.addEventListener('click', () => {
    dismiss(false);
    if (typeof onJoin === 'function') {
      try {
        onJoin(invite);
      } catch {}
    }
  });

  const laterBtn = el('button', 'fp-invite-later-btn', 'Depois');
  laterBtn.type = 'button';
  laterBtn.addEventListener('click', () => dismiss(true));

  actions.append(joinBtn, laterBtn);
  toast.append(head, body, actions);

  (document.body || document.documentElement).append(toast);

  const timeoutMs = Math.max(3000, Number(durationMs) || INVITE_TOAST_DEFAULT_MS);
  activeInviteToastTimer = globalThis.setTimeout(() => {
    activeInviteToastTimer = null;
    dismiss(false);
  }, timeoutMs);

  return { el: toast, dismiss };
}

/**
 * Monta os aprimoramentos da Aba Amigos 2.0 no Desktop (`#left-pane-contacts`):
 * - Barra superior com `🪪 Meu código: <CODE> [📋]` e botão `#friends-invisible-toggle`
 * - Caixa `#friends-requests-box` para pedidos de amizade pendentes
 * - Badge verde de amigos online no botão `#left-tab-contacts-btn`
 */
export function mountDesktopFriendsEnhancer({
  paneEl,
  tabBtnEl,
  getMyCode,
  getAppearOffline,
  onToggleAppearOffline,
  onAcceptRequest,
  onDismissRequest,
  onCopyCode,
  showToast,
} = {}) {
  const pane = paneEl || (typeof document !== 'undefined' ? document.getElementById('left-pane-contacts') : null);
  const tabBtn = tabBtnEl || (typeof document !== 'undefined' ? document.getElementById('left-tab-contacts-btn') : null);

  if (!pane) {
    return {
      updateHeader: () => {},
      setRequests: () => {},
      setOnlineCount: () => {},
      destroy: () => {},
    };
  }

  const abort = new AbortController();
  const { signal } = abort;
  let reqAbort = null;

  // Limpa montagens anteriores se existirem
  pane.querySelector('#fp-desktop-bar')?.remove();
  pane.querySelector('#friends-requests-box')?.remove();
  tabBtn?.querySelector('.fp-tab-online-badge')?.remove();

  // ---- Barra superior: Meu código + Copiar + Online/Invisível ----
  const bar = el('div', 'fp-bar');
  bar.id = 'fp-desktop-bar';

  const codeWrap = el('div', 'fp-my-code-wrap');
  const codeLabel = el('span', 'fp-my-code-label', '🪪 Meu código:');
  const codeValue = el('strong', 'fp-my-code', '------');
  const copyBtn = el('button', 'fp-copy-btn', '📋');
  copyBtn.type = 'button';
  copyBtn.title = 'Copiar meu código de amigo';
  copyBtn.setAttribute('aria-label', 'Copiar meu código de amigo');
  codeWrap.append(codeLabel, codeValue, copyBtn);

  const invisibleBtn = el('button', 'fp-invisible-btn', '🟢 Online');
  invisibleBtn.id = 'friends-invisible-toggle';
  invisibleBtn.type = 'button';
  invisibleBtn.setAttribute('aria-pressed', 'false');
  invisibleBtn.title = 'Ocultar seu status online para seus amigos';

  bar.append(codeWrap, invisibleBtn);

  // ---- Caixa de pedidos de amizade pendentes ----
  const requestsBox = el('div', 'fp-requests-box');
  requestsBox.id = 'friends-requests-box';
  requestsBox.hidden = true;
  requestsBox.setAttribute('aria-live', 'polite');

  // Insere no topo do painel e a caixa de pedidos logo acima de `#contacts-list`
  const contactsList = pane.querySelector('#contacts-list');
  pane.prepend(bar);
  if (contactsList) {
    contactsList.before(requestsBox);
  } else {
    bar.after(requestsBox);
  }

  // ---- Badge verde de contagem online na aba Amigos ----
  let tabBadge = null;
  if (tabBtn) {
    tabBadge = el('span', 'fp-tab-online-badge');
    tabBadge.hidden = true;
    tabBtn.append(tabBadge);
  }

  function currentMyCode() {
    const raw = typeof getMyCode === 'function' ? getMyCode() : '';
    return extractFriendCode(raw);
  }

  function currentAppearOffline() {
    return Boolean(typeof getAppearOffline === 'function' ? getAppearOffline() : false);
  }

  function updateHeader() {
    const code = currentMyCode();
    codeValue.textContent = code || '------';
    copyBtn.disabled = !code;

    const invisible = currentAppearOffline();
    invisibleBtn.classList.toggle('is-invisible', invisible);
    invisibleBtn.setAttribute('aria-pressed', String(invisible));
    invisibleBtn.textContent = invisible ? '👻 Invisível' : '🟢 Online';
    invisibleBtn.title = 'Ocultar seu status online para seus amigos';
  }

  copyBtn.addEventListener('click', () => {
    const code = currentMyCode();
    if (!code) return;
    if (typeof onCopyCode === 'function') {
      try {
        onCopyCode(code);
      } catch {}
      return;
    }
    const navClip = typeof navigator !== 'undefined' ? navigator.clipboard : null;
    if (navClip && typeof navClip.writeText === 'function') {
      navClip
        .writeText(code)
        .then(() => {
          showToast?.(`Código ${code} copiado!`);
        })
        .catch(() => {
          showToast?.(`Seu código de amigo: ${code}`);
        });
    } else {
      showToast?.(`Seu código de amigo: ${code}`);
    }
  }, { signal });

  invisibleBtn.addEventListener('click', () => {
    const next = !currentAppearOffline();
    if (typeof onToggleAppearOffline === 'function') {
      try {
        onToggleAppearOffline(next);
      } catch {}
    }
    updateHeader();
  }, { signal });

  function setRequests(list) {
    reqAbort?.abort();
    reqAbort = new AbortController();
    const reqSignal = reqAbort.signal;

    requestsBox.replaceChildren();
    const items = Array.isArray(list) ? list : [];
    if (!items.length) {
      requestsBox.hidden = true;
      return;
    }

    requestsBox.hidden = false;
    for (const rawReq of items) {
      if (!rawReq || typeof rawReq !== 'object') continue;
      const fromCode = extractFriendCode(rawReq.fromCode);
      if (!fromCode) continue;
      const fromName = sanitizeText(rawReq.fromName, 24) || 'Amigo';

      const row = el('div', 'fp-req-item');
      const text = el('span', 'fp-req-text', `👋 ${fromName} (${fromCode}) te adicionou!`);
      const actions = el('div', 'fp-req-actions');

      const acceptBtn = el('button', 'fp-req-accept', '✓ Aceitar');
      acceptBtn.type = 'button';
      acceptBtn.addEventListener('click', () => {
        try {
          onAcceptRequest?.(rawReq);
        } catch {}
      }, { signal: reqSignal });

      const dismissBtn = el('button', 'fp-req-dismiss', '×');
      dismissBtn.type = 'button';
      dismissBtn.title = 'Ignorar pedido';
      dismissBtn.setAttribute('aria-label', `Ignorar pedido de ${fromName}`);
      dismissBtn.addEventListener('click', () => {
        try {
          onDismissRequest?.(rawReq);
        } catch {}
      }, { signal: reqSignal });

      actions.append(acceptBtn, dismissBtn);
      row.append(text, actions);
      requestsBox.append(row);
    }

    if (!requestsBox.childElementCount) {
      requestsBox.hidden = true;
    }
  }

  function setOnlineCount(n) {
    if (!tabBadge) return;
    const count = Math.max(0, Math.trunc(Number(n) || 0));
    if (count > 0) {
      tabBadge.textContent = String(count);
      tabBadge.hidden = false;
      tabBadge.title = count === 1 ? '1 amigo online agora' : `${count} amigos online agora`;
    } else {
      tabBadge.textContent = '';
      tabBadge.hidden = true;
      tabBadge.title = '';
    }
  }

  function destroy() {
    if (signal.aborted) return;
    reqAbort?.abort();
    reqAbort = null;
    abort.abort();
    bar.remove();
    requestsBox.remove();
    tabBadge?.remove();
  }

  updateHeader();

  return {
    updateHeader,
    setRequests,
    setOnlineCount,
    destroy,
  };
}
