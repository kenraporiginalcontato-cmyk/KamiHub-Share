// KamiHub Desktop v0.7.5 — Implementação oficial BLAKE3 (256-bit, single-chunk e Merkle tree multi-chunk)
// ESM puro, zero dependências externas, paridade byte-a-byte com o crate `blake3` em Rust.
// Módulo autocontido da ponte Web Guest (`web-guest/src/blake3-lite.js`).

const OUT_LEN = 32;
const BLOCK_LEN = 64;
const CHUNK_LEN = 1024;

const CHUNK_START = 1 << 0; // 1
const CHUNK_END = 1 << 1; // 2
const PARENT = 1 << 2; // 4
const ROOT = 1 << 3; // 8

const IV = new Uint32Array([
  0x6a09e667,
  0xbb67ae85,
  0x3c6ef372,
  0xa54ff53a,
  0x510e527f,
  0x9b05688c,
  0x1f83d9ab,
  0x5be0cd19,
]);

const MSG_PERMUTATION = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];

// Pré-computa a permutação dos 16 índices de mensagem para cada uma das 7 rodadas.
const MSG_SCHEDULE = (() => {
  const rounds = [];
  let cur = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  for (let r = 0; r < 7; r += 1) {
    rounds.push(cur);
    const next = new Uint8Array(16);
    for (let i = 0; i < 16; i += 1) {
      next[i] = cur[MSG_PERMUTATION[i]];
    }
    cur = next;
  }
  return rounds;
})();

const HEX_LUT = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const UTF8_ENCODER = new TextEncoder();
const PIN_DOMAIN_PREFIX = UTF8_ENCODER.encode('kamihub-personal-pin-v1:');

export const DEFAULT_PIN_ITERATIONS = 16384;
const MIN_PIN_ITERATIONS = 4096;
const MAX_PIN_ITERATIONS = 131072;

/**
 * Converte string hexadecimal (par, apenas `[0-9a-fA-F]`) em `Uint8Array`.
 */
export function hexToBytes(hex) {
  if (typeof hex !== 'string') {
    throw new TypeError('Valor hexadecimal inválido: esperado string.');
  }
  const clean = hex.trim();
  if (clean.length % 2 !== 0) {
    throw new RangeError('String hexadecimal deve possuir comprimento par.');
  }
  const len = clean.length >>> 1;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    const hi = parseHexNibble(clean.charCodeAt(i * 2));
    const lo = parseHexNibble(clean.charCodeAt(i * 2 + 1));
    if (hi < 0 || lo < 0) {
      throw new RangeError('String hexadecimal contém caractere inválido.');
    }
    out[i] = (hi << 4) | lo;
  }
  return out;
}

function parseHexNibble(code) {
  if (code >= 48 && code <= 57) return code - 48; // '0'..'9'
  if (code >= 97 && code <= 102) return code - 87; // 'a'..'f'
  if (code >= 65 && code <= 70) return code - 55; // 'A'..'F'
  return -1;
}

/**
 * Converte bytes (`Uint8Array`, `ArrayBuffer` ou `ArrayBufferView`) em hex minúsculo.
 */
export function bytesToHex(bytes) {
  const view = normalizeBinaryView(bytes);
  let out = '';
  for (let i = 0; i < view.length; i += 1) {
    out += HEX_LUT[view[i]];
  }
  return out;
}

function normalizeBinaryView(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('Entrada binária inválida: esperado Uint8Array ou ArrayBuffer.');
}

function normalizeInputBytes(input) {
  if (typeof input === 'string') return UTF8_ENCODER.encode(input);
  return normalizeBinaryView(input);
}

/**
 * Função de compressão BLAKE3 escrevendo as 8 primeiras palavras (chaining value / saída de 32 bytes).
 * Seguro quando `out8 === cv`.
 */
