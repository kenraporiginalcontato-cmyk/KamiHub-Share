// Nenhum caminho ou endereço fornecido pelo usuário é aberto. O tipo do Blob
// e a extensão também não são confiáveis, inclusive na área de transferência.
const MB = 1024 ** 2;
const GB = 1024 * MB;
const MAX_BYTES = GB;
const MAX_EDGE = 2560;
const MAX_GIF_BYTES = 64 * MB;
const MAX_VIDEO_SEC = 3600;
const STREAM_VIDEO_THRESHOLD = 16 * MB;
const INVALID = 'Mídia inválida, incompleta ou incompatível. Escolha outro arquivo.';

class MediaError extends Error {}

function check(ok, message = INVALID) {
  if (!ok) throw new MediaError(message);
}

function formatSizeLimit(limit) {
  if (limit >= GB && limit % GB === 0) return `${limit / GB} GB`;
  if (limit >= GB) return `${(limit / GB).toFixed(1)} GB`;
  return `${Math.round(limit / MB)} MB`;
}

function checkSize(size, limit) {
  check(size <= limit, `O limite é de ${formatSizeLimit(limit)}. Recorte ou comprima a mídia antes de enviar.`);
}

function dimensions(width, height, frames = 1) {
  check(width > 0 && height > 0 && frames > 0);
  // Recuse imagens gigantes antes de pedir a primeira alocação ao decodificador.
  check(Math.max(width, height) <= 8192 && width * height <= 16 * MB &&
    frames <= 600 && width * height * frames <= 128 * MB,
    'A resolução ou a quantidade de quadros é muito alta. Reduza ou recorte a mídia.');
  return {width, height, animated: frames > 1, aspect: Math.min(5, Math.max(0.2, width / height))};
}

const tag = (b, p, n = 4) => String.fromCharCode(...b.subarray(p, p + n));
const le16 = (b, p) => b[p] | b[p + 1] << 8;
const le24 = (b, p) => le16(b, p) | b[p + 2] << 16;

// Serve também no primeiro fragmento KM01. Uma assinatura compatível só
// autoriza continuar a recepção. O arquivo montado ainda passa pela inspeção.
export function sniffStageMedia(bytes) {
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
  if (!ArrayBuffer.isView(bytes)) return null;
  const b = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(b, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (tag(b, 0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(tag(b, 0, 6))) return 'image/gif';
  if (tag(b, 0) === 'RIFF' && tag(b, 8) === 'WEBP') return 'image/webp';
  if (tag(b, 0) === '\x1aE\xdf\xa3') return 'video/webm';
  if (tag(b, 4) === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|qt  |M4V |dash|MSNV|3gp\d)$/.test(tag(b, 8))) return 'video/mp4';
  if (tag(b, 0, 2) === 'BM') return 'image/bmp';
  return null;
}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

async function verifyPngCrc(b, view, chunks, signal) {
  let pauseAt = MB;
  for (const [offset,end] of chunks) {
    let crc = -1;
    // O CRC de um print 4K não deve prender o loop da UI por todo o arquivo.
    for (let p = offset; p < end; ) {
      const stop = Math.min(end, pauseAt);
      while (p < stop) crc = (crc >>> 8) ^ crcTable[(crc ^ b[p++]) & 255];
      if (p >= pauseAt) {
        pauseAt += MB;
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        if (signal?.aborted) throw canceled();
      }
    }
    check((~crc >>> 0) === view.getUint32(end));
  }
}

function png(b, view) {
  let frames = 0, declared = 0, imageBytes = 0;
  const width = view.getUint32(16), height = view.getUint32(20);
  check(view.getUint32(8) === 13 && tag(b, 12) === 'IHDR');
  dimensions(width, height);
  const depths = {0:[1,2,4,8,16], 2:[8,16], 3:[1,2,4,8], 4:[8,16], 6:[8,16]};
  check(depths[b[25]]?.includes(b[24]) && !b[26] && !b[27] && b[28] <= 1);
  const chunks = [];
  for (let i = 8, count = 0; i < b.length; ) {
    const size = view.getUint32(i), type = tag(b, i + 4), end = i + 8 + size;
    check(++count <= 8192 && end + 4 <= b.length && (type !== 'IHDR' || i === 8));
    chunks.push([i+4,end]);
    if (type === 'IDAT') imageBytes += size;
    if (type === 'acTL') {
      check(!declared && !imageBytes && size === 8);
      declared = view.getUint32(i + 8);
      dimensions(width, height, declared);
    }
    if (type === 'fcTL') {
      check(size === 26 && ++frames <= declared);
      check(view.getUint32(i + 12) + view.getUint32(i + 20) <= width &&
        view.getUint32(i + 16) + view.getUint32(i + 24) <= height);
    }
    i = end + 4;
    if (type === 'IEND') {
      check(!size && imageBytes >= 8 && i === b.length && frames === declared);
      return {...dimensions(width, height, frames || 1), chunks};
    }
  }
  throw new MediaError(INVALID);
}

function jpeg(b, view) {
  check(tag(b, b.length - 2) === '\xff\xd9');
  let info;
  for (let i = 2, count = 0; i < b.length; ) {
    check(b[i++] === 255 && ++count <= 8192);
    while (b[i] === 255) i++;
    const marker = b[i++], size = view.getUint16(i);
    check(size >= 2 && i + size < b.length - 2);
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      check(size >= 11 && !info);
      info = dimensions(view.getUint16(i + 5), view.getUint16(i + 3));
    }
    if (marker === 0xda) {
      check(info && size >= 8);
      return info;
    }
    i += size;
  }
  throw new MediaError(INVALID);
}

