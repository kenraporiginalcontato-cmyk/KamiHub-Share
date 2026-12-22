// Favoritos por origem. Não guardamos URLs temporárias, sala nem identidade de conexão.
import { STICKERS, validStageHash, stageAuthor, normalizeStageRotation } from './stage-media-overlay.js?v=191';
import { MAX_BYTES, sha256Hex } from './stage-media-wire.js?v=191';
import { sniffStageMedia } from './stage-media-codec.js?v=191';

const formats = new Map([
  ['image/gif','GIF'], ['image/webp','Imagem'], ['image/png','Imagem'],
  ['image/jpeg','Imagem'], ['video/mp4','Vídeo'], ['video/webm','Vídeo'],
]);

async function transaction(mode, run) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('kamihub_stage_media_v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('media', {keyPath:'id'});
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('media', mode);
      const req = run(tx.objectStore('media'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function cleanTitle(title) {
  return typeof title === 'string' ? [...title.split(/[\\/]/).pop()
    .replace(/[\p{Cc}\p{Cf}\p{Cs}<>]/gu, '').trim()].slice(0, 80).join('') : '';
}

const MAX_FAVORITE_BYTES = 64 * 1024 * 1024;

// Recebe apenas cartões já aceitos pelo controlador. Um mesmo SHA ou ID
// de catálogo atualiza o favorito sem duplicar seus bytes no IndexedDB.
export async function saveStageMedia(item, blob, title = item.title) {
  const savedAt = Date.now();
  const rot = normalizeStageRotation(item.rot ?? 0);
  const flipX = Boolean(item.flipX);
  let entry;
  if (item.sourceKind === 'pack' && STICKERS.includes(item.packId)) {
    entry = {id:`pack:${item.packId}`, packId:item.packId, rot, flipX, savedAt};
  } else {
    if (item.sourceKind !== 'blob' || !validStageHash(item.sha256) || !formats.has(item.mime) ||
        !(blob instanceof Blob) || !blob.size || blob.size > MAX_BYTES) {
      throw new Error('Mídia indisponível.');
    }
    if (blob.size > MAX_FAVORITE_BYTES) {
      throw new Error('Favoritos locais suportam arquivos de até 64 MB.');
    }
    const head = await blob.slice(0, 64).arrayBuffer();
    if (sniffStageMedia(head) !== item.mime || await sha256Hex(blob) !== item.sha256) {
      throw new Error('A mídia foi alterada.');
    }
    entry = {
      id:item.sha256, savedAt, rot, flipX, blob:blob.slice(0, blob.size, item.mime),
      title:cleanTitle(title) || `${formats.get(item.mime)} de ${stageAuthor(item.author)}`,
    };
  }
  await transaction('readwrite', store => store.put(entry));
}

export async function listStageMedia() {
  const entries = await transaction('readonly', store => store.getAll());
  return entries.filter(({id, packId, blob}) => packId
    ? STICKERS.includes(packId) && id === `pack:${packId}`
    : validStageHash(id) && blob instanceof Blob && blob.size > 0 &&
      blob.size <= MAX_BYTES && formats.has(blob.type)
  ).sort((a, b) => b.savedAt - a.savedAt);
}

export function removeStageMedia(id) {
  return transaction('readwrite', store => store.delete(id));
}
