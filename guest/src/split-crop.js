// Feature #1 — Split-Screen em Tela Cheia Individual / Modo Recorte de Jogador (KamiHub v1.6.0)
// Permite que cada jogador recorte a sua própria janela de split-screen (RE5, 2P, 4P ou livre)
// em 100% da tela via GPU CSS transform, sem interferir no zoom do Kami-Control quando zoom == 1.

export const SPLIT_PRESETS = Object.freeze({
  full: Object.freeze({
    id: 'full',
    label: 'Tela Inteira',
    shortLabel: 'Tela Inteira',
    group: 'base',
    rect: null,
  }),
  're5-p1': Object.freeze({
    id: 're5-p1',
    label: 'RE5 J1 (Chris · Sup-Esq)',
    shortLabel: 'RE5 J1',
    group: 're5',
    rect: Object.freeze({ x: 0, y: 0, w: 0.56, h: 0.56 }),
  }),
  're5-p2': Object.freeze({
    id: 're5-p2',
    label: 'RE5 J2 (Sheva · Inf-Dir)',
    shortLabel: 'RE5 J2',
    group: 're5',
    rect: Object.freeze({ x: 0.44, y: 0.44, w: 0.56, h: 0.56 }),
  }),
  top: Object.freeze({
    id: 'top',
    label: '2P Metade de Cima',
    shortLabel: '2P Cima',
    group: '2p',
    rect: Object.freeze({ x: 0, y: 0, w: 1, h: 0.5 }),
  }),
  bottom: Object.freeze({
    id: 'bottom',
    label: '2P Metade de Baixo',
    shortLabel: '2P Baixo',
    group: '2p',
    rect: Object.freeze({ x: 0, y: 0.5, w: 1, h: 0.5 }),
  }),
  left: Object.freeze({
    id: 'left',
    label: '2P Esquerda',
    shortLabel: '2P Esq',
    group: '2p',
    rect: Object.freeze({ x: 0, y: 0, w: 0.5, h: 1 }),
  }),
  right: Object.freeze({
    id: 'right',
    label: '2P Direita',
    shortLabel: '2P Dir',
    group: '2p',
    rect: Object.freeze({ x: 0.5, y: 0, w: 0.5, h: 1 }),
  }),
  q1: Object.freeze({
    id: 'q1',
    label: '4P Q1 (Sup-Esq)',
    shortLabel: '4P Q1',
    group: '4p',
    rect: Object.freeze({ x: 0, y: 0, w: 0.5, h: 0.5 }),
  }),
  q2: Object.freeze({
    id: 'q2',
    label: '4P Q2 (Sup-Dir)',
    shortLabel: '4P Q2',
    group: '4p',
    rect: Object.freeze({ x: 0.5, y: 0, w: 0.5, h: 0.5 }),
  }),
  q3: Object.freeze({
    id: 'q3',
    label: '4P Q3 (Inf-Esq)',
    shortLabel: '4P Q3',
    group: '4p',
    rect: Object.freeze({ x: 0, y: 0.5, w: 0.5, h: 0.5 }),
  }),
  q4: Object.freeze({
    id: 'q4',
    label: '4P Q4 (Inf-Dir)',
    shortLabel: '4P Q4',
    group: '4p',
    rect: Object.freeze({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }),
  }),
  custom: Object.freeze({
    id: 'custom',
    label: 'Recorte Livre (Ajustável)',
    shortLabel: 'Livre',
    group: 'custom',
    rect: null,
  }),
});

const DEFAULT_CUSTOM_RECT = Object.freeze({ x: 0, y: 0, w: 0.56, h: 0.56 });
const MIN_CUSTOM_SPAN = 0.1;

function clamp(n, min, max) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clamp01(n) {
  return clamp(n, 0, 1);
}

function sanitizeCropRect(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (
    !Number.isFinite(raw.x) ||
    !Number.isFinite(raw.y) ||
    !Number.isFinite(raw.w) ||
    !Number.isFinite(raw.h)
  ) {
    return null;
  }
  if (raw.w <= 0 || raw.h <= 0) return null;
  const x = clamp01(raw.x);
  const y = clamp01(raw.y);
  const w = clamp(raw.w, 0, 1 - x);
  const h = clamp(raw.h, 0, 1 - y);
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

function sanitizeCustomRect(raw) {
  const base = sanitizeCropRect(raw);
  if (!base) return { ...DEFAULT_CUSTOM_RECT };
  const w = clamp(base.w, MIN_CUSTOM_SPAN, 1);
  const h = clamp(base.h, MIN_CUSTOM_SPAN, 1);
  const x = clamp(base.x, 0, 1 - w);
  const y = clamp(base.y, 0, 1 - h);
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };
}

