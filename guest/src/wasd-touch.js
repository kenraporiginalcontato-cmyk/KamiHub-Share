// KamiHub v1.5.2 • Controle Híbrido WASD + Mouse no Touch com Editor de Layout Completo.
// Zero manipulação insegura de markup: DOM 100% construído via createElement/textContent.
// Funções puras (scancodes, analógico 8 direções, diff de teclas e normalização de layout) testáveis em Node.

import {
  CODE_TO_SCANCODE,
  computeTrackpadDelta,
  mapTouchToHostNorm,
} from './remote-desk-input.js?v=152';

export const WASD_STORAGE_KEY = 'kh.wasd.touch.1';
const MOVE_COALESCE_MS = 8;
const SIN_22_5 = Math.sin(Math.PI / 8); // ~0.3826834323650898 (setores limpos de 45° para 8 direções)

export const WASD_SENSITIVITIES = Object.freeze([
  Object.freeze({ id: 'slow', label: 'Lento', value: 0.8 }),
  Object.freeze({ id: 'normal', label: 'Normal', value: 1.35 }),
  Object.freeze({ id: 'fast', label: 'Rápido', value: 2.2 }),
]);

export const WASD_SCANCODES = Object.freeze({
  W: Object.freeze([0x11, false]),
  A: Object.freeze([0x1e, false]),
  S: Object.freeze([0x1f, false]),
  D: Object.freeze([0x20, false]),
  Shift: Object.freeze([0x2a, false]),
  Space: Object.freeze([0x39, false]),
  Ctrl: Object.freeze([0x1d, false]),
  E: Object.freeze([0x12, false]),
  F: Object.freeze([0x21, false]),
  Q: Object.freeze([0x10, false]),
  R: Object.freeze([0x13, false]),
  Tab: Object.freeze([0x0f, false]),
  Esc: Object.freeze([0x01, false]),
});

const HOTBAR_KEYS = Object.freeze(['1', '2', '3', '4', '5']);

export const WASD_WIDGET_IDS = Object.freeze([
  'stick', 'Space', 'Left', 'Right', 'E', 'Shift', 'Ctrl', 'Q', 'R', 'F', 'Esc', 'Tab', 'hotbar', 'wheel',
]);

const WIDGET_LABELS = Object.freeze({
  stick: 'Analógico WASD',
  Space: 'Pulo (Espaço)',
  Left: 'Clique Esq',
  Right: 'Clique Dir',
  E: 'Tecla E',
  Shift: 'Shift',
  Ctrl: 'Ctrl',
  Q: 'Tecla Q',
  R: 'Tecla R',
  F: 'Tecla F',
  Esc: 'Esc',
  Tab: 'Tab',
  hotbar: 'Hotbar 1-5',
  wheel: 'Roda Mouse',
});

function freezePreset(preset) {
  const widgets = {};
  for (const id of WASD_WIDGET_IDS) {
    widgets[id] = Object.freeze({ ...preset.widgets[id] });
  }
  return Object.freeze({
    id: preset.id,
    label: preset.label,
    opacity: preset.opacity,
    widgets: Object.freeze(widgets),
  });
}

// Presets ergonômicos inspirados em controles mobile nativos (Roblox / FPS / Limpo).
export const WASD_LAYOUT_PRESETS = Object.freeze({
  roblox: freezePreset({
    id: 'roblox',
    label: 'Roblox',
    opacity: 0.86,
    widgets: {
      stick:  { x: 15, y: 72, scale: 1.05, visible: true },
      Space:  { x: 89, y: 79, scale: 1.18, visible: true },
      Left:   { x: 76, y: 65, scale: 1.0,  visible: true },
      Right:  { x: 79, y: 44, scale: 0.9,  visible: true },
      E:      { x: 90, y: 56, scale: 1.0,  visible: true },
      Shift:  { x: 67, y: 82, scale: 0.95, visible: true },
      Ctrl:   { x: 29, y: 84, scale: 0.9,  visible: false },
      Q:      { x: 29, y: 62, scale: 0.9,  visible: false },
      R:      { x: 74, y: 84, scale: 0.9,  visible: false },
      F:      { x: 90, y: 36, scale: 0.9,  visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.88, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: true },
      hotbar: { x: 45, y: 90, scale: 0.92, visible: true },
      wheel:  { x: 93, y: 27, scale: 0.88, visible: false },
    },
  }),
  fps: freezePreset({
    id: 'fps',
    label: 'FPS',
    opacity: 0.86,
    widgets: {
      stick:  { x: 15, y: 72, scale: 1.05, visible: true },
      Left:   { x: 88, y: 73, scale: 1.15, visible: true },
      Right:  { x: 75, y: 55, scale: 1.04, visible: true },
      Space:  { x: 89, y: 49, scale: 1.0,  visible: true },
      R:      { x: 75, y: 80, scale: 0.95, visible: true },
      E:      { x: 64, y: 68, scale: 0.95, visible: true },
      F:      { x: 64, y: 50, scale: 0.9,  visible: true },
      Q:      { x: 29, y: 56, scale: 0.9,  visible: true },
      Shift:  { x: 9,  y: 45, scale: 0.92, visible: true },
      Ctrl:   { x: 29, y: 83, scale: 0.92, visible: true },
      Esc:    { x: 7,  y: 25, scale: 0.88, visible: true },
      Tab:    { x: 7,  y: 36, scale: 0.88, visible: true },
      hotbar: { x: 49, y: 90, scale: 0.9,  visible: true },
      wheel:  { x: 93, y: 27, scale: 0.88, visible: true },
    },
  }),
  clean: freezePreset({
    id: 'clean',
    label: 'Limpo',
    opacity: 0.8,
    widgets: {
      stick:  { x: 15, y: 73, scale: 1.05, visible: true },
      Space:  { x: 89, y: 79, scale: 1.15, visible: true },
      Left:   { x: 76, y: 76, scale: 0.98, visible: true },
      Right:  { x: 79, y: 52, scale: 0.9,  visible: false },
      E:      { x: 89, y: 56, scale: 0.98, visible: true },
      Shift:  { x: 66, y: 83, scale: 0.92, visible: false },
      Ctrl:   { x: 29, y: 84, scale: 0.9,  visible: false },
      Q:      { x: 29, y: 62, scale: 0.9,  visible: false },
      R:      { x: 74, y: 84, scale: 0.9,  visible: false },
      F:      { x: 90, y: 36, scale: 0.9,  visible: false },
      Esc:    { x: 7,  y: 25, scale: 0.86, visible: true },
      Tab:    { x: 16, y: 25, scale: 0.86, visible: false },
      hotbar: { x: 45, y: 90, scale: 0.9,  visible: false },
      wheel:  { x: 93, y: 27, scale: 0.88, visible: false },
    },
  }),
});

const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
};

/**
 * Normaliza um layout customizado garantindo coordenadas válidas (%), escala (0.6..1.6),
 * visibilidade booleana e opacidade (0.3..1.0) a partir de um preset base.
 * @param {object | null | undefined} raw
 * @param {string} [presetId]
 */
