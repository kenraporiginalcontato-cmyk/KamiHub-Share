// kamibox-v1. Espelho em social_wire/kamibox.rs. Sem comandos genéricos ou dados de entrada remota.
import { AVATAR_CATALOG } from './profile-avatar.js?v=190';
import { blake3Hex } from './blake3-lite.js?v=190';
import { exact, hexSize, randomId } from './room-identity.js?v=190';

export { randomId };
export const KAMIBOX_VERSION = 'kamibox-v1';
export const MAX_PLAYERS = 8;
export const MAX_AUDIENCE = 128;
export const REACTION_MS = 1200;
const avatars = new Set(AVATAR_CATALOG.map(item => item.id));
const unsafe = /[\p{Cc}\p{Cs}<>\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;
const commands = ['join', 'submit', 'vote', 'audience_react'];
const reactions = ['applause', 'laugh', 'boo', 'tomato', 'drama', 'question'];
const modes = ['blefe', 'capa', 'impostor', 'hotel', 'defesa', 'roteiro', 'noite'];
const emotions = ['animada', 'rindo', 'chocada', 'desconfiada', 'aplaudindo', 'terror'];
const id = value => hexSize(value, 32);
const uint = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const round = n => uint(n, 65535);
const sequence = n => uint(n, 0xffffffff) && n > 0;
const index = n => uint(n, 11);
const grid = s => hexSize(s, 1024);
const pattern = s => typeof s === 'string' && /^[0-3]{3,8}$/.test(s);
const array = (a, max, test) => Array.isArray(a) && a.length <= max &&
  Array.from(a).every(test);

export const validKamiBoxAvatar = value => avatars.has(value);
export const validKamiBoxText = (value, max = 180) => typeof value === 'string' &&
  value.length > 0 && value.length <= 2 * max && value.trim() === value &&
  !unsafe.test(value) && [...value].length <= max;
export const validKamiBoxName = value => validKamiBoxText(value, 24) && /[\p{Alphabetic}\p{N}]/u.test(value);
export const validKamiBoxOptions = values => array(values, 12, v => validKamiBoxText(v, 120)) &&
  values.length >= 2 && new Set(values).size === values.length;
export const validKamiBoxScore = value => uint(value, 1000000000);
export const kamiBoxCommand = p => commands.includes(p?.op);
export const kamiBoxPrivate = p => kamiBoxCommand(p) || p?.sync === true ||
  ['prompt_private', 'role', 'reconnect_token'].includes(p?.op);

// A prova vale para um único desafio guardado no canal de origem pelo host.
export function kamiBoxProof(session, participant, request, challenge, token) {
  return blake3Hex(['kamibox-v1-resume', session, participant, request, challenge, token].join(':'));
}

export function validKamiBoxPrompt(prompt) {
  if (!validKamiBoxText(prompt?.text, 320)) return false;
  const shape = (...fields) => exact(prompt, ['kind', 'text', ...fields]);
  switch (prompt.kind) {
    case 'text':
      return shape() || (shape('maxLength') && uint(prompt.maxLength, 180) && prompt.maxLength > 0);
    case 'wait':
    case 'drawing':
      return shape();
    case 'choice':
    case 'multi':
      return shape('options') && validKamiBoxOptions(prompt.options) &&
        (prompt.kind !== 'multi' || prompt.options.length <= 8);
    case 'stroke':
      return shape('grid', 'color') && grid(prompt.grid) && hexSize(prompt.color, 1) && prompt.color !== '0';
    case 'assembly':
      return shape('drawings', 'slogans') && array(prompt.drawings, 2, grid) && prompt.drawings.length === 2 &&
        array(prompt.slogans, 3, s => validKamiBoxText(s, 80)) && prompt.slogans.length === 3;
    case 'sequence':
      return shape('pattern') && pattern(prompt.pattern);
    default: return false;
  }
}

// A grade completa pode cruzar o próprio traço anterior. Toda alteração deve
// ser da tinta atribuída e alcançável a partir da primeira em oito direções.
function singleStroke(value, { grid:before, color }) {
  let first = -1, changes = 0;
  for (let i = 0; i < 1024; i++) if (value[i] !== before[i]) {
    if (value[i] !== color) return false;
    if (first < 0) first = i;
    changes++;
  }
  if (!changes) return false;
  const pending = [first], seen = new Uint8Array(1024);
  seen[first] = 1;
  while (pending.length) {
    const i = pending.pop(), x = i % 32, y = i >> 5;
    if (before[i] !== color && --changes === 0) return true;
    for (let r = Math.max(0,y-1); r <= Math.min(31,y+1); r++) {
      for (let c = Math.max(0,x-1); c <= Math.min(31,x+1); c++) {
        const j = r * 32 + c;
        if (!seen[j] && value[j] === color) {
          seen[j] = 1;
          pending.push(j);
        }
      }
    }
  }
  return false;
}

// Em submit avulso só há limites de formato. Host e cliente passam a carta
// original para conferir também a resposta contra a projeção daquele jogador.
export function validKamiBoxAnswer(kind, value, prompt) {
  const sizeOnly = typeof prompt === 'number';
  const count = sizeOnly ? prompt : prompt?.options?.length;
  if (sizeOnly && (!uint(count,12) || count < 2 || !['choice','multi'].includes(kind))) return false;
  if (prompt !== undefined && !sizeOnly && (prompt?.kind !== kind || !validKamiBoxPrompt(prompt))) return false;
  switch (kind) {
    case 'text': return validKamiBoxText(value, prompt?.maxLength);
    case 'drawing': return grid(value);
    case 'stroke': return grid(value) && (!prompt || singleStroke(value,prompt));
    case 'assembly': return index(value);
    case 'choice': return index(value) && value < (count ?? 12);
    case 'multi': return (count ?? 8) <= 8 && uint(value, (1 << (count ?? 8)) - 1) && value > 0;
    case 'sequence': return pattern(value) && (!prompt || value.length === prompt.pattern.length);
    default: return false;
  }
}

export function validKamiBoxFinish(finish, players) {
  const subset = (values, allowed) => array(values, MAX_PLAYERS, v => id(v) && allowed.has(v)) &&
    new Set(values).size === values.length;
  return Array.isArray(players) && exact(finish, ['id','participants','champions','title','mode']) && id(finish.id) &&
    validKamiBoxText(finish.title, 80) && modes.includes(finish.mode) &&
    subset(finish.participants, new Set(players.map(p => p?.id))) &&
    subset(finish.champions, new Set(finish.participants));
}

function player(item) {
  return exact(item, ['id', 'name', 'avatarId', 'score', 'online', 'ready']) &&
    id(item.id) && validKamiBoxName(item.name) && validKamiBoxAvatar(item.avatarId) &&
    validKamiBoxScore(item.score) && typeof item.online === 'boolean' && typeof item.ready === 'boolean';
}

function publicView(p) {
  if (typeof p.sync !== 'boolean' || !round(p.round) ||
      !uint(p.audience, MAX_AUDIENCE) || !array(p.players, MAX_PLAYERS, player) ||
      new Set(p.players.map(item => item.id)).size !== p.players.length ||
      !uint(p.votes, MAX_AUDIENCE + MAX_PLAYERS) ||
      !array(p.totals, 12, n => uint(n, MAX_AUDIENCE + MAX_PLAYERS)) || !Array.isArray(p.options)) return false;
  const idle = p.phase === 'closed' || p.phase === 'lobby';
  if (Object.hasOwn(p,'speaker') && (idle || !p.players.some(m => m.id === p.speaker))) return false;
  if (p.phase === 'closed' && (p.players.length || p.audience || p.sync)) return false;
  if (idle ? p.round !== 0 || p.players.some(item => item.ready)
           : p.round === 0 || p.players.length < 2) return false;
  if (!idle && p.players.length === 2 ? !['judge', 'bluffer'].includes(p.kamiRole)
                                     : p.kamiRole !== null) return false;
  if (p.op === 'scoreboard') {
    return p.phase === 'scoreboard' && (!Object.hasOwn(p,'finish') || validKamiBoxFinish(p.finish,p.players)) &&
      (p.options.length === 0 || validKamiBoxOptions(p.options)) &&
      p.options.length === p.totals.length && p.totals.reduce((a, b) => a + b, 0) === p.votes;
  }
  if (p.totals.length) return false;
  if (p.phase === 'vote') return validKamiBoxOptions(p.options);
  return (idle || p.phase === 'prompt') && !p.options.length && !p.votes;
}

export function validKamiBoxPacket(p) {
  if (p?.v !== KAMIBOX_VERSION || !id(p.session)) return false;
  const shape = fields => exact(p, ['v', 'session', 'op', ...fields.split(' ')]);
  if (p.op === 'join') {
    if (!id(p.request)) return false;
    if (shape('request name avatarId')) return validKamiBoxName(p.name) && validKamiBoxAvatar(p.avatarId);
    return id(p.id) && (shape('request id') || (shape('request id proof') && hexSize(p.proof, 64)));
  }
  if (!sequence(p.seq)) return false;
  if (kamiBoxCommand(p) && (!round(p.round) || !id(p.grant))) return false;
  switch (p.op) {
    case 'submit':
      return shape('seq round grant kind value') && !!p.round && validKamiBoxAnswer(p.kind, p.value);
    case 'vote':
      return shape('seq round grant index') && !!p.round && index(p.index);
    case 'audience_react':
      return shape('seq round grant reaction') && reactions.includes(p.reaction);
    case 'reconnect_token':
      return id(p.id) && id(p.request) &&
        ((shape('seq id request token') && hexSize(p.token, 64)) ||
         (shape('seq id request challenge') && id(p.challenge)));
    case 'role':
      return shape('seq round id role grant vote') && round(p.round) && id(p.id) &&
        (p.role === null ? p.grant === null && p.vote === null :
          ['player', 'audience'].includes(p.role) && id(p.grant) &&
          (p.vote === null || (p.round > 0 && index(p.vote))));
    case 'prompt_private':
      return shape('seq round id prompt answer') && round(p.round) && !!p.round && id(p.id) &&
        validKamiBoxPrompt(p.prompt) && (p.answer === null ||
          validKamiBoxAnswer(p.prompt.kind, p.answer, p.prompt));
    case 'speech_cue':
      return shape('seq text emotion') && validKamiBoxText(p.text) && emotions.includes(p.emotion);
    case 'phase':
    case 'scoreboard': {
      const fields = 'seq sync phase round players audience kamiRole options votes totals';
      const extra = p.op === 'scoreboard' ? ' finish' : ' speaker';
      return (shape(fields) || shape(fields+extra)) && publicView(p);
    }
    default:
      return false;
  }
}
