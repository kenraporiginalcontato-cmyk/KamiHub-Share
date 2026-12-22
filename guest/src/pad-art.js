// Bounding boxes of the original 128×96 transparent KamiHub controller layers.
// Keep both states in the same frame so a press never moves the touch target.
export const PAD_LABEL_THEMES = Object.freeze(['auto', 'xbox', 'ps', 'nintendo', 'pixel16']);

export const PAD_LABEL_THEME_META = Object.freeze([
  Object.freeze({ id: 'auto', label: 'Auto', shortLabel: 'Auto', title: 'Automático (segue o tipo de controle do Host)' }),
  Object.freeze({ id: 'xbox', label: 'Xbox', shortLabel: 'Xbox', title: 'Xbox (A/B/X/Y · LB/RB/LT/RT)' }),
  Object.freeze({ id: 'ps', label: 'PS', shortLabel: 'PS', title: 'PlayStation (✕/○/□/△ · L1/R1/L2/R2)' }),
  Object.freeze({ id: 'nintendo', label: 'Nintendo', shortLabel: 'Nintendo', title: 'Nintendo (B/A/Y/X · L/R/ZL/ZR · -/+)' }),
  Object.freeze({ id: 'pixel16', label: 'Pixel', shortLabel: 'Pixel', title: 'Pixel 16-bit Arcade (★/◆/●/▲ · SEL/RUN)' }),
]);

const THEME_ALIASES = Object.freeze({
  auto: 'auto',
  xbox: 'xbox',
  xbox360: 'xbox',
  xinput: 'xbox',
  ps: 'ps',
  ps2: 'ps',
  ps4: 'ps',
  ps5: 'ps',
  ds4: 'ps',
  playstation: 'ps',
  nintendo: 'nintendo',
  switch: 'nintendo',
  snes: 'nintendo',
  pixel16: 'pixel16',
  pixel: 'pixel16',
  arcade: 'pixel16',
});

const THEME_LABELS = Object.freeze({
  xbox: Object.freeze({
    a: 'A', b: 'B', x: 'X', y: 'Y',
    lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT',
    back: 'View', start: 'Menu', l3: 'L3', r3: 'R3',
  }),
  ps: Object.freeze({
    a: '✕', b: '○', x: '□', y: '△',
    lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2',
    back: 'Share', start: 'Options', l3: 'L3', r3: 'R3',
  }),
  nintendo: Object.freeze({
    a: 'B', b: 'A', x: 'Y', y: 'X',
    lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR',
    back: '-', start: '+', l3: 'L3', r3: 'R3',
  }),
  pixel16: Object.freeze({
    a: '★', b: '◆', x: '●', y: '▲',
    lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2',
    back: 'SEL', start: 'RUN', l3: 'L3', r3: 'R3',
  }),
});

export function normalizeLabelTheme(value) {
  if (typeof value !== 'string') return 'auto';
  const key = value.trim().toLowerCase();
  return THEME_ALIASES[key] || 'auto';
}

export function resolveLabelTheme(theme, grantKind = 'xbox360') {
  const normalized = normalizeLabelTheme(theme);
  if (normalized === 'auto') {
    return grantKind === 'ds4' ? 'ps' : 'xbox';
  }
  return normalized;
}

export function themeButtonLabel(theme, action, grantKind = 'xbox360') {
  const resolved = resolveLabelTheme(theme, grantKind);
  const table = THEME_LABELS[resolved] || THEME_LABELS.xbox;
  return table[action] || '';
}

