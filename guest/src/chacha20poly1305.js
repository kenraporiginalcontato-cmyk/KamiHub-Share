// KamiHub Desktop v0.7.5 — Implementação oficial RFC 8439 ChaCha20-Poly1305 AEAD
// ESM puro, zero dependências externas, paridade byte-a-byte com o crate `chacha20poly1305` em Rust.

const CHACHA_CONST_0 = 0x61707865; // "expa"
const CHACHA_CONST_1 = 0x3320646e; // "nd 3"
const CHACHA_CONST_2 = 0x79622d32; // "2-by"
const CHACHA_CONST_3 = 0x6b206574; // "te k"

const POLY1305_PRIME = (1n << 130n) - 5n;
const MASK_128 = (1n << 128n) - 1n;

function toUint8Array(input, label) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError(`${label} inválido: esperado Uint8Array ou ArrayBuffer.`);
}

function readU32Le(bytes, offset) {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeU32Le(out, offset, value) {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
  out[offset + 2] = (value >>> 16) & 0xff;
  out[offset + 3] = (value >>> 24) & 0xff;
}

function writeU64Le(out, offset, value) {
  let n = BigInt(value);
  for (let i = 0; i < 8; i += 1) {
    out[offset + i] = Number(n & 0xffn);
    n >>= 8n;
  }
}

function leBytesToBigInt(bytes, offset, length) {
  let acc = 0n;
  for (let i = length - 1; i >= 0; i -= 1) {
    acc = (acc << 8n) | BigInt(bytes[offset + i]);
  }
  return acc;
}

/**
 * Gera um bloco de 64 bytes do fluxo de chaves ChaCha20 (RFC 8439 §2.3).
 */
export function chacha20Block(key32, counterU32, nonce12) {
  const key = toUint8Array(key32, 'Chave');
  const nonce = toUint8Array(nonce12, 'Nonce');
  if (key.length !== 32) {
    throw new RangeError('Chave ChaCha20 deve possuir exatamente 32 bytes.');
  }
  if (nonce.length !== 12) {
    throw new RangeError('Nonce ChaCha20 deve possuir exatamente 12 bytes.');
  }

  const init0 = CHACHA_CONST_0 | 0;
  const init1 = CHACHA_CONST_1 | 0;
  const init2 = CHACHA_CONST_2 | 0;
  const init3 = CHACHA_CONST_3 | 0;
  const init4 = readU32Le(key, 0) | 0;
  const init5 = readU32Le(key, 4) | 0;
  const init6 = readU32Le(key, 8) | 0;
  const init7 = readU32Le(key, 12) | 0;
  const init8 = readU32Le(key, 16) | 0;
  const init9 = readU32Le(key, 20) | 0;
  const init10 = readU32Le(key, 24) | 0;
  const init11 = readU32Le(key, 28) | 0;
  const init12 = (Number(counterU32) >>> 0) | 0;
  const init13 = readU32Le(nonce, 0) | 0;
  const init14 = readU32Le(nonce, 4) | 0;
  const init15 = readU32Le(nonce, 8) | 0;

  let x0 = init0;
  let x1 = init1;
  let x2 = init2;
  let x3 = init3;
  let x4 = init4;
  let x5 = init5;
  let x6 = init6;
  let x7 = init7;
  let x8 = init8;
  let x9 = init9;
  let x10 = init10;
  let x11 = init11;
  let x12 = init12;
  let x13 = init13;
  let x14 = init14;
  let x15 = init15;

  let t = 0;

  // 10 double-rounds (20 rodadas ChaCha20)
  for (let i = 0; i < 10; i += 1) {
    // Coluna 0: (0, 4, 8, 12)
    x0 = (x0 + x4) | 0; t = x12 ^ x0; x12 = (t << 16) | (t >>> 16);
    x8 = (x8 + x12) | 0; t = x4 ^ x8; x4 = (t << 12) | (t >>> 20);
    x0 = (x0 + x4) | 0; t = x12 ^ x0; x12 = (t << 8) | (t >>> 24);
    x8 = (x8 + x12) | 0; t = x4 ^ x8; x4 = (t << 7) | (t >>> 25);

    // Coluna 1: (1, 5, 9, 13)
    x1 = (x1 + x5) | 0; t = x13 ^ x1; x13 = (t << 16) | (t >>> 16);
    x9 = (x9 + x13) | 0; t = x5 ^ x9; x5 = (t << 12) | (t >>> 20);
    x1 = (x1 + x5) | 0; t = x13 ^ x1; x13 = (t << 8) | (t >>> 24);
    x9 = (x9 + x13) | 0; t = x5 ^ x9; x5 = (t << 7) | (t >>> 25);

    // Coluna 2: (2, 6, 10, 14)
    x2 = (x2 + x6) | 0; t = x14 ^ x2; x14 = (t << 16) | (t >>> 16);
    x10 = (x10 + x14) | 0; t = x6 ^ x10; x6 = (t << 12) | (t >>> 20);
    x2 = (x2 + x6) | 0; t = x14 ^ x2; x14 = (t << 8) | (t >>> 24);
    x10 = (x10 + x14) | 0; t = x6 ^ x10; x6 = (t << 7) | (t >>> 25);

    // Coluna 3: (3, 7, 11, 15)
    x3 = (x3 + x7) | 0; t = x15 ^ x3; x15 = (t << 16) | (t >>> 16);
    x11 = (x11 + x15) | 0; t = x7 ^ x11; x7 = (t << 12) | (t >>> 20);
    x3 = (x3 + x7) | 0; t = x15 ^ x3; x15 = (t << 8) | (t >>> 24);
    x11 = (x11 + x15) | 0; t = x7 ^ x11; x7 = (t << 7) | (t >>> 25);

    // Diagonal 0: (0, 5, 10, 15)
    x0 = (x0 + x5) | 0; t = x15 ^ x0; x15 = (t << 16) | (t >>> 16);
    x10 = (x10 + x15) | 0; t = x5 ^ x10; x5 = (t << 12) | (t >>> 20);
    x0 = (x0 + x5) | 0; t = x15 ^ x0; x15 = (t << 8) | (t >>> 24);
    x10 = (x10 + x15) | 0; t = x5 ^ x10; x5 = (t << 7) | (t >>> 25);

    // Diagonal 1: (1, 6, 11, 12)
    x1 = (x1 + x6) | 0; t = x12 ^ x1; x12 = (t << 16) | (t >>> 16);
    x11 = (x11 + x12) | 0; t = x6 ^ x11; x6 = (t << 12) | (t >>> 20);
    x1 = (x1 + x6) | 0; t = x12 ^ x1; x12 = (t << 8) | (t >>> 24);
    x11 = (x11 + x12) | 0; t = x6 ^ x11; x6 = (t << 7) | (t >>> 25);

    // Diagonal 2: (2, 7, 8, 13)
    x2 = (x2 + x7) | 0; t = x13 ^ x2; x13 = (t << 16) | (t >>> 16);
    x8 = (x8 + x13) | 0; t = x7 ^ x8; x7 = (t << 12) | (t >>> 20);
    x2 = (x2 + x7) | 0; t = x13 ^ x2; x13 = (t << 8) | (t >>> 24);
    x8 = (x8 + x13) | 0; t = x7 ^ x8; x7 = (t << 7) | (t >>> 25);

    // Diagonal 3: (3, 4, 9, 14)
    x3 = (x3 + x4) | 0; t = x14 ^ x3; x14 = (t << 16) | (t >>> 16);
    x9 = (x9 + x14) | 0; t = x4 ^ x9; x4 = (t << 12) | (t >>> 20);
    x3 = (x3 + x4) | 0; t = x14 ^ x3; x14 = (t << 8) | (t >>> 24);
    x9 = (x9 + x14) | 0; t = x4 ^ x9; x4 = (t << 7) | (t >>> 25);
  }

  const out = new Uint8Array(64);
  writeU32Le(out, 0, (x0 + init0) >>> 0);
  writeU32Le(out, 4, (x1 + init1) >>> 0);
  writeU32Le(out, 8, (x2 + init2) >>> 0);
  writeU32Le(out, 12, (x3 + init3) >>> 0);
  writeU32Le(out, 16, (x4 + init4) >>> 0);
  writeU32Le(out, 20, (x5 + init5) >>> 0);
  writeU32Le(out, 24, (x6 + init6) >>> 0);
  writeU32Le(out, 28, (x7 + init7) >>> 0);
  writeU32Le(out, 32, (x8 + init8) >>> 0);
  writeU32Le(out, 36, (x9 + init9) >>> 0);
  writeU32Le(out, 40, (x10 + init10) >>> 0);
  writeU32Le(out, 44, (x11 + init11) >>> 0);
  writeU32Le(out, 48, (x12 + init12) >>> 0);
  writeU32Le(out, 52, (x13 + init13) >>> 0);
  writeU32Le(out, 56, (x14 + init14) >>> 0);
  writeU32Le(out, 60, (x15 + init15) >>> 0);
  return out;
}

/**
 * Aplica cifra de fluxo ChaCha20 (XOR com keystream a partir de `counterStartU32`, RFC 8439 §2.4).
 */
export function chacha20Xor(key32, counterStartU32, nonce12, input) {
  const key = toUint8Array(key32, 'Chave');
  const nonce = toUint8Array(nonce12, 'Nonce');
  const data = toUint8Array(input, 'Entrada');
  if (key.length !== 32) {
    throw new RangeError('Chave ChaCha20 deve possuir exatamente 32 bytes.');
  }
  if (nonce.length !== 12) {
    throw new RangeError('Nonce ChaCha20 deve possuir exatamente 12 bytes.');
  }

  const startCounter = Number(counterStartU32) >>> 0;
  const totalBlocks = Math.ceil(data.length / 64);
  if (startCounter + totalBlocks > 0x100000000) {
    throw new RangeError('Contador ChaCha20 excedeu o limite de 32 bits.');
  }

  const out = new Uint8Array(data.length);
  for (let offset = 0, blockIdx = 0; offset < data.length; offset += 64, blockIdx += 1) {
    const keystream = chacha20Block(key, (startCounter + blockIdx) >>> 0, nonce);
    const chunkLen = Math.min(64, data.length - offset);
    for (let i = 0; i < chunkLen; i += 1) {
      out[offset + i] = data[offset + i] ^ keystream[i];
    }
  }
  return out;
}

/**
 * Calcula a tag MAC Poly1305 de 16 bytes (RFC 8439 §2.5) com aritmética exata via BigInt.
 */
export function poly1305Tag(oneTimeKey32, message) {
  const otk = toUint8Array(oneTimeKey32, 'Chave Poly1305');
  const msg = toUint8Array(message, 'Mensagem Poly1305');
  if (otk.length !== 32) {
    throw new RangeError('Chave one-time Poly1305 deve possuir exatamente 32 bytes.');
  }

  const rBytes = otk.slice(0, 16);
  // Clamping oficial RFC 8439 §2.5
  rBytes[3] &= 15;
  rBytes[7] &= 15;
  rBytes[11] &= 15;
  rBytes[15] &= 15;
  rBytes[4] &= 252;
  rBytes[8] &= 252;
  rBytes[12] &= 252;

  const r = leBytesToBigInt(rBytes, 0, 16);
  const s = leBytesToBigInt(otk, 16, 16);

  let acc = 0n;
  for (let offset = 0; offset < msg.length; offset += 16) {
    const blockLen = Math.min(16, msg.length - offset);
    const n = leBytesToBigInt(msg, offset, blockLen) | (1n << BigInt(blockLen * 8));
    acc = ((acc + n) * r) % POLY1305_PRIME;
  }

  let tagInt = (acc + s) & MASK_128;
  const tag = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    tag[i] = Number(tagInt & 0xffn);
    tagInt >>= 8n;
  }
  return tag;
}