function compress8(cv, m, counterLow, counterHigh, blockLen, flags, out8) {
  let s0 = cv[0] | 0;
  let s1 = cv[1] | 0;
  let s2 = cv[2] | 0;
  let s3 = cv[3] | 0;
  let s4 = cv[4] | 0;
  let s5 = cv[5] | 0;
  let s6 = cv[6] | 0;
  let s7 = cv[7] | 0;
  let s8 = IV[0] | 0;
  let s9 = IV[1] | 0;
  let s10 = IV[2] | 0;
  let s11 = IV[3] | 0;
  let s12 = counterLow | 0;
  let s13 = counterHigh | 0;
  let s14 = blockLen | 0;
  let s15 = flags | 0;

  let t = 0;

  for (let r = 0; r < 7; r += 1) {
    const sched = MSG_SCHEDULE[r];

    // Coluna 0: G(0, 4, 8, 12, m[sched[0]], m[sched[1]])
    s0 = (s0 + s4 + m[sched[0]]) | 0;
    t = s12 ^ s0;
    s12 = (t >>> 16) | (t << 16);
    s8 = (s8 + s12) | 0;
    t = s4 ^ s8;
    s4 = (t >>> 12) | (t << 20);
    s0 = (s0 + s4 + m[sched[1]]) | 0;
    t = s12 ^ s0;
    s12 = (t >>> 8) | (t << 24);
    s8 = (s8 + s12) | 0;
    t = s4 ^ s8;
    s4 = (t >>> 7) | (t << 25);

    // Coluna 1: G(1, 5, 9, 13, m[sched[2]], m[sched[3]])
    s1 = (s1 + s5 + m[sched[2]]) | 0;
    t = s13 ^ s1;
    s13 = (t >>> 16) | (t << 16);
    s9 = (s9 + s13) | 0;
    t = s5 ^ s9;
    s5 = (t >>> 12) | (t << 20);
    s1 = (s1 + s5 + m[sched[3]]) | 0;
    t = s13 ^ s1;
    s13 = (t >>> 8) | (t << 24);
    s9 = (s9 + s13) | 0;
    t = s5 ^ s9;
    s5 = (t >>> 7) | (t << 25);

    // Coluna 2: G(2, 6, 10, 14, m[sched[4]], m[sched[5]])
    s2 = (s2 + s6 + m[sched[4]]) | 0;
    t = s14 ^ s2;
    s14 = (t >>> 16) | (t << 16);
    s10 = (s10 + s14) | 0;
    t = s6 ^ s10;
    s6 = (t >>> 12) | (t << 20);
    s2 = (s2 + s6 + m[sched[5]]) | 0;
    t = s14 ^ s2;
    s14 = (t >>> 8) | (t << 24);
    s10 = (s10 + s14) | 0;
    t = s6 ^ s10;
    s6 = (t >>> 7) | (t << 25);

    // Coluna 3: G(3, 7, 11, 15, m[sched[6]], m[sched[7]])
    s3 = (s3 + s7 + m[sched[6]]) | 0;
    t = s15 ^ s3;
    s15 = (t >>> 16) | (t << 16);
    s11 = (s11 + s15) | 0;
    t = s7 ^ s11;
    s7 = (t >>> 12) | (t << 20);
    s3 = (s3 + s7 + m[sched[7]]) | 0;
    t = s15 ^ s3;
    s15 = (t >>> 8) | (t << 24);
    s11 = (s11 + s15) | 0;
    t = s7 ^ s11;
    s7 = (t >>> 7) | (t << 25);

    // Diagonal 0: G(0, 5, 10, 15, m[sched[8]], m[sched[9]])
    s0 = (s0 + s5 + m[sched[8]]) | 0;
    t = s15 ^ s0;
    s15 = (t >>> 16) | (t << 16);
    s10 = (s10 + s15) | 0;
    t = s5 ^ s10;
    s5 = (t >>> 12) | (t << 20);
    s0 = (s0 + s5 + m[sched[9]]) | 0;
    t = s15 ^ s0;
    s15 = (t >>> 8) | (t << 24);
    s10 = (s10 + s15) | 0;
    t = s5 ^ s10;
    s5 = (t >>> 7) | (t << 25);

    // Diagonal 1: G(1, 6, 11, 12, m[sched[10]], m[sched[11]])
    s1 = (s1 + s6 + m[sched[10]]) | 0;
    t = s12 ^ s1;
    s12 = (t >>> 16) | (t << 16);
    s11 = (s11 + s12) | 0;
    t = s6 ^ s11;
    s6 = (t >>> 12) | (t << 20);
    s1 = (s1 + s6 + m[sched[11]]) | 0;
    t = s12 ^ s1;
    s12 = (t >>> 8) | (t << 24);
    s11 = (s11 + s12) | 0;
    t = s6 ^ s11;
    s6 = (t >>> 7) | (t << 25);

    // Diagonal 2: G(2, 7, 8, 13, m[sched[12]], m[sched[13]])
    s2 = (s2 + s7 + m[sched[12]]) | 0;
    t = s13 ^ s2;
    s13 = (t >>> 16) | (t << 16);
    s8 = (s8 + s13) | 0;
    t = s7 ^ s8;
    s7 = (t >>> 12) | (t << 20);
    s2 = (s2 + s7 + m[sched[13]]) | 0;
    t = s13 ^ s2;
    s13 = (t >>> 8) | (t << 24);
    s8 = (s8 + s13) | 0;
    t = s7 ^ s8;
    s7 = (t >>> 7) | (t << 25);

    // Diagonal 3: G(3, 4, 9, 14, m[sched[14]], m[sched[15]])
    s3 = (s3 + s4 + m[sched[14]]) | 0;
    t = s14 ^ s3;
    s14 = (t >>> 16) | (t << 16);
    s9 = (s9 + s14) | 0;
    t = s4 ^ s9;
    s4 = (t >>> 12) | (t << 20);
    s3 = (s3 + s4 + m[sched[15]]) | 0;
    t = s14 ^ s3;
    s14 = (t >>> 8) | (t << 24);
    s9 = (s9 + s14) | 0;
    t = s4 ^ s9;
    s4 = (t >>> 7) | (t << 25);
  }

  out8[0] = (s0 ^ s8) >>> 0;
  out8[1] = (s1 ^ s9) >>> 0;
  out8[2] = (s2 ^ s10) >>> 0;
  out8[3] = (s3 ^ s11) >>> 0;
  out8[4] = (s4 ^ s12) >>> 0;
  out8[5] = (s5 ^ s13) >>> 0;
  out8[6] = (s6 ^ s14) >>> 0;
  out8[7] = (s7 ^ s15) >>> 0;
}

