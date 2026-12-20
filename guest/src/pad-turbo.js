// KamiHub v1.5.0 • Módulo Touch: Botões Turbo, Trava de Gatilho & Combos 1-Toque.
// Zero manipulação insegura de markup: DOM 100% construído via createElement/textContent.
// Constantes e transformadores puros exportados sem dependência de DOM para testes em Node.

import {
  GAMEPAD_BUTTONS,
  ALLOWED_GAMEPAD_BUTTON_MASK,
  NEUTRAL_GAMEPAD_STATE,
} from './pad-mapping.js?v=150';

export const TURBO_STORAGE_KEY = 'kh.pad.turbo.1';
export const TURBO_RATES = Object.freeze([8, 15, 25]);
export const MAX_ENABLED_COMBOS = 3;

export const TURBO_TARGETS = Object.freeze([
  Object.freeze({ id: 'a', label: 'A / ✕', mask: GAMEPAD_BUTTONS.A }),
  Object.freeze({ id: 'b', label: 'B / ○', mask: GAMEPAD_BUTTONS.B }),
  Object.freeze({ id: 'x', label: 'X / □', mask: GAMEPAD_BUTTONS.X }),
  Object.freeze({ id: 'y', label: 'Y / △', mask: GAMEPAD_BUTTONS.Y }),
  Object.freeze({ id: 'rb', label: 'RB / R1', mask: GAMEPAD_BUTTONS.RIGHT_SHOULDER }),
  Object.freeze({ id: 'lb', label: 'LB / L1', mask: GAMEPAD_BUTTONS.LEFT_SHOULDER }),
]);

export const HOLD_LOCKS = Object.freeze([
  Object.freeze({ id: 'rt', label: 'Travar RT/R2 (Acelerar)' }),
  Object.freeze({ id: 'lt', label: 'Travar LT/L2 (Mirar)' }),
  Object.freeze({ id: 'l3', label: 'Travar L3 (Correr)' }),
]);

export const COMBO_PRESETS = Object.freeze([
  Object.freeze({
    id: 'lr1',
    label: 'L1+R1',
    buttons: GAMEPAD_BUTTONS.LEFT_SHOULDER | GAMEPAD_BUTTONS.RIGHT_SHOULDER,
    lt: 0,
    rt: 0,
  }),
  Object.freeze({
    id: 'lr2',
    label: 'L2+R2',
    buttons: 0,
    lt: 255,
    rt: 255,
  }),
  Object.freeze({
    id: 'lr3',
    label: 'L3+R3',
    buttons: GAMEPAD_BUTTONS.LEFT_THUMB | GAMEPAD_BUTTONS.RIGHT_THUMB,
    lt: 0,
    rt: 0,
  }),
  Object.freeze({
    id: 'ab',
    label: 'A+B',
    buttons: GAMEPAD_BUTTONS.A | GAMEPAD_BUTTONS.B,
    lt: 0,
    rt: 0,
  }),
  Object.freeze({
    id: 'xa',
    label: 'X+A',
    buttons: GAMEPAD_BUTTONS.X | GAMEPAD_BUTTONS.A,
    lt: 0,
    rt: 0,
  }),
]);

const TURBO_ALLOWED_BITS = TURBO_TARGETS.reduce((acc, t) => acc | t.mask, 0) & ALLOWED_GAMEPAD_BUTTON_MASK;
const COMBO_BY_ID = new Map(COMBO_PRESETS.map((c) => [c.id, c]));
const DEFAULT_COMBO_POSITIONS = Object.freeze({
  lr1: Object.freeze({ x: 38, y: 82 }),
  lr2: Object.freeze({ x: 50, y: 82 }),
  lr3: Object.freeze({ x: 62, y: 82 }),
  ab: Object.freeze({ x: 44, y: 70 }),
  xa: Object.freeze({ x: 56, y: 70 }),
});

function clampByte(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function clampAxis(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-32768, Math.min(32767, Math.round(n)));
}

function clampPercent(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 10) / 10));
}

export function normalizeTurboRate(rate) {
  const n = Number(rate);
  if (TURBO_RATES.includes(n)) return n;
  return 15;
}