const xbox = {
  a: ['botao_A', 88, 41, 13, 13], b: ['botao_B', 96, 33, 13, 13],
  x: ['botao_X', 80, 33, 13, 13], y: ['botao_Y', 88, 25, 13, 13],
  lb: ['LB', 18, 14, 30, 11], rb: ['RB', 80, 14, 30, 11],
  lt: ['LT', 23, 2, 18, 13], rt: ['RT', 87, 2, 18, 13],
  back: ['back', 49, 37, 11, 9], start: ['start', 69, 37, 11, 9],
  ls: ['analog_esq', 26, 30, 17, 17], rs: ['analog_dir', 72, 52, 17, 17],
  ls_base: ['base_analog_esq', 24, 28, 21, 21], rs_base: ['base_analog_dir', 71, 51, 19, 19],
  dpad: ['dpad_base', 40, 52, 17, 17],
};
const ds4 = {
  a: ['botao_xis', 94, 41, 13, 13], b: ['botao_circulo', 102, 33, 13, 13],
  x: ['botao_quadrado', 86, 33, 13, 13], y: ['botao_triangulo', 94, 25, 13, 13],
  lb: ['L1', 16, 14, 30, 11], rb: ['R1', 82, 14, 30, 11],
  lt: ['L2', 21, 2, 18, 13], rt: ['R2', 89, 2, 18, 13],
  back: ['share', 36, 24, 8, 11], start: ['options', 84, 24, 8, 11],
  ls: ['analog_esq', 38, 50, 17, 17], rs: ['analog_dir', 74, 50, 17, 17],
  ls_base: ['base_analog_esq', 36, 48, 21, 21], rs_base: ['base_analog_dir', 72, 48, 21, 21],
  dpad: [null, 18, 29, 21, 21],
};
const directions = { up: 'cima', down: 'baixo', left: 'esquerda', right: 'direita' };
const layers = new Map();

