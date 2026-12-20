// KamiHub Remote Desk — Controle Remoto estilo TeamViewer (Link Web & Android APK)
// Suporta 2 modos alternáveis em 1 toque:
//   - Cursor (Trackpad): arraste o dedo para mover o ponteiro sem tampar a tela
//   - Toque Direto: toque em qualquer ponto da tela para clicar instantaneamente
// + Zoom por pinça (até 3,2x), Teclado do celular com ABNT2/US, barra de teclas PC
// + Acesso Remoto "Meu PC" via prova criptográfica BLAKE3 (o PIN jamais sai do aparelho).

import {
  DEFAULT_PIN_ITERATIONS,
  derivePersonalPinHash,
  computePersonalProof,
} from './blake3-lite.js?v=147';
import {
  CODE_TO_SCANCODE,
  REMOTE_SHORTCUTS,
  charToKeyScanEvents,
  comboToKeyScanEvents,
  computeTrackpadDelta,
  clampViewportZoom,
  mapTouchToHostNorm,
} from './remote-desk-input.js?v=147';

const MODE_KEY = 'kh.remoteDesk.mode';
const SENS_KEY = 'kh.remoteDesk.sens';
const LAYOUT_KEY = 'kh.remoteDesk.layout';
const SPEEDS = [
  { label: 'Lento', value: 0.9 },
  { label: 'Normal', value: 1.4 },
  { label: 'Rápido', value: 2.1 },
];

const NAV_KEYS = [
  { label: 'Esc', code: 'Escape' },
  { label: 'Tab', code: 'Tab' },
  { label: 'Bksp', code: 'Backspace' },
  { label: 'Del', code: 'Delete' },
  { label: 'Enter', code: 'Enter' },
  { label: '←', code: 'ArrowLeft' },
  { label: '↑', code: 'ArrowUp' },
  { label: '↓', code: 'ArrowDown' },
  { label: '→', code: 'ArrowRight' },
  { label: 'Home', code: 'Home' },
  { label: 'End', code: 'End' },
  { label: 'PgUp', code: 'PageUp' },
  { label: 'PgDn', code: 'PageDown' },
];

const MOD_KEYS = [
  { label: 'Ctrl', code: 'ControlLeft' },
  { label: 'Alt', code: 'AltLeft' },
  { label: 'Shift', code: 'ShiftLeft' },
  { label: 'Win', code: 'MetaLeft' },
];

const FN_KEYS = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'];

function loadPref(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function savePref(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {}
}

function vibrate(ms = 14) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}

