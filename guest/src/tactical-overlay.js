// KamiHub Desktop e Link Web — Overlay Tático 16-Bit (Apontador Laser + Quadro de Desenho Temporário 4s)
// Zero permissão de mouse no host, coordenadas normalizadas 0..1 alinhadas a contain/cover/fill,
// e loop requestAnimationFrame estritamente sob demanda (0% CPU/GPU quando ocioso).

import {
  LASER_COLORS,
  LASER_HEX,
  RAINBOW_COLOR,
  TACTICAL_BRUSHES,
  TACTICAL_SIZES,
  isValidHexColor,
  normalizeTacticalColor,
  normalizeTacticalBrush,
  normalizeTacticalSize,
  rainbowHexAt,
  resolveTacticalHex,
  validTip,
  drawLaserArt,
  mountLaserPalette,
} from './laser-art.js?v=197';

export {
  LASER_COLORS,
  LASER_HEX,
  RAINBOW_COLOR,
  TACTICAL_BRUSHES,
  TACTICAL_SIZES,
  isValidHexColor,
  normalizeTacticalColor,
  normalizeTacticalBrush,
  normalizeTacticalSize,
  rainbowHexAt,
  resolveTacticalHex,
  mountLaserPalette,
};

export const resolveColor = resolveTacticalHex;

export const LASER_TTL_MS = 1500;
export const STROKE_SOLID_MS = 3000;
export const STROKE_TTL_MS = 4000;
export const STROKE_BATCH_MS = 34; // <= 30 Hz
export const LASER_RATE_LIMIT_PER_SEC = 5;
export const MAX_ACTIVE_STROKES = 40;
export const TEXT_SOLID_MS = 11500;
export const TEXT_TTL_MS = 13500;
export const TEXT_DRAG_FLOOR_MS = 2500;
export const MAX_ACTIVE_TEXTS = 24;
export const MAX_TACTICAL_TEXT_LEN = 80;

const LASER_MOVE_MS = 34;
const LASER_TRAIL_MS = 220;
const LASER_FADE_MS = 460;
const MAX_TRAIL_POINTS = 20;
const FULL_CROP = Object.freeze({x:0,y:0,w:1,h:1});

const VALID_TOOLS = new Set(['none', 'laser', 'draw', 'text']);
const STROKE_MIN_DELTA_NORM = 0.002;
const MAX_POINTS_PER_STROKE = 240;

const FINO_WIDTH = Object.freeze({ sm: 2.5, md: 4.2, lg: 7 });
const MARCA_WIDTH = Object.freeze({ sm: 10, md: 16, lg: 24 });
const NEON_WIDTH = Object.freeze({ sm: 3.5, md: 5.5, lg: 8.5 });
const TEXT_SIZE_SPEC = Object.freeze({
  sm: Object.freeze({ bodyPx: 12, tagPx: 10, lineH: 15, padX: 8, padY: 5, tagH: 13, barH: 2, maxLineW: 260 }),
  md: Object.freeze({ bodyPx: 15, tagPx: 11, lineH: 18, padX: 10, padY: 7, tagH: 15, barH: 2, maxLineW: 320 }),
  lg: Object.freeze({ bodyPx: 20, tagPx: 13, lineH: 24, padX: 13, padY: 9, tagH: 18, barH: 3, maxLineW: 420 }),
});

/**
 * Sanitiza texto efêmero tático: remove caracteres de controle, aplica trim e limita a 80 caracteres.
 */
export function sanitizeTacticalText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_TACTICAL_TEXT_LEN);
}

/**
 * Sanitiza cor do apontador/traço aceitando as 18 cores nomeadas, `'rainbow'` e qualquer `#RRGGBB`.
 * Se inválida e houver `seed` (ex: `peerId`), escolhe cor determinística pelo hash.
 */
export function sanitizeLaserColor(raw, seed = '') {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (clean === RAINBOW_COLOR || Object.hasOwn(LASER_HEX, clean) || isValidHexColor(clean)) {
      return clean;
    }
  }
  if (typeof seed === 'string' && seed.trim().length > 0) {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return LASER_COLORS[Math.abs(hash) % LASER_COLORS.length];
  }
  return 'amarelo';
}

/**
 * Clampa coordenada normalizada para o intervalo fechado `[0, 1]`.
 */
export function clampNorm(v) {
  const num = Number(v);
  if (!Number.isFinite(num)) return 0.5;
  if (num < 0) return 0;
  if (num > 1) return 1;
  return num;
}

/**
 * Calcula o retângulo útil de conteúdo do vídeo dentro de um canvas `(canvasW, canvasH)`,
 * respeitando fielmente `contain`, `cover` e `fill` (mesma matemática de `mapClientPointToVideoNorm`).
 */
