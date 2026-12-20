// KamiHub v1.5.0 • Controle Híbrido WASD + Mouse no Touch (Câmera 3D + Inventário).
// Zero manipulação insegura de markup: DOM 100% construído via createElement/textContent.
// Funções puras (scancodes, analógico 8 direções + auto-sprint e diff de teclas) testáveis em Node.

import {
  CODE_TO_SCANCODE,
  computeTrackpadDelta,
  mapTouchToHostNorm,
} from './remote-desk-input.js?v=151';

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

/**
 * Resolve o par `[scancode, extended]` para teclas WASD, teclas rápidas ou hotbar `1..5`.
 * @param {string} keyId
 * @returns {readonly [number, boolean] | null}
 */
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

/**
 * Constrói um evento `KeyScan` compatível com `native_hid.rs` / Win32 SendInput.
 * @param {string} keyId
 * @param {boolean} pressed
 */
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

/**
 * Converte um vetor normalizado de analógico `(nx, ny)` em `[-1..1]`
 * (`ny < 0` = cima = W, `ny > 0` = baixo = S) para o estado booleano `{ W, A, S, D, Shift }`
 * com diagonais limpas em 8 direções (SOCD garantido) e auto-sprint na borda externa.
 *
 * @param {number} nx
 * @param {number} ny
 * @param {{ deadzone?: number, sprintThreshold?: number }} [opts]
 * @returns {{ W: boolean, A: boolean, S: boolean, D: boolean, Shift: boolean }}
 */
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

/**
 * Compara o conjunto de teclas atualmente pressionadas (`prevSet`) com o mapa desejado (`nextMap`)
 * e retorna apenas as transições reais `{ press, release }`, sem mutar os argumentos.
 *
 * @param {Iterable<string>|null|undefined} prevSet
 * @param {Record<string, boolean>|Map<string, boolean>|Set<string>|null|undefined} nextMap
 * @returns {{ press: string[], release: string[] }}
 */
export function diffHeldKeys(prevSet, nextMap) {
  const prev = prevSet instanceof Set ? prevSet : new Set(prevSet || []);
  const nextActive = new Set();

  if (nextMap instanceof Set) {
    for (const k of nextMap) {
      if (typeof k === 'string' && k) nextActive.add(k);
    }
  } else if (nextMap instanceof Map) {
    for (const [k, on] of nextMap.entries()) {
      if (on && typeof k === 'string' && k) nextActive.add(k);
    }
  } else if (nextMap && typeof nextMap === 'object') {
    for (const [k, on] of Object.entries(nextMap)) {
      if (on) nextActive.add(k);
    }
  }

  const press = [];
  const release = [];

  for (const k of nextActive) {
    if (!prev.has(k)) press.push(k);
  }
  for (const k of prev) {
    if (!nextActive.has(k)) release.push(k);
  }

  return { press, release };
}

export const WASD_MODES = Object.freeze(['orbit', 'camera', 'inventory']);

export function normalizeWasdMode(raw) {
  return raw === 'camera' || raw === 'inventory' || raw === 'orbit' ? raw : 'orbit';
}

