// KamiHub Desktop e Link Web — Overlay Tático 16-Bit (Apontador Laser + Quadro de Desenho Temporário 4s)
// Zero permissão de mouse no host, coordenadas normalizadas 0..1 alinhadas a contain/cover/fill,
// e loop requestAnimationFrame estritamente sob demanda (0% CPU/GPU quando ocioso).

import { validTip, drawLaserArt } from './laser-art.js?v=147';
export { mountLaserPalette } from './laser-art.js?v=147';

export const LASER_COLORS = Object.freeze([
  'amarelo',
  'azul',
  'ciano',
  'rosa',
  'verde',
  'vermelho',
  'laranja', 'coral', 'lima', 'turquesa', 'violeta', 'lilas', 'magenta', 'branco', 'ouro', 'menta', 'celeste', 'pessego',
]);

export const LASER_HEX = Object.freeze({
  amarelo: '#FFD23C',
  azul: '#3C8CFF',
  ciano: '#5CE1E6',
  rosa: '#FF70B8',
  verde: '#48D964',
  vermelho: '#FF4F64',
  laranja: '#FF882B',
  coral: '#FF796F',
  lima: '#C2FC39',
  turquesa: '#00CDA9',
  violeta: '#9955FF',
  lilas: '#CDA4FF',
  magenta: '#FC2DEA',
  branco: '#FFFFFF',
  ouro: '#FFA819',
  menta: '#98FFCA',
  celeste: '#8DCCFF',
  pessego: '#FFC899',
});

export const LASER_TTL_MS = 1500;
export const STROKE_SOLID_MS = 3000;
export const STROKE_TTL_MS = 4000;
export const STROKE_BATCH_MS = 34; // <= 30 Hz
export const LASER_RATE_LIMIT_PER_SEC = 5;
export const MAX_ACTIVE_STROKES = 40;

const LASER_MOVE_MS = 34;
const LASER_TRAIL_MS = 220;
const LASER_FADE_MS = 460;
const MAX_TRAIL_POINTS = 20;
const FULL_CROP = Object.freeze({x:0,y:0,w:1,h:1});

const VALID_TOOLS = new Set(['none', 'laser', 'draw']);
const STROKE_MIN_DELTA_NORM = 0.002;
const MAX_POINTS_PER_STROKE = 240;

/**
 * Sanitiza cor do apontador/traço contra whitelist estrita de 6 cores.
 * Se inválida e houver `seed` (ex: `peerId`), escolhe cor determinística pelo hash.
 */