// Crisp 5x7 & 7x7 16-bit pixel bitmap glyphs for Nintendo and Pixel 16-bit themes.
const GLYPHS = Object.freeze({
  '~': ['00000','00000','01001','10101','10010','00000','00000'],
  C: ['01111','10000','10000','10000','10000','10000','01111'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '★': ['0001000', '0001000', '1111111', '0111110', '0011100', '0110110', '1000001'],
  '◆': ['0001000', '0011100', '0111110', '1111111', '0111110', '0011100', '0001000'],
  '●': ['0011100', '0111110', '1111111', '1111111', '1111111', '0111110', '0011100'],
  '▲': ['0001000', '0011100', '0011100', '0111110', '0111110', '1111111', '1111111'],
});

const PROCEDURAL_FACE = Object.freeze({
  nintendo: Object.freeze({
    a: { glyph: 'B', fill: '#f5c84c', hi: '#fff1a8', lo: '#9e6f0c', ink: '#141008', shadow: '#fff1a8' },
    b: { glyph: 'A', fill: '#e83b4e', hi: '#ff96a1', lo: '#8c1423', ink: '#fffdf7', shadow: '#4f0811' },
    x: { glyph: 'Y', fill: '#2ec971', hi: '#94f7bd', lo: '#126e3a', ink: '#fffdf7', shadow: '#09381d' },
    y: { glyph: 'X', fill: '#3c8cff', hi: '#9ec7ff', lo: '#18448f', ink: '#fffdf7', shadow: '#0a214a' },
  }),
  pixel16: Object.freeze({
    a: { glyph: '★', fill: '#f5c84c', hi: '#fff3a6', lo: '#9c6a09', ink: '#1a1204', shadow: '#fff3a6' },
    b: { glyph: '◆', fill: '#ff4d79', hi: '#ffa8be', lo: '#941436', ink: '#fffdf7', shadow: '#4a0619' },
    x: { glyph: '●', fill: '#3fd8ff', hi: '#b8f3ff', lo: '#0e6d8a', ink: '#061f2b', shadow: '#b8f3ff' },
    y: { glyph: '▲', fill: '#48e59b', hi: '#b2fad8', lo: '#127347', ink: '#062617', shadow: '#b2fad8' },
  }),
});

const PROCEDURAL_BAR = Object.freeze({
  nintendo: Object.freeze({
    lb: { text: 'L', fill: '#2d3752', hi: '#6879a8', lo: '#151a2b', trim: '#7dc9ff', ink: '#f7f9ff', w: 34, h: 15 },
    rb: { text: 'R', fill: '#2d3752', hi: '#6879a8', lo: '#151a2b', trim: '#ff7d8a', ink: '#f7f9ff', w: 34, h: 15 },
    lt: { text: 'ZL', fill: '#1b2236', hi: '#4e5f8f', lo: '#0e1321', trim: '#38b6ff', ink: '#f7f9ff', w: 28, h: 16 },
    rt: { text: 'ZR', fill: '#1b2236', hi: '#4e5f8f', lo: '#0e1321', trim: '#ff495c', ink: '#f7f9ff', w: 28, h: 16 },
    back: { text: '-', fill: '#252c42', hi: '#5a6894', lo: '#101422', trim: '#8da2d4', ink: '#fffdf7', w: 24, h: 14 },
    start: { text: '+', fill: '#252c42', hi: '#5a6894', lo: '#101422', trim: '#ffd54a', ink: '#fffdf7', w: 24, h: 14 },
  }),
  pixel16: Object.freeze({
    lb: { text: 'L1', fill: '#1a2650', hi: '#455da8', lo: '#0d1430', trim: '#68e1fd', ink: '#fffdf7', w: 34, h: 15 },
    rb: { text: 'R1', fill: '#1a2650', hi: '#455da8', lo: '#0d1430', trim: '#68e1fd', ink: '#fffdf7', w: 34, h: 15 },
    lt: { text: 'L2', fill: '#111833', hi: '#3a4c8a', lo: '#080c1c', trim: '#f5c84c', ink: '#ffe37a', w: 28, h: 16 },
    rt: { text: 'R2', fill: '#111833', hi: '#3a4c8a', lo: '#080c1c', trim: '#f5c84c', ink: '#ffe37a', w: 28, h: 16 },
    back: { text: 'SEL', fill: '#162040', hi: '#3e5394', lo: '#0b1024', trim: '#68e1fd', ink: '#9cebff', w: 30, h: 14 },
    start: { text: 'RUN', fill: '#261f38', hi: '#6a4f8a', lo: '#110d1c', trim: '#f5c84c', ink: '#ffe37a', w: 30, h: 14 },
  }),
});

function getLayer(kind, name) {
  const path = kind + '/' + name;
  if (!layers.has(path)) {
    const img = new Image();
    layers.set(path, new Promise(resolve => {
      img.onload = () => resolve(img);
      img.onerror = () => {
        layers.delete(path);
        resolve(null);
      };
    }));
    img.src = new URL('../assets/controles/camadas/' + path + '.png', import.meta.url).href;
  }
  return layers.get(path);
}

function frame(kind, shape, name, alternate) {
  const [, x, y, width, height] = shape;
  const node = document.createElement('canvas');
  node.width = width;
  node.height = height;
  if (alternate) node.className = 'kh-art-down';
  getLayer(kind, name).then(img => {
    if (img) node.getContext('2d')?.drawImage(img, -x, -y);
  });
  return node;
}

function drawGlyphText(ctx, text, cx, cy, color, shadowColor = null) {
  const chars = Array.from(String(text || ''));
  const bitmaps = chars.map(ch => GLYPHS[ch] || GLYPHS['-']);
  const widths = bitmaps.map(bm => bm[0].length);
  const gap = chars.length > 1 ? 1 : 0;
  const totalW = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, chars.length - 1);
  const totalH = bitmaps[0]?.length || 7;
  let ox = Math.floor(cx - totalW / 2);
  const oy = Math.floor(cy - totalH / 2);

  for (let i = 0; i < bitmaps.length; i++) {
    const bm = bitmaps[i];
    if (shadowColor) {
      ctx.fillStyle = shadowColor;
      for (let r = 0; r < bm.length; r++) {
        for (let c = 0; c < bm[r].length; c++) {
          if (bm[r][c] === '1') ctx.fillRect(ox + c + 1, oy + r + 1, 1, 1);
        }
      }
    }
    ctx.fillStyle = color;
    for (let r = 0; r < bm.length; r++) {
      for (let c = 0; c < bm[r].length; c++) {
        if (bm[r][c] === '1') ctx.fillRect(ox + c, oy + r, 1, 1);
      }
    }
    ox += widths[i] + gap;
  }
}

