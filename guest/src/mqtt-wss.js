// KamiHub Desktop v0.7.5 — Transporte MQTT 3.1.1 over WSS com Envelopes Cifrados KH02
// ESM puro, zero dependências externas, paridade byte-a-byte com `crates/kamihub-daemon/src/rendezvous.rs`.

import {
  bytesToHex,
  deriveRoomTopic,
  normalizeRoomCode,
  openEnvelope,
  sealEnvelope,
} from './kh02-protocol.js?v=171';

export const DEFAULT_WSS_BROKERS = Object.freeze([
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081',
]);

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const MAX_MQTT_REMAINING_LEN = 268435455; // 4 bytes varint (0xFF 0xFF 0xFF 0x7F)
const PING_INTERVAL_MS = 20000;
const INITIAL_BACKOFF_MS = 800;
const MAX_BACKOFF_MS = 8000;
const MAX_PENDING_SEALED = 32;

function toUint8Array(buf) {
  if (buf instanceof Uint8Array) return buf;
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  if (ArrayBuffer.isView(buf)) {
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  throw new TypeError('Buffer MQTT inválido: esperado Uint8Array ou ArrayBuffer.');
}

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

// ---------------------------------------------------------------------------
// Framing mínimo MQTT 3.1.1 (espelho exato de `rendezvous.rs:157-254`)
// ---------------------------------------------------------------------------

/**
 * Codifica o campo Variable Byte Integer (Remaining Length) do MQTT 3.1.1.
 */
export function encodeRemainingLength(len) {
  const n = Math.trunc(Number(len));
  if (!Number.isInteger(n) || n < 0 || n > MAX_MQTT_REMAINING_LEN) {
    throw new RangeError(`Remaining length MQTT inválido: ${len}`);
  }
  const out = [];
  let rem = n;
  do {
    let byte = rem % 128;
    rem = Math.floor(rem / 128);
    if (rem > 0) {
      byte |= 0x80;
    }
    out.push(byte);
  } while (rem > 0);
  return Uint8Array.from(out);
}

/**
 * Decodifica Remaining Length a partir de `buf[offset..]`.
 * Retorna `{ value, bytesRead }` ou `null` se incompleto/inválido.
 */
export function decodeRemainingLength(buf, offset = 0) {
  const view = toUint8Array(buf);
  let multiplier = 1;
  let value = 0;
  for (let idx = 0; idx < 4 && offset + idx < view.length; idx += 1) {
    const byte = view[offset + idx];
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) {
      return { value, bytesRead: idx + 1 };
    }
    multiplier *= 128;
  }
  return null;
}

function encodeMqttString(str) {
  const bytes = UTF8_ENCODER.encode(String(str ?? ''));
  if (bytes.length > 0xffff) {
    throw new RangeError('String MQTT excede 65535 bytes.');
  }
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >>> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function buildMqttPacket(headerByte, parts) {
  let bodyLen = 0;
  for (const part of parts) {
    bodyLen += part.length;
  }
  const remBytes = encodeRemainingLength(bodyLen);
  const out = new Uint8Array(1 + remBytes.length + bodyLen);
  let pos = 0;
  out[pos] = headerByte & 0xff;
  pos += 1;
  out.set(remBytes, pos);
  pos += remBytes.length;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

/**
 * Pacote MQTT 3.1.1 CONNECT (`0x10`, `"MQTT"`, level `0x04`, Clean Session `0x02`, KeepAlive `30s`).
 */
export function encodeMqttConnect(clientId) {
  const protoName = encodeMqttString('MQTT');
  const flagsAndKeepAlive = new Uint8Array([
    0x04, // Protocol level 4 (MQTT 3.1.1)
    0x02, // Clean Session
    0x00,
    0x1e, // KeepAlive 30s (u16be)
  ]);
  const cid = encodeMqttString(clientId);
  return buildMqttPacket(0x10, [protoName, flagsAndKeepAlive, cid]);
}

/**
 * Pacote MQTT 3.1.1 SUBSCRIBE (`0x82`, `u16be(packetId)`, `topic`, QoS `0x00`).
 */
export function encodeMqttSubscribe(packetId, topic) {
  const pid = Number(packetId) & 0xffff;
  const pidBytes = new Uint8Array([(pid >>> 8) & 0xff, pid & 0xff]);
  const topicBytes = encodeMqttString(topic);
  const qos = new Uint8Array([0x00]);
  return buildMqttPacket(0x82, [pidBytes, topicBytes, qos]);
}

/**
 * Pacote MQTT 3.1.1 PUBLISH QoS 0 (`0x30`, `topic`, `payloadBytes`).
 */
export function encodeMqttPublish(topic, payloadBytes) {
  const topicBytes = encodeMqttString(topic);
  const payload = toUint8Array(payloadBytes);
  return buildMqttPacket(0x30, [topicBytes, payload]);
}

/**
 * Pacote MQTT 3.1.1 PINGREQ (`0xC0, 0x00`).
 */
export function encodeMqttPingreq() {
  return new Uint8Array([0xc0, 0x00]);
}

/**
 * Extrai todos os payloads de pacotes `PUBLISH` contidos em um frame binário MQTT
 * (suporta Remaining Length multibyte > 127 B e múltiplos pacotes concatenados).
 */
export function parseMqttPublishPayloads(buf) {
  const view = toUint8Array(buf);
  const payloads = [];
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
      if (payloadOffset <= bodyLen) {
        payloads.push(view.slice(bodyStart + payloadOffset, bodyEnd));
      }
    }

    pos += total;
  }

  return payloads;
}

