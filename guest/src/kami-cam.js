// Celular como Microfone / Webcam Reserva Sem Fio (KamiHub v1.5.0).
// Microfone com VU meter 16-bit, ganho 100%-250% e botão gigante Segure p/ Falar (PTT),
// mais Webcam PIP 16-bit P2P ultraleve (144x108 WebP ~7 FPS) sem afetar o vídeo principal.

export const CAM_STYLE_LIST = Object.freeze([
  Object.freeze(['normal', 'Normal']),
  Object.freeze(['pixel16', '16-bit']),
  Object.freeze(['gameboy', 'Game Boy']),
  Object.freeze(['virtualboy', 'Virtual Boy']),
  Object.freeze(['crt', 'TV Tubo']),
  Object.freeze(['cyber', 'Cyber Neon']),
  Object.freeze(['thermal', 'Térmica']),
  Object.freeze(['noir', 'Noir P&B']),
  Object.freeze(['sepia', 'Sépia 90s']),
  Object.freeze(['terror', 'VHS Terror']),
  Object.freeze(['matrix', 'Matrix']),
]);

export const CAM_STYLES = Object.freeze(CAM_STYLE_LIST.map(([id]) => id));
export const MAX_CAM_FRAME_CHARS = 7000;
export const CAM_WIDTH = 144;
export const CAM_HEIGHT = 108;

const CAM_FRAME_INTERVAL_MS = 142; // ~7 FPS
const CAM_BUFFERED_CAP = 16384;
const REMOTE_STALE_MS = 6500;
const BASE64_BODY_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const DMG_PALETTE = Object.freeze([
  [15, 56, 15],
  [48, 98, 48],
  [139, 172, 15],
  [155, 188, 15],
]);

const VIRTUALBOY_PALETTE = Object.freeze([
  [12, 0, 2],
  [78, 2, 10],
  [172, 8, 22],
  [255, 36, 48],
]);

const THERMAL_STOPS = Object.freeze([
  [12, 20, 140],   // azul
  [122, 20, 188],  // roxo
  [228, 30, 38],   // vermelho
  [252, 140, 18],  // laranja
  [255, 246, 148], // amarelo
]);

const BAYER_2X2 = Object.freeze([
  [0, 2],
  [3, 1],
]);

let terrorPhase = 0;

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
}

function exactKeys(obj, keys) {
  if (!isPlainObject(obj)) return false;
  const actual = Object.keys(obj);
  return actual.length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
}

export function clampMicGainPct(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 100;
  return Math.max(100, Math.min(250, n));
}

export function validKamiCamPacket(p) {
  if (!isPlainObject(p) || typeof p.op !== 'string') return false;
  if (p.op === 'off') return exactKeys(p, ['op']);
  if (p.op !== 'frame') return false;
  if (!exactKeys(p, ['op', 'data', 'style', 'mirror'])) return false;
  if (typeof p.data !== 'string' || p.data.length === 0 || p.data.length > MAX_CAM_FRAME_CHARS) {
    return false;
  }
  let prefixLen = 0;
  if (p.data.startsWith('data:image/webp;base64,')) prefixLen = 23;
  else if (p.data.startsWith('data:image/jpeg;base64,')) prefixLen = 23;
  else return false;
  const b64 = p.data.slice(prefixLen);
  if (!b64.length || b64.length % 4 !== 0 || !BASE64_BODY_RE.test(b64)) return false;
  if (typeof p.style !== 'string' || !CAM_STYLES.includes(p.style)) return false;
  return typeof p.mirror === 'boolean';
}