export function sanitizeLaserColor(raw, seed = '') {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (LASER_COLORS.includes(clean)) {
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
  onSendLaser = null,
  onSendStroke = null,
  onSendClear = null,
  onBlockedNotice = null,
  nowFn = null,
  rafFn = null,
  cancelRafFn = null,
} = {}) {
  const getNow = typeof nowFn === 'function' ? nowFn : () => Date.now();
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

  let tool = 'none'; // 'none' | 'laser' | 'draw'
  let localTip = 'colecao';
  let localColor = 'amarelo';
  const policy = {
    laserMuted: false,
    drawBlocked: false,
  };

  const pings = [];
  const strokes = [];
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
  let destroyed = false;

  function applyPointerEventsInvariant() {
    if (!canvasEl || !canvasEl.style) return;
    canvasEl.style.pointerEvents = tool === 'none' ? 'none' : 'auto';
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
    if (pings.length === 0 && strokes.length === 0 && !activeLocalStroke) {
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
    if (pings.length === 0 && strokes.length === 0 && !activeLocalStroke) return;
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
  }

  function drawStroke(stroke, rect, c, now) {
    if (!ctx || !stroke || stroke.points.length === 0) return;
    const age = Math.max(0, now - stroke.updatedAt);
    let alpha = 1;
    if (age > STROKE_SOLID_MS) {
      alpha = Math.max(0, 1 - (age - STROKE_SOLID_MS) / (STROKE_TTL_MS - STROKE_SOLID_MS));
    }
    if (alpha <= 0.01) return;

    const hex = LASER_HEX[stroke.color] || LASER_HEX.amarelo;
    const mapped = stroke.points.map(pt => mapPoint(pt,rect,c));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'round';

    if (mapped.length === 1) {
      const p = mapped[0];
      const rx = Math.round(p.x);
      const ry = Math.round(p.y);
      ctx.fillStyle = '#1a1020';
      ctx.fillRect(rx - 4, ry - 4, 8, 8);
      ctx.fillStyle = hex;
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
      ctx.restore();
      return;
    }

    // Passada 1: contorno pixel escuro `#1a1020`
    ctx.beginPath();
    ctx.moveTo(Math.round(mapped[0].x), Math.round(mapped[0].y));
    for (let i = 1; i < mapped.length; i += 1) {
      ctx.lineTo(Math.round(mapped[i].x), Math.round(mapped[i].y));
    }
    ctx.strokeStyle = '#1a1020';
    ctx.lineWidth = 7;
    ctx.stroke();

    // Passada 2: traço vivo
    ctx.strokeStyle = hex;
    ctx.lineWidth = 3.5;
    ctx.stroke();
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
    const hex = LASER_HEX[ping.color] || LASER_HEX.amarelo;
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
    line(start,pt,4,0.12,hex);
    line(start,pt,1.3,0.55+0.12*pulse,hex);
    line(start,pt,0.6,0.25,'#ffffff');
    const trail=ping.trail;
    for(let i=0;i<trail.length;i++) {
      const opacity=1-(now-trail[i].time)/LASER_TRAIL_MS;
      if(opacity<=0)continue;
      const from=mapPoint(trail[i],rect,c);
      const to=i+1<trail.length?mapPoint(trail[i+1],rect,c):pt;
      line(from,to,2+opacity*6,.20*opacity,hex);
      line(from,to,1+opacity*2,.95*opacity,hex);
      line(from,to,.8,.85*opacity,'#fff');
    }
    ctx.globalAlpha=alpha;
    if(ctx.createRadialGradient) {
      const radius=17+5*pulse;
      const halo=ctx.createRadialGradient(px,py,0,px,py,radius);
      halo.addColorStop(0,'#ffffff');
      halo.addColorStop(.2,hex+'f0');
      halo.addColorStop(.46,hex+'82');
      halo.addColorStop(1,hex+'00');
      ctx.fillStyle=halo;
      ctx.fillRect(px-radius,py-radius,2*radius,2*radius);
    }
    // As pontas da coleção decoram o alvo sem cobrir seu centro.
    if (!drawLaserArt(ctx,px,py,ping.tip,hex)) {
      if (ping.tip === 'colecao') drawTip?.(ctx,px,py,ping.peerId);
      ctx.fillStyle=hex;
      ctx.fillRect(px-4,py-3,8,6);
      ctx.fillRect(px-3,py-4,6,8);
      ctx.fillStyle='#ffffff';
      ctx.fillRect(px-2,py-2,4,4);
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

  function renderFrame(now) {
    if (destroyed) return;
    pruneExpired(now);

    if (pings.length === 0 && strokes.length === 0 && !activeLocalStroke) {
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
      for (let i = 0; i < pings.length; i += 1) {
        drawLaserPing(pings[i], rect, c, now);
      }
      ctx.restore?.();
    }

    ensureLoop();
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

  function setTool(nextTool) {
    const clean = VALID_TOOLS.has(nextTool) ? nextTool : 'none';
    if(clean !== 'laser')endLocalLaser();
    if (clean === 'laser' && policy.laserMuted) {
      tool='none';
      applyPointerEventsInvariant();
      onBlockedNotice?.('Apontador laser silenciado na sala.');
      return tool;
    }
    if (clean === 'draw' && policy.drawBlocked) {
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
    return localColor;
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
        if (activeLocalStroke) {
          clearBatchTimer();
          pendingBatchPoints = [];
          activeLocalStroke = null;
        }
        strokes.length = 0;
        strokeById.clear();
        if (tool === 'draw') {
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
    onSendLaser?.({ type:'laser-ping', x:ping.x, y:ping.y, color:ping.color, author:ping.author,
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
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (policy.laserMuted) {
      onBlockedNotice?.('Apontador laser silenciado nesta sala.');
      return { ok: false, reason: 'muted' };
    }
    const norm=fromClient(clientX,clientY);
    if(!norm)return {ok:false,reason:'outside_video'};
    const now=getNow();
    const me=resolveLocalAuthor();
    if(!allowLaserRate(me.peerId,now))return {ok:false,reason:'rate_limited'};
    if(continuous)endLocalLaser();
    const ping={...norm,tip:localTip,color:localColor,author:me.name,peerId:me.peerId,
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
    if(!laser)return false;
    if(shouldIgnoreForTargetMismatch(laser))return endLocalLaser();
    const pt=fromClient(clientX,clientY);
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
    if (destroyed) return { ok: false, reason: 'destroyed' };
    if (policy.drawBlocked) {
      onBlockedNotice?.('Desenho tático bloqueado pelo anfitrião.');
      return { ok: false, reason: 'blocked' };
    }
    const norm = fromClient(clientX,clientY);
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
    if (destroyed || !activeLocalStroke) return false;
    if (policy.drawBlocked) {
      endLocalStroke();
      return false;
    }
    const norm = fromClient(clientX,clientY);
    if (!norm) return false;

    const pts = activeLocalStroke.points;
    if (pts.length >= MAX_POINTS_PER_STROKE) {
      endLocalStroke();
      return startLocalStroke(clientX,clientY).ok;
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
        author:sanitizeAuthorLabel(msg.author),peerId,updatedAt:now,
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

  function clearAll(broadcast = false) {
    resetLaser();
    clearBatchTimer();
    pendingBatchPoints = [];
    activeLocalStroke = null;
    pings.length = 0;
    strokes.length = 0;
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
      tool,
      color: localColor,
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
    clearAll(false);
    laserRateByPeer.clear();
    resetLaser();
    tool = 'none';
    applyPointerEventsInvariant();
  }

  return {
    setTool,
    setColor,
    setTip(tip) { if (validTip(tip)) localTip = tip; },
    setPolicy,
    triggerLocalLaser,
    extendLocalLaser,
    endLocalLaser,
    startLocalStroke,
    extendLocalStroke,
    endLocalStroke,
    handleRemoteLaser,
    handleRemoteStroke,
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
    else overlay.extendLocalStroke(e.clientX, e.clientY);
  }
  function finish(e) {
    if (!active || (e.pointerId != null && e.pointerId !== active.id)) return;
    if (e.type === 'pointerup') move(e);
    const {tool,id} = active;
    active = null;
    if (tool === 'laser') overlay.endLocalLaser();
    else overlay.endLocalStroke();
    if (surface.hasPointerCapture?.(id)) surface.releasePointerCapture(id);
  }
  function down(e) {
    if (active || e.button !== 0 || e.isPrimary === false) return;
    const tool = chooseTool(e);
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