function drawPixelOctagonButton(ctx, size, spec, pressed) {
  const s = size;
  const outline = '#080b14';
  const yOff = pressed ? 1 : 0;

  // Outer pixel octagon silhouette
  ctx.fillStyle = outline;
  ctx.fillRect(4, 1, s - 8, s - 2);
  ctx.fillRect(2, 2, s - 4, s - 4);
  ctx.fillRect(1, 4, s - 2, s - 8);

  // Inner body fill
  ctx.fillStyle = pressed ? spec.lo : spec.fill;
  ctx.fillRect(4, 2, s - 8, s - 4);
  ctx.fillRect(3, 3, s - 6, s - 6);
  ctx.fillRect(2, 4, s - 4, s - 8);

  // 16-bit bevel highlight / pressed rim
  if (pressed) {
    ctx.fillStyle = '#ffe37a';
    ctx.fillRect(4, 2, s - 8, 1);
    ctx.fillRect(4, s - 3, s - 8, 1);
    ctx.fillRect(2, 4, 1, s - 8);
    ctx.fillRect(s - 3, 4, 1, s - 8);
    ctx.fillStyle = spec.fill;
    ctx.fillRect(4, 4, s - 8, s - 8);
  } else {
    ctx.fillStyle = spec.hi;
    ctx.fillRect(4, 2, s - 8, 2);
    ctx.fillRect(3, 3, 2, 2);
    ctx.fillRect(2, 4, 2, s - 10);
    ctx.fillStyle = spec.lo;
    ctx.fillRect(4, s - 4, s - 8, 2);
    ctx.fillRect(s - 4, 5, 2, s - 9);
    // Crisp specular pixel glint
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(5, 4, 2, 1);
    ctx.fillRect(4, 5, 1, 1);
  }

  drawGlyphText(ctx, spec.glyph, s / 2, s / 2 + yOff, spec.ink, pressed ? null : spec.shadow);
}

function drawPixelBarButton(ctx, spec, pressed) {
  const { w, h } = spec;
  const outline = '#080b14';
  const yOff = pressed ? 1 : 0;

  ctx.fillStyle = outline;
  ctx.fillRect(1, 0, w - 2, h);
  ctx.fillRect(0, 1, w, h - 2);

  ctx.fillStyle = pressed ? spec.lo : spec.fill;
  ctx.fillRect(2, 1, w - 4, h - 2);
  ctx.fillRect(1, 2, w - 2, h - 4);

  // Accent trim stripe
  ctx.fillStyle = pressed ? '#ffe37a' : spec.trim;
  ctx.fillRect(2, 1, w - 4, 1);
  if (pressed) {
    ctx.fillRect(2, h - 2, w - 4, 1);
  } else {
    ctx.fillStyle = spec.hi;
    ctx.fillRect(2, 2, w - 4, 1);
    ctx.fillStyle = spec.lo;
    ctx.fillRect(2, h - 3, w - 4, 2);
  }

  drawGlyphText(ctx, spec.text, w / 2, h / 2 + yOff, pressed ? '#ffe37a' : spec.ink, '#080b14');
}

