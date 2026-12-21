// Coordenadas e contrato sem DOM. O ponto de referência de cada mídia é o centro.
import { computeVideoContentRect, mapClientPointToTacticalNorm } from './tactical-overlay.js?v=180';
import { STAGE_FRAMES, validStageFrame } from './stage-media-frames.js?v=180';

export { STAGE_FRAMES, validStageFrame };

export const STICKERS = Object.freeze([
  'olha-aqui', 'lupa-zoom', 'gg-trofeu', 'f-respeito', 'risada-hahaha',
  'susto-terror', 'pipoca-cinema', 'pausa-cafe', 'coracao-combo', 'alerta-perigo',
  'lag-caracol', 'aplausos', 'natal-presente', 'mascote-joinha',
]);
export const STAGE_TTLS = Object.freeze([5000, 10000, 20000, 0]);
export const validStageId = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(value);
export const validStageHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
export function normalizeStageRotation(deg) {
  if (!Number.isFinite(deg)) return 0;
  return ((Math.round(deg) % 360) + 360) % 360;
}
export const validStageRotation = rot => Number.isInteger(rot) && rot >= 0 && rot < 360;
export function rotatedStageMediaBox(baseW, baseH, rot = 0, maxW = Infinity, maxH = Infinity) {
  const deg = normalizeStageRotation(rot);
  if (deg === 0) return {boxW:baseW, boxH:baseH, frameW:baseW, frameH:baseH, fit:1};
  const rad = deg * Math.PI / 180;
  const c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
  const rawW = baseW * c + baseH * s;
  const rawH = baseW * s + baseH * c;
  const limW = Number.isFinite(maxW) && maxW > 0 ? maxW * 0.96 : Infinity;
  const limH = Number.isFinite(maxH) && maxH > 0 ? maxH * 0.96 : Infinity;
  const fit = Math.min(1, limW / Math.max(1, rawW), limH / Math.max(1, rawH));
  return {boxW:rawW * fit, boxH:rawH * fit, frameW:baseW * fit, frameH:baseH * fit, fit};
}
const within = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const clamp = (v, a, b) => Math.max(a, Math.min(v,b));
const full = Object.freeze({ x:0, y:0, w:1, h:1 });

function safeCrop(c) {
  if (!c || ![c.x,c.y,c.w,c.h].every(Number.isFinite) || c.x < 0 || c.y < 0 ||
      c.w < .01 || c.h < .01 || c.x+c.w > 1.001 || c.y+c.h > 1.001) return full;
  return {x:c.x,y:c.y,w:Math.min(1-c.x,c.w),h:Math.min(1-c.y,c.h)};
}

export function stageMediaRect(video, fit = 'contain', crop) {
  const box = video?.getBoundingClientRect?.();
  if (!box || !(box.width > 0 && box.height > 0)) return null;
  const rect = computeVideoContentRect(video, box.width, box.height, fit);
  return {...rect, crop:safeCrop(crop), viewportWidth:box.width, viewportHeight:box.height};
}

export function mapClientPointToStageMediaNorm(video, clientX, clientY, fit = 'contain', crop) {
  if (![clientX, clientY].every(Number.isFinite)) return null;
  const pt = mapClientPointToTacticalNorm(video, clientX, clientY, fit);
  if (!pt) return null; // barra preta ou toque fora do quadro
  const c = safeCrop(crop);
  return {xNorm:clamp(c.x + pt.x*c.w,0,1), yNorm:clamp(c.y + pt.y*c.h,0,1)};
}

export function stageMediaWidthNorm(widthPct, stageRect) {
  if (!Number.isFinite(widthPct)) return null;
  return clamp(widthPct*safeCrop(stageRect?.crop).w/100,.08,.65);
}