export function applyPixelFilter(rgba, width, height, style) {
  if (!rgba || !width || !height || style === 'normal') return rgba;

  if (style === 'pixel16') {
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i0 = (y * width + x) * 4;
        const r = Math.min(255, Math.round(rgba[i0] / 36) * 36);
        const g = Math.min(255, Math.round(rgba[i0 + 1] / 36) * 36);
        const b = Math.min(255, Math.round(rgba[i0 + 2] / 36) * 36);
        for (let dy = 0; dy < 2 && y + dy < height; dy++) {
          for (let dx = 0; dx < 2 && x + dx < width; dx++) {
            const idx = ((y + dy) * width + (x + dx)) * 4;
            rgba[idx] = r;
            rgba[idx + 1] = g;
            rgba[idx + 2] = b;
            rgba[idx + 3] = 255;
          }
        }
      }
    }
    return rgba;
  }

  if (style === 'gameboy' || style === 'virtualboy') {
    const pal = style === 'gameboy' ? DMG_PALETTE : VIRTUALBOY_PALETTE;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i0 = (y * width + x) * 4;
        const lum = 0.299 * rgba[i0] + 0.587 * rgba[i0 + 1] + 0.114 * rgba[i0 + 2];
        const bayer = (BAYER_2X2[(y >> 1) & 1][(x >> 1) & 1] - 1.5) * 18;
        const level = Math.max(0, Math.min(3, Math.floor(((lum + bayer) / 256) * 4)));
        const [r, g, b] = pal[level];
        for (let dy = 0; dy < 2 && y + dy < height; dy++) {
          for (let dx = 0; dx < 2 && x + dx < width; dx++) {
            const idx = ((y + dy) * width + (x + dx)) * 4;
            rgba[idx] = r;
            rgba[idx + 1] = g;
            rgba[idx + 2] = b;
            rgba[idx + 3] = 255;
          }
        }
      }
    }
    return rgba;
  }

  if (style === 'crt') {
    const rowCopy = new Uint8ClampedArray(width * 4);
    const halfW = width * 0.5 || 1;
    const halfH = height * 0.5 || 1;
    for (let y = 0; y < height; y++) {
      const rowOff = y * width * 4;
      rowCopy.set(rgba.subarray(rowOff, rowOff + width * 4));
      const scan = (y & 1) === 0 ? 0.68 : 1.07;
      const ny = (y + 0.5 - halfH) / halfH;
      const ny2 = ny * ny;
      for (let x = 0; x < width; x++) {
        const nx = (x + 0.5 - halfW) / halfW;
        const vig = Math.max(0.55, 1 - (nx * nx + ny2) * 0.22);
        const mul = scan * vig;
        const lx = x > 0 ? x - 1 : 0;
        const rx = x + 1 < width ? x + 1 : width - 1;
        const dst = rowOff + x * 4;
        rgba[dst] = Math.min(255, Math.round(rowCopy[lx * 4] * mul));
        rgba[dst + 1] = Math.min(255, Math.round(rowCopy[x * 4 + 1] * mul));
        rgba[dst + 2] = Math.min(255, Math.round(rowCopy[rx * 4 + 2] * mul));
        rgba[dst + 3] = 255;
      }
    }
    return rgba;
  }

  if (style === 'cyber') {
    for (let i = 0; i < rgba.length; i += 4) {
      const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) / 255;
      const t = Math.max(0, Math.min(1, (lum - 0.08) * 1.18));
      let r, g, b;
      if (t < 0.5) {
        const k = t * 2;
        r = 18 + (230 - 18) * k;
        g = 8 + (36 - 8) * k;
        b = 46 + (135 - 46) * k;
      } else {
        const k = (t - 0.5) * 2;
        r = 230 + (66 - 230) * k;
        g = 36 + (245 - 36) * k;
        b = 135 + (255 - 135) * k;
      }
      rgba[i] = Math.round(r);
      rgba[i + 1] = Math.round(g);
      rgba[i + 2] = Math.round(b);
      rgba[i + 3] = 255;
    }
    return rgba;
  }

  if (style === 'thermal') {
    const segs = THERMAL_STOPS.length - 1;
    for (let i = 0; i < rgba.length; i += 4) {
      const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) / 255;
      const scaled = Math.max(0, Math.min(segs - 0.0001, lum * segs));
      const idx = Math.floor(scaled);
      const frac = scaled - idx;
      const a = THERMAL_STOPS[idx];
      const b = THERMAL_STOPS[idx + 1];
      rgba[i] = Math.round(a[0] + (b[0] - a[0]) * frac);
      rgba[i + 1] = Math.round(a[1] + (b[1] - a[1]) * frac);
      rgba[i + 2] = Math.round(a[2] + (b[2] - a[2]) * frac);
      rgba[i + 3] = 255;
    }
    return rgba;
  }

  if (style === 'noir') {
    const halfW = width * 0.5 || 1;
    const halfH = height * 0.5 || 1;
    for (let y = 0; y < height; y++) {
      const ny = (y + 0.5 - halfH) / halfH;
      const ny2 = ny * ny;
      for (let x = 0; x < width; x++) {
        const nx = (x + 0.5 - halfW) / halfW;
        const vig = Math.max(0.28, 1 - (nx * nx + ny2) * 0.44);
        const i = (y * width + x) * 4;
        const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        const high = Math.max(0, Math.min(255, (lum - 128) * 1.52 + 128));
        const v = Math.round(high * vig);
        rgba[i] = v;
        rgba[i + 1] = v;
        rgba[i + 2] = v;
        rgba[i + 3] = 255;
      }
    }
    return rgba;
  }

  if (style === 'sepia') {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const r = rgba[i];
        const g = rgba[i + 1];
        const b = rgba[i + 2];
        const grain = ((((x * 37 + y * 17) & 15) - 7.5) * 0.9);
        rgba[i] = Math.max(0, Math.min(255, Math.round(0.393 * r + 0.769 * g + 0.189 * b + 8 + grain)));
        rgba[i + 1] = Math.max(0, Math.min(255, Math.round(0.349 * r + 0.686 * g + 0.168 * b + 2 + grain * 0.8)));
        rgba[i + 2] = Math.max(0, Math.min(255, Math.round(0.272 * r + 0.534 * g + 0.131 * b - 6 + grain * 0.6)));
        rgba[i + 3] = 255;
      }
    }
    return rgba;
  }

  if (style === 'terror') {
    terrorPhase = (terrorPhase + 3) % Math.max(1, height);
    const bandH = Math.max(2, Math.floor(height / 14));
    const rowCopy = new Uint8ClampedArray(width * 4);
    for (let y = 0; y < height; y++) {
      const rowOff = y * width * 4;
      rowCopy.set(rgba.subarray(rowOff, rowOff + width * 4));
      const inBand = ((y - terrorPhase + height) % height) < bandH;
      const shift = inBand ? ((y & 1) ? 3 : -2) : 0;
      const scan = (y & 1) === 0 ? 0.84 : 1.0;
      for (let x = 0; x < width; x++) {
        const sx = (x + shift + width) % width;
        const src = sx * 4;
        const dst = rowOff + x * 4;
        const lum = (0.299 * rowCopy[src] + 0.587 * rowCopy[src + 1] + 0.114 * rowCopy[src + 2]) / 255;
        let t = Math.max(0, Math.min(1, lum * 1.12));
        let r, g, b;
        if (t < 0.55) {
          const k = t / 0.55;
          r = 14 + (132 - 14) * k;
          g = 5 + (14 - 5) * k;
          b = 11 + (30 - 11) * k;
        } else {
          const k = (t - 0.55) / 0.45;
          r = 132 + (255 - 132) * k;
          g = 14 + (98 - 14) * k;
          b = 30 + (112 - 30) * k;
        }
        if (inBand) {
          const hash = (((x * 73 + y * 29 + terrorPhase * 13) & 31) - 12) * 3.2;
          r += hash + 28;
          g += hash * 0.45;
          b += hash * 0.5;
        }
        rgba[dst] = Math.max(0, Math.min(255, Math.round(r * scan)));
        rgba[dst + 1] = Math.max(0, Math.min(255, Math.round(g * scan)));
        rgba[dst + 2] = Math.max(0, Math.min(255, Math.round(b * scan)));
        rgba[dst + 3] = 255;
      }
    }
    return rgba;
  }

  if (style === 'matrix') {
    for (let y = 0; y < height; y++) {
      const colScan = (y % 3 === 0) ? 0.86 : 1.04;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        const bayer = (BAYER_2X2[y & 1][x & 1] - 1.5) * 16;
        const q = Math.max(0, Math.min(5, Math.floor(((lum + bayer) / 256) * 6))) / 5;
        const k = Math.min(1, q * colScan);
        rgba[i] = Math.round(3 + (24 - 3) * k);
        rgba[i + 1] = Math.round(16 + (255 - 16) * k);
        rgba[i + 2] = Math.round(6 + (98 - 6) * k);
        rgba[i + 3] = 255;
      }
    }
    return rgba;
  }

  return rgba;
}