function loadPrefs() {
  const defaults = { mode: 'orbit', autoSprint: true, sensIdx: 1 };
  try {
    const raw = localStorage.getItem(WASD_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const mode = normalizeWasdMode(parsed?.mode);
    const autoSprint = typeof parsed?.autoSprint === 'boolean' ? parsed.autoSprint : true;
    const idx = Number(parsed?.sensIdx);
    const sensIdx = Number.isInteger(idx) && idx >= 0 && idx < WASD_SENSITIVITIES.length ? idx : 1;
    return { mode, autoSprint, sensIdx };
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

/**
 * Monta o overlay 16-bit de Controle Híbrido WASD + Mouse sobre o palco do vídeo.
 *
 * @param {{
 *   stage: HTMLElement | null,
 *   getVideo?: () => HTMLVideoElement | null,
 *   getFitMode?: () => string,
 *   getCropRect?: () => { x: number, y: number, w: number, h: number } | null,
 *   getClient?: () => { sendInputEvent?: (ev: object) => boolean, releaseAllInputs?: () => number } | null,
 *   onActiveChanged?: (active: boolean) => void,
 *   showToast?: (msg: string, isError?: boolean) => void,
 * }} opts
 */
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
  let grant = null; // { mouse: boolean, keyboard: boolean } | null
  let active = false;
  let mode = prefs.mode; // 'camera' | 'inventory'
  let autoSprint = prefs.autoSprint;
  let sensIdx = prefs.sensIdx;
  let activeHotbar = '1';

  // Estado real transmitido ao host (fonte única de verdade para fail-safe!)
  const transmittedKeys = new Set();
  const transmittedMouse = new Set(); // 'Left' | 'Right'

  // Fontes independentes de teclas seguradas (evita soltar Shift do botão ao soltar o analógico)
  let stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
  const buttonKeyPointers = new Map(); // pointerId -> { keyId, btnEl }
  const mouseBtnPointers = new Map(); // pointerId -> { button: 'Left'|'Right', btnEl }

  // Estado do analógico virtual esquerdo
  let stickPointer = null; // { id, cx, cy, maxR, baseEl }

  // Estado do lookpad direito + coalescência 8 ms
  let lookPointer = null; // { id, startX, startY, lastX, lastY, lastT, moved, invDragging }
  let accumRelDx = 0;
  let accumRelDy = 0;
  let relFlushTimer = null;
  let lastRelSentAt = 0;

  let pendingAbsNorm = null;
  let absFlushTimer = null;
  let lastAbsSentAt = 0;

  // -------------------- Envio HID seguro --------------------

  function sendHid(event) {
    const client = getClient?.();
    if (!client?.sendInputEvent) return false;
    return Boolean(client.sendInputEvent(event));
  }

  function sendKeyEdge(keyId, pressed) {
    if (pressed && !grant?.keyboard) return false;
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
    if (pressed && !grant?.mouse) return false;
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
    for (const [k, on] of Object.entries(stickKeys)) {
      if (on) desired[k] = true;
    }
    for (const { keyId } of buttonKeyPointers.values()) {
      desired[keyId] = true;
    }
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
    if (!grant?.mouse || !active) {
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
    if (!grant?.mouse || !active) return;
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
    if (!pendingAbsNorm || !grant?.mouse || !active) {
      pendingAbsNorm = null;
      return;
    }
    const norm = pendingAbsNorm;
    pendingAbsNorm = null;
    lastAbsSentAt = performance.now();
    sendHid({ MouseMoveAbs: norm });
  }

  function queueMouseMoveAbs(norm, immediate = false) {
    if (!norm || !grant?.mouse || !active) return;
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
    if (!grant?.mouse || !active) return;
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

  // 1. Barra compacta no topo (left: 56px p/ não tampar o ícone do olho)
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
  topGroupRight.append(exitBtn);

  topbar.append(topGroupLeft, topGroupRight);

  // 2. Zona Esquerda: Analógico Virtual WASD + Teclas Rápidas
  const leftZone = document.createElement('div');
  leftZone.className = 'wt-left-zone';

  const stickSurface = document.createElement('div');
  stickSurface.className = 'wt-stick-surface';
  stickSurface.setAttribute('aria-label', 'Analógico virtual WASD');

  const stickBase = document.createElement('div');
  stickBase.className = 'wt-stick-base';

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
  stickSurface.append(stickBase);

  // Teclas auxiliares superiores esquerdas (Esc / Tab)
  const leftSysRow = document.createElement('div');
  leftSysRow.className = 'wt-left-sys';

  // Teclas de polegar ao lado do analógico (Shift, Ctrl, Espaço)
  const leftThumbCol = document.createElement('div');
  leftThumbCol.className = 'wt-left-thumb-keys';

  const keyButtons = [];

  function createHoldKeyBtn(label, keyId, cls = 'wt-key-btn') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = label;
    btn.dataset.keyId = keyId;
    btn.setAttribute('aria-label', `Tecla ${label}`);

    btn.addEventListener('pointerdown', (e) => {
      if (!active) return;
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

    keyButtons.push({ btn, keyId });
    return btn;
  }

  function createHoldMouseBtn(label, mouseBtn, cls) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = label;
    btn.dataset.mouseBtn = mouseBtn;

    btn.addEventListener('pointerdown', (e) => {
      if (!active) return;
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

  leftSysRow.append(
    createHoldKeyBtn('Esc', 'Esc', 'wt-key-btn is-mini'),
    createHoldKeyBtn('Tab', 'Tab', 'wt-key-btn is-mini'),
  );

  leftThumbCol.append(
    createHoldKeyBtn('Shift', 'Shift', 'wt-key-btn'),
    createHoldKeyBtn('Ctrl', 'Ctrl', 'wt-key-btn'),
    createHoldKeyBtn('Espaço', 'Space', 'wt-key-btn is-space'),
  );

  leftZone.append(stickSurface, leftSysRow, leftThumbCol);

  // 3. Zona Direita: Lookpad Amplo + Botões de Ação
  const rightZone = document.createElement('div');
  rightZone.className = 'wt-right-zone';

  const lookpad = document.createElement('div');
  lookpad.id = 'wt-lookpad';
  lookpad.className = 'wt-lookpad';
  lookpad.setAttribute('aria-label', 'Área de visão e mira por toque');

  const lookHint = document.createElement('span');
  lookHint.className = 'wt-look-hint';
  lookHint.textContent = 'ARRASTE P/ OLHAR';
  lookpad.append(lookHint);

  const actionsWrap = document.createElement('div');
  actionsWrap.className = 'wt-actions';

  const actionKeyRow = document.createElement('div');
  actionKeyRow.className = 'wt-action-keys';
  actionKeyRow.append(
    createHoldKeyBtn('Q', 'Q', 'wt-key-btn is-act'),
    createHoldKeyBtn('E', 'E', 'wt-key-btn is-act is-cyan'),
    createHoldKeyBtn('R', 'R', 'wt-key-btn is-act'),
    createHoldKeyBtn('F', 'F', 'wt-key-btn is-act'),
  );

  const mouseActionRow = document.createElement('div');
  mouseActionRow.className = 'wt-mouse-actions';
  const rightClickBtn = createHoldMouseBtn('🎯 Dir', 'Right', 'wt-mouse-btn is-aim');
  const leftClickBtn = createHoldMouseBtn('🔥 Esq', 'Left', 'wt-mouse-btn is-fire');
  mouseActionRow.append(rightClickBtn, leftClickBtn);

  actionsWrap.append(actionKeyRow, mouseActionRow);
  rightZone.append(lookpad, actionsWrap);

  // 4. Faixa Inferior: Hotbar 1-5 + Roda do Mouse (▲ / ▼)
  const bottomBar = document.createElement('div');
  bottomBar.className = 'wt-bottom-bar';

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

  const wheelWrap = document.createElement('div');
  wheelWrap.className = 'wt-wheel';

  const wheelUpBtn = document.createElement('button');
  wheelUpBtn.type = 'button';
  wheelUpBtn.className = 'wt-wheel-btn';
  wheelUpBtn.textContent = '▲';
  wheelUpBtn.title = 'Roda do mouse para cima';
  wheelUpBtn.setAttribute('aria-label', 'Rolar roda do mouse para cima');
  wheelUpBtn.addEventListener('pointerdown', (e) => {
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
    e.preventDefault();
    e.stopPropagation();
    sendWheel(-120);
  });

  wheelWrap.append(wheelUpBtn, wheelDownBtn);
  bottomBar.append(hotbarWrap, wheelWrap);

  overlay.append(leftZone, rightZone, bottomBar, topbar);

  if (stage) {
    stage.append(overlay);
  }

  // -------------------- Lógica do Analógico Virtual WASD --------------------

  function renderStickVisual(nx, ny, state) {
    const maxOffset = Math.max(24, (stickBase.clientWidth || 128) * 0.36);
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
    stickBase.style.left = '';
    stickBase.style.top = '';
    stickBase.style.bottom = '';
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

  stickSurface.addEventListener('pointerdown', (e) => {
    if (!active || stickPointer) return;
    e.preventDefault();
    e.stopPropagation();
    stickSurface.setPointerCapture?.(e.pointerId);

    const surfRect = stickSurface.getBoundingClientRect();
    const baseW = stickBase.offsetWidth || 128;
    const half = baseW / 2;

    // Permite ativar o analógico flutuando suavemente sob o polegar esquerdo (clampado na zona)
    const relX = Math.max(half + 6, Math.min(surfRect.width - half - 6, e.clientX - surfRect.left));
    const relY = Math.max(half + 6, Math.min(surfRect.height - half - 6, e.clientY - surfRect.top));

    stickBase.classList.add('is-floating');
    stickBase.style.left = `${Math.round(relX - half)}px`;
    stickBase.style.top = `${Math.round(relY - half)}px`;
    stickBase.style.bottom = 'auto';

    stickPointer = {
      id: e.pointerId,
      cx: surfRect.left + relX,
      cy: surfRect.top + relY,
      maxR: Math.max(36, half * 0.82),
    };
    updateStickFromPoint(e.clientX, e.clientY);
  });

  stickSurface.addEventListener('pointermove', (e) => {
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

  stickSurface.addEventListener('pointerup', endStickPointer);
  stickSurface.addEventListener('lostpointercapture', endStickPointer);
  stickSurface.addEventListener('pointercancel', (e) => {
    e.stopPropagation();
    releaseAll();
  });

  // -------------------- Lógica do Lookpad Direito (Câmera 3D + Inventário) --------------------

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
    if (!active || lookPointer) return;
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

    // Modo Inventário: arrastar segura botão esquerdo para drag-and-drop de itens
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
      if (lp.orbitDragging) {
        syncCombinedMouseButtons();
      }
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

    // Toque limpo no modo Inventário: posiciona o cursor no ponto exato e clica esquerdo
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
    savePrefs({ mode, autoSprint, sensIdx });
    refreshUi();
    flashLookHint();
    showToast(
      mode === 'orbit'
        ? '🔄 Modo Órbita (Roblox): arraste o lado direito para girar a câmera 3D!'
        : mode === 'camera'
          ? '🎯 Modo FPS: arraste o lado direito para mirar livremente (Shift-Lock / 1ª pessoa).'
          : '🖱 Modo Toque: toque direto na tela para menus e inventário.',
    );
  }

  orbitModeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMode('orbit');
  });

  camModeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMode('camera');
  });

  invModeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMode('inventory');
  });

  sprintBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    autoSprint = !autoSprint;
    savePrefs({ mode, autoSprint, sensIdx });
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
    savePrefs({ mode, autoSprint, sensIdx });
    refreshUi();
    showToast(`Sensibilidade da câmera: ${WASD_SENSITIVITIES[sensIdx].label}`);
  });

  exitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setActive(false);
  });

  // -------------------- Fail-Safe Total & UI Sync --------------------

  function releaseAll() {
    if (relFlushTimer) {
      clearTimeout(relFlushTimer);
      relFlushTimer = null;
    }
    if (absFlushTimer) {
      clearTimeout(absFlushTimer);
      absFlushTimer = null;
    }
    accumRelDx = 0;
    accumRelDy = 0;
    pendingAbsNorm = null;

    stickPointer = null;
    lookPointer = null;
    stickKeys = { W: false, A: false, S: false, D: false, Shift: false };
    resetStickVisual();

    for (const { btnEl } of buttonKeyPointers.values()) {
      btnEl.classList.remove('is-pressed');
    }
    buttonKeyPointers.clear();

    for (const { btnEl } of mouseBtnPointers.values()) {
      btnEl.classList.remove('is-pressed');
    }
    mouseBtnPointers.clear();

    for (const keyId of [...transmittedKeys]) {
      sendKeyEdge(keyId, false);
    }
    transmittedKeys.clear();

    for (const btn of [...transmittedMouse]) {
      sendMouseButtonEdge(btn, false);
    }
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
    leftZone.classList.toggle('is-no-grant', !hasKb);
    hotbarWrap.classList.toggle('is-no-grant', !hasKb);
    lookpad.classList.toggle('is-no-grant', !hasMouse);
    mouseActionRow.classList.toggle('is-no-grant', !hasMouse);
    wheelWrap.classList.toggle('is-no-grant', !hasMouse);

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
      releaseAll();
    }
    active = want;
    refreshUi();
    onActiveChanged?.(active);
    if (active) {
      flashLookHint();
      showToast(
        mode === 'orbit'
          ? '🎮 WASD ativo! Esquerda = andar · Direita = girar câmera (Roblox).'
          : '🎮 Controle WASD + Mouse ativo! Esquerda = mover · Direita = câmera.',
      );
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

    if (lostMouse || lostKeyboard) {
      releaseAll();
    }
    refreshUi();
  }

  function reset() {
    grant = null;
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
    if (lookHintTimer) {
      clearTimeout(lookHintTimer);
      lookHintTimer = null;
    }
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
    setInputGrant,
    setActive,
    reset,
    destroy,
  };
}
