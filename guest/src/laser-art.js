// Catálogo compartilhado com o projetor Win32. A rede só leva o identificador.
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

export const RAINBOW_COLOR = 'rainbow';
export const TACTICAL_BRUSHES = Object.freeze(['fino', 'marca', 'neon']);
export const TACTICAL_SIZES = Object.freeze(['sm', 'md', 'lg']);

export function isValidHexColor(v) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function normalizeTacticalColor(v, fallback = 'amarelo') {
  if (typeof v === 'string') {
    const clean = v.trim().toLowerCase();
    if (clean === RAINBOW_COLOR) return RAINBOW_COLOR;
    if (Object.hasOwn(LASER_HEX, clean)) return clean;
    if (isValidHexColor(clean)) return clean;
  }
  if (typeof fallback === 'string') {
    const cleanFb = fallback.trim().toLowerCase();
    if (cleanFb === RAINBOW_COLOR || Object.hasOwn(LASER_HEX, cleanFb) || isValidHexColor(cleanFb)) {
      return cleanFb;
    }
  }
  return 'amarelo';
}

export function normalizeTacticalBrush(v, fallback = 'fino') {
  if (typeof v === 'string') {
    const clean = v.trim().toLowerCase();
    if (TACTICAL_BRUSHES.includes(clean)) return clean;
  }
  return TACTICAL_BRUSHES.includes(fallback) ? fallback : 'fino';
}

export function normalizeTacticalSize(v, fallback = 'md') {
  if (typeof v === 'string') {
    const clean = v.trim().toLowerCase();
    if (TACTICAL_SIZES.includes(clean)) return clean;
  }
  return TACTICAL_SIZES.includes(fallback) ? fallback : 'md';
}

function hexByte(n) {
  const clamped = Math.max(0, Math.min(255, Math.round(n)));
  return clamped.toString(16).padStart(2, '0');
}

/**
 * Arco-íris neon suave (S=100%, L=62%, ciclo ~2,4s) com alto contraste sobre jogos e vídeos escuros.
 */
export function rainbowHexAt(ms = Date.now(), phaseOffsetDeg = 0) {
  const t = Number.isFinite(ms) ? ms : Date.now();
  const offset = Number.isFinite(phaseOffsetDeg) ? phaseOffsetDeg : 0;
  const hue = ((((t / 2400) * 360 + offset) % 360) + 360) % 360;
  const s = 1;
  const l = 0.62;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0, g1 = 0, b1 = 0;
  if (hue < 60) { r1 = c; g1 = x; }
  else if (hue < 120) { r1 = x; g1 = c; }
  else if (hue < 180) { g1 = c; b1 = x; }
  else if (hue < 240) { g1 = x; b1 = c; }
  else if (hue < 300) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  return `#${hexByte((r1 + m) * 255)}${hexByte((g1 + m) * 255)}${hexByte((b1 + m) * 255)}`;
}

export function resolveTacticalHex(color, nowMs = Date.now(), phaseOffsetDeg = 0) {
  if (color === RAINBOW_COLOR) return rainbowHexAt(nowMs, phaseOffsetDeg);
  if (typeof color === 'string') {
    const clean = color.trim().toLowerCase();
    if (clean === RAINBOW_COLOR) return rainbowHexAt(nowMs, phaseOffsetDeg);
    if (Object.hasOwn(LASER_HEX, clean)) return LASER_HEX[clean];
    if (isValidHexColor(clean)) return clean;
  }
  return LASER_HEX.amarelo;
}

export const laserNames = Object.freeze({
  coracao:'Coração', estrela:'Estrela', fantasma:'Fantasma', gato:'Gatinho',
  diamante:'Cristal', coroa:'Coroa', mira:'Mira', espada:'Espada',
  planeta:'Planeta', lua:'Lua', coelho:'Coelhinho', chama:'Chama',
  ponto:'Ponto simples', colecao:'Minha coleção'
});
export const validTip = tip => typeof tip === 'string' && Object.hasOwn(laserNames, tip);

