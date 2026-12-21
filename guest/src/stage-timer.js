// Cronômetro & Contagem Regressiva Flutuante Sincronizada 16-bit (KamiHub v1.8.0)
// Modos: contagem regressiva (presets + custom), speedrun (MM:SS.d) e largada 3·2·1·VAI!

export const TIMER_MODES = Object.freeze(['countdown', 'stopwatch', 'go321']);
export const TIMER_PRESETS = Object.freeze([60000, 180000, 300000, 600000]);
export const MAX_TIMER_MS = 3600000;
export const MAX_TIMER_LABEL_LEN = 32;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function sanitizeTimerLabel(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, MAX_TIMER_LABEL_LEN);
}

export function createTimerWidget({
  mode = 'countdown',
  durationMs = 60000,
  elapsedMs = 0,
  running = true,
  startedAt = Date.now(),
  label = '',
} = {}) {
  const cleanMode = typeof mode === 'string' && TIMER_MODES.includes(mode.trim().toLowerCase())
    ? mode.trim().toLowerCase()
    : 'countdown';
  const rawDur = cleanMode === 'go321'
    ? 4000
    : cleanMode === 'stopwatch'
      ? 0
      : (Number.isFinite(durationMs) ? durationMs : 60000);
  const cleanDur = clamp(Math.round(rawDur), cleanMode === 'countdown' ? 1000 : 0, MAX_TIMER_MS);
  const cleanElapsed = clamp(Math.round(Number.isFinite(elapsedMs) ? elapsedMs : 0), 0, MAX_TIMER_MS);
  const cleanStart = Number.isFinite(startedAt) && startedAt >= 0 ? Math.round(startedAt) : Date.now();
  return Object.freeze({
    kind: 'timer',
    mode: cleanMode,
    durationMs: cleanDur,
    elapsedMs: cleanElapsed,
    running: Boolean(running),
    startedAt: cleanStart,
    label: sanitizeTimerLabel(label),
  });
}

export function toggleTimerWidget(widget, nowMs = Date.now()) {
  const base = createTimerWidget(widget);
  const now = Number.isFinite(nowMs) && nowMs >= 0 ? Math.round(nowMs) : Date.now();
  const state = computeTimerState(base, now);
  if (base.running) {
    return Object.freeze({
      ...base,
      elapsedMs: clamp(Math.round(state.elapsedMs), 0, MAX_TIMER_MS),
      running: false,
      startedAt: now,
    });
  }
  // Se já terminou (countdown / go321), dar play reinicia do zero automaticamente!
  const restart = state.finished && (base.mode === 'countdown' || base.mode === 'go321');
  return Object.freeze({
    ...base,
    elapsedMs: restart ? 0 : clamp(Math.round(base.elapsedMs), 0, MAX_TIMER_MS),
    running: true,
    startedAt: now,
  });
}

export function resetTimerWidget(widget, nowMs = Date.now()) {
  const base = createTimerWidget(widget);
  const now = Number.isFinite(nowMs) && nowMs >= 0 ? Math.round(nowMs) : Date.now();
  return Object.freeze({
    ...base,
    elapsedMs: 0,
    running: base.mode === 'go321',
    startedAt: now,
  });
}

function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

/**
 * Avalia deterministicamente o estado visual do cronômetro em `nowMs`.
 */