export function createRemoteDesk({
  stage,
  getVideo,
  getFitMode,
  getCropRect,
  getClient,
  toggleBtn,
  personalBtns = [],
  waitingPersonalWrap = null,
  onActiveChanged = null,
  showToast = () => {},
} = {}) {
  let grant = null; // { mouse, keyboard }
  let active = false;
  let personalAvailable = false;
  let mode = loadPref(MODE_KEY, 'cursor') === 'touch' ? 'touch' : 'cursor';
  let layout = loadPref(LAYOUT_KEY, 'abnt2') === 'us' ? 'us' : 'abnt2';
  let speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, Number(loadPref(SENS_KEY, '1')) || 1));
  let dragLocked = false;
  let kbOpen = false;
  let fnOpen = false;
  let barCompact = false;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let autoOpenAfterPin = false;

  const stickyMods = new Set(); // KeyboardEvent.code
  const heldPhysKeys = new Set();

  // Estado efêmero do desafio BLAKE3 (nunca salvo em disco nem logado)
  let pendingPin = '';
  let pinBusy = false;

  // -------------------- Construção DOM 16-bit (100% DOM-safe) --------------------

  const surface = document.createElement('div');
  surface.id = 'remote-desk-surface';
  surface.className = 'rd-surface';
  surface.hidden = true;
  surface.setAttribute('aria-label', 'Superfície de controle remoto do PC');

  const hud = document.createElement('div');
  hud.id = 'remote-desk-hud';
  hud.className = 'rd-hud';
  hud.hidden = true;

  const hintEl = document.createElement('div');
  hintEl.className = 'rd-hint';

  const kbTray = document.createElement('div');
  kbTray.className = 'rd-kb-tray';
  kbTray.hidden = true;

  const textForm = document.createElement('form');
  textForm.className = 'rd-text-form';
  textForm.autocomplete = 'off';

  const textInput = document.createElement('input');
  textInput.id = 'rd-mobile-input';
  textInput.className = 'rd-text-input';
  textInput.type = 'text';
  textInput.autocomplete = 'off';
  textInput.autocapitalize = 'none';
  textInput.spellcheck = false;
  textInput.placeholder = 'Digite aqui para escrever no PC…';
  textInput.setAttribute('aria-label', 'Digitar texto no computador remoto');

  const sendEnterBtn = makeBtn('↵ Enter', 'rd-btn rd-kbd-key is-accent', () => sendTapCode('Enter'));
  const layoutBtn = makeBtn('', 'rd-btn rd-kbd-key', () => {
    layout = layout === 'abnt2' ? 'us' : 'abnt2';
    savePref(LAYOUT_KEY, layout);
    refreshUi();
    showToast(`Teclado remoto: ${layout === 'abnt2' ? 'ABNT2 (Brasil)' : 'US Internacional'}`);
  });
  textForm.append(textInput, sendEnterBtn, layoutBtn);

  const modRow = document.createElement('div');
  modRow.className = 'rd-kb-row';
  const modBtns = new Map();
  for (const m of MOD_KEYS) {
    const b = makeBtn(m.label, 'rd-btn rd-kbd-key', () => toggleStickyMod(m.code));
    b.setAttribute('aria-pressed', 'false');
    modBtns.set(m.code, b);
    modRow.append(b);
  }
  const fnToggleBtn = makeBtn('F1–F12', 'rd-btn rd-kbd-key', () => {
    fnOpen = !fnOpen;
    fnRow.hidden = !fnOpen;
    fnToggleBtn.setAttribute('aria-pressed', String(fnOpen));
  });
  fnToggleBtn.setAttribute('aria-pressed', 'false');
  modRow.append(fnToggleBtn);

  const navRow = document.createElement('div');
  navRow.className = 'rd-kb-row';
  for (const k of NAV_KEYS) {
    navRow.append(makeBtn(k.label, 'rd-btn rd-kbd-key', () => sendTapCode(k.code)));
  }

  const shortcutRow = document.createElement('div');
  shortcutRow.className = 'rd-kb-row';
  for (const sc of REMOTE_SHORTCUTS) {
    const b = makeBtn(sc.label, 'rd-btn rd-kbd-key', () => {
      sendKeyEvents(comboToKeyScanEvents(sc.codes));
      vibrate(10);
    });
    b.title = sc.hint;
    shortcutRow.append(b);
  }

  const fnRow = document.createElement('div');
  fnRow.className = 'rd-kb-row';
  fnRow.hidden = true;
  for (const code of FN_KEYS) {
    fnRow.append(makeBtn(code, 'rd-btn rd-kbd-key', () => sendTapCode(code)));
  }

  kbTray.append(textForm, modRow, navRow, shortcutRow, fnRow);

  const bar = document.createElement('div');
  bar.className = 'rd-bar';

  const leftGroup = document.createElement('div');
  leftGroup.className = 'rd-group';

  const modeBtn = makeBtn('', 'rd-btn is-accent', () => {
    mode = mode === 'cursor' ? 'touch' : 'cursor';
    savePref(MODE_KEY, mode);
    if (dragLocked) setDragLocked(false);
    refreshUi();
    showToast(mode === 'cursor'
      ? '🖱 Modo Cursor: arraste para mover o ponteiro, toque para clicar.'
      : '👆 Modo Toque Direto: tocou na tela, clicou instantaneamente lá!');
  });
  modeBtn.id = 'rd-mode-btn';

  const leftClickBtn = makeBtn('Esq', 'rd-btn', () => pulseMouseButton('Left'));
  const rightClickBtn = makeBtn('Dir', 'rd-btn', () => pulseMouseButton('Right'));
  const dragBtn = makeBtn('Arrastar', 'rd-btn', () => setDragLocked(!dragLocked));
  dragBtn.setAttribute('aria-pressed', 'false');

  leftGroup.append(modeBtn, leftClickBtn, rightClickBtn, dragBtn);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'rd-group';

  const kbBtn = makeBtn('⌨ Teclado', 'rd-btn', () => setKeyboardOpen(!kbOpen));
  kbBtn.id = 'rd-kb-btn';
  kbBtn.setAttribute('aria-pressed', 'false');

  const zoomBtn = makeBtn('🔍 1×', 'rd-btn', () => {
    const next = zoom < 1.3 ? 1.8 : zoom < 2.2 ? 2.6 : 1;
    applyZoom(next, next === 1 ? 0 : panX, next === 1 ? 0 : panY);
  });

  const speedBtn = makeBtn('', 'rd-btn', () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    savePref(SENS_KEY, String(speedIdx));
    refreshUi();
    showToast(`Velocidade do cursor: ${SPEEDS[speedIdx].label}`);
  });

  const compactBtn = makeBtn('▾', 'rd-btn', () => {
    barCompact = !barCompact;
    refreshUi();
  });
  compactBtn.title = 'Recolher ou expandir barra';

  const closeBtn = makeBtn('×', 'rd-btn is-danger', () => setActive(false));
  closeBtn.title = 'Sair do modo Mexer no PC';

  rightGroup.append(kbBtn, zoomBtn, speedBtn, compactBtn, closeBtn);
  bar.append(leftGroup, rightGroup);
  hud.append(hintEl, kbTray, bar);

  if (stage) {
    stage.append(surface, hud);
  }

  // -------------------- Modal 16-bit de Desbloqueio "Meu PC" --------------------

  const pinDialog = document.createElement('dialog');
  pinDialog.id = 'rd-personal-dialog';
  pinDialog.className = 'rd-pin-dialog';
  const pinBody = document.createElement('form');
  pinBody.className = 'rd-pin-body';
  pinBody.autocomplete = 'off';

  const pinHead = document.createElement('div');
  pinHead.className = 'rd-pin-head';
  const pinTitle = document.createElement('h2');
  pinTitle.textContent = '🔓 Destravar Meu PC';
  const pinClose = makeBtn('Fechar ×', 'rd-btn', () => closePinDialog());
  pinHead.append(pinTitle, pinClose);

  const pinDesc = document.createElement('p');
  pinDesc.className = 'rd-pin-desc';
  pinDesc.textContent = 'Digite o PIN pessoal configurado em Sistema → Meu PC no seu computador. O PIN nunca sai do celular — só a prova BLAKE3 é enviada.';

  const pinInput = document.createElement('input');
  pinInput.id = 'rd-pin-input';
  pinInput.className = 'rd-pin-input';
  pinInput.type = 'password';
  pinInput.minLength = 6;
  pinInput.maxLength = 64;
  pinInput.autocomplete = 'off';
  pinInput.placeholder = 'Seu PIN pessoal (mín. 6 caracteres)';

  const pinStatus = document.createElement('p');
  pinStatus.className = 'rd-pin-status';
  pinStatus.setAttribute('role', 'status');

  const pinActions = document.createElement('div');
  pinActions.className = 'rd-pin-actions';
  const pinSubmit = document.createElement('button');
  pinSubmit.type = 'submit';
  pinSubmit.className = 'rd-btn is-accent';
  pinSubmit.textContent = '🔓 Destravar e Controlar';
  pinActions.append(pinSubmit);

  pinBody.append(pinHead, pinDesc, pinInput, pinStatus, pinActions);
  pinDialog.append(pinBody);
  document.body?.append(pinDialog);

  function makeBtn(label, cls, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(e);
    });
    return b;
  }

  // -------------------- Envio HID seguro (Mouse & Teclado) --------------------

  function sendHid(event) {
    const client = getClient?.();
    if (!client) return false;
    return client.sendInputEvent(event);
  }

  function sendKeyEvents(events) {
    if (!grant?.keyboard) return false;
    let ok = false;
    for (const ev of events) {
      if (sendHid(ev)) ok = true;
    }
    return ok;
  }

  function sendTapCode(code) {
    if (!grant?.keyboard) return;
    const scan = CODE_TO_SCANCODE[code];
    if (!scan) return;
    const mods = [...stickyMods].filter((m) => m !== code);
    const modScans = mods.map((m) => CODE_TO_SCANCODE[m]).filter(Boolean);
    for (const [sc, ext] of modScans) {
      sendHid({ KeyScan: { scancode: sc, extended: ext, pressed: true } });
    }
    sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: true } });
    sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: false } });
    for (let i = modScans.length - 1; i >= 0; i--) {
      const [sc, ext] = modScans[i];
      sendHid({ KeyScan: { scancode: sc, extended: ext, pressed: false } });
    }
    clearStickyMods();
    vibrate(8);
  }

  function toggleStickyMod(code) {
    if (stickyMods.has(code)) stickyMods.delete(code);
    else stickyMods.add(code);
    refreshModBtns();
    vibrate(8);
  }

  function clearStickyMods() {
    if (!stickyMods.size) return;
    stickyMods.clear();
    refreshModBtns();
  }

  function refreshModBtns() {
    for (const [code, b] of modBtns.entries()) {
      b.setAttribute('aria-pressed', String(stickyMods.has(code)));
    }
  }

  function pulseMouseButton(button) {
    if (!grant?.mouse) return;
    if (dragLocked && button === 'Left') {
      setDragLocked(false);
      return;
    }
    sendHid({ MouseButton: { button, pressed: true } });
    sendHid({ MouseButton: { button, pressed: false } });
    vibrate(10);
  }

  function setDragLocked(next) {
    const val = Boolean(next && grant?.mouse && active);
    if (dragLocked === val) return;
    dragLocked = val;
    sendHid({ MouseButton: { button: 'Left', pressed: dragLocked } });
    dragBtn.setAttribute('aria-pressed', String(dragLocked));
    vibrate(12);
  }

  function spawnRipple(clientX, clientY, isRight = false) {
    if (!stage) return;
    const sr = stage.getBoundingClientRect();
    const r = document.createElement('div');
    r.className = isRight ? 'rd-ripple is-right' : 'rd-ripple';
    r.style.left = `${Math.round(clientX - sr.left)}px`;
    r.style.top = `${Math.round(clientY - sr.top)}px`;
    surface.append(r);
    setTimeout(() => r.remove(), 360);
  }

  // -------------------- Zoom local do vídeo (Pinça & Botão) --------------------

  function applyZoom(nextZoom, nextPanX, nextPanY) {
    const video = getVideo?.();
    const stageRect = stage?.getBoundingClientRect();
    const clamped = clampViewportZoom(nextZoom, nextPanX, nextPanY, stageRect?.width || 0, stageRect?.height || 0);
    zoom = clamped.zoom;
    panX = clamped.panX;
    panY = clamped.panY;
    if (video) {
      video.style.transformOrigin = 'center center';
      video.style.transform = zoom > 1.01
        ? `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px) scale(${zoom})`
        : '';
    }
    zoomBtn.textContent = zoom > 1.01 ? `🔍 ${zoom.toFixed(1)}×` : '🔍 1×';
  }

  function mapPoint(clientX, clientY) {
    const video = getVideo?.();
    if (!video) return null;
    return mapTouchToHostNorm(
      video.getBoundingClientRect(),
      video.videoWidth,
      video.videoHeight,
      clientX,
      clientY,
      getFitMode?.() || 'contain',
      getCropRect?.() || null,
    );
  }

  // -------------------- Gestos Touch & Mouse na Superfície --------------------

  const pointers = new Map();
  let single = null; // { id, startX, startY, lastX, lastY, lastT, moved, longTimer, longFired, draggingTouch, remX, remY }
  let multi = null;  // { startDist, startZoom, startMidX, startMidY, lastMidX, lastMidY, moved, startT, scrollAccY, scrollAccX }

  function clearLongTimer() {
    if (single?.longTimer) {
      clearTimeout(single.longTimer);
      single.longTimer = null;
    }
  }

  function handlePointerDown(e) {
    if (!active) return;
    if (e.target !== surface) return;
    e.preventDefault();
    surface.setPointerCapture?.(e.pointerId);

    // Mouse físico conectado (ex.: navegador em outro PC ou mouse Bluetooth no celular)
    if (e.pointerType === 'mouse') {
      const norm = mapPoint(e.clientX, e.clientY);
      if (norm) sendHid({ MouseMoveAbs: norm });
      const btn = e.button === 2 ? 'Right' : e.button === 1 ? 'Middle' : 'Left';
      sendHid({ MouseButton: { button: btn, pressed: true } });
      return;
    }

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });

    if (pointers.size === 1) {
      const now = performance.now();
      single = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        lastT: now,
        startT: now,
        moved: false,
        longFired: false,
        draggingTouch: false,
        remX: 0,
        remY: 0,
        longTimer: null,
      };
      if (mode === 'touch' && grant?.mouse) {
        const norm = mapPoint(e.clientX, e.clientY);
        if (norm) sendHid({ MouseMoveAbs: norm });
      }
      single.longTimer = setTimeout(() => {
        if (!single || single.moved || pointers.size !== 1 || !active || !grant?.mouse) return;
        single.longFired = true;
        if (mode === 'touch') {
          const norm = mapPoint(single.startX, single.startY);
          if (norm) sendHid({ MouseMoveAbs: norm });
        }
        pulseMouseButton('Right');
        spawnRipple(single.startX, single.startY, true);
      }, 440);
    } else if (pointers.size === 2) {
      clearLongTimer();
      if (single?.draggingTouch) {
        sendHid({ MouseButton: { button: 'Left', pressed: false } });
      }
      single = null;
      const [a, b] = [...pointers.values()];
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      multi = {
        startDist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        startZoom: zoom,
        startMidX: midX,
        startMidY: midY,
        lastMidX: midX,
        lastMidY: midY,
        startPanX: panX,
        startPanY: panY,
        startT: performance.now(),
        moved: false,
        pinching: false,
        scrollAccY: 0,
        scrollAccX: 0,
      };
    }
  }

  function handlePointerMove(e) {
    if (!active) return;

    if (e.pointerType === 'mouse') {
      if (!grant?.mouse) return;
      const norm = mapPoint(e.clientX, e.clientY);
      if (norm) sendHid({ MouseMoveAbs: norm });
      return;
    }

    if (!pointers.has(e.pointerId)) return;
    e.preventDefault();
    const now = performance.now();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });

    if (pointers.size === 1 && single && single.id === e.pointerId) {
      const dx = e.clientX - single.lastX;
      const dy = e.clientY - single.lastY;
      const dt = Math.max(4, now - single.lastT);
      single.lastX = e.clientX;
      single.lastY = e.clientY;
      single.lastT = now;

      const totalDist = Math.hypot(e.clientX - single.startX, e.clientY - single.startY);
      if (!single.moved && totalDist > 8) {
        single.moved = true;
        clearLongTimer();
      }
      if (!single.moved || single.longFired || !grant?.mouse) return;

      if (mode === 'cursor') {
        const delta = computeTrackpadDelta(dx, dy, dt, SPEEDS[speedIdx].value);
        single.remX += delta.dx;
        single.remY += delta.dy;
        const ix = Math.trunc(single.remX);
        const iy = Math.trunc(single.remY);
        if (ix !== 0 || iy !== 0) {
          single.remX -= ix;
          single.remY -= iy;
          sendHid({ MouseMoveRel: { dx: ix, dy: iy } });
        }
      } else {
        // Modo Toque Direto: arrastar segura Left no ponto inicial e move direto sob o dedo
        if (!single.draggingTouch && totalDist > 12) {
          single.draggingTouch = true;
          const startNorm = mapPoint(single.startX, single.startY);
          if (startNorm) sendHid({ MouseMoveAbs: startNorm });
          sendHid({ MouseButton: { button: 'Left', pressed: true } });
        }
        if (single.draggingTouch) {
          const norm = mapPoint(e.clientX, e.clientY);
          if (norm) sendHid({ MouseMoveAbs: norm });
        }
      }
    } else if (pointers.size === 2 && multi) {
      const [a, b] = [...pointers.values()];
      const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const dMidX = midX - multi.lastMidX;
      const dMidY = midY - multi.lastMidY;
      multi.lastMidX = midX;
      multi.lastMidY = midY;

      const distRatio = dist / multi.startDist;
      const totalMid = Math.hypot(midX - multi.startMidX, midY - multi.startMidY);
      if (Math.abs(distRatio - 1) > 0.14) multi.pinching = true;
      if (totalMid > 10 || multi.pinching) multi.moved = true;

      if (multi.pinching) {
        applyZoom(multi.startZoom * distRatio, multi.startPanX + (midX - multi.startMidX), multi.startPanY + (midY - multi.startMidY));
      } else if (zoom > 1.05 && totalMid > 10) {
        // Quando ampliado com zoom, arrastar 2 dedos movimenta a câmera pela tela ampliada
        applyZoom(zoom, panX + dMidX, panY + dMidY);
      } else if (grant?.mouse && multi.moved) {
        // Em zoom 1x, arrastar 2 dedos rola a roda do mouse suavemente
        multi.scrollAccY += dMidY * 3.2;
        multi.scrollAccX += dMidX * 3.2;
        const wy = Math.trunc(multi.scrollAccY);
        const wx = Math.trunc(multi.scrollAccX);
        if (Math.abs(wy) >= 24 || Math.abs(wx) >= 24) {
          multi.scrollAccY -= wy;
          multi.scrollAccX -= wx;
          sendHid({
            MouseWheel: {
              delta_y: Math.max(-600, Math.min(600, wy)),
              delta_x: Math.max(-600, Math.min(600, -wx)),
            },
          });
        }
      }
    }
  }

  function handlePointerUp(e) {
    if (!active) return;

    if (e.pointerType === 'mouse') {
      const btn = e.button === 2 ? 'Right' : e.button === 1 ? 'Middle' : 'Left';
      sendHid({ MouseButton: { button: btn, pressed: false } });
      return;
    }

    pointers.delete(e.pointerId);
    const now = performance.now();

    if (multi && pointers.size < 2) {
      if (!multi.moved && now - multi.startT < 280 && grant?.mouse) {
        pulseMouseButton('Right');
        spawnRipple(multi.startMidX, multi.startMidY, true);
      }
      multi = null;
      return;
    }

    if (single && single.id === e.pointerId) {
      clearLongTimer();
      if (single.draggingTouch) {
        const norm = mapPoint(e.clientX, e.clientY);
        if (norm) sendHid({ MouseMoveAbs: norm });
        sendHid({ MouseButton: { button: 'Left', pressed: false } });
      } else if (!single.moved && !single.longFired && now - single.startT < 340 && grant?.mouse) {
        if (mode === 'touch') {
          const norm = mapPoint(e.clientX, e.clientY);
          if (norm) sendHid({ MouseMoveAbs: norm });
          spawnRipple(e.clientX, e.clientY, false);
        }
        pulseMouseButton('Left');
      }
      single = null;
    }
  }

  function handlePointerCancel(e) {
    pointers.delete(e.pointerId);
    clearLongTimer();
    if (single?.draggingTouch) {
      sendHid({ MouseButton: { button: 'Left', pressed: false } });
    }
    single = null;
    multi = null;
  }

  surface.addEventListener('pointerdown', handlePointerDown);
  surface.addEventListener('pointermove', handlePointerMove);
  surface.addEventListener('pointerup', handlePointerUp);
  surface.addEventListener('pointercancel', handlePointerCancel);
  surface.addEventListener('contextmenu', (e) => {
    if (active) e.preventDefault();
  });
  surface.addEventListener('wheel', (e) => {
    if (!active || !grant?.mouse) return;
    e.preventDefault();
    const dy = Math.max(-600, Math.min(600, Math.round(-e.deltaY)));
    const dx = Math.max(-600, Math.min(600, Math.round(e.deltaX)));
    if (dy || dx) sendHid({ MouseWheel: { delta_y: dy, delta_x: dx } });
  }, { passive: false });

  // -------------------- Entrada de Teclado (Mobile Virtual + Físico) --------------------

  textForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendTapCode('Enter');
  });

  textInput.addEventListener('keydown', (e) => {
    if (!active || !grant?.keyboard) return;
    if (e.key === 'Backspace' && !textInput.value) {
      e.preventDefault();
      sendTapCode('Backspace');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      sendTapCode('Enter');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      sendTapCode('Escape');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      sendTapCode('Tab');
    }
  });

  textInput.addEventListener('input', () => {
    if (!active || !grant?.keyboard) {
      textInput.value = '';
      return;
    }
    const val = textInput.value;
    if (!val) return;
    textInput.value = '';

    // Se houver modificador grudento (ex.: Ctrl), aplica ao primeiro caractere digitado
    const chars = Array.from(val);
    if (stickyMods.size && chars.length === 1) {
      const ch = chars[0];
      const upper = ch.toUpperCase();
      const letterCode = upper >= 'A' && upper <= 'Z' ? `Key${upper}` : (ch >= '0' && ch <= '9' ? `Digit${ch}` : null);
      if (letterCode) {
        sendTapCode(letterCode);
        return;
      }
    }
    for (const ch of chars) {
      sendKeyEvents(charToKeyScanEvents(ch, layout));
    }
  });

  // Teclado físico quando usuário usa Link Web em outro PC ou teclado Bluetooth no celular
  function onWindowKeyDown(e) {
    if (!active || !grant?.keyboard) return;
    if (e.target === textInput || e.target === pinInput) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    const scan = CODE_TO_SCANCODE[e.code];
    if (!scan) return;
    e.preventDefault();
    if (!heldPhysKeys.has(e.code)) heldPhysKeys.add(e.code);
    sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: true } });
  }

  function onWindowKeyUp(e) {
    if (!heldPhysKeys.has(e.code)) return;
    heldPhysKeys.delete(e.code);
    const scan = CODE_TO_SCANCODE[e.code];
    if (!scan) return;
    e.preventDefault();
    sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: false } });
  }

  function onVisibilityOrBlur() {
    if (document.hidden || !active) {
      releaseAll();
    }
  }

  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('keyup', onWindowKeyUp);
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', onVisibilityOrBlur);

  function releaseAll() {
    clearLongTimer();
    pointers.clear();
    single = null;
    multi = null;
    dragLocked = false;
    dragBtn.setAttribute('aria-pressed', 'false');
    clearStickyMods();
    heldPhysKeys.clear();
    getClient?.()?.releaseAllInputs?.();
  }

  function setKeyboardOpen(next) {
    kbOpen = Boolean(next && grant?.keyboard && active);
    kbTray.hidden = !kbOpen;
    kbBtn.setAttribute('aria-pressed', String(kbOpen));
    hintEl.hidden = barCompact || kbOpen;
    if (kbOpen) {
      setTimeout(() => textInput.focus(), 40);
    } else {
      textInput.blur();
    }
  }

  function refreshUi() {
    const canUse = Boolean(grant && (grant.mouse || grant.keyboard));
    if (toggleBtn) {
      toggleBtn.hidden = !canUse;
      toggleBtn.setAttribute('aria-pressed', String(active));
    }
    for (const b of personalBtns) {
      if (b) b.hidden = !personalAvailable;
    }
    if (waitingPersonalWrap) {
      waitingPersonalWrap.hidden = !personalAvailable;
    }

    surface.hidden = !active;
    hud.hidden = !active;
    if (!active) return;

    modeBtn.textContent = mode === 'cursor' ? '🖱 Cursor' : '👆 Toque';
    modeBtn.title = mode === 'cursor'
      ? 'Modo Cursor (Trackpad): arraste o dedo para mover. Clique para trocar para Toque Direto.'
      : 'Modo Toque Direto: tocou na tela, clicou na hora. Clique para trocar para Cursor.';
    speedBtn.textContent = SPEEDS[speedIdx].label;
    speedBtn.hidden = barCompact || mode !== 'cursor';
    layoutBtn.textContent = layout === 'abnt2' ? 'ABNT2' : 'US';
    leftClickBtn.hidden = barCompact || !grant?.mouse;
    rightClickBtn.hidden = barCompact || !grant?.mouse;
    dragBtn.hidden = barCompact || !grant?.mouse || mode !== 'cursor';
    zoomBtn.hidden = barCompact;
    kbBtn.hidden = !grant?.keyboard;
    compactBtn.textContent = barCompact ? '▴' : '▾';

    hintEl.hidden = barCompact || kbOpen;
    if (mode === 'cursor') {
      hintEl.textContent = '🖱 Arraste p/ mover · Toque = Esq · 2 dedos = Dir / Rolar · Pinça = Zoom';
    } else {
      hintEl.textContent = '👆 Toque = Clique instantâneo · Segure = Dir · Arraste = Mover · Pinça = Zoom';
    }
  }

  function setActive(next) {
    const canUse = Boolean(grant && (grant.mouse || grant.keyboard));
    const want = Boolean(next && canUse);
    if (want === active) {
      refreshUi();
      return active;
    }
    if (!want) {
      releaseAll();
      setKeyboardOpen(false);
      applyZoom(1, 0, 0);
    }
    active = want;
    refreshUi();
    onActiveChanged?.(active);
    if (active) {
      showToast(mode === 'cursor'
        ? '🖱 Modo Mexer no PC ativo (Cursor). Toque em "🖱 Cursor" para alternar para Toque Direto!'
        : '👆 Modo Mexer no PC ativo (Toque Direto). Tocou na tela, clicou na hora!');
    }
    return active;
  }

  // -------------------- Fluxo de Desbloqueio "Meu PC" (PIN BLAKE3) --------------------

  function openPinDialog() {
    if (!personalAvailable) {
      showToast('O Host ainda não ativou o Modo Meu PC em Sistema → Meu PC.', true);
      return;
    }
    pinStatus.className = 'rd-pin-status';
    pinStatus.textContent = '';
    pinInput.value = '';
    pinInput.disabled = false;
    pinSubmit.disabled = false;
    pinBusy = false;
    pendingPin = '';
    if (!pinDialog.open) pinDialog.showModal();
    setTimeout(() => pinInput.focus(), 40);
  }

  function closePinDialog() {
    pendingPin = '';
    pinBusy = false;
    pinInput.value = '';
    if (pinDialog.open) pinDialog.close();
  }

  pinBody.addEventListener('submit', (e) => {
    e.preventDefault();
    if (pinBusy) return;
    const raw = pinInput.value;
    if (!raw || raw.length < 6 || !raw.trim()) {
      pinStatus.className = 'rd-pin-status is-error';
      pinStatus.textContent = 'Digite seu PIN pessoal (pelo menos 6 caracteres).';
      return;
    }
    const client = getClient?.();
    if (!client?.sendPersonalAuthChallenge()) {
      pinStatus.className = 'rd-pin-status is-error';
      pinStatus.textContent = 'Aguarde conectar ao seu PC na sala antes de destravar.';
      return;
    }
    pendingPin = raw;
    pinInput.value = '';
    pinBusy = true;
    pinSubmit.disabled = true;
    pinStatus.className = 'rd-pin-status';
    pinStatus.textContent = 'Recebendo desafio criptográfico do PC…';
  });

  function onPersonalAuthChallengeReply(msg) {
    const pin = pendingPin;
    pendingPin = '';
    if (!pin) return;
    if (!msg?.ok || !msg.challengeId || !msg.nonceHex || !msg.saltHex) {
      pinBusy = false;
      pinSubmit.disabled = false;
      pinStatus.className = 'rd-pin-status is-error';
      pinStatus.textContent = msg?.reason || 'Seu PC recusou o desafio de acesso pessoal.';
      return;
    }
    try {
      const client = getClient?.();
      const derived = derivePersonalPinHash(msg.saltHex, pin, msg.iterations || DEFAULT_PIN_ITERATIONS);
      const proofHex = computePersonalProof(msg.challengeId, msg.nonceHex, client?.localPeerId || '', derived);
      pinStatus.textContent = 'Validando prova BLAKE3 no seu PC…';
      if (!client?.sendPersonalAuthVerify({ challengeId: msg.challengeId, proofHex })) {
        throw new Error('Canal com o host fechou durante a verificação.');
      }
    } catch (err) {
      pinBusy = false;
      pinSubmit.disabled = false;
      pinStatus.className = 'rd-pin-status is-error';
      pinStatus.textContent = err?.message || 'Erro ao gerar prova BLAKE3.';
    }
  }

  function onPersonalAuthResult(msg) {
    pinBusy = false;
    pinSubmit.disabled = false;
    if (msg?.ok) {
      pinStatus.className = 'rd-pin-status is-ok';
      pinStatus.textContent = msg.allowRemoteStart
        ? '🔓 Meu PC destravado! Iniciando tela e liberando mouse/teclado…'
        : '🔓 Meu PC destravado! Mouse e teclado liberados.';
      autoOpenAfterPin = true;
      if (msg.allowRemoteStart) {
        getClient?.()?.sendPersonalRemoteStart('coop');
      }
      showToast('🔓 Meu PC destravado com sucesso!');
      setTimeout(() => closePinDialog(), 700);
      return;
    }
    pinStatus.className = 'rd-pin-status is-error';
    pinStatus.textContent = msg?.reason || 'PIN incorreto. Tente novamente.';
    pinInput.focus();
  }

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => setActive(!active));
  }
  for (const b of personalBtns) {
    b?.addEventListener('click', () => openPinDialog());
  }

  refreshUi();

  return {
    isActive: () => active,
    hasGrant: () => Boolean(grant && (grant.mouse || grant.keyboard)),
    setActive,
    openPinDialog,
    setInputGrant(next) {
      grant = next && (next.mouse || next.keyboard) ? { mouse: Boolean(next.mouse), keyboard: Boolean(next.keyboard) } : null;
      if (!grant) {
        setActive(false);
      } else {
        if (!grant.keyboard && kbOpen) setKeyboardOpen(false);
        if (autoOpenAfterPin) {
          autoOpenAfterPin = false;
          setActive(true);
        } else {
          refreshUi();
        }
      }
    },
    setPersonalAvailable(avail) {
      personalAvailable = Boolean(avail);
      if (!personalAvailable && pinDialog.open) closePinDialog();
      refreshUi();
    },
    onPersonalAuthChallengeReply,
    onPersonalAuthResult,
    onPrivacyCurtain(curtainOn) {
      if (curtainOn) releaseAll();
    },
    reset() {
      grant = null;
      personalAvailable = false;
      autoOpenAfterPin = false;
      closePinDialog();
      setActive(false);
      refreshUi();
    },
    destroy() {
      releaseAll();
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibilityOrBlur);
      surface.remove();
      hud.remove();
      pinDialog.remove();
    },
  };
}