export function computeVideoContentRect(videoEl, canvasW, canvasH, fitMode = 'contain') {
  const cw = Number.isFinite(canvasW) ? Math.max(0, canvasW) : 0;
  const ch = Number.isFinite(canvasH) ? Math.max(0, canvasH) : 0;
  if (cw <= 0 || ch <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  if (fitMode === 'fill') {
    return { x: 0, y: 0, width: cw, height: ch };
  }

  const vw = (videoEl && Number(videoEl.videoWidth)) || cw;
  const vh = (videoEl && Number(videoEl.videoHeight)) || ch;
  if (vw <= 0 || vh <= 0) {
    return { x: 0, y: 0, width: cw, height: ch };
  }

  if (fitMode === 'cover') {
    const scale = Math.max(cw / vw, ch / vh);
    const width = vw * scale;
    const height = vh * scale;
    const x = (cw - width) / 2;
    const y = (ch - height) / 2;
    return { x, y, width, height };
  }

  // Padrão: 'contain'
  const boxRatio = cw / ch;
  const vidRatio = vw / vh;
  let width = cw;
  let height = ch;
  let x = 0;
  let y = 0;

  if (vidRatio > boxRatio) {
    // Letterbox (barras em cima e embaixo)
    height = cw / vidRatio;
    y = (ch - height) / 2;
  } else if (vidRatio < boxRatio) {
    // Pillarbox (barras na esquerda e direita)
    width = ch * vidRatio;
    x = (cw - width) / 2;
  }

  return { x, y, width, height };
}

/**
 * Mapeia coordenadas normalizadas `(xNorm, yNorm)` em `[0..1]` para pixels do canvas tático.
 */
export function mapVideoNormToCanvasPoint(xNorm, yNorm, videoEl, canvasW, canvasH, fitMode = 'contain') {
  const rect = computeVideoContentRect(videoEl, canvasW, canvasH, fitMode);
  const nx = clampNorm(xNorm);
  const ny = clampNorm(yNorm);
  return {
    x: rect.x + nx * rect.width,
    y: rect.y + ny * rect.height,
  };
}

/**
 * Converte `(clientX, clientY)` sobre o `<video>` em coordenadas normalizadas `[0..1]`
 * respeitando `contain`, `cover` e `fill`. Retorna `null` fora da área útil do vídeo.
 */
export function mapClientPointToTacticalNorm(videoEl, clientX, clientY, fitMode = 'contain') {
  if (!videoEl || typeof videoEl.getBoundingClientRect !== 'function') return null;
  const box = videoEl.getBoundingClientRect();
  if (!box || box.width <= 0 || box.height <= 0) return null;

  const localBoxX = clientX - box.left;
  const localBoxY = clientY - box.top;
  if (localBoxX < 0 || localBoxY < 0 || localBoxX > box.width || localBoxY > box.height) {
    return null;
  }

  const content = computeVideoContentRect(videoEl, box.width, box.height, fitMode);
  if (content.width <= 0 || content.height <= 0) return null;

  const relX = localBoxX - content.x;
  const relY = localBoxY - content.y;

  if (fitMode === 'contain' && (relX < 0 || relY < 0 || relX > content.width || relY > content.height)) {
    return null; // Clique nas barras pretas fora do vídeo útil
  }

  return {
    x: clampNorm(relX / content.width),
    y: clampNorm(relY / content.height),
  };
}

function sanitizeAuthorLabel(raw) {
  const clean = String(raw || 'Amigo')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  return (clean || 'Amigo').slice(0, 18);
}

/**
 * Cria controlador de Overlay Tático 16-bit (Apontador Laser + Quadro de Desenho Temporário).
 */
export function createTacticalOverlay({
  canvasEl = null,
  getActiveVideoEl = null,
  getVideoFitMode = null,
  getCrop = null,
  getAuthor = null,
  drawTip = null,
  getTargetPeerId = null,
  isHost = false,
  onSendLaser = null,
  onSendStroke = null,
  onSendText = null,
  onSendClear = null,
  onBlockedNotice = null,
  nowFn = null,
  rafFn = null,
  cancelRafFn = null,
} = {}) {
  const getNow = typeof nowFn === 'function' ? nowFn : () => Date.now();
  const resolveIsHost = () => (typeof isHost === 'function' ? Boolean(isHost()) : Boolean(isHost));
  const requestFrame =
    typeof rafFn === 'function'
      ? rafFn
      : typeof requestAnimationFrame === 'function'
        ? (cb) => requestAnimationFrame(cb)
        : (cb) => setTimeout(() => cb(getNow()), 16);
  const cancelFrame =
    typeof cancelRafFn === 'function'
      ? cancelRafFn
      : typeof cancelAnimationFrame === 'function'
        ? (id) => cancelAnimationFrame(id)
        : (id) => clearTimeout(id);

  let ctx = canvasEl && typeof canvasEl.getContext === 'function' ? canvasEl.getContext('2d') : null;
  let canvasCssW = canvasEl?.width || 0;
  let canvasCssH = canvasEl?.height || 0;
  let dpr = 1;

  let tool = 'none'; // 'none' | 'laser' | 'draw' | 'text'
  let localTip = 'colecao';
  let localColor = 'amarelo';
  let localBrush = 'fino';
  let localSize = 'md';
  const policy = {
    laserMuted: false,
    drawBlocked: false,
  };

  const pings = [];
  const strokes = [];
  const texts = [];
  const strokeById = new Map();
  const laserRateByPeer = new Map();
  let laser = null;
  let laserLastSent = 0;
  let laserDirty = false;
  let laserTimer = null;

  let activeLocalStroke = null;
  let pendingBatchPoints = [];
  let batchTimer = null;
  let rafId = 0;
  let strokeSeq = 0;
  let textSeq = 0;
  let activeTextPop = null;
  let activeTextDrag = null;
  let lastHandledTextEvent = null;
  let destroyed = false;

  function applyPointerEventsInvariant() {
    if (!canvasEl || !canvasEl.style) return;
    canvasEl.style.pointerEvents = tool === 'none' ? 'none' : 'auto';
    if (tool !== 'text' && (canvasEl.style.cursor === 'grab' || canvasEl.style.cursor === 'grabbing')) {
      canvasEl.style.cursor = '';
    }
  }

  applyPointerEventsInvariant();

  // Lápis e laser circulam no espaço da fonte inteira. Só ao desenhar
  // convertemos para o recorte corrente, que pode mudar a cada redimensionamento.
  function crop() {
    const c = getCrop?.();
    return c && [c.x,c.y,c.w,c.h].every(Number.isFinite) &&
      c.x>=0 && c.y>=0 && c.w>0 && c.h>0 && c.x+c.w<=1.001 && c.y+c.h<=1.001 ? c : FULL_CROP;
  }

  function fromClient(x,y) {
    const {videoEl,fitMode}=resolveVideoAndFit();
    const pt=mapClientPointToTacticalNorm(videoEl,x,y,fitMode);
    if(!pt)return null;
    const c=crop();
    return {x:clampNorm(c.x+pt.x*c.w), y:clampNorm(c.y+pt.y*c.h)};
  }

  function mapPoint(pt, rect, c) {
    return {x:rect.x+(pt.x-c.x)/c.w*rect.width, y:rect.y+(pt.y-c.y)/c.h*rect.height};
  }

  function resolveVideoAndFit() {
    const videoEl = typeof getActiveVideoEl === 'function' ? getActiveVideoEl() : null;
    const fitMode = typeof getVideoFitMode === 'function' ? getVideoFitMode() || 'contain' : 'contain';
    return { videoEl, fitMode };
  }

  function resolveTargetPeerId() {
    if (typeof getTargetPeerId !== 'function') return undefined;
    const raw = getTargetPeerId();
    if (typeof raw === 'string') {
      const clean = raw.trim();
      return clean ? clean : null;
    }
    return raw ? String(raw) : null;
  }

  function shouldIgnoreForTargetMismatch(msg) {
    if (!msg || typeof msg !== 'object') return false;
    const msgTarget =
      typeof msg.targetPeerId === 'string'
        ? msg.targetPeerId.trim()
        : msg.targetPeerId
          ? String(msg.targetPeerId)
          : '';
    if (!msgTarget) return false;
    if (typeof getTargetPeerId !== 'function') return false;
    const currentTarget = resolveTargetPeerId();
    if (!currentTarget) return false;
    return currentTarget !== msgTarget;
  }

  function resolveLocalAuthor() {
    if (typeof getAuthor === 'function') {
      const res = getAuthor();
      if (typeof res === 'string') {
        return { peerId: 'local', name: sanitizeAuthorLabel(res), color: localColor };
      }
      if (res && typeof res === 'object') {
        return {
          peerId: String(res.peerId || 'local'),
          name: sanitizeAuthorLabel(res.name || res.author),
          color: sanitizeLaserColor(res.color || localColor, res.peerId || ''),
        };
      }
    }
    return { peerId: 'local', name: 'Você', color: localColor };
  }

  function allowLaserRate(peerKey, now) {
    const key = String(peerKey || 'local');
    let stamps = laserRateByPeer.get(key);
    if (!stamps) {
      stamps = [];
      if(laserRateByPeer.size>=16)laserRateByPeer.delete(laserRateByPeer.keys().next().value);
      laserRateByPeer.set(key, stamps);
    }
    while (stamps.length > 0 && now - stamps[0] >= 1000) {
      stamps.shift();
    }
    if (stamps.length >= LASER_RATE_LIMIT_PER_SEC) {
      return false;
    }
    stamps.push(now);
    return true;
  }

  function resize() {
    if (!canvasEl) return;
    const rect =
      typeof canvasEl.getBoundingClientRect === 'function' ? canvasEl.getBoundingClientRect() : null;
    const clientW = Number(canvasEl.clientWidth);
    const clientH = Number(canvasEl.clientHeight);
    const cssW = Math.max(
      0,
      Math.round((Number.isFinite(clientW) && clientW > 0 ? clientW : 0) || rect?.width || canvasEl.width || 0),
    );
    const cssH = Math.max(
      0,
      Math.round((Number.isFinite(clientH) && clientH > 0 ? clientH : 0) || rect?.height || canvasEl.height || 0),
    );
    if (rect && !rect.width && !rect.height && !clientW && !clientH) return;
    dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? Math.min(2, Math.max(1, window.devicePixelRatio))
      : 1;

    canvasCssW = cssW;
    canvasCssH = cssH;

    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (canvasEl.width !== targetW) canvasEl.width = targetW;
    if (canvasEl.height !== targetH) canvasEl.height = targetH;

    if (!ctx && typeof canvasEl.getContext === 'function') {
      ctx = canvasEl.getContext('2d');
    }
  }

  function clearCanvasSurface() {
    if (!ctx || !canvasEl) return;
    ctx.save?.();
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvasEl.width || canvasCssW || 0, canvasEl.height || canvasCssH || 0);
    ctx.restore?.();
  }

  function stopLoopIfIdle() {
    if (pings.length === 0 && strokes.length === 0 && texts.length === 0 && !activeLocalStroke) {
      if (rafId) {
        cancelFrame(rafId);
        rafId = 0;
      }
      clearCanvasSurface();
      return true;
    }
    return false;
  }

  function ensureLoop() {
    if (destroyed || rafId) return;
    if (pings.length === 0 && strokes.length === 0 && texts.length === 0 && !activeLocalStroke) return;
    rafId = requestFrame(() => {
      rafId = 0;
      renderFrame(getNow());
    });
  }

  function pruneExpired(now) {
    for (let i = pings.length - 1; i >= 0; i -= 1) {
      const p=pings[i];
      if (p !== laser && (now - p.updatedAt >= LASER_TTL_MS || (p.endedAt != null && now - p.endedAt >= LASER_FADE_MS))) {
        pings.splice(i, 1);
      }
    }
    for (let i = strokes.length - 1; i >= 0; i -= 1) {
      if (now - strokes[i].updatedAt >= STROKE_TTL_MS) {
        const expired = strokes[i];
        strokes.splice(i, 1);
        strokeById.delete(expired.id);
      }
    }
    for (let i = texts.length - 1; i >= 0; i -= 1) {
      const exp = Number.isFinite(texts[i].expiresAt) ? texts[i].expiresAt : (texts[i].updatedAt + TEXT_TTL_MS);
      if (now >= exp) {
        texts.splice(i, 1);
      }
    }
  }

  function tracePolyline(mapped) {
    ctx.beginPath();
    ctx.moveTo(Math.round(mapped[0].x), Math.round(mapped[0].y));
    for (let i = 1; i < mapped.length; i += 1) {
      ctx.lineTo(Math.round(mapped[i].x), Math.round(mapped[i].y));
    }
  }

  function drawRainbowSegments(mapped, now, width, alphaVal, cap = 'round') {
    ctx.lineCap = cap;
    ctx.lineWidth = width;
    ctx.globalAlpha = alphaVal;
    for (let i = 0; i < mapped.length - 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(Math.round(mapped[i].x), Math.round(mapped[i].y));
      ctx.lineTo(Math.round(mapped[i + 1].x), Math.round(mapped[i + 1].y));
      ctx.strokeStyle = resolveTacticalHex(RAINBOW_COLOR, now, i * 14);
      ctx.stroke();
    }
  }

  function drawStroke(stroke, rect, c, now) {
    if (!ctx || !stroke || stroke.points.length === 0) return;
    const age = Math.max(0, now - stroke.updatedAt);
    let alpha = 1;
    if (age > STROKE_SOLID_MS) {
      alpha = Math.max(0, 1 - (age - STROKE_SOLID_MS) / (STROKE_TTL_MS - STROKE_SOLID_MS));
    }
    if (alpha <= 0.01) return;

    const brush = normalizeTacticalBrush(stroke.brush);
    const size = normalizeTacticalSize(stroke.size);
    const isRainbow = stroke.color === RAINBOW_COLOR;
    const hex = resolveTacticalHex(stroke.color, now, 0);
    const mapped = stroke.points.map(pt => mapPoint(pt, rect, c));

    ctx.save();

    if (brush === 'marca') {
      const w = MARCA_WIDTH[size] || MARCA_WIDTH.md;
      ctx.globalAlpha = alpha * 0.42;
      ctx.lineCap = 'square';
      ctx.lineJoin = 'bevel';
      if (mapped.length === 1) {
        const p = mapped[0];
        const rx = Math.round(p.x);
        const ry = Math.round(p.y);
        const h = Math.max(6, Math.round(w * 0.85));
        ctx.fillStyle = hex;
        ctx.fillRect(rx - Math.round(w / 2), ry - Math.round(h / 2), w, h);
        ctx.restore();
        return;
      }
      if (isRainbow) {
        drawRainbowSegments(mapped, now, w, alpha * 0.42, 'butt');
      } else {
        tracePolyline(mapped);
        ctx.strokeStyle = hex;
        ctx.lineWidth = w;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (brush === 'neon') {
      const w = NEON_WIDTH[size] || NEON_WIDTH.md;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (mapped.length === 1) {
        const p = mapped[0];
        const rx = Math.round(p.x);
        const ry = Math.round(p.y);
        if (typeof ctx.createRadialGradient === 'function') {
          const rad = Math.round(w * 2.4);
          const g = ctx.createRadialGradient(rx, ry, 0, rx, ry, rad);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.28, hex + 'f2');
          g.addColorStop(0.62, hex + '66');
          g.addColorStop(1, hex + '00');
          ctx.globalAlpha = alpha;
          ctx.fillStyle = g;
          ctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
        } else {
          const r = Math.max(2, Math.round(w / 2));
          ctx.globalAlpha = alpha * 0.45;
          ctx.fillStyle = hex;
          ctx.fillRect(rx - r * 2, ry - r * 2, r * 4, r * 4);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = '#fffaf5';
          ctx.fillRect(rx - r, ry - r, r * 2, r * 2);
        }
        ctx.restore();
        return;
      }

      if (isRainbow) {
        drawRainbowSegments(mapped, now, w * 2.8, alpha * 0.16, 'round');
        drawRainbowSegments(mapped, now, w * 1.75, alpha * 0.36, 'round');
        drawRainbowSegments(mapped, now, w, alpha * 0.95, 'round');
      } else {
        tracePolyline(mapped);
        ctx.globalAlpha = alpha * 0.16;
        ctx.strokeStyle = hex;
        ctx.lineWidth = w * 3;
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.38;
        ctx.strokeStyle = hex;
        ctx.lineWidth = w * 1.85;
        ctx.shadowColor = hex;
        ctx.shadowBlur = Math.round(w * 1.4);
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.globalAlpha = alpha * 0.95;
        ctx.strokeStyle = hex;
        ctx.lineWidth = w;
        ctx.stroke();
      }
      // Núcleo interno claro brilhante (efeito giz neon)
      tracePolyline(mapped);
      ctx.globalAlpha = alpha * 0.92;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#fffaf5';
      ctx.lineWidth = Math.max(1.4, w * 0.42);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Pincel padrão: 'fino' (traço pixel/tinta 16-bit nítido com contorno escuro)
    const w = FINO_WIDTH[size] || FINO_WIDTH.md;
    const outlineW = w + Math.max(3, Math.round(w * 0.85));
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'round';

    if (mapped.length === 1) {
      const p = mapped[0];
      const rx = Math.round(p.x);
      const ry = Math.round(p.y);
      const outR = Math.max(3, Math.round(outlineW / 2));
      const inR = Math.max(2, Math.round(w / 2));
      ctx.fillStyle = '#1a1020';
      ctx.fillRect(rx - outR, ry - outR, outR * 2, outR * 2);
      ctx.fillStyle = hex;
      ctx.fillRect(rx - inR, ry - inR, inR * 2, inR * 2);
      ctx.restore();
      return;
    }

    // Passada 1: contorno pixel escuro `#1a1020`
    tracePolyline(mapped);
    ctx.strokeStyle = '#1a1020';
    ctx.lineWidth = outlineW;
    ctx.stroke();

    // Passada 2: traço vivo (sólido ou arco-íris animado por segmento)
    if (isRainbow) {
      drawRainbowSegments(mapped, now, w, alpha, 'round');
    } else {
      ctx.strokeStyle = hex;
      ctx.lineWidth = w;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawLaserPing(ping, rect, c, now) {
    const age = Math.max(0, now - ping.updatedAt);
    const fade = ping.endedAt == null ? age-(LASER_TTL_MS-LASER_FADE_MS) : now-ping.endedAt;
    const alpha = ping === laser ? 1 : 1-Math.max(0,fade)/LASER_FADE_MS;
    if (alpha<=0) return;
    const pt = mapPoint(ping,rect,c);
    const px = Math.round(pt.x);
    const py = Math.round(pt.y);
    const isRainbow = ping.color === RAINBOW_COLOR;
    const hex = resolveTacticalHex(ping.color, now, 0);
    const beamOuterHex = isRainbow ? resolveTacticalHex(RAINBOW_COLOR, now, -28) : hex;
    const size = normalizeTacticalSize(ping.size);
    const scale = size === 'sm' ? 0.78 : size === 'lg' ? 1.32 : 1;
    if (px<rect.x || py<rect.y || px>rect.x+rect.width || py>rect.y+rect.height) return;

    ctx.save();
    ctx.imageSmoothingEnabled=false;
    ctx.lineCap='round';
    const pulse=0.5+0.5*Math.sin(now/112);
    const line=(from,to,width,opacity,style)=>{
      ctx.globalAlpha=alpha*opacity;
      ctx.strokeStyle=style;
      ctx.lineWidth=width;
      ctx.beginPath();
      ctx.moveTo(from.x,from.y);
      ctx.lineTo(to.x,to.y);
      ctx.stroke();
    };
    const start={x:Math.max(0,rect.x)+4,y:Math.min(canvasCssH,rect.y+rect.height)-3};
    line(start,pt,4*scale,0.12,beamOuterHex);
    line(start,pt,1.3*scale,0.55+0.12*pulse,hex);
    line(start,pt,0.6*scale,0.25,'#ffffff');
    const trail=ping.trail;
    for(let i=0;i<trail.length;i++) {
      const opacity=1-(now-trail[i].time)/LASER_TRAIL_MS;
      if(opacity<=0)continue;
      const from=mapPoint(trail[i],rect,c);
      const to=i+1<trail.length?mapPoint(trail[i+1],rect,c):pt;
      const segHex = isRainbow ? resolveTacticalHex(RAINBOW_COLOR, now, (i - trail.length) * 18) : hex;
      line(from,to,(2+opacity*6)*scale,.20*opacity,segHex);
      line(from,to,(1+opacity*2)*scale,.95*opacity,segHex);
      line(from,to,.8*scale,.85*opacity,'#fff');
    }
    ctx.globalAlpha=alpha;
    if(ctx.createRadialGradient) {
      const radius=(17+5*pulse)*scale;
      const halo=ctx.createRadialGradient(px,py,0,px,py,radius);
      halo.addColorStop(0,'#ffffff');
      halo.addColorStop(.2,hex+'f0');
      halo.addColorStop(.46,hex+'82');
      halo.addColorStop(1,hex+'00');
      ctx.fillStyle=halo;
      ctx.fillRect(px-radius,py-radius,2*radius,2*radius);
    }
    // As pontas da coleção decoram o alvo sem cobrir seu centro.
    if (!drawLaserArt(ctx,px,py,ping.tip,hex,Math.round(30*scale))) {
      if (ping.tip === 'colecao') drawTip?.(ctx,px,py,ping.peerId);
      const wA = Math.max(6, Math.round(8 * scale));
      const hA = Math.max(4, Math.round(6 * scale));
      const cA = Math.max(2, Math.round(4 * scale));
      ctx.fillStyle=hex;
      ctx.fillRect(px - Math.round(wA / 2), py - Math.round(hA / 2), wA, hA);
      ctx.fillRect(px - Math.round(hA / 2), py - Math.round(wA / 2), hA, wA);
      ctx.fillStyle='#ffffff';
      ctx.fillRect(px - Math.round(cA / 2), py - Math.round(cA / 2), cA, cA);
    }

    // Etiqueta pixelada com nome do autor
    if (ping.author && typeof ctx.fillText === 'function') {
      ctx.font = 'bold 12px monospace';
      const label = ping.author;
      const metrics = typeof ctx.measureText === 'function' ? ctx.measureText(label) : { width: label.length * 7 };
      const padX = 5;
      const boxW = Math.round((metrics.width || 40) + padX * 2);
      const boxH = 18;
      const bx = Math.max(2,Math.min(canvasCssW-boxW-2,px+14));
      const by = Math.max(3,Math.min(canvasCssH-boxH-2,py>27?py-24:py+14));
      ctx.fillStyle = '#1a1020';
      ctx.fillRect(bx - 1, by - 1, boxW + 2, boxH + 2);
      ctx.fillStyle = hex;
      ctx.fillRect(bx, by, boxW, 2);
      ctx.fillStyle = '#fff8e8';
      ctx.fillText(label, bx + padX, by + 13);
    }

    ctx.restore();
  }

  function wrapCanvasText(text, maxWidthPx, measureFn) {
    const measure = measureFn || ((str) =>
      typeof ctx?.measureText === 'function' ? ctx.measureText(str).width : str.length * 8);
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return [text];
    const lines = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= maxWidthPx || !current) {
        if (measure(word) > maxWidthPx && !current) {
          let chunk = '';
          for (const ch of word) {
            if (chunk && measure(chunk + ch) > maxWidthPx) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = candidate;
        }
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 4);
  }

  function computeTextLayout(entry, rect, c) {
    const size = normalizeTacticalSize(entry.size);
    const spec = TEXT_SIZE_SPEC[size] || TEXT_SIZE_SPEC.md;
    const pt = mapPoint(entry, rect, c);
    const maxLineW = Math.max(110, Math.min(spec.maxLineW, Math.max(110, rect.width - 28)));
    const charEst = Math.round(spec.bodyPx * 0.62);
    const tagCharEst = Math.round(spec.tagPx * 0.62);
    const bodyFont = `bold ${spec.bodyPx}px monospace`;
    const tagFont = `bold ${spec.tagPx}px monospace`;

    if (ctx) ctx.font = bodyFont;
    const measureBody = (str) =>
      typeof ctx?.measureText === 'function' ? ctx.measureText(str).width : str.length * charEst;
    const lines = wrapCanvasText(entry.text, maxLineW, measureBody);
    let maxTextW = 0;
    for (const line of lines) {
      maxTextW = Math.max(maxTextW, measureBody(line));
    }

    const boxW = Math.min(
      Math.max(44, Math.ceil(maxTextW + spec.padX * 2 + 4)),
      Math.max(60, Math.floor(rect.width - 12)),
    );
    const boxH = Math.ceil(lines.length * spec.lineH + spec.padY * 2 + spec.barH);

    const authorLabel = entry.author || 'Amigo';
    if (ctx) ctx.font = tagFont;
    const measureTag = (str) =>
      typeof ctx?.measureText === 'function' ? ctx.measureText(str).width : str.length * tagCharEst;
    const tagW = Math.min(boxW, Math.ceil(measureTag(authorLabel) + 12));
    const tagH = spec.tagH;

    const minX = rect.x + 4;
    const maxX = Math.max(minX, rect.x + rect.width - boxW - 6);
    const minY = rect.y + tagH + 4;
    const maxY = Math.max(minY, rect.y + rect.height - boxH - 6);
    const bx = Math.round(Math.max(minX, Math.min(maxX, pt.x - boxW / 2)));
    const by = Math.round(Math.max(minY, Math.min(maxY, pt.y - boxH / 2)));
    const tagY = by - tagH;

    const bounds = {
      left: bx - 2,
      top: tagY - 1,
      right: bx + boxW + 2,
      bottom: by + boxH + 2,
    };

    return { spec, bodyFont, tagFont, lines, authorLabel, bx, by, boxW, boxH, tagY, tagW, tagH, bounds };
  }

  function drawTacticalText(entry, rect, c, now) {
    if (!ctx || !entry || !entry.text) return;
    const exp = Number.isFinite(entry.expiresAt) ? entry.expiresAt : (entry.updatedAt + TEXT_TTL_MS);
    const remain = Math.max(0, exp - now);
    const fadeMs = Math.max(1, TEXT_TTL_MS - TEXT_SOLID_MS);
    const alpha = remain >= fadeMs ? 1 : Math.max(0, remain / fadeMs);
    if (alpha <= 0.01) return;

    const isRainbow = entry.color === RAINBOW_COLOR;
    const hexTop = resolveTacticalHex(entry.color, now, 0);
    const hexLeft = isRainbow ? resolveTacticalHex(RAINBOW_COLOR, now, 45) : hexTop;
    const hexRight = isRainbow ? resolveTacticalHex(RAINBOW_COLOR, now, 90) : hexTop;
    const hexBar = isRainbow ? resolveTacticalHex(RAINBOW_COLOR, now, 135) : hexTop;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = false;

    const layout = computeTextLayout(entry, rect, c);
    entry.bounds = layout.bounds;
    const { spec, bodyFont, tagFont, lines, authorLabel, bx, by, boxW, boxH, tagY, tagW, tagH } = layout;

    // Sombra sólida deslocada 16-bit
    ctx.fillStyle = '#070410';
    ctx.fillRect(bx + 3, by + 3, boxW + 2, boxH + 2);

    // Contorno externo escuro
    ctx.fillStyle = '#1a1020';
    ctx.fillRect(bx - 2, by - 2, boxW + 4, boxH + 4);

    // Fundo escuro da pílula pixelada
    ctx.fillStyle = '#121831';
    ctx.fillRect(bx, by, boxW, boxH);

    // Contorno interno colorido (topo, barra lateral esquerda e borda direita)
    if (isRainbow && typeof ctx.createLinearGradient === 'function') {
      const topGrad = ctx.createLinearGradient(bx, by, bx + boxW, by);
      topGrad.addColorStop(0, hexTop);
      topGrad.addColorStop(0.5, hexLeft);
      topGrad.addColorStop(1, hexRight);
      ctx.fillStyle = topGrad;
    } else {
      ctx.fillStyle = hexTop;
    }
    ctx.fillRect(bx, by, boxW, 2);

    ctx.fillStyle = hexLeft;
    ctx.fillRect(bx, by, 4, boxH);

    ctx.fillStyle = hexRight;
    ctx.fillRect(bx + boxW - 1, by, 1, boxH);

    // Etiqueta do autor acoplada no topo esquerdo
    ctx.fillStyle = '#1a1020';
    ctx.fillRect(bx - 2, tagY - 1, tagW + 4, tagH + 2);
    ctx.fillStyle = hexTop;
    ctx.fillRect(bx, tagY, 3, tagH);
    if (typeof ctx.fillText === 'function') {
      ctx.font = tagFont;
      ctx.fillStyle = hexTop;
      ctx.fillText(authorLabel, bx + 6, tagY + Math.round(tagH * 0.74));

      // Texto principal com sombra pixelada 1px
      ctx.font = bodyFont;
      const baselineOffset = Math.round(spec.bodyPx * 0.85);
      for (let i = 0; i < lines.length; i += 1) {
        const ty = by + spec.padY + baselineOffset + i * spec.lineH;
        ctx.fillStyle = '#090512';
        ctx.fillText(lines[i], bx + spec.padX + 3, ty + 1);
        ctx.fillStyle = '#fff8e8';
        ctx.fillText(lines[i], bx + spec.padX + 2, ty);
      }
    }

    // Barra sutil de contagem regressiva no rodapé da pílula
    const totalTtl = Math.max(1, exp - entry.createdAt);
    const remainRatio = Math.max(0, Math.min(1, remain / totalTtl));
    const barW = Math.round((boxW - 5) * remainRatio);
    ctx.fillStyle = '#080c1c';
    ctx.fillRect(bx + 4, by + boxH - spec.barH, boxW - 5, spec.barH);
    if (isRainbow && typeof ctx.createLinearGradient === 'function' && barW > 0) {
      const barGrad = ctx.createLinearGradient(bx + 4, by + boxH - spec.barH, bx + 4 + boxW - 5, by + boxH - spec.barH);
      barGrad.addColorStop(0, hexTop);
      barGrad.addColorStop(0.5, hexRight);
      barGrad.addColorStop(1, hexBar);
      ctx.fillStyle = barGrad;
    } else {
      ctx.fillStyle = hexBar;
    }
    ctx.fillRect(bx + 4, by + boxH - spec.barH, barW, spec.barH);

    ctx.restore();
  }

  function renderFrame(now) {
    if (destroyed) return;
    pruneExpired(now);

    if (pings.length === 0 && strokes.length === 0 && texts.length === 0 && !activeLocalStroke) {
      rafId = 0;
      clearCanvasSurface();
      return;
    }

    if (ctx && canvasEl) {
      const liveW = Number(canvasEl.clientWidth);
      const liveH = Number(canvasEl.clientHeight);
      if (
        canvasCssW <= 0 ||
        canvasCssH <= 0 ||
        (Number.isFinite(liveW) && liveW > 0 && Math.round(liveW) !== canvasCssW) ||
        (Number.isFinite(liveH) && liveH > 0 && Math.round(liveH) !== canvasCssH)
      ) {
        resize();
      }
      ctx.save?.();
      ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvasCssW || canvasEl.width || 0, canvasCssH || canvasEl.height || 0);
      ctx.imageSmoothingEnabled = false;

      const { videoEl, fitMode } = resolveVideoAndFit();

      const rect=computeVideoContentRect(videoEl,canvasCssW,canvasCssH,fitMode);
      const c=crop();
      if(ctx.clip && ctx.rect){
        ctx.beginPath();
        ctx.rect(rect.x,rect.y,rect.width,rect.height);
        ctx.clip();
      }
      for (let i = 0; i < strokes.length; i += 1) {
        drawStroke(strokes[i], rect, c, now);
      }
      if (activeLocalStroke) {
        drawStroke(activeLocalStroke, rect, c, now);
      }
      for (let i = 0; i < texts.length; i += 1) {
        drawTacticalText(texts[i], rect, c, now);
      }
      for (let i = 0; i < pings.length; i += 1) {
        drawLaserPing(pings[i], rect, c, now);
      }
      ctx.restore?.();
    }

    ensureLoop();
  }

  function enforceTextCap() {
    while (texts.length > MAX_ACTIVE_TEXTS) {
      texts.shift();
    }
  }

  function enforceStrokeCap() {
    while (strokes.length > MAX_ACTIVE_STROKES) {
      const oldest = strokes.shift();
      if (oldest) {
        strokeById.delete(oldest.id);
      }
    }
  }

  function clearBatchTimer() {
    if (batchTimer) {
      clearTimeout(batchTimer);
      batchTimer = null;
    }
  }

  function flushPendingStrokeBatch(done = false) {
    clearBatchTimer();
    if (!activeLocalStroke) {
      pendingBatchPoints = [];
      return;
    }
    if (pendingBatchPoints.length === 0 && !done) return;

    const batch = pendingBatchPoints.splice(0, pendingBatchPoints.length);
    if (typeof onSendStroke === 'function') {
      const payload = {
        type: 'draw-stroke',
        strokeId: activeLocalStroke.id,
        color: activeLocalStroke.color,
        brush: activeLocalStroke.brush,
        size: activeLocalStroke.size,
        author: activeLocalStroke.author,
        points: batch,
        done: Boolean(done),
      };
      if (typeof getTargetPeerId === 'function') {
        payload.targetPeerId =
          activeLocalStroke.targetPeerId !== undefined
            ? activeLocalStroke.targetPeerId
            : resolveTargetPeerId() || null;
      }
      onSendStroke(payload);
    }
  }

  function scheduleStrokeBatchFlush() {
    if (batchTimer || !activeLocalStroke) return;
    batchTimer = setTimeout(() => {
      batchTimer = null;
      flushPendingStrokeBatch(false);
    }, STROKE_BATCH_MS);
  }

  function ensureTextPopStyles(doc) {
    if (!doc || !doc.head || doc.getElementById?.('kh-tact-text-pop-style')) return;
    const style = doc.createElement('style');
    style.id = 'kh-tact-text-pop-style';
    style.textContent = [
      '.kh-tact-text-pop{',
      '  position:absolute;z-index:24;display:flex;align-items:center;gap:4px;',
      '  padding:5px;background:var(--painel,#121b3a);color:var(--branco,#fff8e8);',
      '  border:2px solid var(--contorno,#1a1020);',
      '  box-shadow:inset 0 0 0 2px var(--kh-tact-accent,#ffd23c),4px 4px 0 var(--contorno,#1a1020);',
      '  font:17px/1 var(--fonte-texto,"VT323",monospace);pointer-events:auto;',
      '  max-width:min(320px,calc(100% - 12px));box-sizing:border-box;',
      '}',
      '.kh-tact-text-pop input{',
      '  flex:1 1 160px;min-width:110px;height:28px;padding:2px 6px;',
      '  font:inherit;color:var(--branco,#fff8e8);background:var(--noite,#0b1024);',
      '  border:2px solid var(--contorno,#1a1020);outline:none;border-radius:0;',
      '}',
      '.kh-tact-text-pop input:focus{border-color:var(--kh-tact-accent,#ffd23c);}',
      '.kh-tact-text-pop button{',
      '  flex:none;height:28px;padding:0 8px;font:inherit;line-height:1;cursor:pointer;',
      '  border:2px solid var(--contorno,#1a1020);border-radius:0;',
      '  box-shadow:inset 0 2px #ffffff26,inset 0 -2px #00000040;',
      '}',
      '.kh-tact-text-pop button[type="submit"]{',
      '  background:var(--kh-tact-accent,#ffd23c);color:#1a1020;font-weight:bold;',
      '}',
      '.kh-tact-text-pop button[type="button"]{',
      '  width:28px;padding:0;background:var(--vermelho-escuro,#9c1b2c);color:#fff;',
      '  font-size:20px;',
      '}',
    ].join('\n');
    doc.head.append(style);
  }

  function closeTextPrompt() {
    if (!activeTextPop) return;
    const pop = activeTextPop;
    activeTextPop = null;
    pop.cleanup?.();
    pop.form?.remove?.();
  }

  function openTextPromptAt(clientX, clientY, sourceEvent = null) {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (sourceEvent && sourceEvent === lastHandledTextEvent) {
      return { ok: true, reused: true };
    }
    if (policy.drawBlocked) {
      onBlockedNotice?.('Anotações temporariamente bloqueadas pelo anfitrião.');
      return { ok: false, reason: 'blocked' };
    }
    const pt = fromClient(clientX, clientY);
    if (!pt) return { ok: false, reason: 'outside_video' };
    if (sourceEvent) lastHandledTextEvent = sourceEvent;

    const parent = canvasEl?.parentElement || null;
    const doc = parent?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!parent || !doc || typeof doc.createElement !== 'function') {
      return { ok: false, reason: 'no_parent' };
    }

    closeTextPrompt();
    ensureTextPopStyles(doc);

    const hex = resolveTacticalHex(localColor, getNow());
    const form = doc.createElement('form');
    form.className = 'kh-tact-text-pop';
    form.setAttribute('autocomplete', 'off');
    form.setAttribute('aria-label', 'Escrever texto temporário na tela');
    form.style.setProperty('--kh-tact-accent', hex);

    const input = doc.createElement('input');
    input.type = 'text';
    input.maxLength = MAX_TACTICAL_TEXT_LEN;
    input.setAttribute('maxlength', String(MAX_TACTICAL_TEXT_LEN));
    input.placeholder = 'Escrever na tela (12s)...';
    input.setAttribute('aria-label', 'Escrever na tela');

    const submitBtn = doc.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.textContent = 'Enviar';

    const cancelBtn = doc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = '×';
    cancelBtn.title = 'Cancelar (Esc)';
    cancelBtn.setAttribute('aria-label', 'Cancelar');

    form.append(input, submitBtn, cancelBtn);

    const stopBubble = (ev) => ev.stopPropagation();
    form.addEventListener('pointerdown', stopBubble);
    form.addEventListener('click', stopBubble);

    const onKeyDown = (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeTextPrompt();
      }
    };
    form.addEventListener('keydown', onKeyDown);

    cancelBtn.addEventListener('click', () => closeTextPrompt());
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const val = input.value;
      closeTextPrompt();
      const clean = sanitizeTacticalText(val);
      if (clean) {
        placeLocalText(pt.x, pt.y, clean);
      }
    });

    const pRect = typeof parent.getBoundingClientRect === 'function'
      ? parent.getBoundingClientRect()
      : { left: 0, top: 0, width: canvasCssW || 640, height: canvasCssH || 360 };
    const estW = 290;
    const estH = 44;
    const relX = Number(clientX) - pRect.left;
    const relY = Number(clientY) - pRect.top;
    const maxL = Math.max(6, (pRect.width || estW) - estW - 6);
    const maxT = Math.max(6, (pRect.height || estH) - estH - 6);
    const left = Math.round(Math.max(6, Math.min(maxL, relX - estW / 2)));
    const top = Math.round(Math.max(6, Math.min(maxT, relY - estH / 2)));
    form.style.left = `${left}px`;
    form.style.top = `${top}px`;

    parent.append(form);

    const onOutsideDown = (ev) => {
      if (ev === sourceEvent) return;
      if (!form.contains(ev.target)) {
        closeTextPrompt();
      }
    };
    doc.addEventListener('pointerdown', onOutsideDown, true);

    activeTextPop = {
      form,
      input,
      pt,
      cleanup() {
        doc.removeEventListener('pointerdown', onOutsideDown, true);
      },
    };

    try {
      input.focus?.({ preventScroll: true });
    } catch {
      input.focus?.();
    }
    return { ok: true, form, pt };
  }

  function findTextEntry(peerId, id) {
    if (typeof id !== 'string' || !id) return null;
    const pKey = peerId != null && peerId !== '' ? String(peerId) : '';
    const composite = pKey ? JSON.stringify([pKey, id]) : '';
    for (let i = texts.length - 1; i >= 0; i -= 1) {
      const entry = texts[i];
      if (pKey) {
        if (entry.peerId === pKey && (entry.textId === id || entry.id === id || entry.id === composite)) {
          return entry;
        }
      } else if (entry.textId === id || entry.id === id) {
        return entry;
      }
    }
    return null;
  }

  function textMeta(entry) {
    const exp = Number.isFinite(entry.expiresAt) ? entry.expiresAt : (entry.createdAt + TEXT_TTL_MS);
    return {
      peerId: entry.peerId,
      id: entry.textId,
      textId: entry.textId,
      text: entry.text,
      author: entry.author,
      color: entry.color,
      size: normalizeTacticalSize(entry.size),
      x: entry.x,
      y: entry.y,
      createdAt: entry.createdAt,
      expiresAt: exp,
      ttlMs: Math.max(0, exp - entry.createdAt),
      bounds: entry.bounds ? { ...entry.bounds } : null,
    };
  }

  function applyTextReposition(entry, x, y, now) {
    entry.x = Math.round(clampNorm(x) * 10000) / 10000;
    entry.y = Math.round(clampNorm(y) * 10000) / 10000;
    entry.bounds = null;
    const origExpiresAt = entry.createdAt + TEXT_TTL_MS;
    const maxExpiresAt = origExpiresAt + TEXT_DRAG_FLOOR_MS;
    const currentExp = Number.isFinite(entry.expiresAt) ? entry.expiresAt : origExpiresAt;
    const desiredExpiresAt = Math.min(maxExpiresAt, now + TEXT_DRAG_FLOOR_MS);
    entry.expiresAt = desiredExpiresAt > currentExp ? desiredExpiresAt : currentExp;
    entry.updatedAt = now;
  }

  function findTextAtClientPoint(clientX, clientY, { peerId, isHost: hostFlag } = {}) {
    if (destroyed || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const now = getNow();
    pruneExpired(now);
    if (texts.length === 0) return null;

    const { videoEl, fitMode } = resolveVideoAndFit();
    let refBox = null;
    if (canvasEl && typeof canvasEl.getBoundingClientRect === 'function') {
      const b = canvasEl.getBoundingClientRect();
      if (b && b.width > 0 && b.height > 0) refBox = b;
    }
    if (!refBox && videoEl && typeof videoEl.getBoundingClientRect === 'function') {
      const b = videoEl.getBoundingClientRect();
      if (b && b.width > 0 && b.height > 0) refBox = b;
    }
    if (!refBox) return null;

    const cx = clientX - refBox.left;
    const cy = clientY - refBox.top;
    const cw = canvasCssW > 0 ? canvasCssW : refBox.width;
    const ch = canvasCssH > 0 ? canvasCssH : refBox.height;
    let rect = null;
    let c = null;

    for (let i = texts.length - 1; i >= 0; i -= 1) {
      const entry = texts[i];
      const allowed = Boolean(hostFlag) || (peerId !== undefined && peerId !== null && entry.peerId === String(peerId));
      if (!allowed) continue;
      let b = entry.bounds;
      if (!b) {
        if (!rect) {
          rect = computeVideoContentRect(videoEl, cw, ch, fitMode);
          c = crop();
        }
        b = computeTextLayout(entry, rect, c).bounds;
        entry.bounds = b;
      }
      if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) {
        return textMeta(entry);
      }
    }
    return null;
  }

  function moveText({ peerId, id, x, y, now } = {}) {
    if (destroyed || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const t = Number.isFinite(now) ? now : getNow();
    pruneExpired(t);
    const entry = findTextEntry(peerId, id);
    if (!entry) return null;
    applyTextReposition(entry, x, y, t);
    ensureLoop();
    return textMeta(entry);
  }

  function getText(peerId, id, now) {
    if (destroyed) return null;
    const t = Number.isFinite(now) ? now : getNow();
    pruneExpired(t);
    const entry = findTextEntry(peerId, id);
    return entry ? textMeta(entry) : null;
  }

  function emitTextPayload(entry) {
    if (typeof onSendText !== 'function' || !entry) return;
    const targetPeerId =
      entry.targetPeerId !== undefined
        ? entry.targetPeerId
        : typeof getTargetPeerId === 'function'
          ? resolveTargetPeerId() || null
          : null;
    onSendText({
      type: 'tactical-text',
      textId: entry.textId,
      x: entry.x,
      y: entry.y,
      xNorm: entry.x,
      yNorm: entry.y,
      color: entry.color,
      size: normalizeTacticalSize(entry.size),
      text: entry.text,
      author: entry.author,
      targetPeerId,
    });
  }

  function flushTextDragSend() {
    if (!activeTextDrag) return;
    if (activeTextDrag.timer) {
      clearTimeout(activeTextDrag.timer);
      activeTextDrag.timer = null;
    }
    if (!activeTextDrag.dirty) return;
    const entry = findTextEntry(activeTextDrag.peerId, activeTextDrag.id);
    activeTextDrag.dirty = false;
    activeTextDrag.lastSent = getNow();
    if (entry) emitTextPayload(entry);
  }

  function scheduleTextDragSend() {
    if (!activeTextDrag || activeTextDrag.timer) return;
    const wait = Math.max(1, STROKE_BATCH_MS - (getNow() - activeTextDrag.lastSent));
    activeTextDrag.timer = setTimeout(() => {
      if (!activeTextDrag) return;
      activeTextDrag.timer = null;
      flushTextDragSend();
    }, wait);
  }

  function startLocalTextDrag(clientX, clientY, pointerId = null, owner = 'external', sourceEvent = null) {
    if (destroyed || policy.drawBlocked) return { ok: false, reason: 'blocked' };
    if (sourceEvent && sourceEvent === lastHandledTextEvent) return { ok: false, reused: true };
    const me = resolveLocalAuthor();
    const hit = findTextAtClientPoint(clientX, clientY, { peerId: me.peerId, isHost: resolveIsHost() });
    if (!hit) return { ok: false, reason: 'miss' };
    const pt = fromClient(clientX, clientY);
    if (!pt) return { ok: false, reason: 'outside_video' };
    closeTextPrompt();
    if (sourceEvent) lastHandledTextEvent = sourceEvent;
    if (activeTextDrag) endLocalTextDrag();
    activeTextDrag = {
      pointerId,
      owner,
      peerId: hit.peerId,
      id: hit.id,
      offsetX: hit.x - pt.x,
      offsetY: hit.y - pt.y,
      lastSent: 0,
      dirty: false,
      timer: null,
    };
    if (canvasEl?.style) canvasEl.style.cursor = 'grabbing';
    return { ok: true, hit };
  }

  function extendLocalTextDrag(clientX, clientY) {
    if (destroyed || !activeTextDrag) return false;
    if (policy.drawBlocked) {
      endLocalTextDrag();
      return false;
    }
    const pt = fromClient(clientX, clientY);
    if (!pt) return false;
    const nx = clampNorm(pt.x + activeTextDrag.offsetX);
    const ny = clampNorm(pt.y + activeTextDrag.offsetY);
    const moved = moveText({ peerId: activeTextDrag.peerId, id: activeTextDrag.id, x: nx, y: ny });
    if (!moved) {
      endLocalTextDrag();
      return false;
    }
    activeTextDrag.dirty = true;
    scheduleTextDragSend();
    return true;
  }

  function endLocalTextDrag() {
    if (!activeTextDrag) return false;
    flushTextDragSend();
    const prev = activeTextDrag;
    activeTextDrag = null;
    if (prev.timer) clearTimeout(prev.timer);
    if (canvasEl?.style && canvasEl.style.cursor === 'grabbing') {
      canvasEl.style.cursor = tool === 'text' ? 'grab' : '';
    }
    return true;
  }

  function onCanvasPointerDown(ev) {
    if (destroyed || tool !== 'text' || ev.button !== 0 || ev.isPrimary === false) return;
    if (ev === lastHandledTextEvent) return;
    const dragged = startLocalTextDrag(ev.clientX, ev.clientY, ev.pointerId, 'canvas', ev);
    if (dragged.ok) {
      ev.preventDefault();
      ev.stopPropagation();
      try { canvasEl.setPointerCapture?.(ev.pointerId); } catch {}
      return;
    }
    const res = openTextPromptAt(ev.clientX, ev.clientY, ev);
    if (res.ok) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  function onCanvasPointerMove(ev) {
    if (destroyed) return;
    if (activeTextDrag && activeTextDrag.owner === 'canvas' && activeTextDrag.pointerId === ev.pointerId) {
      ev.preventDefault();
      ev.stopPropagation();
      extendLocalTextDrag(ev.clientX, ev.clientY);
      return;
    }
    if (tool === 'text' && !activeTextDrag && canvasEl?.style && texts.length > 0) {
      const me = resolveLocalAuthor();
      const hit = findTextAtClientPoint(ev.clientX, ev.clientY, { peerId: me.peerId, isHost: resolveIsHost() });
      canvasEl.style.cursor = hit ? 'grab' : '';
    }
  }

  function onCanvasPointerEnd(ev) {
    if (!activeTextDrag || activeTextDrag.owner !== 'canvas') return;
    if (ev.pointerId != null && ev.pointerId !== activeTextDrag.pointerId) return;
    if (ev.type === 'pointerup') extendLocalTextDrag(ev.clientX, ev.clientY);
    const pid = activeTextDrag.pointerId;
    endLocalTextDrag();
    if (pid != null && canvasEl?.hasPointerCapture?.(pid)) {
      try { canvasEl.releasePointerCapture(pid); } catch {}
    }
  }

  if (canvasEl && typeof canvasEl.addEventListener === 'function') {
    canvasEl.addEventListener('pointerdown', onCanvasPointerDown);
    canvasEl.addEventListener('pointermove', onCanvasPointerMove);
    canvasEl.addEventListener('pointerup', onCanvasPointerEnd);
    canvasEl.addEventListener('pointercancel', onCanvasPointerEnd);
    canvasEl.addEventListener('lostpointercapture', onCanvasPointerEnd);
  }

  function setTool(nextTool) {
    const clean = VALID_TOOLS.has(nextTool) ? nextTool : 'none';
    if(clean !== 'laser')endLocalLaser();
    if (clean !== 'text') {
      closeTextPrompt();
      endLocalTextDrag();
    }
    if (clean === 'laser' && policy.laserMuted) {
      tool='none';
      applyPointerEventsInvariant();
      onBlockedNotice?.('Apontador laser silenciado na sala.');
      return tool;
    }
    if ((clean === 'draw' || clean === 'text') && policy.drawBlocked) {
      tool = 'none';
      applyPointerEventsInvariant();
      onBlockedNotice?.('Anotações temporariamente bloqueadas pelo anfitrião.');
      return tool;
    }
    if (clean !== 'draw' && activeLocalStroke) {
      endLocalStroke();
    }
    tool = clean;
    applyPointerEventsInvariant();
    return tool;
  }

  function setColor(color) {
    localColor = sanitizeLaserColor(color);
    if (activeTextPop?.form?.style) {
      activeTextPop.form.style.setProperty('--kh-tact-accent', resolveTacticalHex(localColor, getNow()));
    }
    return localColor;
  }

  function setBrush(brush) {
    localBrush = normalizeTacticalBrush(brush, localBrush);
    return localBrush;
  }

  function setSize(size) {
    localSize = normalizeTacticalSize(size, localSize);
    return localSize;
  }

  function setPolicy(nextPolicy = {}) {
    if (typeof nextPolicy.laserMuted === 'boolean') {
      policy.laserMuted = nextPolicy.laserMuted;
      if (policy.laserMuted) {
        resetLaser();
        if(tool==='laser')setTool('none');
        pings.length = 0;
      }
    }
    if (typeof nextPolicy.drawBlocked === 'boolean') {
      policy.drawBlocked = nextPolicy.drawBlocked;
      if (policy.drawBlocked) {
        closeTextPrompt();
        endLocalTextDrag();
        if (activeLocalStroke) {
          clearBatchTimer();
          pendingBatchPoints = [];
          activeLocalStroke = null;
        }
        strokes.length = 0;
        texts.length = 0;
        strokeById.clear();
        if (tool === 'draw' || tool === 'text') {
          tool = 'none';
          applyPointerEventsInvariant();
        }
      }
    }
    stopLoopIfIdle();
    return { ...policy };
  }

  function resetLaser() {
    clearTimeout(laserTimer);
    laserTimer = null;
    laser = null;
    laserDirty = false;
  }

  function move(ping, pt, time) {
    if(ping.x !== pt.x || ping.y !== pt.y) {
      ping.trail.push({x:ping.x,y:ping.y,time});
      if(ping.trail.length>MAX_TRAIL_POINTS)ping.trail.shift();
      ping.x=pt.x;
      ping.y=pt.y;
    }
    ping.updatedAt=time;
  }

  function emitLaser(ping,phase) {
    onSendLaser?.({ type:'laser-ping', x:ping.x, y:ping.y, color:ping.color, size:ping.size, author:ping.author,
      ...(ping.tip === 'colecao' ? {} : {tip:ping.tip}),
      targetPeerId:ping.targetPeerId, phase });
  }

  function scheduleLaser() {
    clearTimeout(laserTimer);
    if (!laser) return;
    // Compactar os movimentos do mouse sem atrasar a resposta visual local.
    // Manter um ponto parado vivo com apenas duas mensagens por segundo.
    const wait=(laserDirty?LASER_MOVE_MS:500)-(getNow()-laserLastSent);
    laserTimer=setTimeout(()=>{
      if(!laser)return;
      if(shouldIgnoreForTargetMismatch(laser))return endLocalLaser();
      laserLastSent=getNow();
      laserDirty=false;
      emitLaser(laser,'move');
      scheduleLaser();
    },Math.max(1,wait));
  }

  function triggerLocalLaser(clientX,clientY,continuous=false) {
    return beginLaser(fromClient(clientX,clientY), continuous);
  }

  function beginLaser(norm,continuous) {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (policy.laserMuted) {
      onBlockedNotice?.('Apontador laser silenciado nesta sala.');
      return { ok: false, reason: 'muted' };
    }
    if(!norm)return {ok:false,reason:'outside_video'};
    const now=getNow();
    const me=resolveLocalAuthor();
    if(!allowLaserRate(me.peerId,now))return {ok:false,reason:'rate_limited'};
    if(continuous)endLocalLaser();
    const ping={...norm,tip:localTip,color:localColor,size:localSize,author:me.name,peerId:me.peerId,
      targetPeerId:resolveTargetPeerId(),updatedAt:now,trail:[]};
    pings.push(ping);
    if(continuous) {
      laser=ping;
      laserLastSent=now;
      scheduleLaser();
    }
    emitLaser(ping,continuous?'start':'ping');
    ensureLoop();
    return {ok:true,ping};
  }

  function extendLocalLaser(clientX,clientY) {
    return moveLaser(fromClient(clientX,clientY));
  }

  function moveLaser(pt) {
    if(!laser)return false;
    if(shouldIgnoreForTargetMismatch(laser))return endLocalLaser();
    if(!pt)return false;
    move(laser,pt,getNow());
    if(!laserDirty){
      laserDirty=true;
      scheduleLaser();
    }
    return true;
  }

  function endLocalLaser() {
    if(!laser)return false;
    laser.endedAt=laser.updatedAt=getNow();
    emitLaser(laser,'end');
    resetLaser();
    return true;
  }

  function startLocalStroke(clientX, clientY) {
    return beginStroke(fromClient(clientX,clientY));
  }

  function beginStroke(norm) {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (policy.drawBlocked) {
      onBlockedNotice?.('Desenho tático bloqueado pelo anfitrião.');
      return { ok: false, reason: 'blocked' };
    }
    if (!norm) return { ok: false, reason: 'outside_video' };

    if (activeLocalStroke) {
      endLocalStroke();
    }

    const now = getNow();
    const me = resolveLocalAuthor();
    strokeSeq += 1;
    const strokeId = `${me.peerId}-${now.toString(36)}-${strokeSeq}`;
    const pt = {
      x: Math.round(norm.x * 10000) / 10000,
      y: Math.round(norm.y * 10000) / 10000,
    };

    activeLocalStroke = {
      id: strokeId,
      color: sanitizeLaserColor(localColor, me.peerId),
      brush: localBrush,
      size: localSize,
      author: me.name,
      peerId: me.peerId,
      targetPeerId: typeof getTargetPeerId === 'function' ? resolveTargetPeerId() || null : undefined,
      points: [pt],
      createdAt: now,
      updatedAt: now,
    };
    pendingBatchPoints = [pt];
    flushPendingStrokeBatch();
    ensureLoop();
    return { ok: true, strokeId };
  }

  function extendLocalStroke(clientX, clientY) {
    return moveStroke(fromClient(clientX,clientY));
  }

  function moveStroke(norm) {
    if (destroyed || !activeLocalStroke) return false;
    if (policy.drawBlocked) {
      endLocalStroke();
      return false;
    }
    if (!norm) return false;

    const pts = activeLocalStroke.points;
    if (pts.length >= MAX_POINTS_PER_STROKE) {
      endLocalStroke();
      return beginStroke(norm).ok;
    }

    const last = pts[pts.length - 1];
    const dx = norm.x - last.x;
    const dy = norm.y - last.y;
    if (Math.hypot(dx, dy) < STROKE_MIN_DELTA_NORM) return false;

    const pt = {
      x: Math.round(norm.x * 10000) / 10000,
      y: Math.round(norm.y * 10000) / 10000,
    };
    pts.push(pt);
    activeLocalStroke.updatedAt = getNow();
    if (pendingBatchPoints.length >= 48) pendingBatchPoints.pop();
    pendingBatchPoints.push(pt);
    scheduleStrokeBatchFlush();
    ensureLoop();
    return true;
  }

  function endLocalStroke() {
    if (!activeLocalStroke) return false;
    activeLocalStroke.updatedAt = getNow();
    flushPendingStrokeBatch(true);

    const finished = activeLocalStroke;
    activeLocalStroke = null;
    strokes.push(finished);
    strokeById.set(finished.id, finished);
    enforceStrokeCap();
    ensureLoop();
    return true;
  }

  function handleRemoteLaser(msg,peerId='remote') {
    if (destroyed || policy.laserMuted || !msg || shouldIgnoreForTargetMismatch(msg)) return false;
    const x=msg.xNorm??msg.x, y=msg.yNorm??msg.y;
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1||y<0||y>1)return false;
    const now=getNow();
    const phase=msg.phase||'ping';
    const ongoing=pings.find(p=>p.peerId===peerId && p.live);
    if (ongoing && (phase==='move'||phase==='end')) {
      move(ongoing,{x,y},now);
      if (msg.color !== undefined) ongoing.color = sanitizeLaserColor(msg.color, peerId);
      if (msg.size !== undefined) ongoing.size = normalizeTacticalSize(msg.size, ongoing.size);
      if(phase==='end') {
        ongoing.live=false;
        ongoing.endedAt=now;
      }
    } else {
      if(!allowLaserRate(peerId,now))return false;
      if(ongoing){
        ongoing.live=false;
        ongoing.endedAt=now;
      }
      pings.push({x,y,trail:[],tip:validTip(msg.tip)?msg.tip:'colecao',color:sanitizeLaserColor(msg.color,peerId),
        size:normalizeTacticalSize(msg.size),author:sanitizeAuthorLabel(msg.author),peerId,updatedAt:now,
        live:phase==='start'||phase==='move',endedAt:phase==='end'?now:null});
    }
    if(pings.length>48)pings.splice(0,pings.length-48);
    ensureLoop();
    return true;
  }

  function handleRemoteStroke(msg, peerId = 'remote') {
    if (destroyed || policy.drawBlocked || !msg || typeof msg !== 'object') return false;
    if (shouldIgnoreForTargetMismatch(msg)) return false;
    if (typeof msg.strokeId !== 'string' || !msg.strokeId || msg.strokeId.length>96) return false;
    const strokeId = JSON.stringify([peerId,msg.strokeId]);
    const rawPoints = Array.isArray(msg.points) ? msg.points : [];
    const now = getNow();

    let stroke = strokeById.get(strokeId);
    if (!stroke) {
      if (!rawPoints.length) return false;
      stroke = {
        id: strokeId,
        color: sanitizeLaserColor(msg.color, peerId),
        brush: normalizeTacticalBrush(msg.brush),
        size: normalizeTacticalSize(msg.size),
        author: sanitizeAuthorLabel(msg.author),
        peerId: String(peerId || 'remote'),
        points: [],
        createdAt: now,
        updatedAt: now,
      };
      strokes.push(stroke);
      strokeById.set(strokeId, stroke);
      enforceStrokeCap();
    }

    for (let i = 0; i < rawPoints.length; i += 1) {
      if (stroke.points.length >= MAX_POINTS_PER_STROKE) break;
      const p = rawPoints[i];
      if (!p || typeof p !== 'object') continue;
      stroke.points.push({
        x: clampNorm(p.x),
        y: clampNorm(p.y),
      });
    }
    stroke.updatedAt = now;
    ensureLoop();
    return true;
  }

  function placeLocalText(xNorm, yNorm, text, opts = null) {
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (policy.drawBlocked) {
      onBlockedNotice?.('Anotações temporariamente bloqueadas pelo anfitrião.');
      return { ok: false, reason: 'blocked' };
    }
    if (typeof xNorm !== 'number' || !Number.isFinite(xNorm) ||
        typeof yNorm !== 'number' || !Number.isFinite(yNorm)) {
      return { ok: false, reason: 'invalid_coords' };
    }
    const clean = sanitizeTacticalText(text);
    if (!clean) return { ok: false, reason: 'empty' };

    const now = getNow();
    const me = resolveLocalAuthor();
    const safePeer = String(me.peerId || 'local').replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 40) || 'local';
    textSeq += 1;
    const textId = `${safePeer}-t-${now.toString(36)}-${textSeq}`;
    const x = Math.round(clampNorm(xNorm) * 10000) / 10000;
    const y = Math.round(clampNorm(yNorm) * 10000) / 10000;
    const color = sanitizeLaserColor(opts?.color ?? localColor, me.peerId);
    const size = normalizeTacticalSize(opts?.size ?? localSize);
    const targetPeerId = typeof getTargetPeerId === 'function' ? resolveTargetPeerId() || null : null;

    const entry = {
      id: JSON.stringify([me.peerId, textId]),
      textId,
      x,
      y,
      color,
      size,
      text: clean,
      author: me.name,
      peerId: me.peerId,
      targetPeerId,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + TEXT_TTL_MS,
      bounds: null,
    };
    texts.push(entry);
    enforceTextCap();
    emitTextPayload(entry);

    ensureLoop();
    return { ok: true, textId, entry };
  }

  function applyRemoteText(payload, authorId, authorName) {
    if (destroyed || policy.drawBlocked || !payload || typeof payload !== 'object') return false;
    if (shouldIgnoreForTargetMismatch(payload)) return false;
    const x = payload.xNorm ?? payload.x;
    const y = payload.yNorm ?? payload.y;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return false;
    const resolvedTextId =
      typeof payload.textId === 'string' && payload.textId
        ? payload.textId
        : typeof payload.id === 'string' && payload.id
          ? payload.id
          : '';
    if (!resolvedTextId || resolvedTextId.length > 96) return false;
    const clean = sanitizeTacticalText(payload.text);
    if (!clean) return false;

    const now = Number.isFinite(payload.now) ? payload.now : getNow();
    pruneExpired(now);
    const peerKey = String(
      authorId !== undefined && authorId !== null && authorId !== ''
        ? authorId
        : payload.peerId || 'remote',
    );
    const key = JSON.stringify([peerKey, resolvedTextId]);
    const color = sanitizeLaserColor(payload.color, peerKey);
    const size = normalizeTacticalSize(payload.size);
    const author = sanitizeAuthorLabel(authorName ?? payload.author);

    const existing = texts.find((item) => item.id === key);
    if (existing) {
      const sameContent =
        existing.text === clean &&
        existing.author === author &&
        existing.color === color &&
        normalizeTacticalSize(existing.size) === size;
      if (sameContent) {
        // Reposicionamento ao vivo: atualiza x/y preservando createdAt original com piso de 2,5s no arraste.
        applyTextReposition(existing, x, y, now);
      } else {
        existing.x = x;
        existing.y = y;
        existing.color = color;
        existing.size = size;
        existing.text = clean;
        existing.author = author;
        existing.createdAt = now;
        existing.updatedAt = now;
        existing.expiresAt = now + TEXT_TTL_MS;
        existing.bounds = null;
      }
    } else {
      texts.push({
        id: key,
        textId: resolvedTextId,
        x,
        y,
        color,
        size,
        text: clean,
        author,
        peerId: peerKey,
        createdAt: now,
        updatedAt: now,
        expiresAt: now + TEXT_TTL_MS,
        bounds: null,
      });
      enforceTextCap();
    }
    ensureLoop();
    return true;
  }

  function applyRemoteClear(msg) {
    if (destroyed) return false;
    if (msg && shouldIgnoreForTargetMismatch(msg)) return false;
    clearAll(false);
    return true;
  }

  function clearAll(broadcast = false) {
    resetLaser();
    closeTextPrompt();
    endLocalTextDrag();
    clearBatchTimer();
    pendingBatchPoints = [];
    activeLocalStroke = null;
    pings.length = 0;
    strokes.length = 0;
    texts.length = 0;
    strokeById.clear();
    stopLoopIfIdle();
    if (broadcast && typeof onSendClear === 'function') {
      onSendClear({ type: 'draw-clear', targetPeerId:resolveTargetPeerId() ?? null });
    }
  }

  function getDebugStats() {
    return {
      rafActive: rafId !== 0,
      pingCount: pings.length,
      strokeCount: strokes.length + (activeLocalStroke ? 1 : 0),
      textCount: texts.length,
      tool,
      color: localColor,
      brush: localBrush,
      size: localSize,
      policy: { ...policy },
      pointerEvents: canvasEl?.style?.pointerEvents || 'none',
    };
  }

  function stepForTest(nowMs) {
    renderFrame(Number.isFinite(nowMs) ? nowMs : getNow());
    return getDebugStats();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (canvasEl && typeof canvasEl.removeEventListener === 'function') {
      canvasEl.removeEventListener('pointerdown', onCanvasPointerDown);
      canvasEl.removeEventListener('pointermove', onCanvasPointerMove);
      canvasEl.removeEventListener('pointerup', onCanvasPointerEnd);
      canvasEl.removeEventListener('pointercancel', onCanvasPointerEnd);
      canvasEl.removeEventListener('lostpointercapture', onCanvasPointerEnd);
    }
    clearAll(false);
    laserRateByPeer.clear();
    resetLaser();
    tool = 'none';
    applyPointerEventsInvariant();
  }

  return {
    setTool,
    setColor,
    setBrush,
    setSize,
    getColor: () => localColor,
    getBrush: () => localBrush,
    getSize: () => localSize,
    getTip: () => localTip,
    setTip(tip) { if (validTip(tip)) localTip = tip; },
    setPolicy,
    // O projetor já fornece coordenadas normalizadas na fonte, mesmo com a prévia oculta.
    projectionPoint(kind, phase, x, y) {
      if (phase === 'end') return kind === 'laser' ? endLocalLaser() : endLocalStroke();
      if (![x,y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return false;
      const pt = {x,y};
      if (kind === 'laser') return phase === 'start' ? beginLaser(pt,true).ok : moveLaser(pt);
      if (kind === 'draw') return phase === 'start' ? beginStroke(pt).ok : moveStroke(pt);
      return false;
    },
    triggerLocalLaser,
    extendLocalLaser,
    endLocalLaser,
    startLocalStroke,
    extendLocalStroke,
    endLocalStroke,
    placeLocalText,
    openTextPromptAt,
    closeTextPrompt,
    findTextAtClientPoint,
    moveText,
    getText,
    startLocalTextDrag,
    extendLocalTextDrag,
    endLocalTextDrag,
    handleRemoteLaser,
    handleRemoteStroke,
    applyRemoteText,
    handleRemoteText: applyRemoteText,
    addText: applyRemoteText,
    applyRemoteClear,
    clearAll,
    resize,
    getDebugStats,
    stepForTest,
    destroy,
  };
}

// Um gesto por vez, inclusive em telas multitoque. A captura pertence só ao
// ponteiro que começou no vídeo, nunca a um controle do jogo ou botão do dock.
export function bindTacticalPointer(surface, overlay, chooseTool, capture=false) {
  let active = null;
  function move(e) {
    if (!active || active.id !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (active.tool === 'laser') overlay.extendLocalLaser(e.clientX, e.clientY);
    else if (active.tool === 'text-drag') overlay.extendLocalTextDrag?.(e.clientX, e.clientY);
    else overlay.extendLocalStroke(e.clientX, e.clientY);
  }
  function finish(e) {
    if (!active || (e.pointerId != null && e.pointerId !== active.id)) return;
    if (e.type === 'pointerup') move(e);
    const {tool,id} = active;
    active = null;
    if (tool === 'laser') overlay.endLocalLaser();
    else if (tool === 'text-drag') overlay.endLocalTextDrag?.();
    else overlay.endLocalStroke();
    if (surface.hasPointerCapture?.(id)) surface.releasePointerCapture(id);
  }
  function down(e) {
    if (active || e.button !== 0 || e.isPrimary === false) return;
    const tool = chooseTool(e);
    if (tool === 'text') {
      const dragged = overlay.startLocalTextDrag?.(e.clientX, e.clientY, e.pointerId, 'pointer', e);
      if (dragged?.ok) {
        e.preventDefault();
        e.stopPropagation();
        active = { id: e.pointerId, tool: 'text-drag' };
        try { surface.setPointerCapture?.(e.pointerId); } catch { finish(e); }
        return;
      }
      if (dragged?.reused) return;
      const opened = overlay.openTextPromptAt?.(e.clientX, e.clientY, e);
      if (opened?.ok) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (tool !== 'laser' && tool !== 'draw') return;
    e.preventDefault();
    e.stopPropagation();
    const started = tool === 'laser' ? overlay.triggerLocalLaser(e.clientX,e.clientY,true)
      : overlay.startLocalStroke(e.clientX,e.clientY);
    if (!started.ok) return;
    active = {id:e.pointerId,tool};
    try { surface.setPointerCapture?.(e.pointerId); } catch { finish(e); }
  }
  surface.addEventListener('pointerdown',down,capture);
  surface.addEventListener('pointermove',move,capture);
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    surface.addEventListener(type,finish,capture);
  }
  surface.ownerDocument?.defaultView?.addEventListener('blur',finish);
}