export function computeTurboHalfPeriodMs(rateHz) {
  const hz = normalizeTurboRate(rateHz);
  return Math.max(16, Math.round(500 / hz));
}

export function sanitizeTurboMask(mask) {
  const raw = Number(mask);
  if (!Number.isFinite(raw)) return 0;
  return ((Math.trunc(raw) & TURBO_ALLOWED_BITS) >>> 0);
}

export function normalizeTurboConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rate = normalizeTurboRate(src.rate);
  const turboMask = sanitizeTurboMask(src.turboMask);

  const enabledCombos = [];
  if (Array.isArray(src.enabledCombos)) {
    for (const id of src.enabledCombos) {
      if (typeof id === 'string' && COMBO_BY_ID.has(id) && !enabledCombos.includes(id)) {
        enabledCombos.push(id);
        if (enabledCombos.length >= MAX_ENABLED_COMBOS) break;
      }
    }
  }

  const comboPositions = {};
  const rawPos = src.comboPositions && typeof src.comboPositions === 'object' ? src.comboPositions : {};
  for (const preset of COMBO_PRESETS) {
    const def = DEFAULT_COMBO_POSITIONS[preset.id];
    const p = rawPos[preset.id];
    comboPositions[preset.id] = {
      x: clampPercent(p?.x, 6, 94, def.x),
      y: clampPercent(p?.y, 16, 92, def.y),
    };
  }

  return { rate, turboMask, enabledCombos, comboPositions };
}

function isLockActive(holdLocks, id) {
  if (!holdLocks) return false;
  if (holdLocks instanceof Set) return holdLocks.has(id);
  if (Array.isArray(holdLocks)) return holdLocks.includes(id);
  if (typeof holdLocks === 'object') return Boolean(holdLocks[id]);
  return false;
}

function resolveActiveCombos(activeCombos) {
  if (!activeCombos) return [];
  const items = activeCombos instanceof Set || Array.isArray(activeCombos)
    ? activeCombos
    : typeof activeCombos === 'object'
      ? Object.entries(activeCombos).filter(([, on]) => Boolean(on)).map(([id]) => id)
      : [];
  const out = [];
  for (const entry of items) {
    if (typeof entry === 'string') {
      const preset = COMBO_BY_ID.get(entry);
      if (preset) out.push(preset);
    } else if (entry && typeof entry === 'object') {
      out.push(entry);
    }
  }
  return out;
}

/**
 * Aplica travas de gatilho/botão (Hold Locks), combos 1-toque ativos e pulsação Turbo
 * de forma 100% pura e sanitizada com `ALLOWED_GAMEPAD_BUTTON_MASK`.
 *
 * @param {object|null|undefined} baseState
 * @param {{
 *   turboMask?: number,
 *   turboPhaseHigh?: boolean,
 *   holdLocks?: Set<string>|string[]|Record<string, boolean>|null,
 *   activeCombos?: Set<string>|Array<string|{ buttons?: number, lt?: number, rt?: number }>|Record<string, boolean>|null,
 * }} [options]
 * @returns {object}
 */
