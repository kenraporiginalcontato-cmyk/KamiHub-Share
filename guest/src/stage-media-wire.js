// KM01: a mensagem inteira cabe em 12 KiB, inclusive o cabeçalho.
// O receptor escolhe 128 bits aleatórios por pedido. Um pacote cancelado
// nunca alimenta outra transferência, mesmo do mesmo SHA-256 na mesma sala.
export const HEADER_BYTES = 24;
export const FRAME_BYTES = 12 * 1024;
export const CHUNK_BYTES = FRAME_BYTES - HEADER_BYTES;
export const MAX_BYTES = 8 * 1024 * 1024;
export const LOW_WATER = 65536;
export const HIGH_WATER = 131072;
const KM01 = 0x4b4d3031;
const hex = bytes => Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
export const newTransferId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const validTransfer = s => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
export const chunkCount = n => Math.ceil(n / CHUNK_BYTES);

export async function sha256Hex(bytes) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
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
  header.setUint16(20, index);
  header.setUint16(22, total);
  new Uint8Array(buffer, HEADER_BYTES).set(bytes);
  return buffer;
}

export function decodeChunk(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength <= HEADER_BYTES || buffer.byteLength > FRAME_BYTES) return null;
  const header = new DataView(buffer);
  if (header.getUint32(0) !== KM01) return null;
  const index = header.getUint16(20), total = header.getUint16(22);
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
export async function sendChunks(dc, blob, transferId, signal, live) {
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
    // O SCTP é compartilhado com o chat e o laser mesmo em canais separados.
    // Dê uma janela entre blocos, inclusive quando o Chromium informa fila
    // vazia. O próximo passo confere de novo cancelamento, sessão e pressão.
    if (index + 1 < total) await new Promise(resolve => setTimeout(resolve,5));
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