// ---------------------------------------------------------------------------
// Deduplicação LRU & Override Loopback Seguro (testes locais E2E)
// ---------------------------------------------------------------------------

/**
 * Cache LRU compacto para deduplicar mensagens recebidas por múltiplos brokers paralelos.
 */
export class DedupeCache {
  constructor(capacity = 512) {
    this.capacity = Math.max(16, Math.trunc(Number(capacity) || 512));
    this._seen = new Set();
  }

  /**
   * Retorna `true` se o `id` é inédito e foi inserido; `false` se já havia sido visto.
   */
  insertIfNew(id) {
    const key = String(id ?? '');
    if (!key) return false;
    if (this._seen.has(key)) {
      return false;
    }
    if (this._seen.size >= this.capacity) {
      const oldest = this._seen.values().next().value;
      if (oldest !== undefined) {
        this._seen.delete(oldest);
      }
    }
    this._seen.add(key);
    return true;
  }

  get size() {
    return this._seen.size;
  }

  clear() {
    this._seen.clear();
  }
}

/**
 * Permite override `?broker=ws://127.0.0.1:<port>...` ou `ws://localhost:<port>...`
 * EXCLUSIVAMENTE quando a página está sendo servida em loopback (`127.0.0.1` ou `localhost`).
 * Rejeita qualquer host remoto ou protocolo inesperado por segurança.
 */
export function resolveLoopbackBrokerOverride(loc = typeof window !== 'undefined' ? window.location : null) {
  if (!loc || typeof loc !== 'object') return null;
  const pageHost = String(loc.hostname || '').toLowerCase();
  if (pageHost !== '127.0.0.1' && pageHost !== 'localhost') {
    return null;
  }

  const search = typeof loc.search === 'string' ? loc.search : '';
  if (!search) return null;

  let rawBroker = '';
  try {
    rawBroker = new URLSearchParams(search).get('broker') || '';
  } catch {
    return null;
  }
  const trimmed = rawBroker.trim();
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'ws:') return null;
  if (parsed.username || parsed.password) return null;

  const targetHost = String(parsed.hostname || '').toLowerCase();
  if (targetHost !== '127.0.0.1' && targetHost !== 'localhost') {
    return null;
  }

  const portNum = Number(parsed.port);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    return null;
  }

  return parsed.href;
}

// ---------------------------------------------------------------------------
// Cliente Rendezvous Multi-Broker KH02 sobre MQTT-over-WSS
// ---------------------------------------------------------------------------

function attachWsListener(ws, eventName, handler) {
  if (typeof ws.addEventListener === 'function') {
    ws.addEventListener(eventName, handler);
  } else {
    ws[`on${eventName}`] = handler;
  }
}

async function extractWsBinaryBytes(data) {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob && typeof data.arrayBuffer === 'function') {
    return new Uint8Array(await data.arrayBuffer());
  }
  if (data && typeof data.arrayBuffer === 'function') {
    return new Uint8Array(await data.arrayBuffer());
  }
  return null;
}

/**
 * Gerenciador de sinalização cifrada KH02 sobre múltiplos brokers MQTT-over-WSS em paralelo.
 */
export class Kh02MqttRendezvous {
  constructor({
    roomCode,
    localPeerId,
    brokers = DEFAULT_WSS_BROKERS,
    onMessage = null,
    onStatus = null,
    WebSocketImpl = null,
  } = {}) {
    this.roomCode = normalizeRoomCode(roomCode);
    this.topic = deriveRoomTopic(this.roomCode);
    this.localPeerId = String(localPeerId || '');
    this.brokers = Array.isArray(brokers) && brokers.length ? [...brokers] : [...DEFAULT_WSS_BROKERS];
    this.onMessage = typeof onMessage === 'function' ? onMessage : null;
    this.onStatus = typeof onStatus === 'function' ? onStatus : null;
    this.WebSocketImpl =
      WebSocketImpl || (typeof globalThis !== 'undefined' ? globalThis.WebSocket : null);

    this.dedupe = new DedupeCache(512);
    this._slots = [];
    this._pendingSealed = [];
    this._stopped = true;
  }