// As porcentagens são relativas ao retângulo do conteúdo (incluindo a parte
// cortada em cover). O tamanho é expresso na largura da fonte antes do crop.
// O centro pode chegar à borda, mas nunca fica fora da parte visível.
export function clampStageMediaBounds(xNorm, yNorm, wNorm, aspect, stageRect) {
  const {width, height, x = 0, y = 0, viewportWidth, viewportHeight} = stageRect ?? {};
  if (![width,height,x,y].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const c = safeCrop(stageRect.crop);
  const w = clamp(Number.isFinite(wNorm) ? wNorm : 0.22, .08, .65);
  const ratio = clamp(Number.isFinite(aspect) ? aspect : 1, .2, 5);
  function center(n, start, span, offset, extent, viewport) {
    // O retângulo tático puro é centrado. Em cover, metade do excedente
    // fica de cada lado mesmo sem as dimensões explícitas do viewport.
    const visible = Number.isFinite(viewport) ? viewport : extent + 2*offset;
    const min = Math.max(0, -offset / extent);
    const max = Math.min(1, (visible-offset) / extent);
    if (max <= min) return null;
    return clamp(Number.isFinite(n) ? n : .5, start+min*span, Math.min(1,start+max*span));
  }
  const nx = center(xNorm,c.x,c.w,x,width,viewportWidth);
  const ny = center(yNorm,c.y,c.h,y,height,viewportHeight);
  if (nx === null || ny === null) return null;
  const left = (nx-c.x)/c.w, top = (ny-c.y)/c.h;
  return {
    xNorm:nx, yNorm:ny, wNorm:w, aspect:ratio,
    centerX:x+width*left, centerY:y+height*top,
    leftPct:left*100, topPct:top*100, widthPct:w/c.w*100, heightPct:w/c.w*width/height/ratio*100,
  };
}

export function stageAuthor(s) {
  if (typeof s !== 'string') return 'Amigo';
  const name = [...s.replace(/[\p{Cc}\p{Cf}\p{Cs}<>]/gu,'').trim()].slice(0,48).join('');
  return !name || /:\/\/|www\.|(?:data|blob|file|javascript):/i.test(name) ? 'Amigo' : name;
}

export function validStagePosition({xNorm,yNorm,wNorm}) {
  return within(xNorm,0,1) && within(yNorm,0,1) && within(wNorm,.08,.65);
}

const formats = new Map([
  ['image/png','image'], ['image/jpeg','image'], ['image/webp','image'],
  ['image/gif','gif'], ['video/mp4','video'], ['video/webm','video'],
]);

const isPlainObject = o => Boolean(o && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype);
const hasExactKeys = (o, keys) => {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every(k => Object.hasOwn(o, k));
};
const cleanText = (s, max) => typeof s === 'string' && s.length <= max && !/[\u0000-\u001F\u007F]/.test(s);
const validTimestamp = t => Number.isFinite(t) && t >= 0 && t <= 8.64e15;

const PHYSICS_KEYS = ['mode','vx','vy','t0','seed'];
const PHYSICS_MODES = ['none','dvd','gravity'];
const MARQUEE_KEYS = ['kind','text','theme','speed','t0'];
const MARQUEE_THEMES = ['neon','retro','alert','cozy'];
const MARQUEE_SPEEDS = ['slow','normal','fast'];
const TIMER_KEYS = ['kind','mode','durationMs','elapsedMs','running','startedAt','label'];
const TIMER_MODES = ['countdown','stopwatch','go321'];
const RNG_KEYS = ['kind','mode','options','seed','spinAt','spinMs','resultIndex'];
const RNG_MODES = ['d6','d20','coin','wheel'];

export function validateStagePhysics(value) {
  if (value === null || value === undefined) return null;
  if (!isPlainObject(value) || !hasExactKeys(value, PHYSICS_KEYS)) return undefined;
  const {mode, vx, vy, t0, seed} = value;
  if (!PHYSICS_MODES.includes(mode) || !within(vx, -1.5, 1.5) || !within(vy, -1.5, 1.5) ||
      !validTimestamp(t0) || !Number.isSafeInteger(seed)) return undefined;
  return Object.freeze({mode, vx, vy, t0, seed});
}

export function validateStageWidget(value) {
  if (value === null || value === undefined) return null;
  if (!isPlainObject(value)) return undefined;
  if (value.kind === 'marquee') {
    if (!hasExactKeys(value, MARQUEE_KEYS)) return undefined;
    const {kind, text, theme, speed, t0} = value;
    if (!cleanText(text, 180) || !MARQUEE_THEMES.includes(theme) ||
        !MARQUEE_SPEEDS.includes(speed) || !validTimestamp(t0)) return undefined;
    return Object.freeze({kind, text, theme, speed, t0});
  }
  if (value.kind === 'timer') {
    if (!hasExactKeys(value, TIMER_KEYS)) return undefined;
    const {kind, mode, durationMs, elapsedMs, running, startedAt, label} = value;
    if (!TIMER_MODES.includes(mode) || !within(durationMs, 0, 3600000) ||
        !within(elapsedMs, 0, 3600000) || typeof running !== 'boolean' ||
        !validTimestamp(startedAt) || !cleanText(label, 32)) return undefined;
    return Object.freeze({kind, mode, durationMs, elapsedMs, running, startedAt, label});
  }
  if (value.kind === 'rng') {
    if (!hasExactKeys(value, RNG_KEYS)) return undefined;
    const {kind, mode, options, seed, spinAt, spinMs, resultIndex} = value;
    if (!RNG_MODES.includes(mode) || !Array.isArray(options) || options.length > 8 ||
        !options.every(opt => cleanText(opt, 24)) || !Number.isSafeInteger(seed) ||
        !validTimestamp(spinAt) || !within(spinMs, 1000, 4000) ||
        !Number.isInteger(resultIndex) || resultIndex < 0 || resultIndex > 19) return undefined;
    return Object.freeze({kind, mode, options: Object.freeze([...options]), seed, spinAt, spinMs, resultIndex});
  }
  return undefined;
}

export function sameStageField(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && sameStageField(a[k], b[k]));
}