// Um 0x2c solto dentro de comentários, paletas ou dados LZW não é um quadro.
function gif(b) {
  const width = le16(b, 6), height = le16(b, 8);
  const tableSize = flags => flags & 128 ? 6 << (flags & 7) : 0;
  const globalPalette = tableSize(b[10]);
  dimensions(width, height);
  let frames = 0, i = 13 + globalPalette;
  while (i < b.length) {
    const code = b[i++];
    if (code === 0x3b) {
      check(i === b.length);
      return dimensions(width, height, frames);
    }
    if (code === 0x21) {
      const label = b[i++];
      check([0xf9, 0xfe, 0xff, 0x01].includes(label));
      if (label === 0xf9) check(b[i] === 4 && b[i + 5] === 0);
    } else {
      check(code === 0x2c && i + 9 <= b.length);
      const w = le16(b, i + 4), h = le16(b, i + 6);
      const localPalette = tableSize(b[i + 8]);
      check((globalPalette || localPalette) && w && h &&
        le16(b, i) + w <= width && le16(b, i + 2) + h <= height);
      dimensions(width, height, ++frames);
      i += 9 + localPalette;
      check(b[i] >= 2 && b[i] <= 8 && b[i + 1] > 0);
      i++;
    }
    while (b[i]) i += 1 + b[i];
    check(b[i++] === 0);
  }
  throw new MediaError(INVALID);
}

function webp(b, view) {
  check(view.getUint32(4, true) + 8 === b.length);
  let count = 0;
  function image(i, end, canvas) {
    let info = canvas, animated = false, animHeader = false, frames = 0, pixels = false;
    while (i < end) {
      const type = tag(b, i), size = view.getUint32(i + 4, true), p = i + 8;
      i = p + size + (size & 1);
      check(++count <= 8192 && i <= end);
      if (type === 'VP8X') {
        check(!canvas && p === 20 && size === 10);
        info = dimensions(1 + le24(b, p + 4), 1 + le24(b, p + 7));
        animated = Boolean(b[p] & 2);
      } else if (type === 'ANIM') {
        check(animated && !animHeader && size === 6);
        animHeader = true;
      } else if (type === 'ANMF') {
        check(animHeader && size >= 30);
        const frame = dimensions(1 + le24(b, p + 6), 1 + le24(b, p + 9));
        check(le24(b, p) * 2 + frame.width <= info.width && le24(b, p + 3) * 2 + frame.height <= info.height);
        dimensions(info.width, info.height, ++frames);
        image(p + 16, p + size, frame);
      } else if (type === 'VP8 ' || type === 'VP8L') {
        check(!pixels && !animated);
        pixels = true;
        let raw;
        if (type === 'VP8 ') {
          check(size > 10 && tag(b, p + 3, 3) === '\x9d\x01\x2a');
          raw = dimensions(le16(b, p + 6) & 16383, le16(b, p + 8) & 16383);
        } else {
          check(size > 5 && b[p] === 0x2f);
          const wh = view.getUint32(p + 1, true);
          raw = dimensions((wh & 16383) + 1, ((wh >>> 14) & 16383) + 1);
        }
        check(!info || (info.width === raw.width && info.height === raw.height));
        info = raw;
      }
    }
    check(animated ? frames > 0 : pixels);
    return {...info, animated};
  }
  return image(12, b.length);
}

