// Kami-Control 2.0 — Controle Remoto 16-bit superior ao TeamViewer (Link Web & Android APK)
// - Seletor 1-toque [🖱 Cursor | 👆 Toque]:
//     * Cursor (Trackpad Absoluto 0 ms): ponteiro 16-bit local sincronizado 1:1 com o Windows,
//       arraste em qualquer lugar da tela com aceleração estilo notebook, 1 toque = Esq,
//       2 toques = Duplo Clique, 2 toques+arrastar = Arrastar janela/seleção, segurar 380ms = Dir,
//       auto-pan automático no Zoom!
//     * Toque Direto: tocou, clicou instantaneamente na hora! 2 toques = Duplo Clique exato,
//       segurar 380ms (anel de progresso) = Clique Direito, arrastar = Arrastar sob o dedo!
// - Barra no TOPO (100% da Barra de Tarefas do Windows livre!) + Pílula Flutuante Arrastável
// - Faixa lateral dedicada de Scroll com 1 dedo + Zoom até 4× por pinça + Pan
// - Teclado Android blindado p/ Gboard/SwiftKey (IME + Backspace + Colar do celular → PC)
// - Acesso "Meu PC" via prova criptográfica BLAKE3 (o PIN jamais sai do aparelho).

import { staleModifier } from './remote-modifiers.js?v=197';
import {
  DEFAULT_PIN_ITERATIONS,
  derivePersonalPinHash,
  computePersonalProof,
} from './blake3-lite.js?v=197';
import {
  CODE_TO_SCANCODE,
  REMOTE_SHORTCUTS,
  charToKeyScanEvents,
  comboToKeyScanEvents,
  clampViewportZoom,
  mapTouchToHostNorm,
  hostNormToClientPoint,
  advanceTrackpadCursor,
  computeZoomAutoPan,
  computeTextDiffForIme,
} from './remote-desk-input.js?v=197';
import { createPersonalToolsModal } from './second-monitor.js?v=197';

const MODE_KEY = 'kh.remoteDesk.mode';
const SENS_KEY = 'kh.remoteDesk.sens';
const LAYOUT_KEY = 'kh.remoteDesk.layout';
const FAB_POS_KEY = 'kh.remoteDesk.fabPos';
const INV_X_KEY = 'kh.remoteDesk.invX';
const INV_Y_KEY = 'kh.remoteDesk.invY';

const SPEEDS = [
  { label: 'Lento', value: 0.9 },
  { label: 'Normal', value: 1.45 },
  { label: 'Rápido', value: 2.25 },
];

export function scalePointerLockDelta(
  movementX,
  movementY,
  sensitivity = 1.45,
  { invertX = false, invertY = false } = {},
) {
  const sens = Number.isFinite(sensitivity) ? Math.max(0.2, Math.min(4.0, sensitivity)) : 1.45;
  const mx = Number.isFinite(movementX) ? Math.max(-600, Math.min(600, movementX)) : 0;
  const my = Number.isFinite(movementY) ? Math.max(-600, Math.min(600, movementY)) : 0;
  const sx = mx * sens * (invertX ? -1 : 1);
  const sy = my * sens * (invertY ? -1 : 1);
  return { dx: sx === 0 ? 0 : sx, dy: sy === 0 ? 0 : sy };
}