const BRUSH_LABELS = Object.freeze({
  fino: 'Fino',
  marca: 'Marca-Texto',
  neon: 'Neon',
});
const BRUSH_TITLES = Object.freeze({
  fino: 'Traço fino 16-bit com contorno nítido',
  marca: 'Marca-texto largo e translúcido para destacar menus e textos',
  neon: 'Giz neon luminoso com brilho interno',
});
const SIZE_LABELS = Object.freeze({
  sm: 'P',
  md: 'M',
  lg: 'G',
});
const SIZE_NAMES = Object.freeze({
  sm: 'Pequeno',
  md: 'Médio',
  lg: 'Grande',
});
const SIZE_TITLES = Object.freeze({
  sm: 'Tamanho P — lápis fino, texto compacto e laser menor',
  md: 'Tamanho M — tamanho padrão equilibrado',
  lg: 'Tamanho G — lápis grosso, texto grande e laser amplo',
});
const MAX_CUSTOM_COLORS = 6;
const MAX_TILE_CACHE = 96;

const accents = {lilas:'Lilás',pessego:'Pêssego'};
const swatchLabel = key => {
  if (key === RAINBOW_COLOR) return 'Arco-Íris Neon';
  if (isValidHexColor(key)) return key.toUpperCase();
  return accents[key] || key.charAt(0).toUpperCase()+key.slice(1);
};
let sprites;
const cache = new Map();

export function drawLaserArt(ctx,x,y,tip,hex,sizePx = 30) {
  if (!validTip(tip) || !sprites?.[tip] || !ctx.drawImage) return false;
  const cleanHex = isValidHexColor(hex) ? hex.toLowerCase() : '#ffd23c';
  const key = tip + cleanHex;
  let tile = cache.get(key);
  if (!tile) {
    if (cache.size >= MAX_TILE_CACHE) {
      cache.delete(cache.keys().next().value);
    }
    const palette = {k:'#100e2b', w:'#fff', h:'#ffefbd', p:'#ff83ab', y:'#ffb932', r:'#643082', a:cleanHex};
    tile = document.createElement('canvas');
    tile.width = tile.height = 15;
    const c = tile.getContext('2d');
    sprites[tip].forEach((row,j) => {
      for (let i=0;i<row.length;i++) {
        if (!palette[row[i]]) continue;
        c.fillStyle=palette[row[i]];
        c.fillRect(i,j,1,1);
      }
    });
    cache.set(key,tile);
  }
  const drawSize = Number.isFinite(sizePx) && sizePx > 0 ? Math.round(sizePx) : 30;
  const half = Math.round(drawSize / 2);
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(tile,Math.round(x)-half,Math.round(y)-half,drawSize,drawSize);
  ctx.restore();
  return true;
}

