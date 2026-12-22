import { blake3Hex } from './blake3-lite.js?v=193';
import { decodeClimate } from './climates.js?v=193';
import { validBoxGrid } from './kamibox-art.js?v=193';
import { normalizeSettings } from './pad-calibration.js?v=193';
import { PRESETS, loadProfiles } from './pad-layout.js?v=193';
import { normalizePhysicalMap, normalizeVirtualPadMap } from './pad-mapping.js?v=193';
import { AVATAR_CATALOG } from './profile-avatar.js?v=193';
import { validStudio } from './social-profile.js?v=193';

const record = value => !!value && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => record(value) && Object.keys(value).length === keys.length &&
  keys.every(k => Object.hasOwn(value, k));
const bounded = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const date = day => Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
const unsafe = /[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u;
const credential = /-----BEGIN [A-Z ]*PRIVATE KEY|\bBearer\s+\S|\beyJ[\w-]+\.[\w-]+\.[\w-]+|(?:token|secret|password|authorization|api[ _-]?key|private[ _-]?key)\s*[:=]|\bsk-[\w-]{16,}/i;
const safe = value => typeof value === 'string' && !unsafe.test(value) && !credential.test(value);
const padKey = key => safe(key) && /^web:\d{1,2}:.{1,120}$/.test(key);

// Os normalizadores do editor reconstroem o modelo completo, incluindo os
// limites de cada eixo e botão. Na importação nenhuma correção é silenciosa.
function matches(value, model) {
  return value === model || (record(model) && exact(value, Object.keys(model)) &&
    Object.keys(model).every(k => matches(value[k], model[k])));
}

function validTouch(touch) {
  if (!exact(touch, ['active', 'profiles']) || !record(touch.profiles) ||
      Object.keys(touch.profiles).length > Object.keys(PRESETS).length + 12) return false;
  const model=loadProfiles(touch);
  // Older exports predate these built-in profiles. Only allow omissions for
  // newly introduced presets, never unvalidated controls or custom keys.
  for(const key of ['gc','wii','wiimote','nunchuk','nds']) {
    if (!Object.hasOwn(touch.profiles,key) && touch.active!==key) delete model.profiles[key];
  }
  if (!matches(touch,model)) return false;
  const names = Object.values(touch.profiles).map(p => p.name.toLowerCase());
  return names.every(safe) && new Set(names).size === names.length;
}

function validDevices(devices) {
  if (!record(devices)) return false;
  const fields = ['profiles', 'calibrations'];
  if (Object.hasOwn(devices, 'selected')) {
    fields.push('selected');
    if (devices.selected !== null && !padKey(devices.selected)) return false;
  }
  if (!exact(devices, fields) || !record(devices.profiles) || !record(devices.calibrations) ||
      Object.keys(devices.profiles).length > 32 || Object.keys(devices.calibrations).length > 64) return false;
  for (const [key, p] of Object.entries(devices.profiles)) {
    if (!exact(p, ['preset', 'keys', 'physical']) || typeof p.preset !== 'string' ||
        !Object.hasOwn(PRESETS, p.preset) || (key !== p.preset && !/^custom-[a-f0-9]{1,32}$/.test(key)) ||
        !matches(p.keys, normalizeVirtualPadMap(p.keys)) ||
        !matches(p.physical, normalizePhysicalMap(p.physical))) return false;
  }
  return Object.entries(devices.calibrations).every(([key, value]) =>
    padKey(key) && matches(value, normalizeSettings(value)));
}

function validAudio(audio) {
  const flags = ['streamMuted', 'streamBoost', 'voicesMuted', 'outputMuted'];
  return exact(audio, ['volumePct', 'voicePct', ...flags]) && flags.every(k => typeof audio[k] === 'boolean') &&
    bounded(audio.volumePct, 0, 300) && bounded(audio.voicePct, 0, 300);
}

function validVoice(voice) {
  return exact(voice, ['mode', 'muted', 'sfx', 'volume']) && ['auto', 'api', 'retro', 'mute'].includes(voice.mode) &&
    typeof voice.muted === 'boolean' && typeof voice.sfx === 'boolean' && bounded(voice.volume, 0, 1);
}

function validTts(tts) {
  return exact(tts, ['voiceURI', 'volume', 'rate', 'ignoreSelf']) && safe(tts.voiceURI) &&
    tts.voiceURI.length <= 128 && !/[?#@]/.test(tts.voiceURI) && bounded(tts.volume, 0, 1) &&
    bounded(tts.rate, 0.8, 1.5) && typeof tts.ignoreSelf === 'boolean';
}

// Só o desenho de uma camiseta/VHS já revelada e salva na Estante é portátil.
// A chave é a mesma derivada em memory-shelf.js. Não inclui sala ou jogador.
export function artworkKeys(shelf) {
  const keys = new Set();
  for (const item of shelf.items) {
    if (item.recipe.tag === 'KBX' && ['KamiBox · Camiseta do Caos', 'KamiBox · Capa de VHS'].includes(item.genre)) {
      keys.add(blake3Hex([item.id, item.date, item.genre].join('|')).slice(0, 32));
    }
  }
  return keys;
}

function validArt(art, shelf) {
  if (!record(art)) return false;
  const keys = artworkKeys(shelf);
  return Object.keys(art).length <= keys.size &&
    Object.entries(art).every(([key, grid]) => keys.has(key) && validBoxGrid(grid));
}

// Recibos de progresso são IDs locais, nunca credenciais de reconexão.
const eventId = /^(?:session:[\w-]{1,32}|game:(?:box\.)?[\w-]{1,32})$/;
const rewardId = /^(?:bonus:(?:box\.)?[\w-]{1,32}|bingo:[\w-]{1,32}:(?:line|full))$/;
function validCollection(studio) {
  if (!validStudio(studio) || !studio.wardrobe || studio.parcels.links.length) return false;
  const { wallet, wardrobe, gacha, pet, shelf } = studio;
  if (!date(wallet.day) || (pet.lastFriday && !date(pet.lastFriday)) ||
      !pet.seen.every(id => eventId.test(id)) || wardrobe.history.length > gacha.spins ||
      gacha.myths.length > gacha.spins) return false;
  const games = new Set();
  for (const key of wallet.earned) {
    if (!eventId.test(key) && !rewardId.test(key)) return false;
    if (key.startsWith('game:')) games.add(key.slice(5));
    // A carteira guarda os 256 últimos recibos. O primeiro pode ter perdido o par.
    if (key.startsWith('bonus:') && !games.has(key.slice(6)) && wallet.earned.length < 256) return false;
  }
  const newItems = wardrobe.history.filter(p => p.id && !p.coins).map(p => p.id);
  return new Set(newItems).size === newItems.length && gacha.myths.every(m => safe(m.name)) &&
    shelf.items.every(m => [m.title, m.genre, m.quote, ...m.participants].every(safe));
}

const optional = {
  touch: validTouch, devices: validDevices,
  climate: value => value === 'natal' || value === 'terror' || !!decodeClimate(value),
  audio: validAudio, voice: validVoice, tts: validTts,
  font: value => typeof value === 'string' && /^(?:1[4-9]|2[0-6])$/.test(value),
  live: value => value === '0' || value === '1',
  best: value => typeof value === 'string' && /^(?:0|[1-9]\d?|100)$/.test(value),
};

export function validProfile(profile) {
  return exact(profile, ['name', 'avatar', 'studio', 'art', ...Object.keys(optional)]) &&
    safe(profile.name) && profile.name.trim() === profile.name && bounded(profile.name.length, 1, 24) &&
    AVATAR_CATALOG.some(a => profile.avatar === a.id) && validCollection(profile.studio) &&
    (profile.art === null || validArt(profile.art, profile.studio.shelf)) &&
    Object.entries(optional).every(([key, validate]) => profile[key] === null || validate(profile[key]));
}
