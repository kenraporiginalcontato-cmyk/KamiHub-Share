import { PROFILE_STORE } from './pad-layout.js?v=152';
import { DEFAULT_AVATAR_ID } from './profile-avatar.js?v=152';
import { artworkKeys, validProfile } from './profile-backup-schema.js?v=152';
import { STUDIO_KEY, defaultStudio, migrateStudio, readStudio, validStudio } from './social-profile.js?v=152';
import { species } from './wardrobe-view.js?v=152';

export const MAX_PROFILE_BYTES = 2 * 1024 * 1024;
export const PROFILE_NAME_KEY = 'kamihub.guest.name';
const FORMAT = 'kamihub-profile';
const VERSION = 1;
const encoder = new TextEncoder();
const previews = new WeakMap();

// Lista fechada. Não enumerar o armazenamento nem ler sessionStorage, o cofre
// de bilhetes, o IndexedDB de identidades ou as credenciais de reconexão.
const fields = {
  name: PROFILE_NAME_KEY, avatar: 'kamihub.guest.avatar',
  art: STUDIO_KEY + '.kamibox.art', touch: PROFILE_STORE, devices: 'kamihub.guest.devices.v1',
  climate: 'kamihub-guest-theme', audio: 'kamihub-guest-audio-v1', voice: 'kamibox.voice.v1',
  tts: 'kamihub-retro-tts-v1', font: 'kamihub-guest-kami-font-size',
  live: 'kamihub.live.enabled', best: 'kh.party.sync.best',
};
const encoded = new Set(['art', 'touch', 'devices', 'audio', 'voice', 'tts']);
const invalid = () => Error('Backup inválido, alterado ou incompatível. Escolha o arquivo original.');
const unreadable = () => Error('Não foi possível ler o perfil local. Os dados foram preservados.');
function read(storage, key) {
  try { return storage.getItem(key); }
  catch { throw unreadable(); }
}
function checkSize(raw) {
  if (typeof raw !== 'string' || !raw) throw invalid();
  if (raw.length > MAX_PROFILE_BYTES || encoder.encode(raw).length > MAX_PROFILE_BYTES) {
    throw Error('O backup excede o limite de 2 MiB.');
  }
}

async function digest(json) {
  if (!globalThis.crypto?.subtle) throw Error('Abra o KamiHub em uma conexão segura para usar o backup.');
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(json));
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function collect(storage, name, avatar) {
  const studio = readStudio(storage, true) ?? defaultStudio();
  const profile = {
    name: (name ?? storage.getItem(fields.name) ?? '').trim() || 'Convidado',
    avatar: avatar ?? storage.getItem(fields.avatar) ?? DEFAULT_AVATAR_ID,
    studio,
  };
  for (const [field, key] of Object.entries(fields)) {
    if (Object.hasOwn(profile, field)) continue;
    const value = storage.getItem(key);
    profile[field] = value !== null && encoded.has(field) ? JSON.parse(value) : value;
  }
  if (profile.art !== null) {
    const keys = artworkKeys(studio.shelf);
    profile.art = Object.fromEntries(Object.entries(profile.art).filter(([key]) => keys.has(key)));
  }
  if (!validProfile(profile)) throw invalid();
  return profile;
}

export async function exportProfileBackup({ name, avatar, storage } = {}) {
  let profile;
  try { profile = collect(storage ?? globalThis.localStorage, name, avatar); }
  catch { throw Error('Não foi possível validar o perfil local. Os dados foram preservados.'); }
  const body = { format: FORMAT, version: VERSION, createdAt: Date.now(), profile };
  const sha256 = await digest(JSON.stringify(body));
  const raw = JSON.stringify({ ...body, sha256 });
  checkSize(raw);
  return raw;
}