export function computeTimerState(rawWidget, nowMs = Date.now()) {
  const w = rawWidget && typeof rawWidget === 'object' ? rawWidget : createTimerWidget();
  const mode = TIMER_MODES.includes(w.mode) ? w.mode : 'countdown';
  const durationMs = clamp(Number.isFinite(w.durationMs) ? w.durationMs : 60000, 0, MAX_TIMER_MS);
  const baseElapsed = clamp(Number.isFinite(w.elapsedMs) ? w.elapsedMs : 0, 0, MAX_TIMER_MS);
  const startedAt = Number.isFinite(w.startedAt) && w.startedAt >= 0 ? w.startedAt : 0;
  const running = Boolean(w.running);
  const delta = running ? Math.max(0, nowMs - startedAt) : 0;
  const elapsedMs = clamp(baseElapsed + delta, 0, MAX_TIMER_MS);

  if (mode === 'stopwatch') {
    const finished = elapsedMs >= MAX_TIMER_MS;
    const totalTenths = Math.floor(elapsedMs / 100);
    const tenths = totalTenths % 10;
    const totalSecs = Math.floor(totalTenths / 10);
    const secs = totalSecs % 60;
    const mins = Math.floor(totalSecs / 60);
    return {
      displayText: `${pad2(mins)}:${pad2(secs)}.${tenths}`,
      progress01: (elapsedMs % 60000) / 60000,
      finished,
      goBanner: '',
      remainingMs: 0,
      elapsedMs,
      running,
    };
  }

  if (mode === 'go321') {
    const dur = Math.max(3500, durationMs || 4000);
    const remainingMs = Math.max(0, dur - elapsedMs);
    const finished = elapsedMs >= dur;
    let displayText = 'VAI!';
    if (elapsedMs < 1000) displayText = '3';
    else if (elapsedMs < 2000) displayText = '2';
    else if (elapsedMs < 3000) displayText = '1';
    return {
      displayText,
      progress01: clamp(1 - elapsedMs / dur, 0, 1),
      finished,
      goBanner: displayText,
      remainingMs,
      elapsedMs,
      running,
    };
  }

  // countdown
  const dur = Math.max(1000, durationMs || 60000);
  const remainingMs = Math.max(0, dur - elapsedMs);
  const finished = remainingMs <= 0;
  const ceilSecs = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(ceilSecs / 60);
  const secs = ceilSecs % 60;
  return {
    displayText: finished ? 'TEMPO!' : `${pad2(mins)}:${pad2(secs)}`,
    progress01: clamp(remainingMs / dur, 0, 1),
    finished,
    goBanner: finished ? 'TEMPO!' : '',
    remainingMs,
    elapsedMs,
    running,
  };
}

/**
 * Desenha o painel 16-bit do cronômetro sincronizado em um canvas 2D.
 */
