// KamiHub Desktop v0.7.5 — Protocolo de Envelope Cifrado KH02 (BLAKE3 + ChaCha20-Poly1305)
// Paridade byte-a-byte com `crates/kamihub-daemon/src/rendezvous.rs` e `kamihub_net::normalize_room_id`.
// Invariante de segurança: o código da sala trafega EXCLUSIVAMENTE no fragmento `#CODIGO` da URL.

import { blake3, blake3Hex, bytesToHex, hexToBytes } from './blake3-lite.js?v=141';
import { decryptChaCha20Poly1305, encryptChaCha20Poly1305 } from './chacha20poly1305.js?v=141';

export { blake3, blake3Hex, bytesToHex, hexToBytes };

export const KH02_MAGIC = new Uint8Array([0x4b, 0x48, 0x30, 0x32]); // "KH02"

export const DEFAULT_WEB_GUEST_URL = 'https://kenraporiginalcontato-cmyk.github.io/KamiHub-Share/guest/';
export const DEFAULT_INSTALLER_DOWNLOAD_URL =
  'https://github.com/kenraporiginalcontato-cmyk/KamiHub-Share/raw/main/KamiHub-Instalador.exe';

const UTF8_ENCODER = new TextEncoder();
const MAX_WEB_GUEST_URL_LEN = 256;
const CONTROL_OR_SPACE_RE = /[\u0000-\u001f\u007f\s]/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function toBytes(input, label) {
  if (typeof input === 'string') return UTF8_ENCODER.encode(input);
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError(`${label} inválido: esperado Uint8Array, ArrayBuffer ou string.`);
}

function randomNonce12() {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto (crypto.getRandomValues) indisponível para gerar nonce KH02.');
  }
  const nonce = new Uint8Array(12);
  cryptoObj.getRandomValues(nonce);
  return nonce;
}

function isPrivateLanIpv4(hostname) {
  const m = IPV4_RE.exec(hostname);
  if (!m) return false;
  const octets = [];
  for (let i = 1; i <= 4; i += 1) {
    const part = m[i];
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255 || String(n) !== part) {
      return false;
    }
    octets.push(n);
  }
  const [a, b] = octets;
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  return false;
}

/**
 * Normaliza o código da sala exatamente como `kamihub_net::normalize_room_id`:
 * mantém apenas `[A-Za-z0-9]`, converte para maiúsculas e limita a 10 caracteres.
 */