export function normalizeWasdLayout(raw, presetId = 'roblox') {
  const resolvedPreset = Object.hasOwn(WASD_LAYOUT_PRESETS, raw?.preset)
    ? raw.preset
    : Object.hasOwn(WASD_LAYOUT_PRESETS, presetId)
      ? presetId
      : 'roblox';
  const base = WASD_LAYOUT_PRESETS[resolvedPreset];
  const opacity = Math.round(clampNum(raw?.opacity, 0.3, 1.0, base.opacity) * 100) / 100;
  const rawWidgets = raw?.widgets && typeof raw.widgets === 'object' ? raw.widgets : {};
  const widgets = {};
  for (const id of WASD_WIDGET_IDS) {
    const def = base.widgets[id];
    const w = rawWidgets[id] && typeof rawWidgets[id] === 'object' ? rawWidgets[id] : {};
    widgets[id] = {
      x: Math.round(clampNum(w.x, 4, 96, def.x) * 2) / 2,
      y: Math.round(clampNum(w.y, 12, 95, def.y) * 2) / 2,
      scale: Math.round(clampNum(w.scale, 0.6, 1.6, def.scale) * 20) / 20,
      visible: typeof w.visible === 'boolean' ? w.visible : def.visible,
    };
  }
  return { preset: resolvedPreset, opacity, widgets };
}

export function resolveWasdScancode(keyId) {
  if (typeof keyId !== 'string' || !keyId) return null;
  if (Object.hasOwn(WASD_SCANCODES, keyId)) return WASD_SCANCODES[keyId];
  if (/^[0-9]$/.test(keyId)) {
    return CODE_TO_SCANCODE[`Digit${keyId}`] || null;
  }
  if (Object.hasOwn(CODE_TO_SCANCODE, keyId)) {
    return CODE_TO_SCANCODE[keyId];
  }
  return null;
}

export function makeKeyScanEvent(keyId, pressed) {
  const scan = resolveWasdScancode(keyId);
  if (!scan) return null;
  return {
    KeyScan: {
      scancode: scan[0],
      extended: scan[1],
      pressed: Boolean(pressed),
    },
  };
}

export function stickVectorToWasd(
  nx,
  ny,
  { deadzone = 0.22, sprintThreshold = 0.86 } = {},
) {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return { W: false, A: false, S: false, D: false, Shift: false };
  }
  const dz = Math.max(0.05, Math.min(0.85, Number.isFinite(deadzone) ? deadzone : 0.22));
  const mag = Math.hypot(nx, ny);
  if (mag < dz || mag < 1e-6) {
    return { W: false, A: false, S: false, D: false, Shift: false };
  }
  const ux = nx / mag;
  const uy = ny / mag;
  const W = uy < -SIN_22_5;
  const S = uy > SIN_22_5;
  const A = ux < -SIN_22_5;
  const D = ux > SIN_22_5;
  const sprintCutoff = Number.isFinite(sprintThreshold)
    ? Math.max(dz, sprintThreshold)
    : Infinity;
  const Shift = mag >= sprintCutoff;
  return { W, A, S, D, Shift };
}

export function diffHeldKeys(prevSet, nextMap) {
  const prev = prevSet instanceof Set ? prevSet : new Set(prevSet || []);
  const nextActive = new Set();
  if (nextMap instanceof Set) {
    for (const k of nextMap) if (typeof k === 'string' && k) nextActive.add(k);
  } else if (nextMap instanceof Map) {
    for (const [k, on] of nextMap.entries()) if (on && typeof k === 'string' && k) nextActive.add(k);
  } else if (nextMap && typeof nextMap === 'object') {
    for (const [k, on] of Object.entries(nextMap)) if (on) nextActive.add(k);
  }
  const press = [];
  const release = [];
  for (const k of nextActive) if (!prev.has(k)) press.push(k);
  for (const k of prev) if (!nextActive.has(k)) release.push(k);
  return { press, release };
}

export const WASD_MODES = Object.freeze(['orbit', 'camera', 'inventory']);

export function normalizeWasdMode(raw) {
  return raw === 'camera' || raw === 'inventory' || raw === 'orbit' ? raw : 'orbit';
}