export function applyTurboAndLocks(
  baseState,
  {
    turboMask = 0,
    turboPhaseHigh = true,
    holdLocks = null,
    activeCombos = null,
  } = {},
) {
  const src = baseState && typeof baseState === 'object' ? baseState : NEUTRAL_GAMEPAD_STATE;
  const rawButtons = Number(src.buttons);
  let buttons = Number.isFinite(rawButtons)
    ? ((Math.trunc(rawButtons) & ALLOWED_GAMEPAD_BUTTON_MASK) >>> 0)
    : 0;
  let lt = clampByte(src.lt);
  let rt = clampByte(src.rt);
  const lx = clampAxis(src.lx);
  const ly = clampAxis(src.ly);
  const rx = clampAxis(src.rx);
  const ry = clampAxis(src.ry);

  // 1. Aplica travas de gatilho / corrida (Hold Locks).
  if (isLockActive(holdLocks, 'rt')) rt = 255;
  if (isLockActive(holdLocks, 'lt')) lt = 255;
  if (isLockActive(holdLocks, 'l3')) buttons |= GAMEPAD_BUTTONS.LEFT_THUMB;

  // 2. Aplica combos 1-toque pressionados no momento.
  for (const combo of resolveActiveCombos(activeCombos)) {
    const cb = Number(combo.buttons);
    if (Number.isFinite(cb)) {
      buttons |= (Math.trunc(cb) & ALLOWED_GAMEPAD_BUTTON_MASK) >>> 0;
    }
    if (combo.lt) lt = Math.max(lt, clampByte(combo.lt));
    if (combo.rt) rt = Math.max(rt, clampByte(combo.rt));
  }

  // 3. Aplica pulsação Turbo apenas aos bits pressionados que também estejam na máscara Turbo.
  const rawTurbo = Number(turboMask);
  const cleanTurbo = Number.isFinite(rawTurbo)
    ? ((Math.trunc(rawTurbo) & ALLOWED_GAMEPAD_BUTTON_MASK) >>> 0)
    : 0;
  if (!turboPhaseHigh && cleanTurbo !== 0) {
    buttons = (buttons & ~(buttons & cleanTurbo)) >>> 0;
  }

  // 4. Sanitização final estrita (remove Guide/PS Home e bits reservados).
  buttons = (buttons & ALLOWED_GAMEPAD_BUTTON_MASK) >>> 0;

  return { buttons, lt, rt, lx, ly, rx, ry };
}

function loadConfig() {
  try {
    const raw = localStorage.getItem(TURBO_STORAGE_KEY);
    if (!raw) return normalizeTurboConfig(null);
    return normalizeTurboConfig(JSON.parse(raw));
  } catch {
    return normalizeTurboConfig(null);
  }
}

function saveConfig(config) {
  try {
    localStorage.setItem(TURBO_STORAGE_KEY, JSON.stringify(config));
  } catch {}
}

function vibrate(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}

/**
 * Monta o módulo 16-bit de Turbo, Trava de Gatilho e Combos 1-Toque sobre o palco de jogo.
 *
 * @param {{
 *   stage: HTMLElement | null,
 *   onRecompute?: () => void,
 *   showToast?: (msg: string, isError?: boolean) => void,
 * }} opts
 */