function buildAeadMacData(aad, ciphertext) {
  const aadPad = (16 - (aad.length % 16)) % 16;
  const ctPad = (16 - (ciphertext.length % 16)) % 16;
  const total = aad.length + aadPad + ciphertext.length + ctPad + 16;
  const macData = new Uint8Array(total);

  let pos = 0;
  macData.set(aad, pos);
  pos += aad.length + aadPad;
  macData.set(ciphertext, pos);
  pos += ciphertext.length + ctPad;
  writeU64Le(macData, pos, aad.length);
  writeU64Le(macData, pos + 8, ciphertext.length);
  return macData;
}

function constantTimeEqual16(a, b) {
  let diff = 0;
  for (let i = 0; i < 16; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Cifra com AEAD ChaCha20-Poly1305 (RFC 8439 §2.8).
 * Retorna `ciphertext || tag(16 bytes)`.
 */
export function encryptChaCha20Poly1305(key, nonce, plaintext, aad = new Uint8Array(0)) {
  const k = toUint8Array(key, 'Chave');
  const n = toUint8Array(nonce, 'Nonce');
  const pt = toUint8Array(plaintext, 'Plaintext');
  const ad = toUint8Array(aad, 'AAD');

  const otk = chacha20Block(k, 0, n).subarray(0, 32);
  const ciphertext = chacha20Xor(k, 1, n, pt);
  const macData = buildAeadMacData(ad, ciphertext);
  const tag = poly1305Tag(otk, macData);

  const out = new Uint8Array(ciphertext.length + 16);
  out.set(ciphertext, 0);
  out.set(tag, ciphertext.length);
  return out;
}

/**
 * Decifra e autentica AEAD ChaCha20-Poly1305 (RFC 8439 §2.8) com verificação em tempo constante.
 * Lança Error se o pacote for menor que 16 bytes ou se a tag de autenticação falhar.
 */
export function decryptChaCha20Poly1305(key, nonce, ciphertextAndTag, aad = new Uint8Array(0)) {
  const k = toUint8Array(key, 'Chave');
  const n = toUint8Array(nonce, 'Nonce');
  const input = toUint8Array(ciphertextAndTag, 'Ciphertext+Tag');
  const ad = toUint8Array(aad, 'AAD');

  if (k.length !== 32) {
    throw new RangeError('Chave ChaCha20-Poly1305 deve possuir exatamente 32 bytes.');
  }
  if (n.length !== 12) {
    throw new RangeError('Nonce ChaCha20-Poly1305 deve possuir exatamente 12 bytes.');
  }
  if (input.length < 16) {
    throw new Error('Pacote ChaCha20-Poly1305 inválido: tamanho menor que 16 bytes.');
  }

  const ctLen = input.length - 16;
  const ciphertext = input.subarray(0, ctLen);
  const receivedTag = input.subarray(ctLen);

  const otk = chacha20Block(k, 0, n).subarray(0, 32);
  const macData = buildAeadMacData(ad, ciphertext);
  const expectedTag = poly1305Tag(otk, macData);

  if (!constantTimeEqual16(expectedTag, receivedTag)) {
    throw new Error('Falha de autenticação AEAD ChaCha20-Poly1305.');
  }

  return chacha20Xor(k, 1, n, ciphertext);
}
