// KM01: a mensagem inteira cabe em 12 KiB, inclusive o cabeçalho.
// O receptor escolhe 128 bits aleatórios por pedido. Um pacote cancelado
// nunca alimenta outra transferência, mesmo do mesmo SHA-256 na mesma sala.
export const HEADER_BYTES = 28;
export const FRAME_BYTES = 12 * 1024;
export const CHUNK_BYTES = FRAME_BYTES - HEADER_BYTES;
export const MAX_BYTES = 1024 * 1024 * 1024;
export const LOW_WATER = 65536;
export const HIGH_WATER = 131072;
const KM01 = 0x4b4d3031;
const HASH_SLICE_BYTES = 4 * 1024 * 1024;
const STREAM_HASH_THRESHOLD = 32 * 1024 * 1024;
const hex = bytes => Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
export const newTransferId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const validTransfer = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
export const chunkCount = n => Math.ceil(n / CHUNK_BYTES);

// Constantes FIPS 180-4 derivadas dos 64 primeiros primos (raiz quadrada e cúbica).
const [SHA_INIT, SHA_K] = (() => {
  const primes = [];
  for (let n = 2; primes.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) primes.push(n);
  }
  const init = Uint32Array.from(primes.slice(0, 8), p => Math.floor((Math.sqrt(p) % 1) * 0x100000000) >>> 0);
  const k = Uint32Array.from(primes, p => Math.floor((Math.cbrt(p) % 1) * 0x100000000) >>> 0);
  return [init, k];
})();

// SHA-256 incremental em streaming para validar arquivos até 1 GB sem copiar tudo em RAM.
export function createSha256() {
  const h = new Uint32Array(SHA_INIT);
  const w = new Uint32Array(64);
  const block = new Uint8Array(64);
  const view = new DataView(block.buffer);
  let buffered = 0;
  let totalBytes = 0;
  const ror = (v, n) => (v >>> n) | (v << (32 - n));

  function compress(src, offset) {
    for (let i = 0; i < 16; i++) {
      const p = offset + i * 4;
      w[i] = ((src[p] << 24) | (src[p + 1] << 16) | (src[p + 2] << 8) | src[p + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const s1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + SHA_K[i] + w[i]) >>> 0;
      const s0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }

  return {
    update(chunk) {
      const src = chunk instanceof Uint8Array
        ? chunk
        : new Uint8Array(chunk.buffer || chunk, chunk.byteOffset || 0, chunk.byteLength);
      let pos = 0;
      totalBytes += src.length;
      if (buffered > 0) {
        const take = Math.min(64 - buffered, src.length);
        block.set(src.subarray(0, take), buffered);
        buffered += take;
        pos += take;
        if (buffered === 64) {
          compress(block, 0);
          buffered = 0;
        }
      }
      while (pos + 64 <= src.length) {
        compress(src, pos);
        pos += 64;
      }
      if (pos < src.length) {
        block.set(src.subarray(pos), 0);
        buffered = src.length - pos;
      }
      return this;
    },
    hex() {
      block[buffered++] = 0x80;
      if (buffered > 56) {
        block.fill(0, buffered, 64);
        compress(block, 0);
        buffered = 0;
      }
      block.fill(0, buffered, 56);
      const hi = Math.floor(totalBytes / 0x20000000);
      const lo = (totalBytes << 3) >>> 0;
      view.setUint32(56, hi);
      view.setUint32(60, lo);
      compress(block, 0);
      const out = new Uint8Array(32);
      const outView = new DataView(out.buffer);
      for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i]);
      return hex(out);
    },
  };
}

export async function sha256Hex(input, signal) {
  if (typeof Blob !== 'undefined' && input instanceof Blob) {
    if (input.size <= STREAM_HASH_THRESHOLD) {
      const buf = await input.arrayBuffer();
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)));
    }
    const hasher = createSha256();
    for (let offset = 0; offset < input.size; offset += HASH_SLICE_BYTES) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      const slice = await input.slice(offset, Math.min(input.size, offset + HASH_SLICE_BYTES)).arrayBuffer();
      hasher.update(new Uint8Array(slice));
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return hasher.hex();
  }
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}

export function encodeChunk(transferId, index, total, bytes) {
  if (!validTransfer(transferId) || !Number.isInteger(index) || !Number.isInteger(total) ||
      index < 0 || index >= total || total > chunkCount(MAX_BYTES) ||
      !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > CHUNK_BYTES ||
      (index+1 < total && bytes.length !== CHUNK_BYTES) ||
      index*CHUNK_BYTES+bytes.length > MAX_BYTES) throw new RangeError('Bloco de mídia inválido.');
  const buffer = new ArrayBuffer(HEADER_BYTES + bytes.byteLength);
  const header = new DataView(buffer);
  header.setUint32(0, KM01);
  for (let i=0; i<16; i++) header.setUint8(4+i, parseInt(transferId.slice(i*2,i*2+2),16));
  header.setUint32(20, index);
  header.setUint32(24, total);
  new Uint8Array(buffer, HEADER_BYTES).set(bytes);
  return buffer;
}