const NAV_KEYS = [
  { label: 'Esc', code: 'Escape' },
  { label: 'Tab', code: 'Tab' },
  { label: '←', code: 'ArrowLeft' },
  { label: '↑', code: 'ArrowUp' },
  { label: '↓', code: 'ArrowDown' },
  { label: '→', code: 'ArrowRight' },
  { label: 'Bksp', code: 'Backspace' },
  { label: 'Del', code: 'Delete' },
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
const IME_SENTINEL = '\u200B';
const MOVE_COALESCE_MS = 8;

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

function vibrate(ms = 12) {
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
  let invertX = loadPref(INV_X_KEY, '0') === '1';
  let invertY = loadPref(INV_Y_KEY, '0') === '1';
  let pointerLocked = false;
  let lockAccumDx = 0;
  let lockAccumDy = 0;
  let dragLocked = false;
  let kbOpen = false;
  let shortcutsOpen = false;
  let fnOpen = false;
  let collapsed = false;
  let scrollRailOpen = false;
  let hintDismissed = false;
  let hintTimer = null;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let autoOpenAfterPin = false;

  // Posição normalizada [0..1] do cursor virtual no desktop remoto (0 ms local)
  let cursorU = 0.5;
  let cursorV = 0.5;
  let pendingMoveNorm = null;
  let moveTimer = null;
  let lastMoveSentAt = 0;

  // Controle de duplo-toque e toque-duplo+arrastar
  let lastTapAt = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let lastTapNorm = null;

  const stickyMods = new Set();
  const heldPhysKeys = new Set();
  const heldMouseButtons = new Set();
  let pasteTimer = null;

  // Estado efêmero do desafio BLAKE3 (nunca salvo em disco nem logado)
  let pendingPin = '';
  let pinBusy = false;

  // -------------------- Construção DOM 16-bit (100% DOM-safe) --------------------

  const surface = document.createElement('div');
  surface.id = 'remote-desk-surface';
  surface.className = 'rd-surface';
  surface.hidden = true;
  surface.setAttribute('aria-label', 'Superfície de controle remoto do PC');

  // Cursor 16-bit local de 0 ms
  const cursorEl = document.createElement('div');
  cursorEl.id = 'rd-cursor';
  cursorEl.className = 'rd-cursor';
  cursorEl.hidden = true;
  const cursorSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  cursorSvg.setAttribute('viewBox', '0 0 18 22');
  cursorSvg.setAttribute('aria-hidden', 'true');
  const curOutline = document.createElementNS(cursorSvg.namespaceURI, 'path');
  curOutline.setAttribute('fill', '#080b14');
  curOutline.setAttribute('d', 'M0 0h3v2h2v2h2v2h2v2h2v2h2v2h2v3h-5v3h2v3h-3v1h-2v-3H7v-3H5v2H3v2H0z');
  const curFill = document.createElementNS(cursorSvg.namespaceURI, 'path');
  curFill.setAttribute('fill', '#ffffff');
  curFill.setAttribute('d', 'M2 2h1v2h2v2h2v2h2v2h2v2h2v1H9v3h2v3H9v-3H7v-3H5v2H3v2H2z');
  cursorSvg.append(curOutline, curFill);
  const cursorBadge = document.createElement('span');
  cursorBadge.className = 'rd-cursor-badge';
  cursorBadge.textContent = 'ARRASTAR';
  cursorBadge.hidden = true;
  cursorEl.append(cursorSvg, cursorBadge);

  // Anel de carregamento visual para clique direito (segurar 380 ms)
  const holdRing = document.createElement('div');
  holdRing.id = 'rd-hold-ring';
  holdRing.className = 'rd-hold-ring';
  holdRing.hidden = true;

  // Faixa lateral dedicada de Scroll (1 dedo)
  const scrollRail = document.createElement('div');
  scrollRail.id = 'rd-scroll-rail';
  scrollRail.className = 'rd-scroll-rail';
  scrollRail.hidden = true;
  const scrollUpBtn = document.createElement('button');
  scrollUpBtn.type = 'button';
  scrollUpBtn.className = 'rd-scroll-step';
  scrollUpBtn.textContent = '▲';
  scrollUpBtn.setAttribute('aria-label', 'Rolar para cima');
  scrollUpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sendWheel(0, 180);
  });
  const scrollTrack = document.createElement('div');
  scrollTrack.className = 'rd-scroll-track';
  const scrollThumb = document.createElement('div');
  scrollThumb.className = 'rd-scroll-thumb';
  scrollTrack.append(scrollThumb);
  const scrollDownBtn = document.createElement('button');
  scrollDownBtn.type = 'button';
  scrollDownBtn.className = 'rd-scroll-step';
  scrollDownBtn.textContent = '▼';
  scrollDownBtn.setAttribute('aria-label', 'Rolar para baixo');
  scrollDownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sendWheel(0, -180);
  });
  scrollRail.append(scrollUpBtn, scrollTrack, scrollDownBtn);

  // Pílula discreta no topo durante Trava 3D (Pointer Lock)
  const lockPill = document.createElement('div');
  lockPill.id = 'rd-lock-pill';
  lockPill.className = 'rd-lock-pill';
  lockPill.hidden = true;
  lockPill.setAttribute('role', 'status');
  lockPill.textContent = '🎯 Câmera 3D presa · ESC solta';

  // Pílula Flutuante Arrastável (modo recolhido)
  const fab = document.createElement('div');
  fab.id = 'rd-fab';
  fab.className = 'rd-fab';
  fab.hidden = true;
  const fabHandle = document.createElement('button');
  fabHandle.type = 'button';
  fabHandle.className = 'rd-fab-handle';
  fabHandle.textContent = '⋮⋮';
  fabHandle.title = 'Arraste para mover a pílula';
  fabHandle.setAttribute('aria-label', 'Arrastar pílula Kami-Control');
  const fabModeBtn = makeBtn('', 'rd-btn is-accent', () => toggleMode());
  const fabKbBtn = makeBtn('⌨', 'rd-btn', () => {
    collapsed = false;
    refreshUi();
    setKeyboardOpen(!kbOpen);
  });
  fabKbBtn.title = 'Abrir teclado remoto';
  const fabExpandBtn = makeBtn('▾', 'rd-btn', () => {
    collapsed = false;
    refreshUi();
  });
  fabExpandBtn.title = 'Expandir barra Kami-Control';
  fab.append(fabHandle, fabModeBtn, fabKbBtn, fabExpandBtn);

  // Barra Superior Kami-Control (não tampa a Barra de Tarefas do Windows!)
  const hud = document.createElement('div');
  hud.id = 'remote-desk-hud';
  hud.className = 'rd-hud';
  hud.hidden = true;

  const bar = document.createElement('div');
  bar.className = 'rd-bar';

  const leftGroup = document.createElement('div');
  leftGroup.className = 'rd-group';

  const segWrap = document.createElement('div');
  segWrap.className = 'rd-seg';
  segWrap.setAttribute('role', 'group');
  segWrap.setAttribute('aria-label', 'Modo de controle do mouse');

  const cursorModeBtn = makeBtn('🖱 Cursor', 'rd-btn', () => setMode('cursor'));
  cursorModeBtn.id = 'rd-mode-cursor';
  const touchModeBtn = makeBtn('👆 Toque', 'rd-btn', () => setMode('touch'));
  touchModeBtn.id = 'rd-mode-touch';
  segWrap.append(cursorModeBtn, touchModeBtn);

  const leftClickBtn = makeBtn('Esq', 'rd-btn', () => pulseMouseButton('Left'));
  const dblClickBtn = makeBtn('2×', 'rd-btn', () => pulseDoubleClick());
  dblClickBtn.title = 'Duplo clique esquerdo';
  const rightClickBtn = makeBtn('Dir', 'rd-btn', () => pulseMouseButton('Right'));
  const dragBtn = makeBtn('Arrastar', 'rd-btn', () => setDragLocked(!dragLocked));
  dragBtn.setAttribute('aria-pressed', 'false');

  leftGroup.append(segWrap, leftClickBtn, dblClickBtn, rightClickBtn, dragBtn);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'rd-group';

  const kbBtn = makeBtn('⌨ Teclado', 'rd-btn', () => setKeyboardOpen(!kbOpen));
  kbBtn.id = 'rd-kb-btn';
  kbBtn.setAttribute('aria-pressed', 'false');

  const scrollBtn = makeBtn('↕ Rolar', 'rd-btn', () => {
    scrollRailOpen = !scrollRailOpen;
    scrollBtn.setAttribute('aria-pressed', String(scrollRailOpen));
    refreshUi();
  });
  scrollBtn.setAttribute('aria-pressed', 'false');
  scrollBtn.title = 'Mostrar ou ocultar faixa lateral de rolagem com 1 dedo';

  const zoomBtn = makeBtn('🔍 1×', 'rd-btn', () => {
    const next = zoom < 1.4 ? 2.0 : zoom < 2.6 ? 3.0 : zoom < 3.6 ? 4.0 : 1;
    applyZoom(next, next === 1 ? 0 : panX, next === 1 ? 0 : panY);
  });

  const speedBtn = makeBtn('', 'rd-btn', () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    savePref(SENS_KEY, String(speedIdx));
    refreshUi();
    showToast(`Velocidade do cursor: ${SPEEDS[speedIdx].label}`);
  });

  const personalTools = createPersonalToolsModal({
    sendPersonalOp: (op, payload) => {
      const c = getClient?.();
      return c?.sendPersonalOp ? c.sendPersonalOp(op, payload) : Promise.resolve({ ok: false, error: 'Host indisponível.' });
    },
    sendCombo: (codes) => sendKeyEvents(comboToKeyScanEvents(codes)),
    showToast,
  });

  const toolsBtn = makeBtn('⚡ Meu PC', 'rd-btn is-accent', () => personalTools.open());
  toolsBtn.id = 'rd-personal-tools-btn';
  toolsBtn.title = '2º Monitor, Digitar Texto (Type Text), Top 5 Processos e Reset de GPU';

  const lockBtn = makeBtn('🎯 Trava 3D', 'rd-btn is-accent', () => {
    if (pointerLocked) exitPointerLock();
    else enterPointerLock();
  });
  lockBtn.id = 'rd-pointer-lock-btn';
  lockBtn.setAttribute('aria-pressed', 'false');
  lockBtn.title = 'Prender cursor na tela para jogos 3D (Roblox, Minecraft, FPS/TPS) — ESC solta';

  const collapseBtn = makeBtn('▴', 'rd-btn', () => {
    setKeyboardOpen(false);
    collapsed = true;
    refreshUi();
  });
  collapseBtn.title = 'Recolher para pílula flutuante arrastável';

  const closeBtn = makeBtn('×', 'rd-btn is-danger', () => setActive(false));
  closeBtn.title = 'Sair do Kami-Control';

  rightGroup.append(toolsBtn, lockBtn, kbBtn, scrollBtn, zoomBtn, speedBtn, collapseBtn, closeBtn);
  bar.append(leftGroup, rightGroup);

  const hintEl = document.createElement('div');
  hintEl.className = 'rd-hint';

  // Bandeja de Teclado Android + Teclas PC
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
  textInput.setAttribute('autocorrect', 'off');
  textInput.placeholder = 'Digite ou cole aqui para enviar ao PC…';
  textInput.setAttribute('aria-label', 'Digitar texto no computador remoto');

  const pastePhoneBtn = makeBtn('📋 Colar', 'rd-btn rd-kbd-key', () => pasteFromPhoneClipboard());
  pastePhoneBtn.title = 'Colar texto copiado do celular direto no PC';
  const sendEnterBtn = makeBtn('↵ Enter', 'rd-btn rd-kbd-key is-accent', () => sendTapCode('Enter'));
  const layoutBtn = makeBtn('', 'rd-btn rd-kbd-key', () => {
    layout = layout === 'abnt2' ? 'us' : 'abnt2';
    savePref(LAYOUT_KEY, layout);
    refreshUi();
    showToast(`Teclado remoto: ${layout === 'abnt2' ? 'ABNT2 (Brasil)' : 'US Internacional'}`);
  });
  textForm.append(textInput, pastePhoneBtn, sendEnterBtn, layoutBtn);

  const modRow = document.createElement('div');
  modRow.className = 'rd-kb-row';
  const modBtns = new Map();
  for (const m of MOD_KEYS) {
    const b = makeBtn(m.label, 'rd-btn rd-kbd-key', () => toggleStickyMod(m.code));
    b.setAttribute('aria-pressed', 'false');
    modBtns.set(m.code, b);
    modRow.append(b);
  }
  const scToggleBtn = makeBtn('⚡ Atalhos', 'rd-btn rd-kbd-key', () => {
    shortcutsOpen = !shortcutsOpen;
    shortcutRow.hidden = !shortcutsOpen;
    scToggleBtn.setAttribute('aria-pressed', String(shortcutsOpen));
  });
  scToggleBtn.setAttribute('aria-pressed', 'false');
  const fnToggleBtn = makeBtn('F1–F12', 'rd-btn rd-kbd-key', () => {
    fnOpen = !fnOpen;
    fnRow.hidden = !fnOpen;
    fnToggleBtn.setAttribute('aria-pressed', String(fnOpen));
  });
  fnToggleBtn.setAttribute('aria-pressed', 'false');
  const invXBtn = makeBtn('Inv. X', 'rd-btn rd-kbd-key', () => {
    invertX = !invertX;
    savePref(INV_X_KEY, invertX ? '1' : '0');
    refreshUi();
    showToast(invertX ? 'Eixo X da Trava 3D invertido.' : 'Eixo X da Trava 3D normal.');
  });
  invXBtn.setAttribute('aria-pressed', String(invertX));
  invXBtn.title = 'Inverter eixo X do mouse na Trava 3D';

  const invYBtn = makeBtn('Inv. Y', 'rd-btn rd-kbd-key', () => {
    invertY = !invertY;
    savePref(INV_Y_KEY, invertY ? '1' : '0');
    refreshUi();
    showToast(invertY ? 'Eixo Y da Trava 3D invertido.' : 'Eixo Y da Trava 3D normal.');
  });
  invYBtn.setAttribute('aria-pressed', String(invertY));
  invYBtn.title = 'Inverter eixo Y do mouse na Trava 3D';

  modRow.append(scToggleBtn, fnToggleBtn, invXBtn, invYBtn);

  const navRow = document.createElement('div');
  navRow.className = 'rd-kb-row';
  for (const k of NAV_KEYS) {
    navRow.append(makeBtn(k.label, 'rd-btn rd-kbd-key', () => sendTapCode(k.code)));
  }

  const shortcutRow = document.createElement('div');
  shortcutRow.className = 'rd-kb-row is-wrap';
  shortcutRow.hidden = true;
  for (const sc of REMOTE_SHORTCUTS) {
    const b = makeBtn(sc.label, 'rd-btn rd-kbd-key', () => {
      sendKeyEvents(comboToKeyScanEvents(sc.codes));
      vibrate(10);
    });
    b.title = sc.hint;
    shortcutRow.append(b);
  }

  const fnRow = document.createElement('div');
  fnRow.className = 'rd-kb-row is-wrap';
  fnRow.hidden = true;
  for (const code of FN_KEYS) {
    fnRow.append(makeBtn(code, 'rd-btn rd-kbd-key', () => sendTapCode(code)));
  }

  kbTray.append(textForm, modRow, navRow, shortcutRow, fnRow);
  hud.append(bar, kbTray, hintEl);

  if (stage) {
    stage.append(surface, cursorEl, holdRing, scrollRail, hud, fab, lockPill);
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

  // -------------------- Envio HID seguro + Coalescência de Mouse (8 ms) --------------------

  function sendHid(event) {
    const client = getClient?.();
    if (!client) return false;
    return client.sendInputEvent(event);
  }

  function flushPendingMove() {
    if (moveTimer) {
      clearTimeout(moveTimer);
      moveTimer = null;
    }
    if (!pendingMoveNorm) return;
    const norm = pendingMoveNorm;
    pendingMoveNorm = null;
    lastMoveSentAt = performance.now();
    sendHid({ MouseMoveAbs: norm });
  }

  function queueMouseMoveAbs(norm, immediate = false) {
    if (!norm || !grant?.mouse) return;
    cursorU = Math.max(0, Math.min(1, norm.norm_x / 65535));
    cursorV = Math.max(0, Math.min(1, norm.norm_y / 65535));
    renderLocalCursor();
    if (immediate) {
      pendingMoveNorm = norm;
      flushPendingMove();
      return;
    }
    const now = performance.now();
    if (now - lastMoveSentAt >= MOVE_COALESCE_MS) {
      pendingMoveNorm = norm;
      flushPendingMove();
    } else {
      pendingMoveNorm = norm;
      if (!moveTimer) {
        moveTimer = setTimeout(flushPendingMove, Math.max(2, MOVE_COALESCE_MS - (now - lastMoveSentAt)));
      }
    }
  }

  function sendWheel(dx, dy) {
    if (!grant?.mouse) return;
    const cx = Math.max(-600, Math.min(600, Math.round(dx)));
    const cy = Math.max(-600, Math.min(600, Math.round(dy)));
    if (!cx && !cy) return;
    sendHid({ MouseWheel: { delta_x: cx, delta_y: cy } });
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

  function flashCursorClick() {
    cursorEl.classList.add('is-clicking');
    setTimeout(() => cursorEl.classList.remove('is-clicking'), 110);
  }

  function pulseMouseButton(button) {
    if (!grant?.mouse) return;
    flushPendingMove();
    if (dragLocked && button === 'Left') {
      setDragLocked(false);
      return;
    }
    sendHid({ MouseButton: { button, pressed: true } });
    sendHid({ MouseButton: { button, pressed: false } });
    flashCursorClick();
    vibrate(10);
  }

  function pulseDoubleClick(norm = null) {
    if (!grant?.mouse) return;
    if (norm) queueMouseMoveAbs(norm, true);
    else flushPendingMove();
    if (dragLocked) setDragLocked(false);
    sendHid({ MouseButton: { button: 'Left', pressed: true } });
    sendHid({ MouseButton: { button: 'Left', pressed: false } });
    setTimeout(() => {
      if (!active || !grant?.mouse) return;
      if (norm) sendHid({ MouseMoveAbs: norm });
      sendHid({ MouseButton: { button: 'Left', pressed: true } });
      sendHid({ MouseButton: { button: 'Left', pressed: false } });
      flashCursorClick();
    }, 36);
    flashCursorClick();
    vibrate(14);
  }

  function setDragLocked(next) {
    const val = Boolean(next && grant?.mouse && active);
    if (dragLocked === val) return;
    flushPendingMove();
    dragLocked = val;
    sendHid({ MouseButton: { button: 'Left', pressed: dragLocked } });
    dragBtn.setAttribute('aria-pressed', String(dragLocked));
    cursorEl.classList.toggle('is-dragging', dragLocked);
    cursorBadge.hidden = !dragLocked;
    vibrate(12);
  }

  function spawnRipple(clientX, clientY, kind = 'left') {
    if (!stage) return;
    const sr = stage.getBoundingClientRect();
    const r = document.createElement('div');
    r.className = kind === 'right' ? 'rd-ripple is-right' : kind === 'double' ? 'rd-ripple is-double' : 'rd-ripple';
    r.style.left = `${Math.round(clientX - sr.left)}px`;
    r.style.top = `${Math.round(clientY - sr.top)}px`;
    surface.append(r);
    setTimeout(() => r.remove(), 320);
  }

  function showHoldRing(clientX, clientY) {
    if (!stage) return;
    const sr = stage.getBoundingClientRect();
    holdRing.style.left = `${Math.round(clientX - sr.left)}px`;
    holdRing.style.top = `${Math.round(clientY - sr.top)}px`;
    holdRing.hidden = false;
  }

  function hideHoldRing() {
    holdRing.hidden = true;
  }

  // -------------------- Projeção Vídeo ↔ Cursor 0 ms & Zoom --------------------

  function resolveLiveFit(video) {
    if (video && typeof getComputedStyle === 'function') {
      const fit = getComputedStyle(video).objectFit;
      if (fit === 'cover' || fit === 'fill' || fit === 'contain') return fit;
    }
    return getFitMode?.() || 'contain';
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
      resolveLiveFit(video),
      getCropRect?.() || null,
    );
  }

  function getCursorClientPoint() {
    const video = getVideo?.();
    if (!video) return null;
    return hostNormToClientPoint(
      video.getBoundingClientRect(),
      video.videoWidth,
      video.videoHeight,
      cursorU,
      cursorV,
      resolveLiveFit(video),
      getCropRect?.() || null,
    );
  }

  function renderLocalCursor() {
    if (!active || pointerLocked || mode !== 'cursor' || !grant?.mouse || !stage) {
      cursorEl.hidden = true;
      return;
    }
    const pt = getCursorClientPoint();
    if (!pt) {
      cursorEl.hidden = true;
      return;
    }
    const sr = stage.getBoundingClientRect();
    const lx = Math.max(0, Math.min(sr.width - 2, pt.x - sr.left));
    const ly = Math.max(0, Math.min(sr.height - 2, pt.y - sr.top));
    cursorEl.hidden = false;
    cursorEl.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
  }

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
    renderLocalCursor();
  }

  function showTimedHint() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    hintDismissed = false;
    hintEl.hidden = collapsed || kbOpen;
    hintTimer = setTimeout(() => {
      hintTimer = null;
      hintDismissed = true;
      hintEl.hidden = true;
    }, 10000);
  }

  function dismissHintNow() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    hintDismissed = true;
    hintEl.hidden = true;
  }

  function setMode(next) {
    const target = next === 'touch' ? 'touch' : 'cursor';
    if (mode === target) return;
    mode = target;
    savePref(MODE_KEY, mode);
    if (dragLocked) setDragLocked(false);
    refreshUi();
    showTimedHint();
    showToast(mode === 'cursor'
      ? '🖱 Cursor ativo: arraste em qualquer lugar para mover a seta (2 toques = duplo clique).'
      : '👆 Toque Direto ativo: tocou na tela, clicou instantaneamente no ponto!');
  }

  function toggleMode() {
    setMode(mode === 'cursor' ? 'touch' : 'cursor');
  }

  // -------------------- Arraste da Pílula Flutuante (#rd-fab) --------------------

  let fabDrag = null;
  function restoreFabPos() {
    try {
      const raw = loadPref(FAB_POS_KEY, '');
      if (!raw || !stage) return;
      const pos = JSON.parse(raw);
      if (Number.isFinite(pos?.left) && Number.isFinite(pos?.top)) {
        const sr = stage.getBoundingClientRect();
        const maxL = Math.max(8, sr.width - 130);
        const maxT = Math.max(8, sr.height - 46);
        fab.style.right = 'auto';
        fab.style.left = `${Math.max(52, Math.min(maxL, pos.left))}px`;
        fab.style.top = `${Math.max(6, Math.min(maxT, pos.top))}px`;
      }
    } catch {}
  }

  fabHandle.addEventListener('pointerdown', (e) => {
    if (!stage) return;
    e.preventDefault();
    e.stopPropagation();
    fabHandle.setPointerCapture?.(e.pointerId);
    const fr = fab.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    fabDrag = {
      id: e.pointerId,
      offsetX: e.clientX - fr.left,
      offsetY: e.clientY - fr.top,
      stageLeft: sr.left,
      stageTop: sr.top,
      stageW: sr.width,
      stageH: sr.height,
      fabW: fr.width,
      fabH: fr.height,
    };
  });

  fabHandle.addEventListener('pointermove', (e) => {
    if (!fabDrag || fabDrag.id !== e.pointerId) return;
    e.preventDefault();
    const left = Math.max(6, Math.min(fabDrag.stageW - fabDrag.fabW - 6, e.clientX - fabDrag.stageLeft - fabDrag.offsetX));
    const top = Math.max(6, Math.min(fabDrag.stageH - fabDrag.fabH - 6, e.clientY - fabDrag.stageTop - fabDrag.offsetY));
    fab.style.right = 'auto';
    fab.style.left = `${Math.round(left)}px`;
    fab.style.top = `${Math.round(top)}px`;
  });

  function endFabDrag(e) {
    if (!fabDrag || fabDrag.id !== e.pointerId) return;
    const left = parseFloat(fab.style.left);
    const top = parseFloat(fab.style.top);
    if (Number.isFinite(left) && Number.isFinite(top)) {
      savePref(FAB_POS_KEY, JSON.stringify({ left, top }));
    }
    fabDrag = null;
  }
  fabHandle.addEventListener('pointerup', endFabDrag);
  fabHandle.addEventListener('pointercancel', endFabDrag);

  // -------------------- Faixa Lateral de Scroll 1 Dedo (#rd-scroll-rail) --------------------

  let railDrag = null;
  scrollTrack.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    scrollTrack.setPointerCapture?.(e.pointerId);
    railDrag = { id: e.pointerId, lastY: e.clientY, acc: 0 };
  });
  scrollTrack.addEventListener('pointermove', (e) => {
    if (!railDrag || railDrag.id !== e.pointerId) return;
    e.preventDefault();
    const dy = e.clientY - railDrag.lastY;
    railDrag.lastY = e.clientY;
    railDrag.acc += dy * 4.5;
    const step = Math.trunc(railDrag.acc);
    if (Math.abs(step) >= 24) {
      railDrag.acc -= step;
      sendWheel(0, -step);
    }
  });
  function endRailDrag(e) {
    if (railDrag && railDrag.id === e.pointerId) railDrag = null;
  }
  scrollTrack.addEventListener('pointerup', endRailDrag);
  scrollTrack.addEventListener('pointercancel', endRailDrag);

  // -------------------- Trava 3D (Pointer Lock Inteligente p/ Notebook/PC) --------------------

  function isSurfacePointerLocked() {
    return Boolean(typeof document !== 'undefined' && document.pointerLockElement === surface);
  }

  function enterPointerLock() {
    if (!active || !grant?.mouse) return false;
    if (typeof surface.requestPointerLock !== 'function') {
      showToast('Trava 3D (Pointer Lock) não é suportada neste navegador. Use o Controle WASD!', true);
      return false;
    }
    if (kbOpen) setKeyboardOpen(false);
    if (dragLocked) setDragLocked(false);
    dismissHintNow();

    const fallbackPlain = () => {
      try {
        const plain = surface.requestPointerLock();
        if (plain && typeof plain.catch === 'function') {
          plain.catch(() => {
            showToast('O navegador recusou a Trava 3D. Tente clicar novamente no botão.', true);
          });
        }
      } catch {
        showToast('O navegador recusou a Trava 3D neste aparelho.', true);
      }
    };

    try {
      const req = surface.requestPointerLock({ unadjustedMovement: true });
      if (req && typeof req.catch === 'function') {
        req.catch(() => fallbackPlain());
      }
      return true;
    } catch {
      fallbackPlain();
      return false;
    }
  }

  function exitPointerLock() {
    try {
      if (isSurfacePointerLocked()) {
        document.exitPointerLock?.();
      }
    } catch {}
  }

  function mapMouseButtonCode(btn) {
    if (btn === 2) return 'Right';
    if (btn === 1) return 'Middle';
    if (btn === 0) return 'Left';
    return null;
  }

  function onLockedMouseMove(e) {
    if (!active || !grant?.mouse || !isSurfacePointerLocked()) return;
    const scaled = scalePointerLockDelta(
      e.movementX,
      e.movementY,
      SPEEDS[speedIdx]?.value || 1.45,
      { invertX, invertY },
    );
    lockAccumDx += scaled.dx;
    lockAccumDy += scaled.dy;
    const ix = Math.trunc(lockAccumDx);
    const iy = Math.trunc(lockAccumDy);
    if (ix === 0 && iy === 0) return;
    lockAccumDx -= ix;
    lockAccumDy -= iy;
    sendHid({ MouseMoveRel: { dx: ix, dy: iy } });
  }

  function reconcileModifiers(e) {
    let ok = true;
    for (const code of heldPhysKeys) {
      const [scancode, extended] = CODE_TO_SCANCODE[code];
      if (!staleModifier(scancode, e)) continue;
      if (sendHid({ KeyScan: { scancode, extended, pressed: false } })) heldPhysKeys.delete(code);
      else ok = false;
    }
    return ok;
  }

  function onLockedMouseDown(e) {
    if (!active || !grant?.mouse || !isSurfacePointerLocked()) return;
    if (!reconcileModifiers(e)) return;
    const button = mapMouseButtonCode(e.button);
    if (!button) return;
    e.preventDefault();
    heldMouseButtons.add(button);
    sendHid({ MouseButton: { button, pressed: true } });
  }

  function onLockedMouseUp(e) {
    const button = mapMouseButtonCode(e.button);
    if (!button) return;
    if (!isSurfacePointerLocked() && !heldMouseButtons.has(button)) return;
    if (heldMouseButtons.has(button)) {
      reconcileModifiers(e);
      heldMouseButtons.delete(button);
      sendHid({ MouseButton: { button, pressed: false } });
    }
  }

  function onPointerLockChange() {
    const nowLocked = isSurfacePointerLocked();
    if (pointerLocked && !nowLocked) {
      pointerLocked = false;
      lockAccumDx = 0;
      lockAccumDy = 0;
      releaseAll();
      refreshUi();
      if (active) {
        showToast('🎯 Trava 3D solta · teclas e mouse liberados com segurança.');
      }
      return;
    }
    if (!pointerLocked && nowLocked) {
      pointerLocked = true;
      lockAccumDx = 0;
      lockAccumDy = 0;
      refreshUi();
    }
  }

  function onPointerLockError() {
    pointerLocked = false;
    lockAccumDx = 0;
    lockAccumDy = 0;
    refreshUi();
    showToast('Não foi possível ativar a Trava 3D neste momento.', true);
  }

  document.addEventListener('mousemove', onLockedMouseMove);
  document.addEventListener('mousedown', onLockedMouseDown);
  document.addEventListener('mouseup', onLockedMouseUp);
  document.addEventListener('pointerlockchange', onPointerLockChange);
  document.addEventListener('pointerlockerror', onPointerLockError);

  // -------------------- Gestos Touch & Mouse na Superfície --------------------

  const pointers = new Map();
  let single = null;
  let multi = null;

  function clearLongTimer() {
    if (single?.longTimer) {
      clearTimeout(single.longTimer);
      single.longTimer = null;
    }
    if (single?.ringTimer) {
      clearTimeout(single.ringTimer);
      single.ringTimer = null;
    }
    hideHoldRing();
  }

  function handlePointerDown(e) {
    if (!active || isSurfacePointerLocked()) return;
    if (e.target !== surface) return;
    if (!reconcileModifiers(e)) return;
    if (!hintDismissed) {
      dismissHintNow();
    }
    e.preventDefault();
    surface.setPointerCapture?.(e.pointerId);

    // Mouse físico conectado (Bluetooth ou outro PC via Link Web)
    if (e.pointerType === 'mouse') {
      const norm = mapPoint(e.clientX, e.clientY);
      if (norm) queueMouseMoveAbs(norm, true);
      const btn = e.button === 2 ? 'Right' : e.button === 1 ? 'Middle' : 'Left';
      heldMouseButtons.add(btn);
      sendHid({ MouseButton: { button: btn, pressed: true } });
      return;
    }

    const now = performance.now();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });

    if (pointers.size === 1) {
      const isSecondTap = (now - lastTapAt < 280) && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 30;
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
        doubleTapArmed: isSecondTap,
        doubleTapDragging: false,
        ringTimer: null,
        longTimer: null,
      };

      if (mode === 'touch' && grant?.mouse) {
        const norm = isSecondTap && lastTapNorm ? lastTapNorm : mapPoint(e.clientX, e.clientY);
        if (norm) queueMouseMoveAbs(norm, true);
      }

      // Anel visual aparece depois de 140ms parado; clique direito dispara em 380ms
      single.ringTimer = setTimeout(() => {
        if (!single || single.moved || single.doubleTapArmed || pointers.size !== 1 || !active || !grant?.mouse) return;
        const pt = mode === 'cursor' ? getCursorClientPoint() : { x: single.startX, y: single.startY };
        if (pt) showHoldRing(pt.x, pt.y);
      }, 140);

      single.longTimer = setTimeout(() => {
        if (!single || single.moved || single.doubleTapArmed || pointers.size !== 1 || !active || !grant?.mouse) return;
        single.longFired = true;
        hideHoldRing();
        if (mode === 'touch') {
          const norm = mapPoint(single.startX, single.startY);
          if (norm) queueMouseMoveAbs(norm, true);
        }
        pulseMouseButton('Right');
        const pt = mode === 'cursor' ? getCursorClientPoint() : { x: single.startX, y: single.startY };
        if (pt) spawnRipple(pt.x, pt.y, 'right');
      }, 380);
    } else if (pointers.size === 2) {
      clearLongTimer();
      if (single?.draggingTouch || single?.doubleTapDragging) {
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
        startT: now,
        moved: false,
        pinching: false,
        scrollAccY: 0,
        scrollAccX: 0,
      };
    }
  }

  function handlePointerMove(e) {
    if (!active || isSurfacePointerLocked()) return;

    if (e.pointerType === 'mouse') {
      if (!grant?.mouse) return;
      const norm = mapPoint(e.clientX, e.clientY);
      if (norm) queueMouseMoveAbs(norm, false);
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
      if (!single.moved && totalDist > 7) {
        single.moved = true;
        clearLongTimer();
      }
      if (!single.moved || single.longFired || !grant?.mouse) return;

      if (mode === 'cursor') {
        // Gesto MacBook/TeamViewer: toque duplo + segurar e arrastar = arrastar janela/seleção!
        if (single.doubleTapArmed && !single.doubleTapDragging) {
          single.doubleTapDragging = true;
          flushPendingMove();
          sendHid({ MouseButton: { button: 'Left', pressed: true } });
          cursorEl.classList.add('is-dragging');
          cursorBadge.hidden = false;
        }
        const video = getVideo?.();
        const vr = video?.getBoundingClientRect();
        const renderW = vr ? vr.width / zoom : 800;
        const renderH = vr ? vr.height / zoom : 450;
        const next = advanceTrackpadCursor(cursorU, cursorV, dx, dy, renderW, renderH, dt, SPEEDS[speedIdx].value);
        queueMouseMoveAbs({ norm_x: next.norm_x, norm_y: next.norm_y }, false);

        // Auto-pan suave quando estiver em Zoom e empurrar o cursor perto da borda
        if (zoom > 1.05 && stage) {
          const pt = getCursorClientPoint();
          if (pt) {
            const ap = computeZoomAutoPan(pt.x, pt.y, stage.getBoundingClientRect(), zoom, panX, panY);
            if (ap.changed) applyZoom(zoom, ap.panX, ap.panY);
          }
        }
      } else {
        // Modo Toque Direto: arrastar segura Left no ponto inicial e move direto sob o dedo
        if (!single.draggingTouch && totalDist > 11) {
          single.draggingTouch = true;
          const startNorm = mapPoint(single.startX, single.startY);
          if (startNorm) queueMouseMoveAbs(startNorm, true);
          sendHid({ MouseButton: { button: 'Left', pressed: true } });
        }
        if (single.draggingTouch) {
          const norm = mapPoint(e.clientX, e.clientY);
          if (norm) queueMouseMoveAbs(norm, false);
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
      if (Math.abs(distRatio - 1) > 0.16) multi.pinching = true;
      if (totalMid > 10 || multi.pinching) multi.moved = true;

      if (multi.pinching) {
        applyZoom(multi.startZoom * distRatio, multi.startPanX + (midX - multi.startMidX), multi.startPanY + (midY - multi.startMidY));
      } else if (zoom > 1.05 && totalMid > 10) {
        applyZoom(zoom, panX + dMidX, panY + dMidY);
      } else if (grant?.mouse && multi.moved) {
        multi.scrollAccY += dMidY * 3.4;
        multi.scrollAccX += dMidX * 3.4;
        const wy = Math.trunc(multi.scrollAccY);
        const wx = Math.trunc(multi.scrollAccX);
        if (Math.abs(wy) >= 24 || Math.abs(wx) >= 24) {
          multi.scrollAccY -= wy;
          multi.scrollAccX -= wx;
          sendWheel(-wx, wy);
        }
      }
    }
  }

  function handlePointerUp(e) {
    if (!active || isSurfacePointerLocked()) return;
    reconcileModifiers(e);

    if (e.pointerType === 'mouse') {
      flushPendingMove();
      const btn = e.button === 2 ? 'Right' : e.button === 1 ? 'Middle' : 'Left';
      heldMouseButtons.delete(btn);
      sendHid({ MouseButton: { button: btn, pressed: false } });
      return;
    }

    pointers.delete(e.pointerId);
    const now = performance.now();

    if (multi && pointers.size < 2) {
      if (!multi.moved && now - multi.startT < 280 && grant?.mouse) {
        pulseMouseButton('Right');
        const pt = mode === 'cursor' ? getCursorClientPoint() : { x: multi.startMidX, y: multi.startMidY };
        if (pt) spawnRipple(pt.x, pt.y, 'right');
      }
      multi = null;
      return;
    }

    if (single && single.id === e.pointerId) {
      clearLongTimer();
      if (single.doubleTapDragging) {
        flushPendingMove();
        sendHid({ MouseButton: { button: 'Left', pressed: false } });
        cursorEl.classList.toggle('is-dragging', dragLocked);
        cursorBadge.hidden = !dragLocked;
        lastTapAt = 0;
      } else if (single.draggingTouch) {
        const norm = mapPoint(e.clientX, e.clientY);
        if (norm) queueMouseMoveAbs(norm, true);
        sendHid({ MouseButton: { button: 'Left', pressed: false } });
        lastTapAt = 0;
      } else if (!single.moved && !single.longFired && now - single.startT < 340 && grant?.mouse) {
        const clickNorm = mode === 'touch'
          ? (single.doubleTapArmed && lastTapNorm ? lastTapNorm : mapPoint(e.clientX, e.clientY))
          : { norm_x: Math.round(cursorU * 65535), norm_y: Math.round(cursorV * 65535) };
        if (clickNorm) {
          queueMouseMoveAbs(clickNorm, true);
          const pt = mode === 'cursor' ? getCursorClientPoint() : { x: e.clientX, y: e.clientY };
          if (single.doubleTapArmed) {
            // Segundo toque dentro de 280 ms -> dispara segundo clique limpo na MESMA coordenada!
            pulseMouseButton('Left');
            if (pt) spawnRipple(pt.x, pt.y, 'double');
            lastTapAt = 0;
            lastTapNorm = null;
          } else {
            pulseMouseButton('Left');
            if (pt) spawnRipple(pt.x, pt.y, 'left');
            lastTapAt = now;
            lastTapX = e.clientX;
            lastTapY = e.clientY;
            lastTapNorm = clickNorm;
          }
        }
      }
      single = null;
    }
  }

  function handlePointerCancel(e) {
    pointers.delete(e.pointerId);
    clearLongTimer();
    if (single?.draggingTouch || single?.doubleTapDragging) {
      flushPendingMove();
      sendHid({ MouseButton: { button: 'Left', pressed: false } });
      cursorEl.classList.toggle('is-dragging', dragLocked);
      cursorBadge.hidden = !dragLocked;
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
    sendWheel(e.deltaX, -e.deltaY);
  }, { passive: false });

  // -------------------- Entrada de Teclado (IME Android Gboard/SwiftKey + Físico) --------------------

  let imePrev = IME_SENTINEL;
  let imeComposing = false;

  function resetImeBuffer() {
    imePrev = IME_SENTINEL;
    textInput.value = IME_SENTINEL;
    try {
      textInput.setSelectionRange(1, 1);
    } catch {}
  }

  function dispatchTypedText(str) {
    if (!active || !grant?.keyboard || !str) return;
    const chars = Array.from(str);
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
  }

  function typeTextPaced(text) {
    if (!active || !grant?.keyboard) return;
    const chars = Array.from(String(text || '')).slice(0, 500);
    if (!chars.length) return;
    if (pasteTimer) {
      clearInterval(pasteTimer);
      pasteTimer = null;
    }
    let idx = 0;
    pasteTimer = setInterval(() => {
      if (!active || !grant?.keyboard || idx >= chars.length) {
        clearInterval(pasteTimer);
        pasteTimer = null;
        return;
      }
      sendKeyEvents(charToKeyScanEvents(chars[idx], layout));
      idx += 1;
    }, 8);
    showToast(`Digitando ${chars.length} caractere(s) no PC…`);
  }

  async function pasteFromPhoneClipboard() {
    if (!active || !grant?.keyboard) return;
    try {
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text && text.length) {
          typeTextPaced(text);
          return;
        }
      }
    } catch {}
    showToast('Toque e segure na caixa de texto acima para colar no PC.');
    textInput.focus();
  }

  textForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendTapCode('Enter');
  });

  textInput.addEventListener('focus', () => {
    if (!textInput.value) resetImeBuffer();
  });

  textInput.addEventListener('compositionstart', () => {
    imeComposing = true;
  });

  textInput.addEventListener('compositionend', () => {
    imeComposing = false;
    flushImeInput();
  });

  textInput.addEventListener('beforeinput', (e) => {
    if (!active || !grant?.keyboard) return;
    if (e.inputType === 'deleteContentBackward' && !imeComposing) {
      const clean = textInput.value.replaceAll(IME_SENTINEL, '');
      if (!clean.length) {
        e.preventDefault();
        sendTapCode('Backspace');
        resetImeBuffer();
      }
    }
  });

  textInput.addEventListener('keydown', (e) => {
    if (!active || !grant?.keyboard) return;
    if (e.key === 'Backspace' && !imeComposing) {
      const clean = textInput.value.replaceAll(IME_SENTINEL, '');
      if (!clean.length) {
        e.preventDefault();
        sendTapCode('Backspace');
        resetImeBuffer();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      sendTapCode('Enter');
      resetImeBuffer();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      sendTapCode('Escape');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      sendTapCode('Tab');
    }
  });

  function flushImeInput() {
    if (!active || !grant?.keyboard) {
      resetImeBuffer();
      return;
    }
    const raw = textInput.value;
    // Se o usuário colou um bloco longo (> 6 chars), envia com throttle suave
    const cleanNow = raw.replaceAll(IME_SENTINEL, '');
    const cleanPrev = imePrev.replaceAll(IME_SENTINEL, '');
    if (cleanNow.length - cleanPrev.length > 6) {
      const diff = computeTextDiffForIme(cleanPrev, cleanNow);
      for (let i = 0; i < diff.backspaces; i++) sendTapCode('Backspace');
      resetImeBuffer();
      typeTextPaced(diff.insert);
      return;
    }
    // Se apagou até o sentinel, manda 1 Backspace
    if (raw.length === 0) {
      sendTapCode('Backspace');
      resetImeBuffer();
      return;
    }
    const diff = computeTextDiffForIme(cleanPrev, cleanNow);
    for (let i = 0; i < diff.backspaces; i++) sendTapCode('Backspace');
    if (diff.insert) dispatchTypedText(diff.insert);
    // Recicla o buffer ao encerrar palavra/espaço ou quando ficar comprido
    if (!imeComposing && (cleanNow.length >= 16 || /[\s.,!?;:\n]$/.test(cleanNow))) {
      resetImeBuffer();
    } else {
      imePrev = raw;
    }
  }

  textInput.addEventListener('input', () => {
    if (!imeComposing) flushImeInput();
  });

  // Teclado físico (PC via Link Web ou teclado Bluetooth no celular)
  function onWindowKeyDown(e) {
    if (!active || !grant?.keyboard) return;
    if (e.target === textInput || e.target === pinInput) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
    if (document.querySelector('dialog[open]')) return;
    const scan = CODE_TO_SCANCODE[e.code];
    if (!scan) return;
    e.preventDefault();
    if (pointerLocked && e.repeat && heldPhysKeys.has(e.code)) return;
    if (reconcileModifiers(e) && sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: true } })) {
      heldPhysKeys.add(e.code);
    }
  }

  function onWindowKeyUp(e) {
    if (!heldPhysKeys.has(e.code)) return;
    const scan = CODE_TO_SCANCODE[e.code];
    if (!scan) return;
    e.preventDefault();
    if (sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: false } })) heldPhysKeys.delete(e.code);
  }

  function onVisibilityOrBlur() {
    if (document.hidden || !active) {
      releaseAll();
    }
  }

  function onResize() {
    if (active) renderLocalCursor();
  }

  window.addEventListener('keydown', onWindowKeyDown);
  window.addEventListener('keyup', onWindowKeyUp, true);
  window.addEventListener('pagehide', releaseAll);
  window.addEventListener('blur', releaseAll);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibilityOrBlur);

  function releaseAll() {
    clearLongTimer();
    flushPendingMove();
    lockAccumDx = 0;
    lockAccumDy = 0;
    if (pasteTimer) {
      clearInterval(pasteTimer);
      pasteTimer = null;
    }
    pointers.clear();
    single = null;
    multi = null;
    if (dragLocked) {
      dragLocked = false;
      sendHid({ MouseButton: { button: 'Left', pressed: false } });
    }
    dragBtn.setAttribute('aria-pressed', 'false');
    cursorEl.classList.remove('is-dragging');
    cursorBadge.hidden = true;
    clearStickyMods();
    for (const code of [...heldPhysKeys]) {
      const scan = CODE_TO_SCANCODE[code];
      if (scan) sendHid({ KeyScan: { scancode: scan[0], extended: scan[1], pressed: false } });
    }
    heldPhysKeys.clear();
    for (const btn of [...heldMouseButtons]) {
      sendHid({ MouseButton: { button: btn, pressed: false } });
    }
    heldMouseButtons.clear();
    getClient?.()?.releaseAllInputs?.();
  }

  function setKeyboardOpen(next) {
    kbOpen = Boolean(next && grant?.keyboard && active);
    kbTray.hidden = !kbOpen;
    kbBtn.setAttribute('aria-pressed', String(kbOpen));
    hintEl.hidden = collapsed || kbOpen || hintDismissed;
    if (kbOpen) {
      resetImeBuffer();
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
    surface.classList.toggle('is-touch-mode', mode === 'touch' && !pointerLocked);
    surface.classList.toggle('is-pointer-locked', pointerLocked);
    hud.hidden = !active || collapsed || pointerLocked;
    fab.hidden = !active || !collapsed || pointerLocked;
    lockPill.hidden = !active || !pointerLocked;
    scrollRail.hidden = !active || !scrollRailOpen || !grant?.mouse || pointerLocked;
    if (!active) {
      cursorEl.hidden = true;
      hideHoldRing();
      return;
    }

    cursorModeBtn.setAttribute('aria-pressed', String(mode === 'cursor'));
    touchModeBtn.setAttribute('aria-pressed', String(mode === 'touch'));
    fabModeBtn.textContent = mode === 'cursor' ? '🖱 Cursor' : '👆 Toque';
    fabKbBtn.hidden = !grant?.keyboard;

    speedBtn.textContent = SPEEDS[speedIdx].label;
    speedBtn.hidden = mode !== 'cursor' || !grant?.mouse;
    lockBtn.hidden = !grant?.mouse;
    lockBtn.setAttribute('aria-pressed', String(pointerLocked));
    invXBtn.setAttribute('aria-pressed', String(invertX));
    invYBtn.setAttribute('aria-pressed', String(invertY));
    layoutBtn.textContent = layout === 'abnt2' ? 'ABNT2' : 'US';
    leftClickBtn.hidden = !grant?.mouse;
    dblClickBtn.hidden = !grant?.mouse;
    rightClickBtn.hidden = !grant?.mouse;
    dragBtn.hidden = !grant?.mouse || mode !== 'cursor';
    scrollBtn.hidden = !grant?.mouse;
    kbBtn.hidden = !grant?.keyboard;

    hintEl.hidden = collapsed || kbOpen || hintDismissed;
    if (mode === 'cursor') {
      hintEl.textContent = '🖱 Arraste p/ mover · Toque = Esq · 2× = Duplo · Segure = Dir · Pinça = Zoom 4× · ▴ Recolher';
    } else {
      hintEl.textContent = '👆 Toque = Clique · 2× = Duplo · Segure = Dir · Arraste = Mover · Pinça = Zoom 4× · ▴ Recolher';
    }

    if (collapsed) restoreFabPos();
    renderLocalCursor();
  }

  function setActive(next) {
    const canUse = Boolean(grant && (grant.mouse || grant.keyboard));
    const want = Boolean(next && canUse);
    if (want === active) {
      refreshUi();
      return active;
    }
    if (!want) {
      exitPointerLock();
      pointerLocked = false;
      releaseAll();
      setKeyboardOpen(false);
      scrollRailOpen = false;
      scrollBtn.setAttribute('aria-pressed', 'false');
      collapsed = false;
      dismissHintNow();
      applyZoom(1, 0, 0);
    }
    active = want;
    refreshUi();
    onActiveChanged?.(active);
    if (active) {
      showTimedHint();
      if (mode === 'cursor' && grant?.mouse) {
        queueMouseMoveAbs({ norm_x: Math.round(cursorU * 65535), norm_y: Math.round(cursorV * 65535) }, true);
      }
      showToast(mode === 'cursor'
        ? '🖱 Kami-Control ativo (Cursor 0 ms). Troque para 👆 Toque no topo ou toque em ▴ para recolher!'
        : '👆 Kami-Control ativo (Toque Direto). Tocou na tela, clicou na hora!');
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
    isPointerLocked: () => pointerLocked,
    hasGrant: () => Boolean(grant && (grant.mouse || grant.keyboard)),
    setActive,
    releaseAll,
    enterPointerLock,
    exitPointerLock,
    setCameraInvert(opts = {}) {
      if (typeof opts.invertX === 'boolean') {
        invertX = opts.invertX;
        savePref(INV_X_KEY, invertX ? '1' : '0');
      }
      if (typeof opts.invertY === 'boolean') {
        invertY = opts.invertY;
        savePref(INV_Y_KEY, invertY ? '1' : '0');
      }
      refreshUi();
    },
    openPinDialog,
    openPersonalTools: () => personalTools.open(),
    setInputGrant(next) {
      if (active && ((grant?.keyboard && !next?.keyboard) || (grant?.mouse && !next?.mouse))) releaseAll();
      grant = next && (next.mouse || next.keyboard) ? { mouse: Boolean(next.mouse), keyboard: Boolean(next.keyboard) } : null;
      if (!grant) {
        setActive(false);
      } else {
        if (!grant.mouse && pointerLocked) exitPointerLock();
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
      if (curtainOn) {
        exitPointerLock();
        releaseAll();
      }
    },
    reset() {
      grant = null;
      personalAvailable = false;
      autoOpenAfterPin = false;
      exitPointerLock();
      closePinDialog();
      setActive(false);
      refreshUi();
    },
    destroy() {
      dismissHintNow();
      exitPointerLock();
      releaseAll();
      document.removeEventListener('mousemove', onLockedMouseMove);
      document.removeEventListener('mousedown', onLockedMouseDown);
      document.removeEventListener('mouseup', onLockedMouseUp);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('pointerlockerror', onPointerLockError);
      window.removeEventListener('keydown', onWindowKeyDown);
      window.removeEventListener('keyup', onWindowKeyUp, true);
      window.removeEventListener('pagehide', releaseAll);
      window.removeEventListener('blur', releaseAll);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityOrBlur);
      surface.remove();
      cursorEl.remove();
      holdRing.remove();
      scrollRail.remove();
      hud.remove();
      fab.remove();
      lockPill.remove();
      pinDialog.remove();
      personalTools.destroy();
    },
  };
}
