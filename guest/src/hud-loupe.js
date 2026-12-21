// KamiHub v1.7.0 — Modo "Espelho de Mini-Mapa" (HUD Loupe 16-bit).
// Espelha uma região do <video> (ex.: mini-mapa ou barra de status) em uma lupa flutuante
// arrastável a ~30 FPS apenas quando ligada (0% CPU quando desligada ou com aba oculta).
// 100% DOM-safe (createElement/textContent) e testável em Node --test.

export const LOUPE_PRESETS = Object.freeze({
  off: Object.freeze({
    id: 'off',
    label: 'Desligado',
    rect: null,
  }),
  'top-left': Object.freeze({
    id: 'top-left',
    label: 'Mini-Mapa Sup-Esq',
    rect: Object.freeze({ x: 0.01, y: 0.01, w: 0.22, h: 0.26 }),
  }),
  'top-right': Object.freeze({
    id: 'top-right',
    label: 'Mini-Mapa Sup-Dir',
    rect: Object.freeze({ x: 0.77, y: 0.01, w: 0.22, h: 0.26 }),
  }),
  'bottom-left': Object.freeze({
    id: 'bottom-left',
    label: 'Mini-Mapa Inf-Esq',
    rect: Object.freeze({ x: 0.01, y: 0.73, w: 0.22, h: 0.26 }),
  }),
  'bottom-right': Object.freeze({
    id: 'bottom-right',
    label: 'Status Inf-Dir',
    rect: Object.freeze({ x: 0.77, y: 0.73, w: 0.22, h: 0.26 }),
  }),
  custom: Object.freeze({
    id: 'custom',
    label: 'Área Customizada',
    rect: null,
  }),
});

const DEFAULT_RECT = Object.freeze({ x: 0.77, y: 0.73, w: 0.22, h: 0.26 });
const MIN_SPAN = 0.05;
const VALID_SIZES = new Set(['sm', 'md', 'lg']);
const VALID_CORNERS = new Set(['tl', 'tr', 'bl', 'br']);
const FRAME_INTERVAL_MS = 1000 / 30;

const CANVAS_DIMS = Object.freeze({
  sm: Object.freeze({ w: 176, h: 120 }),
  md: Object.freeze({ w: 240, h: 164 }),
  lg: Object.freeze({ w: 320, h: 218 }),
});

function clamp(n, min, max, fallback) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function round4(n) {
  return Number(n.toFixed(4));
}

function normalizeRect(raw, fallback = DEFAULT_RECT) {
  const src = raw && typeof raw === 'object' ? raw : fallback;
  const w = clamp(src.w, MIN_SPAN, 1, fallback.w);
  const h = clamp(src.h, MIN_SPAN, 1, fallback.h);
  const x = clamp(src.x, 0, Math.max(0, 1 - w), Math.min(fallback.x, 1 - w));
  const y = clamp(src.y, 0, Math.max(0, 1 - h), Math.min(fallback.y, 1 - h));
  return {
    x: round4(x),
    y: round4(y),
    w: round4(w),
    h: round4(h),
  };
}

function normalizePos(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const leftPct = Number(raw.leftPct);
  const topPct = Number(raw.topPct);
  if (!Number.isFinite(leftPct) || !Number.isFinite(topPct)) return null;
  return {
    leftPct: Number(Math.max(0, Math.min(92, leftPct)).toFixed(2)),
    topPct: Number(Math.max(0, Math.min(92, topPct)).toFixed(2)),
  };
}

export function normalizeLoupeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  let preset = typeof src.preset === 'string' && Object.prototype.hasOwnProperty.call(LOUPE_PRESETS, src.preset)
    ? src.preset
    : 'off';

  let enabled;
  if (src.enabled === false || preset === 'off') {
    if (src.enabled === true && preset === 'off') {
      preset = 'bottom-right';
      enabled = true;
    } else {
      preset = 'off';
      enabled = false;
    }
  } else {
    enabled = true;
  }

  const presetRect = LOUPE_PRESETS[preset]?.rect || DEFAULT_RECT;
  const rect = src.rect && typeof src.rect === 'object'
    ? normalizeRect(src.rect, presetRect)
    : normalizeRect(presetRect, DEFAULT_RECT);

  const zoom = Number(clamp(src.zoom, 1.25, 4, 2).toFixed(2));
  const size = VALID_SIZES.has(src.size) ? src.size : 'md';
  const corner = VALID_CORNERS.has(src.corner) ? src.corner : 'tr';
  const pos = normalizePos(src.pos);

  return {
    preset,
    enabled,
    rect,
    zoom,
    size,
    corner,
    pos,
  };
}