export function hasChannelHeadroom(client, maxBuffered = CAM_BUFFERED_CAP) {
  const readyPeerIds = [];
  let openPeers = 0;
  const peers = client?.peers?.values?.();
  if (!peers) return { openPeers: 0, readyPeerIds };
  for (const p of peers) {
    if (!p || p.closed || p.interrupted || p.controlDc?.readyState !== 'open') continue;
    openPeers++;
    if ((p.controlDc.bufferedAmount || 0) < maxBuffered) {
      readyPeerIds.push(p.id);
    }
  }
  return { openPeers, readyPeerIds };
}

function el(parent, tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  if (tag === 'button') node.type = 'button';
  if (parent) parent.append(node);
  return node;
}

function cleanName(raw) {
  const s = String(raw || '')
    .replace(/[\u0000-\u001f\u007f-\u009f<>\p{Cs}\u202a-\u202e\u2066-\u2069]/gu, '')
    .trim();
  return [...s].slice(0, 22).join('') || 'Amigo';
}

export function mountKamiCam(ctx) {
  const signal = ctx.signal;

  let camStream = null;
  let camVideo = null;
  let camTimer = null;
  let facingMode = 'user';
  let mirror = true;
  let style = 'pixel16';
  let showSelfPip = false;
  let micGainPct = 100;
  let pttHolding = false;
  let pttOpenedMic = false;
  let vuRaf = 0;
  let vuPeak = 0;
  let vuFallbackCtx = null;
  let vuFallbackSrc = null;
  let vuFallbackAnalyser = null;
  let vuFallbackStream = null;
  let vuBuf = new Float32Array(256);

  // Cadeia opcional de ganho extra do microfone (>100% até 250%)
  let boostCtx = null;
  let boostSource = null;
  let boostGain = null;
  let boostLimiter = null;
  let boostDest = null;
  let boostSourceTrack = null;

  // Quadros recebidos de outros participantes
  const remoteCams = new Map(); // peerId -> { data, style, mirror, lastAt, card, img, nameEl }
  const hiddenPeers = new Set();
  let selfPipCard = null;
  let selfPipCanvas = null;

  // Botão na toolbar de atividades da sala
  const openBtn = el(ctx.toolbar, 'button', 'kc-toolbar-btn', '🎙️ Mic / Cam Sem Fio');
  openBtn.id = 'kami-cam-open';
  openBtn.title = 'Usar celular como microfone ou webcam reserva 16-bit';

  // Dialog principal
  const dialog = el(document.body, 'dialog', 'kc-dialog');
  dialog.id = 'kami-cam-dialog';
  dialog.setAttribute('aria-labelledby', 'kc-title');

  const header = el(dialog, 'header', 'kc-header');
  const titleEl = el(header, 'strong', 'kc-title', '🎙️ Mic & Cam Sem Fio');
  titleEl.id = 'kc-title';
  const closeBtn = el(header, 'button', 'kc-btn kc-btn-close', '×');
  closeBtn.setAttribute('aria-label', 'Fechar Mic e Cam Sem Fio');

  const body = el(dialog, 'div', 'kc-body');

  // ---------- Seção 1: Microfone Sem Fio ----------
  const micSec = el(body, 'section', 'kc-card');
  const micHead = el(micSec, 'div', 'kc-card-head');
  el(micHead, 'h3', 'kc-card-title', '🎙️ Microfone Sem Fio');
  const micBadge = el(micHead, 'span', 'kc-status-pill is-muted', 'Mudo');

  const vuWrap = el(micSec, 'div', 'kc-vu-wrap');
  const vuCanvas = el(vuWrap, 'canvas', 'kc-vu-canvas');
  vuCanvas.width = 280;
  vuCanvas.height = 32;
  vuCanvas.setAttribute('aria-label', 'Medidor de volume do microfone');

  const gainRow = el(micSec, 'label', 'kc-gain-row');
  el(gainRow, 'span', 'kc-gain-label', 'Ganho de Mic');
  const gainSlider = el(gainRow, 'input', 'kc-slider');
  gainSlider.type = 'range';
  gainSlider.min = '100';
  gainSlider.max = '250';
  gainSlider.step = '5';
  gainSlider.value = '100';
  const gainVal = el(gainRow, 'strong', 'kc-gain-val', '100%');

  const micActions = el(micSec, 'div', 'kc-mic-actions');
  const micToggleBtn = el(micActions, 'button', 'kc-btn kc-btn-cyan', '🎙️ Ligar Mic Contínuo');
  micToggleBtn.id = 'kc-mic-toggle';

  const pttBtn = el(micSec, 'button', 'kc-ptt-btn', '🎙️ SEGURE PARA FALAR (PTT)');
  pttBtn.id = 'kc-ptt-btn';

  // ---------- Seção 2: Webcam Reserva Sem Fio ----------
  const camSec = el(body, 'section', 'kc-card');
  const camHead = el(camSec, 'div', 'kc-card-head');
  el(camHead, 'h3', 'kc-card-title', '📷 Webcam Reserva 16-Bit');
  const camStats = el(camHead, 'span', 'kc-status-pill', 'Desligada');

  const previewStage = el(camSec, 'div', 'kc-preview-stage');
  const previewCanvas = el(previewStage, 'canvas', 'kc-preview-canvas');
  previewCanvas.width = CAM_WIDTH;
  previewCanvas.height = CAM_HEIGHT;
  const previewPlaceholder = el(previewStage, 'div', 'kc-preview-off', 'Prévia 16-bit (144×108 P2P)');

  const camPrimaryRow = el(camSec, 'div', 'kc-cam-row');
  const camToggleBtn = el(camPrimaryRow, 'button', 'kc-btn kc-btn-gold', '📷 Ligar Câmera');
  camToggleBtn.id = 'kc-cam-toggle';
  const flipBtn = el(camPrimaryRow, 'button', 'kc-btn kc-btn-secondary', '🔄 Frontal');
  const mirrorBtn = el(camPrimaryRow, 'button', 'kc-btn kc-btn-secondary', '🪞 Espelhar');
  mirrorBtn.setAttribute('aria-pressed', 'true');

  const styleRow = el(camSec, 'div', 'kc-style-row kc-style-grid');
  styleRow.setAttribute('role', 'group');
  styleRow.setAttribute('aria-label', 'Estilo visual da webcam');
  styleRow.style.gridTemplateColumns = 'repeat(auto-fill, minmax(92px, 1fr))';
  const styleButtons = new Map();
  for (const [id, label] of CAM_STYLE_LIST) {
    const b = el(styleRow, 'button', 'kc-style-btn', label);
    b.dataset.style = id;
    b.setAttribute('aria-pressed', String(id === style));
    b.onclick = () => {
      style = id;
      for (const [k, btn] of styleButtons) btn.setAttribute('aria-pressed', String(k === style));
    };
    styleButtons.set(id, b);
  }

  const selfPipLabel = el(camSec, 'label', 'kc-check-row');
  const selfPipCheck = el(selfPipLabel, 'input');
  selfPipCheck.type = 'checkbox';
  selfPipCheck.checked = false;
  el(selfPipLabel, 'span', '', 'Mostrar minha prévia flutuante no palco (Auto-PIP)');

  const unhideBtn = el(camSec, 'button', 'kc-btn kc-btn-secondary kc-unhide-btn', '👁️ Mostrar câmeras ocultas');
  unhideBtn.hidden = true;

  const footerNote = el(dialog, 'footer', 'kc-footer', 'PIP 16-bit usa ~2–5 KB/quadro e cede prioridade total ao jogo e ao vídeo principal.');

  // ---------- Camada PIP Flutuante e Arrastável sobre ctx.stage ----------
  const stageHost = ctx.stage || document.body;
  const pipDock = el(stageHost, 'div', 'kc-pip-dock');
  pipDock.id = 'kami-cam-dock';
  pipDock.hidden = true;
  pipDock.setAttribute('aria-label', 'Webcams 16-bit da sala');

  // Arraste suave do dock PIP dentro dos limites de ctx.stage
  let dragState = null;
  pipDock.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.kc-pip-hide')) return;
    const stageRect = stageHost.getBoundingClientRect();
    const dockRect = pipDock.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      offsetX: e.clientX - dockRect.left,
      offsetY: e.clientY - dockRect.top,
      stageRect,
      dockW: dockRect.width,
      dockH: dockRect.height,
    };
    pipDock.classList.add('is-dragging');
    try {
      pipDock.setPointerCapture(e.pointerId);
    } catch { /* fallback sem pointer capture */ }
  });
  pipDock.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const maxLeft = Math.max(8, dragState.stageRect.width - dragState.dockW - 8);
    const maxTop = Math.max(8, dragState.stageRect.height - dragState.dockH - 8);
    const left = Math.max(8, Math.min(maxLeft, e.clientX - dragState.stageRect.left - dragState.offsetX));
    const top = Math.max(8, Math.min(maxTop, e.clientY - dragState.stageRect.top - dragState.offsetY));
    pipDock.style.left = Math.round(left) + 'px';
    pipDock.style.top = Math.round(top) + 'px';
    pipDock.style.right = 'auto';
    pipDock.style.bottom = 'auto';
  });
  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    dragState = null;
    pipDock.classList.remove('is-dragging');
  };
  pipDock.addEventListener('pointerup', endDrag);
  pipDock.addEventListener('pointercancel', endDrag);

  // Canvas offscreen para encode 144x108
  const workCanvas = document.createElement('canvas');
  workCanvas.width = CAM_WIDTH;
  workCanvas.height = CAM_HEIGHT;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  const previewCtx = previewCanvas.getContext('2d');

  // ---------- Integração com Microfone (Desktop + Web/Android Guest) ----------

  function isMicLive() {
    const client = ctx.getClient?.();
    if (!client) return false;
    if (client.voiceState) {
      return Boolean(client.voiceState.micEnabled && !client.voiceState.deafened && !client.micMuted);
    }
    return Boolean(client.localVoiceStream && !client.micMuted);
  }

  async function setMicState(wantOn) {
    const client = ctx.getClient?.();
    if (!client) return false;
    try {
      if (client.voiceState && typeof client.setVoiceState === 'function') {
        client.setVoiceState({ ...client.voiceState, micEnabled: wantOn });
        return true;
      }
      if (wantOn) {
        if (client.localVoiceStream && typeof client.setMicMuted === 'function') {
          client.setMicMuted(false);
        } else if (typeof client.enableMic === 'function') {
          await client.enableMic();
        } else if (typeof ctx.toggleMic === 'function' && !isMicLive()) {
          await ctx.toggleMic();
        }
      } else {
        if (client.localVoiceStream && typeof client.setMicMuted === 'function') {
          client.setMicMuted(true);
        } else if (typeof client.stopMic === 'function') {
          client.stopMic();
        } else if (typeof ctx.toggleMic === 'function' && isMicLive()) {
          await ctx.toggleMic();
        }
      }
      return true;
    } catch {
      ctx.notify?.('Não consegui acessar o microfone. Verifique a permissão.');
      return false;
    }
  }

  async function handleContinuousMicToggle() {
    const client = ctx.getClient?.();
    if (!client) return;
    try {
      if (typeof ctx.toggleMic === 'function') {
        await ctx.toggleMic();
      } else if (typeof client.toggleMic === 'function') {
        await client.toggleMic();
      } else if (client.voiceState && typeof client.setVoiceState === 'function') {
        client.setVoiceState({ ...client.voiceState, micEnabled: !client.voiceState.micEnabled });
      }
    } catch {
      ctx.notify?.('Microfone indisponível. Verifique a permissão.');
    }
    updateMicUi();
    applyMicGain(micGainPct);
  }

  function teardownMicBoost(restoreRaw = true) {
    const client = ctx.getClient?.();
    const rawTrack = boostSourceTrack;
    try { boostSource?.disconnect(); } catch {}
    try { boostGain?.disconnect(); } catch {}
    try { boostLimiter?.disconnect(); } catch {}
    if (boostCtx && boostCtx.state !== 'closed') {
      boostCtx.close().catch(() => {});
    }
    boostCtx = null;
    boostSource = null;
    boostGain = null;
    boostLimiter = null;
    boostDest = null;
    boostSourceTrack = null;

    if (restoreRaw && client?.peers && rawTrack && rawTrack.readyState !== 'ended') {
      for (const peer of client.peers.values()) {
        if (peer?.voiceSender && !peer.closed) {
          peer.voiceSender.replaceTrack(rawTrack).catch(() => {});
        }
      }
    }
  }

  function applyMicGain(pct) {
    micGainPct = clampMicGainPct(pct);
    gainVal.textContent = micGainPct + '%';
    const client = ctx.getClient?.();
    if (!client) return;

    if (typeof client.setMicGain === 'function') {
      try { client.setMicGain(micGainPct); } catch {}
      return;
    }

    const rawTrack = client.localVoiceStream?.getAudioTracks?.().find((t) => t.readyState !== 'ended') || null;
    if (!rawTrack || micGainPct <= 100) {
      if (boostCtx) teardownMicBoost(true);
      return;
    }

    if (boostGain && boostSourceTrack === rawTrack) {
      boostGain.gain.value = micGainPct / 100;
      return;
    }

    teardownMicBoost(false);
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ac = new AC();
      const src = ac.createMediaStreamSource(new MediaStream([rawTrack]));
      const gain = ac.createGain();
      gain.gain.value = micGainPct / 100;
      const limiter = ac.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 4;
      limiter.ratio.value = 18;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;
      const dest = ac.createMediaStreamDestination();
      src.connect(gain);
      gain.connect(limiter);
      limiter.connect(dest);

      boostCtx = ac;
      boostSource = src;
      boostGain = gain;
      boostLimiter = limiter;
      boostDest = dest;
      boostSourceTrack = rawTrack;

      const boostedTrack = dest.stream.getAudioTracks()[0];
      if (boostedTrack && client.peers) {
        for (const peer of client.peers.values()) {
          if (peer?.voiceSender && !peer.closed && !client.micMuted) {
            peer.voiceSender.replaceTrack(boostedTrack).catch(() => {});
          }
        }
      }
    } catch {
      teardownMicBoost(false);
    }
  }

  function updateMicUi() {
    const live = isMicLive();
    if (pttHolding && live) {
      micBadge.textContent = 'Falando (PTT)';
      micBadge.className = 'kc-status-pill is-ptt';
    } else if (live) {
      micBadge.textContent = 'No ar · sem eco';
      micBadge.className = 'kc-status-pill is-live';
    } else {
      micBadge.textContent = 'Mudo';
      micBadge.className = 'kc-status-pill is-muted';
    }
    micToggleBtn.textContent = live ? '🔇 Mutar Mic' : '🎙️ Ligar Mic Contínuo';
    micToggleBtn.setAttribute('aria-pressed', String(live));
  }

  function teardownVuFallback() {
    try { vuFallbackSrc?.disconnect(); } catch {}
    try { vuFallbackAnalyser?.disconnect(); } catch {}
    if (vuFallbackCtx && vuFallbackCtx.state !== 'closed') {
      vuFallbackCtx.close().catch(() => {});
    }
    vuFallbackCtx = null;
    vuFallbackSrc = null;
    vuFallbackAnalyser = null;
    vuFallbackStream = null;
  }

  function sampleLocalMicRms() {
    const client = ctx.getClient?.();
    if (!client || !isMicLive()) return 0;

    let analyser = client._micAnalyser || null;
    if (!analyser && client.localVoiceStream) {
      if (vuFallbackStream !== client.localVoiceStream) {
        teardownVuFallback();
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          try {
            vuFallbackCtx = new AC();
            vuFallbackSrc = vuFallbackCtx.createMediaStreamSource(client.localVoiceStream);
            vuFallbackAnalyser = vuFallbackCtx.createAnalyser();
            vuFallbackAnalyser.fftSize = 256;
            vuFallbackSrc.connect(vuFallbackAnalyser);
            vuFallbackStream = client.localVoiceStream;
          } catch {
            teardownVuFallback();
          }
        }
      }
      analyser = vuFallbackAnalyser;
    }

    if (analyser && typeof analyser.getFloatTimeDomainData === 'function') {
      if (vuBuf.length !== analyser.fftSize) vuBuf = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(vuBuf);
      let sum = 0;
      for (let i = 0; i < vuBuf.length; i++) sum += vuBuf[i] * vuBuf[i];
      const rms = Math.sqrt(sum / vuBuf.length);
      return Math.min(1, rms * 3.8 * (micGainPct / 100));
    }

    if (typeof client.getMicLevelDb === 'function') {
      const db = client.getMicLevelDb();
      if (Number.isFinite(db) && db > -60) {
        return Math.min(1, Math.max(0, (db + 60) / 52) * (micGainPct / 100));
      }
    }
    return 0;
  }

  function drawVuFrame() {
    vuRaf = 0;
    if (!dialog.open || signal?.aborted) {
      teardownVuFallback();
      return;
    }
    updateMicUi();
    const g = vuCanvas.getContext('2d');
    if (g) {
      const level = sampleLocalMicRms();
      vuPeak = Math.max(level, vuPeak * 0.94);

      const w = vuCanvas.width;
      const h = vuCanvas.height;
      g.fillStyle = '#090e1f';
      g.fillRect(0, 0, w, h);

      const segments = 20;
      const gap = 3;
      const segW = Math.floor((w - gap * (segments + 1)) / segments);
      const lit = Math.round(level * segments);
      const peakSeg = Math.min(segments - 1, Math.floor(vuPeak * segments));

      for (let i = 0; i < segments; i++) {
        const x = gap + i * (segW + gap);
        const on = i < lit;
        const color = i < 12 ? '#4ade80' : i < 17 ? '#f5c84c' : '#f87171';
        g.fillStyle = on ? color : '#1a2342';
        g.fillRect(x, 4, segW, h - 8);
        if (on) {
          g.fillStyle = 'rgba(255,255,255,0.28)';
          g.fillRect(x, 4, segW, 3);
        }
      }

      if (vuPeak > 0.04) {
        const px = gap + peakSeg * (segW + gap);
        g.fillStyle = '#f7f9ff';
        g.fillRect(px, 2, segW, h - 4);
      }
    }
    vuRaf = requestAnimationFrame(drawVuFrame);
  }

  function startVuLoop() {
    if (!vuRaf && dialog.open && !signal?.aborted) {
      vuRaf = requestAnimationFrame(drawVuFrame);
    }
  }

  // Eventos do Mic e PTT
  gainSlider.addEventListener('input', () => applyMicGain(gainSlider.value));
  micToggleBtn.onclick = handleContinuousMicToggle;

  async function beginPtt(e) {
    if (pttHolding) return;
    e.preventDefault();
    pttHolding = true;
    pttBtn.classList.add('is-active');
    pttBtn.textContent = '🔴 NO AR — SOLTE PARA MUTAR';
    try { pttBtn.setPointerCapture(e.pointerId); } catch {}
    const wasLive = isMicLive();
    pttOpenedMic = !wasLive;
    if (!wasLive) {
      await setMicState(true);
      applyMicGain(micGainPct);
    }
    updateMicUi();
  }

  function endPtt() {
    if (!pttHolding) return;
    pttHolding = false;
    pttBtn.classList.remove('is-active');
    pttBtn.textContent = '🎙️ SEGURE PARA FALAR (PTT)';
    if (pttOpenedMic) {
      pttOpenedMic = false;
      setMicState(false);
    }
    updateMicUi();
  }

  pttBtn.addEventListener('pointerdown', beginPtt);
  pttBtn.addEventListener('pointerup', endPtt);
  pttBtn.addEventListener('pointercancel', endPtt);
  pttBtn.addEventListener('lostpointercapture', endPtt);

  // ---------- Webcam Reserva 16-bit P2P ----------

  function syncPipDockVisibility() {
    const hasCards = pipDock.children.length > 0;
    pipDock.hidden = !hasCards;
    if (hiddenPeers.size > 0) {
      unhideBtn.hidden = false;
      unhideBtn.textContent = `👁️ Mostrar câmeras ocultas (${hiddenPeers.size})`;
    } else {
      unhideBtn.hidden = true;
    }
  }

  function ensureSelfPip() {
    if (!showSelfPip || !camStream) {
      if (selfPipCard) {
        selfPipCard.remove();
        selfPipCard = null;
        selfPipCanvas = null;
      }
      syncPipDockVisibility();
      return;
    }
    if (!selfPipCard) {
      selfPipCard = el(pipDock, 'div', 'kc-pip-card is-self');
      selfPipCanvas = el(selfPipCard, 'canvas', 'kc-pip-img');
      selfPipCanvas.width = CAM_WIDTH;
      selfPipCanvas.height = CAM_HEIGHT;
      const bar = el(selfPipCard, 'div', 'kc-pip-bar');
      el(bar, 'span', 'kc-pip-name', 'Você');
      const hideBtn = el(bar, 'button', 'kc-pip-hide', '×');
      hideBtn.setAttribute('aria-label', 'Ocultar minha prévia');
      hideBtn.onclick = () => {
        showSelfPip = false;
        selfPipCheck.checked = false;
        ensureSelfPip();
      };
    }
    syncPipDockVisibility();
  }

  function encodeCamFrame() {
    const tryMime = (mime, q) => {
      try {
        const uri = workCanvas.toDataURL(mime, q);
        if (!uri.startsWith(`data:${mime};base64,`)) return '';
        return uri;
      } catch {
        return '';
      }
    };
    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const q of [0.52, 0.42, 0.32, 0.24]) {
        const data = tryMime(mime, q);
        if (data && data.length <= MAX_CAM_FRAME_CHARS) return data;
      }
    }
    return '';
  }

  function captureAndSendFrame() {
    if (!camStream || !camVideo || camVideo.readyState < 2 || !workCtx) return;
    const vw = camVideo.videoWidth;
    const vh = camVideo.videoHeight;
    if (!vw || !vh) return;

    // Cover crop 4:3 para preencher 144x108 sem distorção
    const srcRatio = vw / vh;
    const dstRatio = CAM_WIDTH / CAM_HEIGHT;
    let sx = 0, sy = 0, sw = vw, sh = vh;
    if (srcRatio > dstRatio) {
      sw = vh * dstRatio;
      sx = (vw - sw) / 2;
    } else {
      sh = vw / dstRatio;
      sy = (vh - sh) / 2;
    }

    workCtx.save();
    if (mirror) {
      workCtx.translate(CAM_WIDTH, 0);
      workCtx.scale(-1, 1);
    }
    workCtx.drawImage(camVideo, sx, sy, sw, sh, 0, 0, CAM_WIDTH, CAM_HEIGHT);
    workCtx.restore();

    if (style !== 'normal') {
      const frame = workCtx.getImageData(0, 0, CAM_WIDTH, CAM_HEIGHT);
      applyPixelFilter(frame.data, CAM_WIDTH, CAM_HEIGHT, style);
      workCtx.putImageData(frame, 0, 0);
    }

    // Atualiza prévia no modal e Auto-PIP
    if (dialog.open && previewCtx) {
      previewCtx.clearRect(0, 0, CAM_WIDTH, CAM_HEIGHT);
      previewCtx.drawImage(workCanvas, 0, 0);
    }
    if (selfPipCanvas) {
      const sg = selfPipCanvas.getContext('2d');
      sg?.drawImage(workCanvas, 0, 0);
      selfPipCanvas.classList.toggle('is-pixelated', style !== 'normal');
    }

    // Backpressure estrito: nunca compete com HID ou stream principal
    const client = ctx.getClient?.();
    const { openPeers, readyPeerIds } = hasChannelHeadroom(client, CAM_BUFFERED_CAP);
    if (openPeers === 0) {
      camStats.textContent = 'Prévia local · sem amigos';
      return;
    }
    if (readyPeerIds.length === 0) {
      camStats.textContent = 'Pausado · rede ocupada';
      return;
    }

    const data = encodeCamFrame();
    if (!data) return;
    const packet = { op: 'frame', data, style, mirror };
    if (!validKamiCamPacket(packet)) return;

    if (readyPeerIds.length === openPeers) {
      ctx.send(packet);
    } else {
      for (const peerId of readyPeerIds) ctx.send(packet, peerId);
    }

    const kb = (data.length / 1024).toFixed(1);
    camStats.textContent = `~7 FPS · ${kb} KB`;
  }

  function stopCamera(sendOff = true) {
    if (camTimer) {
      clearInterval(camTimer);
      camTimer = null;
    }
    const wasActive = Boolean(camStream);
    if (camStream) {
      for (const track of camStream.getTracks()) {
        try { track.stop(); } catch {}
      }
      camStream = null;
    }
    if (camVideo) {
      camVideo.srcObject = null;
      camVideo = null;
    }
    if (wasActive && sendOff) {
      ctx.send({ op: 'off' });
    }
    camToggleBtn.textContent = '📷 Ligar Câmera';
    camToggleBtn.classList.remove('is-live');
    camStats.textContent = 'Desligada';
    camStats.className = 'kc-status-pill';
    previewPlaceholder.hidden = false;
    previewCtx?.clearRect(0, 0, CAM_WIDTH, CAM_HEIGHT);
    ensureSelfPip();
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      ctx.notify?.('Este navegador não oferece suporte à câmera.');
      return;
    }
    stopCamera(false);
    camToggleBtn.disabled = true;
    camStats.textContent = 'Ligando...';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 160 },
          height: { ideal: 120 },
          frameRate: { ideal: 10 },
          facingMode: { ideal: facingMode },
        },
        audio: false,
      });
      if (signal?.aborted) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      video.srcObject = stream;
      await video.play().catch(() => {});

      camStream = stream;
      camVideo = video;
      camToggleBtn.textContent = '⏹️ Desligar Câmera';
      camToggleBtn.classList.add('is-live');
      camStats.textContent = 'No ar · ~7 FPS';
      camStats.className = 'kc-status-pill is-live';
      previewPlaceholder.hidden = true;

      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (camStream === stream) stopCamera(true);
        }, { once: true });
      }

      ensureSelfPip();
      captureAndSendFrame();
      camTimer = setInterval(captureAndSendFrame, CAM_FRAME_INTERVAL_MS);
    } catch {
      camStats.textContent = 'Sem permissão';
      camStats.className = 'kc-status-pill is-muted';
      ctx.notify?.('Câmera indisponível. Confira a permissão do aparelho.');
    } finally {
      camToggleBtn.disabled = false;
    }
  }

  camToggleBtn.onclick = () => {
    if (camStream) stopCamera(true);
    else startCamera();
  };

  flipBtn.onclick = () => {
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    mirror = facingMode === 'user';
    flipBtn.textContent = facingMode === 'user' ? '🔄 Frontal' : '🔄 Traseira';
    mirrorBtn.setAttribute('aria-pressed', String(mirror));
    if (camStream) startCamera();
  };

  mirrorBtn.onclick = () => {
    mirror = !mirror;
    mirrorBtn.setAttribute('aria-pressed', String(mirror));
  };

  selfPipCheck.onchange = () => {
    showSelfPip = selfPipCheck.checked;
    ensureSelfPip();
  };

  unhideBtn.onclick = () => {
    hiddenPeers.clear();
    for (const [peerId, entry] of remoteCams) {
      if (!entry.card.isConnected) pipDock.append(entry.card);
    }
    syncPipDockVisibility();
  };

  // ---------- Recepção de quadros remotos + Watchdog ----------

  function removeRemoteCam(peerId) {
    const entry = remoteCams.get(peerId);
    if (!entry) return;
    entry.card.remove();
    remoteCams.delete(peerId);
    syncPipDockVisibility();
  }

  function updateRemoteNameplates() {
    const members = ctx.getParticipants?.() || [];
    const byId = new Map(members.map((m) => [m.id, m]));
    for (const [peerId, entry] of remoteCams) {
      const m = byId.get(peerId);
      if (m) {
        entry.nameEl.textContent = cleanName(m.name);
        entry.card.classList.toggle('is-speaking', Boolean(m.speaking));
      }
    }
  }

  const staleTimer = setInterval(() => {
    if (signal?.aborted) return;
    const now = performance.now();
    const client = ctx.getClient?.();
    for (const [peerId, entry] of [...remoteCams]) {
      const peer = client?.peers?.get?.(peerId);
      if (!peer || peer.closed || now - entry.lastAt > REMOTE_STALE_MS) {
        removeRemoteCam(peerId);
      }
    }
  }, 2000);

  function receive(peer, payload) {
    if (signal?.aborted || !peer?.id || !validKamiCamPacket(payload)) return false;
    if (payload.op === 'off') {
      removeRemoteCam(peer.id);
      return true;
    }

    let entry = remoteCams.get(peer.id);
    if (!entry) {
      const card = document.createElement('div');
      card.className = 'kc-pip-card';
      card.dataset.peerId = peer.id;

      const img = el(card, 'img', 'kc-pip-img');
      img.alt = 'Webcam 16-bit';
      img.draggable = false;

      const bar = el(card, 'div', 'kc-pip-bar');
      const found = ctx.getParticipants?.().find((p) => p.id === peer.id);
      const nameEl = el(bar, 'span', 'kc-pip-name', cleanName(found?.name || peer.name));
      const hideBtn = el(bar, 'button', 'kc-pip-hide', '×');
      hideBtn.setAttribute('aria-label', 'Ocultar câmera deste amigo');
      hideBtn.onclick = () => {
        hiddenPeers.add(peer.id);
        card.remove();
        syncPipDockVisibility();
      };

      entry = { card, img, nameEl, lastAt: performance.now() };
      remoteCams.set(peer.id, entry);
      if (!hiddenPeers.has(peer.id)) {
        pipDock.append(card);
      }
    }

    entry.lastAt = performance.now();
    entry.img.src = payload.data;
    entry.img.classList.toggle('is-pixelated', payload.style !== 'normal');
    if (!hiddenPeers.has(peer.id) && !entry.card.isConnected) {
      pipDock.append(entry.card);
    }
    syncPipDockVisibility();
    return true;
  }

  // ---------- Eventos do modal e ciclo de vida ----------

  closeBtn.onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    endPtt();
    if (vuRaf) {
      cancelAnimationFrame(vuRaf);
      vuRaf = 0;
    }
    teardownVuFallback();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());

  function onVisibilityChange() {
    if (document.hidden && camStream) {
      stopCamera(true);
      ctx.notify?.('Câmera pausada em segundo plano.');
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange, { signal });
  window.addEventListener('blur', endPtt, { signal });

  function open() {
    if (signal?.aborted) return;
    if (ctx.isInputCaptured?.()) {
      ctx.notify?.('Solte o controle remoto para abrir Mic e Cam.');
      return;
    }
    ctx.closeToolbar?.();
    updateMicUi();
    syncPipDockVisibility();
    if (!dialog.open) dialog.showModal();
    startVuLoop();
  }

  openBtn.onclick = open;

  function refresh() {
    if (signal?.aborted) return;
    updateRemoteNameplates();
    if (dialog.open) updateMicUi();
  }

  function destroy() {
    endPtt();
    stopCamera(true);
    clearInterval(staleTimer);
    if (vuRaf) {
      cancelAnimationFrame(vuRaf);
      vuRaf = 0;
    }
    teardownVuFallback();
    teardownMicBoost(true);
    for (const entry of remoteCams.values()) entry.card.remove();
    remoteCams.clear();
    hiddenPeers.clear();
    selfPipCard?.remove();
    pipDock.remove();
    if (dialog.open) dialog.close();
    dialog.remove();
    openBtn.remove();
  }

  signal?.addEventListener('abort', destroy, { once: true });

  return { open, receive, refresh, destroy };
}