function drawPixelStickBase(ctx, size, theme, side) {
  const s = size;
  const ring = theme === 'nintendo'
    ? (side === 'ls' ? '#38b6ff' : '#ff495c')
    : '#68e1fd';
  ctx.fillStyle = '#080b14';
  ctx.fillRect(5, 1, s - 10, s - 2);
  ctx.fillRect(3, 3, s - 6, s - 6);
  ctx.fillRect(1, 5, s - 2, s - 10);

  ctx.fillStyle = '#151c33';
  ctx.fillRect(5, 2, s - 10, s - 4);
  ctx.fillRect(3, 4, s - 6, s - 8);
  ctx.fillRect(2, 5, s - 4, s - 10);

  // Inner pixel socket ring
  ctx.fillStyle = ring;
  ctx.fillRect(7, 3, s - 14, 1);
  ctx.fillRect(7, s - 4, s - 14, 1);
  ctx.fillRect(3, 7, 1, s - 14);
  ctx.fillRect(s - 4, 7, 1, s - 14);

  ctx.fillStyle = '#0c1226';
  ctx.fillRect(6, 6, s - 12, s - 12);
}

function drawPixelStickCap(ctx, size, theme, side, pressed) {
  const s = size;
  const isLeft = side === 'ls';
  const fill = theme === 'pixel16'
    ? (isLeft ? '#f5c84c' : '#ff4d79')
    : '#2a3247';
  const hi = theme === 'pixel16'
    ? (isLeft ? '#fff3a6' : '#ffa8be')
    : '#59688f';
  const lo = theme === 'pixel16'
    ? (isLeft ? '#9c6a09' : '#941436')
    : '#141926';
  const rim = theme === 'nintendo'
    ? (isLeft ? '#38b6ff' : '#ff495c')
    : '#ffe37a';

  ctx.fillStyle = '#080b14';
  ctx.fillRect(4, 1, s - 8, s - 2);
  ctx.fillRect(2, 2, s - 4, s - 4);
  ctx.fillRect(1, 4, s - 2, s - 8);

  ctx.fillStyle = pressed ? lo : fill;
  ctx.fillRect(4, 2, s - 8, s - 4);
  ctx.fillRect(2, 4, s - 4, s - 8);

  ctx.fillStyle = pressed ? '#ffe37a' : hi;
  ctx.fillRect(5, 3, s - 10, 2);
  ctx.fillRect(3, 5, 2, s - 10);

  ctx.fillStyle = lo;
  ctx.fillRect(5, s - 5, s - 10, 2);
  ctx.fillRect(s - 5, 5, 2, s - 10);

  // Center thumb recess & color accent dot
  ctx.fillStyle = rim;
  ctx.fillRect(7, 7, s - 14, s - 14);
  ctx.fillStyle = pressed ? '#ffffff' : fill;
  ctx.fillRect(8, 8, s - 16, s - 16);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(5, 4, 2, 1);
}

function drawPixelDpad(ctx, size, theme, activeDir) {
  const s = size;
  const arm = Math.floor(s / 3);
  const start = arm;
  const span = s - arm * 2;
  const body = theme === 'pixel16' ? '#1c2852' : '#252c40';
  const hi = theme === 'pixel16' ? '#4963b0' : '#505e82';
  const lit = theme === 'pixel16' ? '#f5c84c' : '#68e1fd';

  // Outline cross
  ctx.fillStyle = '#080b14';
  ctx.fillRect(start - 1, 1, span + 2, s - 2);
  ctx.fillRect(1, start - 1, s - 2, span + 2);

  // Cross body
  ctx.fillStyle = body;
  ctx.fillRect(start, 2, span, s - 4);
  ctx.fillRect(2, start, s - 4, span);

  // Highlight edges
  ctx.fillStyle = hi;
  ctx.fillRect(start + 1, 2, span - 2, 1);
  ctx.fillRect(2, start + 1, start - 1, 1);

  // Center dimple
  ctx.fillStyle = '#111626';
  ctx.fillRect(start + 1, start + 1, span - 2, span - 2);

  // Active direction pixel LED highlight
  if (activeDir === 'up') {
    ctx.fillStyle = lit;
    ctx.fillRect(start + 1, 3, span - 2, start - 3);
  } else if (activeDir === 'down') {
    ctx.fillStyle = lit;
    ctx.fillRect(start + 1, s - start, span - 2, start - 3);
  } else if (activeDir === 'left') {
    ctx.fillStyle = lit;
    ctx.fillRect(3, start + 1, start - 3, span - 2);
  } else if (activeDir === 'right') {
    ctx.fillStyle = lit;
    ctx.fillRect(s - start, start + 1, start - 3, span - 2);
  }
}