// Só devolve campos conhecidos. Identidade e sala vêm da conexão, nunca do
// conteúdo enviado pelo convidado. Metadados reais substituem os declarados.
export function stageMediaItem(input, {room,authorPeerId,author}) {
  if (!input || ![input.id,room,authorPeerId].every(validStageId)) return null;
  const {
    id,targetPeerId = null,sourceKind,packId = null,sha256 = null,
    mediaKind = 'sticker',mime = 'image/png',xNorm = .5,yNorm = .5,wNorm = .22,aspect = 1,
    rot = 0,flipX = false,frame = 'none',physics = null,widget = null,
    ttlMs = 10000,pinned = ttlMs === 0,paused = false,muted = true,hasAudio = false,
  } = input;
  const cleanPhysics = validateStagePhysics(physics);
  const cleanWidget = validateStageWidget(widget);
  if ((targetPeerId !== null && !validStageId(targetPeerId)) ||
      !validStagePosition({xNorm,yNorm,wNorm}) || !within(aspect,.2,5) ||
      !validStageRotation(rot) || typeof flipX !== 'boolean' ||
      !validStageFrame(frame) || cleanPhysics === undefined || cleanWidget === undefined ||
      !STAGE_TTLS.includes(ttlMs) || pinned !== (ttlMs === 0) ||
      [paused,muted,hasAudio].some(v=>typeof v !== 'boolean') ||
      (hasAudio && mediaKind !== 'video')) return null;
  if (sourceKind === 'pack') {
    if (!STICKERS.includes(packId) || mediaKind !== 'sticker' || mime !== 'image/png' ||
        sha256 !== null || aspect !== 1) return null;
  } else if (sourceKind !== 'blob' || packId !== null || !validStageHash(sha256) ||
             !formats.has(mime) || formats.get(mime) !== mediaKind) return null;
  return Object.freeze({
    id,room,targetPeerId,authorPeerId,author:stageAuthor(author),sourceKind,packId,sha256,
    mediaKind,mime,xNorm,yNorm,wNorm,aspect,rot,flipX,frame,physics:cleanPhysics,widget:cleanWidget,
    ttlMs,pinned,paused,muted:true,hasAudio,
  });
}