export function drawStageTimerFrame(ctx, w, h, rawWidget, nowMs = Date.now()) {
  if (!ctx || !(w > 0 && h > 0)) return;
  const widget = rawWidget && typeof rawWidget === 'object' ? rawWidget : createTimerWidget();
  const st = computeTimerState(widget, nowMs);
  const mode = TIMER_MODES.includes(widget.mode) ? widget.mode : 'countdown';
  const blink = Math.floor(nowMs / 320) % 2 === 0;

  let accent = '#5ce1e6';
  let bg = '#0b1024';
  let inner = '#121b3a';
  let textCol = '#fff6dc';

  if (mode === 'stopwatch') {
    accent = st.running ? '#48d964' : '#ffd23c';
    inner = '#0f2020';
  } else if (mode === 'go321') {
    if (st.displayText === '3') { accent = '#ff4f64'; inner = '#290d16'; }
    else if (st.displayText === '2') { accent = '#ffd23c'; inner = '#291e09'; }
    else if (st.displayText === '1') { accent = '#5ce1e6'; inner = '#0c2230'; }
    else { accent = '#48d964'; inner = '#0e2918'; textCol = '#ffffff'; }
  } else if (st.finished) {
    accent = blink ? '#ff4f64' : '#ffd23c';
    inner = blink ? '#3b0a15' : '#240811';
    textCol = blink ? '#fff08a' : '#ff8596';
  } else if (st.remainingMs <= 10000) {
    accent = blink ? '#ffd23c' : '#ff7b3b';
    inner = '#261510';
  }

  const shadow = Math.max(4, Math.round(Math.min(w, h) * 0.032));
  const border = Math.max(3, Math.round(Math.min(w, h) * 0.025));
  const bx = 0;
  const by = 0;
  const bw = w - shadow;
  const bh = h - shadow;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);

  // Sombra sólida deslocada + contorno preto grosso
  ctx.fillStyle = '#070410';
  ctx.fillRect(bx + shadow, by + shadow, bw, bh);
  ctx.fillStyle = '#1a1020';
  ctx.fillRect(bx, by, bw, bh);

  // Corpo + borda interna colorida
  const ix = bx + border;
  const iy = by + border;
  const iw = bw - border * 2;
  const ih = bh - border * 2;
  ctx.fillStyle = bg;
  ctx.fillRect(ix, iy, iw, ih);

  const rim = Math.max(2, Math.round(border * 0.9));
  ctx.fillStyle = accent;
  ctx.fillRect(ix, iy, iw, rim);
  ctx.fillRect(ix, iy + ih - rim, iw, rim);
  ctx.fillRect(ix, iy, rim, ih);
  ctx.fillRect(ix + iw - rim, iy, rim, ih);

  const cx = ix + rim + 2;
  const cy = iy + rim + 2;
  const cw = Math.max(10, iw - (rim + 2) * 2);
  const ch = Math.max(10, ih - (rim + 2) * 2);
  ctx.fillStyle = inner;
  ctx.fillRect(cx, cy, cw, ch);

  // Linhas de varredura sutis estilo placar arcade
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let sy = cy; sy < cy + ch; sy += 5) {
    ctx.fillRect(cx, sy, cw, 1);
  }

  // Raios pixelados comemorativos no "VAI!" do 3-2-1
  if (mode === 'go321' && st.displayText === 'VAI!') {
    ctx.fillStyle = blink ? 'rgba(72, 217, 100, 0.22)' : 'rgba(255, 210, 60, 0.22)';
    const midX = cx + cw / 2;
    const midY = cy + ch * 0.52;
    ctx.fillRect(cx, Math.round(midY - 8), cw, 16);
    ctx.fillRect(Math.round(midX - 8), cy, 16, ch);
  }

  // Cabeçalho com rótulo e LED de status (rodando / pausado)
  const headH = Math.max(22, Math.round(ch * 0.23));
  ctx.fillStyle = 'rgba(7, 10, 24, 0.65)';
  ctx.fillRect(cx, cy, cw, headH);
  ctx.fillStyle = accent;
  ctx.fillRect(cx, cy + headH - 2, cw, 2);

  const ledSize = Math.max(6, Math.round(headH * 0.36));
  const ledX = cx + 10;
  const ledY = cy + Math.round((headH - ledSize) / 2);
  ctx.fillStyle = '#1a1020';
  ctx.fillRect(ledX - 1, ledY - 1, ledSize + 2, ledSize + 2);
  ctx.fillStyle = st.finished ? '#ff4f64' : (st.running ? (blink ? '#48d964' : '#96ffaa') : '#ffd23c');
  ctx.fillRect(ledX, ledY, ledSize, ledSize);

  const defaultLabel = mode === 'stopwatch' ? 'SPEEDRUN' : mode === 'go321' ? 'LARGADA 3·2·1' : 'CONTAGEM';
  const titleText = (sanitizeTimerLabel(widget.label) || defaultLabel).toUpperCase();
  const titlePx = Math.max(10, Math.min(20, Math.round(headH * 0.56)));
  ctx.font = `bold ${titlePx}px "Consolas", "Courier New", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = accent;
  ctx.fillText(titleText, ledX + ledSize + 8, cy + headH / 2, Math.max(30, cw - ledSize - 76));

  // Tag direita (AO VIVO / PAUSA)
  const statusTag = st.finished ? 'FIM' : (st.running ? 'ON' : 'PAUSA');
  ctx.textAlign = 'right';
  ctx.fillStyle = st.running && !st.finished ? '#c9ffd2' : '#ffd23c';
  ctx.fillText(statusTag, cx + cw - 10, cy + headH / 2);

  // Barra de progresso 16-bit segmentada em 16 blocos na base
  const barH = Math.max(12, Math.round(ch * 0.14));
  const barPad = 10;
  const barY = cy + ch - barH - 8;
  const barW = Math.max(20, cw - barPad * 2);
  const segCount = 16;
  const gap = 3;
  const segW = Math.max(2, Math.floor((barW - gap * (segCount - 1)) / segCount));
  const totalSegW = segW * segCount + gap * (segCount - 1);
  const barX = cx + Math.round((cw - totalSegW) / 2);
  const filled = Math.round(clamp(st.progress01, 0, 1) * segCount);

  ctx.fillStyle = '#070a18';
  ctx.fillRect(barX - 3, barY - 3, totalSegW + 6, barH + 6);
  for (let i = 0; i < segCount; i += 1) {
    const sx = barX + i * (segW + gap);
    const lit = i < filled;
    ctx.fillStyle = lit ? accent : '#1d2747';
    ctx.fillRect(sx, barY, segW, barH);
    if (lit) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(sx, barY, segW, Math.max(2, Math.floor(barH * 0.25)));
    }
  }

  // Visor digital central gigante
  const digitAreaTop = cy + headH;
  const digitAreaBot = barY - 4;
  const digitAreaH = Math.max(20, digitAreaBot - digitAreaTop);
  const isBigWord = st.displayText.length <= 4;
  const fontPx = Math.max(18, Math.min(Math.round(digitAreaH * (isBigWord ? 0.86 : 0.72)), Math.round(cw * 0.23)));
  const midX = cx + cw / 2;
  const midY = digitAreaTop + digitAreaH / 2 + 2;

  ctx.font = `bold ${fontPx}px "Consolas", "Courier New", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Brilho + sombra sólida pixelada
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.28;
  ctx.fillText(st.displayText, midX - 2, midY, cw - 16);
  ctx.fillText(st.displayText, midX + 2, midY, cw - 16);
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#070410';
  ctx.fillText(st.displayText, midX + 3, midY + 3, cw - 16);
  ctx.fillStyle = textCol;
  ctx.fillText(st.displayText, midX, midY, cw - 16);

  ctx.restore();
}