function makeProceduralCanvas(width, height, drawFn, className = '') {
  const node = document.createElement('canvas');
  node.width = width;
  node.height = height;
  if (className) node.className = className;
  const ctx = node.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    drawFn(ctx);
  }
  return node;
}

function ensureArtStyles() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('kh-art-style')) {
    const style = document.createElement('style');
    style.id = 'kh-art-style';
    style.textContent = [
      '.kh-pad-art { display:block; width:100%; height:100%; position:relative; pointer-events:none; user-select:none; }',
      '.kh-pad-art > canvas { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; image-rendering:pixelated; }',
      '.kh-pad-art > .kh-art-down, :is(.is-pressed > .kh-pad-art,.kh-pad-art.is-pressed) > .kh-art-up { visibility:hidden; }',
      ':is(.is-pressed > .kh-pad-art,.kh-pad-art.is-pressed) > .kh-art-down { visibility:visible; }',
      '.kh-pad-art > canvas[hidden] { display:none; }',
      '.pad-theme-bar { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:4px 6px; background:var(--noite,#0c1329); border:2px solid var(--contorno,#080b14); box-shadow:inset 0 0 0 1px var(--borda,#34447d); }',
      '.pad-theme-label { color:var(--ciano,#68e1fd); font:16px/1 var(--fonte-texto,monospace); white-space:nowrap; }',
      '.pad-theme-pills { display:inline-flex; flex-wrap:wrap; gap:3px; }',
      '.pad-theme-pill { min-height:30px; padding:3px 8px; border:2px solid var(--contorno,#080b14); border-radius:0; background:var(--painel,#18203c); color:var(--texto,#f7f9ff); font:16px/1 var(--fonte-texto,monospace); box-shadow:inset 0 0 0 1px var(--borda,#34447d), 2px 2px 0 var(--contorno,#080b14); cursor:pointer; touch-action:manipulation; }',
      '.pad-theme-pill[aria-pressed="true"] { background:var(--ouro,#f5c84c); color:var(--sobre-ouro,#080b14); font-weight:700; box-shadow:inset 0 -2px 0 var(--ouro-escuro,#b98712), 2px 2px 0 var(--contorno,#080b14); }',
      '.pad-theme-pill:hover, .pad-theme-pill:focus-visible { outline:2px solid var(--luz-amarela,#ffe37a); }',
      '.pad-hud-theme-btn { color:var(--luz-amarela,#ffe37a) !important; }',
    ].join('\n');
    document.head.append(style);
  }
}