function loadBlockWords(bytes, offset, len, outWords) {
  outWords.fill(0);
  const fullWords = len >>> 2;
  let p = offset;
  for (let i = 0; i < fullWords; i += 1) {
    outWords[i] =
      (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0;
    p += 4;
  }
  const rem = len & 3;
  if (rem > 0) {
    let w = bytes[p];
    if (rem > 1) w |= bytes[p + 1] << 8;
    if (rem > 2) w |= bytes[p + 2] << 16;
    outWords[fullWords] = w >>> 0;
  }
}

function writeWordsToBytes(words8, out32) {
  for (let i = 0; i < 8; i += 1) {
    const w = words8[i];
    const base = i * 4;
    out32[base] = w & 0xff;
    out32[base + 1] = (w >>> 8) & 0xff;
    out32[base + 2] = (w >>> 16) & 0xff;
    out32[base + 3] = (w >>> 24) & 0xff;
  }
}

function compressChunk(bytes, offset, len, chunkCounter, isRoot, blockWords, outCv) {
  const counterLow = chunkCounter >>> 0;
  const counterHigh = Math.floor(chunkCounter / 0x100000000) >>> 0;

  if (len === 0) {
    blockWords.fill(0);
    compress8(IV, blockWords, counterLow, counterHigh, 0, CHUNK_START | CHUNK_END | (isRoot ? ROOT : 0), outCv);
    return;
  }

  outCv.set(IV);
  const numBlocks = Math.ceil(len / BLOCK_LEN);
  for (let b = 0; b < numBlocks; b += 1) {
    const blockOffset = offset + b * BLOCK_LEN;
    const blockLen = Math.min(BLOCK_LEN, len - b * BLOCK_LEN);
    loadBlockWords(bytes, blockOffset, blockLen, blockWords);
    let flags = 0;
    if (b === 0) flags |= CHUNK_START;
    if (b === numBlocks - 1) {
      flags |= CHUNK_END;
      if (isRoot) flags |= ROOT;
    }
    compress8(outCv, blockWords, counterLow, counterHigh, blockLen, flags, outCv);
  }
}

function compressParent(leftCv, rightCv, isRoot, blockWords, outCv) {
  blockWords.set(leftCv, 0);
  blockWords.set(rightCv, 8);
  compress8(IV, blockWords, 0, 0, BLOCK_LEN, isRoot ? PARENT | ROOT : PARENT, outCv);
}

/**
 * Calcula o hash BLAKE3 oficial de 256 bits (32 bytes).
 * Aceita `Uint8Array | ArrayBuffer | ArrayBufferView | string` (UTF-8).
 */
export function blake3(input) {
  const bytes = normalizeInputBytes(input);
  const blockWords = new Uint32Array(16);
  const outWords = new Uint32Array(8);
  const outBytes = new Uint8Array(OUT_LEN);

  // Caminho rápido para entradas de até 1 chunk (<= 1024 bytes)
  if (bytes.length <= CHUNK_LEN) {
    compressChunk(bytes, 0, bytes.length, 0, true, blockWords, outWords);
    writeWordsToBytes(outWords, outBytes);
    return outBytes;
  }

  // Árvore de Merkle multi-chunk (> 1024 bytes)
  const cvStack = [];
  let offset = 0;
  let chunkCounter = 0;

  while (bytes.length - offset > CHUNK_LEN) {
    const cv = new Uint32Array(8);
    compressChunk(bytes, offset, CHUNK_LEN, chunkCounter, false, blockWords, cv);
    offset += CHUNK_LEN;
    chunkCounter += 1;

    let totalChunks = chunkCounter;
    let curCv = cv;
    while ((totalChunks & 1) === 0) {
      const leftCv = cvStack.pop();
      const merged = new Uint32Array(8);
      compressParent(leftCv, curCv, false, blockWords, merged);
      curCv = merged;
      totalChunks = Math.floor(totalChunks / 2);
    }
    cvStack.push(curCv);
  }

  // Chunk final (1..=1024 bytes)
  const remaining = bytes.length - offset;
  compressChunk(bytes, offset, remaining, chunkCounter, false, blockWords, outWords);

  // Reduz a pilha direita -> esquerda até o nó raiz com flag ROOT
  while (cvStack.length > 0) {
    const leftCv = cvStack.pop();
    const isRoot = cvStack.length === 0;
    compressParent(leftCv, outWords, isRoot, blockWords, outWords);
  }

  writeWordsToBytes(outWords, outBytes);
  return outBytes;
}

/**
 * Calcula o hash BLAKE3 oficial em hexadecimal minúsculo (64 caracteres).
 */
export function blake3Hex(input) {
  return bytesToHex(blake3(input));
}

/**
 * Derivação iterada de PIN pessoal (paridade byte-a-byte com o daemon Rust).
 */
export function derivePersonalPinHash(saltHex, pin, iterations = DEFAULT_PIN_ITERATIONS) {
  const salt = hexToBytes(saltHex);
  if (salt.length !== 16) {
    throw new RangeError('Salt inválido: esperados exatamente 16 bytes (32 caracteres hex).');
  }
  const pinBytes = UTF8_ENCODER.encode(String(pin ?? ''));
  const rawIters = Number(iterations);
  const iters = Number.isFinite(rawIters)
    ? Math.max(MIN_PIN_ITERATIONS, Math.min(MAX_PIN_ITERATIONS, Math.trunc(rawIters)))
    : DEFAULT_PIN_ITERATIONS;

  const initBuf = new Uint8Array(PIN_DOMAIN_PREFIX.length + salt.length + pinBytes.length);
  initBuf.set(PIN_DOMAIN_PREFIX, 0);
  initBuf.set(salt, PIN_DOMAIN_PREFIX.length);
  initBuf.set(pinBytes, PIN_DOMAIN_PREFIX.length + salt.length);

  const acc = blake3(initBuf);

  const buf = new Uint8Array(32 + 16 + 4);
  buf.set(salt, 32);
  const blockWords = new Uint32Array(16);
  const outWords = new Uint32Array(8);
  const singleBlockFlags = CHUNK_START | CHUNK_END | ROOT;

  for (let i = 1; i < iters; i += 1) {
    buf.set(acc, 0);
    buf[48] = i & 0xff;
    buf[49] = (i >>> 8) & 0xff;
    buf[50] = (i >>> 16) & 0xff;
    buf[51] = (i >>> 24) & 0xff;

    loadBlockWords(buf, 0, 52, blockWords);
    compress8(IV, blockWords, 0, 0, 52, singleBlockFlags, outWords);
    writeWordsToBytes(outWords, acc);
  }

  return bytesToHex(acc);
}

/**
 * Calcula a prova criptográfica challenge-response do Modo Meu PC (sem jamais enviar o PIN na rede).
 */
export function computePersonalProof(challengeId, nonceHex, peerId, derivedHashHex) {
  return blake3Hex(
    `kamihub-personal-proof-v1:${String(challengeId ?? '')}:${String(nonceHex ?? '')}:${String(peerId ?? '')}:${String(derivedHashHex ?? '')}`,
  );
}