  get wssConnected() {
    let count = 0;
    for (const slot of this._slots) {
      if (slot.open) count += 1;
    }
    return count;
  }

  get isConnected() {
    return this.wssConnected > 0;
  }

  // Só na retomada do Android. A troca de rede pode deixar o TCP antigo
  // marcado como aberto. Qualquer frame de volta confirma que ele ainda vive.
  recoverAndroid() {
    if (this._stopped) return;
    for (const slot of this._slots) {
      const ws = slot.ws;
      if (!ws) {
        this._connectSlot(slot); // Cancela só o backoff desse broker.
        continue;
      }
      if (!slot.open || ws.readyState !== 1 || slot.probe || !ws.addEventListener) continue;
      const done = () => {
        clearTimeout(slot.probe);
        slot.probe = null;
        ws.removeEventListener('message', done);
        ws.removeEventListener('close', done);
      };
      const lost = () => {
        done();
        if (this._stopped || slot.ws !== ws || ws.readyState !== 1) return;
        // O listener de close já agenda a reconexão e preserva a fila KH02.
        try { ws.close(); } catch {}
      };
      slot.probe = setTimeout(lost, 4500);
      ws.addEventListener('message', done);
      ws.addEventListener('close', done);
      try { ws.send(encodeMqttPingreq()); } catch { lost(); }
    }
  }

  start() {
    if (!this._stopped) return;
    this._stopped = false;
    this._slots = this.brokers.map((url, idx) => ({
      idx,
      url: String(url),
      ws: null,
      open: false,
      backoffMs: INITIAL_BACKOFF_MS,
      reconnectTimer: null,
      pingTimer: null,
    }));

    for (const slot of this._slots) {
      this._connectSlot(slot);
    }
  }