export function padArt(action, kind = 'xbox360', labelTheme = 'auto', caption) {
  ensureArtStyles();
  const root = document.createElement('span');
  root.className = 'kh-pad-art';
  root.setAttribute('aria-hidden', 'true');
  const resolvedTheme = resolveLabelTheme(labelTheme, kind);
  root.dataset.labelTheme = resolvedTheme;
  root.setPressed = value => root.classList.toggle('is-pressed', Boolean(value));

  const id = { l3: 'ls', r3: 'rs' }[action] || action;
  const directional = id.startsWith('dpad_');

  if (resolvedTheme === 'nintendo' || resolvedTheme === 'pixel16') {
    if (id === 'dpad' || directional) {
      const base = makeProceduralCanvas(21, 21, ctx => drawPixelDpad(ctx, 21, resolvedTheme, null));
      root.append(base);
      const pieces = [];
      for (const dir of Object.keys(directions)) {
        const pressed = makeProceduralCanvas(21, 21, ctx => drawPixelDpad(ctx, 21, resolvedTheme, dir));
        pressed.hidden = true;
        root.append(pressed);
        pieces.push({ key: dir, pressed });
      }
      root.setDpad = (values = {}) => {
        for (const { key, pressed } of pieces) {
          const active = Boolean(values[key]) || id === 'dpad_' + key;
          pressed.hidden = !active;
        }
      };
      root.setDpad();
      return root;
    }

    if (id === 'ls_base' || id === 'rs_base') {
      const side = id.slice(0, 2);
      root.append(makeProceduralCanvas(22, 22, ctx => drawPixelStickBase(ctx, 22, resolvedTheme, side)));
      return root;
    }

    if (id === 'ls' || id === 'rs') {
      const up = makeProceduralCanvas(20, 20, ctx => drawPixelStickCap(ctx, 20, resolvedTheme, id, false), 'kh-art-up');
      const dn = makeProceduralCanvas(20, 20, ctx => drawPixelStickCap(ctx, 20, resolvedTheme, id, true), 'kh-art-down');
      root.append(up, dn);
      return root;
    }

    const spec = PROCEDURAL_FACE[resolvedTheme]?.[id];
    const faceSpec = spec && caption ? {...spec, glyph:caption} : spec;
    if (faceSpec) {
      const up = makeProceduralCanvas(24, 24, ctx => drawPixelOctagonButton(ctx, 24, faceSpec, false), 'kh-art-up');
      const dn = makeProceduralCanvas(24, 24, ctx => drawPixelOctagonButton(ctx, 24, faceSpec, true), 'kh-art-down');
      root.append(up, dn);
      return root;
    }

    const bar = PROCEDURAL_BAR[resolvedTheme]?.[id];
    const barSpec = bar && caption ? {...bar,text:caption.startsWith('Agitar')?'~':caption} : bar;
    if (barSpec) {
      const up = makeProceduralCanvas(barSpec.w, barSpec.h, ctx => drawPixelBarButton(ctx, barSpec, false), 'kh-art-up');
      const dn = makeProceduralCanvas(barSpec.w, barSpec.h, ctx => drawPixelBarButton(ctx, barSpec, true), 'kh-art-down');
      root.append(up, dn);
      return root;
    }
  }

  const isSony = resolvedTheme === 'ps';
  const spriteKind = isSony ? 'ds4' : 'xbox360';
  const model = isSony ? ds4 : xbox;
  const shape = model[directional ? 'dpad' : id];
  if (!shape) return root;
  const [name] = shape;
  if (id === 'dpad' || directional) {
    const pieces = [];
    if (!isSony) root.append(frame(spriteKind, shape, name));
    for (const [key, label] of Object.entries(directions)) {
      const base = 'dpad_' + label;
      const idle = isSony ? frame(spriteKind, shape, base + '_solto') : null;
      const pressed = frame(spriteKind, shape, base + (isSony ? '_apertado' : ''));
      if (idle) root.append(idle);
      root.append(pressed);
      pieces.push({ key, idle, pressed });
    }
    root.setDpad = (values = {}) => {
      for (const { key, idle, pressed } of pieces) {
        const active = Boolean(values[key]) || id === 'dpad_' + key;
        if (idle) idle.hidden = active;
        pressed.hidden = !active;
      }
    };
    root.setDpad();
  } else if (id.endsWith('_base')) {
    root.append(frame(spriteKind, shape, name));
  } else {
    const trigger = id === 'lt' || id === 'rt';
    const idle = frame(spriteKind, shape, name + (trigger ? '_fundo' : '_solto'));
    if (!trigger) idle.className = 'kh-art-up';
    root.append(idle, frame(spriteKind, shape, name + (trigger ? '_cheio' : '_apertado'), true));
  }
  return root;
}