export function normalizeRoomCode(raw) {
  return String(raw ?? '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 10);
}

/**
 * Verifica se o código normalizado possui exatamente 6 caracteres alfanuméricos.
 */
export function isValidRoomCode(raw) {
  return normalizeRoomCode(raw).length === 6;
}

/**
 * Deriva o tópico público opaco da sala (`kamihub/v2/<blake3_hex>`).
 */
export function deriveRoomTopic(roomCode) {
  const norm = normalizeRoomCode(roomCode);
  return `kamihub/v2/${blake3Hex(`kamihub-v2-topic:${norm}`)}`;
}

/**
 * Deriva a chave AEAD de 256 bits (`Uint8Array(32)`) da sala.
 */
export function deriveRoomKey(roomCode) {
  const norm = normalizeRoomCode(roomCode);
  return blake3(`kamihub-v2-key:${norm}`);
}

/**
 * Cifra um payload em envelope binário `KH02`:
 * `b"KH02" || nonce(12 B) || ChaCha20Poly1305(key, nonce, aad=UTF8(topic), plaintext)`.
 */
export function sealEnvelope(roomCode, plaintext, nonceOverride = null) {
  const topic = deriveRoomTopic(roomCode);
  const key = deriveRoomKey(roomCode);
  const plainBytes = toBytes(plaintext, 'Plaintext KH02');

  let nonce;
  if (nonceOverride !== null && nonceOverride !== undefined) {
    nonce = toBytes(nonceOverride, 'Nonce KH02');
    if (nonce.length !== 12) {
      throw new RangeError('nonceOverride KH02 deve possuir exatamente 12 bytes.');
    }
  } else {
    nonce = randomNonce12();
  }

  const aad = UTF8_ENCODER.encode(topic);
  const ciphertextAndTag = encryptChaCha20Poly1305(key, nonce, plainBytes, aad);

  const out = new Uint8Array(4 + 12 + ciphertextAndTag.length);
  out.set(KH02_MAGIC, 0);
  out.set(nonce, 4);
  out.set(ciphertextAndTag, 16);
  return out;
}

/**
 * Decifra e autentica um envelope `KH02` recebido da rede, retornando os bytes em claro.
 */
export function openEnvelope(roomCode, packet) {
  const buf = toBytes(packet, 'Envelope KH02');
  if (buf.length < 4 + 12 + 16) {
    throw new Error('Envelope KH02 curto demais.');
  }
  if (
    buf[0] !== KH02_MAGIC[0] ||
    buf[1] !== KH02_MAGIC[1] ||
    buf[2] !== KH02_MAGIC[2] ||
    buf[3] !== KH02_MAGIC[3]
  ) {
    throw new Error('Assinatura mágica KH02 inválida.');
  }

  const topic = deriveRoomTopic(roomCode);
  const key = deriveRoomKey(roomCode);
  const nonce = buf.subarray(4, 16);
  const ciphertextAndTag = buf.subarray(16);
  const aad = UTF8_ENCODER.encode(topic);

  return decryptChaCha20Poly1305(key, nonce, ciphertextAndTag, aad);
}

/**
 * Sanitiza a URL base da página Web Guest.
 * Aceita SOMENTE `https://...` OU `http://localhost...` / `http://127.0.0.1...` / `http://<LAN IPv4 privado>`.
 * Rejeita `javascript:`, `data:`, `file:`, credenciais `user:pass@`, comprimento > 256 e remove `?query`/`#hash`.
 */
export function sanitizeWebGuestBaseUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_WEB_GUEST_URL_LEN || CONTROL_OR_SPACE_RE.test(trimmed)) {
    return '';
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }

  if (parsed.username || parsed.password) {
    return '';
  }

  const proto = String(parsed.protocol || '').toLowerCase();
  const host = String(parsed.hostname || '').toLowerCase();
  if (!host) return '';

  if (proto === 'https:') {
    // Qualquer host HTTPS válido sem credenciais
  } else if (proto === 'http:') {
    const isAllowedLocal = host === 'localhost' || host === '127.0.0.1' || isPrivateLanIpv4(host);
    if (!isAllowedLocal) {
      return '';
    }
  } else {
    return '';
  }

  parsed.search = '';
  parsed.hash = '';
  const clean = parsed.href;
  if (clean.length > MAX_WEB_GUEST_URL_LEN) {
    return '';
  }
  return clean;
}

/**
 * Constrói o link de convite para o navegador mantendo o código da sala EXCLUSIVAMENTE no `#fragmento`.
 * Garante `url.search === ''` para que o código nunca trafegue em logs HTTP de servidores/proxies.
 */
export function buildGuestInviteUrl(baseUrl, roomCode) {
  const normCode = normalizeRoomCode(roomCode);
  if (normCode.length !== 6) {
    throw new RangeError('Código de sala inválido: esperados 6 caracteres alfanuméricos.');
  }

  const cleanBase = sanitizeWebGuestBaseUrl(baseUrl) || DEFAULT_WEB_GUEST_URL;
  const parsed = new URL(cleanBase);
  parsed.search = '';
  parsed.hash = '';
  return `${parsed.href}#${normCode}`;
}

/**
 * Lê exclusivamente o código de sala do fragmento `#CODIGO` (ignora qualquer `?query`).
 * Retorna código normalizado de 6 caracteres ou string vazia `''`.
 */
export function parseGuestRoomCodeFromHash(hashStr) {
  if (typeof hashStr !== 'string') return '';
  const trimmed = hashStr.trim();
  if (!trimmed) return '';

  const hashIdx = trimmed.indexOf('#');
  if (hashIdx < 0) {
    return '';
  }

  let frag = trimmed.slice(hashIdx + 1);
  // Ignora qualquer query acidental após ou dentro do fragmento
  const qIdx = frag.indexOf('?');
  if (qIdx >= 0) {
    frag = frag.slice(0, qIdx);
  }
  const ampIdx = frag.indexOf('&');
  if (ampIdx >= 0) {
    frag = frag.slice(0, ampIdx);
  }
  // Suporta `#CODIGO` (padrão) e `#sala=CODIGO` (caso compartilhado manualmente com chave no fragmento)
  frag = frag.replace(/^(?:sala|room|code)=/i, '');

  const norm = normalizeRoomCode(frag);
  return norm.length === 6 ? norm : '';
}