function readStorage(key) {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  if (!key || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function createHudLoupe({
  stageEl = null,
  getVideoEl = () => null,
  storageKey = 'kh.hudLoupe.v1',
  notify = null,
} = {}) {
  let cfg = normalizeLoupeConfig(readStorage(storageKey));
  let destroyed = false;
  let rafId = null;
  let lastDrawAt = 0;
  const panelUpdaters = new Set();

  let loupeEl = null;
  let headEl = null;
  let zoomBadgeEl = null;
  let canvasEl = null;
  let ctx = null;
  let dragState = null;

  function persist() {
    writeStorage(storageKey, cfg);
  }

  function isActive() {
    return Boolean(!destroyed && cfg.enabled && cfg.preset !== 'off');
  }

  function getConfig() {
    return {
      ...cfg,
      rect: { ...cfg.rect },
      pos: cfg.pos ? { ...cfg.pos } : null,
    };
  }

  function syncPanels() {
    const snap = getConfig();
    for (const fn of [...panelUpdaters]) {
      if (fn(snap) === false) panelUpdaters.delete(fn);
    }
  }

  function applyWindowLayout() {
    if (!loupeEl) return;
    const active = isActive();
    loupeEl.hidden = !active;
    loupeEl.dataset.size = cfg.size;
    loupeEl.dataset.corner = cfg.corner;

    if (zoomBadgeEl) {
      zoomBadgeEl.textContent = `${cfg.zoom}×`;
    }

    const dims = CANVAS_DIMS[cfg.size] || CANVAS_DIMS.md;
    if (canvasEl && (canvasEl.width !== dims.w || canvasEl.height !== dims.h)) {
      canvasEl.width = dims.w;
      canvasEl.height = dims.h;
    }

    if (cfg.pos) {
      loupeEl.classList.add('has-custom-pos');
      loupeEl.style.left = `${cfg.pos.leftPct}%`;
      loupeEl.style.top = `${cfg.pos.topPct}%`;
      loupeEl.style.right = 'auto';
      loupeEl.style.bottom = 'auto';
    } else {
      loupeEl.classList.remove('has-custom-pos');
      loupeEl.style.left = '';
      loupeEl.style.top = '';
      loupeEl.style.right = '';
      loupeEl.style.bottom = '';
    }
  }

  function stopLoop() {
    if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function drawFrame() {
    if (!ctx || !canvasEl || !isActive()) return;
    const video = typeof getVideoEl === 'function' ? getVideoEl() : null;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    if (video.readyState !== undefined && video.readyState < 2) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const r = cfg.rect;

    // 1.5x mostra a área inteira do recorte ampliada; 2x..4x aproxima mais em torno do centro
    const zoomFactor = Math.max(1, cfg.zoom / 1.5);
    const baseW = r.w * vw;
    const baseH = r.h * vh;
    const sw = Math.max(8, Math.min(vw, baseW / zoomFactor));
    const sh = Math.max(8, Math.min(vh, baseH / zoomFactor));
    const cx = (r.x + r.w / 2) * vw;
    const cy = (r.y + r.h / 2) * vh;
    const sx = Math.max(0, Math.min(vw - sw, cx - sw / 2));
    const sy = Math.max(0, Math.min(vh - sh, cy - sh / 2));

    try {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvasEl.width, canvasEl.height);
    } catch {
      // Vídeo sem frame pronto ou protegido por CORS: ignora sem poluir console.
    }
  }

  function loopTick(now) {
    rafId = null;
    if (destroyed || !isActive()) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (now - lastDrawAt >= FRAME_INTERVAL_MS) {
      lastDrawAt = now;
      drawFrame();
    }

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(loopTick);
    }
  }

  function ensureLoop() {
    if (destroyed || !isActive() || !canvasEl) {
      stopLoop();
      return;
    }
    if (typeof document !== 'undefined' && document.hidden) {
      stopLoop();
      return;
    }
    if (rafId === null && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      lastDrawAt = 0;
      rafId = window.requestAnimationFrame(loopTick);
    }
  }

  function handleVisibilityChange() {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      stopLoop();
    } else if (isActive()) {
      ensureLoop();
    }
  }

  // Monta janela flutuante 16-bit no palco (apenas em navegador com stageEl)
  if (typeof document !== 'undefined' && stageEl) {
    loupeEl = document.createElement('aside');
    loupeEl.className = 'kh-hud-loupe';
    loupeEl.hidden = true;
    loupeEl.setAttribute('role', 'region');
    loupeEl.setAttribute('aria-label', 'Espelho de Mini-Mapa (Lupa HUD)');

    headEl = document.createElement('div');
    headEl.className = 'kh-loupe-head';
    headEl.title = 'Arraste para reposicionar a lupa';

    const titleEl = document.createElement('span');
    titleEl.className = 'kh-loupe-title';
    titleEl.textContent = '🔍 LUPA HUD';

    zoomBadgeEl = document.createElement('span');
    zoomBadgeEl.className = 'kh-loupe-zoom-tag';
    zoomBadgeEl.textContent = `${cfg.zoom}×`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'kh-loupe-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Desligar Espelho de Mini-Mapa';
    closeBtn.setAttribute('aria-label', 'Desligar Espelho de Mini-Mapa');
    closeBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setConfig({ preset: 'off', enabled: false });
    });

    headEl.append(titleEl, zoomBadgeEl, closeBtn);

    canvasEl = document.createElement('canvas');
    canvasEl.className = 'kh-loupe-canvas';
    const initDims = CANVAS_DIMS[cfg.size] || CANVAS_DIMS.md;
    canvasEl.width = initDims.w;
    canvasEl.height = initDims.h;
    canvasEl.setAttribute('aria-label', 'Área ampliada do vídeo');
    try {
      ctx = canvasEl.getContext('2d', { alpha: false });
    } catch {
      ctx = null;
    }

    const stopBubble = (e) => e.stopPropagation();
    loupeEl.addEventListener('mousedown', stopBubble);
    loupeEl.addEventListener('click', stopBubble);
    loupeEl.addEventListener('touchstart', stopBubble, { passive: true });

    headEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const stageRect = stageEl.getBoundingClientRect();
      const boxRect = loupeEl.getBoundingClientRect();
      if (!stageRect.width || !stageRect.height) return;
      dragState = {
        pointerId: e.pointerId,
        offsetX: e.clientX - boxRect.left,
        offsetY: e.clientY - boxRect.top,
        stageRect,
        boxW: boxRect.width,
        boxH: boxRect.height,
      };
      loupeEl.classList.add('is-dragging');
      try { headEl.setPointerCapture(e.pointerId); } catch {}
    });

    headEl.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      e.stopPropagation();
      const { stageRect, offsetX, offsetY, boxW, boxH } = dragState;
      const maxX = Math.max(0, stageRect.width - boxW);
      const maxY = Math.max(0, stageRect.height - boxH);
      const nextX = Math.max(0, Math.min(maxX, e.clientX - stageRect.left - offsetX));
      const nextY = Math.max(0, Math.min(maxY, e.clientY - stageRect.top - offsetY));
      const leftPct = Number(((nextX / stageRect.width) * 100).toFixed(2));
      const topPct = Number(((nextY / stageRect.height) * 100).toFixed(2));
      cfg = normalizeLoupeConfig({ ...cfg, pos: { leftPct, topPct } });
      applyWindowLayout();
    });

    const endDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      e.stopPropagation();
      try { headEl.releasePointerCapture(e.pointerId); } catch {}
      dragState = null;
      loupeEl.classList.remove('is-dragging');
      persist();
    };
    headEl.addEventListener('pointerup', endDrag);
    headEl.addEventListener('pointercancel', endDrag);

    loupeEl.append(headEl, canvasEl);
    stageEl.append(loupeEl);

    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  function setConfig(patch = {}, { silent = false } = {}) {
    if (destroyed) return getConfig();
    const src = patch && typeof patch === 'object' ? patch : {};
    const merged = { ...cfg, ...src };

    // Ao trocar para um preset fixo sem enviar rect explícito, adota o retângulo do preset
    if (
      typeof src.preset === 'string' &&
      Object.prototype.hasOwnProperty.call(LOUPE_PRESETS, src.preset) &&
      !src.rect
    ) {
      const presetRect = LOUPE_PRESETS[src.preset]?.rect;
      if (presetRect) {
        merged.rect = { ...presetRect };
      }
      merged.enabled = src.preset !== 'off';
    }

    // Se usuário alterou o canto explicitamente, limpa posição arrastada livre
    if (typeof src.corner === 'string' && !src.pos) {
      merged.pos = null;
    }

    const prevActive = isActive();
    const prevPreset = cfg.preset;
    cfg = normalizeLoupeConfig(merged);
    persist();
    applyWindowLayout();
    ensureLoop();
    syncPanels();

    if (!silent && typeof notify === 'function') {
      if (!isActive() && prevActive) {
        notify('🔍 Espelho de Mini-Mapa desligado.');
      } else if (isActive() && (!prevActive || prevPreset !== cfg.preset)) {
        const meta = LOUPE_PRESETS[cfg.preset];
        notify(`🔍 Lupa ativa: ${meta ? meta.label : 'Customizada'} (${cfg.zoom}×)`);
      }
    }

    return getConfig();
  }

  // -------------------- Painel 16-bit de configuração (100% DOM-safe) --------------------

  function buildPanel() {
    if (typeof document === 'undefined') return null;

    const root = document.createElement('section');
    root.className = 'kh-loupe-panel';
    root.setAttribute('aria-label', 'Espelho de Mini-Mapa (HUD Loupe)');

    const intro = document.createElement('p');
    intro.className = 'kh-loupe-intro';
    intro.textContent = 'Espelhe e amplie um canto da tela (mini-mapa, radar ou vida) em uma janela flutuante arrastável a 30 FPS — 0% CPU quando desligada.';

    // Presets
    const presetTitle = document.createElement('div');
    presetTitle.className = 'kh-loupe-section-title';
    presetTitle.textContent = 'Região Espelhada';

    const presetGrid = document.createElement('div');
    presetGrid.className = 'kh-loupe-preset-grid';
    const presetButtons = new Map();

    for (const item of Object.values(LOUPE_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-loupe-preset-btn';
      btn.dataset.preset = item.id;
      btn.textContent = item.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => {
        if (item.id === 'custom') {
          setConfig({ preset: 'custom', enabled: true });
        } else {
          setConfig({ preset: item.id, enabled: item.id !== 'off' });
        }
      });
      presetButtons.set(item.id, btn);
      presetGrid.append(btn);
    }

    // Zoom: 1.5x / 2x / 3x
    const zoomRow = document.createElement('div');
    zoomRow.className = 'kh-loupe-row';

    const zoomLbl = document.createElement('span');
    zoomLbl.className = 'kh-loupe-section-title';
    zoomLbl.textContent = 'Zoom';

    const zoomSeg = document.createElement('div');
    zoomSeg.className = 'kh-loupe-seg';
    zoomSeg.setAttribute('role', 'group');
    zoomSeg.setAttribute('aria-label', 'Zoom da lupa');

    const zoomButtons = new Map();
    for (const z of [1.5, 2, 3]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-loupe-seg-btn';
      btn.textContent = `${z}×`;
      btn.addEventListener('click', () => setConfig({ zoom: z }, { silent: true }));
      zoomButtons.set(z, btn);
      zoomSeg.append(btn);
    }
    zoomRow.append(zoomLbl, zoomSeg);

    // Tamanho: P / M / G
    const sizeRow = document.createElement('div');
    sizeRow.className = 'kh-loupe-row';

    const sizeLbl = document.createElement('span');
    sizeLbl.className = 'kh-loupe-section-title';
    sizeLbl.textContent = 'Tamanho';

    const sizeSeg = document.createElement('div');
    sizeSeg.className = 'kh-loupe-seg';
    sizeSeg.setAttribute('role', 'group');
    sizeSeg.setAttribute('aria-label', 'Tamanho da janela da lupa');

    const sizeButtons = new Map();
    for (const [id, label] of [['sm', 'P'], ['md', 'M'], ['lg', 'G']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-loupe-seg-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => setConfig({ size: id }, { silent: true }));
      sizeButtons.set(id, btn);
      sizeSeg.append(btn);
    }
    sizeRow.append(sizeLbl, sizeSeg);

    // Posição: Sup-Esq / Sup-Dir / Inf-Esq / Inf-Dir
    const cornerRow = document.createElement('div');
    cornerRow.className = 'kh-loupe-row';

    const cornerLbl = document.createElement('span');
    cornerLbl.className = 'kh-loupe-section-title';
    cornerLbl.textContent = 'Posição';

    const cornerSeg = document.createElement('div');
    cornerSeg.className = 'kh-loupe-seg';
    cornerSeg.setAttribute('role', 'group');
    cornerSeg.setAttribute('aria-label', 'Posição da janela da lupa');

    const cornerButtons = new Map();
    for (const [id, label] of [['tl', 'Sup-Esq'], ['tr', 'Sup-Dir'], ['bl', 'Inf-Esq'], ['br', 'Inf-Dir']]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kh-loupe-seg-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => setConfig({ corner: id, pos: null }, { silent: true }));
      cornerButtons.set(id, btn);
      cornerSeg.append(btn);
    }
    cornerRow.append(cornerLbl, cornerSeg);

    // Sliders de Área Customizada (X, Y, W, H)
    const customTitle = document.createElement('div');
    customTitle.className = 'kh-loupe-section-title';
    customTitle.textContent = 'Área Customizada (%)';

    const slidersBox = document.createElement('div');
    slidersBox.className = 'kh-loupe-sliders';

    const sliderDefs = [
      { key: 'x', label: 'X', min: 0, max: 95 },
      { key: 'y', label: 'Y', min: 0, max: 95 },
      { key: 'w', label: 'Largura', min: 5, max: 100 },
      { key: 'h', label: 'Altura', min: 5, max: 100 },
    ];
    const sliderCtrls = new Map();

    function applySlider(key, pct) {
      const nextRect = { ...cfg.rect };
      const v = clamp(pct / 100, 0, 1, 0);
      if (key === 'x') {
        nextRect.x = Math.min(v, 1 - MIN_SPAN);
        if (nextRect.x + nextRect.w > 1) nextRect.w = Math.max(MIN_SPAN, 1 - nextRect.x);
      } else if (key === 'y') {
        nextRect.y = Math.min(v, 1 - MIN_SPAN);
        if (nextRect.y + nextRect.h > 1) nextRect.h = Math.max(MIN_SPAN, 1 - nextRect.y);
      } else if (key === 'w') {
        nextRect.w = clamp(v, MIN_SPAN, 1, nextRect.w);
        if (nextRect.x + nextRect.w > 1) nextRect.x = Math.max(0, 1 - nextRect.w);
      } else if (key === 'h') {
        nextRect.h = clamp(v, MIN_SPAN, 1, nextRect.h);
        if (nextRect.y + nextRect.h > 1) nextRect.y = Math.max(0, 1 - nextRect.h);
      }
      setConfig({ preset: 'custom', enabled: true, rect: nextRect }, { silent: true });
    }

    for (const def of sliderDefs) {
      const row = document.createElement('div');
      row.className = 'kh-loupe-slider-row';

      const lbl = document.createElement('span');
      lbl.className = 'kh-loupe-slider-lbl';
      lbl.textContent = def.label;

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'kh-loupe-range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = '1';
      input.setAttribute('aria-label', `Lupa ${def.label}`);

      const valEl = document.createElement('span');
      valEl.className = 'kh-loupe-slider-val';

      input.addEventListener('input', () => {
        applySlider(def.key, Number(input.value));
      });

      sliderCtrls.set(def.key, { input, valEl });
      row.append(lbl, input, valEl);
      slidersBox.append(row);
    }

    // Rodapé: Desligar
    const actions = document.createElement('div');
    actions.className = 'kh-loupe-actions';

    const offBtn = document.createElement('button');
    offBtn.type = 'button';
    offBtn.className = 'kh-loupe-btn';
    offBtn.textContent = '⏹ Desligar';
    offBtn.addEventListener('click', () => setConfig({ preset: 'off', enabled: false }));

    actions.append(offBtn);

    root.append(intro, presetTitle, presetGrid, zoomRow, sizeRow, cornerRow, customTitle, slidersBox, actions);

    function sync(snap) {
      for (const [id, btn] of presetButtons.entries()) {
        const on = snap.preset === id;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const [z, btn] of zoomButtons.entries()) {
        const on = Math.abs(snap.zoom - z) < 0.05;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const [id, btn] of sizeButtons.entries()) {
        const on = snap.size === id;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const [id, btn] of cornerButtons.entries()) {
        const on = !snap.pos && snap.corner === id;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const def of sliderDefs) {
        const ctrl = sliderCtrls.get(def.key);
        if (!ctrl) continue;
        const pct = Math.round(snap.rect[def.key] * 100);
        ctrl.input.value = String(pct);
        ctrl.valEl.textContent = `${pct}%`;
      }
      offBtn.disabled = !snap.enabled || snap.preset === 'off';
      return true;
    }

    sync(getConfig());
    panelUpdaters.add(sync);
    return root;
  }

  function destroy() {
    destroyed = true;
    stopLoop();
    panelUpdaters.clear();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (loupeEl) {
      loupeEl.remove();
      loupeEl = null;
      headEl = null;
      zoomBadgeEl = null;
      canvasEl = null;
      ctx = null;
    }
  }

  applyWindowLayout();
  ensureLoop();

  return {
    buildPanel,
    getConfig,
    setConfig,
    isActive,
    destroy,
  };
}