export function decodeChunk(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength <= HEADER_BYTES || buffer.byteLength > FRAME_BYTES) return null;
  const header = new DataView(buffer);
  if (header.getUint32(0) !== KM01) return null;
  const index = header.getUint32(20), total = header.getUint32(24);
  const bytes = new Uint8Array(buffer, HEADER_BYTES);
  if (index >= total || total > chunkCount(MAX_BYTES) ||
      (index+1 < total && bytes.length !== CHUNK_BYTES) || index*CHUNK_BYTES+bytes.length > MAX_BYTES) return null;
  return { transferId:hex(new Uint8Array(buffer,4,16)), index, total, bytes };
}

export function waitForDrain(dc, signal, timeout = 8000) {
  if (signal.aborted || dc.readyState !== 'open') return Promise.resolve(false);
  dc.bufferedAmountLowThreshold = LOW_WATER;
  if (dc.bufferedAmount <= HIGH_WATER) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = ok => {
      clearTimeout(timer);
      clearInterval(recheck);
      dc.removeEventListener('bufferedamountlow', low);
      dc.removeEventListener('close', stop);
      dc.removeEventListener('error', stop);
      signal.removeEventListener('abort', stop);
      resolve(ok);
    };
    const stop = () => finish(false);
    const low = () => { if (dc.bufferedAmount <= LOW_WATER) finish(true); };
    // A fila pode drenar sem outro cruzamento do limiar após um envio
    // concorrente. Só conferir enquanto houver um bloco de fato retido.
    const recheck = setInterval(low,100);
    const timer = setTimeout(stop,timeout);
    dc.addEventListener('bufferedamountlow',low);
    dc.addEventListener('close',stop);
    dc.addEventListener('error',stop);
    signal.addEventListener('abort',stop);
    if (signal.aborted || dc.readyState !== 'open') stop();
    else low();
  });
}

// Ler uma fatia por vez evita uma cópia de 8 MiB por destinatário. A espera
// no SCTP nunca bloqueia mensagens de cancelamento ou callbacks dos controles.
export async function sendChunks(dc, blob, transferId, signal, live, onProgress) {
  if (!blob.size || blob.size > MAX_BYTES) return false;
  dc.bufferedAmountLowThreshold = LOW_WATER;
  const total = chunkCount(blob.size);
  for (let index = 0; index < total; index++) {
    if (signal.aborted || !live()) return false;
    const part = blob.slice(index * CHUNK_BYTES, (index+1) * CHUNK_BYTES);
    const bytes = new Uint8Array(await part.arrayBuffer());
    // Outro envio pode ter enchido a fila no mesmo evento de drenagem.
    // Reavaliar sem ceder o turno entre a última conferência e send().
    while (dc.bufferedAmount > HIGH_WATER) {
      if (!(await waitForDrain(dc,signal))) return false;
    }
    if (signal.aborted || !live() || dc.readyState !== 'open') return false;
    dc.send(encodeChunk(transferId,index,total,bytes));
    if (onProgress && (index === 0 || (index & 15) === 15 || index + 1 === total)) {
      onProgress(index + 1, total);
    }
    // O SCTP é compartilhado com o chat e o laser mesmo em canais separados.
    // Dê uma janela no primeiro bloco e a cada 8 blocos (~96 KiB) para manter
    // cancelamentos e eventos responsivos sem engasgar vídeos grandes até 1 GB.
    if (index + 1 < total && (index === 0 || (index & 7) === 7)) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  return true;
}

export class StageMediaCache {
  constructor(limit = 48*1024*1024) {
    this.limit = limit;
    this.clear();
  }
  clear() {
    this.entries = new Map();
    this.bytes = 0;
  }
  get(hash) {
    const value = this.entries.get(hash);
    if (!value) return null;
    this.entries.delete(hash);
    value.lastUsed = performance.now();
    this.entries.set(hash,value);
    return value;
  }
  set(hash, {blob,mime,mediaKind,aspect,hasAudio,animated}) {
    if (!blob.size || blob.size > this.limit) return false;
    if (this.get(hash)) return true;
    while (this.bytes + blob.size > this.limit || this.entries.size >= 256) {
      const oldest = this.entries.keys().next().value;
      this.bytes -= this.entries.get(oldest).blob.size;
      this.entries.delete(oldest);
    }
    this.entries.set(hash,{blob,mime,mediaKind,aspect,hasAudio,animated,lastUsed:performance.now()});
    this.bytes += blob.size;
    return true;
  }
}