  _connectSlot(slot) {
    if (this._stopped || !this.WebSocketImpl) return;
    this._clearSlotTimers(slot);

    let ws;
    try {
      ws = new this.WebSocketImpl(slot.url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
    } catch {
      this._scheduleReconnect(slot);
      return;
    }

    slot.ws = ws;
    let closed = false;

    const handleDisconnect = () => {
      if (closed) return;
      closed = true;
      this._clearSlotTimers(slot);
      const wasOpen = slot.open;
      slot.open = false;
      if (slot.ws === ws) {
        slot.ws = null;
      }
      if (wasOpen) {
        this._emitStatus();
      }
      if (!this._stopped) {
        this._scheduleReconnect(slot);
      }
    };

    attachWsListener(ws, 'open', () => {
      if (this._stopped || slot.ws !== ws) {
        try {
          ws.close();
        } catch {}
        return;
      }

      slot.backoffMs = INITIAL_BACKOFF_MS;
      const clientId = `kh2w_${slot.idx}_${randomHex(4)}`;
      try {
        ws.send(encodeMqttConnect(clientId));
        ws.send(encodeMqttSubscribe(1, this.topic));
      } catch {
        handleDisconnect();
        return;
      }

      slot.open = true;
      this._emitStatus();

      slot.pingTimer = globalThis.setInterval(() => {
        if (this._stopped || slot.ws !== ws || !slot.open) return;
        try {
          ws.send(encodeMqttPingreq());
        } catch {
          handleDisconnect();
        }
      }, PING_INTERVAL_MS);

      this._flushPendingToSlot(slot);
    });

    attachWsListener(ws, 'message', (ev) => {
      if (this._stopped || slot.ws !== ws) return;
      const rawData = ev && typeof ev === 'object' && 'data' in ev ? ev.data : ev;
      if (rawData instanceof ArrayBuffer || ArrayBuffer.isView(rawData)) {
        const bytes = rawData instanceof Uint8Array
          ? rawData
          : rawData instanceof ArrayBuffer
            ? new Uint8Array(rawData)
            : new Uint8Array(rawData.buffer, rawData.byteOffset, rawData.byteLength);
        this._processBinaryFrame(bytes);
      } else {
        extractWsBinaryBytes(rawData)
          .then((bytes) => {
            if (bytes && !this._stopped && slot.ws === ws) {
              this._processBinaryFrame(bytes);
            }
          })
          .catch(() => {});
      }
    });

    attachWsListener(ws, 'error', () => {
      // Alguns runtimes disparam apenas `error` sem `close` em falha de handshake;
      // se o socket já não está aberto/conectando ou falhar, `close` fecha o ciclo.
      if (ws.readyState === 3 || ws.readyState === 2) {
        handleDisconnect();
      }
    });

    attachWsListener(ws, 'close', () => {
      handleDisconnect();
    });
  }

  _clearSlotTimers(slot) {
    if (slot.pingTimer !== null) {
      globalThis.clearInterval(slot.pingTimer);
      slot.pingTimer = null;
    }
    if (slot.reconnectTimer !== null) {
      globalThis.clearTimeout(slot.reconnectTimer);
      slot.reconnectTimer = null;
    }
  }

  _scheduleReconnect(slot) {
    if (this._stopped || slot.reconnectTimer !== null) return;
    const delay = slot.backoffMs;
    slot.backoffMs = Math.min(slot.backoffMs * 2, MAX_BACKOFF_MS);
    slot.reconnectTimer = globalThis.setTimeout(() => {
      slot.reconnectTimer = null;
      if (!this._stopped) {
        this._connectSlot(slot);
      }
    }, delay);
  }

  _flushPendingToSlot(slot) {
    if (!this._pendingSealed.length || !slot.open || !slot.ws) return;
    const queued = this._pendingSealed.splice(0, this._pendingSealed.length);
    for (let i = 0; i < queued.length; i += 1) {
      const sealed = queued[i];
      try {
        slot.ws.send(encodeMqttPublish(this.topic, sealed));
      } catch {
        // Re-enfileira os itens que não puderam ser enviados
        this._pendingSealed.unshift(...queued.slice(i));
        if (this._pendingSealed.length > MAX_PENDING_SEALED) {
          this._pendingSealed.length = MAX_PENDING_SEALED;
        }
        break;
      }
    }
  }

  _processBinaryFrame(bytes) {
    const payloads = parseMqttPublishPayloads(bytes);
    for (const sealed of payloads) {
      this._handleIncomingSealed(sealed);
    }
  }

  _handleIncomingSealed(sealed) {
    let plain;
    try {
      plain = openEnvelope(this.roomCode, sealed);
    } catch {
      return;
    }

    let val;
    try {
      val = JSON.parse(UTF8_DECODER.decode(plain));
    } catch {
      return;
    }

    if (!val || typeof val !== 'object') return;
    const from = typeof val.from === 'string' ? val.from : '';
    if (!from || from === this.localPeerId) return;

    if (typeof val.to === 'string' && val.to && val.to !== this.localPeerId) {
      return;
    }

    if (typeof val.msgId === 'string' && val.msgId) {
      if (!this.dedupe.insertIfNew(val.msgId)) {
        return;
      }
    }

    try {
      this.onMessage?.(val);
    } catch {}
  }

  _emitStatus() {
    const wssConnected = this.wssConnected;
    try {
      this.onStatus?.({
        roomCode: this.roomCode,
        wssConnected,
        totalBrokers: this._slots.length,
        connected: wssConnected > 0,
      });
    } catch {}
  }

  /**
   * Injeta `from`, `msgId` (16 hex aleatórios se ausente) e `roomCode`,
   * cifra com `KH02` e publica em todos os brokers abertos (enfileirando brevemente se nenhum abriu ainda).
   */
  publishJson(msg) {
    const obj = msg && typeof msg === 'object' ? { ...msg } : {};
    if (!obj.from) {
      obj.from = this.localPeerId;
    }
    if (!obj.msgId) {
      obj.msgId = randomHex(8);
    }
    obj.roomCode = this.roomCode;

    const raw = UTF8_ENCODER.encode(JSON.stringify(obj));
    const sealed = sealEnvelope(this.roomCode, raw);
    const packet = encodeMqttPublish(this.topic, sealed);

    let sent = 0;
    for (const slot of this._slots) {
      if (slot.open && slot.ws && slot.ws.readyState === 1) {
        try {
          slot.ws.send(packet);
          sent += 1;
        } catch {}
      }
    }

    if (sent === 0 && !this._stopped) {
      if (this._pendingSealed.length >= MAX_PENDING_SEALED) {
        this._pendingSealed.shift();
      }
      this._pendingSealed.push(sealed);
    }

    return { msgId: obj.msgId, sent };
  }

  stop() {
    if (this._stopped && !this._slots.length) return;
    this._stopped = true;
    this._pendingSealed.length = 0;

    for (const slot of this._slots) {
      this._clearSlotTimers(slot);
      slot.open = false;
      const ws = slot.ws;
      slot.ws = null;
      if (ws) {
        try {
          ws.close();
        } catch {}
      }
    }
    this._slots = [];
    this._emitStatus();
  }
}