async function verify(raw) {
  checkSize(raw);
  let body, sha256;
  try {
    const data = JSON.parse(raw);
    const { format, version, createdAt, profile } = data;
    sha256 = data.sha256;
    body = { format, version, createdAt, profile };
    // A representação compacta emitida pelo exportador é parte do formato.
    // Rejeita também chaves duplicadas e representações numéricas ambíguas.
    if (format !== FORMAT || version !== VERSION || !Number.isSafeInteger(createdAt) ||
        createdAt < 1 || createdAt > 8640000000000000 || typeof sha256 !== 'string' ||
        !/^[0-9a-f]{64}$/.test(sha256) || !validProfile(profile) ||
        JSON.stringify({ ...body, sha256 }) !== raw) throw invalid();
  } catch { throw invalid(); }
  // Integridade local, sem alegar autenticação do autor de um arquivo externo.
  if (await digest(JSON.stringify(body)) !== sha256) throw invalid();
  return body;
}

async function receiptKey({ wallet, wardrobe, gacha }) {
  // Reexportar após mudar data, apelido, layout ou visual não renova o saldo.
  // O comprovante fica no destino mesmo após uma compra ou outra importação.
  const economicState = [
    wallet.balance, [...wallet.earned].sort(), wardrobe.tickets, [...wardrobe.owned].sort(),
    gacha.spins, Object.keys(gacha.counts).sort().map(k => [k, gacha.counts[k]]),
  ];
  return 'kamihub.guest.import.v1.' + await digest(JSON.stringify(economicState));
}

function prepare(storage, profile, receipt) {
  const before = new Map();
  const changes = new Map();
  function stage(key, value, current = read(storage, key)) {
    before.set(key, current);
    if (current !== value) changes.set(key, value);
  }
  stage(receipt, '1');
  if (before.get(receipt) !== null) throw Error('Este saldo já foi importado neste aparelho.');
  for (const [field, key] of Object.entries(fields)) {
    const value = profile[field];
    stage(key, value !== null && encoded.has(field) ? JSON.stringify(value) : value);
  }
  // Contadores de presentes da identidade local evitam entregas duplicadas.
  // Não aceitar os do remetente nem apagar os existentes ao trocar a coleção.
  const studio = profile.studio;
  const current = read(storage, STUDIO_KEY);
  if (current !== null) {
    try { studio.parcels = migrateStudio(JSON.parse(current)).parcels; }
    catch { throw unreadable(); }
  }
  if (!validStudio(studio)) throw Error('A coleção excede o espaço reservado para o Estúdio.');
  stage(STUDIO_KEY, JSON.stringify(studio), current);
  return { storage, before, changes };
}

export async function previewProfileBackup(raw, { storage } = {}) {
  const { profile, createdAt } = await verify(raw);
  const { name, avatar, studio, touch } = profile;
  const receipt = await receiptKey(studio);
  const preview = Object.freeze({
    name, avatar, createdAt, coins: studio.wallet.balance, memories: studio.shelf.items.length,
    owned: studio.wardrobe.owned.length, layouts: Object.keys(touch?.profiles ?? {}).length,
    pet: species[studio.pet.species],
  });
  try { storage ??= globalThis.localStorage; }
  catch { throw unreadable(); }
  const plan = prepare(storage, profile, receipt);
  previews.set(preview, plan);
  return preview;
}

function write(storage, key, value) {
  if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

export function applyProfileBackup(preview, { confirmed = false } = {}) {
  const plan = previews.get(preview);
  if (!plan || confirmed !== true) throw Error('Confira e confirme a prévia antes de importar.');
  previews.delete(preview);
  const { storage, before, changes } = plan;
  for (const [key, previous] of before) {
    if (read(storage, key) !== previous) throw Error('O perfil mudou. Abra o backup novamente.');
  }
  // Sem await entre a conferência e as gravações. A coleção e o saldo são
  // substituídos juntos, por último, em uma única operação do localStorage.
  const written = [];
  try {
    for (const [key, value] of changes) {
      write(storage, key, value);
      written.push(key);
    }
  } catch {
    let restored = true;
    for (const key of written.reverse()) {
      try { write(storage, key, before.get(key)); }
      catch { restored = false; }
    }
    if (!restored) throw Error('O armazenamento falhou. Confira as preferências antes de tentar de novo.');
    throw Error('Importação cancelada. Confira o espaço disponível no aparelho e tente de novo.');
  }
  return true;
}