// --- Codificador PNG mínimo sem dependências para fallback Node headless ---
let crcTable;
function getCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}
function crc32(bytes) {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function adler32(bytes) {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}
function pngChunk(type, payload) {
  const chunk = new Uint8Array(12 + payload.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length, false);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(payload, 8);
  view.setUint32(8 + payload.length, crc32(chunk.subarray(4, 8 + payload.length)), false);
  return chunk;
}
function encodeRgbaToPngBlob(width, height, rgba) {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let pos = 2;
  for (let off = 0; off < raw.length; off += maxBlock) {
    const len = Math.min(maxBlock, raw.length - off);
    zlib[pos] = off + len >= raw.length ? 1 : 0;
    zlib[pos + 1] = len & 0xff;
    zlib[pos + 2] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    zlib[pos + 3] = nlen & 0xff;
    zlib[pos + 4] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(off, off + len), pos + 5);
    pos += 5 + len;
  }
  new DataView(zlib.buffer).setUint32(pos, adler32(raw), false);
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((acc, p) => acc + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return new Blob([out], { type: 'image/png' });
}

function renderHeadlessTimerPng(width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const edge = y < 4 || y >= height - 4;
    const accent = !edge && (y < 8 || y >= height - 8);
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const isEdge = edge || x < 4 || x >= width - 4;
      const isAcc = !isEdge && (accent || x < 8 || x >= width - 8);
      rgba[idx] = isEdge ? 26 : isAcc ? 92 : 18;
      rgba[idx + 1] = isEdge ? 16 : isAcc ? 225 : 27;
      rgba[idx + 2] = isEdge ? 32 : isAcc ? 230 : 58;
      rgba[idx + 3] = 255;
    }
  }
  return encodeRgbaToPngBlob(width, height, rgba);
}

/**
 * Gera a miniatura PNG inicial do cronômetro para colocação no palco (`StageMediaControl`).
 */