// No Chromium, audioTracks pode estar ausente e webkitAudioDecodedByteCount
// ainda vale zero ao receber loadedmetadata. Leia as tabelas de faixas sem
// iniciar reprodução, decodificar áudio ou procurar texto dentro das amostras.
function mp4Audio(b, view) {
  let hasAudio = false, video = false, samples = false, count = 0;
  const path = ['moov', 'trak', 'mdia'];
  function boxes(i, end, depth) {
    while (i < end) {
      let size = view.getUint32(i), p = i + 8;
      const type = tag(b, i + 4);
      if (size === 1) {
        check(view.getUint32(p) === 0);
        size = view.getUint32(p + 4);
        p += 8;
      } else if (!size) size = end - i;
      check(++count <= 8192 && i + size >= p && i + size <= end);
      i += size;
      if (type === path[depth]) boxes(p, i, depth + 1);
      if (depth === 0 && type === 'mdat' && p < i) samples = true;
      if (depth === 3 && type === 'hdlr') {
        check(p + 12 <= i);
        const handler = tag(b, p + 8);
        if (handler === 'soun') hasAudio = true;
        if (handler === 'vide') video = true;
      }
    }
  }
  boxes(0, b.length, 0);
  check(video && samples);
  return hasAudio;
}

function webmAudio(b) {
  let webm = false, video = false, samples = false, hasAudio = false, count = 0;
  // EBML usa inteiros de tamanho variável para IDs e comprimentos. O bit
  // que sinaliza o tamanho integra o ID, mas é removido do comprimento.
  function elements(i, end, parent) {
    function read(id) {
      const first = b[i++], n = Math.clz32(first) - 23;
      check(n <= (id ? 4 : 8) && i + n - 1 <= end);
      const mask = 255 >>> n;
      let value = id ? first : first & mask, unknown = value === mask;
      for (let j = 1; j < n; j++) {
        unknown &&= b[i] === 255;
        value = value * 256 + b[i++];
      }
      return unknown && !id ? end - i : value;
    }
    while (i < end) {
      const id = read(true), size = read(false), next = i + size;
      check(++count <= 8192 && next <= end);
      if ((!parent && (id === 0x1a45dfa3 || id === 0x18538067)) ||
          (parent === 0x18538067 && id === 0x1654ae6b) ||
          (parent === 0x1654ae6b && id === 0xae)) elements(i, next, id);
      if (parent === 0x1a45dfa3 && id === 0x4282) webm = size === 4 && tag(b, i) === 'webm';
      if (parent === 0x18538067 && id === 0x1f43b675 && size) samples = true;
      if (parent === 0xae && id === 0x83) {
        check(size > 0 && size <= 8);
        let type = 0;
        while (i < next) type = type * 256 + b[i++];
        if (type === 1) video = true;
        if (type === 2) hasAudio = true;
      }
      i = next;
    }
  }
  elements(0, b.length, 0);
  check(webm && video && samples);
  return hasAudio;
}

function canceled() {
  const error = new MediaError('Leitura da mídia cancelada.');
  error.name = 'AbortError';
  return error;
}

// O decodificador pode terminar depois de a sala fechar. Libere inclusive
// um ImageBitmap recebido depois do cancelamento ou do prazo.
function bounded(promise, signal) {
  return new Promise((resolve, reject) => {
    let expired = false;
    const abort = () => finish(reject, canceled());
    const timer = setTimeout(() => finish(reject, new MediaError('A leitura da mídia demorou demais.')), 8000);
    function finish(done, value) {
      expired = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      done(value);
    }
    signal?.addEventListener('abort', abort, {once: true});
    if (signal?.aborted) abort();
    promise.then(value => expired ? value?.close?.() : finish(resolve, value), error => finish(reject, error));
  });
}