export function mountLaserPalette({colors = LASER_HEX, overlay, button, onColor, onBrush, onSize, onChange} = {}) {
  const paletteColors = colors && typeof colors === 'object' ? colors : LASER_HEX;
  const make = (tag,parent,text='') => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  if (typeof document !== 'undefined' && document.head) {
    const cssHref = new URL('./laser-art.css?v=192',import.meta.url).href;
    const existingLink = Array.from(document.head.querySelectorAll('link[rel="stylesheet"]'))
      .some(l => l.href === cssHref);
    if (!existingLink) {
      const css = make('link',document.head);
      css.rel='stylesheet';
      css.href=cssHref;
    }
  }
  let tip = 'colecao';
  let color = 'amarelo';
  let brush = 'fino';
  let size = 'md';
  let customColors = [];
  let rainbowPreviewTimer = null;
  const store = 'kami.laser.v1';

  const isAcceptedColor = (id) => {
    if (typeof id !== 'string') return false;
    const clean = id.trim().toLowerCase();
    return clean === RAINBOW_COLOR || Object.hasOwn(paletteColors, clean) || isValidHexColor(clean);
  };

  try {
    const saved = JSON.parse(localStorage.getItem(store));
    if (validTip(saved?.tip)) tip = saved.tip;
    if (isAcceptedColor(saved?.color)) color = saved.color.trim().toLowerCase();
    if (TACTICAL_BRUSHES.includes(saved?.brush)) brush = saved.brush;
    if (TACTICAL_SIZES.includes(saved?.size)) size = saved.size;
    if (Array.isArray(saved?.customColors)) {
      const seen = new Set();
      customColors = saved.customColors
        .map(v => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
        .filter(v => isValidHexColor(v) && !seen.has(v) && (seen.add(v), true))
        .slice(0, MAX_CUSTOM_COLORS);
    }
  } catch {}

  const dialog = make('dialog',document.body);
  dialog.className='laser-palette';
  dialog.setAttribute('aria-label','Laser, pincel e texto');
  const header=make('header',dialog);
  make('strong',header,'Laser, pincel e texto');
  const close=make('button',header,'Fechar ×');
  close.type='button';
  close.onclick=()=>dialog.close();
  dialog.onclick=e=>{ if(e.target===dialog) {
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) dialog.close();
  }};

  // 1. Cores (18 predefinidas + Arco-Íris Neon + qualquer cor #RRGGBB + até 6 salvas)
  const subtitle=make('div',dialog);
  const inks=make('div',dialog);
  inks.className='laser-inks';
  const options=[];
  for (const [id,hex] of Object.entries(paletteColors)) {
    const b=make('button',inks);
    b.type='button';
    b.title=swatchLabel(id);
    b.setAttribute('aria-label',b.title);
    b.dataset.color=id;
    b.style.setProperty('--ink',hex);
    b.onclick=()=>selectColor(id);
    options.push([b,id]);
  }

  const colorTools = make('div', dialog);
  colorTools.className = 'laser-color-tools';

  const rainbowBtn = make('button', colorTools);
  rainbowBtn.type = 'button';
  rainbowBtn.className = 'laser-rainbow-btn';
  rainbowBtn.dataset.color = RAINBOW_COLOR;
  rainbowBtn.title = 'Neon Arco-Íris dinâmico para laser, desenho e texto';
  rainbowBtn.setAttribute('aria-label', 'Cor Arco-Íris Neon');
  const rainbowLabel = make('span', rainbowBtn, '🌈 Arco-Íris');
  rainbowLabel.className = 'laser-rainbow-label';
  rainbowBtn.onclick = () => selectColor(RAINBOW_COLOR);

  const pickerWrap = make('label', colorTools);
  pickerWrap.className = 'laser-picker-btn';
  pickerWrap.title = 'Escolher qualquer cor personalizada (#RRGGBB)';
  const colorInput = make('input', pickerWrap);
  colorInput.type = 'color';
  colorInput.className = 'laser-color-input';
  colorInput.value = isValidHexColor(color) ? color : (paletteColors[color] || '#ffd23c');
  colorInput.setAttribute('aria-label', 'Qualquer cor');
  make('span', pickerWrap, 'Qualquer cor');
  colorInput.addEventListener('input', () => {
    selectColor(colorInput.value, { saveCustom: false });
  });
  colorInput.addEventListener('change', () => {
    selectColor(colorInput.value, { saveCustom: true });
  });

  const customRow = make('div', dialog);
  customRow.className = 'laser-custom-row';
  const customCaption = make('span', customRow, 'Salvas:');
  customCaption.className = 'laser-custom-caption';
  const customSwatches = make('div', customRow);
  customSwatches.className = 'laser-custom-swatches';

  // 2. Pincel (Fino | Marca-Texto | Neon)
  const brushCaption = make('div', dialog);
  const brushesEl = make('div', dialog);
  brushesEl.className = 'laser-brushes';
  const brushButtons = [];
  for (const id of TACTICAL_BRUSHES) {
    const b = make('button', brushesEl);
    b.type = 'button';
    b.dataset.brush = id;
    b.title = BRUSH_TITLES[id];
    b.setAttribute('aria-label', `Pincel ${BRUSH_LABELS[id]}`);
    const swatch = make('span', b);
    swatch.className = `laser-brush-preview is-${id}`;
    swatch.setAttribute('aria-hidden', 'true');
    make('span', b, BRUSH_LABELS[id]);
    b.onclick = () => setBrush(id);
    brushButtons.push([b, id]);
  }

  // 3. Tamanho (P | M | G)
  const sizeCaption = make('div', dialog);
  const sizesEl = make('div', dialog);
  sizesEl.className = 'laser-sizes';
  const sizeButtons = [];
  for (const id of TACTICAL_SIZES) {
    const b = make('button', sizesEl);
    b.type = 'button';
    b.dataset.size = id;
    b.title = SIZE_TITLES[id];
    b.setAttribute('aria-label', `Tamanho ${SIZE_NAMES[id]} (${SIZE_LABELS[id]})`);
    const dot = make('span', b);
    dot.className = `laser-size-dot is-${id}`;
    dot.setAttribute('aria-hidden', 'true');
    make('span', b, SIZE_LABELS[id]);
    b.onclick = () => setSize(id);
    sizeButtons.push([b, id]);
  }

  // 4. Ponta do laser
  const caption=make('div',dialog);
  const tips=make('div',dialog);
  tips.className='laser-icons';
  for (const [id,label] of Object.entries(laserNames)) {
    const b=make('button',tips);
    b.type='button';
    b.title=label;
    b.setAttribute('aria-label',label);
    b.dataset.tip=id;
    if (id==='colecao'||id==='ponto') b.textContent=label;
    else {
      const canvas=make('canvas',b);
      canvas.width=canvas.height=32;
      canvas.setAttribute('aria-hidden','true');
    }
    b.onclick=()=>setTip(id);
  }

  function currentPreviewHex() {
    if (color === RAINBOW_COLOR) return rainbowHexAt(Date.now());
    if (Object.hasOwn(paletteColors, color)) return paletteColors[color];
    if (isValidHexColor(color)) return color;
    return LASER_HEX.amarelo;
  }

  function renderCustomSwatches() {
    customSwatches.replaceChildren();
    customRow.hidden = customColors.length === 0;
    for (const hex of customColors) {
      const b = make('button', customSwatches);
      b.type = 'button';
      b.className = 'laser-custom-swatch';
      b.dataset.color = hex;
      b.title = `Cor salva ${hex.toUpperCase()}`;
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-pressed', String(color === hex));
      b.style.setProperty('--ink', hex);
      b.onclick = () => selectColor(hex, { saveCustom: false });
    }
  }

  function renderTipPreviews(hex) {
    for (const b of tips.children) {
      b.setAttribute('aria-pressed',String(tip===b.dataset.tip));
      const ctx=b.firstElementChild?.getContext('2d');
      if (ctx) {
        ctx.clearRect(0,0,32,32);
        drawLaserArt(ctx,16,16,b.dataset.tip,hex,30);
      }
    }
  }

  function stopRainbowPreview() {
    if (rainbowPreviewTimer) {
      clearInterval(rainbowPreviewTimer);
      rainbowPreviewTimer = null;
    }
  }

  function syncRainbowPreview() {
    if (dialog.open && color === RAINBOW_COLOR) {
      if (!rainbowPreviewTimer) {
        rainbowPreviewTimer = setInterval(() => {
          if (!dialog.open || color !== RAINBOW_COLOR) return stopRainbowPreview();
          const hex = rainbowHexAt(Date.now());
          dialog.style.setProperty('--laser-active-hex', hex);
          renderTipPreviews(hex);
        }, 180);
      }
    } else {
      stopRainbowPreview();
    }
  }

  function persist() {
    try {
      localStorage.setItem(store, JSON.stringify({ tip, color, brush, size, customColors }));
    } catch {}
  }

  function emitChange() {
    onChange?.({ color, tip, brush, size });
  }

  function refresh() {
    const hex = currentPreviewHex();
    const isRainbow = color === RAINBOW_COLOR;
    dialog.style.setProperty('--laser-active-hex', hex);
    dialog.dataset.rainbow = isRainbow ? 'true' : 'false';
    subtitle.textContent = 'Tinta  ·  ' + swatchLabel(color);
    brushCaption.textContent = 'Pincel  ·  ' + BRUSH_LABELS[brush];
    sizeCaption.textContent = 'Tamanho  ·  ' + SIZE_NAMES[size] + ' (' + SIZE_LABELS[size] + ')';
    caption.textContent = 'Ponta do laser  ·  ' + laserNames[tip];

    for (const [b,id] of options) b.setAttribute('aria-pressed',String(color===id));
    rainbowBtn.setAttribute('aria-pressed', String(isRainbow));
    if (isValidHexColor(hex)) colorInput.value = hex.toLowerCase();
    renderCustomSwatches();

    for (const [b,id] of brushButtons) b.setAttribute('aria-pressed', String(brush === id));
    for (const [b,id] of sizeButtons) b.setAttribute('aria-pressed', String(size === id));
    renderTipPreviews(hex);

    if (button) {
      button.style?.setProperty?.('--laser-color', isRainbow ? '#ff3dff' : hex);
      button.classList?.toggle?.('is-rainbow', isRainbow);
      if (button.dataset) button.dataset.laserRainbow = isRainbow ? 'true' : 'false';
      button.title = `Cor, pincel e ponta · ${swatchLabel(color)} · ${BRUSH_LABELS[brush]} · ${SIZE_LABELS[size]} · ${laserNames[tip]}`;
      button.setAttribute?.('aria-label', button.title);
    }
    syncRainbowPreview();
    persist();
  }

  function rememberCustomColor(hex) {
    const clean = hex.toLowerCase();
    customColors = [clean, ...customColors.filter(c => c !== clean)].slice(0, MAX_CUSTOM_COLORS);
  }

  function selectColor(id, { saveCustom = false } = {}) {
    if (!isAcceptedColor(id)) return color;
    const clean = id.trim().toLowerCase();
    color = clean;
    if (saveCustom && isValidHexColor(clean)) {
      rememberCustomColor(clean);
    }
    if (typeof onColor === 'function') onColor(clean);
    else overlay?.setColor?.(clean);
    refresh();
    emitChange();
    return color;
  }

  function setTip(nextTip) {
    if (!validTip(nextTip)) return tip;
    tip = nextTip;
    overlay?.setTip?.(tip);
    refresh();
    emitChange();
    return tip;
  }

  function setBrush(nextBrush) {
    if (typeof nextBrush !== 'string') return brush;
    const clean = nextBrush.trim().toLowerCase();
    if (!TACTICAL_BRUSHES.includes(clean)) return brush;
    brush = clean;
    overlay?.setBrush?.(brush);
    onBrush?.(brush);
    refresh();
    emitChange();
    return brush;
  }

  function setSize(nextSize) {
    if (typeof nextSize !== 'string') return size;
    const clean = nextSize.trim().toLowerCase();
    if (!TACTICAL_SIZES.includes(clean)) return size;
    size = clean;
    overlay?.setSize?.(size);
    onSize?.(size);
    refresh();
    emitChange();
    return size;
  }

  dialog.addEventListener('close', stopRainbowPreview);

  function open() {
    if (dialog.open) return;
    (document.fullscreenElement||document.body).append(dialog);
    dialog.showModal();
    syncRainbowPreview();
  }

  button?.addEventListener?.('click',open);
  overlay?.setTip?.(tip);
  overlay?.setBrush?.(brush);
  overlay?.setSize?.(size);
  selectColor(color);

  fetch(new URL('./laser-tips.json?v=192',import.meta.url)).then(r=>r.json()).then(data=>{
    sprites=data;
    refresh();
  }).catch(()=>{
    for (const b of tips.children) if (b.firstElementChild) b.textContent=b.title;
    caption.textContent='Arte indisponível · usando ponto de luz';
  });

  return {
    open,
    close: () => dialog.close(),
    selectColor,
    setColor: selectColor,
    color: () => color,
    tip: () => tip,
    setTip,
    brush: () => brush,
    setBrush,
    size: () => size,
    setSize,
    customColors: () => [...customColors],
  };
}