function loadPrefs() {
  const defaults = {
    mode: 'orbit',
    autoSprint: true,
    sensIdx: 1,
    layout: normalizeWasdLayout(null, 'roblox'),
  };
  try {
    const raw = localStorage.getItem(WASD_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const mode = normalizeWasdMode(parsed?.mode);
    const autoSprint = typeof parsed?.autoSprint === 'boolean' ? parsed.autoSprint : true;
    const idx = Number(parsed?.sensIdx);
    const sensIdx = Number.isInteger(idx) && idx >= 0 && idx < WASD_SENSITIVITIES.length ? idx : 1;
    const layout = normalizeWasdLayout(parsed?.layout, parsed?.layout?.preset || 'roblox');
    return { mode, autoSprint, sensIdx, layout };
  } catch {
    return defaults;
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(WASD_STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

function vibrate(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}

export function createWasdTouch({
  stage,
  getVideo = () => null,
  getFitMode = () => 'contain',
  getCropRect = () => null,
  getClient = () => null,
  onActiveChanged = null,
  showToast = () => {},
} = {}) {
  const prefs = loadPrefs();
  let grant = null;
  let active = false;
  let editing = false;
  let selectedWidgetId = 'Space';
  let mode = prefs.mode;
  let autoSprint = prefs.autoSprint;
  let sensIdx = prefs.sensIdx;
  let layout = prefs.layout;
  let activeHotbar = '1';

  const transmittedKeys = new Set();
  const transmittedMouse = new Set();

  let stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
  const buttonKeyPointers = new Map();
  const mouseBtnPointers = new Map();

  let stickPointer = null;
  let lookPointer = null;
  let editDrag = null; // { id, pointerId, startX, startY, startPctX, startPctY, rect }

  let accumRelDx = 0;
  let accumRelDy = 0;
  let relFlushTimer = null;
  let lastRelSentAt = 0;

  let pendingAbsNorm = null;
  let absFlushTimer = null;
  let lastAbsSentAt = 0;

  function persist() {
    savePrefs({ mode, autoSprint, sensIdx, layout });
  }

  // -------------------- Envio HID seguro --------------------

  function sendHid(event) {
    const client = getClient?.();
    if (!client?.sendInputEvent) return false;
    return Boolean(client.sendInputEvent(event));
  }

  function sendKeyEdge(keyId, pressed) {
    if (pressed && (!grant?.keyboard || editing)) return false;
    const ev = makeKeyScanEvent(keyId, pressed);
    if (!ev) return false;
    const ok = sendHid(ev);
    if (pressed) {
      if (ok) transmittedKeys.add(keyId);
    } else {
      transmittedKeys.delete(keyId);
    }
    return ok;
  }

  function sendMouseButtonEdge(button, pressed) {
    if (pressed && (!grant?.mouse || editing)) return false;
    if (pressed && transmittedMouse.has(button)) return true;
    if (!pressed && !transmittedMouse.has(button)) return false;
    const ok = sendHid({ MouseButton: { button, pressed: Boolean(pressed) } });
    if (pressed) {
      if (ok) transmittedMouse.add(button);
    } else {
      transmittedMouse.delete(button);
    }
    return ok;
  }

  function syncCombinedKeys() {
    const desired = {};
    for (const [k, on] of Object.entries(stickKeys)) if (on) desired[k] = true;
    for (const { keyId } of buttonKeyPointers.values()) desired[keyId] = true;
    const { press, release } = diffHeldKeys(transmittedKeys, desired);
    for (const k of release) sendKeyEdge(k, false);
    for (const k of press) sendKeyEdge(k, true);
  }

  function syncCombinedMouseButtons() {
    const wantLeft = [...mouseBtnPointers.values()].some((p) => p.button === 'Left')
      || Boolean(lookPointer?.invDragging);
    const wantRight = [...mouseBtnPointers.values()].some((p) => p.button === 'Right')
      || Boolean(lookPointer?.orbitDragging);
    if (wantLeft && !transmittedMouse.has('Left')) sendMouseButtonEdge('Left', true);
    if (!wantLeft && transmittedMouse.has('Left')) sendMouseButtonEdge('Left', false);
    if (wantRight && !transmittedMouse.has('Right')) sendMouseButtonEdge('Right', true);
    if (!wantRight && transmittedMouse.has('Right')) sendMouseButtonEdge('Right', false);
  }

  function flushMouseMoveRel() {
    if (relFlushTimer) {
      clearTimeout(relFlushTimer);
      relFlushTimer = null;
    }
    if (!grant?.mouse || !active || editing) {
      accumRelDx = 0;
      accumRelDy = 0;
      return;
    }
    const ix = Math.trunc(accumRelDx);
    const iy = Math.trunc(accumRelDy);
    if (ix === 0 && iy === 0) return;
    accumRelDx -= ix;
    accumRelDy -= iy;
    lastRelSentAt = performance.now();
    sendHid({ MouseMoveRel: { dx: ix, dy: iy } });
  }

  function queueMouseMoveRel(dxFloat, dyFloat) {
    if (!grant?.mouse || !active || editing) return;
    accumRelDx += dxFloat;
    accumRelDy += dyFloat;
    const now = performance.now();
    if (now - lastRelSentAt >= MOVE_COALESCE_MS) {
      flushMouseMoveRel();
    } else if (!relFlushTimer) {
      relFlushTimer = setTimeout(
        flushMouseMoveRel,
        Math.max(2, MOVE_COALESCE_MS - (now - lastRelSentAt)),
      );
    }
  }

  function flushMouseMoveAbs() {
    if (absFlushTimer) {
      clearTimeout(absFlushTimer);
      absFlushTimer = null;
    }
    if (!pendingAbsNorm || !grant?.mouse || !active || editing) {
      pendingAbsNorm = null;
      return;
    }
    const norm = pendingAbsNorm;
    pendingAbsNorm = null;
    lastAbsSentAt = performance.now();
    sendHid({ MouseMoveAbs: norm });
  }

  function queueMouseMoveAbs(norm, immediate = false) {
    if (!norm || !grant?.mouse || !active || editing) return;
    if (immediate) {
      pendingAbsNorm = norm;
      flushMouseMoveAbs();
      return;
    }
    const now = performance.now();
    pendingAbsNorm = norm;
    if (now - lastAbsSentAt >= MOVE_COALESCE_MS) {
      flushMouseMoveAbs();
    } else if (!absFlushTimer) {
      absFlushTimer = setTimeout(
        flushMouseMoveAbs,
        Math.max(2, MOVE_COALESCE_MS - (now - lastAbsSentAt)),
      );
    }
  }

  function sendWheel(deltaY) {
    if (!grant?.mouse || !active || editing) return;
    const cy = Math.max(-600, Math.min(600, Math.round(deltaY)));
    if (!cy) return;
    sendHid({ MouseWheel: { delta_x: 0, delta_y: cy } });
    vibrate(6);
  }

  function resolveLiveFit(video) {
    if (video && typeof getComputedStyle === 'function') {
      const fit = getComputedStyle(video).objectFit;
      if (fit === 'cover' || fit === 'fill' || fit === 'contain') return fit;
    }
    return getFitMode?.() || 'contain';
  }

  function mapClientToHost(clientX, clientY) {
    const video = getVideo?.();
    if (!video) return null;
    return mapTouchToHostNorm(
      video.getBoundingClientRect(),
      video.videoWidth,
      video.videoHeight,
      clientX,
      clientY,
      resolveLiveFit(video),
      getCropRect?.() || null,
    );
  }

  // -------------------- Construção DOM 16-bit --------------------

  const overlay = document.createElement('div');
  overlay.id = 'wasd-touch-overlay';
  overlay.className = 'wt-overlay';
  overlay.hidden = true;
  overlay.setAttribute('aria-label', 'Controle Híbrido WASD e Mouse por toque');

  // Camada de grade do modo edição
  const editGrid = document.createElement('div');
  editGrid.className = 'wt-edit-grid';
  editGrid.hidden = true;

  // Superfície de câmera / toque cobrindo toda a tela por baixo dos botões flutuantes
  const lookpad = document.createElement('div');
  lookpad.id = 'wt-lookpad';
  lookpad.className = 'wt-lookpad';
  lookpad.setAttribute('aria-label', 'Área de visão e mira por toque');

  const lookHint = document.createElement('span');
  lookHint.className = 'wt-look-hint';
  lookHint.textContent = '🔄 ARRASTE P/ GIRAR CÂMERA';
  lookpad.append(lookHint);

  // Camada de widgets posicionáveis em %
  const widgetLayer = document.createElement('div');
  widgetLayer.className = 'wt-widget-layer';

  // Barra compacta no topo (left: 56px p/ não tampar o ícone do olho)
  const topbar = document.createElement('div');
  topbar.className = 'wt-topbar';

  const modeSeg = document.createElement('div');
  modeSeg.className = 'wt-seg';
  modeSeg.setAttribute('role', 'group');
  modeSeg.setAttribute('aria-label', 'Modo do mouse no toque');

  const orbitModeBtn = document.createElement('button');
  orbitModeBtn.id = 'wt-mode-orbit';
  orbitModeBtn.type = 'button';
  orbitModeBtn.className = 'wt-top-btn';
  orbitModeBtn.textContent = '🔄 Órbita';
  orbitModeBtn.title = 'Câmera 3ª pessoa (Roblox / MMOs): segura botão direito ao girar';

  const camModeBtn = document.createElement('button');
  camModeBtn.id = 'wt-mode-cam';
  camModeBtn.type = 'button';
  camModeBtn.className = 'wt-top-btn';
  camModeBtn.textContent = '🎯 FPS';
  camModeBtn.title = 'Câmera livre (FPS / Shift-Lock / Minecraft)';

  const invModeBtn = document.createElement('button');
  invModeBtn.id = 'wt-mode-inv';
  invModeBtn.type = 'button';
  invModeBtn.className = 'wt-top-btn';
  invModeBtn.textContent = '🖱 Toque';
  invModeBtn.title = 'Menus e inventário: toque direto para clicar';

  modeSeg.append(orbitModeBtn, camModeBtn, invModeBtn);

  const sprintBtn = document.createElement('button');
  sprintBtn.id = 'wt-autosprint-btn';
  sprintBtn.type = 'button';
  sprintBtn.className = 'wt-top-btn';
  sprintBtn.textContent = '🏃 Auto-Sprint';

  const sensBtn = document.createElement('button');
  sensBtn.id = 'wt-sens-btn';
  sensBtn.type = 'button';
  sensBtn.className = 'wt-top-btn';
  sensBtn.textContent = 'Sens: Normal';

  const editLayoutBtn = document.createElement('button');
  editLayoutBtn.id = 'wt-edit-layout-btn';
  editLayoutBtn.type = 'button';
  editLayoutBtn.className = 'wt-top-btn is-edit';
  editLayoutBtn.textContent = '✎ Editar';
  editLayoutBtn.title = 'Mover, redimensionar, ocultar botões ou trocar preset';

  const exitBtn = document.createElement('button');
  exitBtn.id = 'wt-exit-btn';
  exitBtn.type = 'button';
  exitBtn.className = 'wt-top-btn is-danger';
  exitBtn.textContent = '× Sair';

  const topGroupLeft = document.createElement('div');
  topGroupLeft.className = 'wt-top-group';
  topGroupLeft.append(modeSeg, sprintBtn, sensBtn);

  const topGroupRight = document.createElement('div');
  topGroupRight.className = 'wt-top-group';
  topGroupRight.append(editLayoutBtn, exitBtn);

  topbar.append(topGroupLeft, topGroupRight);

  // -------------------- Dock do Editor de Layout --------------------

  const editorDock = document.createElement('div');
  editorDock.id = 'wt-editor-dock';
  editorDock.className = 'wt-editor-dock';
  editorDock.hidden = true;
  editorDock.addEventListener('pointerdown', (e) => e.stopPropagation());

  const dockRowTop = document.createElement('div');
  dockRowTop.className = 'wt-ed-row';

  const presetGroup = document.createElement('div');
  presetGroup.className = 'wt-ed-group';
  const presetLabel = document.createElement('span');
  presetLabel.className = 'wt-ed-lbl';
  presetLabel.textContent = 'Preset:';
  presetGroup.append(presetLabel);

  const presetBtns = new Map();
  for (const preset of Object.values(WASD_LAYOUT_PRESETS)) {
    const pb = document.createElement('button');
    pb.type = 'button';
    pb.className = 'wt-ed-btn';
    pb.textContent = preset.label;
    pb.dataset.preset = preset.id;
    pb.addEventListener('click', (e) => {
      e.stopPropagation();
      layout = normalizeWasdLayout(null, preset.id);
      if (!layout.widgets[selectedWidgetId]?.visible) {
        selectedWidgetId = WASD_WIDGET_IDS.find((id) => layout.widgets[id].visible) || 'stick';
      }
      persist();
      applyLayoutToDom();
      refreshEditorDock();
      showToast(`Layout "${preset.label}" aplicado!`);
    });
    presetBtns.set(preset.id, pb);
    presetGroup.append(pb);
  }

  const actionsEdGroup = document.createElement('div');
  actionsEdGroup.className = 'wt-ed-group';

  const resetEdBtn = document.createElement('button');
  resetEdBtn.type = 'button';
  resetEdBtn.className = 'wt-ed-btn';
  resetEdBtn.textContent = '↺ Resetar';
  resetEdBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout = normalizeWasdLayout(null, layout.preset);
    persist();
    applyLayoutToDom();
    refreshEditorDock();
    showToast('Layout restaurado ao padrão do preset.');
  });

  const saveEdBtn = document.createElement('button');
  saveEdBtn.id = 'wt-editor-save';
  saveEdBtn.type = 'button';
  saveEdBtn.className = 'wt-ed-btn is-save';
  saveEdBtn.textContent = '✓ Salvar';
  saveEdBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setEditing(false);
    showToast('✓ Layout WASD salvo!');
  });

  actionsEdGroup.append(resetEdBtn, saveEdBtn);
  dockRowTop.append(presetGroup, actionsEdGroup);

  const dockRowMid = document.createElement('div');
  dockRowMid.className = 'wt-ed-row';

  const selName = document.createElement('span');
  selName.className = 'wt-ed-selected-name';
  selName.textContent = 'Pulo (Espaço)';

  const sizeGroup = document.createElement('div');
  sizeGroup.className = 'wt-ed-group';
  const sizeDownBtn = document.createElement('button');
  sizeDownBtn.type = 'button';
  sizeDownBtn.className = 'wt-ed-btn';
  sizeDownBtn.textContent = '−';
  sizeDownBtn.title = 'Diminuir botão selecionado';

  const sizeVal = document.createElement('span');
  sizeVal.className = 'wt-ed-val';
  sizeVal.textContent = 'Tam 100%';

  const sizeUpBtn = document.createElement('button');
  sizeUpBtn.type = 'button';
  sizeUpBtn.className = 'wt-ed-btn';
  sizeUpBtn.textContent = '+';
  sizeUpBtn.title = 'Aumentar botão selecionado';

  const hideSelBtn = document.createElement('button');
  hideSelBtn.type = 'button';
  hideSelBtn.className = 'wt-ed-btn is-warn';
  hideSelBtn.textContent = 'Ocultar';

  sizeGroup.append(sizeDownBtn, sizeVal, sizeUpBtn, hideSelBtn);

  const opGroup = document.createElement('div');
  opGroup.className = 'wt-ed-group';
  const opDownBtn = document.createElement('button');
  opDownBtn.type = 'button';
  opDownBtn.className = 'wt-ed-btn';
  opDownBtn.textContent = '−';
  opDownBtn.title = 'Mais transparente';

  const opVal = document.createElement('span');
  opVal.className = 'wt-ed-val';
  opVal.textContent = 'Opac 86%';

  const opUpBtn = document.createElement('button');
  opUpBtn.type = 'button';
  opUpBtn.className = 'wt-ed-btn';
  opUpBtn.textContent = '+';
  opUpBtn.title = 'Mais visível';

  opGroup.append(opDownBtn, opVal, opUpBtn);
  dockRowMid.append(selName, sizeGroup, opGroup);

  const hiddenRow = document.createElement('div');
  hiddenRow.className = 'wt-ed-hidden-row';
  hiddenRow.hidden = true;

  editorDock.append(dockRowTop, dockRowMid, hiddenRow);

  // -------------------- Fábrica de Widgets Posicionáveis --------------------

  const widgetEls = new Map(); // id -> { wrap, grantType: 'keyboard'|'mouse' }

  function registerWidget(id, contentEl, grantType) {
    const wrap = document.createElement('div');
    wrap.className = `wt-widget is-w-${id.toLowerCase()}`;
    wrap.dataset.widgetId = id;
    wrap.append(contentEl);

    // Captura arraste/seleção em modo Edição ANTES dos controles normais
    wrap.addEventListener('pointerdown', (e) => {
      if (!editing) return;
      e.preventDefault();
      e.stopPropagation();
      selectedWidgetId = id;
      const rect = overlay.getBoundingClientRect();
      const cfg = layout.widgets[id];
      editDrag = {
        id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPctX: cfg.x,
        startPctY: cfg.y,
        rect,
      };
      wrap.setPointerCapture?.(e.pointerId);
      wrap.classList.add('is-dragging-edit');
      refreshEditorSelection();
    }, true);

    wrap.addEventListener('pointermove', (e) => {
      if (!editing || !editDrag || editDrag.id !== id || editDrag.pointerId !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dxPct = ((e.clientX - editDrag.startX) / Math.max(1, editDrag.rect.width)) * 100;
      const dyPct = ((e.clientY - editDrag.startY) / Math.max(1, editDrag.rect.height)) * 100;
      const cfg = layout.widgets[id];
      cfg.x = Math.round(clampNum(editDrag.startPctX + dxPct, 4, 96, cfg.x) * 2) / 2;
      cfg.y = Math.round(clampNum(editDrag.startPctY + dyPct, 12, 95, cfg.y) * 2) / 2;
      applySingleWidgetStyle(id);
    }, true);

    function finishEditDrag(e) {
      if (!editDrag || editDrag.id !== id || editDrag.pointerId !== e.pointerId) return;
      editDrag = null;
      wrap.classList.remove('is-dragging-edit');
      persist();
    }

    wrap.addEventListener('pointerup', finishEditDrag, true);
    wrap.addEventListener('lostpointercapture', finishEditDrag, true);
    wrap.addEventListener('pointercancel', finishEditDrag, true);

    widgetLayer.append(wrap);
    widgetEls.set(id, { wrap, grantType });
    return wrap;
  }

  // 1. Analógico Virtual WASD
  const stickBase = document.createElement('div');
  stickBase.className = 'wt-stick-base';
  stickBase.setAttribute('aria-label', 'Analógico virtual WASD');

  const sprintRing = document.createElement('div');
  sprintRing.className = 'wt-sprint-ring';
  const sprintRingTag = document.createElement('span');
  sprintRingTag.className = 'wt-sprint-tag';
  sprintRingTag.textContent = 'CORRER';
  sprintRing.append(sprintRingTag);

  const dirLabels = {};
  for (const dir of ['W', 'A', 'S', 'D']) {
    const lbl = document.createElement('span');
    lbl.className = `wt-stick-dir is-${dir.toLowerCase()}`;
    lbl.textContent = dir;
    dirLabels[dir] = lbl;
    stickBase.append(lbl);
  }

  const stickKnob = document.createElement('div');
  stickKnob.className = 'wt-stick-knob';

  stickBase.append(sprintRing, stickKnob);
  registerWidget('stick', stickBase, 'keyboard');

  // 2. Helpers de botões de teclado e mouse
  function createHoldKeyBtn(label, keyId, cls = 'wt-key-btn') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = label;
    btn.dataset.keyId = keyId;
    btn.setAttribute('aria-label', `Tecla ${label}`);

    btn.addEventListener('pointerdown', (e) => {
      if (!active || editing) return;
      e.preventDefault();
      e.stopPropagation();
      btn.setPointerCapture?.(e.pointerId);
      buttonKeyPointers.set(e.pointerId, { keyId, btnEl: btn });
      btn.classList.add('is-pressed');
      if (HOTBAR_KEYS.includes(keyId)) {
        activeHotbar = keyId;
        refreshHotbarUi();
      }
      vibrate(8);
      syncCombinedKeys();
    });

    function releaseBtnPointer(e) {
      const entry = buttonKeyPointers.get(e.pointerId);
      if (!entry || entry.btnEl !== btn) return;
      buttonKeyPointers.delete(e.pointerId);
      const stillHeldOnBtn = [...buttonKeyPointers.values()].some((p) => p.btnEl === btn);
      if (!stillHeldOnBtn) btn.classList.remove('is-pressed');
      syncCombinedKeys();
    }

    btn.addEventListener('pointerup', releaseBtnPointer);
    btn.addEventListener('lostpointercapture', releaseBtnPointer);
    btn.addEventListener('pointercancel', (e) => {
      e.stopPropagation();
      releaseAll();
    });
    return btn;
  }

  function createHoldMouseBtn(label, mouseBtn, cls) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = label;
    btn.dataset.mouseBtn = mouseBtn;

    btn.addEventListener('pointerdown', (e) => {
      if (!active || editing) return;
      e.preventDefault();
      e.stopPropagation();
      btn.setPointerCapture?.(e.pointerId);
      mouseBtnPointers.set(e.pointerId, { button: mouseBtn, btnEl: btn });
      btn.classList.add('is-pressed');
      vibrate(10);
      syncCombinedMouseButtons();
    });

    function releaseMousePointer(e) {
      const entry = mouseBtnPointers.get(e.pointerId);
      if (!entry || entry.btnEl !== btn) return;
      mouseBtnPointers.delete(e.pointerId);
      const stillHeldOnBtn = [...mouseBtnPointers.values()].some((p) => p.btnEl === btn);
      if (!stillHeldOnBtn) btn.classList.remove('is-pressed');
      syncCombinedMouseButtons();
    }

    btn.addEventListener('pointerup', releaseMousePointer);
    btn.addEventListener('lostpointercapture', releaseMousePointer);
    btn.addEventListener('pointercancel', (e) => {
      e.stopPropagation();
      releaseAll();
    });
    return btn;
  }

  // Registro individual de todos os controles posicionáveis
  registerWidget('Space', createHoldKeyBtn('⬆ Pulo', 'Space', 'wt-key-btn is-space'), 'keyboard');
  registerWidget('Left', createHoldMouseBtn('🔥 Esq', 'Left', 'wt-mouse-btn is-fire'), 'mouse');
  registerWidget('Right', createHoldMouseBtn('🎯 Dir', 'Right', 'wt-mouse-btn is-aim'), 'mouse');
  registerWidget('E', createHoldKeyBtn('E', 'E', 'wt-key-btn is-act is-cyan'), 'keyboard');
  registerWidget('Shift', createHoldKeyBtn('Shift', 'Shift', 'wt-key-btn'), 'keyboard');
  registerWidget('Ctrl', createHoldKeyBtn('Ctrl', 'Ctrl', 'wt-key-btn'), 'keyboard');
  registerWidget('Q', createHoldKeyBtn('Q', 'Q', 'wt-key-btn is-act'), 'keyboard');
  registerWidget('R', createHoldKeyBtn('R', 'R', 'wt-key-btn is-act'), 'keyboard');
  registerWidget('F', createHoldKeyBtn('F', 'F', 'wt-key-btn is-act'), 'keyboard');
  registerWidget('Esc', createHoldKeyBtn('Esc', 'Esc', 'wt-key-btn is-mini'), 'keyboard');
  registerWidget('Tab', createHoldKeyBtn('Tab', 'Tab', 'wt-key-btn is-mini'), 'keyboard');

  // Hotbar 1-5
  const hotbarWrap = document.createElement('div');
  hotbarWrap.className = 'wt-hotbar';
  hotbarWrap.setAttribute('role', 'group');
  hotbarWrap.setAttribute('aria-label', 'Atalhos 1 a 5');
  const hotbarBtns = new Map();
  for (const digit of HOTBAR_KEYS) {
    const b = createHoldKeyBtn(digit, digit, 'wt-hot-btn');
    hotbarBtns.set(digit, b);
    hotbarWrap.append(b);
  }
  registerWidget('hotbar', hotbarWrap, 'keyboard');

  // Roda do mouse (▲ / ▼)
  const wheelWrap = document.createElement('div');
  wheelWrap.className = 'wt-wheel';

  const wheelUpBtn = document.createElement('button');
  wheelUpBtn.type = 'button';
  wheelUpBtn.className = 'wt-wheel-btn';
  wheelUpBtn.textContent = '▲';
  wheelUpBtn.title = 'Roda do mouse para cima';
  wheelUpBtn.setAttribute('aria-label', 'Rolar roda do mouse para cima');
  wheelUpBtn.addEventListener('pointerdown', (e) => {
    if (editing) return;
    e.preventDefault();
    e.stopPropagation();
    sendWheel(120);
  });

  const wheelDownBtn = document.createElement('button');
  wheelDownBtn.type = 'button';
  wheelDownBtn.className = 'wt-wheel-btn';
  wheelDownBtn.textContent = '▼';
  wheelDownBtn.title = 'Roda do mouse para baixo';
  wheelDownBtn.setAttribute('aria-label', 'Rolar roda do mouse para baixo');
  wheelDownBtn.addEventListener('pointerdown', (e) => {
    if (editing) return;
    e.preventDefault();
    e.stopPropagation();
    sendWheel(-120);
  });

  wheelWrap.append(wheelUpBtn, wheelDownBtn);
  registerWidget('wheel', wheelWrap, 'mouse');

  overlay.append(lookpad, editGrid, widgetLayer, editorDock, topbar);
  if (stage) {
    stage.append(overlay);
  }

  // -------------------- Aplicação de Layout & Ações do Editor --------------------

  function applySingleWidgetStyle(id) {
    const entry = widgetEls.get(id);
    const cfg = layout.widgets[id];
    if (!entry || !cfg) return;
    entry.wrap.hidden = !cfg.visible;
    entry.wrap.style.left = `${cfg.x}%`;
    entry.wrap.style.top = `${cfg.y}%`;
    entry.wrap.style.transform = `translate(-50%, -50%) scale(${cfg.scale})`;
  }

  function applyLayoutToDom() {
    widgetLayer.style.setProperty('--wt-opacity', String(layout.opacity));
    for (const id of WASD_WIDGET_IDS) {
      applySingleWidgetStyle(id);
    }
  }

  function refreshEditorSelection() {
    for (const [id, entry] of widgetEls.entries()) {
      entry.wrap.classList.toggle('is-selected-widget', editing && id === selectedWidgetId);
    }
    refreshEditorDock();
  }

  function refreshEditorDock() {
    editorDock.hidden = !editing;
    editGrid.hidden = !editing;
    overlay.classList.toggle('is-editing', editing);
    editLayoutBtn.setAttribute('aria-pressed', String(editing));
    editLayoutBtn.textContent = editing ? '✓ Pronto' : '✎ Editar';
    if (!editing) return;

    for (const [pid, btn] of presetBtns.entries()) {
      btn.setAttribute('aria-pressed', String(layout.preset === pid));
    }

    const selCfg = layout.widgets[selectedWidgetId];
    selName.textContent = WIDGET_LABELS[selectedWidgetId] || selectedWidgetId;
    sizeVal.textContent = `Tam ${Math.round((selCfg?.scale || 1) * 100)}%`;
    opVal.textContent = `Opac ${Math.round(layout.opacity * 100)}%`;
    hideSelBtn.disabled = selectedWidgetId === 'stick';
    hideSelBtn.title = selectedWidgetId === 'stick'
      ? 'O analógico WASD fica sempre visível'
      : 'Ocultar este botão da tela';

    hiddenRow.replaceChildren();
    const hiddenIds = WASD_WIDGET_IDS.filter((id) => !layout.widgets[id].visible);
    hiddenRow.hidden = hiddenIds.length === 0;
    if (hiddenIds.length > 0) {
      const lbl = document.createElement('span');
      lbl.className = 'wt-ed-lbl';
      lbl.textContent = 'Ocultos (+ adicionar):';
      hiddenRow.append(lbl);
      for (const hid of hiddenIds) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'wt-ed-chip';
        chip.textContent = `+ ${WIDGET_LABELS[hid] || hid}`;
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          layout.widgets[hid].visible = true;
          selectedWidgetId = hid;
          persist();
          applyLayoutToDom();
          refreshEditorSelection();
        });
        hiddenRow.append(chip);
      }
    }
  }

  sizeDownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const cfg = layout.widgets[selectedWidgetId];
    if (!cfg) return;
    cfg.scale = Math.round(clampNum(cfg.scale - 0.1, 0.6, 1.6, cfg.scale) * 20) / 20;
    persist();
    applySingleWidgetStyle(selectedWidgetId);
    refreshEditorDock();
  });

  sizeUpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const cfg = layout.widgets[selectedWidgetId];
    if (!cfg) return;
    cfg.scale = Math.round(clampNum(cfg.scale + 0.1, 0.6, 1.6, cfg.scale) * 20) / 20;
    persist();
    applySingleWidgetStyle(selectedWidgetId);
    refreshEditorDock();
  });

  hideSelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (selectedWidgetId === 'stick') return;
    layout.widgets[selectedWidgetId].visible = false;
    selectedWidgetId = WASD_WIDGET_IDS.find((id) => layout.widgets[id].visible) || 'stick';
    persist();
    applyLayoutToDom();
    refreshEditorSelection();
  });

  opDownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout.opacity = Math.round(clampNum(layout.opacity - 0.1, 0.3, 1.0, layout.opacity) * 100) / 100;
    persist();
    applyLayoutToDom();
    refreshEditorDock();
  });

  opUpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    layout.opacity = Math.round(clampNum(layout.opacity + 0.1, 0.3, 1.0, layout.opacity) * 100) / 100;
    persist();
    applyLayoutToDom();
    refreshEditorDock();
  });

  function setEditing(on) {
    const next = Boolean(on);
    if (editing === next) return;
    if (next) {
      releaseAll();
      if (!layout.widgets[selectedWidgetId]?.visible) {
        selectedWidgetId = WASD_WIDGET_IDS.find((id) => layout.widgets[id].visible) || 'stick';
      }
    } else {
      editDrag = null;
      persist();
    }
    editing = next;
    refreshEditorSelection();
  }

  // -------------------- Lógica do Analógico Virtual WASD --------------------

  function renderStickVisual(nx, ny, state) {
    const maxOffset = Math.max(24, (stickBase.clientWidth || 124) * 0.36);
    const mag = Math.hypot(nx, ny);
    const scale = mag > 1 ? 1 / mag : 1;
    const kx = nx * scale * maxOffset;
    const ky = ny * scale * maxOffset;
    stickKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

    dirLabels.W.classList.toggle('is-lit', state.W);
    dirLabels.A.classList.toggle('is-lit', state.A);
    dirLabels.S.classList.toggle('is-lit', state.S);
    dirLabels.D.classList.toggle('is-lit', state.D);
    stickBase.classList.toggle('is-sprinting', state.Shift && autoSprint);
  }

  function resetStickVisual() {
    stickBase.classList.remove('is-floating', 'is-sprinting');
    stickKnob.style.transform = 'translate3d(0px, 0px, 0)';
    for (const lbl of Object.values(dirLabels)) {
      lbl.classList.remove('is-lit');
    }
  }

  function updateStickFromPoint(clientX, clientY) {
    if (!stickPointer) return;
    const dx = clientX - stickPointer.cx;
    const dy = clientY - stickPointer.cy;
    const nx = dx / stickPointer.maxR;
    const ny = dy / stickPointer.maxR;
    const next = stickVectorToWasd(nx, ny, {
      deadzone: 0.22,
      sprintThreshold: autoSprint ? 0.86 : Infinity,
    });
    stickKeys = next;
    renderStickVisual(nx, ny, next);
    syncCombinedKeys();
  }

  stickBase.addEventListener('pointerdown', (e) => {
    if (!active || editing || stickPointer) return;
    e.preventDefault();
    e.stopPropagation();
    stickBase.setPointerCapture?.(e.pointerId);
    const rect = stickBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const half = Math.max(40, rect.width / 2);
    stickBase.classList.add('is-floating');
    stickPointer = {
      id: e.pointerId,
      cx,
      cy,
      maxR: Math.max(34, half * 0.82),
    };
    updateStickFromPoint(e.clientX, e.clientY);
  });

  stickBase.addEventListener('pointermove', (e) => {
    if (!stickPointer || stickPointer.id !== e.pointerId) return;
    e.preventDefault();
    updateStickFromPoint(e.clientX, e.clientY);
  });

  function endStickPointer(e) {
    if (!stickPointer || stickPointer.id !== e.pointerId) return;
    stickPointer = null;
    stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
    resetStickVisual();
    syncCombinedKeys();
  }

  stickBase.addEventListener('pointerup', endStickPointer);
  stickBase.addEventListener('lostpointercapture', endStickPointer);
  stickBase.addEventListener('pointercancel', (e) => {
    e.stopPropagation();
    releaseAll();
  });

  // -------------------- Lógica do Lookpad (Câmera 3D + Inventário) --------------------

  function spawnTapRipple(clientX, clientY) {
    const lr = lookpad.getBoundingClientRect();
    const r = document.createElement('div');
    r.className = 'wt-tap-ripple';
    r.style.left = `${Math.round(clientX - lr.left)}px`;
    r.style.top = `${Math.round(clientY - lr.top)}px`;
    lookpad.append(r);
    setTimeout(() => r.remove(), 260);
  }

  let lookHintTimer = null;
  function flashLookHint() {
    if (lookHintTimer) {
      clearTimeout(lookHintTimer);
      lookHintTimer = null;
    }
    lookHint.hidden = false;
    lookHintTimer = setTimeout(() => {
      lookHintTimer = null;
      lookHint.hidden = true;
    }, 10000);
  }

  function centerCursorInViewport() {
    const video = getVideo?.();
    if (!video) return;
    const rect = video.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const norm = mapClientToHost(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5);
    if (norm) queueMouseMoveAbs(norm, true);
  }

  lookpad.addEventListener('pointerdown', (e) => {
    if (!active || editing || lookPointer) return;
    e.preventDefault();
    e.stopPropagation();
    lookpad.setPointerCapture?.(e.pointerId);

    const now = performance.now();
    lookPointer = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: now,
      moved: false,
      invDragging: false,
      orbitDragging: false,
    };

    if (mode === 'inventory' && grant?.mouse) {
      const norm = mapClientToHost(e.clientX, e.clientY);
      if (norm) queueMouseMoveAbs(norm, true);
    }
  });

  lookpad.addEventListener('pointermove', (e) => {
    if (!lookPointer || lookPointer.id !== e.pointerId) return;
    e.preventDefault();

    const now = performance.now();
    const dxPx = e.clientX - lookPointer.lastX;
    const dyPx = e.clientY - lookPointer.lastY;
    const dtMs = Math.max(1, now - lookPointer.lastT);
    lookPointer.lastX = e.clientX;
    lookPointer.lastY = e.clientY;
    lookPointer.lastT = now;

    const totalDist = Math.hypot(e.clientX - lookPointer.startX, e.clientY - lookPointer.startY);
    if (totalDist > 4) lookPointer.moved = true;

    if (mode === 'orbit') {
      if (!grant?.mouse) return;
      if (!lookPointer.orbitDragging && totalDist > 3) {
        centerCursorInViewport();
        lookPointer.orbitDragging = true;
        syncCombinedMouseButtons();
      }
      if (lookPointer.orbitDragging) {
        const sens = WASD_SENSITIVITIES[sensIdx]?.value || 1.35;
        const delta = computeTrackpadDelta(dxPx, dyPx, dtMs, sens);
        if (delta.dx !== 0 || delta.dy !== 0) {
          queueMouseMoveRel(delta.dx, delta.dy);
        }
      }
      return;
    }

    if (mode === 'camera') {
      if (!grant?.mouse) return;
      const sens = WASD_SENSITIVITIES[sensIdx]?.value || 1.35;
      const delta = computeTrackpadDelta(dxPx, dyPx, dtMs, sens);
      if (delta.dx !== 0 || delta.dy !== 0) {
        queueMouseMoveRel(delta.dx, delta.dy);
      }
      return;
    }

    if (grant?.mouse) {
      const norm = mapClientToHost(e.clientX, e.clientY);
      if (norm) queueMouseMoveAbs(norm, false);
      if (lookPointer.moved && !lookPointer.invDragging) {
        lookPointer.invDragging = true;
        flushMouseMoveAbs();
        syncCombinedMouseButtons();
      }
    }
  });

  function endLookPointer(e) {
    if (!lookPointer || lookPointer.id !== e.pointerId) return;
    const lp = lookPointer;
    lookPointer = null;

    if (mode === 'orbit') {
      flushMouseMoveRel();
      if (lp.orbitDragging) syncCombinedMouseButtons();
      return;
    }
    if (mode === 'camera') {
      flushMouseMoveRel();
      return;
    }
    if (lp.invDragging) {
      flushMouseMoveAbs();
      syncCombinedMouseButtons();
      return;
    }
    if (grant?.mouse && !lp.moved) {
      const norm = mapClientToHost(e.clientX, e.clientY);
      if (norm) queueMouseMoveAbs(norm, true);
      sendHid({ MouseButton: { button: 'Left', pressed: true } });
      sendHid({ MouseButton: { button: 'Left', pressed: false } });
      spawnTapRipple(e.clientX, e.clientY);
      vibrate(8);
    }
  }

  lookpad.addEventListener('pointerup', endLookPointer);
  lookpad.addEventListener('lostpointercapture', endLookPointer);
  lookpad.addEventListener('pointercancel', (e) => {
    e.stopPropagation();
    releaseAll();
  });

  // -------------------- Ações da Barra Superior --------------------

  topbar.addEventListener('pointerdown', (e) => e.stopPropagation());

  function setMode(next) {
    const target = normalizeWasdMode(next);
    if (mode === target) return;
    flushMouseMoveRel();
    flushMouseMoveAbs();
    if (lookPointer?.invDragging || lookPointer?.orbitDragging) {
      lookPointer.invDragging = false;
      lookPointer.orbitDragging = false;
      syncCombinedMouseButtons();
    }
    lookPointer = null;
    mode = target;
    persist();
    refreshUi();
    flashLookHint();
    showToast(
      mode === 'orbit'
        ? '🔄 Modo Órbita (Roblox): arraste a tela para girar a câmera 3D!'
        : mode === 'camera'
          ? '🎯 Modo FPS: arraste a tela para mirar livremente (Shift-Lock / 1ª pessoa).'
          : '🖱 Modo Toque: toque direto na tela para menus e inventário.',
    );
  }

  orbitModeBtn.addEventListener('click', (e) => { e.stopPropagation(); setMode('orbit'); });
  camModeBtn.addEventListener('click', (e) => { e.stopPropagation(); setMode('camera'); });
  invModeBtn.addEventListener('click', (e) => { e.stopPropagation(); setMode('inventory'); });

  sprintBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    autoSprint = !autoSprint;
    persist();
    refreshUi();
    if (!autoSprint && stickKeys.Shift) {
      stickKeys = { ...stickKeys, Shift: false };
      stickBase.classList.remove('is-sprinting');
      syncCombinedKeys();
    }
    showToast(autoSprint ? '🏃 Auto-Sprint ativado na borda dourada do analógico.' : 'Auto-Sprint desativado.');
  });

  sensBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sensIdx = (sensIdx + 1) % WASD_SENSITIVITIES.length;
    persist();
    refreshUi();
    showToast(`Sensibilidade da câmera: ${WASD_SENSITIVITIES[sensIdx].label}`);
  });

  editLayoutBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setEditing(!editing);
    if (editing) {
      showToast('✎ Modo Editor: arraste qualquer botão, ajuste tamanho ou escolha um preset!');
    } else {
      showToast('✓ Layout WASD salvo!');
    }
  });

  exitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setActive(false);
  });

  // -------------------- Fail-Safe Total & UI Sync --------------------

  function releaseAll() {
    if (relFlushTimer) { clearTimeout(relFlushTimer); relFlushTimer = null; }
    if (absFlushTimer) { clearTimeout(absFlushTimer); absFlushTimer = null; }
    accumRelDx = 0;
    accumRelDy = 0;
    pendingAbsNorm = null;

    stickPointer = null;
    lookPointer = null;
    stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
    resetStickVisual();

    for (const { btnEl } of buttonKeyPointers.values()) btnEl.classList.remove('is-pressed');
    buttonKeyPointers.clear();

    for (const { btnEl } of mouseBtnPointers.values()) btnEl.classList.remove('is-pressed');
    mouseBtnPointers.clear();

    for (const keyId of [...transmittedKeys]) sendKeyEdge(keyId, false);
    transmittedKeys.clear();

    for (const btn of [...transmittedMouse]) sendMouseButtonEdge(btn, false);
    transmittedMouse.clear();

    getClient?.()?.releaseAllInputs?.();
  }

  function refreshHotbarUi() {
    for (const [digit, btn] of hotbarBtns.entries()) {
      btn.classList.toggle('is-selected', digit === activeHotbar);
    }
  }

  function refreshUi() {
    overlay.hidden = !active;
    if (!active) return;

    orbitModeBtn.setAttribute('aria-pressed', String(mode === 'orbit'));
    camModeBtn.setAttribute('aria-pressed', String(mode === 'camera'));
    invModeBtn.setAttribute('aria-pressed', String(mode === 'inventory'));
    sprintBtn.setAttribute('aria-pressed', String(autoSprint));
    sensBtn.textContent = `Sens: ${WASD_SENSITIVITIES[sensIdx].label}`;

    overlay.classList.toggle('is-inventory', mode === 'inventory');
    stickBase.classList.toggle('has-autosprint', autoSprint);
    lookHint.textContent = mode === 'orbit'
      ? '🔄 ARRASTE P/ GIRAR CÂMERA'
      : mode === 'camera'
        ? '🎯 ARRASTE P/ OLHAR'
        : '🖱 TOQUE P/ CLICAR';

    const hasKb = Boolean(grant?.keyboard);
    const hasMouse = Boolean(grant?.mouse);
    lookpad.classList.toggle('is-no-grant', !hasMouse);
    for (const { wrap, grantType } of widgetEls.values()) {
      const ok = grantType === 'mouse' ? hasMouse : hasKb;
      wrap.classList.toggle('is-no-grant', !ok);
    }

    applyLayoutToDom();
    refreshEditorSelection();
    refreshHotbarUi();
  }

  function onBlurOrHide() {
    if (active || transmittedKeys.size > 0 || transmittedMouse.size > 0) {
      releaseAll();
    }
  }

  function onVisibilityChange() {
    if (document.hidden) onBlurOrHide();
  }

  function onOverlayPointerCancel() {
    releaseAll();
  }

  overlay.addEventListener('pointercancel', onOverlayPointerCancel);
  window.addEventListener('blur', onBlurOrHide);
  window.addEventListener('pagehide', onBlurOrHide);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // -------------------- API Pública --------------------

  function setActive(on) {
    const canUse = Boolean(grant && (grant.mouse || grant.keyboard));
    const want = Boolean(on);
    if (want && !canUse) {
      showToast('Peça ao Host permissão de Teclado/Mouse para usar o Controle WASD.', true);
      if (active) {
        editing = false;
        active = false;
        releaseAll();
        refreshUi();
        onActiveChanged?.(false);
      }
      return false;
    }
    if (want === active) {
      refreshUi();
      return active;
    }
    if (!want) {
      editing = false;
      releaseAll();
    }
    active = want;
    refreshUi();
    onActiveChanged?.(active);
    if (active) {
      flashLookHint();
      showToast('🎮 WASD ativo! Toque em "✎ Editar" para mover ou redimensionar qualquer botão.');
    } else if (lookHintTimer) {
      clearTimeout(lookHintTimer);
      lookHintTimer = null;
    }
    return active;
  }

  function setInputGrant(next) {
    const normalized = next && (next.mouse || next.keyboard)
      ? { mouse: Boolean(next.mouse), keyboard: Boolean(next.keyboard) }
      : null;
    const lostMouse = Boolean(grant?.mouse && !normalized?.mouse);
    const lostKeyboard = Boolean(grant?.keyboard && !normalized?.keyboard);
    grant = normalized;

    if (!grant) {
      editing = false;
      releaseAll();
      if (active) {
        active = false;
        refreshUi();
        onActiveChanged?.(false);
      } else {
        refreshUi();
      }
      return;
    }
    if (lostMouse || lostKeyboard) releaseAll();
    refreshUi();
  }

  function reset() {
    grant = null;
    editing = false;
    releaseAll();
    if (active) {
      active = false;
      refreshUi();
      onActiveChanged?.(false);
    } else {
      refreshUi();
    }
  }

  function destroy() {
    if (lookHintTimer) { clearTimeout(lookHintTimer); lookHintTimer = null; }
    editing = false;
    releaseAll();
    overlay.removeEventListener('pointercancel', onOverlayPointerCancel);
    window.removeEventListener('blur', onBlurOrHide);
    window.removeEventListener('pagehide', onBlurOrHide);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    overlay.remove();
  }

  refreshUi();

  return {
    isActive: () => active,
    isEditing: () => editing,
    setEditing,
    setInputGrant,
    setActive,
    reset,
    destroy,
  };
}