async function videoInfo(blob, hasAudio, signal) {
  check(typeof document !== 'undefined', 'Abra o vídeo em um navegador compatível para verificar a duração.');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  const url = URL.createObjectURL(blob);
  try {
    await bounded(new Promise((resolve, reject) => {
      video.onerror = () => reject(new MediaError('O aparelho não conseguiu ler este vídeo. Tente outro MP4 ou WebM.'));
      video.onloadedmetadata = resolve;
      video.src = url;
    }), signal);
    const {duration, videoWidth, videoHeight} = video;
    check(Number.isFinite(duration) && duration > 0, 'O vídeo precisa ter uma duração válida.');
    check(duration <= MAX_VIDEO_SEC, 'Recorte o vídeo para no máximo 60 minutos.');
    return {...dimensions(videoWidth, videoHeight), hasAudio, duration, mediaKind: 'video', blob, mime: blob.type};
  } finally {
    video.onerror = video.onloadedmetadata = null;
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}

async function optimize(bitmap, original, signal) {
  const scale = Math.min(1, MAX_EDGE / Math.max(original.width, original.height));
  const width = Math.max(1, Math.round(original.width * scale));
  const height = Math.max(1, Math.round(original.height * scale));
  const offscreen = typeof OffscreenCanvas !== 'undefined' && OffscreenCanvas.prototype.convertToBlob;
  const canvas = offscreen ? new OffscreenCanvas(width,height) : document.createElement('canvas');
  if (!offscreen) {
    canvas.width = width;
    canvas.height = height;
  }
  try {
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const encode = type => bounded(offscreen
      ? canvas.convertToBlob({type,quality:.94})
      : new Promise(resolve => canvas.toBlob(resolve, type, .94)), signal);
    // Preserva PNG nítido em prints leves; fotos densas ou 4K vão em WebP 0.94 de alta fidelidade.
    let blob;
    if (original.mime === 'image/png' && scale < 1 && original.blob.size <= 4 * MB) {
      blob = await encode('image/png');
    }
    if (!blob?.size || blob.size > 2 * MB || blob.size >= original.blob.size) {
      blob = await encode('image/webp');
    }
    if (!blob || !blob.size || blob.size >= original.blob.size ||
        !['image/webp', 'image/png'].includes(blob.type)) return original;
    return {...original, ...dimensions(width, height), blob, mime: blob.type};
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// No worker, o PNG já está em memória para verificação. ImageDecoder evita
// uma segunda leitura do Blob. A moldura devolvida é fechada em inspect().
async function decodePrint(bytes, blob) {
  if (typeof ImageDecoder === 'function') {
    let decoder;
    try {
      decoder = new ImageDecoder({type:'image/png', data:bytes});
      return (await decoder.decode({frameIndex:0})).image;
    } catch (error) {
      if (error.name !== 'NotSupportedError') throw error;
    } finally {
      decoder?.close();
    }
  }
  return createImageBitmap(blob);
}

const imageReaders = {'image/png': png, 'image/jpeg': jpeg, 'image/gif': gif, 'image/webp': webp};

async function inspect(input, {maxBytes = MAX_BYTES, signal} = {}, sending) {
  try {
    if (signal?.aborted) throw canceled();
    check(input instanceof Blob && input.size > 0, 'Escolha um arquivo de imagem ou vídeo.');
    check(Number.isSafeInteger(maxBytes) && maxBytes > 0, 'O limite de mídia da sala é inválido.');
    const limit = Math.min(MAX_BYTES, maxBytes);
    // A local PNG can be larger than its on-wire budget before optimization.
    // Retain the worker's input ceiling and check the actual bytes again below.
    const localPrint = sending && input.type === 'image/png' && input.size <= 64 * MB;
    if (!localPrint) checkSize(input.size, limit);
    // Evita carregar vídeos grandes (até 1 GB) em RAM só para checar assinatura.
    const bytes = input.size <= STREAM_VIDEO_THRESHOLD ? await bounded(input.arrayBuffer(), signal) : null;
    const mime = sniffStageMedia(bytes ?? await bounded(input.slice(0, 64).arrayBuffer(), signal));
    check(mime && mime !== 'image/bmp', 'Formato inválido. Use PNG, JPEG, GIF, WebP, MP4 ou WebM.');
    const video = mime.startsWith('video/');
    if (mime !== 'image/png') checkSize(input.size, limit);
    if (mime === 'image/gif') checkSize(input.size, Math.min(limit, MAX_GIF_BYTES));
    const blob = input.type === mime ? input : input.slice(0, input.size, mime);
    if (video) {
      if (blob.size > STREAM_VIDEO_THRESHOLD) {
        return await videoInfo(blob, true, signal);
      }
      const buffer = bytes ?? await bounded(blob.arrayBuffer(), signal);
      const b = new Uint8Array(buffer), view = new DataView(buffer);
      const audio = mime === 'video/mp4' ? mp4Audio(b, view) : webmAudio(b);
      return await videoInfo(blob, audio, signal);
    }
    const buffer = bytes ?? await bounded(blob.arrayBuffer(), signal);
    const b = new Uint8Array(buffer), view = new DataView(buffer);
    const {chunks, ...info} = imageReaders[mime](b, view);
    // Só o remetente pode antecipar o decode nativo de um print estático
    // após validar toda a estrutura e dimensões. Nunca exiba bytes antes
    // dos CRCs. Na recepção a verificação continua anterior ao decode.
    const parallel = chunks && sending && !info.animated && typeof createImageBitmap === 'function';
    if (chunks && !parallel) await verifyPngCrc(b, view, chunks, signal);
    if (info.animated) checkSize(blob.size, limit);
    const mediaKind = mime === 'image/gif' ? 'gif' : 'image';
    let result = {...info, blob, mime, mediaKind, hasAudio: false};
    // No Node sem DOM a inspeção é estrutural. Nos clientes reais confirme
    // também a decodificação nativa e a orientação EXIF antes de publicar.
    if (typeof document !== 'undefined' || inCodecWorker) {
      const decoding = bounded(inCodecWorker && parallel ? decodePrint(b,blob) : createImageBitmap(blob), signal);
      if (parallel) {
        // Mesmo que uma das duas operações falhe, o bitmap sempre tem dono.
        const [crc, decoded] = await Promise.allSettled([verifyPngCrc(b, view, chunks, signal), decoding]);
        if (crc.status === 'rejected') {
          if (decoded.status === 'fulfilled') decoded.value.close();
          throw crc.reason;
        }
      }
      const bitmap = await decoding;
      try {
        const width = bitmap.displayWidth ?? bitmap.width;
        const height = bitmap.displayHeight ?? bitmap.height;
        result = {...result, ...dimensions(width, height), animated: info.animated};
        if (sending && !info.animated && mediaKind === 'image' &&
            (Math.max(width, height) > MAX_EDGE || blob.size > limit)) {
          result = await optimize(bitmap, result, signal);
        }
      } finally {
        bitmap.close();
      }
    }
    checkSize(result.blob.size, limit);
    return result;
  } catch (error) {
    if (error instanceof MediaError) throw error;
    throw new MediaError(INVALID);
  }
}

// O receptor nunca recodifica os bytes cobertos pelo SHA-256.
export const inspectStageMedia = (blob, options) => inspect(blob, options, false);
// Um único worker de mesma origem, criado sob demanda. CRC e composição
// do print não disputam o loop de interação do palco. Sem timer recorrente.
const workerName = 'kami-stage-png';
const inCodecWorker = typeof DedicatedWorkerGlobalScope !== 'undefined' &&
  self instanceof DedicatedWorkerGlobalScope && self.name === workerName;
if (inCodecWorker) {
  self.onmessage = async ({data}) => {
    try {
      const result = await inspect(data.blob, {maxBytes:data.maxBytes}, true);
      self.postMessage({result});
    } catch (err) {
      self.postMessage({error:err.message});
    }
  };
}

let worker, idle, running = false;
function retireWorker() {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
}

// Antecipe apenas a carga do módulo quando o usuário sinaliza intenção de
// colar. Não consulte a área de transferência nem processe arquivos aqui.
export function warmStagePrint() {
  if (running || typeof window === 'undefined' || typeof Worker !== 'function' ||
      typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.convertToBlob ||
      typeof createImageBitmap !== 'function') return false;
  try {
    if (!worker) {
      worker = new Worker(import.meta.url,{type:'module',name:workerName});
      worker.onerror = event => { event.preventDefault(); retireWorker(); };
    }
    clearTimeout(idle);
    idle = setTimeout(retireWorker,30000);
    return true;
  } catch {
    return false;
  }
}

export async function prepareStageMedia(blob, options = {}) {
  const {signal, maxBytes} = options;
  if (signal?.aborted) throw canceled();
  if (!(blob instanceof Blob) || blob.type !== 'image/png' ||
      blob.size < 256 * 1024 || blob.size > 64 * MB || !warmStagePrint()) {
    return inspect(blob,options,true);
  }
  clearTimeout(idle);
  running = true;
  try {
    const message = await bounded(new Promise((resolve,reject) => {
      worker.onmessage = ({data}) => resolve(data);
      worker.onerror = event => { event.preventDefault(); reject(new Error()); };
      worker.onmessageerror = () => reject(new Error());
      worker.postMessage({blob,maxBytes});
    }),signal);
    if (message.error) throw new MediaError(message.error);
    return message.result;
  } catch (error) {
    retireWorker();
    if (error instanceof MediaError) throw error;
    // WebViews sem suporte a workers de módulo usam o validador local.
    return inspect(blob,options,true);
  } finally {
    running = false;
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      idle = setTimeout(retireWorker,15000);
    }
  }
}