/**
 * Compõe o recorte adaptativo vindo do host (`baseCrop`) com o recorte local
 * do jogador (`userCrop`), garantindo clamping seguro em `[0..1]`.
 */
export function composeCropRect(baseCrop, userCrop) {
  const base = sanitizeCropRect(baseCrop);
  const user = sanitizeCropRect(userCrop);
  if (!base && !user) return null;
  if (!base) return user;
  if (!user) return base;
  const x = clamp01(base.x + user.x * base.w);
  const y = clamp01(base.y + user.y * base.h);
  const w = clamp(base.w * user.w, 0, 1 - x);
  const h = clamp(base.h * user.h, 0, 1 - y);
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

/**
 * Calcula o transform de GPU (`translate` + `scale` em torno de `center center`)
 * e `clip-path` para que a sub-região normalizada `{ x, y, w, h }` do vídeo
 * preencha o palco com precisão.
 *
 * Usar `transform-origin: center center` garante convivência limpa com o zoom
 * do Kami-Control (que também usa `center center` e zera `style.transform` em zoom == 1).
 */
export function computeCropTransform(crop, stageW, stageH, videoW, videoH, fillMode = 'contain') {
  const identity = {
    active: false,
    scaleX: 1,
    scaleY: 1,
    translateX: 0,
    translateY: 0,
    origin: 'center center',
    transform: '',
    clipPath: '',
  };

  const rect = sanitizeCropRect(crop);
  if (!rect) return identity;
  if (!Number.isFinite(stageW) || !Number.isFinite(stageH) || stageW <= 0 || stageH <= 0) {
    return identity;
  }

  const mode = fillMode === 'cover' ? 'cover' : fillMode === 'stretch' || fillMode === 'fill' ? 'stretch' : 'contain';
  const isFullRect =
    rect.x <= 0.0001 &&
    rect.y <= 0.0001 &&
    rect.w >= 0.9999 &&
    rect.h >= 0.9999;
  if (isFullRect && mode === 'contain') {
    return identity;
  }

  const vw = Number.isFinite(videoW) && videoW > 0 ? videoW : stageW;
  const vh = Number.isFinite(videoH) && videoH > 0 ? videoH : stageH;

  const stageRatio = stageW / stageH;
  const vidRatio = vw / vh;
  let renW = stageW;
  let renH = stageH;
  let ox = 0;
  let oy = 0;
  if (vidRatio > stageRatio) {
    renH = stageW / vidRatio;
    oy = (stageH - renH) / 2;
  } else if (vidRatio < stageRatio) {
    renW = stageH * vidRatio;
    ox = (stageW - renW) / 2;
  }

  const cropX = ox + rect.x * renW;
  const cropY = oy + rect.y * renH;
  const cropW = Math.max(1, rect.w * renW);
  const cropH = Math.max(1, rect.h * renH);
  const cropCx = cropX + cropW / 2;
  const cropCy = cropY + cropH / 2;

  let scaleX = 1;
  let scaleY = 1;
  if (mode === 'cover') {
    const s = Math.max(stageW / cropW, stageH / cropH);
    scaleX = s;
    scaleY = s;
  } else if (mode === 'stretch') {
    scaleX = stageW / cropW;
    scaleY = stageH / cropH;
  } else {
    const s = Math.min(stageW / cropW, stageH / cropH);
    scaleX = s;
    scaleY = s;
  }

  const translateX = (stageW / 2 - cropCx) * scaleX;
  const translateY = (stageH / 2 - cropCy) * scaleY;

  const insetTop = clamp((cropY / stageH) * 100, 0, 100);
  const insetLeft = clamp((cropX / stageW) * 100, 0, 100);
  const insetRight = clamp(((stageW - (cropX + cropW)) / stageW) * 100, 0, 100);
  const insetBottom = clamp(((stageH - (cropY + cropH)) / stageH) * 100, 0, 100);

  const txStr = `${translateX.toFixed(2)}px`;
  const tyStr = `${translateY.toFixed(2)}px`;
  const sxStr = scaleX.toFixed(5);
  const syStr = scaleY.toFixed(5);

  return {
    active: true,
    scaleX,
    scaleY,
    translateX,
    translateY,
    origin: 'center center',
    transform: `translate(${txStr}, ${tyStr}) scale(${sxStr}, ${syStr})`,
    clipPath: `inset(${insetTop.toFixed(3)}% ${insetRight.toFixed(3)}% ${insetBottom.toFixed(3)}% ${insetLeft.toFixed(3)}%)`,
  };
}

function readStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function createSplitCropController({
  stage = null,
  getVideo = () => null,
  getBaseCrop = () => null,
  onChange = null,
  notify = null,
  storageKey = 'kh.splitCrop.v1',
} = {}) {
  const saved = readStorage(storageKey);
  let preset = saved?.preset && Object.prototype.hasOwnProperty.call(SPLIT_PRESETS, saved.preset)
    ? saved.preset
    : 'full';
  let fillMode = saved?.fillMode === 'cover' ? 'cover' : 'contain';
  let customRect = sanitizeCustomRect(saved?.customRect);
  let peekFull = false;
  let boundVideo = null;
  let boundParent = null;
  let destroyed = false;

  const panelUpdaters = new Set();

  function persist() {
    writeStorage(storageKey, {
      preset,
      fillMode,
      customRect,
    });
  }

  function getConfiguredRect() {
    if (preset === 'full') return null;
    if (preset === 'custom') return { ...customRect };
    const entry = SPLIT_PRESETS[preset];
    return entry?.rect ? { ...entry.rect } : null;
  }

  function getUserCrop() {
    if (peekFull) return null;
    return getConfiguredRect();
  }

  function getEffectiveCrop() {
    const base = typeof getBaseCrop === 'function' ? getBaseCrop() : null;
    return composeCropRect(base, getUserCrop());
  }

  function getState() {
    const configuredRect = getConfiguredRect();
    const userCrop = getUserCrop();
    const meta = SPLIT_PRESETS[preset] || SPLIT_PRESETS.full;
    return {
      preset,
      label: meta.label,
      shortLabel: meta.shortLabel,
      fillMode,
      peekFull,
      isActive: Boolean(userCrop),
      isConfigured: preset !== 'full',
      customRect: { ...customRect },
      configuredRect,
      userCrop,
      effectiveCrop: getEffectiveCrop(),
    };
  }

  // -------------------- Pílula flutuante 16-bit de espiar tela inteira --------------------

  let peekPill = null;
  let peekLabelEl = null;
  let peekToggleBtn = null;
  let peekResetBtn = null;

  if (stage && typeof document !== 'undefined') {
    peekPill = document.createElement('div');
    peekPill.id = 'kh-crop-peek-pill';
    peekPill.className = 'kh-crop-peek-pill';
    peekPill.hidden = true;
    peekPill.setAttribute('role', 'region');
    peekPill.setAttribute('aria-label', 'Recorte de tela dividida ativo');

    peekLabelEl = document.createElement('span');
    peekLabelEl.className = 'kh-crop-peek-label';

    peekToggleBtn = document.createElement('button');
    peekToggleBtn.type = 'button';
    peekToggleBtn.className = 'kh-crop-peek-btn';
    peekToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePeekFull();
    });

    peekResetBtn = document.createElement('button');
    peekResetBtn.type = 'button';
    peekResetBtn.className = 'kh-crop-peek-close';
    peekResetBtn.textContent = '×';
    peekResetBtn.title = 'Desativar recorte e voltar à tela inteira';
    peekResetBtn.setAttribute('aria-label', 'Desativar recorte');
    peekResetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      reset();
    });

    const stopEvt = (e) => e.stopPropagation();
    peekPill.addEventListener('pointerdown', stopEvt);
    peekPill.addEventListener('mousedown', stopEvt);
    peekPill.addEventListener('touchstart', stopEvt, { passive: true });

    peekPill.append(peekLabelEl, peekToggleBtn, peekResetBtn);
    stage.append(peekPill);
  }

  function updatePeekPill() {
    if (!peekPill) return;
    if (preset === 'full') {
      peekPill.hidden = true;
      peekPill.classList.remove('is-peeking');
      return;
    }
    const meta = SPLIT_PRESETS[preset] || SPLIT_PRESETS.custom;
    peekPill.hidden = false;
    peekPill.classList.toggle('is-peeking', peekFull);
    if (peekFull) {
      peekLabelEl.textContent = `👁 Tela Toda (${meta.shortLabel})`;
      peekToggleBtn.textContent = '✂ Voltar Recorte';
      peekToggleBtn.title = 'Voltar para o seu recorte de jogador';
    } else {
      peekLabelEl.textContent = `✂ ${meta.shortLabel}`;
      peekToggleBtn.textContent = '👁 Ver Tela Toda';
      peekToggleBtn.title = 'Espiar tela inteira em 1 toque (menus/cutscenes)';
    }
  }

  function clearVideoCrop(video) {
    if (!video) return;
    video.classList.remove('kh-crop-video');
    video.style.removeProperty('--kh-crop-tx');
    video.style.removeProperty('--kh-crop-ty');
    video.style.removeProperty('--kh-crop-sx');
    video.style.removeProperty('--kh-crop-sy');
    video.style.removeProperty('--kh-crop-clip');
  }

  function handleVideoMeta() {
    if (!destroyed) apply();
  }

  let resizeObserver = null;

  function rebindVideo(video) {
    if (boundVideo && boundVideo !== video) {
      boundVideo.removeEventListener('loadedmetadata', handleVideoMeta);
      boundVideo.removeEventListener('resize', handleVideoMeta);
      clearVideoCrop(boundVideo);
      if (resizeObserver && boundParent && boundParent !== stage) {
        try { resizeObserver.unobserve(boundParent); } catch {}
      }
      boundVideo = null;
      boundParent = null;
    }
    if (video && boundVideo !== video) {
      boundVideo = video;
      boundVideo.addEventListener('loadedmetadata', handleVideoMeta);
      boundVideo.addEventListener('resize', handleVideoMeta);
      const parent = video.parentElement;
      if (resizeObserver && parent && parent !== stage) {
        boundParent = parent;
        try { resizeObserver.observe(parent); } catch {}
      }
    }
  }

  if (typeof ResizeObserver === 'function' && stage) {
    resizeObserver = new ResizeObserver(() => {
      if (!destroyed) apply();
    });
    try { resizeObserver.observe(stage); } catch {}
  }

  function handleWindowResize() {
    if (!destroyed) apply();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('orientationchange', handleWindowResize);
  }

  function syncPanels() {
    const st = getState();
    for (const fn of [...panelUpdaters]) {
      if (fn(st) === false) {
        panelUpdaters.delete(fn);
      }
    }
  }

  function apply() {
    if (destroyed) return getState();
    const video = typeof getVideo === 'function' ? getVideo() : null;
    rebindVideo(video);

    const crop = getUserCrop();
    if (!video || !crop) {
      if (stage) stage.classList.remove('kh-crop-active');
      if (video) clearVideoCrop(video);
      updatePeekPill();
      syncPanels();
      return getState();
    }

    const boxParent = video.parentElement || stage;
    const stageW = video.offsetWidth || boxParent?.clientWidth || stage?.clientWidth || 0;
    const stageH = video.offsetHeight || boxParent?.clientHeight || stage?.clientHeight || 0;
    const videoW = video.videoWidth || stageW;
    const videoH = video.videoHeight || stageH;

    const tf = computeCropTransform(crop, stageW, stageH, videoW, videoH, fillMode);
    if (!tf.active) {
      if (stage) stage.classList.remove('kh-crop-active');
      clearVideoCrop(video);
    } else {
      video.style.setProperty('--kh-crop-tx', `${tf.translateX.toFixed(2)}px`);
      video.style.setProperty('--kh-crop-ty', `${tf.translateY.toFixed(2)}px`);
      video.style.setProperty('--kh-crop-sx', tf.scaleX.toFixed(5));
      video.style.setProperty('--kh-crop-sy', tf.scaleY.toFixed(5));
      video.style.setProperty('--kh-crop-clip', tf.clipPath);
      video.classList.add('kh-crop-video');
      if (stage) stage.classList.add('kh-crop-active');
    }

    updatePeekPill();
    syncPanels();
    return getState();
  }

  function emitChange() {
    const st = apply();
    onChange?.(st);
    return st;
  }

  function setPreset(id, { silent = false } = {}) {
    if (!Object.prototype.hasOwnProperty.call(SPLIT_PRESETS, id)) return getState();
    if (id === 'custom' && preset !== 'custom' && preset !== 'full') {
      const prevRect = SPLIT_PRESETS[preset]?.rect;
      if (prevRect) customRect = sanitizeCustomRect(prevRect);
    }
    preset = id;
    peekFull = false;
    persist();
    const st = emitChange();
    if (!silent) {
      const meta = SPLIT_PRESETS[id];
      notify?.(id === 'full' ? 'Tela inteira restaurada.' : `✂ Recorte ativo: ${meta.label}`);
    }
    return st;
  }

  function setCustomRect(rect, { silent = true } = {}) {
    customRect = sanitizeCustomRect(rect);
    preset = 'custom';
    peekFull = false;
    persist();
    const st = emitChange();
    if (!silent) {
      notify?.('✂ Recorte livre atualizado.');
    }
    return st;
  }

  function setFillMode(mode) {
    const next = mode === 'cover' ? 'cover' : 'contain';
    if (fillMode === next) return getState();
    fillMode = next;
    persist();
    return emitChange();
  }

  function setPeekFull(flag) {
    const want = Boolean(flag) && preset !== 'full';
    if (peekFull === want) return getState();
    peekFull = want;
    const st = emitChange();
    notify?.(peekFull ? '👁 Espiando tela inteira' : `✂ Voltando ao recorte (${st.shortLabel})`);
    return st;
  }

  function togglePeekFull() {
    return setPeekFull(!peekFull);
  }

  function reset({ silent = false } = {}) {
    preset = 'full';
    fillMode = 'contain';
    peekFull = false;
    persist();
    const st = emitChange();
    if (!silent) notify?.('✂ Recorte desativado (Tela Inteira).');
    return st;
  }

  // -------------------- Painel 16-bit (100% DOM-safe) --------------------

  function buildPanel() {
    const root = document.createElement('section');
    root.className = 'kh-sc-panel';
    root.setAttribute('aria-label', 'Recorte de Tela Dividida');

    const intro = document.createElement('p');
    intro.className = 'kh-sc-intro';
    intro.textContent = 'Recorte sua janela do split-screen em 100% da tela (RE5, 2P, 4P ou ajuste fino).';

    // Prévia visual 16:9 do retângulo recortado
    const previewWrap = document.createElement('div');
    previewWrap.className = 'kh-sc-preview-wrap';

    const previewFrame = document.createElement('div');
    previewFrame.className = 'kh-sc-preview-frame';
    previewFrame.setAttribute('aria-hidden', 'true');

    const previewGridH = document.createElement('span');
    previewGridH.className = 'kh-sc-grid-h';
    const previewGridV = document.createElement('span');
    previewGridV.className = 'kh-sc-grid-v';

    const previewBox = document.createElement('div');
    previewBox.className = 'kh-sc-preview-box';
    const previewTag = document.createElement('span');
    previewTag.className = 'kh-sc-preview-tag';
    previewBox.append(previewTag);
    previewFrame.append(previewGridH, previewGridV, previewBox);

    const previewMeta = document.createElement('div');
    previewMeta.className = 'kh-sc-preview-meta';

    const previewStatus = document.createElement('strong');
    previewStatus.className = 'kh-sc-preview-status';

    const previewCoords = document.createElement('span');
    previewCoords.className = 'kh-sc-preview-coords';

    const peekBtn = document.createElement('button');
    peekBtn.type = 'button';
    peekBtn.className = 'kh-sc-btn kh-sc-btn-sm';
    peekBtn.addEventListener('click', () => togglePeekFull());

    previewMeta.append(previewStatus, previewCoords, peekBtn);
    previewWrap.append(previewFrame, previewMeta);

    // Grade de presets em 1 toque
    const presetsLabel = document.createElement('div');
    presetsLabel.className = 'kh-sc-section-title';
    presetsLabel.textContent = 'Presets em 1 Toque';

    const presetGrid = document.createElement('div');
    presetGrid.className = 'kh-sc-preset-grid';
    const presetButtons = new Map();

    for (const item of Object.values(SPLIT_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-sc-preset-btn';
      if (item.group === 're5') btn.classList.add('is-featured');
      btn.dataset.preset = item.id;
      btn.textContent = item.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => setPreset(item.id));
      presetButtons.set(item.id, btn);
      presetGrid.append(btn);
    }

    // Seletor de proporção: Manter 16:9 vs Preencher Tela
    const modeRow = document.createElement('div');
    modeRow.className = 'kh-sc-mode-row';

    const modeLabel = document.createElement('span');
    modeLabel.className = 'kh-sc-section-title';
    modeLabel.textContent = 'Enquadramento';

    const modeSeg = document.createElement('div');
    modeSeg.className = 'kh-sc-seg';
    modeSeg.setAttribute('role', 'group');
    modeSeg.setAttribute('aria-label', 'Enquadramento do recorte');

    const containBtn = document.createElement('button');
    containBtn.type = 'button';
    containBtn.className = 'kh-sc-seg-btn';
    containBtn.textContent = 'Manter 16:9';
    containBtn.addEventListener('click', () => setFillMode('contain'));

    const coverBtn = document.createElement('button');
    coverBtn.type = 'button';
    coverBtn.className = 'kh-sc-seg-btn';
    coverBtn.textContent = 'Preencher Tela';
    coverBtn.addEventListener('click', () => setFillMode('cover'));

    modeSeg.append(containBtn, coverBtn);
    modeRow.append(modeLabel, modeSeg);

    // Ajuste fino (X, Y, Largura, Altura com -1% / +1%)
    const fineHeader = document.createElement('div');
    fineHeader.className = 'kh-sc-section-title';
    fineHeader.textContent = 'Ajuste Fino (RE5 / Emuladores)';

    const fineBox = document.createElement('div');
    fineBox.className = 'kh-sc-sliders';

    const sliderDefs = [
      { key: 'x', label: 'Posição X', min: 0, max: 90 },
      { key: 'y', label: 'Posição Y', min: 0, max: 90 },
      { key: 'w', label: 'Largura', min: 10, max: 100 },
      { key: 'h', label: 'Altura', min: 10, max: 100 },
    ];

    const sliderCtrls = new Map();

    function applyFineDelta(key, pctVal) {
      const base = getConfiguredRect() || { ...customRect };
      const next = { ...base };
      const v = clamp(pctVal / 100, 0, 1);
      if (key === 'x') {
        next.x = clamp(v, 0, 1 - MIN_CUSTOM_SPAN);
        if (next.x + next.w > 1) next.w = Math.max(MIN_CUSTOM_SPAN, 1 - next.x);
      } else if (key === 'y') {
        next.y = clamp(v, 0, 1 - MIN_CUSTOM_SPAN);
        if (next.y + next.h > 1) next.h = Math.max(MIN_CUSTOM_SPAN, 1 - next.y);
      } else if (key === 'w') {
        next.w = clamp(v, MIN_CUSTOM_SPAN, 1);
        if (next.x + next.w > 1) next.x = Math.max(0, 1 - next.w);
      } else if (key === 'h') {
        next.h = clamp(v, MIN_CUSTOM_SPAN, 1);
        if (next.y + next.h > 1) next.y = Math.max(0, 1 - next.h);
      }
      setCustomRect(next, { silent: true });
    }

    for (const def of sliderDefs) {
      const row = document.createElement('div');
      row.className = 'kh-sc-slider-row';

      const lbl = document.createElement('span');
      lbl.className = 'kh-sc-slider-lbl';
      lbl.textContent = def.label;

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'kh-sc-step-btn';
      minusBtn.textContent = '-1%';
      minusBtn.setAttribute('aria-label', `${def.label} menos 1 por cento`);

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'kh-sc-range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = '1';
      input.setAttribute('aria-label', def.label);

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'kh-sc-step-btn';
      plusBtn.textContent = '+1%';
      plusBtn.setAttribute('aria-label', `${def.label} mais 1 por cento`);

      const valEl = document.createElement('span');
      valEl.className = 'kh-sc-slider-val';

      input.addEventListener('input', () => {
        applyFineDelta(def.key, Number(input.value));
      });
      minusBtn.addEventListener('click', () => {
        applyFineDelta(def.key, Number(input.value) - 1);
      });
      plusBtn.addEventListener('click', () => {
        applyFineDelta(def.key, Number(input.value) + 1);
      });

      sliderCtrls.set(def.key, { input, valEl });
      row.append(lbl, minusBtn, input, plusBtn, valEl);
      fineBox.append(row);
    }

    const footer = document.createElement('div');
    footer.className = 'kh-sc-actions';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'kh-sc-btn';
    resetBtn.textContent = '↺ Restaurar Tela Inteira';
    resetBtn.addEventListener('click', () => reset());
    footer.append(resetBtn);

    root.append(intro, previewWrap, presetsLabel, presetGrid, modeRow, fineHeader, fineBox, footer);

    function sync(st) {
      if (!root.isConnected && panelUpdaters.has(sync)) {
        // Ainda não montado ou já removido: mantém na 1ª renderização síncrona.
      }
      for (const [id, btn] of presetButtons.entries()) {
        const active = st.preset === id;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }

      containBtn.classList.toggle('is-active', st.fillMode === 'contain');
      containBtn.setAttribute('aria-pressed', st.fillMode === 'contain' ? 'true' : 'false');
      coverBtn.classList.toggle('is-active', st.fillMode === 'cover');
      coverBtn.setAttribute('aria-pressed', st.fillMode === 'cover' ? 'true' : 'false');

      const displayRect = st.configuredRect || { x: 0, y: 0, w: 1, h: 1 };
      previewBox.style.left = `${(displayRect.x * 100).toFixed(1)}%`;
      previewBox.style.top = `${(displayRect.y * 100).toFixed(1)}%`;
      previewBox.style.width = `${(displayRect.w * 100).toFixed(1)}%`;
      previewBox.style.height = `${(displayRect.h * 100).toFixed(1)}%`;
      previewBox.classList.toggle('is-full', !st.configuredRect || st.peekFull);
      previewTag.textContent = st.peekFull ? 'ESPIANDO' : st.shortLabel;

      previewStatus.textContent = st.peekFull
        ? `Espiando Tela Toda (${st.shortLabel})`
        : st.label;
      previewCoords.textContent = st.configuredRect
        ? `X:${Math.round(displayRect.x * 100)}% · Y:${Math.round(displayRect.y * 100)}% · ${Math.round(displayRect.w * 100)}%×${Math.round(displayRect.h * 100)}%`
        : '100% da imagem original';

      peekBtn.hidden = !st.isConfigured;
      peekBtn.textContent = st.peekFull ? '✂ Voltar ao Recorte' : '👁 Espiar Tela Toda';
      resetBtn.disabled = !st.isConfigured && st.fillMode === 'contain';

      const fineSource = st.configuredRect || st.customRect;
      for (const def of sliderDefs) {
        const ctrl = sliderCtrls.get(def.key);
        if (!ctrl) continue;
        const pct = Math.round(fineSource[def.key] * 100);
        ctrl.input.value = String(pct);
        ctrl.valEl.textContent = `${pct}%`;
      }
      return true;
    }

    sync(getState());
    panelUpdaters.add(sync);
    return root;
  }

  function destroy() {
    destroyed = true;
    panelUpdaters.clear();
    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch {}
      resizeObserver = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('orientationchange', handleWindowResize);
    }
    if (boundVideo) {
      boundVideo.removeEventListener('loadedmetadata', handleVideoMeta);
      boundVideo.removeEventListener('resize', handleVideoMeta);
      clearVideoCrop(boundVideo);
      boundVideo = null;
      boundParent = null;
    }
    if (stage) {
      stage.classList.remove('kh-crop-active');
    }
    if (peekPill) {
      peekPill.remove();
      peekPill = null;
    }
  }

  apply();

  return {
    setPreset,
    setCustomRect,
    setFillMode,
    setPeekFull,
    togglePeekFull,
    getEffectiveCrop,
    getUserCrop,
    getState,
    apply,
    reset,
    buildPanel,
    destroy,
  };
}