export function createPadTurbo({
  stage,
  onRecompute = () => {},
  showToast = () => {},
} = {}) {
  const config = loadConfig();
  const holdLocks = new Set();
  const activeCombos = new Set();
  const comboPointers = new Map(); // pointerId -> { comboId, startX, startY, longTimer, dragging, offsetX, offsetY }

  let playing = false;
  let panelOpen = false;
  let editMode = false;
  let turboPhaseHigh = true;
  let turboTimer = null;
  let turboFiring = false;
  let destroyed = false;

  // -------------------- Construção DOM 16-bit --------------------

  const root = document.createElement('div');
  root.id = 'pad-turbo-root';
  root.className = 'pt-root';
  root.hidden = true;

  const pillWrap = document.createElement('div');
  pillWrap.className = 'pt-pill-wrap';

  const pillBtn = document.createElement('button');
  pillBtn.id = 'pad-turbo-pill';
  pillBtn.type = 'button';
  pillBtn.className = 'pt-pill';
  pillBtn.setAttribute('aria-expanded', 'false');
  pillBtn.setAttribute('aria-controls', 'pad-turbo-panel');

  const pillText = document.createElement('span');
  pillText.className = 'pt-pill-label';
  pillText.textContent = '⚡ Turbo';

  const pillBadge = document.createElement('span');
  pillBadge.id = 'pad-turbo-badge';
  pillBadge.className = 'pt-pill-badge';
  pillBadge.hidden = true;

  pillBtn.append(pillText, pillBadge);

  const editDoneBtn = document.createElement('button');
  editDoneBtn.type = 'button';
  editDoneBtn.className = 'pt-pill-done';
  editDoneBtn.textContent = '✓ Travar posição';
  editDoneBtn.hidden = true;

  pillWrap.append(pillBtn, editDoneBtn);

  // Popover compacto 16-bit
  const panel = document.createElement('section');
  panel.id = 'pad-turbo-panel';
  panel.className = 'pt-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Configurações de Turbo, Travas e Combos');

  const panelHead = document.createElement('header');
  panelHead.className = 'pt-panel-head';

  const panelTitle = document.createElement('h3');
  panelTitle.className = 'pt-panel-title';
  panelTitle.textContent = '⚡ Turbo & Combos';

  const panelHeadActions = document.createElement('div');
  panelHeadActions.className = 'pt-panel-actions';

  const editToggleBtn = document.createElement('button');
  editToggleBtn.type = 'button';
  editToggleBtn.className = 'pt-mini-btn';
  editToggleBtn.textContent = '✋ Mover';
  editToggleBtn.title = 'Arrastar botões de combo na tela';
  editToggleBtn.setAttribute('aria-pressed', 'false');

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'pt-mini-btn';
  clearBtn.textContent = 'Limpar';
  clearBtn.title = 'Desativar todas as travas e turbo';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pt-mini-btn is-danger';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Fechar painel Turbo');

  panelHeadActions.append(editToggleBtn, clearBtn, closeBtn);
  panelHead.append(panelTitle, panelHeadActions);

  // Seção 1: Turbo Hz + Botões alvo
  const secTurbo = document.createElement('div');
  secTurbo.className = 'pt-section';

  const secTurboRow = document.createElement('div');
  secTurboRow.className = 'pt-section-head';

  const secTurboLabel = document.createElement('span');
  secTurboLabel.className = 'pt-section-label';
  secTurboLabel.textContent = 'Auto-Fogo (Turbo)';

  const rateSeg = document.createElement('div');
  rateSeg.className = 'pt-rate-seg';
  rateSeg.setAttribute('role', 'group');
  rateSeg.setAttribute('aria-label', 'Frequência do Turbo');

  const rateBtns = new Map();
  for (const hz of TURBO_RATES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pt-rate-btn';
    b.textContent = `${hz} Hz`;
    b.setAttribute('aria-pressed', String(config.rate === hz));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      config.rate = hz;
      saveConfig(config);
      if (turboTimer) {
        stopTurboTimer(false);
        startTurboTimer();
      }
      refreshUi();
      showToast(`Turbo ajustado para ${hz} Hz.`);
    });
    rateBtns.set(hz, b);
    rateSeg.append(b);
  }
  secTurboRow.append(secTurboLabel, rateSeg);

  const turboGrid = document.createElement('div');
  turboGrid.className = 'pt-chip-grid';
  const turboTargetBtns = new Map();
  for (const target of TURBO_TARGETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pt-chip';
    b.textContent = target.label;
    b.setAttribute('aria-pressed', String(Boolean(config.turboMask & target.mask)));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      config.turboMask = sanitizeTurboMask(config.turboMask ^ target.mask);
      saveConfig(config);
      if (config.turboMask === 0) stopTurboTimer(true);
      refreshUi();
      vibrate(8);
      onRecompute();
    });
    turboTargetBtns.set(target.id, b);
    turboGrid.append(b);
  }
  secTurbo.append(secTurboRow, turboGrid);

  // Seção 2: Trava de Gatilho (Hold Locks)
  const secLocks = document.createElement('div');
  secLocks.className = 'pt-section';

  const secLocksLabel = document.createElement('span');
  secLocksLabel.className = 'pt-section-label';
  secLocksLabel.textContent = 'Trava de Gatilho (Hold)';

  const lockList = document.createElement('div');
  lockList.className = 'pt-lock-list';
  const lockBtns = new Map();
  for (const lock of HOLD_LOCKS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pt-lock-chip';
    b.setAttribute('aria-pressed', 'false');

    const icon = document.createElement('span');
    icon.className = 'pt-lock-icon';
    icon.textContent = '🔓';

    const txt = document.createElement('span');
    txt.className = 'pt-lock-text';
    txt.textContent = lock.label;

    const stateTag = document.createElement('span');
    stateTag.className = 'pt-lock-state';
    stateTag.textContent = 'OFF';

    b.append(icon, txt, stateTag);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (holdLocks.has(lock.id)) {
        holdLocks.delete(lock.id);
      } else {
        holdLocks.add(lock.id);
      }
      vibrate(10);
      refreshUi();
      onRecompute();
    });
    lockBtns.set(lock.id, { btn: b, icon, stateTag });
    lockList.append(b);
  }
  secLocks.append(secLocksLabel, lockList);

  // Seção 3: Combos 1-Toque (até 3 na tela)
  const secCombos = document.createElement('div');
  secCombos.className = 'pt-section';

  const secCombosRow = document.createElement('div');
  secCombosRow.className = 'pt-section-head';

  const secCombosLabel = document.createElement('span');
  secCombosLabel.className = 'pt-section-label';
  secCombosLabel.textContent = 'Combos 1-Toque na Tela';

  const comboCountTag = document.createElement('span');
  comboCountTag.className = 'pt-combo-counter';
  comboCountTag.textContent = `0/${MAX_ENABLED_COMBOS}`;
  secCombosRow.append(secCombosLabel, comboCountTag);

  const comboCheckGrid = document.createElement('div');
  comboCheckGrid.className = 'pt-combo-checks';
  const comboCheckboxes = new Map();

  for (const preset of COMBO_PRESETS) {
    const wrap = document.createElement('label');
    wrap.className = 'pt-combo-check';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = config.enabledCombos.includes(preset.id);
    input.addEventListener('change', (e) => {
      e.stopPropagation();
      const idx = config.enabledCombos.indexOf(preset.id);
      if (input.checked) {
        if (idx === -1) {
          if (config.enabledCombos.length >= MAX_ENABLED_COMBOS) {
            input.checked = false;
            showToast(`Máximo de ${MAX_ENABLED_COMBOS} botões de combo na tela. Desmarque um para trocar.`);
            return;
          }
          config.enabledCombos.push(preset.id);
        }
      } else if (idx !== -1) {
        config.enabledCombos.splice(idx, 1);
        releaseComboById(preset.id);
      }
      saveConfig(config);
      syncComboButtons();
      refreshUi();
    });

    const lbl = document.createElement('span');
    lbl.textContent = preset.label;
    wrap.append(input, lbl);
    comboCheckboxes.set(preset.id, { wrap, input });
    comboCheckGrid.append(wrap);
  }

  const comboHint = document.createElement('p');
  comboHint.className = 'pt-hint';
  comboHint.textContent = 'Toque p/ segurar o combo · Ative "Mover" ou segure parado 650 ms para reposicionar.';

  secCombos.append(secCombosRow, comboCheckGrid, comboHint);

  panel.append(panelHead, secTurbo, secLocks, secCombos);

  // Camada de botões flutuantes de Combo sobre o palco
  const comboLayer = document.createElement('div');
  comboLayer.id = 'pad-turbo-combos';
  comboLayer.className = 'pt-combo-layer';
  comboLayer.hidden = true;

  const comboBtnEls = new Map();

  root.append(pillWrap, panel);

  if (stage) {
    stage.append(comboLayer, root);
  }

  // -------------------- Motor de Intervalo Turbo (Zero CPU ocioso) --------------------

  function startTurboTimer() {
    if (turboTimer || destroyed || !playing || config.turboMask === 0) return;
    const halfMs = computeTurboHalfPeriodMs(config.rate);
    turboFiring = true;
    pillBtn.classList.add('is-firing');
    turboTimer = setInterval(() => {
      if (!playing || config.turboMask === 0) {
        stopTurboTimer(true);
        return;
      }
      turboPhaseHigh = !turboPhaseHigh;
      pillBtn.classList.toggle('is-phase-high', turboPhaseHigh);
      onRecompute();
    }, halfMs);
  }

  function stopTurboTimer(resetPhase = true) {
    if (turboTimer) {
      clearInterval(turboTimer);
      turboTimer = null;
    }
    if (resetPhase) {
      turboPhaseHigh = true;
    }
    if (turboFiring) {
      turboFiring = false;
      pillBtn.classList.remove('is-firing', 'is-phase-high');
    }
  }

  // -------------------- Combos Flutuantes & Arraste --------------------

  function releaseComboById(comboId) {
    let changed = false;
    for (const [pid, info] of comboPointers.entries()) {
      if (info.comboId === comboId) {
        if (info.longTimer) clearTimeout(info.longTimer);
        comboPointers.delete(pid);
      }
    }
    if (activeCombos.delete(comboId)) {
      changed = true;
    }
    const el = comboBtnEls.get(comboId);
    if (el) el.classList.remove('is-pressed', 'is-dragging');
    if (changed) onRecompute();
  }

  function releaseAllCombos() {
    for (const info of comboPointers.values()) {
      if (info.longTimer) clearTimeout(info.longTimer);
    }
    comboPointers.clear();
    const hadActive = activeCombos.size > 0;
    activeCombos.clear();
    for (const el of comboBtnEls.values()) {
      el.classList.remove('is-pressed', 'is-dragging');
    }
    if (hadActive) onRecompute();
  }

  function positionComboEl(comboId, el) {
    const pos = config.comboPositions[comboId] || DEFAULT_COMBO_POSITIONS[comboId] || { x: 50, y: 80 };
    el.style.left = `${pos.x}%`;
    el.style.top = `${pos.y}%`;
  }

  function createComboButtonEl(preset) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pt-combo-btn';
    btn.dataset.comboId = preset.id;
    btn.setAttribute('aria-label', `Combo ${preset.label}`);

    const tag = document.createElement('span');
    tag.className = 'pt-combo-tag';
    tag.textContent = 'COMBO';

    const label = document.createElement('span');
    label.className = 'pt-combo-label';
    label.textContent = preset.label;

    btn.append(tag, label);
    positionComboEl(preset.id, btn);

    btn.addEventListener('pointerdown', (e) => {
      if (!playing) return;
      e.preventDefault();
      e.stopPropagation();
      btn.setPointerCapture?.(e.pointerId);

      const sr = (stage || comboLayer).getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      const info = {
        comboId: preset.id,
        startX: e.clientX,
        startY: e.clientY,
        stageRect: sr,
        offsetX: e.clientX - (br.left + br.width / 2),
        offsetY: e.clientY - (br.top + br.height / 2),
        dragging: editMode,
        longArmed: false,
        longTimer: null,
      };
      comboPointers.set(e.pointerId, info);

      if (editMode) {
        btn.classList.add('is-dragging');
        return;
      }

      activeCombos.add(preset.id);
      btn.classList.add('is-pressed');
      vibrate(8);
      onRecompute();

      // Permite reposicionar via pressão longa parada (650 ms) seguida de arraste intencional
      info.longTimer = setTimeout(() => {
        info.longTimer = null;
        if (!comboPointers.has(e.pointerId) || info.dragging) return;
        info.longArmed = true;
      }, 650);
    });

    btn.addEventListener('pointermove', (e) => {
      const info = comboPointers.get(e.pointerId);
      if (!info || info.comboId !== preset.id) return;
      const dist = Math.hypot(e.clientX - info.startX, e.clientY - info.startY);

      if (!info.dragging) {
        if (dist > 14 && info.longArmed) {
          info.dragging = true;
          // Solta o combo antes de arrastar para não deixar entrada presa.
          activeCombos.delete(preset.id);
          btn.classList.remove('is-pressed');
          btn.classList.add('is-dragging');
          vibrate(14);
          onRecompute();
        } else if (dist > 10 && info.longTimer) {
          clearTimeout(info.longTimer);
          info.longTimer = null;
        }
        if (!info.dragging) return;
      }

      e.preventDefault();
      e.stopPropagation();
      const sr = info.stageRect;
      if (!sr || sr.width < 10 || sr.height < 10) return;
      const cx = e.clientX - info.offsetX - sr.left;
      const cy = e.clientY - info.offsetY - sr.top;
      const nx = clampPercent((cx / sr.width) * 100, 6, 94, 50);
      const ny = clampPercent((cy / sr.height) * 100, 16, 92, 80);
      config.comboPositions[preset.id] = { x: nx, y: ny };
      positionComboEl(preset.id, btn);
    });

    function finishPointer(e) {
      const info = comboPointers.get(e.pointerId);
      if (!info || info.comboId !== preset.id) return;
      if (info.longTimer) clearTimeout(info.longTimer);
      comboPointers.delete(e.pointerId);

      if (info.dragging) {
        btn.classList.remove('is-dragging');
        saveConfig(config);
        return;
      }

      // Verifica se outro dedo ainda está segurando o mesmo combo
      let stillHeld = false;
      for (const other of comboPointers.values()) {
        if (other.comboId === preset.id && !other.dragging) {
          stillHeld = true;
          break;
        }
      }
      if (!stillHeld) {
        btn.classList.remove('is-pressed');
        if (activeCombos.delete(preset.id)) {
          onRecompute();
        }
      }
    }

    btn.addEventListener('pointerup', finishPointer);
    btn.addEventListener('pointercancel', finishPointer);
    btn.addEventListener('lostpointercapture', finishPointer);

    return btn;
  }

  function syncComboButtons() {
    for (const [id, el] of comboBtnEls.entries()) {
      if (!config.enabledCombos.includes(id)) {
        releaseComboById(id);
        el.remove();
        comboBtnEls.delete(id);
      }
    }
    for (const id of config.enabledCombos) {
      let el = comboBtnEls.get(id);
      if (!el) {
        const preset = COMBO_BY_ID.get(id);
        if (!preset) continue;
        el = createComboButtonEl(preset);
        comboBtnEls.set(id, el);
        comboLayer.append(el);
      } else {
        positionComboEl(id, el);
      }
      el.classList.toggle('is-editing', editMode);
    }
  }

  // -------------------- Atualização de UI --------------------

  function countEnabledTurboButtons() {
    let n = 0;
    for (const t of TURBO_TARGETS) {
      if (config.turboMask & t.mask) n += 1;
    }
    return n;
  }

  function setEditMode(next) {
    editMode = Boolean(next && playing);
    if (editMode) {
      releaseAllCombos();
      setPanelOpen(false);
    }
    editToggleBtn.setAttribute('aria-pressed', String(editMode));
    editDoneBtn.hidden = !playing || !editMode;
    comboLayer.classList.toggle('is-editing', editMode);
    for (const el of comboBtnEls.values()) {
      el.classList.toggle('is-editing', editMode);
    }
  }

  function setPanelOpen(next) {
    panelOpen = Boolean(next && playing);
    panel.hidden = !panelOpen;
    pillBtn.setAttribute('aria-expanded', String(panelOpen));
    pillBtn.classList.toggle('is-open', panelOpen);
  }

  function refreshUi() {
    root.hidden = !playing;
    comboLayer.hidden = !playing || config.enabledCombos.length === 0;
    if (!playing) {
      panel.hidden = true;
      editDoneBtn.hidden = true;
      return;
    }

    const turboCount = countEnabledTurboButtons();
    const lockCount = holdLocks.size;
    const totalActive = turboCount + lockCount;

    pillBtn.classList.toggle('has-lock', lockCount > 0);
    pillBtn.classList.toggle('has-turbo', turboCount > 0);
    if (totalActive > 0) {
      pillBadge.hidden = false;
      pillBadge.textContent = lockCount > 0 && turboCount > 0
        ? `🔒${lockCount} · ${config.rate}Hz`
        : lockCount > 0
          ? `🔒 ${lockCount}`
          : `${turboCount} · ${config.rate}Hz`;
    } else {
      pillBadge.hidden = true;
      pillBadge.textContent = '';
    }

    for (const [hz, btn] of rateBtns.entries()) {
      btn.setAttribute('aria-pressed', String(config.rate === hz));
    }
    for (const target of TURBO_TARGETS) {
      const btn = turboTargetBtns.get(target.id);
      if (btn) btn.setAttribute('aria-pressed', String(Boolean(config.turboMask & target.mask)));
    }
    for (const lock of HOLD_LOCKS) {
      const entry = lockBtns.get(lock.id);
      if (!entry) continue;
      const locked = holdLocks.has(lock.id);
      entry.btn.setAttribute('aria-pressed', String(locked));
      entry.icon.textContent = locked ? '🔒' : '🔓';
      entry.stateTag.textContent = locked ? 'TRAVADO' : 'OFF';
    }

    comboCountTag.textContent = `${config.enabledCombos.length}/${MAX_ENABLED_COMBOS}`;
    const atLimit = config.enabledCombos.length >= MAX_ENABLED_COMBOS;
    for (const preset of COMBO_PRESETS) {
      const entry = comboCheckboxes.get(preset.id);
      if (!entry) continue;
      const checked = config.enabledCombos.includes(preset.id);
      entry.input.checked = checked;
      entry.wrap.classList.toggle('is-checked', checked);
      entry.wrap.classList.toggle('is-limit', !checked && atLimit);
    }

    editToggleBtn.setAttribute('aria-pressed', String(editMode));
    editToggleBtn.disabled = config.enabledCombos.length === 0;
    editDoneBtn.hidden = !editMode;
  }

  // -------------------- Eventos da UI & Segurança --------------------

  pillBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (editMode) setEditMode(false);
    setPanelOpen(!panelOpen);
    refreshUi();
  });

  editDoneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setEditMode(false);
    showToast('Posição dos combos salva.');
  });

  editToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (config.enabledCombos.length === 0) {
      showToast('Ative pelo menos um Combo 1-Toque para mover na tela.');
      return;
    }
    setEditMode(!editMode);
    if (editMode) {
      showToast('Arraste os botões de combo na tela e toque em "Travar posição".');
    }
  });

  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    config.turboMask = 0;
    saveConfig(config);
    holdLocks.clear();
    releaseAllCombos();
    stopTurboTimer(true);
    refreshUi();
    onRecompute();
    showToast('Turbo e travas limpos.');
  });

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setPanelOpen(false);
  });

  // Impede que toques no painel vazem para o palco por trás
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  pillWrap.addEventListener('pointerdown', (e) => e.stopPropagation());

  function onDocumentPointerDown(e) {
    if (!panelOpen) return;
    if (root.contains(e.target)) return;
    setPanelOpen(false);
  }

  function onWindowSafeRelease() {
    if (!playing) return;
    const hadAny = holdLocks.size > 0 || activeCombos.size > 0 || Boolean(turboTimer);
    holdLocks.clear();
    releaseAllCombos();
    stopTurboTimer(true);
    if (hadAny) {
      refreshUi();
      onRecompute();
    }
  }

  function onVisibilityChange() {
    if (document.hidden) onWindowSafeRelease();
  }

  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('blur', onWindowSafeRelease);
  document.addEventListener('visibilitychange', onVisibilityChange);

  syncComboButtons();
  refreshUi();

  // -------------------- API Pública --------------------

  function setPlaying(on) {
    const next = Boolean(on);
    if (playing === next) {
      refreshUi();
      return;
    }
    playing = next;
    if (!playing) {
      setEditMode(false);
      setPanelOpen(false);
      holdLocks.clear();
      releaseAllCombos();
      stopTurboTimer(true);
    } else {
      syncComboButtons();
    }
    refreshUi();
  }

  function transform(baseState) {
    const src = baseState && typeof baseState === 'object' ? baseState : NEUTRAL_GAMEPAD_STATE;
    if (!playing) {
      stopTurboTimer(true);
      return applyTurboAndLocks(src, {
        turboMask: 0,
        turboPhaseHigh: true,
        holdLocks: null,
        activeCombos: null,
      });
    }

    // Calcula bits combinados antes do pulso turbo para saber se há botão Turbo segurado agora.
    const preTurbo = applyTurboAndLocks(src, {
      turboMask: 0,
      turboPhaseHigh: true,
      holdLocks,
      activeCombos,
    });
    const anyTurboButtonHeld = config.turboMask !== 0 && ((preTurbo.buttons & config.turboMask) !== 0);

    if (anyTurboButtonHeld) {
      startTurboTimer();
    } else {
      stopTurboTimer(true);
    }

    return applyTurboAndLocks(src, {
      turboMask: config.turboMask,
      turboPhaseHigh,
      holdLocks,
      activeCombos,
    });
  }

  function reset() {
    const hadAny = holdLocks.size > 0 || activeCombos.size > 0 || Boolean(turboTimer);
    holdLocks.clear();
    releaseAllCombos();
    stopTurboTimer(true);
    setEditMode(false);
    setPanelOpen(false);
    refreshUi();
    if (hadAny) onRecompute();
  }

  function destroy() {
    destroyed = true;
    reset();
    document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    window.removeEventListener('blur', onWindowSafeRelease);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    comboLayer.remove();
    root.remove();
  }

  return {
    setPlaying,
    transform,
    reset,
    destroy,
  };
}