export async function renderTimerThumbnailBlob(rawWidget) {
  const widget = createTimerWidget(rawWidget);
  const width = 384;
  const height = 192;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawStageTimerFrame(ctx, width, height, widget, Date.now());
      let blob = null;
      if (typeof canvas.toBlob === 'function') {
        blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), 'image/png'));
      }
      if (blob) return { blob, width, height, aspect: width / height, widget };
    }
  }
  return { blob: renderHeadlessTimerPng(width, height), width, height, aspect: width / height, widget };
}

function makeEl(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function makeBtn(doc, className, text, onClick, label) {
  const btn = makeEl(doc, 'button', className, text);
  btn.type = 'button';
  if (label) {
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Constrói a aba de Cronômetro & Contagem Regressiva para o painel `🎲 Extras`.
 */
export function createStageTimerPane({ onPlace = null, onNotice = null } = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;

  const doc = document;
  const root = makeEl(doc, 'div', 'stm-pane');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Cronômetro e Contagem Regressiva');

  const state = {
    mode: 'countdown',
    minutes: 3,
    seconds: 0,
    label: '',
    previewStart: Date.now(),
  };

  // Prévia ao vivo 16-bit
  const previewWrap = makeEl(doc, 'div', 'stm-preview-wrap');
  const previewCanvas = makeEl(doc, 'canvas', 'stm-preview-canvas');
  previewCanvas.width = 384;
  previewCanvas.height = 192;
  previewCanvas.setAttribute('aria-label', 'Prévia do cronômetro 16-bit');
  previewWrap.append(previewCanvas);

  // Modos
  const modeRow = makeEl(doc, 'div', 'stm-modes');
  modeRow.setAttribute('role', 'group');
  modeRow.setAttribute('aria-label', 'Modo do cronômetro');
  const modeBtns = new Map();
  const modeDefs = [
    ['countdown', '⏳ Contagem', 'Contagem regressiva'],
    ['stopwatch', '⏱ Speedrun', 'Cronômetro crescente'],
    ['go321', '🚦 3·2·1 VAI!', 'Largada rápida 3 2 1 VAI'],
  ];
  for (const [id, text, aria] of modeDefs) {
    const btn = makeBtn(doc, 'stm-mode-btn', text, () => {
      state.mode = id;
      state.previewStart = Date.now();
      syncUi();
    }, aria);
    modeBtns.set(id, btn);
    modeRow.append(btn);
  }

  // Presets e tempo customizado (apenas no modo contagem)
  const countdownBox = makeEl(doc, 'div', 'stm-countdown-box');
  const presetsRow = makeEl(doc, 'div', 'stm-presets');
  const presetBtns = new Map();
  for (const ms of TIMER_PRESETS) {
    const mins = Math.round(ms / 60000);
    const btn = makeBtn(doc, 'stm-preset-btn', `${pad2(mins)}:00`, () => {
      state.minutes = mins;
      state.seconds = 0;
      minInput.value = String(mins);
      secInput.value = '0';
      state.previewStart = Date.now();
      syncUi();
    }, `Definir ${mins} minutos`);
    presetBtns.set(ms, btn);
    presetsRow.append(btn);
  }

  const customRow = makeEl(doc, 'div', 'stm-custom-row');
  const minLabel = makeEl(doc, 'label', 'stm-num-field');
  minLabel.append(makeEl(doc, 'span', '', 'Min'));
  const minInput = makeEl(doc, 'input', 'stm-num-input');
  minInput.type = 'number';
  minInput.min = '0';
  minInput.max = '59';
  minInput.value = String(state.minutes);
  minInput.setAttribute('aria-label', 'Minutos');
  minLabel.append(minInput);

  const secLabel = makeEl(doc, 'label', 'stm-num-field');
  secLabel.append(makeEl(doc, 'span', '', 'Seg'));
  const secInput = makeEl(doc, 'input', 'stm-num-input');
  secInput.type = 'number';
  secInput.min = '0';
  secInput.max = '59';
  secInput.value = String(state.seconds);
  secInput.setAttribute('aria-label', 'Segundos');
  secLabel.append(secInput);

  customRow.append(minLabel, secLabel);
  countdownBox.append(presetsRow, customRow);

  // Rótulo opcional
  const labelInput = makeEl(doc, 'input', 'stm-label-input');
  labelInput.type = 'text';
  labelInput.maxLength = MAX_TIMER_LABEL_LEN;
  labelInput.placeholder = 'Rótulo opcional (ex: BOSS, PAUSA, SPEEDRUN)...';
  labelInput.setAttribute('aria-label', 'Rótulo do cronômetro');

  // Botão principal
  let busy = false;
  const actions = makeEl(doc, 'div', 'stm-actions');
  const placeBtn = makeBtn(doc, 'stm-btn-primary', '▶ Colocar no Palco', async () => {
    if (busy || typeof onPlace !== 'function') return;
    const totalMs = (state.minutes * 60 + state.seconds) * 1000;
    if (state.mode === 'countdown' && totalMs < 1000) {
      onNotice?.('Defina pelo menos 1 segundo para a contagem regressiva.');
      return;
    }
    busy = true;
    placeBtn.disabled = true;
    try {
      const widget = createTimerWidget({
        mode: state.mode,
        durationMs: state.mode === 'countdown' ? totalMs : state.mode === 'go321' ? 4000 : 0,
        elapsedMs: 0,
        running: true,
        startedAt: Date.now(),
        label: state.label,
      });
      const rendered = await renderTimerThumbnailBlob(widget);
      const title = widget.label || (widget.mode === 'stopwatch' ? 'Cronômetro' : widget.mode === 'go321' ? 'Largada 3·2·1' : 'Contagem');
      await onPlace({ ...rendered, title, ttlMs: 0 });
    } catch {
      onNotice?.('Não foi possível criar o cronômetro.');
    } finally {
      busy = false;
      placeBtn.disabled = false;
    }
  }, 'Colocar cronômetro sincronizado no palco');
  actions.append(placeBtn);

  root.append(previewWrap, modeRow, countdownBox, labelInput, actions);

  function buildPreviewWidget() {
    const totalMs = Math.max(1000, (state.minutes * 60 + state.seconds) * 1000);
    return createTimerWidget({
      mode: state.mode,
      durationMs: state.mode === 'countdown' ? totalMs : state.mode === 'go321' ? 4000 : 0,
      elapsedMs: 0,
      running: true,
      startedAt: state.previewStart,
      label: state.label,
    });
  }

  function syncUi() {
    for (const [id, btn] of modeBtns) btn.setAttribute('aria-pressed', String(state.mode === id));
    countdownBox.hidden = state.mode !== 'countdown';
    const curMs = (state.minutes * 60 + state.seconds) * 1000;
    for (const [ms, btn] of presetBtns) btn.setAttribute('aria-pressed', String(curMs === ms));
    drawPreview();
  }

  minInput.addEventListener('input', () => {
    state.minutes = clamp(Math.floor(Number(minInput.value) || 0), 0, 59);
    state.previewStart = Date.now();
    syncUi();
  });
  secInput.addEventListener('input', () => {
    state.seconds = clamp(Math.floor(Number(secInput.value) || 0), 0, 59);
    state.previewStart = Date.now();
    syncUi();
  });
  labelInput.addEventListener('input', () => {
    state.label = sanitizeTimerLabel(labelInput.value);
    drawPreview();
  });

  const pCtx = previewCanvas.getContext('2d');
  function drawPreview() {
    if (!pCtx) return;
    const now = Date.now();
    if (state.mode === 'go321' && now - state.previewStart > 4800) {
      state.previewStart = now;
    }
    drawStageTimerFrame(pCtx, previewCanvas.width, previewCanvas.height, buildPreviewWidget(), now);
  }

  const timerId = setInterval(() => {
    if (!root.isConnected) return;
    drawPreview();
  }, 120);

  syncUi();

  root.destroy = () => {
    clearInterval(timerId);
  };

  return root;
}
